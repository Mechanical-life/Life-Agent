// OAuth 2.1 authorization server core (A2A+MCP P0; design a2a-mcp-design-2026-11-27 §2.1).
// The site account system doubles as the AS: issuer https://auth.botswork.me, resource
// servers are the external faces (botwork-ext). This module is the book layer — clients,
// codes, token families — with no HTTP in it; src/pages-oauth.js is the wire face.
//
// Token discipline (design §2.1, fixed): opaque tokens, 256-bit random, stored only as
// SHA-256 hashes (high-entropy secrets need no slow hash); access TTL 1h; refresh tokens
// rotate on every use, are bound to the issuing client_id, live 30 days sliding; a
// re-presented SPENT refresh token is a theft signal and revokes the whole family.
// Scopes are fixed at consent time and immutable on the token record: read / run / input,
// plus tools / files since phase 2 (design §4.5): tools = direct tool calls (2C face),
// files = the external workspace (2B face). Widening is only ever a NEW grant — a token
// minted before a scope existed simply does not carry it and must be re-authorized.
// Approval is never a scope — no scope combination grants approval power (§3.3 red line).
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { audit } from './db.js';
import { ensureBwGroup } from './bw-group.js';
import { assertPublicHttpUrl, resolvePublicAddresses, pinnedFetch, readResponseText } from './plugin-ssrf.js';
import { cleanDisplayName } from './name-clean.js';

export const OAUTH_SCOPES = ['read', 'run', 'input', 'tools', 'files'];
export const ACCESS_TTL_MS = 3600 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const DCR_UNUSED_TTL_MS = 7 * 24 * 3600 * 1000;
const CIMD_CACHE_MS = 24 * 3600 * 1000;
const CIMD_NEGATIVE_MS = 5 * 60 * 1000; /* loopnight24 */
const cimdNegative = new Map(); // clientId -> failedAt (loopnight24)
const cimdInflight = new Map(); // clientId -> promise (loopnight24)

export const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');
const newSecret = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const issuerOf = (cfg) => `https://auth.${cfg.rootDomain || 'botswork.me'}`;
export const mcpResourceOf = (cfg) => `https://mcp.${cfg.rootDomain || 'botswork.me'}/mcp`;
export const a2aResourceOf = (cfg) => `https://a2a.${cfg.rootDomain || 'botswork.me'}`;
export const knownResources = (cfg) => [mcpResourceOf(cfg), a2aResourceOf(cfg)];

export function normalizeScope(raw) {
  const want = new Set(String(raw || '').split(/\s+/).filter(Boolean));
  return OAUTH_SCOPES.filter((s) => want.has(s)).join(' ');
}
export const scopeSet = (scope) => new Set(String(scope || '').split(/\s+/).filter(Boolean));

// ————— Clients —————

export function getClient(db, clientId) {
  if (!clientId) return null;
  return db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(String(clientId)) || null;
}

function parseRedirectUris(row) {
  try { const v = JSON.parse(row?.redirect_uris || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; }
  catch { return []; }
}
export const clientRedirectUris = (row) => parseRedirectUris(row);

// Redirect discipline (design §2.1, all three registration paths): a redirect_uri must
// be registered and match EXACTLY; only https, plus loopback for native/desktop apps.
export function redirectUriAllowed(registered, uri) {
  if (!uri || typeof uri !== 'string') return false;
  let u;
  try { u = new URL(uri); } catch { return false; }
  /* loopnight30: a fragment in a redirect_uri is forbidden by
     RFC 6749 §3.1.2 (the code would land after it / leak into
     fragment handling) and embedded credentials make the consent
     page's host display lie about where the code goes. */
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:') { /* ok */ }
  else if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')) { /* loopback ok */ }
  else return false;
  return registered.includes(uri);
}
export function validRedirectUriShape(uri) {
  // Shape check at registration time (the exact-match check happens per authorize call).
  if (!uri || typeof uri !== 'string' || uri.length > 2048) return false;
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash || u.username || u.password) return false; /* loopnight30 */
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')) return true;
  return false;
}

function upsertClient(db, row) {
  db.prepare(`INSERT INTO oauth_clients (client_id, name, client_type, secret_hash, redirect_uris, source, meta_fetched_at, banned, created_at, last_used_at)
    VALUES (@client_id, @name, @client_type, @secret_hash, @redirect_uris, @source, @meta_fetched_at, @banned, @created_at, @last_used_at)
    ON CONFLICT(client_id) DO UPDATE SET name = excluded.name, client_type = excluded.client_type,
      secret_hash = COALESCE(excluded.secret_hash, oauth_clients.secret_hash),
      redirect_uris = excluded.redirect_uris, source = excluded.source,
      meta_fetched_at = excluded.meta_fetched_at, last_used_at = excluded.last_used_at`)
    .run(row);
  return getClient(db, row.client_id);
}

// DCR (RFC 7591): retained for Claude/ChatGPT compatibility, rate-limited at the wire
// face, and unused registrations expire after 7 days (swept lazily at authorize time).
export function registerClientDcr(db, { clientName = '', redirectUris = [], tokenEndpointAuthMethod = 'none' } = {}, now = Date.now()) {
  const uris = [...new Set((Array.isArray(redirectUris) ? redirectUris : []).map(String))];
  if (!uris.length || uris.length > 10 || uris.some((u) => !validRedirectUriShape(u))) return { ok: false, error: 'invalid_redirect_uri' }; /* loopnight20: count was unbounded — a 64KB body could park thousands of URIs in a permanent client row, 10 registrations/hour/IP */
  /* loopnight30: any non-'none' method (private_key_jwt, tls_client_auth…)
     minted a secret for a method this AS does not implement and
     echoed it back as supported. Only the three real methods. */
  if (!['none', 'client_secret_basic', 'client_secret_post'].includes(String(tokenEndpointAuthMethod || 'none'))) {
    return { ok: false, error: 'invalid_client_metadata' };
  }
  const confidential = tokenEndpointAuthMethod && tokenEndpointAuthMethod !== 'none';
  const clientId = `bw_${newSecret(18)}`;
  const secret = confidential ? newSecret(32) : null;
  upsertClient(db, {
    client_id: clientId, name: cleanDisplayName(clientName, 120) || 'Unnamed client',
    client_type: confidential ? 'confidential' : 'public',
    secret_hash: secret ? sha256hex(secret) : null,
    redirect_uris: JSON.stringify(uris), source: 'dcr',
    meta_fetched_at: 0, banned: 0, created_at: now, last_used_at: 0,
  });
  return { ok: true, clientId, clientSecret: secret, clientType: confidential ? 'confidential' : 'public' };
}

// HQ / developer pre-registration (for confidential peers like Copilot Studio that
// cannot do DCR or CIMD). No HQ UI in this batch — the function is the seam.
export function preregisterClient(db, { clientId, clientName = '', redirectUris = [], confidential = false } = {}, now = Date.now()) {
  const id = String(clientId || '').trim();
  if (!id || id.length > 2048) return { ok: false, error: 'invalid_client_id' }; /* loopnight30 */
  const uris = [...new Set((Array.isArray(redirectUris) ? redirectUris : []).map(String))];
  if (uris.length > 10 || uris.some((u) => !validRedirectUriShape(u))) return { ok: false, error: 'invalid_redirect_uri' };
  const secret = confidential ? newSecret(32) : null;
  upsertClient(db, {
    client_id: id, name: cleanDisplayName(clientName, 120) || id,
    client_type: confidential ? 'confidential' : 'public',
    secret_hash: secret ? sha256hex(secret) : null,
    redirect_uris: JSON.stringify(uris), source: 'manual',
    meta_fetched_at: 0, banned: 0, created_at: now, last_used_at: 0,
  });
  return { ok: true, clientId: id, clientSecret: secret };
}

export function verifyClientSecret(client, secret) {
  if (!client?.secret_hash) return false;
  const a = Buffer.from(sha256hex(String(secret || '')), 'utf8');
  const b = Buffer.from(String(client.secret_hash), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export const isCimdClientId = (clientId) => /^https:\/\//i.test(String(clientId || ''));

// CIMD document fetch on the SSRF primitives (DNS-pinned, private ranges refused).
// Stricter than the weblink fetcher, per design §2.1: https only, no redirects,
// ≤100 KB, ≤5 s, JSON content-type required. (ssrfFetch itself is not reused: its
// content-type gate serves HTML pages and refuses application/json.)
async function fetchCimdDocument(url, fetchFn) {
  if (fetchFn) {
    const r = await fetchFn(url);
    return typeof r === 'string' ? r : await r.text();
  }
  const u = await assertPublicHttpUrl(url);
  if (u.protocol !== 'https:') throw new Error('cimd_https_only');
  const addresses = await resolvePublicAddresses(u.hostname);
  const res = await pinnedFetch(u, addresses, {
    timeoutMs: 5000,
    headers: { accept: 'application/json', 'user-agent': 'BotWork-OAuth/1.0' },
  });
  if (res.statusCode < 200 || res.statusCode >= 300) { res.destroy?.(); throw new Error(`cimd_http_${res.statusCode}`); }
  const ct = String(res.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('json')) { res.destroy?.(); throw new Error('cimd_bad_content_type'); }
  return readResponseText(res, 100 * 1024);
}

// CIMD: client_id is an HTTPS URL whose document self-describes the client.
export async function fetchCimdClient(db, clientId, opts = {}) {
  /* loopnight24: authorize/token are unauthenticated and every
     unknown CIMD client_id triggered a fresh outbound fetch — no
     negative cache, no in-flight dedupe, so one attacker URL was
     re-fetched per request (amplification against the target and
     5s of pinned sockets here). Failures now negative-cache for
     5 minutes and concurrent resolves share one fetch. */
  if (cimdInflight.has(clientId)) return cimdInflight.get(clientId);
  const run = fetchCimdClientInner(db, clientId, opts);
  cimdInflight.set(clientId, run);
  try { return await run; } finally { cimdInflight.delete(clientId); }
}
async function fetchCimdClientInner(db, clientId, { fetchFn = null, now = Date.now() } = {}) {
  const existing = getClient(db, clientId);
  if (existing && existing.source === 'cimd' && now - Number(existing.meta_fetched_at) < CIMD_CACHE_MS) return existing;
  if (String(clientId).length > 2048) return existing || null; /* loopnight24: stored as PK */
  const negAt = cimdNegative.get(clientId);
  if (negAt && now - negAt < CIMD_NEGATIVE_MS) return existing || null;
  const fail = () => {
    cimdNegative.delete(clientId); cimdNegative.set(clientId, now);
    while (cimdNegative.size > 1000) cimdNegative.delete(cimdNegative.keys().next().value);
    return existing || null;
  };
  let doc;
  try {
    doc = JSON.parse(await fetchCimdDocument(clientId, fetchFn));
  } catch { return fail(); }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return fail();
  if (doc.client_id !== undefined && String(doc.client_id) !== clientId) return fail();
  const uris = [...new Set((Array.isArray(doc.redirect_uris) ? doc.redirect_uris : []).map(String))];
  /* loopnight24: DCR was capped at 10 redirect URIs in loopnight20;
     CIMD stored however many fit the 100KB document, permanently. */
  if (uris.length > 10 || uris.some((u) => !validRedirectUriShape(u))) return fail();
  cimdNegative.delete(clientId);
  const authMethod = String(doc.token_endpoint_auth_method || 'none');
  /* loopnight30: a CIMD doc declaring an auth method this AS cannot
     verify (private_key_jwt…) became a 'confidential' client with
     no secret hash — every token call then failed invalid_client
     with no diagnosable cause. Unsupported method = no client. */
  if (!['none', 'client_secret_basic', 'client_secret_post'].includes(authMethod)) return fail();
  return upsertClient(db, {
    client_id: clientId,
    name: cleanDisplayName(doc.client_name, 120) || clientId,
    client_type: authMethod !== 'none' ? 'confidential' : 'public',
    secret_hash: existing?.secret_hash || null,
    redirect_uris: JSON.stringify(uris), source: 'cimd',
    meta_fetched_at: now, banned: existing?.banned ? 1 : 0,
    created_at: existing?.created_at || now, last_used_at: existing?.last_used_at || 0,
  });
}

// Resolve a client for an authorize/token call: local row first; CIMD ids fetch (and
// cache) their metadata document. Banned clients resolve to null-with-flag.
export async function resolveClient(db, clientId, opts = {}) {
  if (!clientId) return null;
  let row = getClient(db, clientId);
  if (!row && isCimdClientId(clientId)) row = await fetchCimdClient(db, clientId, opts);
  if (!row) return null;
  if (row.banned) return null;
  return row;
}

// Lazy DCR expiry: a dynamically registered client that never completed an
// authorization within 7 days is deleted (design §2.1 abuse cap).
export function sweepStaleDcrClients(db, now = Date.now()) {
  const cutoff = now - DCR_UNUSED_TTL_MS;
  const info = db.prepare(`DELETE FROM oauth_clients WHERE source = 'dcr' AND created_at < ? AND last_used_at = 0
    AND client_id NOT IN (SELECT DISTINCT client_id FROM oauth_tokens)`).run(cutoff);
  return Number(info.changes);
}

export function banClient(db, cfg, clientId, actor = 'hq') {
  const row = getClient(db, clientId);
  if (!row) return false;
  db.prepare('UPDATE oauth_clients SET banned = 1 WHERE client_id = ?').run(clientId);
  db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE client_id = ?').run(clientId);
  audit(db, actor, 'oauth_client_banned', String(clientId).slice(0, 120));
  void notifyExtRevocation(cfg, { clientId });
  return true;
}

// ————— Authorization codes —————

export function issueCode(db, { clientId, subject, redirectUri, scope, codeChallenge, aud = '' }, now = Date.now()) {
  const code = newSecret(32);
  db.prepare(`INSERT INTO oauth_codes (code_hash, client_id, subject, redirect_uri, scope, code_challenge, aud, expires_at, used_at, created_at)
    VALUES (?,?,?,?,?,?,?,?,NULL,?)`)
    .run(sha256hex(code), clientId, subject, redirectUri || '', scope || '', codeChallenge || '', aud || '', now + CODE_TTL_MS, now);
  return code;
}

/* loopnight19: a site-account subject whose account is gone or
   blocked must not redeem/rotate/introspect — blocking used to kill
   web sessions only, leaving external grants (and their sliding
   30-day refresh) alive for a banned account. Non-site subjects
   (tg:) have no users row and pass. */
function subjectAccountOk(db, subject) {
  const m = /^u:(\d+)$/.exec(String(subject || ''));
  if (!m) return true;
  try {
    const u = db.prepare('SELECT status FROM users WHERE id = ?').get(Number(m[1]));
    return !!u && u.status !== 'blocked';
  } catch { return true; /* users absent in unit contexts */ }
}

const pkceOk = (verifier, challenge) => {
  if (!challenge) return false;
  const computed = createHash('sha256').update(String(verifier || '')).digest('base64url');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(String(challenge), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

// Single-use redemption: the code row is claimed atomically before any check that
// could race, then PKCE / redirect / expiry are verified; any failure leaves the
// code spent (a code is never redeemable twice, even by its rightful owner).
export function redeemCode(db, { code, clientId, redirectUri, codeVerifier }, now = Date.now()) {
  if (!code) return { ok: false, error: 'invalid_grant' };
  const hash = sha256hex(code);
  const row = db.prepare('SELECT * FROM oauth_codes WHERE code_hash = ?').get(hash);
  if (!row || row.used_at) return { ok: false, error: 'invalid_grant' };
  /* loopnight24: the claim is now actually conditional — the old
     unconditional UPDATE let a second process that had read the
     same unused row redeem the code again. */
  const claim = db.prepare('UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL').run(now, hash);
  if (!claim.changes) return { ok: false, error: 'invalid_grant' };
  if (row.client_id !== clientId) return { ok: false, error: 'invalid_grant' };
  if (now > Number(row.expires_at)) return { ok: false, error: 'invalid_grant' };
  if ((row.redirect_uri || '') !== (redirectUri || '')) return { ok: false, error: 'invalid_grant' };
  if (!pkceOk(codeVerifier, row.code_challenge)) return { ok: false, error: 'invalid_grant' };
  if (!subjectAccountOk(db, row.subject)) return { ok: false, error: 'invalid_grant' }; /* loopnight19 */
  return { ok: true, subject: row.subject, scope: row.scope, clientId: row.client_id, aud: row.aud || '' };
}

// ————— Token families —————

function insertTokenPair(db, { familyId, clientId, subject, scope, aud, ip, ua }, now) {
  const accessToken = `bwat_${newSecret(32)}`;
  const refreshToken = `bwrt_${newSecret(32)}`;
  db.prepare(`INSERT INTO oauth_tokens (token_hash, refresh_hash, family_id, client_id, subject, scope, aud, ip, ua, expires_at, refresh_expires_at, revoked, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(sha256hex(accessToken), sha256hex(refreshToken), familyId, clientId, subject, scope || '', aud || '',
      String(ip || '').slice(0, 64), String(ua || '').slice(0, 200),
      now + ACCESS_TTL_MS, now + REFRESH_TTL_MS, 0, now);
  db.prepare('UPDATE oauth_clients SET last_used_at = ? WHERE client_id = ?').run(now, clientId);
  return { accessToken, refreshToken, expiresIn: Math.floor(ACCESS_TTL_MS / 1000) };
}

export function issueTokenFamily(db, { clientId, subject, scope, aud, ip, ua }, now = Date.now()) {
  const familyId = `fam_${newSecret(16)}`;
  const pair = insertTokenPair(db, { familyId, clientId, subject, scope, aud, ip, ua }, now);
  // BW group trigger (b) (design §1.1): a site account's FIRST
  // completed external connection materializes its BW group. Only
  // the initial grant hooks here (refresh rotation does not), and
  // ensureBwGroup is idempotent. Best-effort: group creation must
  // never fail a token issuance.
  const m = /^u:(\d+)$/.exec(String(subject || ''));
  if (m) { try { ensureBwGroup(db, Number(m[1]), 'oauth'); } catch { /* best-effort */ } }
  return { familyId, ...pair };
}

// Refresh rotation. Outcomes: { ok, ...pair } | { error: 'invalid_grant' } |
// { error: 'reuse_detected' } — the last revokes the whole family and pushes a
// cache invalidation to the resource server (design §2.1).
export function rotateRefreshToken(db, cfg, { refreshToken, clientId, ip, ua }, now = Date.now()) {
  if (!refreshToken) return { ok: false, error: 'invalid_grant' };
  const hash = sha256hex(refreshToken);
  const spent = db.prepare('SELECT * FROM oauth_refresh_spent WHERE refresh_hash = ?').get(hash);
  if (spent) {
    db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?').run(spent.family_id);
    audit(db, 'oauth', 'oauth_refresh_reuse', `family=${spent.family_id}`);
    void notifyExtRevocation(cfg, { familyId: spent.family_id });
    return { ok: false, error: 'reuse_detected' };
  }
  const row = db.prepare('SELECT * FROM oauth_tokens WHERE refresh_hash = ?').get(hash);
  if (!row || row.revoked) return { ok: false, error: 'invalid_grant' };
  if (row.client_id !== clientId) return { ok: false, error: 'invalid_grant' };
  if (now > Number(row.refresh_expires_at)) return { ok: false, error: 'invalid_grant' };
  if (!subjectAccountOk(db, row.subject)) return { ok: false, error: 'invalid_grant' }; /* loopnight19: banned/deleted accounts cannot slide refresh */
  // Spend the presented token and retire the paired access token, then mint the
  // next pair in the same family (sliding 30-day refresh window).
  const spentClaim = db.prepare('INSERT OR IGNORE INTO oauth_refresh_spent (refresh_hash, family_id, spent_at) VALUES (?,?,?)')
    .run(hash, row.family_id, now);
  /* loopnight24: INSERT OR IGNORE's result was ignored — a racing
     second rotation of the same refresh token minted its own pair
     instead of tripping reuse detection. */
  if (!spentClaim.changes) {
    db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?').run(row.family_id);
    audit(db, 'oauth', 'oauth_refresh_reuse', `family=${row.family_id}`);
    void notifyExtRevocation(cfg, { familyId: row.family_id });
    return { ok: false, error: 'reuse_detected' };
  }
  db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ?').run(row.token_hash);
  const pair = insertTokenPair(db, {
    familyId: row.family_id, clientId: row.client_id, subject: row.subject,
    scope: row.scope, aud: row.aud, ip: ip || row.ip, ua: ua || row.ua,
  }, now);
  return { ok: true, familyId: row.family_id, subject: row.subject, scope: row.scope, aud: row.aud, ...pair };
}

export function introspectToken(db, token, now = Date.now()) {
  if (!token) return { active: false };
  const row = db.prepare('SELECT * FROM oauth_tokens WHERE token_hash = ?').get(sha256hex(token));
  if (!row || row.revoked || now > Number(row.expires_at)) return { active: false };
  if (!subjectAccountOk(db, row.subject)) return { active: false }; /* loopnight19 */
  const client = getClient(db, row.client_id);
  if (client?.banned) return { active: false };
  return {
    active: true,
    subject: row.subject,
    clientId: row.client_id,
    clientName: client?.name || row.client_id,
    scope: row.scope,
    aud: row.aud,
    expiresAt: Number(row.expires_at),
    // Internal-face only (never leaves /internal/ext): lets the gateway drop
    // exactly this family's cached entries when a revocation push lands.
    familyId: row.family_id,
  };
}

// RFC 7009 revocation: accepts an access or a refresh token; revoking either kills
// the whole family (the pair is one grant). Always succeeds outwardly.
export function revokeToken(db, cfg, token, actor = 'oauth') {
  if (!token) return false;
  const hash = sha256hex(token);
  const row = db.prepare('SELECT * FROM oauth_tokens WHERE token_hash = ? OR refresh_hash = ?').get(hash, hash);
  if (!row) return false;
  db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE family_id = ?').run(row.family_id);
  audit(db, actor, 'oauth_token_revoked', `family=${row.family_id} client=${row.client_id}`);
  void notifyExtRevocation(cfg, { familyId: row.family_id });
  return true;
}

// The user's "authorized apps" revocation: every family of one client under one
// subject dies at once; in-flight runs are NOT touched (a run belongs to the
// account, not to the token — design §2.1).
export function revokeClientForSubject(db, cfg, subject, clientId, actor) {
  const rows = db.prepare('SELECT DISTINCT family_id FROM oauth_tokens WHERE subject = ? AND client_id = ? AND revoked = 0').all(subject, clientId); /* loop150: already-revoked counted as a fresh revocation */
  if (!rows.length) return 0;
  db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE subject = ? AND client_id = ? AND revoked = 0').run(subject, clientId);
  audit(db, actor || subject, 'oauth_grant_revoked', `client=${clientId} families=${rows.length}`);
  void notifyExtRevocation(cfg, { subject, clientId });
  return rows.length;
}

/* loopnight19: every grant of one subject dies at once — password
   reset (compromise recovery) and account block used to leave
   external OAuth families untouched. */
export function revokeAllForSubject(db, cfg, subject, actor) {
  try {
    const rows = db.prepare('SELECT DISTINCT family_id FROM oauth_tokens WHERE subject = ? AND revoked = 0').all(subject);
    if (!rows.length) return 0;
    db.prepare('UPDATE oauth_tokens SET revoked = 1 WHERE subject = ?').run(subject);
    try { db.prepare('DELETE FROM oauth_codes WHERE subject = ?').run(subject); } catch { /* codes table absent */ }
    audit(db, actor || subject, 'oauth_grants_revoked_all', `subject=${subject} families=${rows.length}`);
    void notifyExtRevocation(cfg, { subject });
    return rows.length;
  } catch { return 0; /* oauth tables absent in unit contexts */ }
}

export function listGrantsForSubject(db, subject) {
  const rows = db.prepare(`SELECT t.client_id, t.scope, t.aud, MIN(t.created_at) AS first_at, MAX(t.created_at) AS last_at,
      COUNT(*) AS families
    FROM oauth_tokens t WHERE t.subject = ? AND t.revoked = 0 GROUP BY t.client_id, t.scope, t.aud
    ORDER BY last_at DESC LIMIT 100`).all(subject); /* loopnight30 */
  return rows.map((r) => ({
    clientId: r.client_id,
    clientName: getClient(db, r.client_id)?.name || r.client_id,
    scope: r.scope, aud: r.aud, firstAt: Number(r.first_at), lastAt: Number(r.last_at),
  }));
}

// ————— Revocation push to the resource server —————
// The gateway (botwork-ext) caches introspection for at most 30 s; a revocation must
// not wait for that cache. On every revocation the AS posts the invalidation to the
// gateway's loopback internal face (same shared secret as the other internal faces).
// Fire-and-forget: a failed push is bounded by the 30 s cache TTL, never by correctness
// of the books — the DB row is already revoked, and any introspection cache miss
// re-reads it. The payload carries hashes/ids only, never a token.
export async function notifyExtRevocation(cfg, payload) {
  const url = cfg?.extInvalidateUrl;
  const secret = cfg?.shopInternalSecret;
  if (!url || !secret) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bw-internal-secret': secret },
      body: JSON.stringify(payload || {}),
      redirect: 'error', /* loopnight36: internal secret header rides redirects */
      signal: AbortSignal.timeout(1500),
    });
    try { await res.body?.cancel(); } catch { /* loopnight30: unread body held the socket */ }
    return res.ok;
  } catch { return false; }
}
