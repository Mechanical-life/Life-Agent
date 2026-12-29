// Linker hub (T-170 phase 1, design goals/agent/hidden_files/
// linker-hub-design-2026-12-01.md): the site-side books for ACCOUNT-
// level MCP connections — registration with a live connection test,
// per-tool owner rulings, the per-bot enable set, run dispatch
// assembly for the framework's mcpServers contract (framework 1.8.49,
// linker-framework-report-2026-12-02 §2), and the completion-payload
// health writeback.
//
// Discipline pinned by the design and the framework contract:
//  - Connections belong to the account and, once connected, are
//    available to every bot by default (owner ruling 2026-12-15).
//    A per-bot row is now an explicit opt-out only: enabled=0 hides
//    that one connection from that one bot; absence means available.
//  - Credentials are stored ONLY as settings-envelope ciphertext
//    (enc:v1:, src/settings.js), decrypted at the dispatch instant,
//    ride the run body only, and are never projected, logged or
//    audited. List/detail output carries hasCredential, never a value.
//  - Every outbound probe goes through the SSRF public gate
//    (src/plugin-ssrf.js): assert + pinned resolution on every hop.
//    Registration over this gate additionally requires the endpoint
//    to answer a real MCP initialize + tools/list — a failed test
//    registers NOTHING and reports a classified failure instead.
//  - Health classes are the framework's five: unreachable | auth |
//    protocol | refused | unknown. Nothing else is ever stored.
import { randomBytes } from 'node:crypto';
import { assertPublicHttpUrl, isPrivateIp, ssrfPost } from './plugin-ssrf.js';
import { encryptSecretValue, decryptSecretValue } from './settings.js';
import { audit } from './db.js';
import { cleanDisplayName, truncateChars } from './name-clean.js';

export const MCP_CONNECTION_LIMIT = 20; // MCP + A2A combined (design §9.7)
export const MCP_ERROR_CLASSES = ['unreachable', 'auth', 'protocol', 'refused', 'unknown'];
export const MCP_TOOL_STATES = ['ask', 'always', 'off'];
export const MCP_RISK_CLASSES = ['read', 'write', 'exec'];
const CONN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

// Directory presets (design §9.4: verified, curated HTTP only — stdio
// presets are local-runtime fare and are NOT listed for hosted use).
// Adding one only prefills the registration form; the same live test
// gates it, and the owner's own credential is what gets stored.
export const MCP_DIRECTORY_PRESETS = [
  { id: 'preset-box', name: 'Simular Box', url: 'https://mcp.box.simular.ai/mcp', needsCredential: true, authKind: 'token' },
  { id: 'preset-github', name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', needsCredential: true, authKind: 'token', guideUrl: 'https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-ide/set-up-the-github-mcp-server' },
  /* loopcont38 expansion: OAuth presets are guide-only until the OAuth
     flow lands — listed honestly as not connected, never fake-added
     with a static token. Amap takes the user's own API key. */
  { id: 'preset-notion', name: 'Notion', url: 'https://mcp.notion.com/mcp', needsCredential: true, authKind: 'oauth', guideUrl: 'https://developers.notion.com/docs/mcp', restrictedNetwork: true },
  { id: 'preset-amap', name: '高德地图 Amap', url: 'https://mcp.amap.com/mcp', needsCredential: true, authKind: 'api-key', guideUrl: 'https://lbs.amap.com/api/mcp-server/gettingstarted' },
  { id: 'preset-feishu', name: '飞书 Feishu/Lark', url: 'https://mcp.feishu.cn/mcp', needsCredential: true, authKind: 'oauth', guideUrl: 'https://open.feishu.cn/document/mcp_open_tools' },
  { id: 'preset-dingtalk', name: '钉钉 DingTalk', url: 'https://mcp.dingtalk.com/mcp', needsCredential: true, authKind: 'oauth', guideUrl: 'https://open.dingtalk.com/document/ai-dev/dingtalk-mcp-server' },
  /* loopcont42: Figma remote MCP is OAuth-only (directory-listed
     clients only; a personal token cannot connect it), so it is an
     OAuth guide preset like Notion — never a token add-form dead end.
     Open-Meteo (keyless; hosted face is guide-only — the runnable
     preset is the framework stdio one, built-in weather tools cover
     hosted chat; never fake-add). */
  { id: 'preset-figma', name: 'Figma', url: 'https://mcp.figma.com/mcp', needsCredential: true, authKind: 'oauth', guideUrl: 'https://help.figma.com/hc/en-us', restrictedNetwork: true },
  { id: 'preset-open-meteo', name: '天气 Weather (Open-Meteo)', url: 'https://open-meteo.com/', needsCredential: false, authKind: 'none', guideUrl: 'https://open-meteo.com/', guideOnly: true },
];
const PRESET_IDS = new Set(MCP_DIRECTORY_PRESETS.map((p) => p.id));

/* loopnight26: a preset origin is a claim the CLIENT makes (the add
   form's hidden field, kept even after the owner edits the URL the
   preset prefilled). Trusting it alone let any pasted endpoint wear
   the "verified by the platform" badge. A preset origin now counts
   only when the stored URL is exactly that preset's URL — checked
   at registration AND at projection, so rows registered under the
   old rule lose the badge without a migration. */
function presetFor(origin, url) {
  const p = MCP_DIRECTORY_PRESETS.find((x) => x.id === origin);
  if (!p) return null;
  try { return new URL(url).href === new URL(p.url).href ? p : null; } catch { return null; }
}
function verifiedOrigin(origin, url) {
  return presetFor(origin, url) ? origin : 'custom';
}

function fail(code, extra = {}) {
  const e = new Error(code);
  e.code = code;
  Object.assign(e, extra);
  return e;
}

export function newConnectionId() {
  return `mcp${randomBytes(9).toString('base64url')}`; // regex-safe, <=64
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

function parseTools(toolsJson) {
  try {
    const t = JSON.parse(toolsJson || '[]');
    return Array.isArray(t) ? t.filter((x) => x && typeof x.name === 'string') : [];
  } catch { return []; }
}

// The ONLY shape that ever leaves this module for a connection:
// no credential material, no ciphertext.
export function projectConnection(row, prefs = [], botEnables = {}) {
  const tools = parseTools(row.tools_json);
  const prefByTool = new Map(prefs.filter((p) => p.connection_id === row.id).map((p) => [p.tool_name, p]));
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    host: hostOf(row.url),
    origin: verifiedOrigin(row.origin || 'custom', row.url),
    verified: verifiedOrigin(row.origin || 'custom', row.url) !== 'custom',
    hostedUsable: String(row.url || '').startsWith('https://'),
    enabled: !!row.enabled,
    hasCredential: !!row.cred_enc,
    lastStatus: row.last_status || '',
    lastErrorClass: row.last_error_class || '',
    lastTestedAt: row.last_tested_at || 0,
    createdAt: row.created_at || 0,
    toolCount: tools.length,
    tools: tools.map((t) => {
      const pref = prefByTool.get(t.name);
      return {
        name: t.name,
        description: truncateChars(t.description || '', 500),
        state: pref?.state || 'ask',
        riskClass: pref?.risk_class || '',
      };
    }),
    botEnables,
  };
}

export function listConnectionRows(db, userId) {
  return db.prepare('SELECT * FROM user_mcp_connections WHERE user_id = ? ORDER BY created_at ASC, id ASC').all(userId);
}

export function getConnectionRow(db, userId, id) {
  if (typeof id !== 'string' || !CONN_ID_RE.test(id) || id.length > 64) return null;
  return db.prepare('SELECT * FROM user_mcp_connections WHERE id = ? AND user_id = ?').get(id, userId) || null;
}

export function countMcpConnections(db, userId) {
  const r = db.prepare('SELECT COUNT(*) AS n FROM user_mcp_connections WHERE user_id = ?').get(userId);
  return Number(r?.n) || 0;
}

export function listToolPrefs(db, userId, connectionId = null) {
  if (connectionId) {
    return db.prepare(`SELECT p.* FROM user_mcp_tool_prefs p
      JOIN user_mcp_connections c ON c.id = p.connection_id
      WHERE c.user_id = ? AND p.connection_id = ?`).all(userId, connectionId);
  }
  return db.prepare(`SELECT p.* FROM user_mcp_tool_prefs p
    JOIN user_mcp_connections c ON c.id = p.connection_id WHERE c.user_id = ?`).all(userId);
}

export function listBotEnables(db, userId) {
  return db.prepare(`SELECT e.* FROM user_mcp_bot_enable e
    JOIN user_mcp_connections c ON c.id = e.connection_id WHERE c.user_id = ?`).all(userId);
}

// Effective per-bot reach for display: every hosted bot of the
// account can use a connected MCP unless the owner explicitly
// switched that bot off (enabled=0). This materializes the same
// default assembleMcpServers applies, so checkboxes/counts never
// claim a usable connection is missing from a bot.
export function effectiveBotEnables(db, userId, connectionId, explicitRows = null) {
  const explicit = new Map((explicitRows || listBotEnables(db, userId))
    .filter((e) => e.connection_id === connectionId)
    .map((e) => [e.fw_bot_id, !!e.enabled]));
  const out = {};
  for (const bot of db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? ORDER BY created_at ASC, local_bot_id ASC').all(userId)) {
    out[bot.fw_bot_id] = explicit.has(bot.fw_bot_id) ? explicit.get(bot.fw_bot_id) : true;
  }
  return out;
}

// —— MCP connection test client (registration-time only) ——
// The run-time connection belongs to the framework (mcpServers
// contract); this client exists so registration, tool enumeration and
// the health badge have a live answer. It speaks streamable HTTP
// JSON-RPC with the legacy SSE framing tolerated on responses.

export function classifyMcpFailure(err) {
  const code = String(err?.code || '');
  if (code === 'private_address' || code === 'bad_url' || code === 'bad_scheme' || code === 'too_many_redirects' || code === 'invalid_url') return 'refused'; /* loop72 */
  if (code === 'unreachable' || code === 'timeout') return 'unreachable';
  if (err?.errorClass && MCP_ERROR_CLASSES.includes(err.errorClass)) return err.errorClass;
  return 'unknown';
}

function rpcMessageFromText(text, wantId) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  const candidates = [];
  if (trimmed.startsWith('{')) {
    try { candidates.push(JSON.parse(trimmed)); } catch { /* fall through to SSE scan */ }
  }
  if (!candidates.length) {
    for (const line of trimmed.split('\n')) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      try { candidates.push(JSON.parse(l.slice(5).trim())); } catch { /* not a JSON-RPC line */ }
    }
  }
  const msgs = candidates.filter((m) => m && typeof m === 'object' && (m.result !== undefined || m.error !== undefined));
  /* loopnight26: a single response carrying a DIFFERENT id was
     accepted as ours — a confused/hostile endpoint could answer a
     request we never made. Only our id (or an omitted id, which
     some servers send) counts. */
  return msgs.find((m) => m.id === wantId) || (msgs.length === 1 && msgs[0].id == null ? msgs[0] : null) || null;
}

async function mcpRpc(post, url, credential, method, params, { sessionId = '', protocolVersion = '', id = null } = {}) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (credential) headers.authorization = `Bearer ${credential}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;
  if (protocolVersion) headers['mcp-protocol-version'] = protocolVersion;
  const body = id === null
    ? JSON.stringify({ jsonrpc: '2.0', method, params })
    : JSON.stringify({ jsonrpc: '2.0', id, method, params });
  let res;
  try {
    res = await post(url, { headers, body, timeoutMs: 12000, maxBytes: 1024 * 1024 });
  } catch (err) {
    throw fail('test_failed', { errorClass: classifyMcpFailure(err) });
  }
  /* loopnight26: the session id is endpoint-supplied and rides the
     next request as a header — cap it to a printable token so a
     hostile endpoint cannot hand back a megabyte/CRLF header value. */
  const rawSession = typeof res.headers?.['mcp-session-id'] === 'string' ? res.headers['mcp-session-id'] : '';
  const newSession = rawSession.length <= 512 && !/[\u0000-\u0020\u007f]/.test(rawSession) ? rawSession : '';
  if (res.status === 401 || res.status === 403) throw fail('test_failed', { errorClass: 'auth' });
  if (id === null) {
    if (res.status < 200 || res.status >= 300) throw fail('test_failed', { errorClass: 'protocol', detail: `http ${res.status}` });
    return { sessionId: newSession || sessionId }; // notification: status is all we get
  }
  if (res.status < 200 || res.status >= 300) throw fail('test_failed', { errorClass: 'protocol', detail: `http ${res.status}` });
  const msg = rpcMessageFromText(res.text, id);
  if (!msg) throw fail('test_failed', { errorClass: 'protocol', detail: 'no JSON-RPC response' });
  if (msg.error) {
    throw fail('test_failed', {
      errorClass: 'protocol',
      detail: String(msg.error.message || 'json-rpc error').slice(0, 200),
    });
  }
  return { result: msg.result, sessionId: newSession || sessionId };
}

// Full probe: initialize -> notifications/initialized -> tools/list.
// Resolves { tools: [{name, description}] } or throws a coded
// 'test_failed' error carrying the whitelist errorClass.
export async function testMcpEndpoint(url, credential = '', deps = {}) {
  const post = deps.post || ssrfPost;
  /* loopcont8: an injected transport is the test seam — nothing is
     connected to, so the DNS-resolving SSRF assert only made the suite
     depend on the sandbox resolver (example.com -> private). Production
     never injects: ssrfPost still asserts, resolves and pins. URL shape
     was already validated by validateUrl before this probe. */
  if (!deps.post) {
    try {
      await assertPublicHttpUrl(url);
    } catch (err) {
      /* loop72 P2: a private/metadata target (literal or DNS-
         resolved, rebinding included) is a refused URL, never a
         connection attempt: invalid_url -> HTTP 400, no dial. */
      if (['private_address', 'bad_url', 'bad_scheme'].includes(String(err?.code || '')))
        throw fail('invalid_url');
      throw fail('test_failed', { errorClass: classifyMcpFailure(err) });
    }
  }
  const init = await mcpRpc(post, url, credential, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'botwork-linker', version: '1' },
  }, { id: 1 });
  /* loopnight26: protocolVersion is endpoint-supplied and rides the
     next request as a header — only a short date-shaped token is
     echoed back, anything else falls back to ours. */
  const protocolVersion = typeof init.result?.protocolVersion === 'string'
    && /^\d{4}-\d{2}-\d{2}([.-][A-Za-z0-9.-]{1,16})?$/.test(init.result.protocolVersion)
    ? init.result.protocolVersion : '2025-03-26';
  const sessionId = init.sessionId || '';
  try {
    await mcpRpc(post, url, credential, 'notifications/initialized', {}, { sessionId, protocolVersion });
  } catch { /* some servers dislike the notification; tools/list is the real gate */ }
  const listed = await mcpRpc(post, url, credential, 'tools/list', {}, { sessionId, protocolVersion, id: 2 });
  const rawTools = Array.isArray(listed.result?.tools) ? listed.result.tools : null;
  if (!rawTools) throw fail('test_failed', { errorClass: 'protocol', detail: 'tools/list shape' });
  const tools = [];
  const seenTools = new Set();
  for (const t of rawTools.slice(0, 200)) {
    if (!t || typeof t.name !== 'string' || !t.name || t.name.length > 256) continue;
    if (seenTools.has(t.name)) continue; /* loopnight26: duplicate names broke pref keys */
    seenTools.add(t.name);
    tools.push({ name: t.name, description: truncateChars(t.description || '', 2000) });
  }
  return { tools };
}

// —— Registration / mutation ——

function validateName(name) {
  /* loopnight26: bidi/zero-width controls in a connection name could
     visually impersonate a trusted service on the connectors page
     and in the account-facts line the bot reads. Same hygiene as
     every other display name (loopnight14). */
  const n = cleanDisplayName(name, 120);
  if (!n) throw fail('invalid_name');
  return n;
}

/* loopnight26: the credential rides an Authorization header — a
   pasted value carrying CR/LF or other controls is not a token,
   it is a header-injection attempt (or a copy accident that would
   fail obscurely at the endpoint). Refuse it at the book. */
/* loop77: a token pasted as "Bearer …" / "Authorization: Bearer …"
   / quoted / NAME=… / export NAME=… was refused as
   invalid_credential (the space) or stored with its quotes and
   sent as Bearer "…" — the API-key faces folded these shapes in
   loop75-77, the MCP/A2A credential faces never did. Fold first,
   then the exact same control/length gate decides. */
export function normalizeCredential77(credential) {
  let s = String(credential || '').replace(/[​-‍⁠﻿]/g, '').trim()
    .replace(/^export\s+/i, '')
    .replace(/^["']?(?:x-api-key|api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|key)["']?\s*[:=]\s*/i, '')
    .replace(/^authorization\s*:\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '')
    .replace(/^\s*Bearer\s+/i, '')
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`,;]+$/g, '');
  if (/^<[^<>]+>$/.test(s) || /^\([^()]+\)$/.test(s)) s = s.slice(1, -1).replace(/^["'`]+|["'`,;]+$/g, '');
  return s;
}

function validateCredential(credential) {
  const cred = typeof credential === 'string' ? normalizeCredential77(credential) : '';
  if (cred.length > 8192 || /[\u0000-\u0020\u007f]/.test(cred)) throw fail('invalid_credential');
  return cred;
}

function validateUrl(rawUrl) {
  /* loop77: an MCP URL pasted bare-host (mcp.example.com/mcp),
     quoted, as NAME=…/export, a markdown link, <…>, or with
     fullwidth punctuation was invalid_url while the API base
     faces accepted the same shapes since loop75. Fold the shape;
     every SSRF/private/credentialed check below is unchanged. */
  let s = typeof rawUrl === 'string' ? rawUrl.replace(/[​-‍⁠﻿]/g, '').trim()
    .replace(/^[^\s]*?\((https?:\/\/[^)\s]+)\)$/, '$1')
    .replace(/^<([^<>]+)>$/, '$1')
    .replace(/^export\s+/i, '')
    .replace(/^["']?(?:base[_-]?url|api[_-]?base|endpoint|url)["']?\s*[:=]\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '')
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .replace(/[。．，；]+$/, '') : '';
  if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(s)) s = 'https://' + s;
  if (!s || s.length > 2048) throw fail('invalid_url');
  let u;
  try { u = new URL(s); } catch { throw fail('invalid_url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail('invalid_url');
  if (u.username || u.password) throw fail('invalid_url'); // credentials ride the credential field only
  /* loop72 P2: private/loopback/link-local/metadata targets were
     refused only inside the live probe and surfaced as a generic
     422 connection_test_failed — indistinguishable from a real
     connection attempt (SSRF/port-probe oracle shape). Refuse
     literal private hosts synchronously as invalid_url (400 at
     the HTTP face, media-link口径); DNS names are resolved and
     rechecked in createConnection/testMcpEndpoint below, and
     ssrfPost pins the validated addresses per hop (rebinding). */
  const host72 = u.hostname.replace(/\.+$/, '').toLowerCase(); /* loop73: localhost.. / printer.local.. / "." slipped pending import */
  if (!host72 || host72 === 'localhost' || host72.endsWith('.localhost') || host72.endsWith('.local')
      || ((host72.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host72)) && isPrivateIp(host72)))
    throw fail('invalid_url');
  return u.href;
}

// Register a connection. The live test gates registration (design
// §2.2): success stores the enumerated tools + a connected health
// stamp; failure stores nothing and throws the classified failure.
// a2aCount feeds the combined MCP+A2A cap (design §9.7).
export async function createConnection(db, userId, { name, url, credential = '', origin = 'custom' } = {}, deps = {}) {
  const cleanName = validateName(name);
  const cleanUrl = validateUrl(url);
  const cleanOrigin = verifiedOrigin(origin, cleanUrl);
  const a2aCount = Number(deps.a2aCount) || 0;
  if (countMcpConnections(db, userId) + a2aCount >= MCP_CONNECTION_LIMIT) throw fail('connection_limit');
  const cred = validateCredential(credential);
  const { tools } = await testMcpEndpoint(cleanUrl, cred, deps);
  const now = deps.now ? deps.now() : Date.now();
  const id = newConnectionId();
  /* loopnight26: the cap was checked BEFORE the live test (up to
     ~36s of RPC) and never again — parallel registrations each
     passed the check and all landed, blowing the 20 cap. Recheck
     + insert as one IMMEDIATE unit. (The A2A half of the count is
     the framework registry's and cannot be locked from here; the
     MCP half — the one this process owns — is now atomic.) */
  db.exec('BEGIN IMMEDIATE');
  try {
    if (countMcpConnections(db, userId) + a2aCount >= MCP_CONNECTION_LIMIT) throw fail('connection_limit');
    db.prepare(`INSERT INTO user_mcp_connections
      (id, user_id, name, url, cred_enc, origin, enabled, last_status, last_error_class, last_tested_at, tools_json, created_at)
      VALUES (?,?,?,?,?,?,1,'connected','',?,?,?)`)
      .run(id, userId, cleanName, cleanUrl, cred ? encryptSecretValue(cred) : '', cleanOrigin, now, JSON.stringify(tools), now);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw err;
  }
  audit(db, `user:${userId}`, 'mcp_connection_add', `${id} ${hostOf(cleanUrl)} tools=${tools.length}`);
  return getConnectionRow(db, userId, id);
}

// Agent-package import: register a DISABLED pending connection without
// a live test (credentials never travel in packages). The owner fills
// the credential in the connectors page and tests before enabling;
// tool states arrive clamped (always -> ask) from the package layer.
export function createPendingConnection(db, userId, { name, url, toolStates = [] } = {}, deps = {}) {
  const cleanName = validateName(name);
  const cleanUrl = validateUrl(url);
  const a2aCount = Number(deps.a2aCount) || 0;
  /* loopnight26: toolStates arrive from an imported package (via the
     framework's validator, but this book must not trust that): the
     list was unbounded, tool names unbounded, duplicates kept, and
     riskClass stored verbatim — a crafted package could write an
     arbitrary-size tools_json + pref rows and smuggle a bogus risk
     class into run dispatch. Cap/dedupe/whitelist like the live
     test path does. */
  const seenTools = new Set();
  const cleanStates = [];
  for (const t of (Array.isArray(toolStates) ? toolStates : []).slice(0, 200)) {
    if (!t || typeof t.name !== 'string' || !t.name || t.name.length > 256) continue;
    if (seenTools.has(t.name)) continue;
    seenTools.add(t.name);
    cleanStates.push({
      name: t.name,
      state: t.state === 'off' ? 'off' : 'ask',
      riskClass: MCP_RISK_CLASSES.includes(t.riskClass) ? t.riskClass : '',
    });
  }
  const tools = cleanStates.map((t) => ({ name: t.name, description: '' }));
  const now = deps.now ? deps.now() : Date.now();
  let id;
  /* loopnight26: connection row + pref rows land in ONE transaction,
     and an import naming the URL of an already-live connection no
     longer disables/renames/re-tools it — importing a package must
     not silently switch off a working connection the owner set up
     by hand. Already-have-it is a no-op success. */
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = listConnectionRows(db, userId).find((r) => r.url === cleanUrl);
    if (existing && (existing.enabled || existing.last_tested_at)) {
      id = existing.id;
      db.exec('COMMIT');
      audit(db, `user:${userId}`, 'mcp_connection_pending_import', `${id} ${hostOf(cleanUrl)} already-connected`);
      return getConnectionRow(db, userId, id);
    }
    if (existing) {
      id = existing.id;
      db.prepare(`UPDATE user_mcp_connections SET name = ?, enabled = 0,
        last_status = 'pending', last_error_class = '', tools_json = ? WHERE id = ? AND user_id = ?`)
        .run(cleanName, JSON.stringify(tools), id, userId);
    } else {
      if (countMcpConnections(db, userId) + a2aCount >= MCP_CONNECTION_LIMIT) throw fail('connection_limit');
      id = newConnectionId();
      db.prepare(`INSERT INTO user_mcp_connections
        (id, user_id, name, url, cred_enc, origin, enabled, last_status, last_error_class, last_tested_at, tools_json, created_at)
        VALUES (?,?,?,?,?,'custom',0,'pending','',0,?,?)`)
        .run(id, userId, cleanName, cleanUrl, '', JSON.stringify(tools), now);
    }
    for (const t of cleanStates) {
      if (t.state === 'ask') continue;
      db.prepare(`INSERT INTO user_mcp_tool_prefs (connection_id, tool_name, state, risk_class) VALUES (?,?,?,?)
        ON CONFLICT(connection_id, tool_name) DO UPDATE SET state = excluded.state, risk_class = excluded.risk_class`)
        .run(id, t.name, t.state, t.riskClass);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw err;
  }
  audit(db, `user:${userId}`, 'mcp_connection_pending_import', `${id} ${hostOf(cleanUrl)}`);
  return getConnectionRow(db, userId, id);
}

// Re-run the live test against the stored endpoint + credential and
// refresh tools / health. A failed retest KEEPS the registration (the
// state matrix has an enabled-but-unreachable row) and stamps the
// classified failure instead.
export async function retestConnection(db, userId, id, deps = {}) {
  const row = getConnectionRow(db, userId, id);
  if (!row) throw fail('not_found');
  let cred = '';
  const now = deps.now ? deps.now() : Date.now();
  try { cred = row.cred_enc ? decryptSecretValue(row.cred_enc) : ''; } catch {
    /* loopnight26: a credential that no longer decrypts used to be
       silently dropped and the endpoint retested BARE — an endpoint
       answering tools/list unauthenticated then stamped the row
       'connected' while dispatch (which skips undecryptable rows)
       never sent it. Stamp the real failure instead. */
    db.prepare(`UPDATE user_mcp_connections SET last_status = 'failed',
      last_error_class = 'auth', last_tested_at = ? WHERE id = ? AND user_id = ?`)
      .run(now, id, userId);
    return { ok: false, errorClass: 'auth' };
  }
  try {
    const { tools } = await testMcpEndpoint(row.url, cred, deps);
    db.prepare(`UPDATE user_mcp_connections SET tools_json = ?, last_status = 'connected',
      last_error_class = '', last_tested_at = ? WHERE id = ? AND user_id = ?`)
      .run(JSON.stringify(tools), now, id, userId);
    return { ok: true, tools: tools.length };
  } catch (err) {
    const errorClass = err?.errorClass && MCP_ERROR_CLASSES.includes(err.errorClass) ? err.errorClass : classifyMcpFailure(err);
    db.prepare(`UPDATE user_mcp_connections SET last_status = 'failed',
      last_error_class = ?, last_tested_at = ? WHERE id = ? AND user_id = ?`)
      .run(errorClass, now, id, userId);
    return { ok: false, errorClass };
  }
}

export function updateConnection(db, userId, id, patch = {}) {
  const row = getConnectionRow(db, userId, id);
  if (!row) throw fail('not_found');
  const sets = [];
  const vals = [];
  if (patch.name !== undefined) { sets.push('name = ?'); vals.push(validateName(patch.name)); }
  if (patch.enabled !== undefined) {
    /* loopnight26: enabling a never-tested pending connection (the
       package-import state) dispatched an endpoint that never passed
       the live test registration requires — one toggle turned an
       imported package's claimed endpoint into live tools for every
       bot. The test button is the way in; a failed-but-tested row
       may still be enabled (the endpoint may recover). */
    if (patch.enabled && !row.last_tested_at) throw fail('invalid_not_tested');
    sets.push('enabled = ?'); vals.push(patch.enabled ? 1 : 0);
  }
  if (patch.credential !== undefined) {
    if (patch.credential === null) { sets.push('cred_enc = ?'); vals.push(''); }
    else if (typeof patch.credential === 'string') {
      const cred = validateCredential(patch.credential);
      sets.push('cred_enc = ?'); vals.push(cred ? encryptSecretValue(cred) : '');
    } else throw fail('invalid_credential');
    /* loopnight26: a changed/cleared credential invalidates the last
       test verdict — the badge kept saying 'connected' on a token
       that was never tried. Back to pending until retested. */
    sets.push("last_status = 'pending'", "last_error_class = ''");
  }
  if (!sets.length) return row;
  db.prepare(`UPDATE user_mcp_connections SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...vals, id, userId);
  audit(db, `user:${userId}`, 'mcp_connection_update', `${id} fields=${sets.map((s) => s.split(' ')[0]).join(',')}`);
  return getConnectionRow(db, userId, id);
}

// Delete cascades in ONE transaction (design §7.2 — the grant-
// inheritance trap): prefs and per-bot enables die with the
// connection, so the next run neither dispatches it nor carries any
// of its tool rulings; the framework keeps no second grant book, so
// nothing can be inherited by a future same-name connection.
export function deleteConnection(db, userId, id) {
  const row = getConnectionRow(db, userId, id);
  if (!row) throw fail('not_found');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM user_mcp_tool_prefs WHERE connection_id = ?').run(id);
    db.prepare('DELETE FROM user_mcp_bot_enable WHERE connection_id = ?').run(id);
    db.prepare('DELETE FROM user_mcp_connections WHERE id = ? AND user_id = ?').run(id, userId);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw err;
  }
  audit(db, `user:${userId}`, 'mcp_connection_delete', `${id} ${hostOf(row.url)}`);
  return { ok: true };
}

export function setToolPref(db, userId, connectionId, { tool, state, riskClass = '' } = {}) {
  const row = getConnectionRow(db, userId, connectionId);
  if (!row) throw fail('not_found');
  if (typeof tool !== 'string' || !tool || tool.length > 256) throw fail('invalid_tool');
  if (!parseTools(row.tools_json).some((t) => t.name === tool)) throw fail('invalid_tool');
  if (!MCP_TOOL_STATES.includes(state)) throw fail('invalid_state');
  if (riskClass !== '' && !MCP_RISK_CLASSES.includes(riskClass)) throw fail('invalid_risk_class');
  // Phase 3 fail-closed: 'always' (no per-call approval) is only
  // honoured by the framework for read-class tools (mcp-run N-8
  // rule). Storing always+write/exec/unclassified would promise a
  // grant that never takes effect — refuse it at the book instead.
  if (state === 'always' && riskClass !== 'read') throw fail('invalid_always_risk');
  if (state === 'ask' && riskClass === '') {
    // Pure default: no row needed — absence IS the ask state.
    db.prepare('DELETE FROM user_mcp_tool_prefs WHERE connection_id = ? AND tool_name = ?').run(connectionId, tool);
  } else {
    db.prepare(`INSERT INTO user_mcp_tool_prefs (connection_id, tool_name, state, risk_class) VALUES (?,?,?,?)
      ON CONFLICT(connection_id, tool_name) DO UPDATE SET state = excluded.state, risk_class = excluded.risk_class`)
      .run(connectionId, tool, state, riskClass);
  }
  return { ok: true };
}

export function setBotEnable(db, userId, connectionId, fwBotId, enabled) {
  const row = getConnectionRow(db, userId, connectionId);
  if (!row) throw fail('not_found');
  if (typeof fwBotId !== 'string' || !fwBotId) throw fail('invalid_bot');
  /* loop151: a soft-deleted assistant took MCP enable writes the
     owner believed were in force (tool-prefs loop126 twin). */
  const bot = db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND fw_bot_id = ? AND deleted_at IS NULL').get(userId, fwBotId);
  if (!bot) throw fail('invalid_bot'); // not-owned === not-found, same as the rest of the gateway
  db.prepare(`INSERT INTO user_mcp_bot_enable (connection_id, fw_bot_id, enabled) VALUES (?,?,?)
    ON CONFLICT(connection_id, fw_bot_id) DO UPDATE SET enabled = excluded.enabled`)
    .run(connectionId, fwBotId, enabled ? 1 : 0);
  return { ok: true };
}

// —— Run dispatch assembly (framework contract §2.1) ——
// The account's connected MCPs available to THIS bot (all by
// default; only an explicit per-bot opt-out removes one), shaped as
// the framework validates them. Credentials are decrypted here, at
// the dispatch instant, and ride the returned object only — callers
// put it on the run body and nowhere else. Returns undefined when
// nothing is enabled (absence is the framework's "no connections"
// state, never an empty claim). A connection whose credential cannot
// be decrypted is skipped whole: dispatching it bare would only
// manufacture an auth failure against the owner's real endpoint.
// Plain-http registrations are skipped whole too: registration opens
// HTTP(S) (design §2.2), but the framework's hosted-run gate accepts
// https public URLs only (contract §2.1) and rejects the WHOLE run
// over one bad entry — dispatching an http entry would take down
// every run of the bot, not just that connection. The registration
// stays listed and testable; the page flags it (hostedUsable).
export function assembleMcpServers(db, userId, fwBotId) {
  const rows = db.prepare(`SELECT c.* FROM user_mcp_connections c
    LEFT JOIN user_mcp_bot_enable e ON e.connection_id = c.id AND e.fw_bot_id = ?
    WHERE c.user_id = ? AND c.enabled = 1 AND COALESCE(e.enabled, 1) = 1
    ORDER BY c.created_at ASC, c.id ASC`).all(fwBotId, userId);
  if (!rows.length) return undefined;
  const out = [];
  const seenDispatch22 = new Set();
  for (const row of rows) {
    if (!String(row.url || '').startsWith('https://')) continue;
    /* loopcont22: the same endpoint+credential registered twice
       dispatched twice (duplicate tool names for the framework to
       collide on). Same URL with a DIFFERENT credential stays —
       that is a deliberate second account. */
    const dk22 = row.url + '\n' + (row.cred_enc || '');
    if (seenDispatch22.has(dk22)) continue;
    seenDispatch22.add(dk22);
    let credential = '';
    if (row.cred_enc) {
      try { credential = decryptSecretValue(row.cred_enc); } catch {
        // Loop round 9: a credential that cannot decrypt is a health
        // fact, not a silent skip — stamp it so the connectors page
        // shows failed/auth instead of a stale 'connected'.
        try {
          db.prepare(`UPDATE user_mcp_connections SET last_status = 'failed',
            last_error_class = 'auth', last_tested_at = ? WHERE id = ? AND user_id = ?`)
            .run(Date.now(), row.id, userId);
        } catch { /* health stamp never blocks dispatch */ }
        continue;
      }
    }
    const prefs = db.prepare('SELECT tool_name, state, risk_class FROM user_mcp_tool_prefs WHERE connection_id = ?').all(row.id);
    /* loopnight26: prefs for tools the endpoint no longer lists (a
       retest replaced tools_json) still rode dispatch, as did any
       off-whitelist state/risk a legacy/imported row carried. Only
       current tools with whitelisted rulings cross. */
    const currentTools = new Set(parseTools(row.tools_json).map((t) => t.name));
    const toolStates = prefs
      .filter((p) => currentTools.has(p.tool_name) && MCP_TOOL_STATES.includes(p.state))
      .map((p) => ({
        tool: p.tool_name,
        state: p.state,
        ...(MCP_RISK_CLASSES.includes(p.risk_class) ? { riskClass: p.risk_class } : {}),
      }));
    out.push({
      id: row.id,
      name: row.name,
      url: row.url,
      ...(credential ? { credential } : {}),
      ...(toolStates.length ? { toolStates } : {}),
    });
  }
  return out.length ? out : undefined;
}

// Loop round 9: the dispatchable-name predicate for account facts —
// exactly the rows assembleMcpServers would dispatch for this bot
// (enabled, not per-bot opted out, https, credential decrypts).
// Facts and assembly share this one truth; a decrypt failure here
// also stamps health (same writeback as assembly) so the page and
// the bot agree the connection is broken, not enabled.
function dispatchableMcpRows(db, userId, fwBotId) {
  const rows = db.prepare(`SELECT c.* FROM user_mcp_connections c
    LEFT JOIN user_mcp_bot_enable e ON e.connection_id = c.id AND e.fw_bot_id = ?
    WHERE c.user_id = ? AND c.enabled = 1 AND COALESCE(e.enabled, 1) = 1
    ORDER BY c.created_at ASC, c.id ASC`).all(fwBotId, userId);
  const out = [];
  const seenDispatch22 = new Set();
  for (const row of rows) {
    if (!String(row.url || '').startsWith('https://')) continue;
    const dk22 = row.url + '\n' + (row.cred_enc || ''); /* loopcont22: mirror assemble dedupe */
    if (seenDispatch22.has(dk22)) continue;
    seenDispatch22.add(dk22);
    if (row.cred_enc) {
      try { decryptSecretValue(row.cred_enc); } catch {
        try {
          db.prepare(`UPDATE user_mcp_connections SET last_status = 'failed',
            last_error_class = 'auth', last_tested_at = ? WHERE id = ? AND user_id = ?`)
            .run(Date.now(), row.id, userId);
        } catch { /* stamp never blocks facts */ }
        continue;
      }
    }
    out.push(row);
  }
  return out;
}

export function dispatchableMcpNames(db, userId, fwBotId) {
  return dispatchableMcpRows(db, userId, fwBotId).map((r) => r.name);
}

/* loopnight26: identity, not display name — two connections can
   share a name, and the facts line keyed enabled/disabled by name
   alone, so a disabled same-name twin vanished from the
   not-enabled list. */
export function dispatchableMcpIds(db, userId, fwBotId) {
  return dispatchableMcpRows(db, userId, fwBotId).map((r) => r.id);
}

// —— Health writeback (framework contract §2.3) ——
// Consumes the completion payload's top-level mcpServers array (or
// the state projection's run.mcpServers — same shape). Whitelist
// discipline mirrors the framework's own derivation: unknown ids,
// foreign connections, bad statuses and off-list error classes are
// dropped per entry, never trusted. This is a connection-time
// snapshot: it stamps last_status/last_tested_at and does not touch
// tools_json (tool enumeration belongs to the test path).
export function noteMcpHealth(db, userId, health) {
  if (!Array.isArray(health)) return 0;
  const now = Date.now();
  let updated = 0;
  for (const h of health.slice(0, 20)) {
    if (!h || typeof h !== 'object') continue;
    const id = typeof h.id === 'string' ? h.id : '';
    if (!id || !CONN_ID_RE.test(id) || id.length > 64) continue;
    if (h.status !== 'connected' && h.status !== 'failed') continue;
    const errorClass = h.status === 'failed' && MCP_ERROR_CLASSES.includes(h.errorClass) ? h.errorClass : '';
    const r = db.prepare(`UPDATE user_mcp_connections SET last_status = ?, last_error_class = ?, last_tested_at = ?
      WHERE id = ? AND user_id = ?`).run(h.status, errorClass, now, id, userId);
    updated += Number(r?.changes) || 0;
  }
  return updated;
}
