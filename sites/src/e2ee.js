// Community phase-3 data layer (T-35 DM E2EE, server surface): public-key directory + ciphertext mailbox + enable invitations.
// Design source of truth: goals/bot-work-site-group/hidden_files/t35-community-design.md sections 4.2/4.4/11.
// The server stores only public-key material and ciphertext packages: private keys and conversation relationships never pass this layer (no conversation table; mailbox rows are
// the only relationship trace, disappearing on fetch acknowledgement / expiry). Signature chain verification uses node:crypto Ed25519 — byte-for-byte the same policy as
// the client public/e2ee-core.js domain-separated message format (sigMsg).
// Write-surface discipline matches phases 1/2: every write action re-reads users.status (isActiveUser, linkage E2).
import { createPublicKey, verify as edVerify } from 'node:crypto';
import { getSetting } from './settings.js';
import { isActiveUser, getProfile } from './community.js';

export const ENVELOPE_MAX = 64 * 1024; // Ciphertext package cap 64KiB (per the framework relay frame discipline)
const KEY_LEN = 32;
const SIG_LEN = 64;

// Byte-for-byte the same policy as e2ee-core.js sigMsg (domain-separation prefix + fixed-length concatenation; replenishment uses
// the PRE2 length-prefixed format, see lenField).
const utf8 = (s) => Buffer.from(String(s), 'utf8');
const u32be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; };
const lenField = (buf) => Buffer.concat([u32be(buf.length), buf]);
export const sigMsg = {
  identityDh: (dhPub) => Buffer.concat([utf8('BW-E2EE-IDH1'), dhPub]),
  deviceCert: (signPub, dhPub) => Buffer.concat([utf8('BW-E2EE-DEV1'), signPub, dhPub]),
  signedPrekey: (keyId, pub) => Buffer.concat([utf8('BW-E2EE-SPK1'), utf8(String(keyId)), pub]),
  migration: (newSignPub, newDhPub) => Buffer.concat([utf8('BW-E2EE-MIG1'), newSignPub, newDhPub]),
  // PRE2 (audit P2-1): every field is length-prefixed, an OTPK's keyId and public key are signed as a pair, with a count,
  // byte-for-byte the same policy as e2ee-core.js sigMsg.prekeyUpload. otpks are [{keyId, pub}].
  prekeyUpload: (deviceId, spkPub, otpks) =>
    Buffer.concat([
      utf8('BW-E2EE-PRE2'), lenField(utf8(String(deviceId))), lenField(spkPub || Buffer.alloc(0)),
      u32be(otpks.length),
      ...otpks.flatMap(o => [lenField(utf8(String(o.keyId))), lenField(o.pub)]),
    ]),
};
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
export function edVerifyNode(sig, message, pub) {
  try {
    if (!sig || sig.length !== SIG_LEN || !pub || pub.length !== KEY_LEN) return false;
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pub)]), format: 'der', type: 'spki' });
    return edVerify(null, Buffer.from(message), key, Buffer.from(sig));
  } catch { return false; }
}
const asBuf = (v) => (v == null ? null : Buffer.from(v));
const isKey = (v) => Buffer.isBuffer(v) && v.length === KEY_LEN;
const isSig = (v) => Buffer.isBuffer(v) && v.length === SIG_LEN;
/* loopnight25: keyIds ride JSON numbers and a TEXT signature message;
   past 2^31 they stop round-tripping through client object keys and
   SQLite integers cleanly. One bound for SPK and OTPK ids. */
const KEY_ID_MAX = 2147483647;
const isKeyId = (v) => Number.isInteger(v) && v >= 0 && v <= KEY_ID_MAX;
/* loopnight25: multi-statement writes (device+prekeys, SPK rotation,
   mailbox cap+insert, revoke) were separate autocommit statements —
   a crash or a second process between them left half-registered
   devices, a device with no signed prekey, or an over-cap mailbox. */
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
}

// —— Operations parameters (HQ surface, community group; falls back to defaults when the DB has no row) ——
const numSetting = (db, key, dflt) => {
  const raw = getSetting(db, key);
  if (raw === '') return dflt;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
};
export const mailboxMax = (db) => numSetting(db, 'communityE2eeMailboxMax', 500);
export const mailboxDays = (db) => numSetting(db, 'communityE2eeMailboxDays', 30);
// Operations parameters added by the audit fix batch (2026-11-12) (HQ surface, community group):
// deposit rate (per sender per minute, routing-layer token bucket), per-pair daily deposit quota (routing layer),
// per-account device cap and daily registration cap (enforced by the data layer's registerDevice), and the directory fetch
// target-dimension aggregate rate limit (per target per hour, summed across requesters, routing layer).
export const depositPerMin = (db) => numSetting(db, 'communityE2eeDepositPerMin', 60);
export const depositPairDaily = (db) => numSetting(db, 'communityE2eeDepositPairDaily', 2000);
export const maxDevices = (db) => numSetting(db, 'communityE2eeMaxDevices', 10);
export const deviceRegPerDay = (db) => numSetting(db, 'communityE2eeDeviceRegPerDay', 5);
export const bundleTargetPerHour = (db) => numSetting(db, 'communityE2eeBundleTargetPerHour', 600);

// ---------- Identity (append-only, never rebindable; section 4.2 red line) ----------
export const getIdentity = (db, userId) =>
  userId ? db.prepare('SELECT * FROM e2ee_identity WHERE user_id = ?').get(userId) : null;

// First registration: verify identity_dh_sig (the identity signing key endorses the DH key); any existing row (including revoked) is rejected;
// rebinding is only possible via migrateIdentity's old-key-signed migration. Error codes: blocked / bad_key / bad_sig / exists.
export function registerIdentity(db, userId, { identityPub, identityDhPub, identityDhSig }) {
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (!isKey(identityPub) || !isKey(identityDhPub) || !isSig(identityDhSig)) throw new Error('bad_key');
  if (!edVerifyNode(identityDhSig, sigMsg.identityDh(identityDhPub), identityPub)) throw new Error('bad_sig');
  if (getIdentity(db, userId)) throw new Error('exists');
  db.prepare('INSERT INTO e2ee_identity (user_id, identity_pub, identity_dh_pub, identity_dh_sig, created_at) VALUES (?,?,?,?,?)')
    .run(userId, identityPub, identityDhPub, identityDhSig, Date.now());
  return getIdentity(db, userId);
}

// Identity migration (the only rebinding path when the recovery package is lost with the old device): the new identity must be authorized by a signature from the old identity signing key;
// on success the old devices / prekeys / pending ciphertext are all voided (the whole cert chain points at the old identity); the migration lands in audit, recorded by the caller.
// Error codes: gone / bad_key / bad_sig / blocked.
export function migrateIdentity(db, userId, { newIdentityPub, newIdentityDhPub, newIdentityDhSig, migrationSig }) {
  const cur = getIdentity(db, userId);
  if (!cur) throw new Error('gone');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (!isKey(newIdentityPub) || !isKey(newIdentityDhPub) || !isSig(newIdentityDhSig) || !isSig(migrationSig)) throw new Error('bad_key');
  if (!edVerifyNode(migrationSig, sigMsg.migration(newIdentityPub, newIdentityDhPub), asBuf(cur.identity_pub))) throw new Error('bad_sig');
  if (!edVerifyNode(newIdentityDhSig, sigMsg.identityDh(newIdentityDhPub), newIdentityPub)) throw new Error('bad_sig');
  const now = Date.now();
  db.exec('BEGIN IMMEDIATE'); /* loopnight23 */
  try {
    db.prepare('DELETE FROM e2ee_mailbox WHERE to_user_id = ? OR from_user_id = ?').run(userId, userId);
    db.prepare('DELETE FROM e2ee_prekeys WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM e2ee_devices WHERE user_id = ?').run(userId);
    db.prepare('UPDATE e2ee_identity SET identity_pub = ?, identity_dh_pub = ?, identity_dh_sig = ?, created_at = ?, revoked_at = NULL WHERE user_id = ?')
      .run(newIdentityPub, newIdentityDhPub, newIdentityDhSig, now, userId);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return getIdentity(db, userId);
}

// ---------- Devices (registered after cert chain verification) ----------
export const getDevice = (db, deviceId) => db.prepare('SELECT * FROM e2ee_devices WHERE id = ?').get(Number(deviceId));
export const listDevices = (db, userId) =>
  db.prepare('SELECT * FROM e2ee_devices WHERE user_id = ? ORDER BY id').all(userId);

// Register a device: cert_sig = the identity signing key's signature over (device signing public key concatenated with device DH public key); optionally the same batch
// carries the first signed prekey (sig signed by the identity key) and a batch of one-time prekeys. Error codes: no_identity / blocked /
// bad_key / bad_sig / bad_prekey。
export function registerDevice(db, userId, { devicePub, deviceDhPub, certSig, label = '', signedPrekey = null, oneTimePrekeys = [] }) {
  const idn = getIdentity(db, userId);
  if (!idn || idn.revoked_at) throw new Error('no_identity');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (!isKey(devicePub) || !isKey(deviceDhPub) || !isSig(certSig)) throw new Error('bad_key');
  if (!edVerifyNode(certSig, sigMsg.deviceCert(devicePub, deviceDhPub), asBuf(idn.identity_pub))) throw new Error('bad_sig');
  // Device-surface tightening (audit P2-4): quota is counted only after the cert chain verifies — cap on unrevoked devices per account
  // plus a daily registration cap (register-then-delete churn also counts; revoked rows are included in the count). Error codes:
  // too_many_devices / rate_limited. The quota check sits after signature verification, so keyless attackers cannot probe quotas.
  const liveDevices = db.prepare('SELECT COUNT(*) AS n FROM e2ee_devices WHERE user_id = ? AND revoked_at IS NULL').get(userId).n;
  if (liveDevices >= maxDevices(db)) throw new Error('too_many_devices');
  const regToday = db.prepare('SELECT COUNT(*) AS n FROM e2ee_devices WHERE user_id = ? AND created_at > ?').get(userId, Date.now() - 86400000).n;
  if (regToday >= deviceRegPerDay(db)) throw new Error('rate_limited');
  /* loopnight25: the signed prekey was verified only AFTER the device
     row landed — a bad SPK signature left a registered device with no
     prekeys, burning device/daily quota. Verify first, then write
     device + SPK + OTPKs in one transaction. */
  if (signedPrekey) validateSignedPrekey(idn, signedPrekey);
  const now = Date.now();
  return tx(db, () => {
    const info = db.prepare('INSERT INTO e2ee_devices (user_id, device_pub, device_dh_pub, cert_sig, label, created_at) VALUES (?,?,?,?,?,?)')
      .run(userId, devicePub, deviceDhPub, certSig, String(label || '').slice(0, 60), now);
    const device = getDevice(db, info.lastInsertRowid);
    if (signedPrekey) insertSignedPrekey(db, userId, device.id, signedPrekey);
    if (Array.isArray(oneTimePrekeys) && oneTimePrekeys.length) addOneTimePrekeysInner(db, userId, device.id, oneTimePrekeys);
    return device;
  });
}

// Signed prekey upload/rotation: sig must be signed by the identity signing key (keyId concatenated with pub). Only the current row is kept per device.
function validateSignedPrekey(idn, { keyId, pub, sig }) {
  const kid = Number(keyId);
  if (!isKeyId(kid) || !isKey(pub) || !isSig(sig)) throw new Error('bad_prekey');
  if (!edVerifyNode(sig, sigMsg.signedPrekey(kid, pub), asBuf(idn.identity_pub))) throw new Error('bad_sig');
  return kid;
}
function insertSignedPrekey(db, userId, deviceId, spk) {
  const kid = Number(spk.keyId);
  db.prepare("DELETE FROM e2ee_prekeys WHERE device_id = ? AND kind = 'signed'").run(deviceId);
  db.prepare("INSERT INTO e2ee_prekeys (user_id, device_id, kind, key_id, pub, sig, created_at) VALUES (?,?, 'signed', ?, ?, ?, ?)")
    .run(userId, deviceId, kid, spk.pub, spk.sig, Date.now());
}
export function setSignedPrekey(db, userId, deviceId, spk) {
  const idn = getIdentity(db, userId);
  const dev = getDevice(db, deviceId);
  if (!idn || idn.revoked_at || !dev || dev.user_id !== userId || dev.revoked_at) throw new Error('gone'); /* loop131 */
  validateSignedPrekey(idn, spk);
  /* loopnight25: delete+insert in one transaction — a bundle fetch in
     between used to see a device with no signed prekey at all. */
  return tx(db, () => { insertSignedPrekey(db, userId, deviceId, spk); return true; });
}

// One-time prekey replenishment: batch insert (skip when the same key_id already exists).
/* loopnight25: each call was capped at 200 rows but the stored total
   was not — a device could replenish forever and grow the table
   without bound. Cap unused OTPKs per device (client batch is 30,
   low-water 10; 300 is ten batches of headroom). */
const OTPK_UNUSED_MAX = 300;
function addOneTimePrekeysInner(db, userId, deviceId, list) {
  const unused = db.prepare("SELECT COUNT(*) AS n FROM e2ee_prekeys WHERE device_id = ? AND kind = 'onetime' AND used_at IS NULL").get(deviceId).n;
  let room = Math.max(0, OTPK_UNUSED_MAX - unused);
  const ins = db.prepare(`INSERT OR IGNORE INTO e2ee_prekeys (user_id, device_id, kind, key_id, pub, created_at)
    VALUES (?,?, 'onetime', ?, ?, ?)`);
  let added = 0;
  for (const p of (list || []).slice(0, 200)) {
    if (room <= 0) break;
    const kid = Number(p?.keyId);
    if (!isKeyId(kid) || !isKey(p?.pub)) continue;
    const r = ins.run(userId, deviceId, kid, p.pub, Date.now());
    if (Number(r.changes || 0)) { added += 1; room -= 1; }
  }
  return added;
}
export function addOneTimePrekeys(db, userId, deviceId, list) {
  const dev = getDevice(db, deviceId);
  if (!dev || dev.user_id !== userId || dev.revoked_at) throw new Error('gone');
  const idn = getIdentity(db, userId);
  if (!idn || idn.revoked_at) throw new Error('gone'); /* loop131 */
  return tx(db, () => addOneTimePrekeysInner(db, userId, deviceId, list));
}

// Device-level authorization for prekey replenishment: the replenishment request must be signed by that device's signing key (after a session-cookie theft, this stops an impersonated
// device from stuffing fake prekeys — they could not build sessions anyway, but they would burn the peer trust surface, hence this gate).
export function replenishPrekeys(db, userId, deviceId, { signedPrekey = null, oneTimePrekeys = [], sig }) {
  const dev = getDevice(db, deviceId);
  if (!dev || dev.user_id !== userId || dev.revoked_at) throw new Error('gone');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  /* loop131: registerDevice refuses a revoked identity, but replenish
     happily stuffed prekeys for one — bundle/deposit already treat a
     revoked identity as not-enabled, so those keys could never be
     distributed, only pile onto the trust surface. Same gate here. */
  const idn = getIdentity(db, userId);
  if (!idn || idn.revoked_at) throw new Error('no_identity');
  const otpkEntries = (oneTimePrekeys || [])
    .map(p => ({ keyId: Number(p?.keyId), pub: p?.pub }))
    .filter(e => isKeyId(e.keyId) && isKey(e.pub));
  const spkPub = signedPrekey && isKey(signedPrekey.pub) ? signedPrekey.pub : null;
  if (!isSig(sig) || !edVerifyNode(sig, sigMsg.prekeyUpload(deviceId, spkPub, otpkEntries), asBuf(dev.device_pub))) throw new Error('bad_sig');
  /* loopnight25: SPK rotation + OTPK batch land together or not at all. */
  if (signedPrekey) validateSignedPrekey(idn, signedPrekey); /* loop131: idn checked above */
  return tx(db, () => {
    if (signedPrekey) insertSignedPrekey(db, userId, deviceId, signedPrekey);
    return addOneTimePrekeysInner(db, userId, deviceId, oneTimePrekeys);
  });
}

// Revoke a device (linkage E4, effective in three places at once): stop distribution (prekeys deleted + directory filtering), refuse deposits, refuse fetches;
// undelivered ciphertext addressed to that device is deleted with it (no legitimate receiver remains). The owner can revoke any of their own devices with just the account session.
export function revokeDevice(db, userId, deviceId) {
  const dev = getDevice(db, deviceId);
  if (!dev || dev.user_id !== userId) throw new Error('gone');
  if (dev.revoked_at) return dev;
  return tx(db, () => {
    db.prepare('UPDATE e2ee_devices SET revoked_at = ? WHERE id = ?').run(Date.now(), deviceId);
    db.prepare('DELETE FROM e2ee_prekeys WHERE device_id = ?').run(deviceId);
    db.prepare('DELETE FROM e2ee_mailbox WHERE to_device_id = ?').run(deviceId);
    return getDevice(db, deviceId);
  });
}

// ---------- Public-key directory (login required + per-account rate limiting at the routing layer, see pages-dm.js) ----------
// Response-surface minimization (E9): only the material needed to build a session — no labels, no email/account-status details.
// Fetching a bundle consumes one one-time prekey (marked used_at); when exhausted, that device's onetime returns null,
// and the client marks the session degraded accordingly (E10; never silently fall back).
export function fetchBundle(db, targetUserId) {
  const idn = getIdentity(db, targetUserId);
  if (!idn || idn.revoked_at) return null;
  /* loop131: a restricted target cannot receive deposits (deposit
     refuses both ways), yet every bundle fetch still consumed one of
     its one-time prekeys — repeated fetches burned the pool for an
     account that cannot be written to. The identity/device/SPK
     material must stay available (receivers verify pre-restriction
     messages against it), so only the OTPK claim is skipped; the
     bundle then honestly reads as degraded (oneTimePrekey null). */
  const targetActive = isActiveUser(db, targetUserId);
  const devices = listDevices(db, targetUserId).filter(d => !d.revoked_at);
  const revokedDeviceIds = listDevices(db, targetUserId).filter(d => d.revoked_at).map(d => d.id);
  const out = [];
  for (const dev of devices) {
    const spk = db.prepare("SELECT * FROM e2ee_prekeys WHERE device_id = ? AND kind = 'signed' ORDER BY key_id DESC LIMIT 1").get(dev.id);
    /* loopnight25: the claim UPDATE was unconditional — two processes
       could hand the SAME one-time prekey to two initiators, and the
       second initial then died on no_opk. Claim conditionally and
       move to the next key when another claim won. */
    let oneTime = null;
    for (let attempt = 0; targetActive && attempt < 5 && !oneTime; attempt++) { /* loop131 */
      const otpk = db.prepare("SELECT * FROM e2ee_prekeys WHERE device_id = ? AND kind = 'onetime' AND used_at IS NULL ORDER BY key_id ASC LIMIT 1").get(dev.id);
      if (!otpk) break;
      const claimed = db.prepare("UPDATE e2ee_prekeys SET used_at = ? WHERE device_id = ? AND kind = 'onetime' AND key_id = ? AND used_at IS NULL")
        .run(Date.now(), dev.id, otpk.key_id);
      if (Number(claimed.changes || 0)) oneTime = { keyId: otpk.key_id, pub: asBuf(otpk.pub) };
    }
    out.push({
      deviceId: dev.id,
      devicePub: asBuf(dev.device_pub),
      deviceDhPub: asBuf(dev.device_dh_pub),
      certSig: asBuf(dev.cert_sig),
      signedPrekey: spk ? { keyId: spk.key_id, pub: asBuf(spk.pub), sig: asBuf(spk.sig) } : null,
      oneTimePrekey: oneTime,
    });
  }
  return {
    userId: targetUserId,
    identityPub: asBuf(idn.identity_pub),
    identityDhPub: asBuf(idn.identity_dh_pub),
    identityDhSig: asBuf(idn.identity_dh_sig),
    devices: out,
    revokedDeviceIds,
  };
}

// Unconsumed OTPK remainder for a single device (for the /api/e2ee/me receipt): the client's replenishment counting follows this server
// receipt (audit P2-5 item 3) — local priv counts cannot see the part already taken by the directory but unused;
// local-only counting would delay replenishment and lengthen the degraded window.
export const countOneTimeLeft = (db, deviceId) =>
  db.prepare("SELECT COUNT(*) AS n FROM e2ee_prekeys WHERE device_id = ? AND kind = 'onetime' AND used_at IS NULL").get(deviceId).n;

// ---------- Ciphertext mailbox ----------
// Deposit (E2 two-way rejection + audit P1-1): if either sender or receiver is not active, reject; **the sender
// must have a registered E2EE identity** — a free account with no identity cannot deposit even one message, closing the targeted DoS surface of
// "any account filling every device mailbox of any user" (rates and quotas live in routing-layer token buckets, see pages-dm);
// the target device must be registered and unrevoked; a full mailbox (counted per device) returns mailbox_full.
// Error codes: blocked / no_identity / gone / full / too_large.
export function deposit(db, fromUserId, { toUserId, toDeviceId, envelope }) {
  if (!isActiveUser(db, fromUserId)) throw new Error('blocked');
  const fromIdentity = getIdentity(db, fromUserId);
  if (!fromIdentity || fromIdentity.revoked_at) throw new Error('no_identity');
  if (!isActiveUser(db, toUserId)) throw new Error('blocked');
  const targetIdentity = getIdentity(db, toUserId);
  if (!targetIdentity || targetIdentity.revoked_at) throw new Error('no_identity');
  const dev = getDevice(db, toDeviceId);
  if (!dev || dev.user_id !== toUserId || dev.revoked_at) throw new Error('gone');
  if (!Buffer.isBuffer(envelope) || envelope.length === 0) throw new Error('gone');
  if (envelope.length > ENVELOPE_MAX) throw new Error('too_large');
  /* loopnight25: cap check + insert under BEGIN IMMEDIATE so parallel
     deposits cannot both pass the cap. */
  return tx(db, () => {
    const now = Date.now();
    /* loop131: expired rows only left via the hourly sweep, so a
       mailbox full of expired ciphertext refused new deposits with
       mailbox_full for up to an hour, and fetch delivered envelopes
       past their expiry. Expiry is a lifecycle boundary, not a sweep
       schedule: drop this device's expired/garbage-shaped rows here
       (typeof guard — a text expires_at sorts above integers in
       SQLite and the old sweep predicate never matched it), count
       only live rows toward the cap. */
    db.prepare(`DELETE FROM e2ee_mailbox WHERE to_device_id = ?
      AND NOT (typeof(expires_at) IN ('integer','real') AND expires_at > ?)`).run(dev.id, now);
    const pending = db.prepare('SELECT COUNT(*) AS n FROM e2ee_mailbox WHERE to_device_id = ?').get(dev.id).n;
    if (pending >= mailboxMax(db)) throw new Error('full');
    const info = db.prepare('INSERT INTO e2ee_mailbox (to_user_id, to_device_id, from_user_id, envelope, created_at, expires_at) VALUES (?,?,?,?,?,?)')
      .run(toUserId, dev.id, fromUserId, envelope, now, now + mailboxDays(db) * 86400000);
    return db.prepare('SELECT * FROM e2ee_mailbox WHERE id = ?').get(info.lastInsertRowid);
  });
}

// Fetch: only the device's owning account may fetch, and the device must not be revoked (E4's third place). Returned in id ascending order.
export function fetchMailbox(db, userId, deviceId, limit = 200) {
  const dev = getDevice(db, deviceId);
  if (!dev || dev.user_id !== userId || dev.revoked_at) throw new Error('gone');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  /* loop131: never deliver past expiry (boundary == now is expired,
     matching expireMailbox); garbage expires_at shapes fail closed. */
  return db.prepare(`SELECT * FROM e2ee_mailbox WHERE to_user_id = ? AND to_device_id = ?
      AND typeof(expires_at) IN ('integer','real') AND expires_at > ?
      ORDER BY id ASC LIMIT ?`)
    .all(userId, dev.id, Date.now(), Math.min(500, Math.max(1, Math.floor(Number(limit)) || 200))); /* loopnight13 floor */
}

// Delete after fetch acknowledgement (only rows truly belonging to this device and account); returns the actual deleted count.
export function ackMailbox(db, userId, deviceId, ids) {
  const dev = getDevice(db, deviceId);
  if (!dev || dev.user_id !== userId) throw new Error('gone');
  const del = db.prepare('DELETE FROM e2ee_mailbox WHERE id = ? AND to_user_id = ? AND to_device_id = ?');
  let n = 0;
  for (const id of (ids || []).slice(0, 500)) n += Number(del.run(Number(id), userId, dev.id).changes || 0);
  return n;
}

// Expiry cleanup (called hourly by server.js in the same batch as expireReportEvidence).
export function expireMailbox(db, now = Date.now()) {
  /* loop131: garbage expires_at shapes (text/blob) sort above integers
     and never matched expires_at <= now — sweep them as expired too. */
  const n = Number(db.prepare(`DELETE FROM e2ee_mailbox
    WHERE NOT (typeof(expires_at) IN ('integer','real') AND expires_at > ?)`).run(now).changes);
  /* loopnight25: used OTPK rows accumulated forever (one per session
     ever started). The private half is deleted client-side on use and
     keyIds are monotonic, so a used row older than 30 days guards
     nothing — prune it in the same hourly sweep. */
  try { db.prepare("DELETE FROM e2ee_prekeys WHERE kind = 'onetime' AND used_at IS NOT NULL AND used_at <= ?").run(now - 30 * 86400000); } catch { /* sweep never breaks */ }
  return n;
}

// ---------- Enable invitations (the only outreach when the peer has not enabled E2EE; no plaintext downgrade) ----------
export function createInvite(db, fromUserId, toUserId) {
  if (!isActiveUser(db, fromUserId)) throw new Error('blocked');
  if (!getProfile(db, fromUserId)) throw new Error('gone'); /* loopnight116: a profile-less sender's invite rendered from nobody and stayed invisible until they claimed a handle */
  if (!getProfile(db, toUserId)) throw new Error('gone');
  if (!isActiveUser(db, toUserId)) throw new Error('gone'); /* loopnight116: restricted invitee still collected rows + pushes */
  const idn116 = getIdentity(db, toUserId);
  /* loopnight116: a revoked identity reads as not-enabled in the
     bundle (invite button shown) but already_enabled here — the
     one person who most needs re-inviting could not be invited. */
  if (idn116 && !idn116.revoked_at) throw new Error('already_enabled');
  /* loopnight25: report whether a row actually landed — the caller
     notified the target on every repeat call, so one pair could spam
     WS invite notices forever off a single stored row. */
  const r = db.prepare('INSERT OR IGNORE INTO e2ee_invites (from_user_id, to_user_id, created_at) VALUES (?,?,?)')
    .run(fromUserId, toUserId, Date.now());
  return Number(r.changes || 0) > 0;
}
export const listInvitesFor = (db, userId) =>
  db.prepare('SELECT * FROM e2ee_invites WHERE to_user_id = ? ORDER BY id DESC LIMIT 100').all(userId); /* loopnight25 */
// Once the peer enables an identity, invitations addressed to them are cleared automatically (enabling delivers it; the invitation's job is done).
/* loopnight116: DM invites had no decline/dismiss — the card sat
   on /dm forever (only enabling cleared it), unlike every other
   invite surface. Dismissal is the invitee's exit. */
export function dismissInvite(db, fromUserId, toUserId) {
  return Number(db.prepare('DELETE FROM e2ee_invites WHERE from_user_id = ? AND to_user_id = ?')
    .run(fromUserId, toUserId).changes || 0) > 0;
}
export function clearInvitesFor(db, userId) {
  db.prepare('DELETE FROM e2ee_invites WHERE to_user_id = ?').run(userId);
}
