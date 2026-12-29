// NOWPayments IPN face (botpay dual-track): POST /webhooks/nowpayments —
// a public machine face like Creem's, authenticated by the HMAC-SHA512
// signature over the key-sorted body (header x-nowpayments-sig, see
// src/nowpayments.js). Fail-closed: with no IPN secret configured the face
// does not exist (404). The documented sender-IP list is CHECKED but not
// a hard gate (Fable review 2026-11-30, finding 4): a provider IP rotation
// must never silently kill every IPN, so a direct public peer outside the
// list is audited loudly and the SIGNATURE remains the authenticity gate
// (a mismatch still answers 401 below). Behind nginx the peer is the
// loopback proxy anyway, where the list cannot apply. Intercepted in
// server.js before every site layer, like the other machine faces.
import { verifyNowPaymentsSignature, handleNpEventRouted, nowPaymentsSettings, NOWPAYMENTS_IPN_IPS } from './nowpayments.js';
import { audit } from './db.js';

export const NOWPAYMENTS_WEBHOOK_PATH = '/webhooks/nowpayments';
/* loopnight20: the foreign-sender alarm audited + logged on EVERY
   request from an unlisted peer — an unauthenticated flooder could
   grow audit_log and the pm2 log without limit using the alarm
   itself. At most one alarm per minute per peer (the signature
   gate below is unchanged). */
const foreignAlarmAt = new Map(); // peer -> ts
function foreignAlarmDue(peer) {
  const now = Date.now();
  if (now - (foreignAlarmAt.get(peer) || 0) < 60000) return false;
  foreignAlarmAt.delete(peer); foreignAlarmAt.set(peer, now);
  if (foreignAlarmAt.size > 10000) foreignAlarmAt.delete(foreignAlarmAt.keys().next().value);
  return true;
}
const BODY_CAP = 256 * 1024;

function isLoopbackOrPrivate(ip) {
  const s = String(ip || '').replace(/^::ffff:/, '');
  return s === '127.0.0.1' || s === '::1' || s.startsWith('10.') || s.startsWith('192.168.')
    || /^172\.(1[6-9]|2\d|3[01])\./.test(s);
}

export function npSenderAllowed(req) {
  const peer = req.socket?.remoteAddress || '';
  if (isLoopbackOrPrivate(peer)) return true;
  return NOWPAYMENTS_IPN_IPS.includes(String(peer).replace(/^::ffff:/, ''));
}

export function createNowPaymentsWebhook({ db, cfg, fetchImpl } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }

  async function handle(req, res) {
    if (req.method !== 'POST') { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    const s = nowPaymentsSettings(cfg);
    if (!s.ipnSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!npSenderAllowed(req) && foreignAlarmDue(req.socket?.remoteAddress || '')) {
      // Not a rejection — an alarm. See the header comment (finding 4).
      try { audit(db, 'nowpayments:ipn', 'nowpayments_ipn_foreign_sender', `peer=${req.socket?.remoteAddress || ''} not in the documented sender list — signature still required`); } catch { /* audit must never break the face */ }
      console.error('[botswork-sites] nowpayments ipn from unlisted sender', req.socket?.remoteAddress);
    }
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
    let payload;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { send(res, 400, { ok: false, error: 'bad_json' }); return true; }
    // The signature is over the parsed body's canonical re-serialization,
    // so verification happens after parsing (unlike the raw-body faces).
    if (!verifyNowPaymentsSignature(s.ipnSecret, payload, req.headers['x-nowpayments-sig'])) {
      send(res, 401, { ok: false, error: 'bad_signature' });
      return true;
    }
    try {
      const r = await handleNpEventRouted(db, cfg, payload, Date.now(), fetchImpl);
      if (!r.ok) {
        // Grant/flag failures answer 500 so NOWPayments retries (the event
        // was not recorded; the claim was rolled back). A malformed event
        // is a plain 400 — retrying it would never help.
        if (r.error === 'grant_failed' || r.error === 'flag_failed') {
          console.error('[botswork-sites] nowpayments ipn grant failed', r.error);
          return send(res, 500, { ok: false, error: 'processing_failed' });
        }
        return send(res, 400, { ok: false, error: r.action });
      }
      return send(res, 200, { ok: true, action: r.action, duplicate: Boolean(r.duplicate) });
    } catch (e) {
      // Non-200 makes NOWPayments retry the IPN; the handlers are
      // idempotent, so a retry after a partial failure converges.
      console.error('[botswork-sites] nowpayments ipn processing failed', e);
      return send(res, 500, { ok: false, error: 'processing_failed' });
    }
  }

  return handle;
}
