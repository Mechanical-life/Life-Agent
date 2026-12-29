// Creem webhook face (botpay P1): POST /webhooks/creem — the one public
// machine face of this process. Creem's servers call it, so unlike the
// /internal faces it cannot demand a loopback peer; its authentication is
// the HMAC-SHA256 signature over the RAW body (header creem-signature,
// secret per endpoint and mode — see src/creem.js). Fail-closed: with no
// webhook secret configured the face does not exist (404), exactly like
// the other unconfigured channels. Intercepted in server.js before every
// site layer (host parsing / sessions / CSRF), because the caller sends
// none of those.
import { verifyCreemSignature, normalizeCreemEvent, handleCreemEvent } from './creem.js';

export const CREEM_WEBHOOK_PATH = '/webhooks/creem';
const BODY_CAP = 256 * 1024;

export function createCreemWebhook({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }

  async function handle(req, res) {
    if (req.method !== 'POST') { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    const secret = String(cfg.creemWebhookSecret || '');
    if (!secret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    // The signature covers the raw bytes — read first, verify, THEN parse.
    const chunks = [];
    let size = 0;
    let tooBig = false;
    /* loopnight18: machine caller, 256KB cap — 30s body deadline so
       a trickling sender cannot hold the socket for 300s. */
    const deadline = setTimeout(() => { try { req.destroy(new Error('body timeout')); } catch { /* gone */ } }, 30000);
    try {
      for await (const c of req) {
        size += c.length;
        if (size > BODY_CAP) { tooBig = true; break; }
        chunks.push(c);
      }
    } finally { clearTimeout(deadline); }
    if (tooBig) { send(res, 413, { ok: false, error: 'too_large' }); return true; }
    const raw = Buffer.concat(chunks);
    if (!verifyCreemSignature(secret, raw, req.headers['creem-signature'])) {
      send(res, 401, { ok: false, error: 'bad_signature' });
      return true;
    }
    let payload;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { send(res, 400, { ok: false, error: 'bad_json' }); return true; }
    const evt = normalizeCreemEvent(payload);
    if (!evt) { send(res, 400, { ok: false, error: 'bad_event' }); return true; }
    try {
      const r = handleCreemEvent(db, cfg, evt);
      if (!r.ok) {
        // Grant/flag failure: non-200 so Creem retries; the event was not
        // recorded and the claim was rolled back, so the retry can land.
        console.error('[botswork-sites] creem webhook grant failed', evt.eventType || evt.type, r.error);
        return send(res, 500, { ok: false, error: 'processing_failed' });
      }
      return send(res, 200, { ok: true, action: r.action, duplicate: Boolean(r.duplicate) });
    } catch (e) {
      // Non-200 makes Creem retry (5 attempts over ~24h); the handlers are
      // idempotent, so a retry after a partial failure converges.
      console.error('[botswork-sites] creem webhook processing failed', e);
      return send(res, 500, { ok: false, error: 'processing_failed' });
    }
  }

  return handle;
}
