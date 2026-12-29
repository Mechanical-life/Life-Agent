// In-house human verification (T-45 final, 2026-11-11): fully self-hosted, no third party.
// Shape: server-issued challenges (one/two-digit arithmetic, presented as plain text — screen-reader accessible, no image recognition),
// one-time tokens (any verification attempt consumes the token, pass or fail), answers stored only as HMAC, 10-minute expiry,
// and a form honeypot field (invisible to humans, never filled by them; bulk form-filling bots that fill it are rejected).
// The issuing IP is recorded on the row for the per-IP rate-limit accounting in server.js, but verification deliberately does NOT
// compare IPs (2026-11-20 fix): real users inside the Telegram WebView behind proxy/VPN exits routinely see their egress IP change
// between page load and submit, and strict IP equality mis-killed them (production evidence 2026-11-20 15:26 — two consumed-then-
// failed challenges past every other register precheck). One-time token + 10-minute expiry + honeypot + same-gate rate limiting
// carry the defense without it.
// Same gate as sign-in / code issuing: sign-in POSTs and every code-issuing path pass this module first; failing it means no sign-in and no code.
// Verification failures are counted by server.js's existing failure counter (RATE_PATHS noteAttempt) into the same bucket's 429.
// Honest defense positioning: text questions alone can be parsed by targeted solvers; the real blocking power comes from one-time use + short expiry
// + same-gate rate limiting + the honeypot combined; the edge layer separately runs the CF full-page challenge (see CF-CHALLENGE.md). Two layers, divided duties.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { capMap } from './client-ip.js'; /* loopnight20 */
import { foldDigitShapes } from './codes.js'; /* loopnight42 */

export const HUMAN_TTL_MS = 10 * 60 * 1000;

let fallbackKey = null;
function hmacKey(cfg) {
  /* loop134: null cfg / non-string key threw out of issue+verify. */
  if (cfg && typeof cfg.codeHmacKey === 'string' && cfg.codeHmacKey) return cfg.codeHmacKey;
  if (!fallbackKey) fallbackKey = randomBytes(32).toString('hex');
  return fallbackKey;
}
const answerHmac = (cfg, token, answer) =>
  createHmac('sha256', hmacKey(cfg)).update(`human|${token}|${answer}`).digest('hex');

export function humanEnabled(cfg) {
  return !cfg || cfg.humanCheckEnabled !== false; /* loop134: null cfg = gate on, not a throw */
}

function makeQuestion() {
  const kind = randomInt(0, 3);
  if (kind === 0) { const a = randomInt(3, 30), b = randomInt(3, 30); return { a, op: '+', b, answer: a + b }; }
  if (kind === 1) { const a = randomInt(8, 40), b = randomInt(2, a - 1); return { a, op: '−', b, answer: a - b }; }
  const a = randomInt(2, 10), b = randomInt(2, 10); return { a, op: '×', b, answer: a * b };
}

/* loopnight20: issuing was unbounded — every login/register page
   load and every GET /api/human/challenge inserted a row (plus a
   DELETE scan), so an unauthenticated flood grew human_challenges
   and churned the WAL for the whole 10-minute TTL. Cap issuance
   per IP and globally; past the cap no challenge is issued and
   the form fails closed at verify (same shape as gate-off
   rendering), protecting the DB during a flood. Real use is a
   handful of page loads per sign-in. */
export const HUMAN_ISSUE_MAX_PER_IP = 120;
export const HUMAN_ISSUE_MAX_GLOBAL = 3000;
const humanIssueHits = new Map(); // ip -> [ts]
let humanIssueGlobal = [];
function humanIssueAllowed(ip) {
  const now = Date.now();
  humanIssueGlobal = humanIssueGlobal.filter((t) => now - t < HUMAN_TTL_MS);
  if (humanIssueGlobal.length >= HUMAN_ISSUE_MAX_GLOBAL) return false;
  const key = String(ip || '');
  const hits = (humanIssueHits.get(key) || []).filter((t) => now - t < HUMAN_TTL_MS);
  if (hits.length >= HUMAN_ISSUE_MAX_PER_IP) { humanIssueHits.set(key, hits); return false; }
  hits.push(now); humanIssueGlobal.push(now);
  humanIssueHits.delete(key); humanIssueHits.set(key, hits);
  if (humanIssueHits.size > 10000) capMap(humanIssueHits, 10000);
  return true;
}
/* loopnight20: verify-failure warnings are repeatable by an
   unauthenticated caller; one line per minute per reason. */
const humanWarnAt = new Map(); // reason -> ts
function humanWarnDue(reason) {
  const now = Date.now();
  if (now - (humanWarnAt.get(reason) || 0) < 60000) return false;
  humanWarnAt.delete(reason); humanWarnAt.set(reason, now);
  if (humanWarnAt.size > 100) humanWarnAt.delete(humanWarnAt.keys().next().value);
  return true;
}

// Issue a challenge: store one row (the answer only as HMAC), and clean up expired/consumed rows along the way. When the gate is off, returns null (pages do not render a challenge).
export function issueChallenge(db, cfg, ip = '') {
  if (!humanEnabled(cfg)) return null;
  /* loop134: a non-string ip threw at the SQLite bind (500 on the
     login page) and an unbounded string was stored whole. */
  const ipStr = typeof ip === 'string' ? ip.slice(0, 128) : '';
  if (!humanIssueAllowed(ipStr)) return null; /* loopnight20 */
  const now = Date.now();
  /* loop134: garbage-shaped rows (text/Infinity expiry) never matched
     the expiry DELETE and accumulated forever; they are dead rows. */
  db.prepare("DELETE FROM human_challenges WHERE typeof(expires_at) NOT IN ('integer','real') OR typeof(created_at) NOT IN ('integer','real') OR expires_at - created_at > ? OR expires_at < ? OR (consumed = 1 AND created_at < ?)").run(HUMAN_TTL_MS + 60000, now, now - HUMAN_TTL_MS);
  const q = makeQuestion();
  const token = randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO human_challenges (token, answer_hmac, ip, created_at, expires_at) VALUES (?,?,?,?,?)')
    .run(token, answerHmac(cfg, token, q.answer), ipStr, now, now + HUMAN_TTL_MS);
  return { token, a: q.a, op: q.op, b: q.b, text: `${q.a} ${q.op} ${q.b}` };
}

// Verify: every failure mode converges to { ok:false, error:'human' } (uniform receipt copy, so attackers cannot probe by error type);
// consume atomically first, then compare the answer — one token allows exactly one attempt; replays are always rejected. When the gate is off, skip cleanly (same policy as the legacy hook).
// Each failure branch also logs its reason code server-side ([human] verify failed reason=<code>) so the next incident is diagnosable
// at a glance; only the code is logged — never the answer, the token, or any credential material.
export function verifyChallenge(db, cfg, { token, answer, ip = '', trap = '' } = {}) {
  if (!humanEnabled(cfg)) return { ok: true, skipped: true };
  const fail = (reason) => { if (humanWarnDue(reason)) console.warn(`[human] verify failed reason=${reason}`); return { ok: false, error: 'human' }; }; /* loopnight20 */
  /* loop134: the honeypot field is a text input — only ''/absent is
     a human shape; false/0/[]/{} (JSON-body shapes) used to pass it. */
  if (trap != null && trap !== '') return fail('trap'); // honeypot filled = bot
  if (typeof token !== 'string' || !token || token.length > 128) return fail('no_token'); /* loopnight30; loop134 string-only */
  const row = db.prepare('SELECT * FROM human_challenges WHERE token = ?').get(token);
  if (!row) return fail('not_found');
  const consumed = db.prepare('UPDATE human_challenges SET consumed = 1 WHERE token = ? AND consumed = 0').run(row.token);
  if (Number(consumed.changes) !== 1) return fail('replay'); // already used (replay)
  /* loop134: a text/Infinity expires_at made the comparison NaN-false
     (immortal challenge, same class as loop133 codes) and a far-future
     expiry outlived the 10-minute TTL by design of the row, not the
     issuer. Row times must be finite numbers spanning at most the TTL. */
  if (typeof row.expires_at !== 'number' || !Number.isFinite(row.expires_at)
    || typeof row.created_at !== 'number' || !Number.isFinite(row.created_at)
    || row.expires_at - row.created_at > HUMAN_TTL_MS + 60000
    || row.created_at > Date.now() + 60000
    || Date.now() > row.expires_at) return fail('expired');
  // No IP equality check: the recorded issuing IP serves rate limiting only (see header note, 2026-11-20).
  /* loopnight38: CJK/Arabic keyboards emit fullwidth or Arabic-Indic
     digits and pasted answers carry spaces — the same shape
     normalization loopnight37 gave codes/TOTP. Still one attempt,
     still HMAC-compared; only the digit shapes fold. */
  if (typeof answer !== 'string' && typeof answer !== 'number') return fail('answer'); /* loop134: array/object answers stringified; after consume, one attempt stands */
  const norm = foldDigitShapes(answer) /* loopnight42: + Devanagari, one fold */
    .replace(/[\s\u2212\uFF0D]/g, (c) => (c === '\u2212' || c === '\uFF0D' ? '-' : ''))
    .trim();
  if (!/^-?\d{1,6}$/.test(norm)) return fail('answer');
  if (typeof row.answer_hmac !== 'string') return fail('answer'); /* loop134: null/blob hmac threw / shape */
  const expected = Buffer.from(row.answer_hmac, 'utf8');
  const actual = Buffer.from(answerHmac(cfg, row.token, Number(norm)), 'utf8');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return fail('answer');
  return { ok: true };
}

// Assemble verification input from form fields (the auth page form and the Mini App bind form share field names).
export const challengeFromForm = (form = {}) => ({ /* loop134 null-safe below */
  token: form?.human_token, answer: form?.human_answer, trap: form?.human_hp,
});
