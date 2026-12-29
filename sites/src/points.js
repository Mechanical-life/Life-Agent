// Points engine (T-202; design: goals/bot-work-site-group/hidden_files/
// points-pack-design-2026-12-03.md).
//
// Points are the platform's own-service usage-meter unit, sold as
// one-time packs through sub_orders (kind='points_pack'). They are NOT
// money and NOT the cash wallet: non-transferable, non-withdrawable,
// never redeemable for cash, and spendable ONLY on this platform's own
// services — pay-as-you-go settlement, subscription purchases and
// official-plugin purchases. The store's third-party goods can never be
// bought with points BY CONSTRUCTION: src/shop.js never imports this
// module and its balance payment reads the cash book only.
//
// Unit: 1 point = $0.01 of own-service purchasing power (integer points,
// 1:1 with USD cents so pack pricing, split spends and refund clawbacks
// are exact — no conversion loss anywhere). Points never expire.
//
// This module is the ONLY writer of points_accounts / points_ledger and
// mirrors src/wallet.js discipline throughout: append-only ledger,
// balance = SUM(amount_points) with a per-row balance_after snapshot,
// every movement idempotency-keyed and landing exactly once inside one
// IMMEDIATE transaction, balances never negative (the single exception
// is an HQ `adjust` row, which must carry actor + note).
import { audit } from './db.js';

export const POINTS_GRANT_KINDS = ['grant_pack'];
export const POINTS_SPEND_KINDS = ['spend_plugin']; // hosted-stop1: spend_subscribe/spend_payg retired with hosted plans
export const POINTS_KINDS = [...POINTS_GRANT_KINDS, ...POINTS_SPEND_KINDS, 'refund_return', 'grant_reversal', 'adjust'];
export const POINTS_STATUSES = ['active', 'no_spend', 'frozen'];

// Same single-payment cap as the cash wallet, in points ($200): normal
// own-service prices (tiers <= $55, plugins <= $2.99) never reach it —
// it exists as a damage bound, with allowOverCap for internal settlers.
export const POINTS_SPEND_SINGLE_CAP = 20000;

// Same tombstone rule as wallet.resolveWalletSubject (subscriptions.
// merged_into), read directly so this module stays import-cycle-free.
export function resolvePointsSubject(db, subject) {
  /* loop111: a non-string subject (number/object from a dirty
     caller) bound against the TEXT column never matched its own
     account row and threw on .status — refuse as bad_subject. */
  if (!subject || typeof subject !== 'string') return null;
  /* loop111: chain-follow like billing/wallet — a single hop stranded
     points on an intermediate tombstone when merges chained. */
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

const isIntPoints = (n) => Number.isInteger(n) && Math.abs(n) <= 100000000; /* loopnight32 */
/* loopnight32: idempotency conflict, wallet.js twin. */
const priorConflict = (prior, s, kind, signedPoints, refType = '', refId = '') => Boolean(prior)
  && (prior.subject !== s || prior.kind !== kind || Number(prior.amount_points) !== signedPoints
    /* loop111: named-ref mismatch is a conflict, not a duplicate (wallet twin). */
    || (String(refId ?? '') !== '' && (String(prior.ref_type || '') !== String(refType || '')
      || String(prior.ref_id || '') !== String(refId))));

export function ensurePointsAccount(db, subject, now = Date.now()) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return null;
  db.prepare(`INSERT OR IGNORE INTO points_accounts (subject, status, created_at, updated_at)
    VALUES (?, 'active', ?, ?)`).run(s, now, now);
  return db.prepare('SELECT * FROM points_accounts WHERE subject = ?').get(s);
}

export function pointsBalance(db, subject) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return 0;
  const r = db.prepare('SELECT COALESCE(SUM(amount_points), 0) AS b FROM points_ledger WHERE subject = ?').get(s);
  return Number(r.b) || 0;
}

export function pointsState(db, subject, now = Date.now()) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return null;
  const account = ensurePointsAccount(db, s, now);
  return {
    subject: s,
    status: account.status,
    flagged: !!account.flagged,
    flagNote: account.flag_note || '',
    balancePoints: pointsBalance(db, s),
    account,
  };
}

function ledgerRowByKey(db, key) {
  if (!key) return null;
  return db.prepare('SELECT * FROM points_ledger WHERE idempotency_key = ?').get(key) || null;
}

// The single append path. Caller must already be inside tx(). Returns
// the inserted row (or the pre-existing row when the key already landed).
function appendPointsRow(db, s, { kind, amountPoints, refType = '', refId = '', idempotencyKey, actor = '', note = '', now }) {
  const existing = ledgerRowByKey(db, idempotencyKey);
  if (existing) {
    if (priorConflict(existing, s, kind, amountPoints, refType, refId)) throw new Error('idempotency_conflict');
    return { row: existing, duplicate: true };
  }
  const bal = pointsBalance(db, s) + amountPoints;
  const info = db.prepare(`INSERT INTO points_ledger (subject, kind, amount_points, balance_after_points, ref_type, ref_id, idempotency_key, actor, note, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(s, kind, amountPoints, bal, refType, String(refId ?? ''), idempotencyKey, actor, note, now);
  db.prepare('UPDATE points_accounts SET updated_at = ? WHERE subject = ?').run(now, s);
  return { row: db.prepare('SELECT * FROM points_ledger WHERE id = ?').get(info.lastInsertRowid), duplicate: false };
}

// Pack grant landing (the inbound leg — the ONLY way points are born,
// via a confirmed points_pack order). A fully frozen account takes
// nothing in; 'no_spend' still takes grants (in-only), mirroring the
// cash wallet's top-up rule.
export function pointsGrant(db, { subject, amountPoints, kind = 'grant_pack', refType = '', refId = '', idempotencyKey, actor = '', note = '', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!POINTS_GRANT_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' };
  if (!isIntPoints(amountPoints) || amountPoints <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, kind, amountPoints, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balancePoints: pointsBalance(db, s) };
    const account = ensurePointsAccount(db, s, now);
    if (account.status === 'frozen') return { ok: false, error: 'points_frozen' };
    const { row } = appendPointsRow(db, s, { kind, amountPoints, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balancePoints: pointsBalance(db, s) };
  });
}

// Spend (own services only — the kind whitelist IS the whitelist of
// spendable surfaces). Balance may never go negative; a frozen /
// no-spend account spends nothing; single-payment cap unless the caller
// is an internal settler passing allowOverCap.
export function pointsSpend(db, { subject, amountPoints, kind, refType = '', refId = '', idempotencyKey, actor = '', note = '', allowOverCap = false, now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!POINTS_SPEND_KINDS.includes(kind)) return { ok: false, error: 'bad_kind' };
  if (!isIntPoints(amountPoints) || amountPoints <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, kind, -amountPoints, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balancePoints: pointsBalance(db, s) };
    const account = ensurePointsAccount(db, s, now);
    if (account.status !== 'active') return { ok: false, error: 'points_frozen' };
    if (!allowOverCap && amountPoints > POINTS_SPEND_SINGLE_CAP) return { ok: false, error: 'spend_over_single_cap' };
    if (pointsBalance(db, s) < amountPoints) return { ok: false, error: 'insufficient_points' };
    const { row } = appendPointsRow(db, s, { kind, amountPoints: -amountPoints, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balancePoints: pointsBalance(db, s) };
  });
}

// Return points to the book (a spend reversal — the confirm gate refused
// after the spend landed, or a settled charge is undone). Lands even on
// a no_spend account (it is a return, not a new grant); a fully frozen
// account refuses, mirroring walletRefund.
export function pointsRefund(db, { subject, amountPoints, refType = '', refId = '', idempotencyKey, actor = '', note = '', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!isIntPoints(amountPoints) || amountPoints <= 0) return { ok: false, error: 'bad_amount' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, 'refund_return', amountPoints, refType, refId) ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balancePoints: pointsBalance(db, s) };
    const account = ensurePointsAccount(db, s, now);
    if (account.status === 'frozen') return { ok: false, error: 'points_frozen' };
    const { row } = appendPointsRow(db, s, { kind: 'refund_return', amountPoints, refType, refId, idempotencyKey, actor, note, now });
    return { ok: true, row, balancePoints: pointsBalance(db, s) };
  });
}

// Refund/chargeback clawback of ONE earlier pack grant (design section
// 5): reverses whatever of that grant is still unspent (floor: balance
// 0, never negative) and reports the shortfall — the caller (the sub-
// order rollback executor) DEFERS to HQ when a shortfall exists,
// because part of the pack was already consumed as services. Mirrors
// walletReverseTopup's arithmetic; differs in the consequence, which
// the caller owns.
export function pointsReverseGrant(db, { subject, grantIdempotencyKey = '', actor = '', note = '', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  return tx(db, () => {
    const orig = db.prepare('SELECT * FROM points_ledger WHERE idempotency_key = ? AND subject = ?').get(String(grantIdempotencyKey || ''), s);
    if (!orig || !POINTS_GRANT_KINDS.includes(orig.kind) || Number(orig.amount_points) <= 0) {
      return { ok: false, error: 'grant_not_found' };
    }
    const reverseKey = `reverse:${orig.idempotency_key || `id:${orig.id}`}`;
    const already = db.prepare(`SELECT COALESCE(SUM(amount_points), 0) AS b FROM points_ledger
      WHERE subject = ? AND kind = 'grant_reversal' AND ref_type = 'points_ledger' AND ref_id = ?`).get(s, String(orig.id));
    const prior = ledgerRowByKey(db, reverseKey);
    if (prior) {
      /* loopnight32: same shortfall on duplicate (wallet twin) — the
         rollback deferral decision rides on this number. */
      const shortfallPoints = Math.max(0, Number(orig.amount_points) + Number(already.b || 0));
      return { ok: true, duplicate: true, row: prior, clawedPoints: -Number(prior.amount_points), shortfallPoints, balancePoints: pointsBalance(db, s) };
    }
    ensurePointsAccount(db, s, now);
    const remaining = Number(orig.amount_points) + Number(already.b || 0);
    if (remaining <= 0) return { ok: false, error: 'already_reversed' };
    const claw = Math.max(0, Math.min(pointsBalance(db, s), remaining)); /* loopnight32: negative balance inflated shortfall past the grant */
    let row = null;
    if (claw > 0) {
      ({ row } = appendPointsRow(db, s, {
        kind: 'grant_reversal', amountPoints: -claw, refType: 'points_ledger', refId: String(orig.id),
        idempotencyKey: reverseKey, actor, note: note || `pack grant reversal of ledger #${orig.id}`, now,
      }));
    }
    const shortfall = remaining - claw;
    audit(db, actor || 'points', 'points_grant_reversed', `${s} ledger#${orig.id} clawed=${claw} shortfall=${shortfall}`);
    return { ok: true, row, clawedPoints: claw, shortfallPoints: shortfall, balancePoints: pointsBalance(db, s) };
  });
}

// HQ manual adjustment: the ONLY movement allowed to take the points
// balance below zero, and only with an actor and a written reason
// (same discipline as walletAdjust).
export function pointsAdjust(db, { subject, amountPoints, actor = '', note = '', idempotencyKey, now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!isIntPoints(amountPoints) || amountPoints === 0) return { ok: false, error: 'bad_amount' };
  if (!actor || !note) return { ok: false, error: 'actor_and_note_required' };
  if (!idempotencyKey) return { ok: false, error: 'idempotency_key_required' };
  return tx(db, () => {
    const prior = ledgerRowByKey(db, idempotencyKey);
    if (prior) return priorConflict(prior, s, 'adjust', amountPoints, 'hq', '') ? { ok: false, error: 'idempotency_conflict' } : { ok: true, duplicate: true, row: prior, balancePoints: pointsBalance(db, s) };
    ensurePointsAccount(db, s, now);
    const { row } = appendPointsRow(db, s, { kind: 'adjust', amountPoints, refType: 'hq', refId: '', idempotencyKey, actor, note, now });
    audit(db, actor, 'points_adjust', `${s} ${amountPoints > 0 ? '+' : ''}${amountPoints} pts: ${note}`);
    return { ok: true, row, balancePoints: pointsBalance(db, s) };
  });
}

// Freeze / unfreeze / spend-freeze. Status moves are account state, not
// ledger rows; every move is audited.
export function pointsSetStatus(db, subject, status, { actor = '', note = '', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  if (!POINTS_STATUSES.includes(status)) return { ok: false, error: 'bad_status' };
  const account = ensurePointsAccount(db, s, now);
  if (account.status !== status) {
    db.prepare('UPDATE points_accounts SET status = ?, updated_at = ? WHERE subject = ?').run(status, now, s);
    audit(db, actor || 'points', 'points_status', `${s} ${account.status} -> ${status}${note ? `: ${note}` : ''}`);
  }
  return { ok: true, account: db.prepare('SELECT * FROM points_accounts WHERE subject = ?').get(s) };
}

// Anomaly intake (mirrors walletNoteAnomaly): flag the points account
// for HQ adjudication without moving anything.
export function pointsNoteAnomaly(db, subject, kind, detail = '', { actor = 'points', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  ensurePointsAccount(db, s, now);
  db.prepare('UPDATE points_accounts SET flagged = 1, flag_note = ?, updated_at = ? WHERE subject = ?')
    .run(`${kind}: ${detail}`.slice(0, 500), now, s);
  audit(db, actor, 'points_anomaly', `${s} ${kind} ${detail}`.slice(0, 500));
  return { ok: true };
}

export function pointsClearFlag(db, subject, { actor = '', now = Date.now() } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return { ok: false, error: 'bad_subject' };
  ensurePointsAccount(db, s, now);
  db.prepare("UPDATE points_accounts SET flagged = 0, flag_note = '', updated_at = ? WHERE subject = ?").run(now, s);
  if (actor) audit(db, actor, 'points_flag_cleared', s);
  return { ok: true };
}

export function pointsLedgerList(db, subject, { limit = 50 } = {}) {
  const s = resolvePointsSubject(db, subject);
  if (!s) return [];
  return db.prepare('SELECT * FROM points_ledger WHERE subject = ? ORDER BY id DESC LIMIT ?').all(s, Math.max(1, Math.min(500, Math.floor(Number(limit)) || 50)) /* loopnight13 floor */);
}

export function pointsRecentLedger(db, { limit = 50 } = {}) {
  return db.prepare('SELECT * FROM points_ledger ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(500, Math.floor(Number(limit)) || 50)) /* loopnight13 floor */);
}

export function pointsAccountsList(db) {
  const rows = db.prepare('SELECT * FROM points_accounts ORDER BY updated_at DESC').all();
  return rows.map((a) => ({ ...a, balance_points: pointsBalance(db, a.subject) }));
}

// Read-only reconciliation (mirrors walletReconcile): per-subject
// balance_after chain integrity plus platform totals. Never writes.
export function pointsReconcile(db) {
  const subjects = db.prepare('SELECT DISTINCT subject FROM points_ledger').all().map((r) => r.subject);
  const discrepancies = [];
  let totalBalancePoints = 0;
  let totalGrantPoints = 0;
  let totalSpendPoints = 0;
  for (const s of subjects) {
    const rows = db.prepare('SELECT * FROM points_ledger WHERE subject = ? ORDER BY id').all(s);
    let running = 0;
    for (const r of rows) {
      running += Number(r.amount_points);
      if (Number(r.balance_after_points) !== running) {
        discrepancies.push({ subject: s, ledgerId: r.id, expected: running, found: Number(r.balance_after_points) });
      }
      if (POINTS_GRANT_KINDS.includes(r.kind)) totalGrantPoints += Number(r.amount_points);
      if (POINTS_SPEND_KINDS.includes(r.kind)) totalSpendPoints += -Number(r.amount_points);
    }
    totalBalancePoints += running;
  }
  return {
    ok: discrepancies.length === 0,
    subjects: subjects.length,
    totalBalancePoints,
    totalGrantPoints,
    totalSpendPoints,
    discrepancies,
  };
}

// Subject-merge expansion (mirrors mergeWalletSubjects): when a TG
// subject merges into a site subject, the points move WITH it, in full
// (points are the user's purchased service value — no cap, no expiry).
// Two ledger rows (adjust out / adjust in, idempotency-keyed on the
// subject pair) keep the append-only history complete on both sides;
// account settings merge conservatively (freeze = most restrictive
// wins, flag = OR) and the TG account row is then removed. MUST run
// before the subscriptions tombstone UPDATE, like the wallet move.
export function mergePointsSubjects(db, tgSubj, siteSubj, { actor = 'billing', now = Date.now() } = {}) {
  if (!tgSubj || !siteSubj || tgSubj === siteSubj) return { movedPoints: 0 };
  return tx(db, () => {
    /* loop111: land on the RESOLVED receiving subject, read the TG
       side raw (wallet twin — tombstoned receiver stranded points). */
    const site = resolvePointsSubject(db, siteSubj);
    if (!site || site === tgSubj) return { movedPoints: 0 };
    const tgBal = Number(db.prepare('SELECT COALESCE(SUM(amount_points), 0) AS b FROM points_ledger WHERE subject = ?').get(tgSubj).b) || 0;
    if (tgBal !== 0) {
      ensurePointsAccount(db, tgSubj, now);
      ensurePointsAccount(db, site, now);
      appendPointsRow(db, tgSubj, {
        kind: 'adjust', amountPoints: -tgBal, refType: 'merge', refId: site,
        idempotencyKey: `points-merge-out:${tgSubj}:${siteSubj}`, actor, note: `merge into ${site}`, now,
      });
      appendPointsRow(db, site, {
        kind: 'adjust', amountPoints: tgBal, refType: 'merge', refId: tgSubj,
        idempotencyKey: `points-merge-in:${tgSubj}:${siteSubj}`, actor, note: `merge from ${tgSubj}`, now,
      });
    }
    const tgAcct = db.prepare('SELECT * FROM points_accounts WHERE subject = ?').get(tgSubj);
    if (tgAcct) {
      const siteAcct = ensurePointsAccount(db, site, now);
      const rank = { active: 0, no_spend: 1, frozen: 2 };
      const status = rank[tgAcct.status] > rank[siteAcct.status] ? tgAcct.status : siteAcct.status;
      const flagNote = [siteAcct.flag_note, tgAcct.flag_note].filter(Boolean).join('; ');
      db.prepare(`UPDATE points_accounts SET status = ?,
          flagged = MAX(flagged, ?), flag_note = ?, updated_at = ? WHERE subject = ?`)
        .run(status, tgAcct.flagged ? 1 : 0, flagNote, now, site);
      db.prepare('DELETE FROM points_accounts WHERE subject = ?').run(tgSubj);
    }
    return { movedPoints: tgBal };
  });
}
