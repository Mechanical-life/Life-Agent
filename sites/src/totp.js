// TOTP (RFC 6238) implemented in-house: node:crypto HMAC-SHA1, zero dependencies. Used for HQ root/admin 2FA.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { foldDigitShapes } from './codes.js'; /* loopnight42 */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  const clean = String(str || '').replace(/[\s=-]+/g, '').toUpperCase();
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

/* loop133: base32Decode silently skips non-alphabet chars, so a
   corrupted/truncated stored secret ('!!!!', 'AB') collapsed to an
   empty/1-byte HMAC key whose code anyone can compute — and verify
   accepted it. A usable secret is clean base32 (space/dash/padding
   tolerated, as before) decoding to at least 10 bytes (generated
   secrets are 20); anything else fails closed to no code. */
function totpKey(secret) {
  const clean = String(secret || '').replace(/[\s=-]+/g, '').toUpperCase();
  if (!/^[A-Z2-7]+$/.test(clean)) return null;
  const key = base32Decode(clean);
  return key.length >= 10 ? key : null;
}

export function totpAt(secret, timeMs, { stepSec = 30, digits = 6 } = {}) {
  /* loopnight30: a negative/NaN time made writeBigUInt64BE throw; an
     out-of-range digits made the modulo meaningless. Fail to a code
     that never matches instead of crashing the 2FA handler. */
  if (!Number.isFinite(timeMs) || timeMs < 0 || !(stepSec > 0)) return '';
  const key = totpKey(secret); /* loop133 */
  if (!key) return '';
  digits = Math.min(10, Math.max(4, Math.floor(digits) || 6));
  const counter = Math.floor(timeMs / 1000 / stepSec);
  /* loop133: an absurd now/step made writeBigUInt64BE throw RangeError
     out of the 2FA handler instead of failing to a non-matching code. */
  if (!Number.isSafeInteger(counter) || counter < 0) return '';
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(msg).digest(); /* loop133 */
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

// Verification: allow plus/minus 1 step of clock drift. Returns the
// matched counter (for anti-replay bookkeeping) or null.
export function verifyTotpCounter(secret, code, now = Date.now()) {
  const c = foldDigitShapes(code).replace(/[\s\-]/g, ''); /* loopnight37 spaced paste; loopnight42 digit shapes */
  if (!secret || !/^\d{6}$/.test(c)) return null;
  const cb = Buffer.from(c, 'utf8');
  for (const drift of [-1, 0, 1]) {
    const expect = Buffer.from(totpAt(secret, now + drift * 30000), 'utf8');
    if (expect.length === cb.length && timingSafeEqual(expect, cb)) {
      return Math.floor((now + drift * 30000) / 30000);
    }
  }
  return null;
}
export function verifyTotp(secret, code, now = Date.now()) {
  return verifyTotpCounter(secret, code, now) !== null;
}

export const otpauthUrl = (secret, account, issuer = 'Bot Work HQ') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`; /* loop133: secret was the one unencoded field (query injection via a malformed stored secret) */
