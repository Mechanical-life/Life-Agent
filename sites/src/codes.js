// Email verification-code channel (shared by sign-up / recovery / email change): 6-digit codes, valid 10 minutes, 60-second resend cooldown,
// daily caps per email / per IP; codes are stored as HMAC hashes (never plaintext).
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_RESEND_MS = 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
const DAY_MS = 24 * 3600 * 1000;

let fallbackKey = null;
function hmacKey(cfg) {
  if (cfg.codeHmacKey) return cfg.codeHmacKey;
  if (!fallbackKey) fallbackKey = randomBytes(32).toString('hex');
  return fallbackKey;
}
const codeHmac = (cfg, email, purpose, code) =>
  createHmac('sha256', hmacKey(cfg)).update(`${email}|${purpose}|${code}`).digest('hex');

// Issue a code: check quotas first, then persist (any older code is invalidated). Returns { ok, code } or { ok:false, error, retryAfterSec }
export function issueCode(db, cfg, { email, purpose, ip = '' }) {
  const now = Date.now();
  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  /* loopnight24: invalidate+insert+log as one IMMEDIATE unit — two
     processes issuing at once could each leave a live code (the
     second invalidate ran before the first insert landed), and a
     crash between insert and log skipped the daily quota record.
     loopnight30: the cooldown/daily-quota reads moved inside the
     same unit — checked outside, two processes both passed the
     quota gate before either logged its send. */
  db.exec('BEGIN IMMEDIATE');
  try {
    const last = db.prepare('SELECT created_at FROM email_codes WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1').get(email, purpose);
    if (last && now - last.created_at < CODE_RESEND_MS) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'cooldown', retryAfterSec: Math.ceil((CODE_RESEND_MS - (now - last.created_at)) / 1000) };
    }
    /* loop133: a garbage limit ('abc'/NaN) made every >= comparison
       false = unlimited sends; config already sanitises, fail to the
       documented defaults here too. */
    const emailLimit = Number.isFinite(cfg.codeDailyEmailLimit) && cfg.codeDailyEmailLimit > 0 ? cfg.codeDailyEmailLimit : 10;
    const ipLimit = Number.isFinite(cfg.codeDailyIpLimit) && cfg.codeDailyIpLimit > 0 ? cfg.codeDailyIpLimit : 20;
    const emailCount = db.prepare('SELECT COUNT(*) AS n FROM code_send_log WHERE email = ? AND created_at > ?').get(email, now - DAY_MS).n;
    if (emailCount >= emailLimit) { db.exec('ROLLBACK'); return { ok: false, error: 'daily_email' }; }
    if (ip) {
      const ipCount = db.prepare('SELECT COUNT(*) AS n FROM code_send_log WHERE ip = ? AND created_at > ?').get(ip, now - DAY_MS).n;
      if (ipCount >= ipLimit) { db.exec('ROLLBACK'); return { ok: false, error: 'daily_ip' }; }
    }
    db.prepare('UPDATE email_codes SET consumed = 1 WHERE email = ? AND purpose = ? AND consumed = 0').run(email, purpose);
    db.prepare('INSERT INTO email_codes (email, purpose, code_hmac, created_at, expires_at) VALUES (?,?,?,?,?)')
      .run(email, purpose, codeHmac(cfg, email, purpose, code), now, now + CODE_TTL_MS);
    db.prepare('INSERT INTO code_send_log (email, ip, created_at) VALUES (?,?,?)').run(email, ip, now);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return { ok: true, code };
}

/* loopcont1: the mail carrying a just-issued code failed to send.
   Void that exact code and its send-log row, so the user can retry
   immediately instead of hitting the 60s cooldown / daily cap for a
   code that never left the building. Matched by HMAC — only the
   code we just minted can be voided this way. */
export function voidIssuedCode(db, cfg, { email, purpose, code, ip = '' }) {
  const h = codeHmac(cfg, email, purpose, String(code || ''));
  /* loop133: the send-log refund deleted the LATEST log for email+ip,
     which may belong to a later other-purpose send — refunding that
     send's quota and erasing its record. issueCode stamps code row
     and log row with the same ms; match on it. */
  const row = db.prepare('SELECT id, created_at FROM email_codes WHERE email = ? AND purpose = ? AND code_hmac = ? AND consumed = 0 ORDER BY id DESC LIMIT 1')
    .get(email, purpose, h);
  const del = row
    ? db.prepare('DELETE FROM email_codes WHERE id = ? AND consumed = 0').run(row.id)
    : { changes: 0 };
  if (del.changes) {
    db.prepare(`DELETE FROM code_send_log WHERE id = (
      SELECT id FROM code_send_log WHERE email = ? AND ip = ? AND created_at = ? ORDER BY id DESC LIMIT 1)`).run(email, ip, row.created_at);
  }
  return { ok: Boolean(del.changes) };
}

// Verify a code: the latest unconsumed, unexpired code is authoritative; wrong attempts are counted and the code is voided after 5. A successful check consumes it.
/* loopnight37: codes pasted from mail/SMS often arrive spaced
   ("123 456"), hyphenated, or fullwidth (１２３４５６ from a CJK IME) —
   each counted as a wrong attempt and five pastes voided the code.
   Normalise shape only; the HMAC still decides. */
/* loopnight42: digit shapes were folded unevenly — human.js folded
   Arabic-Indic/Extended (ar/fa keyboards) but email codes and TOTP
   only folded fullwidth, so an ar/hi user typing the code on a
   local keyboard burned a wrong attempt per try and five tries
   voided the code. One fold for every numeric-code face:
   fullwidth, Arabic-Indic, Extended Arabic-Indic, Devanagari. */
export function foldDigitShapes(v) {
  return String(v ?? '')
    .replace(/[\uFF10-\uFF19]/g, (c) => String(c.charCodeAt(0) - 0xFF10))
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0))
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966));
}
export function normalizeCodeInput(code) {
  return foldDigitShapes(code).replace(/[\s\-]/g, '');
}
export function verifyCode(db, cfg, { email, purpose, code }) {
  const row = db.prepare('SELECT * FROM email_codes WHERE email = ? AND purpose = ? AND consumed = 0 ORDER BY id DESC LIMIT 1')
    .get(email, purpose);
  if (!row) return { ok: false, error: 'nocode' };
  /* loop133: garbage-shaped rows failed open — a text expires_at made
     the expiry comparison NaN-false (immortal code) and a text
     attempts was never >= the cap nor incremented by the conditional
     UPDATE (text sorts above integers), i.e. unlimited guesses.
     Non-numeric shapes fail closed with the existing errors. */
  if (typeof row.expires_at !== 'number' || !Number.isFinite(row.expires_at) || Date.now() > row.expires_at) return { ok: false, error: 'expired' };
  if (typeof row.attempts !== 'number' || !Number.isFinite(row.attempts) || row.attempts >= CODE_MAX_ATTEMPTS) return { ok: false, error: 'attempts' };
  const expected = Buffer.from(row.code_hmac, 'utf8');
  const actual = Buffer.from(codeHmac(cfg, email, purpose, normalizeCodeInput(code)), 'utf8');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    /* loopnight24: count the attempt only while the code is still
       live and under the cap, so racing verifiers cannot push past
       CODE_MAX_ATTEMPTS guesses. */
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ? AND consumed = 0 AND attempts < ?')
      .run(row.id, CODE_MAX_ATTEMPTS);
    return { ok: false, error: 'badcode' };
  }
  /* loopnight24: conditional consume — the same code presented to
     two processes at once verified twice (register/reset replay). */
  const claim = db.prepare('UPDATE email_codes SET consumed = 1 WHERE id = ? AND consumed = 0').run(row.id);
  if (!claim.changes) return { ok: false, error: 'nocode' };
  return { ok: true };
}

// —— Pending flows (pending_flows): sign-up / recovery / email-change state parked between issuing and verifying a code ——
export function createPending(db, { kind, email, payload = {}, ttlMs = CODE_TTL_MS }) {
  const token = randomBytes(24).toString('base64url');
  const now = Date.now();
  /* loopnight30: payload/ttl were caller-trusted without bound — a
     pending row is parked state, cap it like every other row shape. */
  /* loop133: a circular/BigInt payload threw out of the issuing flow;
     park an empty payload (verify then fails closed) instead. */
  let body = '{}';
  try { body = JSON.stringify(payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}); } catch { body = '{}'; }
  const ttl = Math.min(24 * 3600 * 1000, Math.max(1000, Number(ttlMs) || CODE_TTL_MS));
  db.prepare('INSERT INTO pending_flows (token, kind, email, payload, created_at, expires_at) VALUES (?,?,?,?,?,?)')
    .run(token, String(kind || '').slice(0, 64), String(email || '').slice(0, 254),
      body.length > 16384 ? '{}' : body, now, now + ttl);
  return token;
}
export function getPending(db, token, kind) {
  if (!token || String(token).length > 128) return null; /* loopnight30 */
  const row = db.prepare('SELECT * FROM pending_flows WHERE token = ?').get(token);
  /* loop133: a text expires_at made the expiry check NaN-false — the
     parked flow (register/reset/change-email) never expired. */
  if (!row || (kind && row.kind !== kind) || typeof row.expires_at !== 'number' || !Number.isFinite(row.expires_at) || Date.now() > row.expires_at) return null;
  try { const v = JSON.parse(row.payload || '{}'); row.payloadObj = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { row.payloadObj = {}; } /* loopnight16: a 'null' payload crashed every verify callback on payloadObj.x */
  return row;
}
export function dropPending(db, token) {
  if (token) db.prepare('DELETE FROM pending_flows WHERE token = ?').run(token);
}

// Note: codes are stored only as HMAC hashes and are irreversible. The dev echo works by the routing layer stashing the plaintext into the pending payload at issue time
// (only when mode!=='production' and mail is not configured); the verify page shows the dev hint from it. It never goes into URLs or logs.
