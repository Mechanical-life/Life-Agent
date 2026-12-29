// Balance wallet engine (T-175 W1 ledger core; design:
// goals/bot-work-site-group/hidden_files/conversational-wallet-design-2026-12-01.md).
//
// The wallet holds the user's REAL money, strictly apart from credit_ledger (platform-
// granted quota that expires per round): two books, never mixed, never convertible —
// credits never cash out into balance, balance never buys credits directly (it buys the
// subscription product through sub_orders, whose entitlement path then grants credits).
//
// Closed by design (owner ruling 2026-12-01 23:33): money only comes IN (Stars /
// NOWPayments top-ups; Waffo is subscription-direct-sale only and NEVER tops up the
// wallet) and is only spent by the same subject on this platform's own goods. No
// transfers, no withdrawals. Balances are INTEGER CENTS (USD), permanent, and no
// deduction may take a balance below zero (the single exception is an HQ `adjust`
// row, which must carry actor + note).
//
// This module is the ONLY writer of wallet_accounts / wallet_ledger. Every money
// movement requires an idempotency key and lands exactly once (UNIQUE key + a
// read-back inside one IMMEDIATE transaction — the credit_ledger discipline).
// W1 scope: ledger core only. The sub_orders wiring (kind='wallet_topup' landing in
// confirmSubOrder, channel='balance' spends) is W2 — the primitives below take
// ref_type/ref_id so that wiring needs no engine change.
import { audit } from './db.js';

export const WALLET_TOPUP_KINDS = ['topup_stars', 'topup_crypto', 'topup_fiat'];
export const WALLET_SPEND_KINDS = ['spend_plugin', 'spend_shop', 'gift_spend']; // hosted-stop1: spend_subscribe/spend_payg retired
export const WALLET_KINDS = [...WALLET_TOPUP_KINDS, ...WALLET_SPEND_KINDS, 'refund_return', 'adjust'];
export const WALLET_STATUSES = ['active', 'no_spend', 'frozen'];

// Owner-approved defaults (design section 4.6, ruled 2026-12-01 23:37): single top-up
// cap $500, daily top-up cap $1,000, single balance-payment cap $200.
export const WALLET_TOPUP_SINGLE_CAP_CENTS = 50000;
export const WALLET_TOPUP_DAILY_CAP_CENTS = 100000;
export const WALLET_SPEND_SINGLE_CAP_CENTS = 20000;

// Per-leg top-up FLOORS for custom amounts (owner ruling 2026-12-04, T-219: custom
// amounts join the fixed presets). A floor never sits below the leg's real minimum
// tradable amount:
//  - stars: a Telegram Stars invoice settles at >= 1 Star; at 50 Stars/USD the real
//    minimum is $0.02. The floor is $1.00 — far above the leg minimum, dust stays out.
//  - crypto (NOWPayments): minimums are per-coin and dynamic (official help center:
//    most pairs ~$3-5, low-fee coins ~$1-2; the hosted invoice page enforces the
//    chosen coin's minimum at payment time). The floor is $5.00 — the top of the
//    documented typical band and the long-standing lowest preset.
export const WALLET_TOPUP_MIN_CENTS = { stars: 100, crypto: 500 };
export const walletTopupMinCents = (channel) => (Object.prototype.hasOwnProperty.call(WALLET_TOPUP_MIN_CENTS, channel) ? WALLET_TOPUP_MIN_CENTS[channel] : null); /* loopnight32: 'constructor' channel */

// USD (REAL, as order tables carry it) -> integer cents. The rounding rule is pinned
// here and in tests: round-half-up via Math.round on the cent value.
export function usdToCents(usd) {
  const n = Number(usd);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return Number.isSafeInteger(cents) ? cents : null; /* loopnight32 */
}
export const centsToUsd = (cents) => Number(cents || 0) / 100;

// Same tombstone rule as billing.resolveSubject (subscriptions.merged_into), read
// directly so this module stays import-cycle-free (billing.js imports the merge
// helper below). Every public entry point resolves the subject first, so a merged
// TG subject's wallet reads/writes land on the surviving site subject.
export function resolveWalletSubject(db, subject) {
  /* loop111: a non-string subject (number/object from a dirty
     caller) bound against the TEXT column never matched its own
     account row and threw on .status — refuse as bad_subject. */
  if (!subject || typeof subject !== 'string') return null;
  /* loop111: follow the tombstone chain like billing.resolveSubject
     (loopnight32 fixed billing only) — a single hop landed top-ups on
     an intermediate tombstone whenever merges chained (A->B->C: money
     sat on B, invisible to C). Bounded + cycle-safe, same shape. */
  let cur = subject;
  for (let i = 0; i < 8; i++) {
    const row = db.prepare('SELECT merged_into FROM subscriptions WHERE subject = ?').get(cur);
    const next = row?.merged_into;
    if (!next || next === cur) return cur;
    cur = next;
  }
  return cur;
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw e;
  }
}

const isIntCents = (n) => Number.isInteger(n) && Math.abs(n) <= 100000000; /* loopnight32: $1M sanity bound, no unsafe-integer ledger rows */
/* loopnight32: an idempotency key that already landed for a DIFFERENT
   subject/kind/amount is a conflict, not a duplicate success — the
   old read-back reported ok while this movement never landed. */
const priorConflict = (prior, s, kind, signedCents, refType = '', refId = '') => Boolean(prior)
  && (prior.subject !== s || prior.kind !== kind || Number(prior.amount_cents) !== signedCents
    /* loop111: same key + same amount but a DIFFERENT ref (another
       order) reported duplicate success while that order was never
       paid. A named ref must match the landed row's ref. */
    || (String(refId ?? '') !== '' && (String(prior.ref_type || '') !== String(refType || '')
      || String(prior.ref_id || '') !== String(refId))));

export function ensureWalletAccount(db, subject, now = Date.now()) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return null;
  db.prepare(`INSERT OR IGNORE INTO wallet_accounts (subject, status, payg_autosettle, created_at, updated_at)
    VALUES (?, 'active', 1, ?, ?)`).run(s, now, now);
  return db.prepare('SELECT * FROM wallet_accounts WHERE subject = ?').get(s);
}

export function walletBalance(db, subject) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return 0;
  const r = db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS b FROM wallet_ledger WHERE subject = ?').get(s);
  return Number(r.b) || 0;
}

export function walletState(db, subject, now = Date.now()) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return null;
  const account = ensureWalletAccount(db, s, now);
  return {
    subject: s,
    status: account.status,
    paygAutosettle: !!account.payg_autosettle,
    flagged: !!account.flagged,
    flagNote: account.flag_note || '',
    balanceCents: walletBalance(db, s),
    account,
  };
}

function ledgerRowByKey(db, key) {
  if (!key) return null;
  return db.prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ?').get(key) || null;
}

// The single append path. Caller must already be inside tx(). Returns the inserted
// row (or the pre-existing row when the idempotency key already landed).
function appendWalletRow(db, s, { kind, amountCents, refType = '', refId = '', idempotencyKey, actor = '', note = '', now }) {
  const existing = ledgerRowByKey(db, idempotencyKey);
  if (existing) {
    if (priorConflict(existing, s, kind, amountCents, refType, refId)) throw new Error('idempotency_conflict');
    return { row: existing, duplicate: true };
  }
  const bal = walletBalance(db, s) + amountCents;
  const info = db.prepare(`INSERT INTO wallet_ledger (subject, kind, amount_cents, balance_after_cents, ref_type, ref_id, idempotency_key, actor, note, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(s, kind, amountCents, bal, refType, String(refId ?? ''), idempotencyKey, actor, note, now);
  db.prepare('UPDATE wallet_accounts SET updated_at = ? WHERE subject = ?').run(now, s);
  return { row: db.prepare('SELECT * FROM wallet_ledger WHERE id = ?').get(info.lastInsertRowid), duplicate: false };
}

function dayStartUtc(now) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function topupSumSince(db, s, since) {
  const r = db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS b FROM wallet_ledger
    WHERE subject = ? AND kind IN ('topup_stars','topup_crypto','topup_fiat') AND created_at >= ?`).get(s, since);
  return Number(r.b) || 0;
}

// Create-time cap pre-check (design 4.6: over-cap top-ups are refused when the
// order is CREATED, not after the money moved). Mirrors the landing checks in
// walletTopup below — single $500, daily $1,000 over LANDED top-ups (UTC day);
// the landing re-check stays authoritative for races between the two.
export function walletTopupCapCheck(db, subject, amountCents, now = Date.now()) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!isIntCents(amountCents) || amountCents <= 0) return { ok: false, error: 'bad_amount' };
  if (amountCents > WALLET_TOPUP_SINGLE_CAP_CENTS) return { ok: false, error: 'topup_over_single_cap' };
  if (topupSumSince(db, s, dayStartUtc(now)) + amountCents > WALLET_TOPUP_DAILY_CAP_CENTS) {
    return { ok: false, error: 'topup_over_daily_cap' };
  }
  return { ok: true };
}

// Full create-time amount gate for one top-up leg (T-219): the leg floor
// (WALLET_TOPUP_MIN_CENTS) first, then the shared caps. Every surface that
// creates a top-up order (wallet page, /wallet drawer, #wallet drafts) runs
// through this via createWalletTopupOrder / the draft mint, so the bounds
// are identical everywhere and the server stays the authority.
export function walletTopupAmountCheck(db, subject, channel, amountCents, now = Date.now()) {
  const min = walletTopupMinCents(channel);
  if (min === null) return { ok: false, error: 'bad_channel' };
  if (isIntCents(amountCents) && amountCents > 0 && amountCents < min) {
    return { ok: false, error: 'topup_below_min', minCents: min };
  }
  return walletTopupCapCheck(db, subject, amountCents, now);
}

// Top-up landing (the inbound leg). kind must name the channel leg (topup_stars /
// topup_crypto / topup_fiat-reserved). Caps: single $500, daily $1,000 (UTC day).
// A fully frozen account takes nothing in; 'no_spend' still takes top-ups (in-only).
export function walletTopup(db, { subject, amountCents, kind, refType = '', refId = '', idempotencyKey, actor = '', note = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!WALLET_TOPUP_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' };
  if (!isIntCents(amountCents) || amountCents <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, kind, amountCents, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balanceCents: walletBalance(db, s) };
    const account = ensureWalletAccount(db, s, now);
    if (account.status === 'frozen') return { ok: false, error: 'wallet_frozen' };
    if (amountCents > WALLET_TOPUP_SINGLE_CAP_CENTS) return { ok: false, error: 'topup_over_single_cap' };
    if (topupSumSince(db, s, dayStartUtc(now)) + amountCents > WALLET_TOPUP_DAILY_CAP_CENTS) {
      return { ok: false, error: 'topup_over_daily_cap' };
    }
    const { row } = appendWalletRow(db, s, { kind, amountCents, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balanceCents: walletBalance(db, s) };
  });
}

// Spend (the outbound leg): order payments only. Balance may never go negative;
// a frozen / no-spend account spends nothing; single-payment cap $200 unless the
// caller is an internal settler passing allowOverCap (payg debt settlement batches).
export function walletSpend(db, { subject, amountCents, kind, refType = '', refId = '', idempotencyKey, actor = '', note = '', allowOverCap = false, now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!WALLET_SPEND_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' };
  if (!isIntCents(amountCents) || amountCents <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, kind, -amountCents, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balanceCents: walletBalance(db, s) };
    const account = ensureWalletAccount(db, s, now);
    if (account.status !== 'active') return { ok: false, error: 'wallet_frozen' };
    if (!allowOverCap && amountCents > WALLET_SPEND_SINGLE_CAP_CENTS) return { ok: false, error: 'spend_over_single_cap' };
    if (walletBalance(db, s) < amountCents) return { ok: false, error: 'insufficient_balance' };
    const { row } = appendWalletRow(db, s, { kind, amountCents: -amountCents, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balanceCents: walletBalance(db, s) };
  });
}

// Refund back onto the balance (consumption-side refunds return to the leg that
// paid — balance-paid orders refund here, never to cash; design section 5).
export function walletRefund(db, { subject, amountCents, refType = '', refId = '', idempotencyKey, actor = '', note = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!isIntCents(amountCents) || amountCents <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, 'refund_return', amountCents, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balanceCents: walletBalance(db, s) };
    const account = ensureWalletAccount(db, s, now);
    if (account.status === 'frozen') return { ok: false, error: 'wallet_frozen' };
    const { row } = appendWalletRow(db, s, { kind: 'refund_return', amountCents, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balanceCents: walletBalance(db, s) };
  });
}

// Chargeback / channel-refund clawback of ONE earlier top-up (design section 5):
// write a refund_return negative for whatever of that top-up is still unspent
// (floor: balance 0, never negative). Any shortfall flags the account and freezes
// it for HQ adjudication — the platform never invents the difference.
export function walletReverseTopup(db, { subject, topupLedgerId = null, topupIdempotencyKey = '', actor = '', note = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  return tx(db, () => {
    const orig = topupLedgerId
      ? db.prepare('SELECT * FROM wallet_ledger WHERE id = ? AND subject = ?').get(Number(topupLedgerId), s)
      : db.prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ? AND subject = ?').get(String(topupIdempotencyKey || ''), s);
    if (!orig || !WALLET_TOPUP_KINDS.includes(orig.kind) || Number(orig.amount_cents) <= 0) {
      return { ok: false, error: 'topup_not_found' };
    }
    const reverseKey = `reverse:${orig.idempotency_key || `id:${orig.id}`}`;
    const already = db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS b FROM wallet_ledger
      WHERE subject = ? AND kind = 'refund_return' AND ref_type = 'wallet_ledger' AND ref_id = ?`).get(s, String(orig.id));
    const prior = ledgerRowByKey(db, reverseKey);
    if (prior) {
      /* loopnight32: duplicate must report the SAME shortfall — the
         old 0 hid an unclawed remainder from the retrying caller. */
      const shortfallCents = Math.max(0, Number(orig.amount_cents) + Number(already.b || 0));
      return { ok: true, duplicate: true, row: prior, clawedCents: -Number(prior.amount_cents), shortfallCents, balanceCents: walletBalance(db, s) };
    }
    ensureWalletAccount(db, s, now);
    const remaining = Number(orig.amount_cents) + Number(already.b || 0);
    if (remaining <= 0) return { ok: false, error: 'already_reversed' };
    /* loopnight32: negative balance (HQ adjust) made claw negative
       and the append CREATED money (+|claw| refund_return). */
    const claw = Math.max(0, Math.min(walletBalance(db, s), remaining));
    /* loop111: a zero claw wrote a 0-cent row under the reverse key,
       so a retry after HQ unfreeze + new money read its own 0 back as
       duplicate and never clawed the shortfall (pointsReverseGrant
       already skips the row). No row until money actually moves. */
    let row = null;
    if (claw > 0) {
      ({ row } = appendWalletRow(db, s, {
        kind: 'refund_return', amountCents: -claw, refType: 'wallet_ledger', refId: String(orig.id),
        idempotencyKey: reverseKey, actor, note: note || `topup reversal of ledger #${orig.id}`, now,
      }));
    }
    const shortfall = remaining - claw;
    if (shortfall > 0) {
      db.prepare(`UPDATE wallet_accounts SET flagged = 1, flag_note = ?, status = CASE WHEN status = 'active' THEN 'frozen' ELSE status END, updated_at = ? WHERE subject = ?`)
        .run(`topup reversal shortfall ${shortfall} cents on ledger #${orig.id}`, now, s);
    }
    audit(db, actor || 'wallet', 'wallet_topup_reversed', `${s} ledger#${orig.id} clawed=${claw} shortfall=${shortfall}`);
    return { ok: true, row, clawedCents: claw, shortfallCents: shortfall, balanceCents: walletBalance(db, s) };
  });
}

// HQ manual adjustment: the ONLY movement allowed to take a balance below zero,
// and only with an actor and a written reason (design sections 1.2 / 5).
export function walletAdjust(db, { subject, amountCents, actor = '', note = '', idempotencyKey, now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!isIntCents(amountCents) || amountCents === 0) return { ok: false, error: 'bad_amount' };
  if (!actor || !note) return { ok: false, error: 'actor_and_note_required' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, 'adjust', amountCents, 'hq', '') ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balanceCents: walletBalance(db, s) };
    ensureWalletAccount(db, s, now);
    const { row } = appendWalletRow(db, s, { kind: 'adjust', amountCents, refType: 'hq', refId: '', idempotencyKey, actor, note, now });
    audit(db, actor, 'wallet_adjust', `${s} ${amountCents > 0 ? '+' : ''}${amountCents}c: ${note}`);
    return { ok: true, row, balanceCents: walletBalance(db, s) };
  });
}

// Freeze / unfreeze / spend-freeze. Status moves are account state, not ledger
// rows (design 1.2); every move is audited.
export function walletSetStatus(db, subject, status, { actor = '', note = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!WALLET_STATUSES.includes(status)) return { ok: false, error: 'bad_status' };
  const account = ensureWalletAccount(db, s, now);
  if (account.status !== status) {
    db.prepare('UPDATE wallet_accounts SET status = ?, updated_at = ? WHERE subject = ?').run(status, now, s);
    audit(db, actor || 'wallet', 'wallet_status', `${s} ${account.status} -> ${status}${note ? `: ${note}` : ''}`);
  }
  return { ok: true, account: db.prepare('SELECT * FROM wallet_accounts WHERE subject = ?').get(s) };
}

export function walletSetAutosettle(db, subject, enabled, { actor = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  ensureWalletAccount(db, s, now);
  db.prepare('UPDATE wallet_accounts SET payg_autosettle = ?, updated_at = ? WHERE subject = ?').run(enabled ? 1 : 0, now, s);
  if (actor) audit(db, actor, 'wallet_autosettle', `${s} payg_autosettle=${enabled ? 1 : 0}`);
  return { ok: true };
}

// Anomaly intake (design 2.2: a NOWPayments top-up whose finished amount does not
// match the order face value must NOT auto-land — it flags the account for HQ).
// W1 provides the flag + audit hook; the IPN wiring calls it from W2.
export function walletNoteAnomaly(db, subject, kind, detail = '', { actor = 'wallet', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  ensureWalletAccount(db, s, now);
  db.prepare('UPDATE wallet_accounts SET flagged = 1, flag_note = ?, updated_at = ? WHERE subject = ?')
    .run(`${kind}: ${detail}`.slice(0, 500), now, s);
  audit(db, actor, 'wallet_anomaly', `${s} ${kind} ${detail}`.slice(0, 500));
  return { ok: true };
}

export function walletClearFlag(db, subject, { actor = '', now = Date.now() } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  ensureWalletAccount(db, s, now);
  db.prepare("UPDATE wallet_accounts SET flagged = 0, flag_note = '', updated_at = ? WHERE subject = ?").run(now, s);
  if (actor) audit(db, actor, 'wallet_flag_cleared', s);
  return { ok: true };
}

export function walletLedgerList(db, subject, { limit = 50 } = {}) {
  const s = resolveWalletSubject(db, subject);
  if (!s) return [];
  return db.prepare('SELECT * FROM wallet_ledger WHERE subject = ? ORDER BY id DESC LIMIT ?').all(s, Math.max(1, Math.min(500, Math.floor(Number(limit)) || 50)) /* loopnight13 floor */);
}

export function walletRecentLedger(db, { limit = 50 } = {}) {
  return db.prepare('SELECT * FROM wallet_ledger ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(500, Math.floor(Number(limit)) || 50)) /* loopnight13 floor */);
}

export function walletAccountsList(db) {
  const rows = db.prepare('SELECT * FROM wallet_accounts ORDER BY updated_at DESC').all();
  return rows.map((a) => ({ ...a, balance_cents: walletBalance(db, a.subject) }));
}

// Read-only reconciliation (design 2.4): per-subject balance_after chain integrity
// plus platform totals — wallet liability (sum of balances) vs top-ups minus
// spends. Never writes; a non-zero discrepancy is for HQ eyes, not auto-repair.
export function walletReconcile(db) {
  const subjects = db.prepare('SELECT DISTINCT subject FROM wallet_ledger').all().map((r) => r.subject);
  const discrepancies = [];
  let totalBalanceCents = 0;
  let totalTopupCents = 0;
  let totalSpendCents = 0;
  for (const s of subjects) {
    const rows = db.prepare('SELECT * FROM wallet_ledger WHERE subject = ? ORDER BY id').all(s);
    let running = 0;
    for (const r of rows) {
      running += Number(r.amount_cents);
      if (Number(r.balance_after_cents) !== running) {
        discrepancies.push({ subject: s, ledgerId: r.id, expected: running, found: Number(r.balance_after_cents) });
      }
      if (WALLET_TOPUP_KINDS.includes(r.kind)) totalTopupCents += Number(r.amount_cents);
      if (WALLET_SPEND_KINDS.includes(r.kind)) totalSpendCents += -Number(r.amount_cents);
    }
    totalBalanceCents += running;
  }
  return {
    ok: discrepancies.length === 0,
    subjects: subjects.length,
    totalBalanceCents,
    totalTopupCents,
    totalSpendCents,
    discrepancies,
  };
}

// Subject-merge expansion (design section 9-2 — the batch's red line): when a TG
// subject merges into a site subject, the wallet moves WITH it. Unlike credits
// (round-capped quota), balance is real money and moves in full — no cap, no
// expiry. The move is two ledger rows (adjust out / adjust in, idempotency-keyed
// on the subject pair) so the append-only history stays complete on both sides;
// account settings merge conservatively (autosettle = OR, freeze = most
// restrictive wins, flag = OR) and the TG account row is then removed (its
// balance is zero and every read resolves through the merge tombstone anyway).
// Conservation is pinned by tests: sum of balances before == after, always.
export function mergeWalletSubjects(db, tgSubj, siteSubj, { actor = 'billing', now = Date.now() } = {}) {
  if (!tgSubj || !siteSubj || tgSubj === siteSubj) return { movedCents: 0 };
  return tx(db, () => {
    /* loop111: the receiving end may itself be a tombstone (site:1
       already merged into site:2) — appending to the raw subject
       stranded the money where no resolved read could see it. Land
       on the resolved subject; the TG side is read RAW (its own
       ledger), never through a tombstone. */
    const site = resolveWalletSubject(db, siteSubj);
    if (!site || site === tgSubj) return { movedCents: 0 };
    const tgBal = Number(db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS b FROM wallet_ledger WHERE subject = ?').get(tgSubj).b) || 0;
    if (tgBal !== 0) {
      ensureWalletAccount(db, tgSubj, now);
      ensureWalletAccount(db, site, now);
      appendWalletRow(db, tgSubj, {
        kind: 'adjust', amountCents: -tgBal, refType: 'merge', refId: site,
        idempotencyKey: `wallet-merge-out:${tgSubj}:${siteSubj}`, actor, note: `merge into ${site}`, now,
      });
      appendWalletRow(db, site, {
        kind: 'adjust', amountCents: tgBal, refType: 'merge', refId: tgSubj,
        idempotencyKey: `wallet-merge-in:${tgSubj}:${siteSubj}`, actor, note: `merge from ${tgSubj}`, now,
      });
    }
    const tgAcct = db.prepare('SELECT * FROM wallet_accounts WHERE subject = ?').get(tgSubj);
    if (tgAcct) {
      const siteAcct = ensureWalletAccount(db, site, now);
      const rank = { active: 0, no_spend: 1, frozen: 2 };
      const status = rank[tgAcct.status] > rank[siteAcct.status] ? tgAcct.status : siteAcct.status;
      const flagNote = [siteAcct.flag_note, tgAcct.flag_note].filter(Boolean).join('; ');
      db.prepare(`UPDATE wallet_accounts SET payg_autosettle = MAX(payg_autosettle, ?), status = ?,
          flagged = MAX(flagged, ?), flag_note = ?, updated_at = ? WHERE subject = ?`)
        .run(tgAcct.payg_autosettle ? 1 : 0, status, tgAcct.flagged ? 1 : 0, flagNote, now, site);
      db.prepare('DELETE FROM wallet_accounts WHERE subject = ?').run(tgSubj);
    }
    return { movedCents: tgBal };
  });
}
