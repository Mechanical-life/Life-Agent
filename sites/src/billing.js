// Subscription & credits engine (2026-11-20, subscription build): the single source of truth
// for plans, credit rounds, run charging and pay-as-you-go accrual. The sites backend owns the
// books; surfaces reach them through this module (hosted.js in-process) or through
// /internal/billing (the Telegram gateway). Design: subscription-build-report-2026-11-20.md.
//
// Identity model (owner ruling 2026-11-20 15:25): an entitlement SUBJECT is a text key —
// 'u:<site user id>' for website accounts, 'tg:<telegram user id>' for Telegram-only users.
// A TG-only subject holds a full independent plan/ledger; binding is optional and on bind the
// TG subject merges into the site subject (mergeSubjects). Nothing in here assumes a subject
// has a website account.
//
// Money math (frozen calibration): credits are charged by ACTUAL API cost —
// credits = costUsd / CREDIT_USD, CREDIT_USD = $0.02 (the DeepSeek-flash baseline: 1 credit
// ≙ 100k baseline tokens; the per-round burn caps $2/$10/$20/$100 are exactly
// roundCredits × $0.02 for every tier, which pins this constant). The ledger's multiplier
// field records each run's realized rate vs that baseline.
// (Ultra roundCredits raised 2000 -> 5000 by owner ruling 2026-12-03, T-204; price unchanged.)
// (Owner ruling 2026-12-04, T-219: rounds are WEEKLY (7 days, was 10); Free round grant
// 200 -> 100; Ultra price $45 -> $40. Anchors are untouched — the round index is derived
// from anchor_at, so the weekly cadence applies from each subject's next round rollover.)
// (Owner ruling 2026-12-06, T-235: subscription repricing — Plus $20 -> $8, Pro $30 -> $20,
// Ultra $40 -> $30. Prices only: round grants, weekly cadence, 30-day period and the
// one-time (non-renewing) purchase shape are all unchanged.)
import { randomUUID } from 'node:crypto';
import { audit } from './db.js';
import { mergeWalletSubjects } from './wallet.js';
import { mergePointsSubjects } from './points.js';
import { BAND_RANK, bandForModel, displayNameForBand, poolBandForBillingBand } from './brand.js';
import { resolveHostedModelCred } from './settings.js';
import { DEDUCTION_BUDGETS } from './deduction-budget.js';
import { orgBudgetBlocked } from './phase69.js';

export const TIERS = {
  free: { key: 'free', priceUsd: 0, roundCredits: 100, maxBand: 'economy' },
  plus: { key: 'plus', priceUsd: 8, roundCredits: 500, maxBand: 'mainstream' },
  pro: { key: 'pro', priceUsd: 20, roundCredits: 1000, maxBand: 'flagship' },
  ultra: { key: 'ultra', priceUsd: 30, roundCredits: 5000, maxBand: 'flagship' },
};
export const TIER_ORDER = ['free', 'plus', 'pro', 'ultra'];
export const CREDIT_USD = 0.02;
export const ROUND_MS = 7 * 24 * 3600 * 1000;
export const PERIOD_MS = 30 * 24 * 3600 * 1000;
export const FREE_DAILY_RUNS = 20;

// Benefit table beside TIERS (T-231 B8): the explicit per-tier benefit
// rows every pricing surface renders (public /pricing cards, the
// in-place upgrade layer, the account subscription rows). Every value
// is DERIVED from its enforcement source at module load — secretary
// from the same tier-rank rule billingState applies, marathon
// parallelism and deduction throttling from DEDUCTION_BUDGETS, the
// free daily-run cap from FREE_DAILY_RUNS — so a card can never claim
// a benefit the engine does not grant, and changing a source changes
// every card. Credits and model bands stay read from TIERS directly.
//   secretary:            Telegram secretary mode (Plus and up)
//   marathonParallel:     parallel marathon lanes; 1 = marathon not
//                         offered (the D4 hard gate rejects free),
//                         null = unlimited
//   deductionUnthrottled: deduction depth/breadth uncapped (Ultra)
//   dailyRuns:            hosted runs per day cap, null = no cap
const benefitRow = (t) => Object.freeze({
  secretary: TIER_ORDER.indexOf(t) >= TIER_ORDER.indexOf('plus'),
  marathonParallel: DEDUCTION_BUDGETS[t].parallelism,
  deductionUnthrottled: DEDUCTION_BUDGETS[t].parallelism === null
    && DEDUCTION_BUDGETS[t].verificationCeiling === null,
  dailyRuns: t === 'free' ? FREE_DAILY_RUNS : null,
});
export const TIER_BENEFITS = Object.freeze({
  free: benefitRow('free'),
  plus: benefitRow('plus'),
  pro: benefitRow('pro'),
  ultra: benefitRow('ultra'),
});
// Provisional safety cap on accrued pay-as-you-go debt (flagged for owner calibration in the
// build report): past it, pay-as-you-go admission pauses until the meter is settled.
export const PAYG_OWED_CAP_USD = 20;

/* loopnight32: subjects are book keys — one account must have exactly
   one spelling. 'u:01', 'u:1.0', 'u:1e3', 'tg: 123' and 'u:abc' each
   minted a distinct ledger subject (split balances, merge misses),
   and subjectOf accepted any 'u:'-prefixed garbage verbatim.
   Canonicalise to plain positive integers; anything else is no
   subject at all (never fall through to a second identifier the
   caller also named — ambiguity must not pick a winner). */
const canonSubjectId = (v, max) => {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 && v <= max ? String(v) : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!/^[0-9]{1,15}$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? String(n) : null;
};
export const siteSubject = (uid) => `u:${canonSubjectId(uid, 2147483647) ?? Number(uid)}`;
export const tgSubject = (tgId) => `tg:${canonSubjectId(tgId, 999999999999999) ?? String(tgId)}`;
export function subjectOf({ uid, tgId, subject } = {}) {
  if (subject !== undefined && subject !== null && subject !== '') {
    const m = /^(u|tg):([0-9]{1,15})$/.exec(String(subject).trim());
    if (!m) return null;
    const id = canonSubjectId(m[2], m[1] === 'u' ? 2147483647 : 999999999999999);
    return id ? `${m[1]}:${id}` : null;
  }
  if (uid !== undefined && uid !== null && uid !== '') {
    const id = canonSubjectId(uid, 2147483647);
    return id ? `u:${id}` : null;
  }
  if (tgId !== undefined && tgId !== null && tgId !== '') {
    const id = canonSubjectId(tgId, 999999999999999);
    return id ? `tg:${id}` : null;
  }
  return null;
}

const round4 = (n) => Math.round(n * 10000) / 10000;
function dayKey(now = new Date()) { return now.toISOString().slice(0, 10); }
/* loop117: a caller-supplied `now` that is NaN/Infinity/out of Date
   range made dayKey throw RangeError out of recordRun/runsTodayTotal/
   billingState (accounting must never crash the run path). Fall back
   to the wall clock. */
const safeNow = (now) => (Number.isFinite(now) && Math.abs(now) <= 8.64e15 ? now : Date.now());
/* loop117: resolveSubject passed any string through verbatim, so
   'u:01'/'u:abc' minted split/garbage books in every in-process
   caller (recordRun, settleRun, checkRun even allowed BYOK for
   'u:abc'). Canonicalise like subjectOf; non-canonical = no subject. */
const canonSubjectKey = (s) => {
  const m = /^(u|tg):([0-9]{1,15})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const id = canonSubjectId(m[2], m[1] === 'u' ? 2147483647 : 999999999999999);
  return id ? `${m[1]}:${id}` : null;
};
function tierRank(t) { return TIER_ORDER.indexOf(t); }

// Pay-as-you-go multiplier from total registered accounts (site users + TG-only subjects),
// recomputed per issuance round and frozen on the subscription row for that round.
export function paygMultiplierFor(db) {
  const site = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const tgOnly = db.prepare("SELECT COUNT(*) AS n FROM subscriptions WHERE subject LIKE 'tg:%' AND merged_into IS NULL").get().n;
  const n = Number(site) + Number(tgOnly);
  if (n < 100) return 5;
  if (n < 1000) return 4;
  if (n < 10000) return 3.5;
  return 3;
}

export function isOwnerSubject(cfg, subject) {
  if (!subject || !Array.isArray(cfg?.subscriptionOwnerUids)) return false;
  const list = cfg.subscriptionOwnerUids.map((v) => String(v).trim());
  if (list.includes(subject)) return true;
  // HQ entries are usually bare ids ('123' for a site account); the full subject key works too.
  // loopnight32: a bare id names a SITE account only — tg:<same digits>
  // is a different person and must not inherit owner exemption.
  return subject.startsWith('u:') && list.includes(subject.slice(2));
}

// Resolve a subject through a merge tombstone: after binding, the TG subject's row points at
// the site subject and every read/write lands there.
export function resolveSubject(db, subject) {
  subject = canonSubjectKey(subject); /* loop117 */
  if (!subject) return null;
  /* loopnight32: follow the tombstone chain (bounded, cycle-safe) —
     a single hop left reads/writes on an intermediate tombstone
     whenever merges chained. */
  let cur = subject;
  for (let i = 0; i < 8; i++) {
    const row = db.prepare('SELECT merged_into FROM subscriptions WHERE subject = ?').get(cur);
    const next = canonSubjectKey(row?.merged_into); /* loop117 */
    if (!next || next === cur) return cur;
    cur = next;
  }
  return cur;
}

function balanceOf(db, subject) {
  const r = db.prepare('SELECT COALESCE(SUM(credits), 0) AS b FROM credit_ledger WHERE subject = ?').get(subject);
  return round4(Number(r.b));
}

function appendLedger(db, subject, entry) {
  /* loop117: stored-string caps live here, the one pen — the record
     adapter wrote unbounded model/payer/external_ref/run_ref and an
     Infinity cost_usd straight into the ledger. */
  const cap = (v, n) => (v == null ? v : String(v).slice(0, n));
  entry = { ...entry, kind: cap(entry.kind, 32), roundKey: cap(entry.roundKey, 32),
    runRef: cap(entry.runRef, 256), model: cap(entry.model, 200), band: cap(entry.band, 32),
    payer: cap(entry.payer, 128), adapter: cap(entry.adapter, 32),
    externalRef: cap(entry.externalRef, 256), chainId: cap(entry.chainId, 128),
    consumingAgent: cap(entry.consumingAgent, 128),
    costUsd: entry.costUsd == null ? entry.costUsd
      : (Number.isFinite(Number(entry.costUsd)) ? Math.min(1000000, Math.max(0, Number(entry.costUsd))) : 0),
    paygUsd: entry.paygUsd == null ? entry.paygUsd
      : (Number.isFinite(Number(entry.paygUsd)) ? Math.min(1000000, Math.max(0, Number(entry.paygUsd))) : 0) };
  const bal = round4(balanceOf(db, subject) + Number(entry.credits || 0));
  db.prepare(`INSERT INTO credit_ledger (subject, kind, credits, balance_after, round_key, run_ref, model, band, multiplier, cost_usd, payg_usd, idempotency_key, payer, adapter, external_ref, chain_id, consuming_agent, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    subject, entry.kind, round4(Number(entry.credits || 0)), bal,
    entry.roundKey || '', entry.runRef || '', entry.model || '', entry.band || '',
    entry.multiplier ?? null, entry.costUsd ?? null, entry.paygUsd ?? null,
    entry.idempotencyKey || null,
    // Settlement seam (design §2.3): payer defaults to the subject itself; adapter
    // names the settlement implementation that produced this row ('credits' until a
    // second adapter exists); external_ref is written by external adapters only.
    entry.payer || subject, entry.adapter || 'credits', entry.externalRef || null,
    // Chain attribution (phase-2 design §6.3): redundant on the settlement row so
    // HQ reconciles per chain from the ledger alone; NULL on web/TG rows.
    entry.chainId || null, entry.consumingAgent || null, Date.now());
  return bal;
}

function userAnchor(db, subject) {
  if (subject.startsWith('u:')) {
    const u = db.prepare('SELECT created_at FROM users WHERE id = ?').get(Number(subject.slice(2)));
    if (u?.created_at) return Number(u.created_at);
  }
  return null;
}

// Load (creating lazily) the subscription row and run the lazy transitions: paid-period
// expiry / pending-downgrade application, then the weekly (7-day) round rollover (expire the old
// round's leftover, grant the new round at the effective tier, freeze the payg multiplier).
// Every write is idempotency-keyed; concurrent callers converge on the same rows.
export function ensureSubscription(db, cfg, subject, now = Date.now()) {
  now = safeNow(now); /* loop117 */
  // hosted-stop1: hosted plans/credits are retired. The row remains only
  // as the subject/merge/tombstone book (wallet + points merges resolve
  // through it); NO round grant, NO round expiry, NO paid-period
  // transition ever runs again — frozen credit balances stay exactly as
  // the ledger left them (display hidden, never wiped, never topped up).
  let row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  if (!row) {
    const anchor = userAnchor(db, subject) ?? now;
    db.prepare(`INSERT OR IGNORE INTO subscriptions (subject, tier, anchor_at, updated_at) VALUES (?, 'free', ?, ?)`)
      .run(subject, anchor, now);
    row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  }
  return row;
}
function roundInfo(row, now = Date.now()) {
  const idx = Math.max(0, Math.floor((now - Number(row.anchor_at)) / ROUND_MS));
  return {
    roundKey: `r${idx}`,
    roundIndex: idx,
    roundStartedAt: Number(row.anchor_at) + idx * ROUND_MS,
    roundEndsAt: Number(row.anchor_at) + (idx + 1) * ROUND_MS,
  };
}

/* loopcont51: the one stated basis for every "runs today" number.
   dayKey is the UTC calendar day (toISOString), and the billing
   book counts every surface (hosted/ext/ask/a2a record here, TG
   records through billing-internal) — unlike hosted_usage, which
   only the web/ext/a2a admissions increment. Display faces must
   use this total + basis, never the hosted_usage subset. */
export function runsDayBasis(now = Date.now()) {
  const d = new Date(safeNow(now)); /* loop117 */
  const day = dayKey(d);
  return {
    day,
    timezone: 'UTC',
    scope: 'all_surfaces',
    resetsAt: Date.parse(`${day}T00:00:00.000Z`) + 86400000,
  };
}

export function runsTodayTotal(db, subject, now = Date.now()) {
  subject = canonSubjectKey(subject); /* loop117 */
  if (!subject) return 0;
  const r = db.prepare('SELECT COALESCE(SUM(runs), 0) AS n FROM billing_runs_day WHERE subject = ? AND day = ?')
    .get(subject, dayKey(new Date(safeNow(now)))); /* loop117 */
  return Number(r.n);
}

// Loop round 11: pending daily-run reservations (token -> {subject, at}).
// checkRun judged the free daily cap on RECORDED runs only, but every
// surface records AFTER its admission work (web/ext/A2A at framework
// 202, ask at lineage admission, ask_model after the direct call) — so
// concurrent admissions at 19/20 all passed and the day overshot the
// cap (bounded only by the per-surface concurrency caps). Now an
// admitted caller reserves synchronously in the same tick its verdict
// lands (no await between checkRun and reserveDailyRun) and releases
// once recordRun has landed or the admission fails; checkRun counts
// recorded + pending. Loop round 12 closes the TG cross-process face:
// the internal check mints a string token (reserveDailyRunToken) in
// this same registry synchronously with the verdict, the gateway
// presents it to record-run (started) or release-run (admission
// failed), so TG in-flight runs count against the cap in every
// process exactly like the in-process surfaces.
// Stale tokens (crashed admission path) sweep after 20 minutes: the
// longest legitimate hold is ask_model's direct call (<=90s).
const pendingDailyRuns = new Map();
const PENDING_DAILY_TTL_MS = 20 * 60 * 1000;
function sweepPendingDaily(now) {
  for (const [token, rec] of pendingDailyRuns) {
    if (now - rec.at > PENDING_DAILY_TTL_MS) pendingDailyRuns.delete(token);
  }
}
export function reserveDailyRun(db, rawSubject, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  sweepPendingDaily(now);
  const token = {};
  pendingDailyRuns.set(token, { subject, at: now });
  return token;
}
export function releaseDailyRun(token) {
  if (token) pendingDailyRuns.delete(token);
}
// Cross-process twin of reserveDailyRun: the token is an unguessable
// string the TG gateway can carry between its check and record/release
// internal calls. Same registry, same stale sweep.
export function reserveDailyRunToken(db, rawSubject, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  sweepPendingDaily(now);
  const token = randomUUID();
  pendingDailyRuns.set(token, { subject, at: now });
  return token;
}
// Subject-bound release: a token presented under another subject (or a
// stale/unknown token) frees nothing. Returns whether a live pending
// reservation was actually released.
export function releaseDailyRunToken(db, rawSubject, token) {
  if (typeof token !== 'string' || !token) return false;
  const rec = pendingDailyRuns.get(token);
  if (!rec) return false;
  const subject = resolveSubject(db, rawSubject);
  if (!subject || rec.subject !== subject) return false;
  pendingDailyRuns.delete(token);
  return true;
}
function pendingDailyCount(subject, now) {
  sweepPendingDaily(now);
  let n = 0;
  for (const rec of pendingDailyRuns.values()) if (rec.subject === subject) n += 1;
  return n;
}

// T-144 B6 (design §5.1): this round's credit consumption split by the
// band each charge was settled at — the sidebar meter's segments. Read
// straight from the ledger (negative entries in the current round key,
// grants/expires excluded by the sign + round filter), so every segment
// is a real settled amount, never an estimate. Charges without a band
// (plugin purchases, manual adjustments) land in the 'other' bucket.
export function roundUsageByBand(db, subject, roundKey) {
  const rows = db.prepare(
    `SELECT band, SUM(-credits) AS used FROM credit_ledger
      WHERE subject = ? AND round_key = ? AND credits < 0 AND kind != 'expire'
      GROUP BY band ORDER BY used DESC`,
  ).all(subject, roundKey);
  return rows
    .map((r) => {
      const band = r.band && Object.prototype.hasOwnProperty.call(BAND_RANK, r.band) ? r.band : 'other'; /* loopnight32: 'constructor' band */
      return { band, display: band === 'other' ? '' : displayNameForBand(band), credits: round4(Number(r.used) || 0) };
    })
    .filter((s) => s.credits > 0);
}

// The full state view every surface renders from (internal face, hosted status, account page).
export function billingState(db, cfg, rawSubject, now = Date.now()) {
  now = safeNow(now); /* loop117 */
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  ensureSubscription(db, cfg, subject, now);
  const owner = isOwnerSubject(cfg, subject);
  // Secretary eligibility after hosted-stop: a bound site account with a
  // usable account API key (the run burns that key). TG-only subjects
  // have no account key source and are not eligible. Owner is not exempt
  // from needing a key — there is no platform model left to exempt onto.
  let hasAccountKey = false;
  if (subject.startsWith('u:')) {
    try {
      /* loopnight32: row existence is not a usable key — a follow-chat
         sentinel or empty-key row read as secretary-eligible. */
      const krow = db.prepare("SELECT provider, api_key FROM user_api_configs WHERE user_id = ? AND slot = 'chat'").get(Number(subject.slice(2)));
      hasAccountKey = Boolean(krow && krow.provider && krow.provider !== '__follow_chat__' && String(krow.api_key || '').length > 0);
    } catch { hasAccountKey = false; }
  }
  // hosted-stop1: no tier, no credits, no payg in the state view. The
  // frozen ledger/row values stay in the DB for audit; every surface
  // renders BYOK-only from byokOnly + runsToday.
  return {
    subject,
    mergedFrom: subject !== rawSubject ? rawSubject : null,
    owner,
    byokOnly: true,
    hasAccountKey,
    tier: null,
    tierPriceUsd: null,
    periodStart: null,
    periodEnd: null,
    pendingTier: null,
    roundKey: null,
    roundIndex: null,
    roundStartedAt: null,
    roundEndsAt: null,
    roundCredits: null,
    balance: null,
    roundUsageByBand: [],
    maxBand: null,
    maxBandDisplay: '',
    freeDailyRuns: null,
    runsToday: runsTodayTotal(db, subject, now),
    paygEnabled: false,
    paygOwedUsd: 0,
    paygMultiplier: null,
    secretaryAllowed: hasAccountKey,
  };
}
// Admission verdict for one platform run. byok runs never reach the meter (the caller marks
// them; they are allowed unconditionally and settle as no-ops). Returns
// { allowed, reason?, mode: 'credits'|'payg'|'byok'|'owner', tier, band }.
// Platform verdicts (everything past the byok early return) also carry the caller's band
// ceiling and the pool model that stands for it — { maxBand, bandModel } (T-129): the
// Telegram gateway clamps platform-provisioned bot profiles to the ceiling using bandModel
// (a model id, never a credential — the pool keys stay in this process). bandModel is null
// when the pool has no enabled entry for the ceiling band (clamping unavailable there).
export function checkRun(db, cfg, rawSubject, { model = '', byok = false } = {}, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return { allowed: false, reason: 'no_subject', mode: 'blocked' };
  // hosted-stop1: BYOK is the only admission. A non-BYOK verdict is a
  // hard refusal for every subject (owner included) — no tier band, no
  // credits, no payg, no daily-cap bookkeeping can admit a platform run,
  // because there is no platform credential behind it any more.
  if (byok) return { allowed: true, mode: 'byok', subject };
  return {
    allowed: false, reason: 'ai_unavailable', mode: 'blocked', subject,
    band: bandForModel(model), maxBand: null, bandModel: null,
  };
}
export function recordRun(db, rawSubject, surface, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return 0;
  db.prepare(`INSERT INTO billing_runs_day (subject, day, surface, runs) VALUES (?,?,?,1)
    ON CONFLICT(subject, day, surface) DO UPDATE SET runs = runs + 1`)
    /* loopnight32: surface is a row key — an unbounded caller string
       minted unbounded billing_runs_day rows. */
    .run(subject, dayKey(new Date(safeNow(now))), String(surface || 'tg') /* loop117 */.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'tg');
  return runsTodayTotal(db, subject, now);
}

// Terminal settlement for one run, idempotent on runRef. Credits mode drains the balance
// first; a tail that outruns the balance is absorbed by the platform when payg is off (it is
// bounded by one run's cost and admission required a positive balance), or converted to payg
// debt at the round multiplier when payg is on. Payg mode accrues cost × multiplier as debt.
export function settleRun(db, cfg, rawSubject, { runRef, costUsd = 0, tokens = 0, model = '', byok = false, mode = '', payer = '', adapter = 'credits', externalRef = null, chainId = null, consumingAgent = null } = {}, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject || !runRef) return { ok: false, error: 'bad_settle' };
  /* loopnight32: JSON 1e999 parses to Infinity and landed in the
     ledger; runRef/model are stored strings and need caps. */
  const cost = Number.isFinite(Number(costUsd)) ? Math.min(1000000, Math.max(0, Number(costUsd))) : 0;
  runRef = String(runRef).slice(0, 256); model = String(model || '').slice(0, 200);
  const idem = `run:${subject}:${runRef}`;
  const seen = db.prepare('SELECT id FROM credit_ledger WHERE idempotency_key = ?').get(idem);
  if (seen) return { ok: true, duplicate: true, subject };
  /* loop117: BYOK settle wrote NO ledger row, so it was never
     idempotent — every repeat settle pass (terminal event +
     reconciliation + video-fee retry) returned ok/non-duplicate and
     settlePending re-recorded the run's slot tokens each time
     (usageToday inflated N×; since hosted-stop every run is BYOK).
     Book a zero row like the retired path: credits 0 AND cost_usd 0,
     so balance and chain/org cost sums are byte-identical, but the
     idempotency key now lands exactly once. */
  if (byok) {
    appendLedger(db, subject, { kind: 'run_charge', credits: 0, runRef, model, band: bandForModel(model), costUsd: 0, idempotencyKey: idem, payer, adapter, externalRef, chainId, consumingAgent });
    return { ok: true, mode: 'byok', charged: 0, subject };
  }
  // hosted-stop1: a non-BYOK settlement can only be an in-flight hosted
  // run from before the cutover (or a mislabelled caller). Record it at
  // zero — never drain frozen credits, never accrue payg debt.
  appendLedger(db, subject, { kind: 'run_charge', credits: 0, runRef, model, band: bandForModel(model), costUsd: cost, idempotencyKey: idem, payer, adapter, externalRef, chainId, consumingAgent });
  return { ok: true, mode: 'retired', charged: 0, subject };
  if (isOwnerSubject(cfg, subject)) {
    appendLedger(db, subject, { kind: 'run_charge', credits: 0, runRef, model, band: bandForModel(model), costUsd: cost, idempotencyKey: idem, payer, adapter, externalRef, chainId, consumingAgent });
    return { ok: true, mode: 'owner', charged: 0, subject };
  }
  const row = ensureSubscription(db, cfg, subject, now);
  const band = bandForModel(model);
  const baseCost = (Math.max(0, Number(tokens) || 0) / 100000) * CREDIT_USD;
  const rate = baseCost > 0 ? round4(cost / baseCost) : null;
  const creditsWorth = round4(cost / CREDIT_USD);
  const effectiveMode = mode || (balanceOf(db, subject) > 0 ? 'credits' : 'payg');
  if (effectiveMode === 'payg') {
    const mult = row.payg_multiplier ? Number(row.payg_multiplier) : paygMultiplierFor(db);
    const owed = round4(cost * mult);
    db.prepare('UPDATE subscriptions SET payg_owed_usd = payg_owed_usd + ?, updated_at = ? WHERE subject = ?').run(owed, now, subject);
    appendLedger(db, subject, { kind: 'payg_charge', credits: 0, runRef, model, band, multiplier: mult, costUsd: cost, paygUsd: owed, idempotencyKey: idem, payer, adapter, externalRef, chainId, consumingAgent });
    return { ok: true, mode: 'payg', charged: 0, paygUsd: owed, subject };
  }
  const bal = balanceOf(db, subject);
  const fromCredits = round4(Math.min(bal, creditsWorth));
  let paygUsd = 0;
  if (creditsWorth > fromCredits && row.payg_enabled) {
    const mult = row.payg_multiplier ? Number(row.payg_multiplier) : paygMultiplierFor(db);
    const tailCost = (creditsWorth - fromCredits) * CREDIT_USD;
    paygUsd = round4(tailCost * mult);
    db.prepare('UPDATE subscriptions SET payg_owed_usd = payg_owed_usd + ?, updated_at = ? WHERE subject = ?').run(paygUsd, now, subject);
  }
  appendLedger(db, subject, {
    kind: 'run_charge', credits: -fromCredits, runRef, model, band, multiplier: rate,
    costUsd: cost, paygUsd: paygUsd || null, idempotencyKey: idem, payer, adapter, externalRef, chainId, consumingAgent,
  });
  return { ok: true, mode: 'credits', charged: fromCredits, paygUsd, absorbed: round4(creditsWorth - fromCredits) > 0 && !paygUsd, subject };
}

// —— Settlement adapter face (design §2.3 seam; A2A+MCP P0) ——
// The single entry every settlement goes through when the caller names an adapter:
//   settleWithAdapter(db, cfg, subject, { runRef, costUsd, tokens, model, byok, mode,
//     payer, adapter, externalRef }) -> { ok, charged, adapter, externalRef?, ... }
// runRef is the idempotency key (settleRun already settles exactly once per runRef;
// every adapter implementation must preserve that). 'credits' is the only charging
// implementation (the existing credits/payg engine). 'record' is the bookkeeping-only
// stub the design's acceptance uses to prove the seam: it writes the ledger row with
// the usage and a zero charge, so swapping adapters never touches the protocol or
// run layers. The owner's payment idea, when it lands, becomes one more adapter here.
export function settleWithAdapter(db, cfg, rawSubject, { adapter = 'credits', ...rest } = {}, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject || !rest.runRef) return { ok: false, error: 'bad_settle' };
  if (adapter === 'credits') {
    const r = settleRun(db, cfg, subject, { ...rest, payer: rest.payer || subject, adapter: 'credits' }, now);
    return r.ok ? { ...r, adapter: 'credits', externalRef: rest.externalRef || null } : r;
  }
  if (adapter === 'record') {
    rest = { ...rest, runRef: String(rest.runRef).slice(0, 256) }; /* loop117: same cap as settleRun, else one run settles twice across adapters */
    const idem = `run:${subject}:${rest.runRef}`;
    const seen = db.prepare('SELECT id FROM credit_ledger WHERE idempotency_key = ?').get(idem);
    if (seen) return { ok: true, duplicate: true, charged: 0, adapter: 'record', subject };
    appendLedger(db, subject, {
      kind: 'run_charge', credits: 0, runRef: rest.runRef, model: rest.model || '',
      band: bandForModel(rest.model || ''), costUsd: Number.isFinite(Number(rest.costUsd)) ? Math.min(1000000, Math.max(0, Number(rest.costUsd))) : 0, /* loop117: Infinity cost */
      idempotencyKey: idem, payer: rest.payer || subject, adapter: 'record', externalRef: rest.externalRef || null,
      chainId: rest.chainId || null, consumingAgent: rest.consumingAgent || null,
    });
    return { ok: true, mode: 'record', charged: 0, adapter: 'record', externalRef: rest.externalRef || null, subject };
  }
  return { ok: false, error: 'unknown_adapter' };
}

// Apply a confirmed subscription payment: open/extend the paid cycle and top the current
// round up on an upgrade. Downgrades are recorded as pending (they take effect at cycle end
// and are charged then, never prepaid). Returns the resulting state.
export function applyPaidTier(db, cfg, rawSubject, newTier, { now = Date.now(), actor = 'billing' } = {}) {
  // hosted-stop1: no entitlement can be applied any more (late-payment
  // defence in depth behind sub-orders' confirm intercept).
  const subject = resolveSubject(db, rawSubject);
  if (subject) { audit(db, actor, 'hosted_stop_tier_refused', `${subject} ${newTier}`); return billingState(db, cfg, subject, now); }
  if (!subject || !TIERS[newTier]) return null;
  let row = ensureSubscription(db, cfg, subject, now);
  const cur = row.tier;
  if (tierRank(newTier) < tierRank(cur) && row.period_end && now < Number(row.period_end)) {
    db.prepare('UPDATE subscriptions SET pending_tier = ?, updated_at = ? WHERE subject = ?').run(newTier, now, subject);
    audit(db, actor, 'sub_downgrade_scheduled', `${subject} ${cur}->${newTier} at period end`);
    return billingState(db, cfg, subject, now);
  }
  const inActivePaid = row.period_end && now < Number(row.period_end) && cur !== 'free';
  const periodStart = inActivePaid ? Number(row.period_start) : now;
  const periodEnd = inActivePaid ? Number(row.period_end) : now + PERIOD_MS;
  db.prepare('UPDATE subscriptions SET tier = ?, period_start = ?, period_end = ?, pending_tier = NULL, updated_at = ? WHERE subject = ?')
    .run(newTier, periodStart, periodEnd, now, subject);
  row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  // In-round topup: the current round's grant grows to the new tier's round credits.
  const ri = roundInfo(row, now);
  if (row.last_round_key === ri.roundKey && row.last_round_tier !== newTier) {
    const granted = TIERS[row.last_round_tier]?.roundCredits ?? TIERS.free.roundCredits;
    const diff = TIERS[newTier].roundCredits - granted;
    if (diff > 0) {
      appendLedger(db, subject, { kind: 'topup', credits: diff, roundKey: ri.roundKey, idempotencyKey: `topup:${subject}:${ri.roundKey}:${newTier}` });
    }
    db.prepare('UPDATE subscriptions SET last_round_tier = ?, updated_at = ? WHERE subject = ?').run(newTier, now, subject);
  }
  audit(db, actor, 'sub_tier_applied', `${subject} ${cur}->${newTier} until ${new Date(periodEnd).toISOString().slice(0, 10)}`);
  return billingState(db, cfg, subject, now);
}

// Apply a Stars subscription renewal: Telegram re-charged the SAME tier for another
// 30-day cycle (the money landed through mark-paid on the original order). The cycle
// extends from the current period end — a renewal never shortens time already paid
// for; an already-lapsed cycle restarts at now and revives the tier. A scheduled
// downgrade stays scheduled for the NEW cycle end (the renewal paid the current
// tier's full price, and the downgrade is only ever charged when bought). The
// in-round top-up mirrors applyPaidTier: if the tier comes back mid-round after an
// expiry dip, the current round's grant grows to the tier's round credits.
export function applyRenewal(db, cfg, rawSubject, tier, { now = Date.now(), actor = 'billing' } = {}) {
  const subject = resolveSubject(db, rawSubject);
  if (subject) { audit(db, actor, 'hosted_stop_renewal_refused', `${subject} ${tier}`); return billingState(db, cfg, subject, now); }
  if (!subject || !TIERS[tier]) return null;
  // Read the raw row BEFORE ensureSubscription: its lazy expiry transition would
  // erase the lapsed paid tier this renewal is reviving.
  const raw = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  const prevEnd = raw?.period_end ? Number(raw.period_end) : null;
  const active = prevEnd !== null && prevEnd > now;
  const periodStart = active ? Number(raw.period_start) : now;
  const periodEnd = (active ? prevEnd : now) + PERIOD_MS;
  ensureSubscription(db, cfg, subject, now);
  db.prepare('UPDATE subscriptions SET tier = ?, period_start = ?, period_end = ?, updated_at = ? WHERE subject = ?')
    .run(tier, periodStart, periodEnd, now, subject);
  const row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  const ri = roundInfo(row, now);
  if (row.last_round_key === ri.roundKey && row.last_round_tier !== tier) {
    const granted = TIERS[row.last_round_tier]?.roundCredits ?? TIERS.free.roundCredits;
    const diff = TIERS[tier].roundCredits - granted;
    if (diff > 0) {
      appendLedger(db, subject, { kind: 'topup', credits: diff, roundKey: ri.roundKey, idempotencyKey: `topup:${subject}:${ri.roundKey}:${tier}` });
    }
    db.prepare('UPDATE subscriptions SET last_round_tier = ?, updated_at = ? WHERE subject = ?').run(tier, now, subject);
  }
  audit(db, actor, 'sub_renewed', `${subject} ${tier} until ${new Date(periodEnd).toISOString().slice(0, 10)}`);
  return billingState(db, cfg, subject, now);
}

// Refund rollback of a paid tier (golive batch, 2026-12-02 — the execution
// half behind sub-orders.js executeSubOrderRollback): take back ONE paid
// cycle and, when that ends the paid entitlement, claw back the unused part
// of the current round's paid grant. Symmetric with how purchases stack:
// every paid order holds one PERIOD_MS cycle (applyPaidTier opens it,
// applyRenewal adds one), so a refund removes one — floored at period_start
// so it can never eat time that predates the cycle. The clawback reverses
// only the paid-vs-free grant difference of the round the money landed in,
// bounded by the live balance (credits already spent are not chased below
// zero), keyed per round so two refunded orders in one round never claw
// the same grant twice. A scheduled downgrade this purchase recorded is
// cancelled with it (it was never charged separately). Returns null when
// the subject has no subscription row; the caller decides applicability.
export function rollbackPaidTier(db, cfg, rawSubject, { now = Date.now(), actor = 'billing:rollback', orderRef = '', orderTier = '' } = {}) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  ensureSubscription(db, cfg, subject, now);
  let row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  if (!row) return null;
  let periodCutMs = 0;
  let clearedPending = false;
  // Only the purchase that RECORDED a scheduled downgrade may cancel it:
  // applyPaidTier stores the bought (lower) tier in pending_tier, so the
  // refunded order's own tier matching pending_tier is the attribution.
  if (row.pending_tier && orderTier && row.pending_tier === orderTier) {
    db.prepare('UPDATE subscriptions SET pending_tier = NULL, updated_at = ? WHERE subject = ?').run(now, subject);
    clearedPending = true;
  }
  if (row.period_end && row.period_start && Number(row.period_end) > Number(row.period_start)) {
    const newEnd = Math.max(Number(row.period_start), Number(row.period_end) - PERIOD_MS);
    periodCutMs = Number(row.period_end) - newEnd;
    if (periodCutMs > 0) {
      db.prepare('UPDATE subscriptions SET period_end = ?, updated_at = ? WHERE subject = ?').run(newEnd, now, subject);
    }
  }
  // Let the lazy transitions settle the shortened period (tier drop +
  // period clearing ride the exact code path a natural expiry takes).
  ensureSubscription(db, cfg, subject, now);
  row = db.prepare('SELECT * FROM subscriptions WHERE subject = ?').get(subject);
  let clawedCredits = 0;
  const entitlementEnded = !row.period_end || Number(row.period_end) <= now;
  if (entitlementEnded && row.last_round_key && row.last_round_tier && row.last_round_tier !== 'free') {
    const ri = roundInfo(row, now);
    if (row.last_round_key === ri.roundKey) {
      const diff = (TIERS[row.last_round_tier]?.roundCredits ?? 0) - TIERS.free.roundCredits;
      const claw = Math.min(balanceOf(db, subject), Math.max(0, diff));
      const key = `clawback:${subject}:${ri.roundKey}`;
      const hasKey = Boolean(db.prepare('SELECT id FROM credit_ledger WHERE idempotency_key = ?').get(key));
      if (claw > 0 && !hasKey) {
        appendLedger(db, subject, { kind: 'clawback', credits: -claw, roundKey: ri.roundKey, idempotencyKey: key });
        clawedCredits = claw;
      }
      db.prepare('UPDATE subscriptions SET last_round_tier = ?, updated_at = ? WHERE subject = ?').run('free', now, subject);
    }
  }
  audit(db, actor, 'sub_tier_rolled_back', `${subject} order=${orderRef} periodCutMs=${periodCutMs} clawed=${clawedCredits} ended=${entitlementEnded} clearedPending=${clearedPending}`);
  return { periodCutMs, clawedCredits, entitlementEnded, clearedPending };
}

// Refund rollback of a payg-debt settlement: the debt a confirmed payg
// order had extinguished comes back onto the books (the money that paid
// it was returned, so the usage it covered is owed again).
export function restorePaygDebt(db, rawSubject, amountUsd, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  const row = db.prepare('SELECT payg_owed_usd FROM subscriptions WHERE subject = ?').get(subject);
  if (!row) return null;
  const amt = Number.isFinite(Number(amountUsd)) ? Math.min(1000000, Math.max(0, Number(amountUsd))) : 0; /* loop117: Infinity poisoned the debt forever */
  const owed = round4((Number.isFinite(Number(row.payg_owed_usd)) ? Number(row.payg_owed_usd) : 0) + amt);
  db.prepare('UPDATE subscriptions SET payg_owed_usd = ?, updated_at = ? WHERE subject = ?').run(owed, now, subject);
  return owed;
}

// The price a subject pays for targetTier right now: full price for a fresh cycle, the plain
// difference for an in-cycle upgrade, 0 for a scheduled downgrade (charged at cycle end).
export function priceForTierChange(db, cfg, rawSubject, targetTier, now = Date.now()) {
  return null; // hosted-stop1: tiers are not sold at any price
}
export function setPaygEnabled(db, rawSubject, enabled, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  ensureSubscription(db, {}, subject, now);
  db.prepare('UPDATE subscriptions SET payg_enabled = 0, updated_at = ? WHERE subject = ?').run(now, subject); // hosted-stop1: payg cannot be re-enabled
  return subject;
}

export function settlePaygDebt(db, rawSubject, amountUsd, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return null;
  const row = db.prepare('SELECT payg_owed_usd FROM subscriptions WHERE subject = ?').get(subject);
  if (!row) return null;
  const amt = Number.isFinite(Number(amountUsd)) ? Math.min(1000000, Math.max(0, Number(amountUsd))) : 0; /* loop117 */
  const left = Math.max(0, round4((Number.isFinite(Number(row.payg_owed_usd)) ? Number(row.payg_owed_usd) : 0) - amt));
  db.prepare('UPDATE subscriptions SET payg_owed_usd = ?, updated_at = ? WHERE subject = ?').run(left, now, subject);
  return left;
}

// —— Binding merge (owner ruling 2026-11-20 15:25) ——
// Merge a TG-only subject into a site subject, exactly once (the TG row becomes a tombstone
// pointing at the site subject; every later read/write resolves through it). Rules (build
// report §1.7, flagged for owner calibration): the higher ACTIVE tier wins; two active paid
// periods concatenate (remaining durations add); credit balances add but the merged balance
// is capped at the winning tier's per-round grant — the round burn cap is a hard platform
// invariant, and the cap also removes the farm-then-merge doubling of the free grant. The
// capped excess is written into the merge ledger note, never silently dropped. Daily run
// counts and payg debt add; payg enable is OR.
export function mergeSubjects(db, cfg, tgSubj, siteSubj, { now = Date.now(), actor = 'billing' } = {}) {
  tgSubj = canonSubjectKey(tgSubj); siteSubj = canonSubjectKey(siteSubj); /* loop117 */
  if (!tgSubj || !siteSubj || tgSubj === siteSubj) return { ok: false, error: 'bad_subjects' };
  const existing = db.prepare('SELECT merged_into FROM subscriptions WHERE subject = ?').get(tgSubj);
  /* loopnight32: already merged ELSEWHERE is not a duplicate of this
     merge — reporting ok let the caller believe the bind landed on
     the requested account. */
  if (existing?.merged_into) {
    return existing.merged_into === siteSubj
      ? { ok: true, duplicate: true, into: existing.merged_into }
      : { ok: false, error: 'already_merged', into: existing.merged_into };
  }
  const tgRow = ensureSubscription(db, cfg, tgSubj, now);
  const siteRow = ensureSubscription(db, cfg, siteSubj, now);
  if (tgRow.merged_into) return { ok: true, duplicate: true, into: tgRow.merged_into };

  // hosted-stop1: no tier survives a merge and frozen credits move in
  // full (no round-grant cap — there is no round any more).
  const winner = 'free';
  const mergedEnd = null;
  const mergedStart = null;

  const tgBal = balanceOf(db, tgSubj);
  const siteBal = balanceOf(db, siteSubj);
  const target = round4(siteBal + tgBal);
  const capped = round4(siteBal + tgBal - target);
  if (tgBal !== 0) {
    appendLedger(db, tgSubj, { kind: 'adjust', credits: -tgBal, idempotencyKey: `merge-out:${tgSubj}:${siteSubj}` });
  }
  const credit = round4(target - siteBal);
  if (credit !== 0) {
    appendLedger(db, siteSubj, { kind: 'adjust', credits: credit, idempotencyKey: `merge-in:${tgSubj}:${siteSubj}` });
  }
  // Daily counts and payg debt move over.
  /* loop117: ALL days move — only-today stranded the TG subject's
     run history (and any clock-skew future day) under the tombstone,
     where no resolved read could ever see it again. */
  const tgRuns = db.prepare('SELECT day, surface, runs FROM billing_runs_day WHERE subject = ?').all(tgSubj);
  for (const r of tgRuns) {
    db.prepare(`INSERT INTO billing_runs_day (subject, day, surface, runs) VALUES (?,?,?,?)
      ON CONFLICT(subject, day, surface) DO UPDATE SET runs = runs + excluded.runs`).run(siteSubj, r.day, r.surface, r.runs);
  }
  db.prepare('DELETE FROM billing_runs_day WHERE subject = ?').run(tgSubj);
  db.prepare(`UPDATE subscriptions SET tier = ?, period_start = ?, period_end = ?,
      pending_tier = ?, payg_enabled = MAX(payg_enabled, ?), payg_owed_usd = payg_owed_usd + ?, updated_at = ?
    WHERE subject = ?`)
    .run(winner, mergedStart, mergedEnd, siteRow.pending_tier || tgRow.pending_tier || null,
      0, Number(tgRow.payg_owed_usd) || 0, now, siteSubj);
  // Wallet expansion (T-175 W1, design section 9-2 — the merge red line): the
  // balance wallet moves with the merge, in full (real money is never round-capped
  // or expired). MUST run before the tombstone UPDATE below: afterwards every
  // wallet read on the TG subject resolves to the site subject and the TG-side
  // balance would be invisible to the move. Conservation is pinned by tests
  // (wallet.test.mjs): total balance across both subjects is unchanged.
  const walletMove = mergeWalletSubjects(db, tgSubj, siteSubj, { actor, now });
  // Points move with the merge too (T-202), under the same red line and
  // the same before-the-tombstone ordering (points reads resolve through
  // the same tombstone).
  const pointsMove = mergePointsSubjects(db, tgSubj, siteSubj, { actor, now });
  db.prepare('UPDATE subscriptions SET merged_into = ?, payg_owed_usd = 0, updated_at = ? WHERE subject = ?')
    .run(siteSubj, now, tgSubj);
  audit(db, actor, 'sub_merge', `${tgSubj} -> ${siteSubj} tier=${winner} moved=${tgBal} capped=${capped} walletMoved=${walletMove.movedCents} pointsMoved=${pointsMove.movedPoints}`);
  return { ok: true, into: siteSubj, tier: winner, movedCredits: tgBal, cappedCredits: capped, movedWalletCents: walletMove.movedCents, movedPoints: pointsMove.movedPoints };
}
