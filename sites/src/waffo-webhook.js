// Waffo webhook face (botpay dual-track): POST /webhooks/waffo — a public
// machine face like Creem's, but authenticated Waffo's way: there is no
// signing secret; the RSA-SHA256 signature in X-Waffo-Signature over the
// RAW body is verified against the platform's per-environment Webhook
// Public Key (see src/waffo.js). Fail-closed: with no public key
// configured the face does not exist (404). After verification, the signed
// envelope's storeId and mode must match this endpoint's own — the
// official SDK example answers 403 there. Intercepted in server.js before
// every site layer, like the other machine faces.
import { diagnoseWaffoSignatureAny, normalizeWaffoEvent, handleWaffoEvent, waffoSettings } from './waffo.js';
import { storeWaffoCapture } from './waffo-capture.js';

export const WAFFO_WEBHOOK_PATH = '/webhooks/waffo';
/* loopnight20: bad-signature rejections are unauthenticated and
   unbounded; one console line per request lets a flooder grow the
   pm2 log without limit. At most one line per minute per reason. */
const rejectLogAt = new Map(); // reason -> ts
function rejectLogDue(reason) {
  const now = Date.now();
  if (now - (rejectLogAt.get(reason) || 0) < 60000) return false;
  rejectLogAt.delete(reason); rejectLogAt.set(reason, now);
  if (rejectLogAt.size > 100) rejectLogAt.delete(rejectLogAt.keys().next().value);
  return true;
}
const BODY_CAP = 256 * 1024;

export function createWaffoWebhook({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }

  async function handle(req, res) {
    if (req.method !== 'POST') { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    const s = waffoSettings(cfg);
    // Fail-closed: no public key OR no store id -> the face does not exist
    // (without the store id the foreign-store check would be fail-open).
    if (!s.webhookPublicKey || !s.storeId) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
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
    // T-224 forensic capture: persist the REAL delivery (raw headers +
    // raw body, exactly as received) together with the verifier's
    // verdict BEFORE answering — synthetic events proved nothing in
    // T-221, so every real byte is evidence now. Capture failures must
    // never break the face.
    const diag = diagnoseWaffoSignatureAny(s.webhookPublicKeys, raw, req.headers['x-waffo-signature']);
    if (diag.ok && diag.viaFallback) {
      // The configured key did not verify but the environment's
      // builtin platform key did (T-224): accept, but shout about it —
      // the configured value is wrong or stale and ops should fix it.
      console.error(`[botswork-sites] waffo webhook verified via BUILTIN fallback key fp=${diag.matchedKeyFp} (configured key fp=${diag.keyFp || ''} did not verify)`);
    }
    try {
      storeWaffoCapture(cfg, {
        kind: 'waffo-capture', v: 1,
        receivedAt: new Date().toISOString(),
        remote: req.socket?.remoteAddress || '',
        method: req.method,
        url: req.url,
        rawHeaders: Array.isArray(req.rawHeaders) ? req.rawHeaders : [],
        headers: req.headers || {},
        body: raw.toString('utf8'),
        bodyBytes: raw.length,
        verdict: {
          ok: diag.ok,
          reason: diag.reason,
          detail: diag.detail || '',
          keyFp: diag.keyFp || '',
          matchedKeyFp: diag.matchedKeyFp || '',
          viaFallback: Boolean(diag.viaFallback),
          tDeltaMs: diag.tDeltaMs ?? null,
          tDeltaIfSecondsMs: diag.tDeltaIfSecondsMs ?? null,
        },
      });
    } catch { /* forensics serve the face, never break it */ }
    if (!diag.ok) {
      if (rejectLogDue(diag.reason)) console.error(`[botswork-sites] waffo webhook rejected reason=${diag.reason} detail=${diag.detail || ''} keyFp=${diag.keyFp || ''} tDeltaMs=${diag.tDeltaMs ?? ''} tDeltaIfSecondsMs=${diag.tDeltaIfSecondsMs ?? ''}`);
      send(res, 401, { ok: false, error: 'bad_signature' });
      return true;
    }
    let payload;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { send(res, 400, { ok: false, error: 'bad_json' }); return true; }
    const evt = normalizeWaffoEvent(payload);
    if (!evt) { send(res, 400, { ok: false, error: 'bad_event' }); return true; }
    // Signed but not ours: a different store's (or the other environment's)
    // event must never reach the handlers.
    if (evt.storeId !== s.storeId || evt.mode !== s.mode) { /* loopnight20: missing storeId/mode used to fail open; the signed envelope always carries both (real captures 8/8), and a foreign store's signed event replayed here must never pass on an absent field */
      send(res, 403, { ok: false, error: 'foreign_store' });
      return true;
    }
    try {
      const r = await handleWaffoEvent(db, cfg, evt);
      if (!r.ok) {
        // Grant/flag failure: non-200 so Waffo retries; the event was not
        // recorded and the claim was rolled back, so the retry can land.
        console.error('[botswork-sites] waffo webhook grant failed', evt.type, r.error);
        return send(res, 500, { ok: false, error: 'processing_failed' });
      }
      return send(res, 200, { ok: true, action: r.action, duplicate: Boolean(r.duplicate) });
    } catch (e) {
      // Non-200 makes Waffo retry (3 retries, exponential backoff); the
      // handlers are idempotent, so a retry after a partial failure
      // converges.
      console.error('[botswork-sites] waffo webhook processing failed', e);
      return send(res, 500, { ok: false, error: 'processing_failed' });
    }
  }

  return handle;
}
