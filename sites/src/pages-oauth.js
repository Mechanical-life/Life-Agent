// OAuth 2.1 authorization-server wire face (A2A+MCP P0; design
// a2a-mcp-design-2026-11-27 §2.1). Routes live on the auth site — the issuer is
// https://auth.botswork.me. The book layer is src/oauth-as.js; this module is
// validation, consent rendering and protocol shapes only.
//
// Discipline pinned by the design:
//  - authorization code + PKCE (S256) only; no implicit, no password grant;
//  - redirect_uri must be registered and match EXACTLY — an unvalidated
//    redirect target is never redirected to, not even with an error;
//  - scopes are read/run/input/tools/files, fixed at consent, never expandable later;
//  - approving a connection approves NO action: Bot Work approvals for
//    sensitive steps keep happening on Bot Work's own cards (§3.3).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { page, esc } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick } from './i18n.js';
import { siteSubject } from './billing.js';
import { audit } from './db.js';
import { capMap } from './client-ip.js';
import {
  OAUTH_SCOPES, issuerOf, mcpResourceOf, knownResources, normalizeScope, scopeSet,
  resolveClient, clientRedirectUris, redirectUriAllowed, sweepStaleDcrClients,
  registerClientDcr, verifyClientSecret, issueCode, redeemCode, issueTokenFamily,
  rotateRefreshToken, revokeToken, revokeClientForSubject, listGrantsForSubject,
} from './oauth-as.js';

const dcrHits = new Map(); // ip -> [timestamps] (in-process DCR rate limit)
function dcrRateOk(ip, now = Date.now()) {
  const key = String(ip || '');
  const arr = (dcrHits.get(key) || []).filter((t) => now - t < 3600 * 1000);
  if (arr.length >= 10) { dcrHits.delete(key); dcrHits.set(key, arr); return false; }
  arr.push(now);
  dcrHits.delete(key); dcrHits.set(key, arr);
  capMap(dcrHits, 10000); // loopnight14: public IP-keyed, was unbounded
  return true;
}

function oauthError(ctx, status, error, description = '') {
  return ctx.json(status, { error, ...(description ? { error_description: description } : {}) });
}

// —— Consent ticket (cross-review hardening, 2026-11-27) ——
// The consent form's hidden fields are a rendering convenience, never a
// trust anchor: at GET time the validated request is sealed into a
// short-lived HMAC ticket bound to the signed-in subject, and the POST
// issues the code from the TICKET's values only. A tampered form field
// (modified client, redirect, scope or challenge) fails the signature
// check instead of silently re-deriving authority from the submission.
// Key policy matches csrf.js: configured key first, per-process random
// fallback (tickets die on restart; the user just re-opens the page).
let ticketFallback = null;
function ticketKey(cfg) {
  if (cfg?.codeHmacKey) return cfg.codeHmacKey;
  if (cfg?.csrfSecret) return cfg.csrfSecret;
  if (!ticketFallback) ticketFallback = randomBytes(32).toString('hex');
  return ticketFallback;
}
const CONSENT_TICKET_TTL_MS = 10 * 60 * 1000;
/* loopnight24: a sealed ticket was replayable for its whole 10
   minutes — resubmitting the consent form (back button, double
   submit, a copied form) issued a fresh code each time, i.e. extra
   token families from one approval. Consumed signatures are
   remembered until the ticket would have expired anyway. */
const consumedTickets = new Map(); // sig -> exp
function consumeTicket(sig, exp, now = Date.now()) {
  for (const [k, v] of consumedTickets) if (v <= now) consumedTickets.delete(k);
  if (consumedTickets.has(sig)) return false;
  consumedTickets.set(sig, exp);
  while (consumedTickets.size > 5000) consumedTickets.delete(consumedTickets.keys().next().value);
  return true;
}
function sealConsentTicket(cfg, v, subject, now = Date.now()) {
  const payload = {
    sub: subject, cid: v.clientId, red: v.redirectUri, scope: v.scope,
    chal: v.codeChallenge, aud: v.aud, state: v.state, exp: now + CONSENT_TICKET_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', ticketKey(cfg)).update(`consent|${body}`).digest('base64url');
  return `${body}.${sig}`;
}
function openConsentTicket(cfg, ticket, subject, now = Date.now()) {
  const parts = String(ticket || '').split('.');
  if (parts.length !== 2) return null; /* loopnight30: trailing segments were ignored */
  const [body, sig] = parts;
  if (!body || !sig || body.length > 8192) return null;
  const expect = createHmac('sha256', ticketKey(cfg)).update(`consent|${body}`).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expect, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || payload.sub !== subject || now > Number(payload.exp || 0)) return null;
  return payload;
}

// Validate an authorize request end to end. Returns either { error } (render
// the local error page — never redirect) or the normalized request.
async function validateAuthorize(ctx, params) {
  const clientId = String(params.client_id || '');
  if (!clientId || clientId.length > 2048) return { error: 'invalid_request' }; /* loopnight24 */
  sweepStaleDcrClients(ctx.db);
  const client = await resolveClient(ctx.db, clientId);
  if (!client) return { error: 'invalid_client' };
  if (params.response_type !== undefined && params.response_type !== 'code') return { error: 'unsupported_response_type' };
  const challenge = String(params.code_challenge || '');
  /* loopnight24: S256 challenges are 43 base64url chars; an
     unbounded one was sealed into the ticket and stored per code.
     loopnight30: enforce that exact shape — anything else could
     never verify at redemption and only burned the issued code. */
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || (params.code_challenge_method && params.code_challenge_method !== 'S256')) {
    return { error: 'invalid_request' };
  }
  const registered = clientRedirectUris(client);
  let redirectUri = String(params.redirect_uri || '');
  if (redirectUri) {
    if (!redirectUriAllowed(registered, redirectUri)) return { error: 'invalid_redirect' };
  } else if (registered.length === 1) {
    redirectUri = registered[0];
  } else {
    return { error: 'invalid_redirect' };
  }
  /* loopnight30: a scope parameter naming only unknown scopes used
     to fall back to granting 'read' — a scope the client never
     asked for. Absent scope still defaults; present-but-unknown
     is invalid_scope. */
  if (params.scope !== undefined && String(params.scope).trim() && !normalizeScope(params.scope)) {
    return { error: 'invalid_scope' };
  }
  const scope = normalizeScope(params.scope) || 'read';
  let aud = mcpResourceOf(ctx.cfg);
  if (params.resource) {
    if (!knownResources(ctx.cfg).includes(String(params.resource))) return { error: 'invalid_target' };
    aud = String(params.resource);
  }
  return {
    client, clientId, redirectUri, scope, aud,
    state: String(params.state || '').slice(0, 512), /* loopnight24: reflected into ticket + redirect */
    codeChallenge: challenge,
  };
}

function redirectWithParams(ctx, uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return ctx.redirect(u.toString());
}

function errorPage(ctx, l) {
  const body = `<div class="narrow" style="padding:70px 20px;text-align:center">
    <h1 style="font-size:26px">${esc(l.errTitle)}</h1>
    <p class="mut" style="margin-top:12px;line-height:1.7">${esc(l.errBody)}</p>
  </div>`;
  return ctx.html(400, page({ ...ctx, site: 'auth', title: l.errTitle, body }));
}

function consentPage(ctx, l, v) {
  const host = (() => { try { return new URL(v.redirectUri).host; } catch { return v.redirectUri; } })();
  const scopes = scopeSet(v.scope);
  const scopeLines = [
    scopes.has('read') ? l.scopeRead : '',
    scopes.has('run') ? l.scopeRun : '',
    scopes.has('input') ? l.scopeInput : '',
    scopes.has('tools') ? l.scopeTools : '',
    scopes.has('files') ? l.scopeFiles : '',
  ].filter(Boolean);
  const hidden = {
    client_id: v.clientId, redirect_uri: v.redirectUri, state: v.state,
    scope: v.scope, code_challenge: v.codeChallenge, code_challenge_method: 'S256',
    resource: v.aud, response_type: 'code',
    ticket: sealConsentTicket(ctx.cfg, v, siteSubject(ctx.user.id)),
  };
  const hiddenHtml = Object.entries(hidden).map(([k, val]) => `<input type="hidden" name="${esc(k)}" value="${esc(val)}">`).join('');
  const body = `<div class="narrow" style="max-width:560px;margin:0 auto;padding:56px 20px">
    <h1 style="font-size:26px;line-height:1.35">${esc(l.consentTitle.replace('{app}', () => v.client.name || v.clientId))}</h1>
    <p class="mut" style="margin-top:10px">${esc(l.consentIntro.replace('{app}', () => v.client.name || v.clientId))}</p>
    <p class="small" style="margin-top:6px">${esc(l.signedInAs.replace('{email}', () => ctx.user.email || ''))}</p>
    <div class="card" style="margin-top:20px">
      <p class="kicker" style="margin-bottom:8px">${esc(l.scopeHead)}</p>
      <ul style="margin:0;padding-left:18px;display:grid;gap:8px">${scopeLines.map((s) => `<li class="small" style="line-height:1.6">${esc(s)}</li>`).join('')}</ul>
      <p class="small" style="margin-top:14px;line-height:1.65">${esc(l.botScopeNote)}</p>
      ${v.client.source === 'dcr' ? `<p class="small" style="margin-top:10px;line-height:1.65">${esc(l.dcrNote)}</p>` : ''}
      <p class="small mut" style="margin-top:10px">${esc(l.redirectNote.replace('{host}', () => host))}</p>
    </div>
    <form method="post" action="/oauth/authorize" style="margin-top:22px;display:flex;gap:12px">
      ${hiddenHtml}
      <button class="btn" type="submit" name="decision" value="approve">${esc(l.approveBtn)}</button>
      <button class="btn danger" type="submit" name="decision" value="deny">${esc(l.denyBtn)}</button>
    </form>
  </div>`;
  return ctx.html(200, page({ ...ctx, site: 'auth', title: l.metaT, body }));
}

async function authorizeGet(ctx) {
  const l = pick('oauth', ctx.lang);
  const v = await validateAuthorize(ctx, ctx.query);
  if (v.error) return errorPage(ctx, l);
  if (!ctx.user) {
    const self = `${issuerOf(ctx.cfg)}${ctx.req.url}`;
    return ctx.redirect(`/?next=${encodeURIComponent(self)}`);
  }
  return consentPage(ctx, l, v);
}

async function authorizePost(ctx) {
  const l = pick('oauth', ctx.lang);
  if (!ctx.user) return errorPage(ctx, l);
  const subject = siteSubject(ctx.user.id);
  // Authority comes from the sealed consent ticket, never from the form's
  // copies of the parameters (see sealConsentTicket). The client row is
  // still re-read so a client banned between GET and POST cannot complete.
  const t = openConsentTicket(ctx.cfg, ctx.form.ticket, subject);
  if (!t) return errorPage(ctx, l);
  if (!consumeTicket(String(ctx.form.ticket).split('.')[1] || '', Number(t.exp || 0))) return errorPage(ctx, l); /* loopnight24 */
  const client = await resolveClient(ctx.db, t.cid);
  if (!client || !redirectUriAllowed(clientRedirectUris(client), t.red)) return errorPage(ctx, l);
  if (ctx.form.decision !== 'approve') {
    return redirectWithParams(ctx, t.red, { error: 'access_denied', state: t.state });
  }
  const code = issueCode(ctx.db, {
    clientId: t.cid, subject, redirectUri: t.red,
    scope: t.scope, codeChallenge: t.chal, aud: t.aud,
  });
  audit(ctx.db, subject, 'oauth_code_issued', `client=${t.cid} scope=${t.scope} aud=${t.aud}`);
  return redirectWithParams(ctx, t.red, { code, state: t.state });
}

// Client authentication for the token/revoke endpoints: confidential clients
// must present their secret (Basic or form); public clients identify by
// client_id alone (PKCE is their proof at code exchange).
async function authenticateClient(ctx) {
  const form = ctx.form || {};
  let clientId = String(form.client_id || '');
  let secret = String(form.client_secret || '');
  const basic = String(ctx.req.headers.authorization || '');
  if (basic.startsWith('Basic ') && basic.length <= 8192) {
    try {
      const decoded = Buffer.from(basic.slice(6), 'base64').toString('utf8');
      /* loopnight30: split on the LAST colon — a CIMD client_id is a
         URL (https://host/…) whose own colons made the first-colon
         split resolve client "https" and fail every confidential
         CIMD token call; our issued secrets are base64url (no
         colon), so the last colon is the separator. RFC 6749
         §2.3.1 form-encoding is undone per component. Also fill
         from Basic even when the form carried client_id alone. */
      const idx = decoded.lastIndexOf(':');
      if (idx > 0) {
        const dec = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } };
        if (!clientId) clientId = dec(decoded.slice(0, idx));
        if (!secret) secret = dec(decoded.slice(idx + 1));
      }
    } catch { /* fall through */ }
  }
  if (!clientId) return { error: 'invalid_client' };
  const client = await resolveClient(ctx.db, clientId);
  if (!client) return { error: 'invalid_client' };
  if (client.client_type === 'confidential' && !verifyClientSecret(client, secret)) {
    return { error: 'invalid_client' };
  }
  return { client, clientId };
}

async function tokenPost(ctx) {
  const form = ctx.form || {};
  const auth = await authenticateClient(ctx);
  if (auth.error) return oauthError(ctx, 401, 'invalid_client');
  const { clientId } = auth;
  const grantType = String(form.grant_type || '');
  if (grantType === 'authorization_code') {
    const r = redeemCode(ctx.db, {
      code: String(form.code || ''), clientId,
      redirectUri: String(form.redirect_uri || ''),
      codeVerifier: String(form.code_verifier || ''),
    });
    if (!r.ok) return oauthError(ctx, 400, 'invalid_grant');
    const pair = issueTokenFamily(ctx.db, {
      clientId, subject: r.subject, scope: r.scope,
      aud: r.aud || mcpResourceOf(ctx.cfg), ip: ctx.ip, ua: ctx.ua,
    });
    audit(ctx.db, r.subject, 'oauth_token_issued', `client=${clientId} scope=${r.scope}`);
    return ctx.json(200, {
      access_token: pair.accessToken, token_type: 'Bearer',
      expires_in: pair.expiresIn, refresh_token: pair.refreshToken, scope: r.scope,
    });
  }
  if (grantType === 'refresh_token') {
    const r = rotateRefreshToken(ctx.db, ctx.cfg, {
      refreshToken: String(form.refresh_token || ''), clientId, ip: ctx.ip, ua: ctx.ua,
    });
    if (!r.ok) return oauthError(ctx, 400, 'invalid_grant', r.error === 'reuse_detected' ? 'refresh token reuse detected; the token family was revoked' : '');
    return ctx.json(200, {
      access_token: r.accessToken, token_type: 'Bearer',
      expires_in: r.expiresIn, refresh_token: r.refreshToken, scope: r.scope,
    });
  }
  return oauthError(ctx, 400, 'unsupported_grant_type');
}

async function revokePost(ctx) {
  const form = ctx.form || {};
  // RFC 7009: the endpoint answers 200 even for unknown tokens. A named
  // confidential client must still authenticate before revoking anything.
  if (form.client_id) {
    const auth = await authenticateClient(ctx);
    if (auth.error) return oauthError(ctx, 401, 'invalid_client');
  }
  revokeToken(ctx.db, ctx.cfg, String(form.token || ''), 'oauth:revoke');
  return ctx.json(200, {});
}

async function registerPost(ctx) {
  if (!dcrRateOk(ctx.ip)) return oauthError(ctx, 429, 'temporarily_unavailable');
  const form = ctx.form || {};
  const grantTypes = Array.isArray(form.grant_types) ? form.grant_types.map(String) : ['authorization_code'];
  const responseTypes = Array.isArray(form.response_types) ? form.response_types.map(String) : ['code'];
  if (!grantTypes.includes('authorization_code') || !responseTypes.includes('code')) {
    return oauthError(ctx, 400, 'invalid_client_metadata');
  }
  const r = registerClientDcr(ctx.db, {
    clientName: String(form.client_name || ''),
    redirectUris: Array.isArray(form.redirect_uris) ? form.redirect_uris : [],
    tokenEndpointAuthMethod: String(form.token_endpoint_auth_method || 'none'),
  });
  if (!r.ok) return oauthError(ctx, 400, 'invalid_redirect_uri');
  audit(ctx.db, 'oauth:dcr', 'oauth_client_registered', `client=${r.clientId}`);
  /* loopnight30: the 201 echo carried the raw client_name (up to
     the 64KB body cap) and the raw redirect_uris array, while the
     stored row holds the cleaned name and deduped URIs — echo
     what was actually registered. */
  return ctx.json(201, {
    client_id: r.clientId,
    ...(r.clientSecret ? { client_secret: r.clientSecret } : {}),
    client_name: String(form.client_name || '').slice(0, 120),
    redirect_uris: [...new Set((Array.isArray(form.redirect_uris) ? form.redirect_uris : []).map(String))].slice(0, 10),
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: String(form.token_endpoint_auth_method || 'none'),
  });
}

function grantsPage(ctx) {
  const l = pick('oauth', ctx.lang);
  if (!ctx.user) return ctx.redirect('/');
  const subject = siteSubject(ctx.user.id);
  const grants = listGrantsForSubject(ctx.db, subject);
  const scopeLabel = (scope) => scopeSet(scope).size
    ? [...scopeSet(scope)].map((s) => ({ read: l.scopeRead, run: l.scopeRun, input: l.scopeInput, tools: l.scopeTools, files: l.scopeFiles }[s] || s)).join('；')
    : '';
  const rows = grants.length ? grants.map((g) => `<div class="card" style="margin-top:14px">
      <h3 class="card-t">${esc(g.clientName)}</h3>
      <p class="small mut" style="margin-top:6px">${esc(l.grantsScopesLabel)}：${esc(scopeLabel(g.scope))}</p>
      <p class="small mut" style="margin-top:4px">${(() => { const parts = String(l.grantsSince).split('{date}'); return esc(parts[0] || '') + (bwTs(g.firstAt, 'date') || '—') + esc(parts.slice(1).join('{date}')); })()}</p>
      <form method="post" action="/oauth/grants/revoke" style="margin-top:10px" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(l.grantsRevoke)}：${esc(g.clientName)}" data-confirm-ok="${esc(l.grantsRevoke)}">
        <input type="hidden" name="client_id" value="${esc(g.clientId)}">
        <button class="btn sm danger" type="submit">${esc(l.grantsRevoke)}</button>
      </form>
    </div>`).join('')
    : `<p class="mut" style="margin-top:16px">${esc(l.grantsEmpty)}</p>`;
  const body = `<div class="narrow" style="max-width:640px;margin:0 auto;padding:56px 20px">
    <p class="tiny" style="margin:0 0 10px"><a href="/account">← ${esc(l.backToAccount)}</a></p>
    <h1 style="font-size:28px">${esc(l.grantsTitle)}</h1>
    <p class="mut" style="margin-top:10px;line-height:1.7">${esc(l.grantsIntro)}</p>
    ${ctx.query.revoked === '1' ? `<p class="small" style="margin-top:14px">${esc(l.revokedFlash)}</p>` : ''}
    ${ctx.query.revoked === '0' ? `<div class="alert err" style="margin-top:14px">${esc(l.revokeNotDone150)}</div>` : ''}
    ${rows}
  </div>`;
  return ctx.html(200, page({ ...ctx, site: 'auth', title: l.metaT, body }));
}

function grantsRevokePost(ctx) {
  if (!ctx.user) return ctx.redirect('/');
  const clientId = String(ctx.form.client_id || '');
  /* loop150: empty/unknown/already-revoked client still flashed
     "disconnected". Only a real revocation says so. */
  const n150 = clientId ? revokeClientForSubject(ctx.db, ctx.cfg, siteSubject(ctx.user.id), clientId, `u:${ctx.user.id}`) : 0;
  return ctx.redirect(`/oauth/grants?revoked=${n150 ? '1' : '0'}`);
}

function asMetadata(ctx) {
  const issuer = issuerOf(ctx.cfg);
  return ctx.json(200, {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: OAUTH_SCOPES,
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    subject_types_supported: ['public'],
    service_documentation: `https://docs.${ctx.cfg.rootDomain || 'botswork.me'}/connect`,
  });
}

export const oauthRoutes = [
  ['GET', /^\/\.well-known\/oauth-authorization-server$/, (ctx) => asMetadata(ctx)],
  ['GET', /^\/oauth\/authorize$/, (ctx) => authorizeGet(ctx)],
  ['POST', /^\/oauth\/authorize$/, (ctx) => authorizePost(ctx)],
  ['POST', /^\/oauth\/token$/, (ctx) => tokenPost(ctx)],
  ['POST', /^\/oauth\/revoke$/, (ctx) => revokePost(ctx)],
  ['POST', /^\/oauth\/register$/, (ctx) => registerPost(ctx)],
  ['GET', /^\/oauth\/grants$/, (ctx) => grantsPage(ctx)],
  ['POST', /^\/oauth\/grants\/revoke$/, (ctx) => grantsRevokePost(ctx)],
];
