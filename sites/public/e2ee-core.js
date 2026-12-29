// BotWork community DM E2EE protocol core (T-35 phase 3): a Signal-style X3DH + double-ratchet minimal subset, implemented in-house.
// This file is the protocol's only implementation: the browser client loads it directly, and Node tests import the same file —
// the tests exercise the shipped code itself; there is no second implementation to drift. Zero dependencies.
// Curve operations (X25519/Ed25519) run on WebCrypto's native implementations whenever the platform provides them
// (audit P1-2 disposition, 2026-11-29); the pure-JS BigInt implementations in this file are the fallback for platforms
// without the native curves, exported as `curveFallback` so the test suite can pin both paths and their interop.
// SHA-256/512, HMAC, HKDF, AES-256-GCM use WebCrypto throughout (browsers and Node >=19's
// globalThis.crypto.subtle follow the same policy); scrypt (RFC 7914) is pure JS — WebCrypto has no scrypt and this
// module carries no dependencies — and serves only as the recovery-pack KDF (audit P1-1).
// The protocol spec is in E2EE-PROTOCOL.md.
// Discipline: private keys are generated and stored only by this file's callers (user devices); this module performs no network/storage IO.

const subtle = globalThis.crypto.subtle;
export const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// ---------- Byte utilities ----------
export const b64e = (bytes) => {
  let s = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const b64d = (str) => {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
export const utf8e = (s) => new TextEncoder().encode(String(s));
export const utf8d = (b) => new TextDecoder().decode(b);
export const concat = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
};
export const constEq = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a[i] ^ b[i];
  return x === 0;
};

// ---------- Hash / HMAC / HKDF / AES-GCM (WebCrypto) ----------
export const sha256 = async (data) => new Uint8Array(await subtle.digest('SHA-256', data));
export const sha512 = async (data) => new Uint8Array(await subtle.digest('SHA-512', data));
async function hmac(keyBytes, data, hash = 'SHA-256') {
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', key, data));
}
export const hmac256 = (key, data) => hmac(key, data, 'SHA-256');
// HKDF-SHA256 (RFC 5869, implemented by hand to pin the salt/info policy exactly)
export async function hkdf(ikm, { salt, info, length }) {
  const prk = await hmac256(salt || new Uint8Array(32), ikm);
  const out = [];
  let t = new Uint8Array(0);
  let produced = 0;
  for (let i = 1; produced < length; i++) {
    t = await hmac256(prk, concat(t, utf8e(info), new Uint8Array([i])));
    out.push(t);
    produced += t.length;
  }
  return concat(...out).subarray(0, length);
}
async function aesGcmEncrypt(keyBytes, nonce, plaintext, ad) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: ad }, key, plaintext));
}
async function aesGcmDecrypt(keyBytes, nonce, ciphertext, ad) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: ad }, key, ciphertext));
}

// ---------- Finite-field utilities (BigInt) ----------
const bytesToBig = (b) => {
  let x = 0n;
  for (let i = b.length - 1; i >= 0; i--) x = (x << 8n) | BigInt(b[i]);
  return x;
};
const bigToBytes = (x, len = 32) => {
  const out = new Uint8Array(len);
  let v = x;
  for (let i = 0; i < len; i++) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
};

// ---------- X25519（RFC 7748，BigInt Montgomery ladder） ----------
const XP = 2n ** 255n - 19n;
const xMod = (a) => ((a % XP) + XP) % XP;
const xPow = (a, e) => {
  let r = 1n; let b = xMod(a);
  while (e > 0n) { if (e & 1n) r = xMod(r * b); b = xMod(b * b); e >>= 1n; }
  return r;
};
const xInv = (a) => xPow(a, XP - 2n);
function x25519Ladder(kBytes, uBytes) {
  const k = Uint8Array.from(kBytes);
  k[0] &= 248; k[31] &= 127; k[31] |= 64;
  const u = Uint8Array.from(uBytes);
  u[31] &= 127; // when receiving u in X25519, mask the highest bit (RFC 7748 section 5)
  const x1 = bytesToBig(u);
  const scalar = bytesToBig(k);
  let x2 = 1n, z2 = 0n, x3 = x1, z3 = 1n, swap = 0n;
  const a24 = 121665n;
  for (let t = 254; t >= 0; t--) {
    const bit = (scalar >> BigInt(t)) & 1n;
    swap ^= bit;
    if (swap === 1n) { [x2, x3] = [x3, x2]; [z2, z3] = [z3, z2]; }
    swap = bit;
    const A = xMod(x2 + z2), AA = xMod(A * A), B = xMod(x2 - z2), BB = xMod(B * B);
    const E = xMod(AA - BB), C = xMod(x3 + z3), D = xMod(x3 - z3);
    const DA = xMod(D * A), CB = xMod(C * B);
    x3 = xMod((DA + CB) * (DA + CB));
    z3 = xMod(x1 * xMod((DA - CB) * (DA - CB)));
    x2 = xMod(AA * BB);
    z2 = xMod(E * xMod(AA + a24 * E));
  }
  if (swap === 1n) { [x2, x3] = [x3, x2]; [z2, z3] = [z3, z2]; }
  return bigToBytes(xMod(x2 * xInv(z2)), 32);
}
const x25519GenerateJs = () => {
  const priv = rand(32);
  const pub = x25519Ladder(priv, bigToBytes(9n, 32));
  return { priv, pub };
};
const x25519PubFromPrivJs = (priv) => x25519Ladder(priv, bigToBytes(9n, 32));
function x25519SharedJs(priv, pub) {
  const out = x25519Ladder(priv, pub);
  if (out.every(b => b === 0)) throw new Error('bad_peer_key'); // reject all-zero shared secrets (small-order points)
  return out;
}

// ---------- WebCrypto native curves (audit P1-2: native first, JS fallback) ----------
// Key formats are byte-identical on both paths (raw 32-byte private scalars / seeds and
// raw 32-byte public keys — the formats this module has always stored), so identities and
// sessions created under either path keep working under the other; the test suite pins the
// interop. WebCrypto imports private keys only as PKCS#8, hence the fixed DER prefixes
// (X25519: OID 1.3.101.110; Ed25519: OID 1.3.101.112 — the raw key is the trailing 32 bytes).
const X25519_PK8_PREFIX = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20]);
const ED25519_PK8_PREFIX = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
const X25519_BASEPOINT = (() => { const b = new Uint8Array(32); b[0] = 9; return b; })();
let nativeXOk = null; // null = not probed yet
let nativeEdOk = null;
async function nativeX() {
  if (nativeXOk === null) {
    try {
      if (!subtle) throw new Error('no_subtle');
      await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']);
      nativeXOk = true;
    } catch { nativeXOk = false; }
  }
  return nativeXOk;
}
async function nativeEd() {
  if (nativeEdOk === null) {
    try {
      if (!subtle) throw new Error('no_subtle');
      await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
      nativeEdOk = true;
    } catch { nativeEdOk = false; }
  }
  return nativeEdOk;
}
const x25519PrivKey = (priv) => subtle.importKey('pkcs8', concat(X25519_PK8_PREFIX, priv), { name: 'X25519' }, false, ['deriveBits']);
const x25519PubKey = (pub) => subtle.importKey('raw', pub, { name: 'X25519' }, false, []);
async function x25519Derive(priv, pub) {
  const bits = await subtle.deriveBits({ name: 'X25519', public: await x25519PubKey(pub) }, await x25519PrivKey(priv), 256);
  return new Uint8Array(bits);
}
export async function x25519Generate() {
  if (await nativeX()) {
    try {
      const kp = await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
      const pk8 = new Uint8Array(await subtle.exportKey('pkcs8', kp.privateKey));
      const pub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
      return { priv: pk8.slice(pk8.length - 32), pub };
    } catch { /* fall through to the JS implementation */ }
  }
  return x25519GenerateJs();
}
export async function x25519PubFromPriv(priv) {
  if (await nativeX()) {
    try { return await x25519Derive(priv, X25519_BASEPOINT); } catch { /* fall through */ }
  }
  return x25519PubFromPrivJs(priv);
}
export async function x25519Shared(priv, pub) {
  /* loopnight25: a small-order peer public key yields an all-zero
     shared secret on the JS ladder (native WebCrypto throws). Reject
     it on both paths so a crafted SPK/EK/header dh can never pin a
     known DH output into X3DH or a ratchet step. */
  const checked = (out) => {
    if (!out || out.length !== 32 || out.every((b) => b === 0)) throw new Error('bad_public_key');
    return out;
  };
  if (await nativeX()) {
    try {
      const out = checked(await x25519Derive(priv, pub));
      if (out.every(b => b === 0)) throw new Error('bad_peer_key'); // same all-zero rejection as the JS path
      return out;
    } catch (e) {
      if (e && e.message === 'bad_peer_key') throw e;
      // Some WebCrypto stacks refuse the all-zero result by throwing instead of returning
      // it: the JS ladder is the arbiter — it throws bad_peer_key itself for small-order
      // inputs and otherwise yields the identical secret.
      return checked(x25519SharedJs(priv, pub));
    }
  }
  return checked(x25519SharedJs(priv, pub));
}

// ---------- Ed25519 (RFC 8032, BigInt extended coordinates) ----------
const EP = XP;
const EL = 2n ** 252n + 27742317777372353535851937790883648493n;
const eMod = (a) => ((a % EP) + EP) % EP;
const ePow = (a, e) => {
  let r = 1n; let b = eMod(a);
  while (e > 0n) { if (e & 1n) r = eMod(r * b); b = eMod(b * b); e >>= 1n; }
  return r;
};
const eInv = (a) => ePow(a, EP - 2n);
const ED = eMod(-121665n * eInv(121666n));
const EI = ePow(2n, (EP - 1n) / 4n);
const edAdd = (P, Q) => {
  const A = eMod((P.Y - P.X) * (Q.Y - Q.X));
  const B = eMod((P.Y + P.X) * (Q.Y + Q.X));
  const C = eMod(2n * ED * P.T * Q.T);
  const D = eMod(2n * P.Z * Q.Z);
  const E = eMod(B - A), F = eMod(D - C), G = eMod(D + C), H = eMod(B + A);
  return { X: eMod(E * F), Y: eMod(G * H), T: eMod(E * H), Z: eMod(F * G) };
};
const edDouble = (P) => {
  const A = eMod(P.X * P.X), B = eMod(P.Y * P.Y), C = eMod(2n * P.Z * P.Z);
  const D = eMod(-A), E = eMod((P.X + P.Y) * (P.X + P.Y) - A - B);
  const G = eMod(D + B), F = eMod(G - C), H = eMod(D - B);
  return { X: eMod(E * F), Y: eMod(G * H), T: eMod(E * H), Z: eMod(F * G) };
};
const edMul = (P, s) => {
  let Q = { X: 0n, Y: 1n, T: 0n, Z: 1n };
  let R = P;
  let n = s;
  while (n > 0n) {
    if (n & 1n) Q = edAdd(Q, R);
    R = edDouble(R);
    n >>= 1n;
  }
  return Q;
};
const ED_B = (() => {
  const y = eMod(4n * eInv(5n));
  const x2 = eMod((y * y - 1n) * eInv(eMod(ED * y * y + 1n)));
  let x = ePow(x2, (EP + 3n) / 8n);
  if (eMod(x * x - x2) !== 0n) x = eMod(x * EI);
  if (x & 1n) x = EP - x; // the base point takes an even x
  return { X: x, Y: y, T: eMod(x * y), Z: 1n };
})();
const edEncode = (P) => {
  const zInv = eInv(P.Z);
  const x = eMod(P.X * zInv), y = eMod(P.Y * zInv);
  const out = bigToBytes(y, 32);
  if (x & 1n) out[31] |= 0x80;
  return out;
};
const ED_IDENTITY = { X: 0n, Y: 1n, T: 0n, Z: 1n };
function edDecode(bytes) {
  if (!bytes || bytes.length !== 32) throw new Error('bad_point');
  const sign = (bytes[31] & 0x80) ? 1n : 0n;
  const yBytes = Uint8Array.from(bytes); yBytes[31] &= 0x7f;
  const y = bytesToBig(yBytes);
  if (y >= EP) throw new Error('bad_point');
  const x2 = eMod((y * y - 1n) * eInv(eMod(ED * y * y + 1n)));
  let x = ePow(x2, (EP + 3n) / 8n);
  if (eMod(x * x - x2) !== 0n) x = eMod(x * EI);
  if (eMod(x * x - x2) !== 0n) throw new Error('bad_point');
  if ((x & 1n) !== sign) x = EP - x;
  const P = { X: x, Y: y, T: eMod(x * y), Z: 1n };
  // Small-order point rejection (audit P2-6): if [8]P is the identity, P's order divides the cofactor 8 and the verification equation
  // degenerates (with the public key at the identity point, any S passes). Honest keys all live in the prime-order subgroup and are unaffected;
  // both A and R in verification are decoded through this function, so both places are covered together.
  if (edEq(edDouble(edDouble(edDouble(P))), ED_IDENTITY)) throw new Error('bad_point');
  return P;
}
const edEq = (P, Q) => eMod(P.X * Q.Z - Q.X * P.Z) === 0n && eMod(P.Y * Q.Z - Q.Y * P.Z) === 0n;
async function edHashScalar(parts) {
  const h = await sha512(concat(...parts));
  return bytesToBig(h) % EL;
}
async function edClamp(seed) {
  const h = await sha512(seed);
  const a = Uint8Array.from(h.subarray(0, 32));
  a[0] &= 248; a[31] &= 63; a[31] |= 64;
  return { scalar: bytesToBig(a), prefix: h.subarray(32, 64), hash: h };
}
async function ed25519FromSeedJs(seed) {
  const { scalar } = await edClamp(seed);
  return { seed: Uint8Array.from(seed), pub: edEncode(edMul(ED_B, scalar)) };
}
async function ed25519SignJs(seed, message) {
  const { scalar, prefix } = await edClamp(seed);
  const pub = edEncode(edMul(ED_B, scalar));
  const r = await edHashScalar([prefix, message]);
  const R = edEncode(edMul(ED_B, r));
  const k = await edHashScalar([R, pub, message]);
  const S = (r + k * scalar) % EL;
  return concat(R, bigToBytes(S, 32));
}
async function ed25519VerifyJs(sig, message, pub) {
  try {
    if (!sig || sig.length !== 64 || !pub || pub.length !== 32) return false;
    const Rb = sig.subarray(0, 32);
    const S = bytesToBig(sig.subarray(32, 64));
    if (S >= EL) return false;
    const A = edDecode(pub);
    const R = edDecode(Rb);
    const k = await edHashScalar([Rb, pub, message]);
    return edEq(edMul(ED_B, S), edAdd(R, edMul(A, k)));
  } catch { return false; }
}
// Native-first entry points (audit P1-2): the same seeds/signatures/public keys as the JS
// path — WebCrypto imports the seed as PKCS#8, and the public key belonging to a seed is
// read back through the JWK export (which carries the `x` coordinate). Any native failure
// falls back to the JS implementation above; verification failures never fall back (a
// signature the native verifier rejects stays rejected).
const ed25519PrivKey = (seed, extractable = false) =>
  subtle.importKey('pkcs8', concat(ED25519_PK8_PREFIX, seed), { name: 'Ed25519' }, extractable, ['sign']);
export async function ed25519FromSeed(seed) {
  if (!seed || seed.length !== 32) throw new Error('bad_seed');
  if (await nativeEd()) {
    try {
      const jwk = await subtle.exportKey('jwk', await ed25519PrivKey(seed, true));
      if (jwk && jwk.x) return { seed: Uint8Array.from(seed), pub: b64d(jwk.x) };
    } catch { /* fall through to the JS implementation */ }
  }
  return ed25519FromSeedJs(seed);
}
export const ed25519Generate = () => ed25519FromSeed(rand(32));
export async function ed25519Sign(seed, message) {
  if (await nativeEd()) {
    try { return new Uint8Array(await subtle.sign({ name: 'Ed25519' }, await ed25519PrivKey(seed), message)); }
    catch { /* fall through to the JS implementation */ }
  }
  return ed25519SignJs(seed, message);
}
export async function ed25519Verify(sig, message, pub) {
  if (!sig || sig.length !== 64 || !pub || pub.length !== 32) return false;
  if (await nativeEd()) {
    try {
      const key = await subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
      return await subtle.verify({ name: 'Ed25519' }, key, sig, message);
    } catch { return false; }
  }
  return ed25519VerifyJs(sig, message, pub);
}
// The pure-JS curve implementations under one name, for the test suite's interop pins
// (production callers use the native-first entry points above, never this object).
export const curveFallback = {
  x25519Generate: x25519GenerateJs,
  x25519PubFromPriv: x25519PubFromPrivJs,
  x25519Shared: x25519SharedJs,
  ed25519FromSeed: ed25519FromSeedJs,
  ed25519Sign: ed25519SignJs,
  ed25519Verify: ed25519VerifyJs,
};

// ---------- Domain-separated signed messages (following the framework identity.ts domain-separation discipline) ----------
// Length-prefixed fields (4-byte big-endian length concatenated with the raw bytes): for replenishment signatures only, eliminating raw-concatenation field
// boundary ambiguity (audit P2-1: under the old PRE1 concatenation, (spk=X, opks=[A,B]) and (spk=empty,
// opks=[X,A,B]) were byte-identical, so signatures could be rearranged and replayed).
const u32be = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, false); return b; };
const lenField = (bytes) => concat(u32be(bytes.length), bytes);

export const sigMsg = {
  identityDh: (dhPub) => concat(utf8e('BW-E2EE-IDH1'), dhPub),
  deviceCert: (signPub, dhPub) => concat(utf8e('BW-E2EE-DEV1'), signPub, dhPub),
  signedPrekey: (keyId, pub) => concat(utf8e('BW-E2EE-SPK1'), utf8e(String(keyId)), pub),
  migration: (newSignPub, newDhPub) => concat(utf8e('BW-E2EE-MIG1'), newSignPub, newDhPub),
  // PRE2: every field is length-prefixed; an OTPK's keyId and public key are signed as a pair; a count rides at the end.
  // otpks are [{keyId, pub}]. Signatures are not persisted (discarded after verification), so a format change has no legacy compatibility issue.
  prekeyUpload: (deviceId, signedPrekeyPub, otpks) =>
    concat(
      utf8e('BW-E2EE-PRE2'),
      lenField(utf8e(String(deviceId))),
      lenField(signedPrekeyPub || new Uint8Array(0)),
      u32be(otpks.length),
      ...otpks.flatMap(o => [lenField(utf8e(String(o.keyId))), lenField(o.pub)]),
    ),
};

// ---------- Fingerprints and safety numbers ----------
export const fingerprintOf = async (pub) => {
  const h = await sha256(concat(utf8e('BW-E2EE-FP1'), pub));
  return [...h.subarray(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('').replace(/(.{4})(?=.)/g, '$1 ').toUpperCase();
};
// Both parties' safety number: sort the two identity public keys, iteratively hash, and take digits (for out-of-band comparison; same shape as Signal safety numbers)
export async function safetyNumber(pubA, pubB) {
  const [first, second] = b64e(pubA) <= b64e(pubB) ? [pubA, pubB] : [pubB, pubA];
  let h = concat(first, second);
  for (let i = 0; i < 200; i++) h = await sha256(concat(h, first));
  const digits = [];
  let acc = bytesToBig(h.subarray(0, 30));
  for (let i = 0; i < 12; i++) { digits.push(String(acc % 100000n).padStart(5, '0')); acc /= 100000n; }
  return digits.reverse().join(' ');
}

// ---------- X3DH (initial agreement) ----------
// Identity DH key: one X25519 per account (the public key is endorsed by an Ed25519 identity-key signature; see sigMsg.identityDh).
// DH1=DH(IK_A, SPK_B) DH2=DH(EK_A, IK_B) DH3=DH(EK_A, SPK_B) DH4=DH(EK_A, OPK_B)?
const X3DH_INFO = 'BotWorkE2EE_X3DH_v1';
export async function x3dhInitiator({ myIkDhPriv, myIkDhPub, ephemeral, peerIkDhPub, peerSpkPub, peerOpkPub }) {
  const dh1 = await x25519Shared(myIkDhPriv, peerSpkPub);
  const dh2 = await x25519Shared(ephemeral.priv, peerIkDhPub);
  const dh3 = await x25519Shared(ephemeral.priv, peerSpkPub);
  const parts = [new Uint8Array(32).fill(0xff), dh1, dh2, dh3];
  if (peerOpkPub) parts.push(await x25519Shared(ephemeral.priv, peerOpkPub));
  const sk = await hkdf(concat(...parts), { salt: new Uint8Array(32), info: X3DH_INFO, length: 32 });
  return { sk, ad: concat(myIkDhPub, peerIkDhPub) };
}
export async function x3dhResponder({ myIkDhPriv, myIkDhPub, mySpkPriv, myOpkPriv, peerIkDhPub, peerEkPub, usedOpk }) {
  const dh1 = await x25519Shared(mySpkPriv, peerIkDhPub);
  const dh2 = await x25519Shared(myIkDhPriv, peerEkPub);
  const dh3 = await x25519Shared(mySpkPriv, peerEkPub);
  const parts = [new Uint8Array(32).fill(0xff), dh1, dh2, dh3];
  if (usedOpk) parts.push(await x25519Shared(myOpkPriv, peerEkPub));
  const sk = await hkdf(concat(...parts), { salt: new Uint8Array(32), info: X3DH_INFO, length: 32 });
  return { sk, ad: concat(peerIkDhPub, myIkDhPub) };
}

// ---------- Double Ratchet (Double Ratchet, minimal subset of the Signal spec) ----------
const RK_INFO = 'BotWorkE2EE_RK_v1';
const MK_INFO = 'BotWorkE2EE_MK_v1';
export const MAX_SKIP = 256;       // cap on messages a single ratchet step may skip (hard-coded)
export const MAX_SKIPPED = 1000;    // cap on total stored skipped keys (the oldest are evicted beyond it)
async function kdfRk(rk, dhOut) {
  const out = await hkdf(dhOut, { salt: rk, info: RK_INFO, length: 64 });
  return [out.subarray(0, 32), out.subarray(32, 64)];
}
async function kdfCk(ck) {
  const mk = await hmac256(ck, new Uint8Array([0x01]));
  const next = await hmac256(ck, new Uint8Array([0x02]));
  return [mk, next];
}
async function messageKeyMaterial(mk) {
  const out = await hkdf(mk, { salt: new Uint8Array(32), info: MK_INFO, length: 44 });
  return { key: out.subarray(0, 32), nonce: out.subarray(32, 44) };
}
const headerBytes = (h) => utf8e(JSON.stringify({ dh: b64e(h.dh), pn: h.pn, n: h.n }));

export class RatchetSession {
  constructor(state) { this.s = state; }
  static async initiator({ sk, ad, peerSpkPub }) {
    const dhs = await x25519Generate();
    const [rk, cks] = await kdfRk(sk, await x25519Shared(dhs.priv, peerSpkPub));
    return new RatchetSession({
      rk, dhs: { priv: dhs.priv, pub: dhs.pub }, dhr: peerSpkPub,
      cks, ckr: null, ns: 0, nr: 0, pn: 0, ad, skipped: {}, degraded: false,
    });
  }
  static async responder({ sk, ad, spkKeyPair }) {
    return new RatchetSession({
      rk: sk, dhs: { priv: spkKeyPair.priv, pub: spkKeyPair.pub }, dhr: null,
      cks: null, ckr: null, ns: 0, nr: 0, pn: 0, ad, skipped: {}, degraded: false,
    });
  }
  serialize() {
    const s = this.s;
    return JSON.stringify({
      rk: b64e(s.rk), dhs: { priv: b64e(s.dhs.priv), pub: b64e(s.dhs.pub) },
      dhr: s.dhr ? b64e(s.dhr) : null, cks: s.cks ? b64e(s.cks) : null, ckr: s.ckr ? b64e(s.ckr) : null,
      ns: s.ns, nr: s.nr, pn: s.pn, ad: b64e(s.ad), degraded: s.degraded,
      skipped: Object.fromEntries(Object.entries(s.skipped).map(([k, v]) => [k, b64e(v)])),
    });
  }
  static deserialize(json) {
    /* loopnight25: stored state was trusted blindly — a corrupted or
       hand-edited session (negative/fractional counters, short keys,
       a million skipped entries) wedged decrypt in odd states instead
       of failing cleanly at load. Validate shapes and bounds. */
    const o = JSON.parse(json);
    const key = (v, nullable = false) => {
      if (v == null && nullable) return null;
      const b = b64d(v);
      if (b.length !== 32) throw new Error('bad_session');
      return b;
    };
    const counter = (v) => {
      if (!Number.isInteger(v) || v < 0 || v > 2147483647) throw new Error('bad_session');
      return v;
    };
    if (!o || typeof o !== 'object' || Array.isArray(o) || !o.dhs || typeof o.dhs !== 'object') throw new Error('bad_session');
    const ad = b64d(o.ad);
    if (ad.length > 128) throw new Error('bad_session');
    const skippedEntries = Object.entries(o.skipped || {});
    if (!o.skipped || typeof o.skipped !== 'object' || Array.isArray(o.skipped) || skippedEntries.length > MAX_SKIPPED) throw new Error('bad_session');
    return new RatchetSession({
      rk: key(o.rk), dhs: { priv: key(o.dhs.priv), pub: key(o.dhs.pub) },
      dhr: key(o.dhr, true), cks: key(o.cks, true), ckr: key(o.ckr, true),
      ns: counter(o.ns), nr: counter(o.nr), pn: counter(o.pn), ad, degraded: Boolean(o.degraded),
      skipped: Object.fromEntries(skippedEntries.map(([k, v]) => {
        if (k.length > 128) throw new Error('bad_session');
        return [k, key(v)];
      })),
    });
  }
  #snapshot() {
    const s = this.s;
    const cp = (b) => (b ? Uint8Array.from(b) : null);
    return {
      rk: cp(s.rk), dhs: { priv: cp(s.dhs.priv), pub: cp(s.dhs.pub) }, dhr: cp(s.dhr),
      cks: cp(s.cks), ckr: cp(s.ckr), ns: s.ns, nr: s.nr, pn: s.pn, ad: cp(s.ad),
      degraded: s.degraded,
      skipped: Object.fromEntries(Object.entries(s.skipped).map(([k, v]) => [k, cp(v)])),
    };
  }
  async encrypt(plaintext) {
    /* loopnight25: chain state advanced before the AEAD ran; a failure
       mid-encrypt burned a message number. Commit only on success. */
    const snap = this.#snapshot();
    try { return await this.#encryptInner(plaintext); }
    catch (e) { this.s = snap; throw e; }
  }
  async #encryptInner(plaintext) {
    const s = this.s;
    if (!s.cks) throw new Error('no_sending_chain');
    const [mk, nextCk] = await kdfCk(s.cks);
    s.cks = nextCk;
    const header = { dh: s.dhs.pub, pn: s.pn, n: s.ns };
    s.ns += 1;
    const { key, nonce } = await messageKeyMaterial(mk);
    const ct = await aesGcmEncrypt(key, nonce, plaintext, concat(s.ad, headerBytes(header)));
    return { header, ciphertext: ct };
  }
  async #skipMessageKeys(until) {
    const s = this.s;
    if (s.nr + MAX_SKIP < until) throw new Error('too_many_skipped');
    if (!s.ckr) return;
    while (s.nr < until) {
      const [mk, nextCk] = await kdfCk(s.ckr);
      s.ckr = nextCk;
      s.skipped[`${b64e(s.dhr)}:${s.nr}`] = mk;
      s.nr += 1;
    }
    const keys = Object.keys(s.skipped);
    if (keys.length > MAX_SKIPPED) {
      for (const k of keys.slice(0, keys.length - MAX_SKIPPED)) delete s.skipped[k];
    }
  }
  async #dhRatchetStep(header) {
    const s = this.s;
    s.pn = s.ns;
    s.ns = 0; s.nr = 0;
    s.dhr = header.dh;
    [s.rk, s.ckr] = await kdfRk(s.rk, await x25519Shared(s.dhs.priv, s.dhr));
    const newPair = await x25519Generate();
    s.dhs = { priv: newPair.priv, pub: newPair.pub };
    [s.rk, s.cks] = await kdfRk(s.rk, await x25519Shared(s.dhs.priv, s.dhr));
  }
  async decrypt(header, ciphertext) {
    /* loopnight25: the main path mutated ratchet state (skip keys,
       DH step, chain advance) BEFORE the GCM tag verified — the
       skipped-key path already verified first (audit P2-7), this one
       did not. One forged/tampered package desynced the in-memory
       session, and any caller persisting after a caught failure lost
       the genuine chain. Validate the header shape, run on the live
       state, and roll back wholesale on any failure. */
    if (!header || !(header.dh instanceof Uint8Array) || header.dh.length !== 32
      || !Number.isInteger(header.pn) || header.pn < 0 || header.pn > 2147483647
      || !Number.isInteger(header.n) || header.n < 0 || header.n > 2147483647
      || !(ciphertext instanceof Uint8Array) || ciphertext.length < 16 || ciphertext.length > 262144) {
      throw new Error('bad_envelope');
    }
    const snap = this.#snapshot();
    try { return await this.#decryptInner(header, ciphertext); }
    catch (e) { this.s = snap; throw e; }
  }
  async #decryptInner(header, ciphertext) {
    const s = this.s;
    const skipKeyId = `${b64e(header.dh)}:${header.n}`;
    if (s.skipped[skipKeyId]) {
      const mk = s.skipped[skipKeyId];
      const { key, nonce } = await messageKeyMaterial(mk);
      // Verify GCM first; delete only after success (audit P2-7): if a tampered copy deleted the key first, the genuine package could never be opened on arrival.
      // On failure the key is kept and a later genuine package can still decrypt; replaying a consumed message still always fails (consumption deletes on success).
      const pt = await aesGcmDecrypt(key, nonce, ciphertext, concat(s.ad, headerBytes(header)));
      delete s.skipped[skipKeyId]; // skipped keys are deleted after use (forward secrecy)
      return pt;
    }
    if (!s.dhr || !constEq(header.dh, s.dhr)) {
      await this.#skipMessageKeys(header.pn);
      await this.#dhRatchetStep(header);
    }
    await this.#skipMessageKeys(header.n);
    if (!s.ckr) throw new Error('no_receiving_chain');
    const [mk, nextCk] = await kdfCk(s.ckr);
    s.ckr = nextCk;
    s.nr += 1;
    const { key, nonce } = await messageKeyMaterial(mk);
    return aesGcmDecrypt(key, nonce, ciphertext, concat(s.ad, headerBytes(header)));
  }
}

// ---------- scrypt (RFC 7914, pure JS) + recovery-pack sealing (audit P1-1) ----------
// WebCrypto offers no scrypt/Argon2 and this module is zero-dependency, so the KDF is
// implemented here and pinned by the RFC 7914 test vectors in the suite. It exists for
// exactly one purpose: deriving the recovery-pack encryption key from the user's
// passphrase. Parameters ride in the pack header; the defaults (N=2^15, r=8, p=1,
// ~32 MiB, one-shot) suit an export/import gesture, not a hot path.
async function pbkdf2Sha256(password, salt, iterations, dkLen) {
  // WebCrypto rejects zero-length HMAC keys; an empty HMAC key is defined to pad to a
  // full zero block, so a 64-byte zero key is the identical key, spelled legally.
  const key = password.length ? password : new Uint8Array(64);
  const blocks = [];
  let produced = 0;
  for (let block = 1; produced < dkLen; block++) {
    let u = await hmac256(key, concat(salt, u32be(block)));
    const t = Uint8Array.from(u);
    for (let i = 1; i < iterations; i++) {
      u = await hmac256(key, u);
      for (let j = 0; j < 32; j++) t[j] ^= u[j];
    }
    blocks.push(t);
    produced += 32;
  }
  return concat(...blocks).subarray(0, dkLen);
}
const rotl32 = (v, n) => (v << n) | (v >>> (32 - n));
function salsa208Words(x) { // Salsa20/8 core over 16 words, in place (RFC 7914 section 8)
  const orig = Uint32Array.from(x);
  for (let i = 0; i < 8; i += 2) {
    x[4] ^= rotl32(x[0] + x[12], 7); x[8] ^= rotl32(x[4] + x[0], 9); x[12] ^= rotl32(x[8] + x[4], 13); x[0] ^= rotl32(x[12] + x[8], 18);
    x[9] ^= rotl32(x[5] + x[1], 7); x[13] ^= rotl32(x[9] + x[5], 9); x[1] ^= rotl32(x[13] + x[9], 13); x[5] ^= rotl32(x[1] + x[13], 18);
    x[14] ^= rotl32(x[10] + x[6], 7); x[2] ^= rotl32(x[14] + x[10], 9); x[6] ^= rotl32(x[2] + x[14], 13); x[10] ^= rotl32(x[6] + x[2], 18);
    x[3] ^= rotl32(x[15] + x[11], 7); x[7] ^= rotl32(x[3] + x[15], 9); x[11] ^= rotl32(x[7] + x[3], 13); x[15] ^= rotl32(x[11] + x[7], 18);
    x[1] ^= rotl32(x[0] + x[3], 7); x[2] ^= rotl32(x[1] + x[0], 9); x[3] ^= rotl32(x[2] + x[1], 13); x[0] ^= rotl32(x[3] + x[2], 18);
    x[6] ^= rotl32(x[5] + x[4], 7); x[7] ^= rotl32(x[6] + x[5], 9); x[4] ^= rotl32(x[7] + x[6], 13); x[5] ^= rotl32(x[4] + x[7], 18);
    x[11] ^= rotl32(x[10] + x[9], 7); x[8] ^= rotl32(x[11] + x[10], 9); x[9] ^= rotl32(x[8] + x[11], 13); x[10] ^= rotl32(x[9] + x[8], 18);
    x[12] ^= rotl32(x[15] + x[14], 7); x[13] ^= rotl32(x[12] + x[15], 9); x[14] ^= rotl32(x[13] + x[12], 13); x[15] ^= rotl32(x[14] + x[13], 18);
  }
  for (let i = 0; i < 16; i++) x[i] = x[i] + orig[i];
}
function blockMixSalsa(B, r) { // B: Uint32Array of 32*r words (2r 64-byte blocks)
  const out = new Uint32Array(B.length);
  let X = B.slice((2 * r - 1) * 16, 2 * r * 16);
  for (let i = 0; i < 2 * r; i++) {
    for (let j = 0; j < 16; j++) X[j] ^= B[i * 16 + j];
    salsa208Words(X);
    const dest = (i % 2 === 0) ? (i / 2) : (r + (i - 1) / 2);
    out.set(X, dest * 16);
  }
  return out;
}
function roMix(B, N, r) {
  let X = B;
  const V = new Array(N);
  for (let i = 0; i < N; i++) { V[i] = X; X = blockMixSalsa(X, r); }
  for (let i = 0; i < N; i++) {
    // Integerify: the last block read little-endian, mod N. N is a power of two well
    // below 2^32, so the last block's first word mod N is exact.
    const j = X[(2 * r - 1) * 16] % N;
    const T = Uint32Array.from(X);
    const Vj = V[j];
    for (let k = 0; k < T.length; k++) T[k] ^= Vj[k];
    X = blockMixSalsa(T, r);
  }
  return X;
}
const bytesToWordsLe = (bytes) => {
  const w = new Uint32Array(bytes.length / 4);
  for (let i = 0; i < w.length; i++) w[i] = (bytes[i * 4] | (bytes[i * 4 + 1] << 8) | (bytes[i * 4 + 2] << 16) | (bytes[i * 4 + 3] << 24)) >>> 0;
  return w;
};
const wordsToBytesLe = (words) => {
  const out = new Uint8Array(words.length * 4);
  for (let i = 0; i < words.length; i++) {
    out[i * 4] = words[i] & 0xff; out[i * 4 + 1] = (words[i] >>> 8) & 0xff;
    out[i * 4 + 2] = (words[i] >>> 16) & 0xff; out[i * 4 + 3] = (words[i] >>> 24) & 0xff;
  }
  return out;
};
/* loopnight25: per-field bounds alone allowed N=2^20, r=32, p=16 —
   each field legal, the product a multi-GB allocation. Memory is
   ~128*N*r bytes and work scales with N*r*p, so bound both products
   (defaults N*r=2^18 / 32MiB; caps are 2x memory, 8x work). */
export function scryptParamsOk(N, r, p) {
  return Number.isInteger(N) && N >= 2 && N <= 2 ** 20 && (N & (N - 1)) === 0
    && Number.isInteger(r) && r >= 1 && r <= 32
    && Number.isInteger(p) && p >= 1 && p <= 16
    && N * r <= 2 ** 19 && N * r * p <= 2 ** 21;
}
export async function scryptDerive(password, salt, { N = 32768, r = 8, p = 1, dkLen = 32 } = {}) {
  if (!scryptParamsOk(N, r, p) || !Number.isInteger(dkLen) || dkLen < 1 || dkLen > 1024) throw new Error('bad_pack');
  const passBytes = typeof password === 'string' ? utf8e(password) : password;
  const saltBytes = typeof salt === 'string' ? utf8e(salt) : salt;
  const B = await pbkdf2Sha256(passBytes, saltBytes, 1, p * 128 * r);
  const words = bytesToWordsLe(B);
  const chunkWords = 32 * r;
  for (let i = 0; i < p; i++) {
    words.set(roMix(words.slice(i * chunkWords, (i + 1) * chunkWords), N, r), i * chunkWords);
  }
  return pbkdf2Sha256(passBytes, wordsToBytesLe(words), 1, dkLen);
}
// Pack format v2: the v1 pack JSON, AES-256-GCM-sealed under a scrypt-derived key.
// The header fields (KDF parameters, salt, nonce) are bound into the AEAD as
// associated data (packAd), so a tampered header fails the open instead of silently
// re-deriving a different key.
export const PACK_KDF_DEFAULTS = { N: 32768, r: 8, p: 1 };
const packAd = (N, r, p, salt, nonce) => concat(utf8e('BW-E2EE-PACK2'), u32be(N), u32be(r), u32be(p), salt, nonce);
export async function sealPack(pack, passphrase, kdfParams) {
  if (!pack || pack.kind !== 'botwork-e2ee-recovery' || !pack.identity) throw new Error('bad_pack');
  if (typeof passphrase !== 'string' || passphrase.length < 8) throw new Error('passphrase_short');
  const { N, r, p } = { ...PACK_KDF_DEFAULTS, ...(kdfParams || {}) };
  if (!scryptParamsOk(N, r, p)) throw new Error('bad_pack'); // never seal a pack openPack would refuse
  const salt = rand(16);
  const nonce = rand(12);
  const key = await scryptDerive(passphrase, salt, { N, r, p, dkLen: 32 });
  const ct = await aesGcmEncrypt(key, nonce, utf8e(JSON.stringify(pack)), packAd(N, r, p, salt, nonce));
  return {
    kind: 'botwork-e2ee-recovery', v: 2, exportedAt: Date.now(),
    enc: { kdf: 'scrypt', N, r, p, salt: b64e(salt), nonce: b64e(nonce), ct: b64e(ct) },
  };
}
export const isEncryptedPack = (parsed) => Boolean(parsed && parsed.kind === 'botwork-e2ee-recovery' && parsed.enc);
// Opens either pack format. Returns { pack, legacy }: v1 plaintext packs open with
// legacy=true so the caller can tell the user to re-export an encrypted one; a v2 pack
// with a wrong passphrase throws bad_passphrase (the GCM tag is the only oracle).
export async function openPack(parsed, passphrase) {
  if (!parsed || parsed.kind !== 'botwork-e2ee-recovery') throw new Error('bad_pack');
  if (!isEncryptedPack(parsed)) {
    if (!parsed.identity) throw new Error('bad_pack');
    return { pack: parsed, legacy: true };
  }
  const enc = parsed.enc;
  if (enc.kdf !== 'scrypt') throw new Error('bad_pack');
  const { N, r, p } = enc;
  // Header parameters are attacker-controlled input on the import path: bound them
  // before spending memory/CPU on a derivation (defaults are 2^15/8/1).
  if (!scryptParamsOk(N, r, p)) throw new Error('bad_pack');
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('passphrase_required');
  const salt = b64d(enc.salt), nonce = b64d(enc.nonce), ct = b64d(enc.ct);
  if (salt.length !== 16 || nonce.length !== 12 || !ct.length || ct.length > 2 * 1024 * 1024) throw new Error('bad_pack');
  const key = await scryptDerive(passphrase, salt, { N, r, p, dkLen: 32 });
  let pt;
  try { pt = await aesGcmDecrypt(key, nonce, ct, packAd(N, r, p, salt, nonce)); }
  catch { throw new Error('bad_passphrase'); }
  let pack;
  try { pack = JSON.parse(utf8d(pt)); } catch { throw new Error('bad_pack'); }
  if (!pack || pack.kind !== 'botwork-e2ee-recovery' || !pack.identity) throw new Error('bad_pack');
  return { pack, legacy: false };
}

// ---------- Client discipline helpers (pure logic, one implementation shared by e2ee-dm.js and the tests) ----------

// Report selection keys (audit P2-3): only locally uncontrollable keys are used — the local random id generated when a message is stored
// (lid, never transmitted, uninfluenceable by the peer); old history without a lid falls back to the local index (the history array
// is append-only and never edited, so indexes are stable on this device). The peer-controllable mid is never a selection key.
export const historyKey = (m, i) => (m && m.lid ? `lid:${m.lid}` : `idx:${i}`);
// Assemble report evidence from the selection-key set: exactly the selected entries, no more and no fewer.
export function selectEvidence(historyList, selected) {
  return (historyList || [])
    .map((m, i) => ({ m, key: historyKey(m, i) }))
    .filter(({ key }) => selected.has(key))
    .map(({ m }) => ({ from: m.dir === 'in' ? 'peer' : 'me', body: m.body, ts: m.ts }));
}

// Mailbox failure classification (audit P1-1 item 3): packages that can never succeed on retry are discarded with an ack immediately, so
// junk packages cannot starve fetching by queueing by id ahead of legitimate messages. Structurally corrupt packages / identity-binding failures / consumed prekeys /
// ordinary packages with no session all belong to this class; decryption failures and network-side errors still follow "drop only after repeated failures".
const HOPELESS_MAIL_CODES = new Set(['from_mismatch', 'unknown_sender', 'ik_mismatch', 'no_spk', 'no_opk', 'duplicate_initial', 'bad_envelope']);
export function classifyMailFailure({ parseFailed = false, kind = '', code = '' } = {}) {
  if (parseFailed) return 'drop';
  if (HOPELESS_MAIL_CODES.has(code)) return 'drop';
  if (code === 'no_session' && kind === 'msg') return 'drop'; // a msg package with no session can never decrypt (only initial builds a session)
  return 'retry';
}

// Recovery-gate decision (audit P2-2): recoveryExported is three-state — true means exported, pass; false
// is the not-yet-exported mark of the new enable flow, and every entry returns to the recovery gate first; undefined is legacy stock,
// treated as passed when fully registered server-side (identity + a device with deviceId) (grandfather clause);
// half-finished states (keys locally, not registered server-side) must still pass the gate.
export function needsRecoveryGate(idn, { serverEnabled = false, hasDeviceId = false } = {}) {
  if (!idn) return false;
  if (idn.recoveryExported === true) return false;
  if (idn.recoveryExported === false) return true;
  return !(serverEnabled && hasDeviceId);
}
