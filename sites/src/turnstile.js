// Cloudflare Turnstile (T-120, user order 2026-11-17; scope narrowed by the user the same day to
// the sign-in form; T-120b, user order 2026-11-18, extended it to the register form):
// ONE key set (the "login" set below) covers both the sign-in and register forms — Turnstile keys
// bind per domain, so one pair serves every form on the domain. The site-wide full-page challenge
// already exists at the CF edge (the T-106 setup: full-page challenge + Skip exemptions for the
// icon paths) and is not duplicated here.
// Shape: the widget lives inside the form and the server verifies the token via siteverify.
// This is not an edge interception — pages render normally, only the form carries the widget.
// Keys are read live from the HQ settings table (entered by the user in HQ; this module only reads):
//   turnstileLoginSiteKey / turnstileLoginSecretKey
// The challenge is enabled only when BOTH keys are present. While unconfigured it renders no
// widget and gates nothing, so the site keeps working before the keys are filled in (and a
// half-filled set can never lock everyone out).
// Relationship to older code: the retired T-45-era Turnstile hook in mailer.js stays unused; the
// in-house arithmetic check (src/human.js) is a separate gate and is not replaced by this module.
import { getSetting } from './settings.js';
import { esc } from './chrome.js';

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const API_JS = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
const SITE_KEY_SETTING = 'turnstileLoginSiteKey';
const SECRET_SETTING = 'turnstileLoginSecretKey';

export function turnstileConfig(db) {
  // Preview instances (BOTSWORK_PREVIEW_PREFIX set, e.g. the /deta test face) never carry the
  // challenge — user order 2026-11-23: the preview face exists only for testing and the check
  // kept the test browser out. Production processes never set the prefix env, so this gate
  // cannot weaken the production sign-in/register forms that share the same settings table.
  if (String(process.env.BOTSWORK_PREVIEW_PREFIX || '').trim()) return { siteKey: '', secret: '' };
  return {
    siteKey: String(getSetting(db, SITE_KEY_SETTING) || '').trim(),
    secret: String(getSetting(db, SECRET_SETTING) || '').trim(),
  };
}

export function turnstileEnabled(db) {
  const { siteKey, secret } = turnstileConfig(db);
  return Boolean(siteKey && secret);
}

// Widget markup for the sign-in / register forms: drop the returned HTML inside the <form>; the widget's
// hidden response field (cf-turnstile-response) is submitted with the form automatically.
// Returns '' while the key set is unconfigured.
export function turnstileWidget(db) {
  if (!turnstileEnabled(db)) return '';
  const { siteKey } = turnstileConfig(db);
  return `<div class="field"><div class="cf-turnstile" data-sitekey="${esc(siteKey)}"></div></div><script src="${API_JS}" async defer></script>`;
}

// Server-side verification. Outcomes:
//   unconfigured       -> { ok: true, skipped: true } (no gating at all)
//   token missing      -> { ok: false, error: 'turnstile', reason: 'missing' } (fetch never called)
//   CF rejects token   -> { ok: false, error: 'turnstile', reason: 'invalid' }
//   CF unreachable /   -> { ok: false, error: 'turnstile', reason: 'service' } — fail-closed, but
//   bad reply             logged distinctly from an invalid token so an outage is diagnosable.
// Callers surface only the generic error to the user; the reason stays server-side.
export async function verifyTurnstileToken(db, { token, ip = '', fetchImpl } = {}) {
  if (!turnstileEnabled(db)) return { ok: true, skipped: true };
  const { secret } = turnstileConfig(db);
  const cleanToken = String(token || '').trim(); /* loop133: padded tokens were forwarded verbatim and rejected by CF */
  if (!cleanToken || cleanToken.length > 4096) {
    /* loopnight30: an unbounded token was forwarded to siteverify
       verbatim; real Turnstile tokens are ~2KB. */
    console.warn('[turnstile:login] rejected: no token submitted');
    return { ok: false, error: 'turnstile', reason: 'missing' };
  }
  const doFetch = fetchImpl || globalThis.fetch;
  let data;
  try {
    const res = await doFetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: cleanToken, ...(ip ? { remoteip: ip } : {}) }), /* loop133 */
      signal: AbortSignal.timeout(10_000),
      redirect: 'error', /* loopnight35: secret rides in the POST body; a redirect must not carry it elsewhere */
    });
    if (!res || !res.ok) throw new Error(`siteverify HTTP ${res ? res.status : 'no response'}`);
    data = await res.json();
  } catch (e) {
    console.error(`[turnstile:login] siteverify unavailable (service fault, failing closed): ${e?.message || e}`);
    return { ok: false, error: 'turnstile', reason: 'service' };
  }
  if (data?.success === true) return { ok: true };
  /* loopnight30: error-codes went to the log unsanitized/unbounded. */
  const codes = Array.isArray(data?.['error-codes'])
    ? data['error-codes'].slice(0, 8).map((c) => String(c).replace(/[^a-z0-9-]/gi, '').slice(0, 64)).join(',')
    : 'unknown';
  console.warn(`[turnstile:login] token rejected by Cloudflare: ${codes}`);
  return { ok: false, error: 'turnstile', reason: 'invalid' };
}
