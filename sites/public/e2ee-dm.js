// Community DM E2EE browser client (T-35 phase 3): all key generation, X3DH + double-ratchet sessions, and encryption/decryption
// happen in this file + e2ee-core.js; private keys live only in this device's localStorage and are never uploaded.
// The server sees only public-key material and ciphertext packages. Message bodies always render via textContent and are never concatenated into innerHTML.
import * as E from '/e2ee-core.js?v=20261220-loop189'; /* loopnight47: was pinned at loopnight25 — round39 core/dm fixes rode a stale URL; keep in step with ASSET_V */

const W = window.__BW_DM || {};
const D = W.dict || {};
const root = document.querySelector('[data-dm-root]');
const b64e = E.b64e, b64d = E.b64d;
const enc = new TextEncoder(), dec = new TextDecoder();
const OTPK_BATCH = 30, OTPK_LOW = 10, TEXT_MAX = 4000;
/* loopnight57: slice() cuts UTF-16 units; an emoji straddling the cap
   left a lone surrogate in the list preview / sent text. */
/* loop82: loopnight57 stopped at code points — a flag/ZWJ family/
   skin-tone/keycap straddling the cap still split (lone regional
   indicator, dangling ZWJ), a combining accent or Indic conjunct
   lost its second half, and bwInitial showed half a flag / a bare
   virama stem. Cut and initial now take whole grapheme clusters
   (Intl.Segmenter; manual RI/ZWJ/virama guard where unavailable).
   Cap semantics unchanged, except a first cluster wider than the
   cap is kept whole rather than returning empty. */
let bwSeg82 = null;
function bwSeg82Of() { if (!bwSeg82 && typeof Intl !== 'undefined' && Intl.Segmenter) { try { bwSeg82 = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); } catch (e) { bwSeg82 = null; } } return bwSeg82; }
function bwCut(s, n) {
  s = String(s == null ? '' : s); if (!(n > 0)) return ''; if (s.length <= n) return s;
  var seg = bwSeg82Of();
  if (seg) {
    var out = '', it = seg.segment(s.slice(0, n + 64))[Symbol.iterator](), step;
    while (!(step = it.next()).done) { var g = step.value.segment; if (out.length + g.length > n) break; out += g; }
    if (out) return out;
    var first = seg.segment(s)[Symbol.iterator]().next();
    return first.done ? '' : first.value.segment;
  }
  s = s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '').replace(/\u200D$/, '');
  var ri = s.match(/(?:\uD83C[\uDDE6-\uDDFF])+$/);
  if (ri && (ri[0].length / 2) % 2 === 1) s = s.slice(0, -2);
  return s.replace(/[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA]$/, '');
}
function bwInitial(s, fb) {
  s = String(s == null ? '' : s).trim(); if (!s) return fb || '?';
  var seg = bwSeg82Of();
  if (seg) {
    var g = seg.segment(s)[Symbol.iterator]().next().value.segment;
    var up = g.toUpperCase(); /* ß->SS / ﬁ->FI: disc keeps one cluster */
    return seg.segment(up)[Symbol.iterator]().next().value.segment;
  }
  var a = Array.from(s), out = a[0];
  if (/\uD83C[\uDDE6-\uDDFF]/.test(out) && a[1] && /\uD83C[\uDDE6-\uDDFF]/.test(a[1])) out += a[1];
  for (var i = Array.from(out).length; i < a.length && /[\u0300-\u036F\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/u.test(a[i]); i++) out += a[i];
  return out.toUpperCase();
}

// ---------- Local state ----------
const lsKey = (k) => `bw-e2ee-v1:${W.me.id}:${k}`;
const LS = {
  get(k, dflt) { try { const v = localStorage.getItem(lsKey(k)); return v == null ? dflt : JSON.parse(v); } catch { return dflt; } },
  /* loopnight50: a silent quota failure here orphaned server-side
     devices/prekeys whose private halves existed nowhere (the
     loopnight25 crash window, via storage instead). Evict
     rebuildable display caches, retry once, and REPORT failure so
     callers abort before registering/uploading. */
  set(k, v) {
    try { localStorage.setItem(lsKey(k), JSON.stringify(v)); return true; } catch {}
    let evicted = 0;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('bw-swr-v1:') || key.startsWith('bw-swr-v2:') ||
                    key.startsWith('bw-cap-v1:') || key.startsWith('bw-ov-v1:'))) {
          localStorage.removeItem(key); evicted++;
        }
      }
    } catch {}
    if (evicted) {
      try { localStorage.setItem(lsKey(k), JSON.stringify(v)); return true; } catch {}
    }
    return false;
  },
};
const storageFullErr = () => { const e = new Error('storage_full'); e.code = 'storage_full'; return e; };
let identity = LS.get('identity', null);   // {signSeed, signPub, dhPriv, dhPub}
let device = LS.get('device', null);       // {deviceId, signSeed, signPub, dhPriv, dhPub, spkId, spkPrivs{}, spkPubs{}, opkPrivs{}, nextOpkId}
let sessions = LS.get('sessions', {});     // `${userId}:${deviceId}` -> {ser, degraded}
let history = LS.get('history', {});       // peerUserId -> [{dir, body, ts, mid}]
let peersMeta = LS.get('peers', {});       // peerUserId -> {handle, identityPub, trustedPub}
let mailFail = LS.get('mailfail', {});     // mailbox row id -> failure count
const saveIdentity = () => LS.set('identity', identity);
const saveDevice = () => LS.set('device', device);
const saveSessions = () => LS.set('sessions', sessions);
const saveHistory = () => LS.set('history', history);
const savePeers = () => LS.set('peers', peersMeta);

// ---------- API ----------
async function api(path, opts = {}) {
  const method = opts.method || 'GET';
  const headers = opts.body ? { 'Content-Type': 'application/json' } : {};
  // CSRF (T-73): write requests carry the session-bound token from the page meta
  if (method !== 'GET') {
    const tok = (document.querySelector('meta[name="bw-csrf"]') || {}).content || '';
    if (tok) headers['X-CSRF-Token'] = tok;
  }
  /* loopnight9 weak-net: no deadline meant a hung mailbox sync
     spun forever. GET 30s, writes 60s. */
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch {} }, method === 'GET' ? 30000 : 60000) : null;
  let res;
  try {
    res = await fetch((window.BW_BASE || '') + path, {
      method,
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctl ? ctl.signal : undefined,
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (method === 'GET' && (opts._try34 || 0) < 2 && !(e && e.name === 'AbortError')) {
      await new Promise((r34) => setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)));
      return api(path, { ...opts, _try34: (opts._try34 || 0) + 1 });
    }
    throw e;
  }
  /* loop174: timer stays armed across the body read (was cleared
     at headers; a stalled body hung mailbox sync / outbox send). */
  const j = await res.json().catch(() => null);
  if (timer) clearTimeout(timer);
  if (j == null && ctl && ctl.signal.aborted) { const ae174 = new Error('timeout'); ae174.name = 'AbortError'; throw ae174; }
  if (method === 'GET' && (opts._try34 || 0) < 2
      && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && j == null))) {
    await new Promise((r34) => setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)));
    return api(path, { ...opts, _try34: (opts._try34 || 0) + 1 });
  }
  if (!res.ok || !(j && j.ok)) { const e = new Error((j && j.error) || (res.ok && j == null ? 'empty_response' : `http_${res.status}`)); /* loopcont35 */ e.code = (j && j.error) || `http_${res.status}`; e.status = res.status; throw e; } /* loop174: j null-safe */ /* loopnight107: status lets the outbox tell transient 5xx/429 from a refusal */
  return j;
}
const errText = (e) => (e && e.code === 'storage_full') ? (D.storageFull || D.errGeneric || 'Error') : (e && e.code === 'mailbox_full') ? D.mailboxFull : (D.errGeneric || 'Error'); /* loopnight50 */

// ---------- Key generation and registration ----------
async function genIdentityLocal() {
  const sign = await E.ed25519Generate();
  const dh = await E.x25519Generate();
  return { signSeed: b64e(sign.seed), signPub: b64e(sign.pub), dhPriv: b64e(dh.priv), dhPub: b64e(dh.pub) };
}
async function registerIdentityOnServer(idn) {
  const dhSig = await E.ed25519Sign(b64d(idn.signSeed), E.sigMsg.identityDh(b64d(idn.dhPub)));
  await api('/api/e2ee/identity', { method: 'POST', body: { identityPub: idn.signPub, identityDhPub: idn.dhPub, identityDhSig: b64e(dhSig) } });
}
// Device material is generated locally (purely local, no network): the recovery-gate order requires generating locally first when enabling,
// and registering only after the export is confirmed (see renderEnableFlow), so generation and registration are two separate steps. certSig and
// spkSigs are signature material (not secrets), stored with the device object so a delayed registration can rebuild the request.
async function genDeviceLocal(label) {
  const sign = await E.ed25519Generate();
  const dh = await E.x25519Generate();
  const certSig = await E.ed25519Sign(b64d(identity.signSeed), E.sigMsg.deviceCert(sign.pub, dh.pub));
  const spk = await E.x25519Generate();
  const spkSig = await E.ed25519Sign(b64d(identity.signSeed), E.sigMsg.signedPrekey(1, spk.pub));
  const opkPrivs = {};
  for (let i = 1; i <= OTPK_BATCH; i++) {
    const k = await E.x25519Generate();
    opkPrivs[i] = b64e(k.priv);
  }
  return {
    deviceId: null, signSeed: b64e(sign.seed), signPub: b64e(sign.pub),
    dhPriv: b64e(dh.priv), dhPub: b64e(dh.pub), certSig: b64e(certSig), label: label || '',
    spkId: 1, spkPrivs: { 1: b64e(spk.priv) }, spkPubs: { 1: b64e(spk.pub) }, spkSigs: { 1: b64e(spkSig) },
    opkPrivs, nextOpkId: OTPK_BATCH + 1,
  };
}
async function registerDeviceOnServer(dev) {
  const oneTimePrekeys = (await Promise.all(Object.entries(dev.opkPrivs)
    .map(async ([keyId, priv]) => ({ keyId: Number(keyId), pub: b64e(await E.x25519PubFromPriv(b64d(priv))) }))))
    .sort((a, b) => a.keyId - b.keyId);
  const res = await api('/api/e2ee/devices', {
    method: 'POST',
    body: {
      devicePub: dev.signPub, deviceDhPub: dev.dhPub, certSig: dev.certSig,
      label: dev.label || '',
      signedPrekey: { keyId: dev.spkId, pub: dev.spkPubs[dev.spkId], sig: dev.spkSigs[dev.spkId] },
      oneTimePrekeys,
    },
  });
  dev.deviceId = res.deviceId;
  return dev;
}
async function buildDeviceLocal(label) {
  const dev = await genDeviceLocal(label);
  /* loopnight25: persist before registering — a crash after the server
     accepted the device but before the caller saved orphaned it
     (quota burned, keys lost). A saved-but-unregistered device is
     resumed by the home/devices entry instead. */
  device = dev;
  if (!saveDevice()) throw storageFullErr(); /* loopnight50: never register keys that are not on disk */
  await registerDeviceOnServer(dev);
  saveDevice();
  return dev;
}
async function replenishPrekeys() {
  if (!device || !device.deviceId) return;
  // The replenishment count follows the server receipt (audit P2-5): the local priv count cannot see the part "already taken by the directory
  // but unused"; local-only counting would delay replenishment and lengthen the degraded window — take the smaller of /me's otpkLeft
  // and the local count; whichever is lower triggers replenishment. When the receipt is unavailable, fall back to local counting.
  let remaining = Object.keys(device.opkPrivs).length;
  try {
    const me = await api('/api/e2ee/me');
    const mine = (me.devices || []).find(d => d.id === device.deviceId);
    if (mine && Number.isFinite(mine.otpkLeft)) remaining = Math.min(remaining, mine.otpkLeft);
  } catch { /* fall back to local counting */ }
  if (remaining >= OTPK_LOW) return;
  const list = [];
  for (let i = 0; i < OTPK_BATCH; i++) {
    const kid = device.nextOpkId++;
    const k = await E.x25519Generate();
    device.opkPrivs[kid] = b64e(k.priv);
    list.push({ keyId: kid, pub: b64e(k.pub) });
  }
  const sig = await E.ed25519Sign(b64d(device.signSeed),
    E.sigMsg.prekeyUpload(device.deviceId, null, list.map(p => ({ keyId: p.keyId, pub: b64d(p.pub) }))));
  /* loopnight25: persist the new private halves BEFORE uploading the
     publics — a crash between upload and save left server OTPKs whose
     privs existed nowhere, and every initial using one died no_opk. */
  if (!saveDevice()) throw storageFullErr(); /* loopnight50: never upload prekey publics whose privs are not on disk */
  await api('/api/e2ee/prekeys', { method: 'POST', body: { deviceId: device.deviceId, oneTimePrekeys: list, sig: b64e(sig) } });
}

// ---------- Recovery package ----------
function recoveryPack() {
  return {
    kind: 'botwork-e2ee-recovery', v: 1, exportedAt: Date.now(),
    identity: { signSeed: identity.signSeed, signPub: identity.signPub, dhPriv: identity.dhPriv, dhPub: identity.dhPub },
    device: device ? {
      deviceId: device.deviceId, signSeed: device.signSeed, signPub: device.signPub,
      dhPriv: device.dhPriv, dhPub: device.dhPub, spkId: device.spkId,
      spkPrivs: device.spkPrivs, spkPubs: device.spkPubs, opkPrivs: device.opkPrivs, nextOpkId: device.nextOpkId,
      certSig: device.certSig || null, spkSigs: device.spkSigs || {}, label: device.label || '',
    } : null,
  };
}
// Exports are passphrase-sealed (audit P1-1): the pack leaves this device only as a v2
// scrypt + AES-256-GCM envelope (e2ee-core sealPack). Download and clipboard share this
// one sealing path — there is no plaintext export anymore.
async function sealedPackText(passphrase) {
  return JSON.stringify(await E.sealPack(recoveryPack(), passphrase), null, 2);
}
function downloadPackText(text) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'botwork-e2ee-recovery.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// The set + confirm passphrase fields every export surface carries.
function packPassFields() {
  const wrap = el('div', 'field');
  const p1 = document.createElement('input');
  p1.type = 'password';
  p1.placeholder = D.packPassPh || ''; p1.setAttribute('aria-label', D.packPassPh || ''); /* loopnight59: placeholder is not a label */
  p1.autocomplete = 'new-password';
  const p2 = document.createElement('input');
  p2.type = 'password';
  p2.placeholder = D.packPassConfirmPh || ''; p2.setAttribute('aria-label', D.packPassConfirmPh || ''); /* loopnight59 */
  p2.autocomplete = 'new-password';
  wrap.append(p1, p2);
  return { wrap, valid: () => p1.value.length >= 8 && p1.value === p2.value, value: () => p1.value };
}
// The single passphrase field import surfaces carry (only encrypted packs need it).
function packImportPassField() {
  const input = document.createElement('input');
  input.type = 'password';
  input.placeholder = D.packPassImportPh || ''; input.setAttribute('aria-label', D.packPassImportPh || ''); /* loopnight59 */
  input.autocomplete = 'current-password';
  return input;
}
function applyPack(pack) {
  /* loopnight25: pack fields were copied into localStorage unvalidated
     — a truncated/corrupt pack bricked identity with garbage keys, and
     an oversized opkPrivs map could blow the storage quota silently.
     Validate every key's shape and bound the maps before saving. */
  const isB64 = (v, len) => {
    if (typeof v !== 'string' || v.length > 512) return false;
    try { return b64d(v).length === len; } catch { return false; }
  };
  const keyMap = (v, max, len) => {
    if (v == null) return {};
    if (typeof v !== 'object' || Array.isArray(v)) throw new Error('bad_pack');
    const entries = Object.entries(v);
    if (entries.length > max) throw new Error('bad_pack');
    const out = {};
    for (const [k, val] of entries) {
      if (!/^\d{1,10}$/.test(k) || Number(k) > 2147483647 || !isB64(val, len)) throw new Error('bad_pack');
      out[k] = val;
    }
    return out;
  };
  if (!pack || pack.kind !== 'botwork-e2ee-recovery' || !pack.identity) throw new Error('bad_pack');
  const idn = pack.identity;
  if (!isB64(idn.signSeed, 32) || !isB64(idn.signPub, 32) || !isB64(idn.dhPriv, 32) || !isB64(idn.dhPub, 32)) throw new Error('bad_pack');
  let importedDevice = null;
  if (pack.device && pack.device.deviceId) {
    const d = pack.device;
    if (!Number.isInteger(d.deviceId) || d.deviceId <= 0
      || !isB64(d.signSeed, 32) || !isB64(d.signPub, 32) || !isB64(d.dhPriv, 32) || !isB64(d.dhPub, 32)
      || (d.certSig != null && !isB64(d.certSig, 64))) throw new Error('bad_pack');
    const opkPrivs = keyMap(d.opkPrivs, 1000, 32);
    const nextOpkId = Number.isInteger(d.nextOpkId) && d.nextOpkId > 0 && d.nextOpkId <= 2147483647
      ? d.nextOpkId : Math.max(1000, ...Object.keys(opkPrivs).map(Number).map((n) => n + 1));
    importedDevice = {
      deviceId: d.deviceId, signSeed: d.signSeed, signPub: d.signPub,
      dhPriv: d.dhPriv, dhPub: d.dhPub,
      spkId: Number.isInteger(d.spkId) && d.spkId >= 0 && d.spkId <= 2147483647 ? d.spkId : 1,
      spkPrivs: keyMap(d.spkPrivs, 64, 32), spkPubs: keyMap(d.spkPubs, 64, 32),
      certSig: d.certSig || null, spkSigs: keyMap(d.spkSigs, 64, 64),
      label: typeof d.label === 'string' ? bwCut(d.label, 60) : '',
      opkPrivs, nextOpkId,
    };
  }
  identity = {
    signSeed: idn.signSeed, signPub: idn.signPub,
    dhPriv: idn.dhPriv, dhPub: idn.dhPub,
    // Importing means holding the recovery package; the recovery gate counts as passed (the true branch of the audit P2-2 decision function)
    recoveryExported: true,
  };
  if (!saveIdentity()) throw storageFullErr(); /* loopnight50: an import that never lands must not register on the server */
  if (importedDevice) { device = importedDevice; if (!saveDevice()) throw storageFullErr(); }
  return true;
}

// ---------- Public-key bundles (signature verification + fingerprint comparison) ----------
const bundleCache = new Map();
async function fetchBundle(handle, { fresh = false } = {}) {
  const cached = bundleCache.get(handle);
  if (!fresh && cached && cached.at <= Date.now() + 60000 && Date.now() - cached.at < 5 * 60 * 1000) return cached.bundle; /* loopnight49: clock jump back pinned a stale bundle */
  const bundle = await api(`/api/e2ee/bundle/${encodeURIComponent(handle)}`);
  if (bundle.enabled) {
    const idPub = b64d(bundle.identityPub);
    const okDh = await E.ed25519Verify(b64d(bundle.identityDhSig), E.sigMsg.identityDh(b64d(bundle.identityDhPub)), idPub);
    if (!okDh) throw new Error('bad_bundle_sig');
    for (const dev of bundle.devices) {
      const okCert = await E.ed25519Verify(b64d(dev.certSig), E.sigMsg.deviceCert(b64d(dev.devicePub), b64d(dev.deviceDhPub)), idPub);
      if (!okCert) throw new Error('bad_bundle_sig');
      if (dev.signedPrekey) {
        const okSpk = await E.ed25519Verify(b64d(dev.signedPrekey.sig), E.sigMsg.signedPrekey(dev.signedPrekey.keyId, b64d(dev.signedPrekey.pub)), idPub);
        if (!okSpk) throw new Error('bad_bundle_sig');
      }
    }
  }
  bundleCache.set(handle, { at: Date.now(), bundle });
  return bundle;
}

// ---------- Session send/receive ----------
const sessKey = (userId, deviceId) => `${userId}:${deviceId}`;
async function getSession(userId, deviceId) {
  const raw = sessions[sessKey(userId, deviceId)];
  if (!raw) return null;
  return {
    sess: E.RatchetSession.deserialize(raw.ser), degraded: raw.degraded,
    pendingInitial: raw.pendingInitial || null, initialEk: raw.initialEk || null,
  };
}
async function putSession(userId, deviceId, sess, degraded, extra = {}) {
  sessions[sessKey(userId, deviceId)] = {
    ser: sess.serialize(), degraded: Boolean(degraded),
    pendingInitial: extra.pendingInitial || null, initialEk: extra.initialEk || null,
  };
  saveSessions();
}
async function newInitiatorSession(bundle, dev) {
  const eph = await E.x25519Generate();
  const spkPub = b64d(dev.signedPrekey.pub);
  const opkPub = dev.oneTimePrekey ? b64d(dev.oneTimePrekey.pub) : null;
  const { sk, ad } = await E.x3dhInitiator({
    myIkDhPriv: b64d(identity.dhPriv), myIkDhPub: b64d(identity.dhPub), ephemeral: eph,
    peerIkDhPub: b64d(bundle.identityDhPub), peerSpkPub: spkPub, peerOpkPub: opkPub,
  });
  const sess = await E.RatchetSession.initiator({ sk, ad, peerSpkPub: spkPub });
  return {
    sess, degraded: !dev.oneTimePrekey,
    initial: {
      ikDh: identity.dhPub, ek: b64e(eph.pub),
      spkId: dev.signedPrekey.keyId, opkId: dev.oneTimePrekey ? dev.oneTimePrekey.keyId : null,
    },
  };
}
/* loopnight48: sending and receiving share one serialized ratchet
   session per peer device, but encryptFor and processEnvelope ran
   concurrently (a WS DM landing mid-send): both deserialized the
   same state, advanced different chains, and the later putSession
   rolled the other side back — counter reuse / undecryptable
   follow-ups. One promise-chain mutex for both critical sections. */
let sessChain = Promise.resolve();
function withSessLock(fn) {
  const run = sessChain.then(fn, fn);
  sessChain = run.then(() => {}, () => {});
  return run;
}
function encryptFor(bundle, dev, targetUserId, convPeerId, payloadObj, selfCopy) {
  return withSessLock(() => encryptForLocked(bundle, dev, targetUserId, convPeerId, payloadObj, selfCopy));
}
async function encryptForLocked(bundle, dev, targetUserId, convPeerId, payloadObj, selfCopy) {
  const key = sessKey(targetUserId, dev.deviceId);
  let entry = await getSession(targetUserId, dev.deviceId);
  /* loopnight25: the session was saved before deposit, so a failed
     first deposit (mailbox full / network) left a session the peer
     never saw an initial for — every later message went out as kind
     'msg' and was dropped no_session forever. Persist the initial
     block with the session until a deposit actually lands, and keep
     re-sending it (the responder's duplicate-initial guard covers
     the delivered-but-response-lost case). */
  let initial = entry ? entry.pendingInitial : null;
  if (!entry) {
    const made = await newInitiatorSession(bundle, dev);
    entry = made;
    initial = made.initial;
  }
  const { header, ciphertext } = await entry.sess.encrypt(enc.encode(JSON.stringify(payloadObj)));
  await putSession(targetUserId, dev.deviceId, entry.sess, entry.degraded,
    { pendingInitial: initial, initialEk: entry.initialEk || null });
  const env = {
    v: 1, kind: initial ? 'initial' : 'msg',
    from: W.me.id, fromDevice: device.deviceId, conv: convPeerId,
    ...(initial ? { initial } : {}),
    header: { dh: b64e(header.dh), pn: header.pn, n: header.n },
    ct: b64e(ciphertext),
  };
  await api('/api/e2ee/deposit', {
    method: 'POST',
    body: { toUserId: targetUserId, toDeviceId: dev.deviceId, envelope: b64e(enc.encode(JSON.stringify(env))) },
  });
  if (initial) {
    await putSession(targetUserId, dev.deviceId, entry.sess, entry.degraded,
      { pendingInitial: null, initialEk: entry.initialEk || null });
  }
  return { selfCopy: Boolean(selfCopy) };
}
/* loopnight107: item (outbox row) carries the stable mid/ts and the
   per-device delivery progress. Before, a partial success (one peer
   device landed, another failed) still showed an error, and the
   manual resend re-encrypted to EVERY device under a NEW mid — the
   landed device got a duplicate. Retries now skip delivered
   devices and reuse the mid (receivers dedupe by mid). */
async function sendTextToPeer(peer, text, item) {
  const payload = { text, ts: item ? item.ts : Date.now(), mid: item ? item.mid : b64e(E.rand(9)) };
  const bundle = await fetchBundle(peer.handle);
  if (!bundle.enabled) { const e = new Error('not_enabled'); e.code = 'not_enabled'; throw e; }
  const done = new Set(item ? (item.doneDevs || []) : []);
  const errors = [];
  let delivered = 0;
  for (const dev of bundle.devices) {
    if (done.has(dev.deviceId)) { delivered++; continue; }
    try {
      await encryptFor(bundle, dev, peer.id, peer.id, payload, false);
      delivered++;
      if (item) { item.doneDevs = [...done.add(dev.deviceId)]; persistOutbox107(); }
    } catch (e) { errors.push(e); }
  }
  // Self-sync copy: encrypted to one's own other devices (the session peer is still peer)
  if (!item || !item.selfDone) {
    try {
      const myBundle = await fetchBundle(W.me.handle);
      if (myBundle.enabled) {
        for (const dev of myBundle.devices) {
          if (dev.deviceId === device.deviceId) continue;
          try { await encryptFor(myBundle, dev, W.me.id, peer.id, payload, true); } catch { /* self-sync failure does not block sending */ }
        }
      }
    } catch { /* same as above */ }
    if (item) { item.selfDone = true; persistOutbox107(); }
  }
  if (errors.length) throw errors[0]; /* loopnight107: partial delivery stays queued for the missing devices only */
  if (!(history[peer.id] || []).some((m) => m.mid === payload.mid)) {
    (history[peer.id] = history[peer.id] || []).push({ dir: 'out', body: text, ts: payload.ts, mid: payload.mid, lid: b64e(E.rand(9)) });
    saveHistory();
  }
  return errors;
}

/* loopnight107: DM sends had no queue — a sending latch silently
   swallowed follow-ups during a weak-net flight, an offline send
   just errored for a manual resend, and reload lost the attempt
   (only the single draft slot survived). Mirror the main-chat
   queue: persisted outbox (account-scoped LS, same discipline as
   history/drafts), strict FIFO across peers, transient failures
   auto-retry with backoff, offline waits for the online event,
   refusals/exhaustion park failed with one retry + delete. */
let outbox107 = [];
try {
  const raw107 = LS.get('outbox', []);
  if (Array.isArray(raw107)) outbox107 = raw107.filter((x) => x && x.id && x.peerId && x.handle && typeof x.text === 'string' && x.text)
    .map((x) => ({ id: String(x.id), peerId: x.peerId, handle: x.handle, text: x.text, mid: x.mid || b64e(E.rand(9)), ts: x.ts || Date.now(), attempts: x.attempts || 0, state: x.state === 'failed' ? 'failed' : 'queued', code: x.code || '', doneDevs: Array.isArray(x.doneDevs) ? x.doneDevs : [], selfDone: Boolean(x.selfDone), retryAt: 0 }));
} catch { outbox107 = []; }
function persistOutbox107() { return LS.set('outbox', outbox107); }
let outboxUi107 = null; /* set by the chat face: () => repaint bar + messages */
let outboxDraining107 = false, outboxTimer107 = 0, outboxSendingId107 = '';
function scheduleOutbox107() {
  if (outboxTimer107) { clearTimeout(outboxTimer107); outboxTimer107 = 0; }
  const head = outbox107[0];
  if (!head || head.state === 'failed' || !head.retryAt) return;
  outboxTimer107 = setTimeout(() => { outboxTimer107 = 0; drainOutbox107(); }, Math.min(120000, Math.max(0, head.retryAt - Date.now())));
}
async function drainOutbox107() {
  if (outboxDraining107 || !device) return;
  const head = outbox107[0];
  if (!head || head.state === 'failed') { if (outboxUi107) outboxUi107(); return; }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { if (outboxUi107) outboxUi107(); return; }
  if (head.retryAt && head.retryAt > Date.now()) { if (outboxUi107) outboxUi107(); scheduleOutbox107(); return; }
  outboxDraining107 = true; outboxSendingId107 = head.id;
  if (outboxUi107) outboxUi107();
  try {
    await sendTextToPeer({ id: head.peerId, handle: head.handle }, head.text, head);
    outbox107 = outbox107.filter((y) => y.id !== head.id);
    persistOutbox107();
    if (outboxUi107) outboxUi107(head.peerId);
  } catch (e) {
    const st = e && e.status;
    const code = (e && (e.code || e.message)) || 'send_failed';
    const transient = code !== 'storage_full' && (!st || st === 408 || st === 429 || (st >= 500 && st <= 599) || code === 'rate_limited' || code === 'full');
    head.attempts = (head.attempts || 0) + 1;
    if (transient && head.attempts < 5) {
      head.retryAt = Date.now() + (code === 'rate_limited' || code === 'full' ? [15000, 30000, 60000, 60000] : [2000, 5000, 15000, 30000])[Math.min(3, head.attempts - 1)];
    } else {
      head.state = 'failed'; head.code = code; head.retryAt = 0;
    }
    persistOutbox107();
  } finally {
    outboxDraining107 = false; outboxSendingId107 = '';
    if (outboxUi107) outboxUi107();
    scheduleOutbox107();
  }
  if (outbox107.length && outbox107[0].state !== 'failed' && !(outbox107[0].retryAt > Date.now())) drainOutbox107();
}
window.addEventListener('online', () => drainOutbox107());
document.addEventListener('visibilitychange', () => { if (!document.hidden) drainOutbox107(); });
window.addEventListener('pageshow', (ev) => { if (ev.persisted) drainOutbox107(); });

// ---------- Receiving ----------
function processEnvelope(row) { return withSessLock(() => processEnvelopeLocked(row)); }
async function processEnvelopeLocked(row) {
  const env = JSON.parse(dec.decode(b64d(row.envelope)));
  // Sender identity follows the row.fromUserId the server stored under session auth: the envelope's from is
  // a sender-filled field; selecting a session by it would invite impersonation (a forged initial, once opened, would overwrite the real peer's
  // stored session). Packages whose claim disagrees with the stored record are discarded directly.
  const fromId = row.fromUserId;
  if (env.from != null && Number(env.from) !== Number(fromId)) throw new Error('from_mismatch');
  const fromDev = env.fromDevice;
  const convPeer = fromId === W.me.id ? env.conv : fromId;
  /* loopnight25: structurally corrupt envelopes (bad header shapes,
     fractional counters, undecodable ct) used to burn five mailbox
     retries before ack; they can never succeed — classify bad_envelope
     and drop at once. */
  const isInt = (v) => Number.isInteger(v) && v >= 0 && v <= 2147483647;
  let headerDh = null, ctBytes = null;
  try {
    headerDh = b64d(env.header && env.header.dh);
    ctBytes = typeof env.ct === 'string' && env.ct.length <= 131072 ? b64d(env.ct) : null;
  } catch { /* bad_envelope below */ }
  if ((env.kind !== 'initial' && env.kind !== 'msg')
    || !Number.isInteger(fromDev) || fromDev <= 0
    || !headerDh || headerDh.length !== 32
    || !isInt(env.header && env.header.pn) || !isInt(env.header && env.header.n)
    || !ctBytes || ctBytes.length < 16) throw new Error('bad_envelope');
  let entry = await getSession(fromId, fromDev);
  const priorInitialEk = entry ? entry.initialEk : null;
  let usedOpkId = null;
  if (env.kind === 'initial') {
    const init = env.initial || {};
    /* loopnight25: replaying a captured initial (same ephemeral) used
       to rebuild the responder session from scratch and overwrite the
       advanced one — ratchet reset + duplicate history. A genuine
       re-init carries a fresh ephemeral; the same one is a replay. */
    if (priorInitialEk && init.ek === priorInitialEk) throw new Error('duplicate_initial');
    let ekBytes = null;
    try { ekBytes = b64d(init.ek); } catch { /* bad_envelope below */ }
    if (!ekBytes || ekBytes.length !== 32 || !isInt(init.spkId)
      || (init.opkId != null && !isInt(init.opkId))) throw new Error('bad_envelope');
    // Identity-binding check: the initiator IK carried by an initial must equal that account's identity DH public key in the public-key directory
    // (directory responses have passed full-chain signature verification). X3DH's DH1=DH(IK_A, SPK_B) means an impersonator, even choosing
    // their own ephemeral keys, cannot compute the session key — provided the IK is pinned to the account here and envelopes may not self-certify.
    if (!row.fromHandle) throw new Error('unknown_sender');
    const senderBundle = await fetchBundle(row.fromHandle);
    if (!senderBundle.enabled || senderBundle.userId !== fromId) throw new Error('unknown_sender');
    if (init.ikDh !== senderBundle.identityDhPub) throw new Error('ik_mismatch');
    const spkPriv = device.spkPrivs[init.spkId];
    if (!spkPriv) throw new Error('no_spk');
    let opkPriv = null;
    if (init.opkId != null) {
      opkPriv = device.opkPrivs[init.opkId] ? b64d(device.opkPrivs[init.opkId]) : null;
      if (!opkPriv) throw new Error('no_opk');
      usedOpkId = init.opkId;
    }
    const { sk, ad } = await E.x3dhResponder({
      myIkDhPriv: b64d(identity.dhPriv), myIkDhPub: b64d(identity.dhPub),
      mySpkPriv: b64d(spkPriv), myOpkPriv: opkPriv,
      peerIkDhPub: b64d(init.ikDh), peerEkPub: b64d(init.ek), usedOpk: init.opkId != null,
    });
    const sess = await E.RatchetSession.responder({
      sk, ad, spkKeyPair: { priv: b64d(spkPriv), pub: b64d(device.spkPubs[init.spkId]) },
    });
    entry = { sess, degraded: init.opkId == null };
  }
  if (!entry) throw new Error('no_session');
  const header = { dh: headerDh, pn: env.header.pn, n: env.header.n };
  const pt = await entry.sess.decrypt(header, ctBytes);
  const payload = JSON.parse(dec.decode(pt));
  await putSession(fromId, fromDev, entry.sess, entry.degraded, {
    pendingInitial: entry.pendingInitial || null,
    initialEk: env.kind === 'initial' ? env.initial.ek : priorInitialEk,
  });
  if (usedOpkId != null) { delete device.opkPrivs[usedOpkId]; saveDevice(); }
  /* loopnight107: a retried deposit (partial-device resend, self-sync
     replay) decrypts as a fresh ratchet message with the SAME mid —
     without this guard it landed as a duplicate bubble. */
  if (!(payload.mid && (history[convPeer] || []).some((m) => m.mid === payload.mid))) {
    (history[convPeer] = history[convPeer] || []).push({
      dir: fromId === W.me.id ? 'out' : 'in', body: String(payload.text || ''), ts: payload.ts || row.createdAt, mid: payload.mid || '',
      lid: b64e(E.rand(9)),
    });
  }
  saveHistory();
  if (row.fromHandle) {
    peersMeta[convPeer] = { ...(peersMeta[convPeer] || {}), handle: fromId === W.me.id ? (peersMeta[convPeer]?.handle || '') : row.fromHandle };
    savePeers();
  }
  return convPeer;
}
let syncing = false;
async function syncMailbox(onDone) {
  if (!device || syncing) { onDone && onDone(); return; }
  syncing = true;
  try {
    const { messages } = await api(`/api/e2ee/mailbox?deviceId=${device.deviceId}`);
    const ack = [];
    let touched = false;
    for (const row of messages) {
      // Junk packages are discarded early (audit P1-1 item 3): try opening the envelope first — a structurally corrupt package can never succeed
      // on retry, so ack and discard it directly rather than letting it starve fetching by queueing by id ahead of legitimate messages.
      let env = null;
      try { env = JSON.parse(dec.decode(b64d(row.envelope))); } catch { /* structurally corrupt */ }
      if (!env) { ack.push(row.id); continue; }
      try {
        await processEnvelope(row);
        ack.push(row.id);
        touched = true;
        delete mailFail[row.id];
      } catch (e) {
        // Doomed categories (identity-binding failure / prekey consumed / ordinary package with no session) are discarded immediately;
        // the rest (decryption failure / transient errors) keep the "drop only after repeated failures" count, so genuine packages are never killed by mistake.
        if (E.classifyMailFailure({ kind: env.kind, code: e && e.message }) === 'drop') {
          ack.push(row.id);
          delete mailFail[row.id];
        } else {
          mailFail[row.id] = (mailFail[row.id] || 0) + 1;
          if (mailFail[row.id] >= 5) ack.push(row.id); // packages that repeatedly cannot be opened are discarded so the mailbox cannot jam (expiry cleanup does the same)
        }
      }
    }
    LS.set('mailfail', mailFail);
    if (ack.length) await api('/api/e2ee/mailbox/ack', { method: 'POST', body: { deviceId: device.deviceId, ids: ack } });
    await replenishPrekeys().catch(() => {});
    if (touched && onDone) onDone();
  } catch { /* retry next round */ } finally { syncing = false; }
}

// ---------- WS signaling ----------
/* loopnight22: this socket had no onclose at all — one network
   switch or server restart (every deploy) killed realtime DM
   notices until a manual reload, silently degrading to the 30s
   mailbox poll. Reconnect with backoff (reset on open), app-ping
   every 25s with dead-socket detection, and an immediate retry
   when the tab returns to the foreground or the network returns. */
function connectWs(onDm) {
  let ws = null, retryMs = 3000, pingTimer = null, lastFrameAt = 0, reconnectTimer = null;
  const schedule = () => {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; open(); }, retryMs);
    retryMs = Math.min(60000, retryMs * 2);
  };
  const open = () => {
    try {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${window.BW_BASE || ''}/ws`);
    } catch { schedule(); return; }
    ws.onmessage = (ev) => {
      lastFrameAt = Date.now();
      try {
        const f = JSON.parse(ev.data);
        if (f.type === 'dm' || f.type === 'dm-invite') onDm(f.type);
      } catch { /* frames not for this surface (group chat etc.) are ignored */ }
    };
    ws.onopen = () => {
      retryMs = 3000;
      lastFrameAt = Date.now();
      try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* noop */ }
      onDm('reconnect'); // catch up anything missed while the socket was down
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (!ws || ws.readyState !== 1) return;
        if (Date.now() - lastFrameAt > 70000) { try { ws.close(); } catch { /* noop */ } return; }
        try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* noop */ }
      }, 25000);
    };
    ws.onclose = () => {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      ws = null;
      schedule();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
  };
  const wake = () => {
    if (document.hidden) return;
    if (ws && ws.readyState <= 1) return; // connecting or open
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    retryMs = 3000;
    open();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  /* loopnight70: bfcache restore is neither a visibility flip nor
     an online event — the socket closed on freeze and the backoff
     timer (up to 60s) was the only revival. Wake on pageshow. */
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) wake(); });
  open();
}

// ---------- DOM helpers ----------
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (tag === 'button') n.type = 'button'; /* loopnight86: implicit submit; submit callers set it after */
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
  /* loop173: bare URLs in people-to-people bubbles were dead text
     (main chat / community posts / share pages linkify since
     loop171) - a link pasted into a group room or DM could not be
     tapped. Same boundary rules as inlineMd: CJK/fullwidth/Arabic
     punctuation ends the URL, trailing closers trim while
     unmatched, host must contain a dot, www./bare domains stay
     unlinked (loop171 ruling). Built with text nodes + a real <a>,
     never innerHTML, so message text cannot inject markup. */
function bwLinkifyInto(parent, text) {
    text = String(text == null ? '' : text);
    var re = /https?:\/\/[^\s<>*`"，。、；：！？【】《》「」『』（）〈〉〔〕｛｝［］…·～—｜«»‘’“”‹›،؛؟]+/gi;
    var last = 0, m;
    while ((m = re.exec(text))) {
      var url = m[0];
      /* loop138: split() recount per trimmed closer was quadratic
         (20k closers in a legal 20k-char message froze the pane
         ~3.8-5s on every render); count once, walk an end pointer,
         same trim decisions (loop137 server trimBareUrl twin). */
      var counts = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 };
      for (var ci = 0; ci < url.length; ci++) if (url[ci] in counts) counts[url[ci]]++;
      var openOf = { ')': '(', ']': '[', '}': '{' };
      var end = url.length;
      for (;;) {
        if (end <= 0) break;
        var ch = url[end - 1];
        if (/[.,;:!?，。；：！？、）】》」』'"’”»…]/.test(ch)) { end--; continue; }
        if (ch in openOf && counts[ch] > counts[openOf[ch]]) { counts[ch]--; end--; continue; }
        break;
      }
      url = url.slice(0, end);
      if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) continue;
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.className = 'bw-plain-link'; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = url;
      parent.appendChild(a);
      last = m.index + url.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    return parent;
  }

/* loop113: plain message links used bare target=_blank, bypassing
   the built-in-browser-first rule (main chat routes inchat/.apk/
   t.me; help/terms go through BwSurface). In Life that left the
   app (or died in the WebView); on web a blocked popup was a dead
   tap. Same exceptions as bwLinkKind; modifier/middle/long-press
   stay native (real href kept). */
document.addEventListener('click', function (ev) {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
  var a = ev.target && ev.target.closest ? ev.target.closest('a.bw-plain-link') : null;
  if (!a) return;
  var url = a.getAttribute('href') || '';
  if (!/^https?:\/\//i.test(url)) return;
  if (/\.apk($|[?#])/i.test(url)) { ev.preventDefault(); try { window.location.assign(url); } catch (e) { window.open(url, '_blank', 'noopener'); } return; }
  if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(url)) { ev.preventDefault(); try { window.open(url, '_blank', 'noopener'); } catch (e) { window.location.assign(url); } return; }
  if (window.BwSurface && BwSurface.openWeb) { ev.preventDefault(); BwSurface.openWeb(url); }
});
function card(...children) {
  const c = el('div', 'card');
  c.style.marginTop = '16px';
  for (const ch of children) c.appendChild(ch);
  return c;
}
function note(text, kind = '') {
  const d = el('div', `alert ${kind}`.trim());
  d.style.marginTop = '14px';
  d.textContent = text;
  return d;
}
function btn(label, cls = 'btn') {
  const b = el('button', cls, label);
  b.type = 'button';
  return b;
}

// ---------- Enable and recovery (shared by home/devices) ----------
function renderEnableFlow(container, onEnabled) {
  container.innerHTML = '';
  const p1 = el('p', 'mut small', D.enableB);
  const warn = note(D.recoveryWarn, 'err');
  const enableBtn = btn(D.enableBtn, 'btn primary');
  const labelInput = document.createElement('input');
  labelInput.placeholder = D.deviceLabelPh || ''; labelInput.setAttribute('aria-label', D.deviceLabel || D.deviceLabelPh || ''); /* loopnight59 */
  labelInput.maxLength = 60;
  const field = el('div', 'field');
  const lab = el('label', '', D.deviceLabel || '');
  field.append(lab, labelInput);
  const status = el('p', 'small');
  enableBtn.onclick = async () => {
    enableBtn.disabled = true;
    status.textContent = D.loading;
    try {
      // Recovery-gate order (audit P2-2): first generate the identity and device locally only, persist them, and mark
      // recoveryExported=false; register with the server **only after the export is confirmed** (see
      // completeEnableAfterExport). Refreshing/closing the page cannot bypass it: renderHome checks the gate on entry.
      identity = await genIdentityLocal();
      identity.recoveryExported = false;
      if (!saveIdentity()) throw storageFullErr(); /* loopnight50 */
      device = await genDeviceLocal(labelInput.value.trim());
      if (!saveDevice()) throw storageFullErr();
      renderRecoveryGate(container, completeEnableAfterExport);
    } catch (e) {
      status.textContent = errText(e);
      enableBtn.disabled = false;
    }
  };
  const importT = el('h2', 'card-t', D.importT);
  const importB = el('p', 'mut small', D.importB);
  const importArea = document.createElement('textarea');
  importArea.rows = 4;
  importArea.style.width = '100%';
  const importPass = packImportPassField();
  const importBtn = btn(D.importBtn, 'btn');
  importBtn.onclick = async () => {
    try {
      // openPack accepts both formats: v2 sealed packs need the passphrase; v1
      // plaintext packs still import (legacy) so nobody is locked out (audit P1-1).
      if (importArea.value.length > 2 * 1024 * 1024) throw new Error('bad_pack'); /* loopnight25 */
      const { pack, legacy } = await E.openPack(JSON.parse(importArea.value), importPass.value);
      applyPack(pack);
      const me = await api('/api/e2ee/me');
      if (!me.enabled) await registerIdentityOnServer(identity);
      if (!device) {
        device = await buildDeviceLocal('');
        saveDevice();
      }
      if (legacy) {
        // The imported pack travelled unprotected: say so, and hold the notice on
        // screen briefly before the reload takes it away.
        status.textContent = D.importLegacy;
        await new Promise((r) => setTimeout(r, 3500));
      }
      onEnabled && onEnabled();
      location.reload();
    } catch (e) {
      status.textContent = (e && e.code === 'storage_full') ? (D.storageFull || D.importBad)
        : (e && e.message === 'bad_passphrase') ? D.packPassWrong
        : (e && e.message === 'passphrase_required') ? D.packPassNeed
        : D.importBad;
    }
  };
  container.append(
    card(el('h2', 'card-t', D.enableT), p1, warn, field, enableBtn, status),
    card(importT, importB, importArea, importPass, importBtn),
  );
}
// A recovery-package export is forced after enabling (design section 4.5): only when an export (download or copy) actually happens is entry to
// DMs allowed. Audit P2-2 corrections: 1) in the new enable flow the keys are not yet on the server before this point; registration happens after the export is confirmed
// (completeEnableAfterExport); 2) a failed copy **must not** pass — it automatically switches to a
// download export, and only once the export stands does the flow continue.
function renderRecoveryGate(container, onEnabled) {
  container.innerHTML = '';
  const t = el('h2', 'card-t', D.recoveryT);
  const b = el('p', 'small', D.recoveryB);
  const warn = note(D.recoveryWarn, 'err');
  const status = el('p', 'small');
  status.setAttribute('role', 'status'); /* loop107: export outcome is announced, not silent */
  const finish = async () => { try { await onEnabled(); } catch (e) { status.textContent = errText(e); } };
  const pass = packPassFields();
  const dl = btn(D.exportBtn, 'btn primary');
  /* loopnight109: double-tapping copy/download ran finish() twice
     (double registration + reload race) and sealed two packs. */
  let exportBusy109 = false;
  dl.onclick = async () => {
    if (exportBusy109) return;
    if (!pass.valid()) { status.textContent = D.packPassShort; return; }
    exportBusy109 = true; dl.disabled = true; cp.disabled = true;
    try { downloadPackText(await sealedPackText(pass.value())); } catch (e) { exportBusy109 = false; dl.disabled = false; cp.disabled = false; status.textContent = errText(e); return; }
    finish();
  };
  const cp = btn(D.copyBtn, 'btn');
  cp.onclick = async () => {
    if (exportBusy109) return;
    if (!pass.valid()) { status.textContent = D.packPassShort; return; }
    exportBusy109 = true; dl.disabled = true; cp.disabled = true;
    let text;
    try { text = await sealedPackText(pass.value()); } catch (e) { exportBusy109 = false; dl.disabled = false; cp.disabled = false; status.textContent = errText(e); return; }
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; }
    catch { /* clipboard unavailable/refused: try the legacy path every
               other copy face falls back to before switching exports */ }
    if (!copied) { /* loop107 */
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.readOnly = true;
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        const prevFocus = document.activeElement;
        document.body.appendChild(ta); ta.focus({ preventScroll: true }); ta.select();
        try { ta.setSelectionRange(0, ta.value.length); } catch {}
        copied = document.execCommand('copy');
        ta.remove();
        try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch {}
      } catch { copied = false; }
    }
    /* loop107: the outcome was silent — copy success showed nothing,
       and a refused copy silently became a download the user never
       asked for. Say which export actually happened (chrome dict,
       no new copy); a failed download switch re-arms the buttons
       instead of leaving the gate dead. Still never passes without
       a real export. */
    const S107 = window.BW_STRINGS || {};
    if (copied) status.textContent = S107.copied || 'Copied';
    else {
      status.textContent = S107.copyFailed || 'Copy failed';
      try { downloadPackText(text); }
      catch (e) { exportBusy109 = false; dl.disabled = false; cp.disabled = false; status.textContent = errText(e); return; }
    }
    finish();
  };
  container.append(card(t, b, warn, pass.wrap, dl, document.createTextNode(' '), cp, status));
}

// Cleanup after the recovery gate (new enable flow only): mark exported -> register the identity (already existing counts as success;
// a midway retry is safe) -> register the local device -> reload the whole page back to the normal home.
async function completeEnableAfterExport() {
  identity.recoveryExported = true;
  if (!saveIdentity()) throw storageFullErr(); /* loopnight50: gate must not pass on an unsaved identity */

  try { await registerIdentityOnServer(identity); }
  catch (e) { if (!e || e.code !== 'exists') throw e; }
  if (!device) { device = await genDeviceLocal(''); if (!saveDevice()) throw storageFullErr(); }
  if (!device.deviceId) { await registerDeviceOnServer(device); saveDevice(); }
  location.reload();
}

// ---------- Home (home mode) ----------
function renderHome() {
  if (!root) return;
  root.innerHTML = '';
  if (!identity) { renderEnableFlow(root, () => location.reload()); renderInvites(root); return; }
  // Recovery gate (audit P2-2): a newly enabled identity that has not exported its recovery package returns to the gate at every entry;
  // a refresh must not skip it (the decision lives in e2ee-core.needsRecoveryGate, including the legacy grandfather clause).
  if (E.needsRecoveryGate(identity, { serverEnabled: W.serverEnabled, hasDeviceId: Boolean(device && device.deviceId) })) {
    renderRecoveryGate(root, completeEnableAfterExport);
    renderInvites(root);
    return;
  }
  if (!W.serverEnabled) {
    root.append(note(D.notRegistered || '', 'err'));
    renderEnableSync(root);
    renderInvites(root);
    return;
  }
  if (!device || !device.deviceId) {
    const c = card(el('h2', 'card-t', D.needDeviceT), el('p', 'mut small', D.needDeviceB));
    const b = btn(D.enableBtn, 'btn primary');
    b.onclick = async () => {
      /* loopnight25: resume a locally saved but unregistered device
         instead of minting a second one. loop151: a failed register
         was an unhandled rejection — the tap did nothing at all. */
      b.disabled = true;
      try {
        if (device && !device.deviceId) { await registerDeviceOnServer(device); saveDevice(); }
        else { device = await buildDeviceLocal(''); saveDevice(); }
        location.reload();
      } catch {
        b.disabled = false;
        if (!c.querySelector('.dm-enable-fail151')) {
          const n151 = note(D.enableFail151 || 'This device could not be registered — nothing changed. Please retry.', 'err');
          n151.classList.add('dm-enable-fail151');
          c.append(n151);
        }
      }
    };
    c.append(b);
    root.append(c);
    return;
  }
  renderInvites(root);
  // New-conversation form
  const formCard = card(el('h2', 'card-t', D.newChatT));
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.placeholder = D.handlePh; input.setAttribute('aria-label', D.handlePh || ''); /* loopnight59 */
  input.required = true;
  /* loop105: the pattern blocked '@alice'/'Alice'/fullwidth
     before onsubmit's own strip-@+lowercase could run, while
     the placeholder says 'their @handle' and ident-norm
     accepts all three shapes. Admit exactly those shapes;
     truly invalid still gets the pattern bubble. */
  input.pattern = '\\s*[@＠]*[A-Za-z0-9_Ａ-Ｚａ-ｚ０-９_]{3,20}\\s*';
  input.setAttribute('enterkeyhint', 'go'); input.dir = 'ltr'; /* loop105 */
  input.setAttribute('autocapitalize', 'off'); input.spellcheck = false; input.autocomplete = 'off'; /* loopnight61: autocapitalize broke the lowercase handle pattern on mobile */
  const go = btn(D.startBtn, 'btn primary');
  go.type = 'submit';
  form.append(input, document.createTextNode(' '), go);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const h = normHandle105(input.value); /* loop105: fullwidth/zero-width fold, ident-norm twin */
    if (h) location.href = `/dm/chat/${encodeURIComponent(h)}`;
  };
  formCard.append(form);
  root.append(formCard);
  // Conversation list (driven by local history; the server does not know conversation relationships)
  const listCard = card(el('h2', 'card-t', D.chatsT));
  const peers = Object.keys(history).filter(pid => (history[pid] || []).length);
  if (!peers.length) { var dmEm = el('p', 'mut small', D.listEmpty); dmEm.setAttribute('role', 'status'); listCard.append(dmEm); } /* loopnight90 */
  for (const pid of peers) {
    const msgs = history[pid];
    const last = msgs[msgs.length - 1];
    const meta = peersMeta[pid] || {};
    const rowEl = el('div', 'bw-postrow');
    rowEl.setAttribute('data-bw2', 'M1'); // T-116 batch 3: conversation row face
    const ava = el('span', 'bw2-avatar', bwInitial(meta.handle || pid));
    ava.setAttribute('aria-hidden', 'true');
    const grow = el('div', 'grow');
    const a = el('a', 'title', `@${meta.handle || pid}`);
    a.href = `/dm/chat/${meta.handle || ''}`;
    const sub = el('p', 'tiny mut', `${last.dir === 'out' ? '↑ ' : ''}${bwCut(last.body, 60)}`);
    sub.style.margin = '3px 0 0';
    grow.append(a, sub);
    rowEl.append(ava, grow);
    listCard.append(rowEl);
  }
  const devBtn = el('a', 'btn', D.devicesT);
  devBtn.href = (window.BW_BASE || '') + '/dm/devices';
  listCard.append(el('p', '', ''), devBtn);
  root.append(listCard);
  syncMailbox(() => renderHomeSoft());
}
function renderHomeSoft() { /* after a mailbox sync, do not re-render the whole page (typing would be interrupted); the list is fresh on the next entry */ }
  function bwTs102(v) { /* loop102: date-only = local day, numeric-string/seconds epoch = epoch, space shape = local (bw-time rules; fmt copies had drifted) */
    if (typeof v === 'string') {
      var s102 = v.trim();
      var dm102 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s102);
      if (dm102) {
        var dd102 = new Date(+dm102[1], +dm102[2] - 1, +dm102[3]);
        return (dd102.getFullYear() === +dm102[1] && dd102.getMonth() === +dm102[2] - 1 && dd102.getDate() === +dm102[3]) ? dd102 : new Date(NaN);
      }
      if (/^-?\d+(\.\d+)?$/.test(s102)) v = Number(s102);
      else return new Date(s102.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, '$1T$2'));
    }
    if (typeof v === 'number' && Math.abs(v) >= 1e9 && Math.abs(v) < 2e10) v = v * 1000;
    return new Date(v);
  }
/* loop105: twin of src/ident-norm normalizeHandleInput --
   fullwidth fold, zero-width strip, trim, lowercase, strip @. */
function normHandle105(v) {
  return String(v || '')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .trim().toLowerCase().replace(/^@+/, '').trim();
}
function renderInvites(container) {
  const invites = W.invites || [];
  if (!invites.length) return;
  const c = card(el('h2', 'card-t', D.invitesT));
  for (const inv of invites) {
    const p = el('p', 'small', '');
    const a = el('a', '', `@${inv.handle}`);
    a.href = `/dm/chat/${inv.handle}`;
    /* loopnight10: local calendar day, not the UTC date. */
    const invD = bwTs102(inv.createdAt); /* loop102 */
    const invDay = isNaN(invD.getTime()) ? '' : invD.toLocaleDateString(document.documentElement.lang || undefined);
    p.append(a, document.createTextNode(` · ${invDay} `));
    /* loopnight116: no way to refuse — the invite card sat here
       forever unless you enabled chat. Decline deletes the row. */
    const db116 = btn(D.declineLbl || 'Decline', 'btn sm');
    db116.onclick = async () => {
      db116.disabled = true;
      try {
        await api('/api/e2ee/invite/dismiss', { method: 'POST', body: { handle: inv.handle } });
        W.invites = (W.invites || []).filter((x) => x.handle !== inv.handle);
        p.remove();
        if (!W.invites.length) c.remove();
      } catch {
        /* loop151: failure only re-enabled the button in silence —
           the invite looked refused and was not. Say so, once. */
        db116.disabled = false;
        if (!p.querySelector('.dm-dismiss-fail151')) {
          const n151 = note(D.dismissFail151 || 'Could not decline this invite — nothing changed. Please retry.', 'err');
          n151.classList.add('dm-dismiss-fail151');
          p.append(n151);
        }
      }
    };
    p.append(db116);
    c.append(p);
  }
  container.append(c);
}
function renderEnableSync(container) {
  const b = btn(D.enableBtn, 'btn primary');
  b.onclick = async () => {
    try {
      await registerIdentityOnServer(identity);
      if (!device) { device = await buildDeviceLocal(''); saveDevice(); }
      location.reload();
    } catch { /* errors such as already-registered are judged again on the next page entry */ location.reload(); }
  };
  container.append(card(el('p', 'mut small', D.notRegisteredB || ''), b));
}

// ---------- Chat page (chat mode) ----------
const chatState = { bundle: null, reportMode: false, selected: new Set(), trusted: true };
/* loopnight105: reading history, mailbox sync appended new messages
   below the fold in silence (main chat / groups have the pill).
   Sticky jump-to-latest pill inside the scroll card + count. */
let dmJump105 = null, dmJumpN105 = null, dmJumpRaf105 = 0;
function syncDmJump105() {
  const box = document.getElementById('dm-msgs');
  const cardEl = box && box.closest('.bw-chat');
  if (!dmJump105 || !cardEl) return;
  const dist = cardEl.scrollHeight - cardEl.scrollTop - cardEl.clientHeight;
  const show = dist > 240;
  dmJump105.hidden = !show;
  if (!show || !dmJumpN105) return;
  const fold = cardEl.getBoundingClientRect().bottom - 4;
  const rows = box.querySelectorAll('.bw-msg');
  let n = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].getBoundingClientRect().top >= fold) n++;
    else break;
  }
  dmJumpN105.hidden = !n;
  dmJumpN105.textContent = n > 99 ? '99+' : String(n);
  dmJump105.setAttribute('aria-label', (D.jumpLatest || 'Jump to latest') + (n ? ' · ' + String(D.newBelow || '{n} new messages').replace('{n}', n) : ''));
}
function renderChat() {
  if (!root) return;
  root.innerHTML = '';
  if (!identity || !device) {
    const c = card(el('h2', 'card-t', D.enableT), el('p', 'mut small', D.enableB));
    const a = el('a', 'btn primary', D.enableBtn);
    a.href = (window.BW_BASE || '') + '/dm';
    c.append(a);
    root.append(c);
    return;
  }
  // An identity that has not passed the recovery gate does not enter the chat page (audit P2-2): direct links are likewise bounced back home to pass the gate.
  if (identity.recoveryExported === false) { location.href = (window.BW_BASE || '') + '/dm'; return; }
  const banners = el('div');
  banners.id = 'dm-banners';
  const safety = document.createElement('details');
  safety.className = 'card';
  safety.style.marginTop = '16px';
  const sum = el('summary', 'small', D.safetyT);
  const safetyBody = el('div');
  safetyBody.id = 'dm-safety';
  safety.append(sum, safetyBody);
  const msgsCard = el('div', 'card bw-chat');
  msgsCard.style.marginTop = '16px';
  const msgsBox = el('div');
  msgsBox.id = 'dm-msgs';
  msgsCard.append(msgsBox);
  const jumpRow105 = el('div', 'bw-jumpnew-stickyrow');
  dmJump105 = document.createElement('button');
  dmJump105.type = 'button';
  dmJump105.className = 'bw-jumpnew';
  dmJump105.hidden = true;
  dmJump105.setAttribute('aria-label', D.jumpLatest || 'Jump to latest');
  dmJump105.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
  dmJumpN105 = el('span', 'bw-jumpnew-n');
  dmJumpN105.hidden = true;
  dmJump105.append(dmJumpN105);
  dmJump105.onclick = () => {
    let reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch {}
    try { msgsCard.scrollTo({ top: msgsCard.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); }
    catch { msgsCard.scrollTop = msgsCard.scrollHeight; }
  };
  jumpRow105.append(dmJump105);
  msgsCard.append(jumpRow105);
  msgsCard.addEventListener('scroll', () => {
    if (dmJumpRaf105) return;
    dmJumpRaf105 = requestAnimationFrame(() => { dmJumpRaf105 = 0; syncDmJump105(); });
  }, { passive: true });
  const histNote = el('p', 'tiny mut', D.historyNote);
  histNote.style.marginTop = '10px';
  const reportBar = el('div');
  reportBar.id = 'dm-reportbar';
  const form = document.createElement('form');
  form.className = 'card';
  form.setAttribute('data-bw2', 'M5'); // T-116 batch 3: composer dock face
  form.style.marginTop = '14px';
  const field = el('div', 'field');
  field.style.marginTop = '0';
  const lab = el('label', '', D.sendLabel);
  lab.htmlFor = 'dm-body';
  const ta = document.createElement('textarea');
  ta.id = 'dm-body';
  ta.rows = 3;
  ta.required = true;
  ta.maxLength = TEXT_MAX;
  ta.placeholder = D.sendPh;
  field.append(lab, ta);
  /* loopnight102: DM draft per peer survives reload/navigation
     (history already lives in this device's localStorage, scoped
     to the account; the draft rides the same store discipline).
     Cleared only after a send lands. */
  let draft102 = null;
  const bindDraft102 = () => { if (!draft102 && window.BwDraft) draft102 = BwDraft.bind(ta, `dm:${W.peer.id}@u${W.me.id}`); };
  if (window.BwDraft) bindDraft102(); else document.addEventListener('DOMContentLoaded', bindDraft102); /* loopnight102: script order */
  const errBox = note('', 'err');
  errBox.hidden = true;
  /* loop117: the empty-send line stayed while typing the fix;
     queue-full/save-failed lines (with retry) are not this one. */
  ta.addEventListener('input', () => {
    if (ta.value.trim() && errBox.textContent === (D.sendPh || '')) errBox.hidden = true;
  });
  /* loopnight107: outbox bar above the send button, same chip form
     as the main queue; other peers' items merge as a count. */
  const queueBar107 = el('div', 'queue-bar bw-outbox');
  queueBar107.hidden = true;
  queueBar107.setAttribute('aria-live', 'polite');
  const renderOutbox107 = () => {
    const mine = outbox107.filter((q) => Number(q.peerId) === Number(W.peer.id));
    const others = outbox107.length - mine.length;
    queueBar107.innerHTML = '';
    queueBar107.hidden = !outbox107.length;
    if (!outbox107.length) return;
    const lbl = el('span', 'q-lbl', `${D.queuedLbl || 'Queued'} · ${mine.length}`);
    queueBar107.append(lbl);
    if (others > 0) {
      /* loop154: was a dead span — one tap to that peer's chat */
      const ob154 = el('button', 'q-lbl q-other', String(D.qOtherSessions || '{n} waiting in other chats').replace('{n}', others));
      ob154.type = 'button';
      ob154.style.cssText = 'border:0;background:none;font:inherit;cursor:pointer;padding:6px 2px;min-height:48px;text-align:start';
      ob154.onclick = () => {
        const other = outbox107.find((q) => Number(q.peerId) !== Number(W.peer.id));
        if (other && /^[a-z0-9_]{3,20}$/.test(other.handle || '')) location.href = (window.BW_BASE || '') + '/dm/chat/' + other.handle; /* loopcont34: keep preview/base prefix like sibling links */
      };
      queueBar107.append(ob154);
    }
    const blocked154 = !!(outbox107[0] && outbox107[0].state === 'failed');
    mine.forEach((q) => {
      const chip = el('span', `q-chip q-${q.state}`);
      let label;
      if (q.id === outboxSendingId107) label = D.qStateSending || 'Sending'; /* loop154 */
      else if (q.state === 'failed') label = D.qStateFailed || 'Not sent — retry available';
      else if (blocked154 && q.state === 'queued' && q !== outbox107[0]) label = D.qStatePaused || 'Paused'; /* loop154 */
      else if (typeof navigator !== 'undefined' && navigator.onLine === false) label = D.qOfflineQueued || 'Saved on this device — sends when back online';
      else if (q.retryAt && q.retryAt > Date.now()) label = String(D.sfBusyQueued || 'Queued — retrying automatically in {s}s').replace('{s}', Math.max(1, Math.ceil((q.retryAt - Date.now()) / 1000)));
      else label = D.queuedLbl || 'Queued';
      chip.append(el('span', 'q-state', label));
      const qt = el('span', 'q-t', bwCut(q.text, 28)); qt.title = q.text;
      chip.append(qt);
      if (q.state === 'failed') {
        const rb = el('button', 'q-retry', D.retryB || 'Retry'); rb.type = 'button';
        rb.onclick = () => { q.state = 'queued'; q.attempts = 0; q.code = ''; q.retryAt = 0; persistOutbox107(); renderOutbox107(); drainOutbox107(); };
        chip.append(rb);
      }
      if (q.id !== outboxSendingId107) {
        const x = el('button', 'q-del', '✕'); x.type = 'button';
        x.setAttribute('aria-label', `${D.p1MemDelete || 'Delete'}：${bwCut(q.text, 28)}`);
        x.onclick = () => { outbox107 = outbox107.filter((y) => y.id !== q.id); persistOutbox107(); renderOutbox107(); drainOutbox107(); };
        chip.append(x);
      }
      queueBar107.append(chip);
    });
  };
  outboxUi107 = (sentPeerId) => { renderOutbox107(); if (sentPeerId != null && Number(sentPeerId) === Number(W.peer.id)) renderMessages(true); }; /* loopnight107: only an own landed send scrolls; queue ticks never yank history reading */
  /* loop154: full/save-failed prompts carry the working action. */
  const errAct154 = (msg, onAction) => {
    errBox.textContent = msg; errBox.hidden = false;
    const b = el('button', 'btn sm', D.retryB || 'Retry'); b.type = 'button';
    b.style.marginInlineStart = '10px'; b.style.minHeight = '48px';
    b.onclick = onAction;
    errBox.append(b);
  };
  const focusQueue154 = () => {
    queueBar107.scrollIntoView({ block: 'nearest' });
    const b = queueBar107.querySelector('.q-retry, .q-del');
    if (b) b.focus({ preventScroll: true });
  };
  const sendBtn = btn(D.send, 'submit');
  sendBtn.type = 'submit';
  form.append(field, queueBar107, errBox, sendBtn);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const text = ta.value.trim();
    if (!text) { errBox.textContent = D.sendPh || ''; errBox.hidden = !errBox.textContent; ta.focus({ preventScroll: true }); return; } /* loop162: was a silent return — send looked dead */
    /* loopnight107: enqueue first; composer clears only once the
       message is safely stored on this device. */
    if (outbox107.length >= 10) { errAct154(D.qOutboxFull || 'Queue is full — wait for these to send, then try again. This one was not saved.', focusQueue154); return; } /* loop154 */
    outbox107.push({ id: b64e(E.rand(9)), peerId: W.peer.id, handle: W.peer.handle, text: bwCut(text, TEXT_MAX), mid: b64e(E.rand(9)), ts: Date.now(), attempts: 0, state: 'queued', code: '', doneDevs: [], selfDone: false, retryAt: 0 });
    if (!persistOutbox107()) { outbox107.pop(); errAct154(D.qSaveFailed || 'Could not save this message on this device. Your draft is kept.', () => { if (form.requestSubmit) form.requestSubmit(); }); return; } /* loop154 */
    if (ta.value.trim() === text) { ta.value = ''; if (draft102) draft102.clear(); }
    errBox.hidden = true;
    renderOutbox107();
    drainOutbox107();
  };
  renderOutbox107();
  drainOutbox107(); /* a queue left by reload/close resumes itself */
  root.append(banners, safety, msgsCard, histNote, reportBar, form);
  renderSafety();
  renderMessages();
  loadPeerState();
  syncMailbox(() => { renderMessages(); });
}
async function renderSafety() {
  const box = document.getElementById('dm-safety');
  if (!box) return;
  box.innerHTML = '';
  box.append(el('p', 'mut small', D.safetyB));
  const myFp = await E.fingerprintOf(b64d(identity.signPub));
  const p1 = el('p', 'small', `${D.yourFingerprint}: `);
  p1.append(el('span', 'mono', myFp));
  box.append(p1);
  if (chatState.bundle && chatState.bundle.enabled) {
    const peerPub = b64d(chatState.bundle.identityPub);
    const peerFp = await E.fingerprintOf(peerPub);
    const p2 = el('p', 'small', `${D.peerFingerprint}: `);
    p2.append(el('span', 'mono', peerFp));
    const sn = await E.safetyNumber(b64d(identity.signPub), peerPub);
    const p3 = el('p', 'small', `${D.safetyCode}: `);
    p3.append(el('span', 'mono', sn));
    box.append(p2, p3);
  }
}
let peerGen160 = 0; /* loop160: concurrent loads double-appended banners */
async function loadPeerState() {
  const banners = document.getElementById('dm-banners');
  if (!banners) return;
  const gen160 = ++peerGen160;
  banners.innerHTML = '';
  let bundle;
  try { bundle = await fetchBundle(W.peer.handle); } catch {
    if (gen160 !== peerGen160) return;
    /* loop160: bare error note left the send path dead until reload */
    const retry160 = btn(D.retryB || 'Retry', 'btn');
    retry160.style.marginTop = '10px';
    retry160.onclick = () => { retry160.disabled = true; loadPeerState(); };
    banners.append(note(D.errGeneric, 'err'), retry160);
    return;
  }
  if (gen160 !== peerGen160) return;
  chatState.bundle = bundle;
  renderSafety();
  if (!bundle.enabled) {
    const c = card(el('h2', 'card-t', D.notEnabledT), el('p', 'mut small', D.notEnabledB));
    const b = btn(D.inviteBtn, 'btn primary');
    const st = el('p', 'small');
    b.onclick = async () => {
      if (b.disabled) return; /* loop160: double-tap / re-tap after success sent duplicate invites */
      b.disabled = true;
      try { await api('/api/e2ee/invite', { method: 'POST', body: { handle: W.peer.handle } }); st.textContent = D.inviteSent; }
      catch (e) { st.textContent = errText(e); b.disabled = false; }
    };
    c.append(b, st);
    banners.append(c);
    return;
  }
  // Identity-change check (changing keys/devices changes the DH bundle, but an identity public key change = a major event)
  const meta = peersMeta[W.peer.id] || {};
  if (meta.identityPub && meta.identityPub !== bundle.identityPub) {
    chatState.trusted = false;
    const warn = note(D.fingerprintChangedB, 'err');
    const t = el('h2', 'card-t', D.fingerprintChangedT);
    const trustBtn = btn(D.trustNew, 'btn');
    trustBtn.onclick = () => {
      peersMeta[W.peer.id] = { ...meta, identityPub: bundle.identityPub, trustedPub: bundle.identityPub };
      savePeers();
      chatState.trusted = true;
      loadPeerState();
    };
    const c = card(t, warn, trustBtn);
    banners.append(c);
  } else if (!meta.identityPub) {
    peersMeta[W.peer.id] = { ...meta, handle: W.peer.handle, identityPub: bundle.identityPub, trustedPub: bundle.identityPub };
    savePeers();
  }
  // Degradation mark (E10): any active session established without a one-time prekey -> a persistent banner
  const degraded = bundle.devices.some(dev => sessions[sessKey(W.peer.id, dev.deviceId)]?.degraded);
  if (degraded) banners.append(note(D.degradedB, 'err'));
  // Peer-device revocation notice (E4): a peer device I hold sessions with appears on the revocation list
  const revokedHit = (bundle.revokedDeviceIds || []).some(id => sessions[sessKey(W.peer.id, id)]);
  if (revokedHit) banners.append(note(D.revokedNotice, 'err'));
  renderReportBar(bundle);
}
function renderReportBar() {
  const bar = document.getElementById('dm-reportbar');
  if (!bar) return;
  bar.innerHTML = '';
  const toggle = btn(W.reportDict?.report || D.reportDm, 'linkbtn');
  toggle.onclick = () => {
    chatState.reportMode = !chatState.reportMode;
    chatState.selected.clear();
    renderReportBar();
    renderMessages();
  };
  bar.append(toggle);
  if (!chatState.reportMode) return;
  const panel = card(el('h2', 'card-t', D.reportDmT), el('p', 'small', D.reportDmB));
  const reason = document.createElement('textarea');
  reason.rows = 2;
  reason.style.width = '100%';
  reason.placeholder = D.reportReasonPh || ''; reason.setAttribute('aria-label', D.reportReasonPh || ''); /* loopnight59 */
  const submit = btn(D.reportSend, 'btn danger');
  const st = el('p', 'small');
  let reportBusy114 = false; /* loopnight114: double-tap confirmed + filed duplicate reports */
  submit.onclick = async () => {
    if (reportBusy114) return;
    reportBusy114 = true; submit.disabled = true;
    // Report evidence selection (audit P2-3): select only by locally uncontrollable keys (lid/local index); mid serves only
    // as a display reference — evidence equals exactly the selected set, and forged mids sent with the same text cannot carry away unselected entries.
    const msgs = E.selectEvidence(history[W.peer.id] || [], chatState.selected);
    if (!msgs.length) { st.textContent = D.reportSelect; reportBusy114 = false; submit.disabled = false; var cb162 = document.querySelector('#dm-msgs input[type="checkbox"]'); if (cb162) cb162.focus({ preventScroll: true }); return; } /* loop162: named the problem, left the user hunting the boxes */
    if (window.BwUi ? !(await BwUi.confirm({ title: D.reportConfirm, danger: true, confirmLabel: D.reportSend })) : !confirm(D.reportConfirm)) { reportBusy114 = false; submit.disabled = false; return; } /* loopnight91: report submit is danger-graded like its button */
    try {
      const peerFp = chatState.bundle?.enabled ? await E.fingerprintOf(b64d(chatState.bundle.identityPub)) : '';
      await api('/api/e2ee/report', {
        method: 'POST',
        body: { peerUserId: W.peer.id, reason: reason.value, messages: msgs, peerFingerprint: peerFp },
      });
      chatState.reportMode = false;
      chatState.selected.clear();
      renderReportBar();
      renderMessages();
      st.textContent = D.reportDone; /* liveturn1 audit: was set before renderReportBar wiped it */
    } catch (e) { st.textContent = errText(e); }
    finally { reportBusy114 = false; submit.disabled = false; }
  };
  panel.append(reason, submit, st);
  bar.append(panel);
}
function renderMessages(forceBottom) {
  const box = document.getElementById('dm-msgs');
  if (!box) return;
  /* loopnight47: every re-render slammed the card to the bottom —
     the 30s mailbox sync and WS pushes yanked anyone reading
     history (or ticking report checkboxes) to the latest message.
     bw-group/agent-chat follow only when already near the bottom;
     own sends pass forceBottom. First paint has an empty card, so
     nearBottom holds and it still lands at the latest. */
  const card0 = box.closest('.bw-chat');
  const nearBottom = !card0 || card0.scrollHeight - card0.scrollTop - card0.clientHeight < 160;
  const keepScroll = card0 ? card0.scrollTop : 0;
  box.innerHTML = '';
  const msgs = history[W.peer.id] || [];
  if (!msgs.length) { box.append(el('p', 'mut small', D.emptyMsgs)); syncDmJump105(); return; } /* loopnight105 */
  for (const [i, m] of msgs.entries()) {
    const wrap = el('div', `bw-msg${m.dir === 'out' ? ' is-mine' : ''}`);
    wrap.setAttribute('data-bw2', 'M2'); // T-116 batch 3: bubble group face
    const mDate = bwTs102(m.ts); /* loopnight39: Invalid Date text; loop102 shapes */
    /* loopnight67: UI language + locale 12/24h. loopcont15: another
       day's message carried a bare clock time. */
    const mLang15 = document.documentElement.lang || undefined;
    const mTime = !(m.ts && !isNaN(mDate.getTime())) ? ''
      : mDate.toDateString() === new Date().toDateString()
        ? mDate.toLocaleTimeString(mLang15, { hour: '2-digit', minute: '2-digit' })
        : mDate.toLocaleString(mLang15, { month: 'short', day: 'numeric', ...(mDate.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}), hour: '2-digit', minute: '2-digit' });
    const head = el('p', 'tiny', `${m.dir === 'out' ? '@' + W.me.handle : '@' + W.peer.handle}${mTime ? ' · ' + mTime : ''}`);
    head.style.margin = '0 0 3px';
    const body = bwLinkifyInto(el('div', 'bw-msg-body'), m.body); /* loop173 */
    wrap.append(head, body);
    if (chatState.reportMode) {
      const key = E.historyKey(m, i);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = chatState.selected.has(key);
      cb.onchange = () => { cb.checked ? chatState.selected.add(key) : chatState.selected.delete(key); };
      const lab = el('label', 'small', ` ${D.reportSelect} `);
      lab.prepend(cb);
      wrap.append(lab);
    }
    box.append(wrap);
  }
  const cardEl = box.closest('.bw-chat');
  if (cardEl) cardEl.scrollTop = (forceBottom || nearBottom) ? cardEl.scrollHeight : keepScroll;
  syncDmJump105(); /* loopnight105 */
}

// ---------- Devices page (devices mode) ----------
async function renderDevices() {
  if (!root) return;
  root.innerHTML = '';
  if (!identity) { renderEnableFlow(root, () => location.reload()); return; }
  if (E.needsRecoveryGate(identity, { serverEnabled: W.serverEnabled, hasDeviceId: Boolean(device && device.deviceId) })) {
    renderRecoveryGate(root, completeEnableAfterExport);
    return;
  }
  // Recovery export (passphrase-sealed, same rule as the recovery gate)
  const exp = card(el('h2', 'card-t', D.recoveryT), el('p', 'mut small', D.recoveryB), note(D.recoveryWarn, 'err'));
  const expPass = packPassFields();
  const expStatus = el('p', 'small');
  const dl = btn(D.exportBtn, 'btn primary');
  dl.onclick = async () => {
    if (!expPass.valid()) { expStatus.textContent = D.packPassShort; return; }
    downloadPackText(await sealedPackText(expPass.value()));
  };
  exp.append(expPass.wrap, dl, expStatus);
  root.append(exp);
  // New-device pairing: this machine as the approver (an existing identity device signs a cert for the new device)
  const pair = card(el('h2', 'card-t', D.pairT), el('p', 'mut small', D.pairB));
  const payloadIn = document.createElement('textarea');
  payloadIn.rows = 3;
  payloadIn.style.width = '100%';
  payloadIn.placeholder = D.pairPayloadPh; payloadIn.setAttribute('aria-label', D.pairPayloadPh || ''); /* loopnight59 */
  const approveBtn = btn(D.pairApprove, 'btn');
  const certOut = document.createElement('textarea');
  certOut.rows = 3;
  certOut.style.width = '100%';
  certOut.readOnly = true;
  const pairSt151 = el('p', 'small');
  approveBtn.onclick = async () => {
    try {
      const p = JSON.parse(payloadIn.value);
      const certSig = await E.ed25519Sign(b64d(identity.signSeed), E.sigMsg.deviceCert(b64d(p.devicePub), b64d(p.deviceDhPub)));
      certOut.value = JSON.stringify({ devicePub: p.devicePub, deviceDhPub: p.deviceDhPub, certSig: b64e(certSig) });
      pairSt151.textContent = '';
    } catch {
      /* loop151: a bad pairing payload silently emptied the cert box
         — indistinguishable from a dead button. Say why. */
      certOut.value = '';
      pairSt151.textContent = D.pairBad151 || 'That pairing payload could not be read — no certificate was made. Check it and retry.';
    }
  };
  pair.append(payloadIn, approveBtn, certOut, pairSt151);
  root.append(pair);
  // This machine as the new device: generate the pairing payload -> paste the cert to complete registration
  if (!device) {
    const mine = card(el('h2', 'card-t', D.pairNewT), el('p', 'mut small', D.pairNewB));
    const genBtn = btn(D.pairGen, 'btn primary');
    const payloadOut = document.createElement('textarea');
    payloadOut.rows = 3;
    payloadOut.style.width = '100%';
    payloadOut.readOnly = true;
    const certIn = document.createElement('textarea');
    certIn.rows = 3;
    certIn.style.width = '100%';
    certIn.placeholder = D.pairCertPh; certIn.setAttribute('aria-label', D.pairCertPh || ''); /* loopnight59 */
    const doneBtn = btn(D.pairDone, 'btn');
    const st = el('p', 'small');
    let pending = null;
    genBtn.onclick = async () => {
      const sign = await E.ed25519Generate();
      const dh = await E.x25519Generate();
      pending = { signSeed: b64e(sign.seed), signPub: b64e(sign.pub), dhPriv: b64e(dh.priv), dhPub: b64e(dh.pub) };
      payloadOut.value = JSON.stringify({ devicePub: pending.signPub, deviceDhPub: pending.dhPub });
    };
    doneBtn.onclick = async () => {
      if (!pending) { st.textContent = D.pairGenFirst; return; }
      try {
        const cert = JSON.parse(certIn.value);
        if (cert.devicePub !== pending.signPub || cert.deviceDhPub !== pending.dhPub) throw new Error('mismatch');
        const spk = await E.x25519Generate();
        const spkSig = await E.ed25519Sign(b64d(identity.signSeed), E.sigMsg.signedPrekey(1, spk.pub));
        const opkPrivs = {}, opkList = [];
        for (let i = 1; i <= OTPK_BATCH; i++) {
          const k = await E.x25519Generate();
          opkPrivs[i] = b64e(k.priv);
          opkList.push({ keyId: i, pub: b64e(k.pub) });
        }
        const res = await api('/api/e2ee/devices', {
          method: 'POST',
          body: {
            devicePub: pending.signPub, deviceDhPub: pending.dhPub, certSig: cert.certSig, label: '',
            signedPrekey: { keyId: 1, pub: b64e(spk.pub), sig: b64e(spkSig) }, oneTimePrekeys: opkList,
          },
        });
        device = {
          deviceId: res.deviceId, signSeed: pending.signSeed, signPub: pending.signPub,
          dhPriv: pending.dhPriv, dhPub: pending.dhPub,
          spkId: 1, spkPrivs: { 1: b64e(spk.priv) }, spkPubs: { 1: b64e(spk.pub) },
          certSig: cert.certSig, spkSigs: { 1: b64e(spkSig) }, label: '',
          opkPrivs, nextOpkId: OTPK_BATCH + 1,
        };
        saveDevice();
        location.reload();
      } catch { st.textContent = D.importBad; }
    };
    mine.append(genBtn, payloadOut, certIn, doneBtn, st);
    root.append(mine);
  }
  // Identity migration: when the local identity disagrees with the server registration, migrate with a signature from the old recovery package's old seed
  try {
    const me = await api('/api/e2ee/me');
    if (me.enabled && me.identityPub && me.identityPub !== identity.signPub) {
      const mig = card(el('h2', 'card-t', D.migrateT), el('p', 'mut small', D.migrateB));
      const oldIn = document.createElement('textarea');
      oldIn.rows = 4;
      oldIn.style.width = '100%';
      oldIn.placeholder = D.migratePh; oldIn.setAttribute('aria-label', D.migratePh || ''); /* loopnight59 */
      const migPass = packImportPassField();
      const migBtn = btn(D.migrateBtn, 'btn danger');
      const st = el('p', 'small');
      migBtn.onclick = async () => {
        try {
          if (oldIn.value.length > 2 * 1024 * 1024) throw new Error('bad_pack'); /* loopnight25 */
          let old = JSON.parse(oldIn.value);
          // Migration reads the old pack's seed: sealed (v2) packs open with their
          // passphrase here too, or the encrypted export would strand migration.
          if (E.isEncryptedPack(old)) {
            try { old = (await E.openPack(old, migPass.value)).pack; }
            catch (e2) { st.textContent = (e2 && e2.message === 'bad_passphrase') ? D.packPassWrong : D.importBad; return; }
          }
          const oldSeed = old?.identity?.signSeed;
          if (!oldSeed) throw new Error('bad');
          const dhSig = await E.ed25519Sign(b64d(identity.signSeed), E.sigMsg.identityDh(b64d(identity.dhPub)));
          const migSig = await E.ed25519Sign(b64d(oldSeed), E.sigMsg.migration(b64d(identity.signPub), b64d(identity.dhPub)));
          await api('/api/e2ee/identity/migrate', {
            method: 'POST',
            body: { newIdentityPub: identity.signPub, newIdentityDhPub: identity.dhPub, newIdentityDhSig: b64e(dhSig), migrationSig: b64e(migSig) },
          });
          device = null;
          LS.set('device', null);
          sessions = {};
          saveSessions();
          location.reload();
        } catch { st.textContent = D.importBad; }
      };
      mig.append(oldIn, migPass, migBtn, st);
      root.append(mig);
    }
  } catch { /* a failed me query does not block the rest of the devices page */ }
}

/* loopnight47: mirror of agent-chat loopnight11 — a dropped file
   navigated the browser away from the DM (draft + place lost).
   No attachment path here; swallow file drags. */
['dragover', 'drop'].forEach((type) => {
  document.addEventListener(type, (ev) => {
    const dt = ev.dataTransfer;
    if (!dt || !dt.types) return;
    /* loopnight53: link drags (text/uri-list) navigated away too;
       editable targets keep the native insert. */
    if (Array.prototype.indexOf.call(dt.types, 'Files') >= 0) ev.preventDefault();
    else if (Array.prototype.indexOf.call(dt.types, 'text/uri-list') >= 0 && ev.target && !(ev.target.closest && ev.target.closest('input,textarea,[contenteditable]'))) ev.preventDefault();
  });
});

// ---------- Startup ----------
if (root && W.me) {
  if (W.mode === 'home') renderHome();
  else if (W.mode === 'chat') renderChat();
  else if (W.mode === 'devices') renderDevices();
  if (W.mode === 'home' || W.mode === 'chat') {
    connectWs(() => {
      syncMailbox(() => { if (W.mode === 'chat') renderMessages(); });
    });
    setInterval(() => { if (!document.hidden) syncMailbox(() => { if (W.mode === 'chat') renderMessages(); }); }, 30000);
    /* loopnight70: messages that landed while the page was frozen
       waited for the next 30s tick after a bfcache restore. */
    window.addEventListener('pageshow', (ev) => {
      if (ev.persisted) syncMailbox(() => { if (W.mode === 'chat') renderMessages(); });
    });
  }
}
