// Subscription payment orders (2026-11-20, subscription build stage 1b): the money-in side of
// src/billing.js. Two channels, one entitlement path — an order only ever takes effect through
// confirmSubOrder, which applies the tier (or settles payg debt) exactly once:
//  - Stars: created on either surface, paid inside the Telegram bot; the gateway reports the
//    verified successful_payment to /internal/billing/orders/mark-paid, which claims the order
//    with ONE conditional update (same discipline as the shop's mark-paid) and confirms it.
//  - Chain (website payment page): the order carries a UNIQUE amount (list price + a per-order
//    cent suffix unique among live orders on the same address) and a memo code; the user pays
//    any configured address, submits the tx hash (stored UNIQUE — one chain payment can never
//    credit two orders), and HQ confirms. Matching = (address, exact unique amount) + tx hash.
//  - Card (Creem, botpay P1): hosted checkout, order number as Creem request_id; the signed
//    webhook's subscription.paid lands here (markSubOrderPaidCreem) and confirms through the
//    same gate. Refund/dispute events FLAG the order (flagSubOrderRefundPending) and the
//    flag is immediately executed by the automatic rollback
//    (executeSubOrderRollback — handleSubOrderRefund runs both halves for
//    every channel); only the cases the executor defers (partial refunds,
//    an entitlement that has since moved tiers) stay flagged for HQ.
import { randomBytes, randomInt } from 'node:crypto';
import { audit } from './db.js';
import { TIERS, applyPaidTier, applyRenewal, priceForTierChange, resolveSubject, settlePaygDebt, billingState, rollbackPaidTier, restorePaygDebt } from './billing.js';
import { cmpSemver } from './semver.js';
import { walletTopup, walletSpend, walletRefund, walletReverseTopup, walletState, walletNoteAnomaly, walletTopupAmountCheck, usdToCents, centsToUsd, WALLET_TOPUP_DAILY_CAP_CENTS } from './wallet.js';
import { pointsGrant, pointsSpend, pointsRefund, pointsReverseGrant, pointsState, pointsNoteAnomaly, POINTS_SPEND_SINGLE_CAP } from './points.js';
import { OFFICIAL_BY_ID } from './official-plugins.js';

export const SUB_ORDER_TTL_MS = 24 * 3600 * 1000;

export function starsForUsd(cfg, usd) {
  const perRaw = Number(cfg?.subStarsPerUsd);
  const per = Number.isFinite(perRaw) && perRaw > 0 ? Math.min(perRaw, 10000) : 50;
  const amt = Number(usd);
  /* loopnight32: NaN/Infinity usd minted NaN/Infinity star amounts. */
  return Math.max(1, Math.ceil((Number.isFinite(amt) && amt > 0 ? Math.min(amt, 1000000) : 0) * per));
}

function newOrderNo(db) {
  for (let i = 0; i < 20; i++) {
    const no = `BWSUB-${randomBytes(5).toString('hex').toUpperCase()}`;
    if (!db.prepare('SELECT id FROM sub_orders WHERE order_no = ?').get(no)) return no;
  }
  throw new Error('order_no_exhausted');
}

export function getSubOrder(db, orderNo) {
  return db.prepare('SELECT * FROM sub_orders WHERE order_no = ?').get(String(orderNo || '').trim()) || null;
}

/* loopcont1: a pending order nobody paid used to live forever — the
   Stars plugin pay page had no cancel exit and every surface kept
   re-offering the same stale order (old price, dead deep link) as
   THE open order. Pending orders now expire lazily at read time
   once they pass SUB_ORDER_TTL_MS (the same 24h window chainTerms
   already treats as an order's live span). Only 'pending' expires:
   'claimed' means money may already have moved (tx submitted /
   Stars charge claimed) and must never be expired out from under a
   confirmation. Returns the (possibly refreshed) row. */
export function expireStaleSubOrder(db, row, now = Date.now()) {
  if (!row || row.status !== 'pending') return row;
  if (!(Number(row.created_at) > 0) || now - Number(row.created_at) <= SUB_ORDER_TTL_MS) return row;
  const upd = db.prepare(`UPDATE sub_orders SET status = 'expired', updated_at = ?
    WHERE id = ? AND status = 'pending'`).run(now, row.id);
  if (!upd.changes) return getSubOrder(db, row.order_no) || row;
  audit(db, 'billing:expiry', 'sub_order_expired', row.order_no);
  return { ...row, status: 'expired', updated_at: now };
}

// hosted-stop1: subscribe / points_pack / payg are retired kinds. Creation
// refuses, balance-pay refuses before any spend, and a late external
// payment that still lands is RECORDED (cancelled + refund flag + audit)
// with NO entitlement — never a tier, never points, never debt settlement.
// wallet_topup / plugin / shop orders are untouched.
export const HOSTED_RETIRED_KINDS = new Set(['subscribe', 'points_pack', 'payg']);
export function hostedRetiredOrder(db, row, actor, now = Date.now()) {
  const upd = db.prepare(`UPDATE sub_orders SET status = 'cancelled',
      refund_state = 'rollback_pending', refund_source = 'hosted_stop_late_payment',
      refund_flagged_at = ?, updated_at = ?
    WHERE id = ? AND status IN ('pending','claimed')`).run(now, now, row.id);
  if (upd.changes) {
    audit(db, actor, 'hosted_stop_late_payment_no_entitlement',
      `${row.order_no} ${row.kind} ${row.tier || ''} $${row.amount_usd} via ${row.channel} — recorded, no entitlement granted, refund handling required`);
  }
  return { ok: true, retired: true, order: getSubOrder(db, row.order_no) };
}

// Chain payment terms shared by every order kind (plugin market batch 2 extracted this
// from the two copies in createSubOrder/createPaygOrder): pick the configured address for
// the chain and a unique amount — list price + a cent suffix not used by ANY live order
// (any kind) on the same address, so the (address, amount) pair identifies one order.
function chainTerms(db, cfg, chain, amountUsd, now) {
  const addr = (cfg.subPayAddresses || []).find((a) => a.chain === chain);
  if (!addr) return { ok: false, error: 'chain_not_configured' };
  /* loop111: claimed orders never expire, but their unique amount
     left the taken set after 24h — a fresh order could reuse the
     (address, amount) pair a claimed order still matches on. */
  const taken = new Set(db.prepare(`SELECT unique_amount_usd FROM sub_orders
    WHERE pay_address = ? AND (status = 'claimed' OR (status = 'pending' AND created_at > ?))`).all(addr.address, now - SUB_ORDER_TTL_MS)
    .map((r) => Number(r.unique_amount_usd).toFixed(2)));
  let unique = null;
  for (let i = 0; i < 200 && unique === null; i++) {
    const cand = Math.round((amountUsd + randomInt(1, 100) / 100) * 100) / 100;
    if (!taken.has(cand.toFixed(2))) unique = cand;
  }
  if (unique === null) return { ok: false, error: 'amount_space_exhausted' };
  return { ok: true, addr, unique, memo: randomBytes(3).toString('hex').toUpperCase() };
}

// Create a subscribe order priced by the CURRENT tier relationship (fresh cycle = full
// price, in-cycle upgrade = difference, downgrade = rejected here: it is scheduled in the
// billing engine, never prepaid). channel 'stars' | 'chain'; chain orders need a configured
// address (chain key from cfg.subPayAddresses) and get their unique amount + memo code here.
export function createSubOrder(db, cfg, rawSubject, { tier, channel = 'stars', chain = '' } = {}, now = Date.now()) {
  return { ok: false, error: 'hosted_retired' }; // hosted-stop1
  const subject = resolveSubject(db, rawSubject);
  if (!subject || !TIERS[tier]) return { ok: false, error: 'bad_request' };
  const price = priceForTierChange(db, cfg, subject, tier, now);
  if (!price) return { ok: false, error: 'bad_request' };
  if (price.kind === 'downgrade') return { ok: false, error: 'downgrade_scheduled_only' };
  const orderNo = newOrderNo(db);
  const base = { orderNo, subject, kind: 'subscribe', tier, amountUsd: price.amountUsd, priceKind: price.kind };
  if (channel === 'stars') {
    const stars = starsForUsd(cfg, price.amountUsd);
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?, 'stars', 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, stars, now, now);
    return { ok: true, ...base, channel: 'stars', amountStars: stars, status: 'pending' };
  }
  if (channel === 'chain') {
    const terms = chainTerms(db, cfg, chain, price.amountUsd, now);
    if (!terms.ok) return terms;
    const { addr, unique, memo } = terms;
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, chain, pay_address, unique_amount_usd, memo_code, status, created_at, updated_at)
      VALUES (?,?,?,?,?, 'chain', ?, ?, ?, ?, 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, addr.chain, addr.address, unique, memo, now, now);
    return { ok: true, ...base, channel: 'chain', chain: addr.chain, asset: addr.asset || '', payAddress: addr.address, uniqueAmountUsd: unique, memoCode: memo, status: 'pending' };
  }
  if (channel === 'card') {
    // Card (Creem) sells a whole cycle at the product's fixed price: fresh
    // buys and same-tier renewals only. An in-cycle upgrade prices as a
    // DIFFERENCE, which no fixed-price Creem product can charge — refused
    // here (P1 scope; prorated upgrades land with the subscription-update
    // API in a later batch). Downgrades were already rejected above.
    if (price.kind !== 'new' && price.kind !== 'renew') return { ok: false, error: 'card_full_price_only' };
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
      VALUES (?,?,?,?,?, 'card', 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, now, now);
    return { ok: true, ...base, channel: 'card', status: 'pending' };
  }
  if (channel === 'waffo') {
    // Card via Waffo Pancake (botpay dual-track): a fixed-price dashboard
    // subscription product, so the same whole-cycle-only rule as Creem —
    // a difference-priced upgrade has no product that can charge it.
    if (price.kind !== 'new' && price.kind !== 'renew') return { ok: false, error: 'waffo_full_price_only' };
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
      VALUES (?,?,?,?,?, 'waffo', 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, now, now);
    return { ok: true, ...base, channel: 'waffo', status: 'pending' };
  }
  if (channel === 'crypto') {
    // Crypto via NOWPayments (botpay dual-track): a ONE-TIME 30-day
    // purchase at the tier's full price (NP-*-30D SKUs) — there is no
    // provider-side subscription and no auto-renewal, so difference-priced
    // upgrades are refused exactly like the fixed-price card channels.
    if (price.kind !== 'new' && price.kind !== 'renew') return { ok: false, error: 'crypto_full_price_only' };
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
      VALUES (?,?,?,?,?, 'crypto', 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, now, now);
    return { ok: true, ...base, channel: 'crypto', status: 'pending' };
  }
  if (channel === 'balance') {
    // Balance (T-175 W2): the wallet is our own rail, so — unlike the
    // fixed-price hosted channels — a difference-priced in-cycle upgrade
    // is payable too. The order is born pending and is settled in the
    // same request by paySubOrderWithBalance (wallet spend -> the single
    // confirm gate); it never waits on an external payment.
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
      VALUES (?,?,?,?,?, 'balance', 'pending', ?, ?)`).run(orderNo, subject, 'subscribe', tier, price.amountUsd, now, now);
    return { ok: true, ...base, channel: 'balance', status: 'pending' };
  }
  return { ok: false, error: 'bad_channel' };
}

// Create a pay-as-you-go settlement order for the subject's outstanding meter debt.
export function createPaygOrder(db, cfg, rawSubject, { channel = 'stars', chain = '' } = {}, now = Date.now()) {
  return { ok: false, error: 'hosted_retired' }; // hosted-stop1
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return { ok: false, error: 'bad_request' };
  const st = billingState(db, cfg, subject, now);
  if (!st || st.paygOwedUsd <= 0) return { ok: false, error: 'no_debt' };
  const orderNo = newOrderNo(db);
  if (channel === 'stars') {
    const stars = starsForUsd(cfg, st.paygOwedUsd);
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, created_at, updated_at)
      VALUES (?,?, 'payg', '', ?, ?, 'stars', 'pending', ?, ?)`).run(orderNo, subject, st.paygOwedUsd, stars, now, now);
    return { ok: true, orderNo, subject, kind: 'payg', amountUsd: st.paygOwedUsd, channel: 'stars', amountStars: stars, status: 'pending' };
  }
  if (channel === 'chain') {
    const terms = chainTerms(db, cfg, chain, st.paygOwedUsd, now);
    if (!terms.ok) return terms;
    const { addr, unique, memo } = terms;
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, chain, pay_address, unique_amount_usd, memo_code, status, created_at, updated_at)
      VALUES (?,?, 'payg', '', ?, 'chain', ?, ?, ?, ?, 'pending', ?, ?)`).run(orderNo, subject, st.paygOwedUsd, addr.chain, addr.address, unique, memo, now, now);
    return { ok: true, orderNo, subject, kind: 'payg', amountUsd: st.paygOwedUsd, channel: 'chain', chain: addr.chain, asset: addr.asset || '', payAddress: addr.address, uniqueAmountUsd: unique, memoCode: memo, status: 'pending' };
  }
  if (channel === 'balance') {
    // Balance settlement of meter debt (T-175 W2): freezes the CURRENT
    // owed amount onto the order; paySubOrderWithBalance spends
    // spend_payg and the confirm gate settles exactly that amount.
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
      VALUES (?,?, 'payg', '', ?, 'balance', 'pending', ?, ?)`).run(orderNo, subject, st.paygOwedUsd, now, now);
    return { ok: true, orderNo, subject, kind: 'payg', amountUsd: st.paygOwedUsd, channel: 'balance', status: 'pending' };
  }
  return { ok: false, error: 'bad_channel' };
}

// One-time plugin purchase (plugin market batch 2): same rails as subscriptions — the
// price comes ONLY from the market row (published + price_cents > 0), never from the
// client; confirming lands in grantPluginEntitlement, never in the subscription ledger.
export function createPluginOrder(db, cfg, rawSubject, { pluginId, channel = 'stars', chain = '' } = {}, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject || !pluginId) return { ok: false, error: 'bad_request' };
  // Price from the same row the catalogue presents: the highest published
  // version per cmpSemver (shared with pages-plugin's picker), created_at
  // as the deterministic tiebreak. (id, version) is the table PK, so two
  // rows can share an id but never the same version.
  const row = db.prepare(`SELECT * FROM market_plugins WHERE id = ? AND review_status = 'published'`).all(String(pluginId))
    .sort((a, b) => cmpSemver(b.version, a.version) || (Number(b.created_at) || 0) - (Number(a.created_at) || 0))[0];
  if (!row) return { ok: false, error: 'not_found' };
  const priceCents = Number(row.price_cents) || 0;
  if (priceCents <= 0) return { ok: false, error: 'not_purchasable' };
  /* loop111: an already-entitled buyer could mint + pay a second
     order for the same licence (grant returns the existing row, the
     second payment buys nothing). Refuse at mint; surfaces already
     render their owned state / generic order-failed copy. */
  if (activeEntitlement(db, subject, row.id)) return { ok: false, error: 'already_owned' };
  const amountUsd = priceCents / 100;
  const orderNo = newOrderNo(db);
  const base = { orderNo, subject, kind: 'plugin', pluginId: row.id, amountUsd };
  if (channel === 'stars') {
    const stars = starsForUsd(cfg, amountUsd);
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, plugin_id, created_at, updated_at)
      VALUES (?,?, 'plugin', '', ?, ?, 'stars', 'pending', ?, ?, ?)`).run(orderNo, subject, amountUsd, stars, row.id, now, now);
    return { ok: true, ...base, channel: 'stars', amountStars: stars, status: 'pending' };
  }
  if (channel === 'chain') {
    const terms = chainTerms(db, cfg, chain, amountUsd, now);
    if (!terms.ok) return terms;
    const { addr, unique, memo } = terms;
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, chain, pay_address, unique_amount_usd, memo_code, status, plugin_id, created_at, updated_at)
      VALUES (?,?, 'plugin', '', ?, 'chain', ?, ?, ?, ?, 'pending', ?, ?, ?)`).run(orderNo, subject, amountUsd, addr.chain, addr.address, unique, memo, row.id, now, now);
    return { ok: true, ...base, channel: 'chain', chain: addr.chain, asset: addr.asset || '', payAddress: addr.address, uniqueAmountUsd: unique, memoCode: memo, status: 'pending' };
  }
  if (channel === 'balance') {
    // Balance (T-175 W2, engine layer): settled by paySubOrderWithBalance
    // exactly like a subscribe order; the plugin purchase surfaces grow
    // their balance button with the T-173 payment card, not here.
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, plugin_id, created_at, updated_at)
      VALUES (?,?, 'plugin', '', ?, 'balance', 'pending', ?, ?, ?)`).run(orderNo, subject, amountUsd, row.id, now, now);
    return { ok: true, ...base, channel: 'balance', status: 'pending' };
  }
  if (channel === 'crypto') {
    // Crypto via NOWPayments (T-176 batch 2): a one-time purchase like
    // the subscription crypto rail — the order is born pending and the
    // signed IPN lands it through markSubOrderPaidHosted into the same
    // confirmSubOrder gate (plugin branch -> grantPluginEntitlement).
    // Callers must refuse BEFORE creating when NOWPayments is not
    // configured (nowPaymentsEnabled), so no unpayable order is minted.
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, plugin_id, created_at, updated_at)
      VALUES (?,?, 'plugin', '', ?, 'crypto', 'pending', ?, ?, ?)`).run(orderNo, subject, amountUsd, row.id, now, now);
    return { ok: true, ...base, channel: 'crypto', status: 'pending' };
  }
  return { ok: false, error: 'bad_channel' };
}

// Wallet top-up order (T-175 W2; design section 2): the inbound leg of the
// closed balance wallet. Two channels only — Stars (paid inside the TG bot,
// landed by the existing mark-paid claim) and crypto (NOWPayments invoice,
// landed by the signed IPN through markSubOrderPaidHosted). Waffo NEVER
// tops up the wallet (design 2.3). Caps are refused HERE, at creation
// (design 4.6), and re-checked by the engine at landing. Amounts may be a
// fixed preset or any custom amount (T-219): the per-leg floor and the
// caps are both enforced HERE via walletTopupAmountCheck, so no surface
// can mint an out-of-bounds order. Confirming the
// order lands the money in the wallet via landWalletTopup — the order
// itself grants no tier, no credits, nothing else.
export function createWalletTopupOrder(db, cfg, rawSubject, { amountUsd, channel = 'stars' } = {}, now = Date.now()) {
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return { ok: false, error: 'bad_request' };
  if (channel !== 'stars' && channel !== 'crypto') return { ok: false, error: 'bad_channel' };
  const amountCents = usdToCents(amountUsd);
  /* loopnight99: 10.999 silently became an $11.00 order (the HQ adjust
     door already refuses >2dp, loopnight30). Refuse, never re-price. */
  if (amountCents === null || amountCents <= 0 || Math.abs(Number(amountUsd) * 100 - amountCents) > 1e-6) return { ok: false, error: 'bad_amount' };
  const st = walletState(db, subject, now);
  if (st && st.status === 'frozen') return { ok: false, error: 'wallet_frozen' };
  const cap = walletTopupAmountCheck(db, subject, channel, amountCents, now);
  if (!cap.ok) return cap;
  /* loop111: the daily cap counted only LANDED top-ups, so three
     $500 pending orders all minted; paying all three same-day
     stranded the excess as paid-but-unlandable (landing cap). Open
     orders reserve against the daily cap: claimed (money may have
     moved) at any age + pending inside its 24h TTL. */
  const openRow = db.prepare(`SELECT COALESCE(SUM(amount_usd), 0) AS s FROM sub_orders
    WHERE subject = ? AND kind = 'wallet_topup'
      AND (status = 'claimed' OR (status = 'pending' AND created_at > ?))`).get(subject, now - SUB_ORDER_TTL_MS);
  const openCents = usdToCents(Number(openRow.s) || 0) || 0;
  if (openCents > 0) {
    const withOpen = walletTopupAmountCheck(db, subject, channel, amountCents + openCents, now);
    if (!withOpen.ok && withOpen.error === 'topup_over_daily_cap') return withOpen;
    if (openCents + amountCents > WALLET_TOPUP_DAILY_CAP_CENTS) return { ok: false, error: 'topup_over_daily_cap' };
  }
  const amount = centsToUsd(amountCents);
  const orderNo = newOrderNo(db);
  if (channel === 'stars') {
    const stars = starsForUsd(cfg, amount);
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, created_at, updated_at)
      VALUES (?,?, 'wallet_topup', '', ?, ?, 'stars', 'pending', ?, ?)`).run(orderNo, subject, amount, stars, now, now);
    return { ok: true, orderNo, subject, kind: 'wallet_topup', amountUsd: amount, channel: 'stars', amountStars: stars, status: 'pending' };
  }
  db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
    VALUES (?,?, 'wallet_topup', '', ?, 'crypto', 'pending', ?, ?)`).run(orderNo, subject, amount, now, now);
  return { ok: true, orderNo, subject, kind: 'wallet_topup', amountUsd: amount, channel: 'crypto', status: 'pending' };
}

// Land a confirmed top-up order into the wallet (called by confirmSubOrder
// BEFORE its status CAS, so a refused landing leaves the order un-confirmed
// and retryable instead of confirmed-but-unlanded). Idempotent on the order
// number. After the money lands, outstanding payg debt is auto-settled from
// the fresh balance (design 3.3) — the top-up is the only autosettle
// trigger in W2.
function landWalletTopup(db, row, actor, now) {
  const kind = row.channel === 'crypto' ? 'topup_crypto' : 'topup_stars';
  const amountCents = usdToCents(row.amount_usd);
  /* loop111: sub-cent order figures never silently round into the
     wallet book (creation already refuses >2dp; legacy rows refuse). */
  if (amountCents === null || amountCents <= 0
    || Math.abs(Number(row.amount_usd) * 100 - amountCents) > 1e-6) return { ok: false, error: 'bad_amount' };
  const landed = walletTopup(db, {
    subject: row.subject, amountCents, kind,
    refType: 'sub_order', refId: row.order_no,
    idempotencyKey: `suborder:${row.order_no}`, actor, now,
  });
  if (!landed.ok) return landed;
  const settled = settlePaygDebtFromWallet(db, row.subject, { actor, idempotencyKey: `payg-autosettle:suborder:${row.order_no}` }, now);
  return { ok: true, landed, settled };
}

// Points packs (T-202; design points-pack-design-2026-12-03): the
// wallet's balance, re-founded as a sellable one-time product. A pack is
// a fixed denomination of POINTS — the own-service usage-meter unit
// (1 point = $0.01 of own-service purchasing power) — granted into the
// separate points book (src/points.js) on confirmation. The pack table
// below is the ONLY price source; no caller-supplied amount is ever
// honored. Channels: waffo (card — the whole point of the batch: the
// generic one-time product + priceSnapshot, metadata kind='points'),
// stars, crypto. Denominations mirror the tier prices on purpose: a
// $20/$30 pack is exactly one month of Plus/Pro held as
// flexible own-service value; the $45 pack (T-209, added when Ultra
// was $45) stays $45 as its own denomination even after Ultra dropped
// to $40 (owner ruling 2026-12-04, T-219: the pack is NOT the Ultra
// price and never follows it), and
// the legacy $55 pack stays on sale alongside it; $10 is the payg
// user's entry pack. No
// bonus points at any tier — points are a meter, not a promotion, and
// 1:1 keeps refund clawbacks exact.
export const POINTS_PACKS = {
  p10: { key: 'p10', priceUsd: 10, points: 1000 },
  p20: { key: 'p20', priceUsd: 20, points: 2000 },
  p30: { key: 'p30', priceUsd: 30, points: 3000 },
  p45: { key: 'p45', priceUsd: 45, points: 4500 },
  p55: { key: 'p55', priceUsd: 55, points: 5500 },
};
export const POINTS_PACK_KEYS = Object.keys(POINTS_PACKS);

export function createPointsPackOrder(db, cfg, rawSubject, { pack, channel = 'stars' } = {}, now = Date.now()) {
  return { ok: false, error: 'hosted_retired' }; // hosted-stop1
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return { ok: false, error: 'bad_request' };
  const def = POINTS_PACKS[String(pack || '')];
  if (!def) return { ok: false, error: 'bad_pack' };
  if (channel !== 'waffo' && channel !== 'stars' && channel !== 'crypto') return { ok: false, error: 'bad_channel' };
  const pst = pointsState(db, subject, now);
  if (pst && pst.status === 'frozen') return { ok: false, error: 'points_frozen' };
  const orderNo = newOrderNo(db);
  const base = { orderNo, subject, kind: 'points_pack', pack: def.key, points: def.points, amountUsd: def.priceUsd };
  if (channel === 'stars') {
    const stars = starsForUsd(cfg, def.priceUsd);
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, created_at, updated_at)
      VALUES (?,?, 'points_pack', ?, ?, ?, 'stars', 'pending', ?, ?)`).run(orderNo, subject, def.key, def.priceUsd, stars, now, now);
    return { ok: true, ...base, channel: 'stars', amountStars: stars, status: 'pending' };
  }
  db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, created_at, updated_at)
    VALUES (?,?, 'points_pack', ?, ?, ?, 'pending', ?, ?)`).run(orderNo, subject, def.key, def.priceUsd, channel, now, now);
  return { ok: true, ...base, channel, status: 'pending' };
}

// Land a confirmed points-pack order into the points book (called by
// confirmSubOrder BEFORE its status CAS, exactly like landWalletTopup:
// a refused landing — fully frozen points account — leaves the order
// un-confirmed and retryable, never confirmed-but-unlanded). Idempotent
// on the order number. After the grant lands, outstanding payg debt is
// auto-settled points-first (design section 4), same trigger discipline
// as a cash top-up.
function landPointsPack(db, row, actor, now) {
  const def = POINTS_PACKS[row.tier];
  if (!def) return { ok: false, error: 'bad_pack' };
  const granted = pointsGrant(db, {
    subject: row.subject, amountPoints: def.points,
    refType: 'sub_order', refId: row.order_no,
    idempotencyKey: `suborder:${row.order_no}`, actor, now,
  });
  if (!granted.ok) return granted;
  const settled = settlePaygDebtFromWallet(db, row.subject, { actor, idempotencyKey: `payg-autosettle:suborder:${row.order_no}` }, now);
  return { ok: true, granted, settled };
}

// Auto-settle outstanding pay-as-you-go debt from the wallet balance
// (design 3.3 — the ONE pre-authorized wallet movement; the account's
// payg_autosettle flag defaults ON and the user can turn it off). Settles
// at most the current balance, in whole cents (the sub-cent remainder of
// the 4-decimal debt figure stays owed and is picked up by the next
// trigger). Never pre-charges, never buys a subscription. A frozen /
// no-spend wallet spends nothing — the engine refuses and we skip quietly.
//
// Since T-202 the settlement is TWO legs: POINTS first (the restricted
// book — spendable only on own services — is consumed before flexible
// cash), then cash for the remainder. The wallet's payg_autosettle flag
// governs BOTH legs (one user preference); each leg obeys its own
// account's status and settles its own slice immediately, so no leg can
// leave a spend without its settlement. Idempotency: the cash leg keeps
// the historical bare key; the points leg derives `${key}:points`.
export function settlePaygDebtFromWallet(db, rawSubject, { actor = 'wallet:autosettle', idempotencyKey } = {}, now = Date.now()) {
  return { ok: true, settledCents: 0, settledPoints: 0, skipped: 'hosted_retired' }; // hosted-stop1
  const subject = resolveSubject(db, rawSubject);
  if (!subject) return { ok: false, error: 'bad_subject' };
  const wst = walletState(db, subject, now);
  if (!wst || !wst.paygAutosettle) return { ok: true, settledCents: 0, skipped: 'autosettle_off' };
  const owedCentsOf = () => {
    const sub = db.prepare('SELECT payg_owed_usd FROM subscriptions WHERE subject = ?').get(subject);
    return usdToCents(Math.max(0, Number(sub?.payg_owed_usd) || 0)) ?? 0;
  };
  let owedCents = owedCentsOf();
  if (owedCents <= 0) return { ok: true, settledCents: 0, settledPoints: 0 };
  const baseKey = idempotencyKey || `payg-autosettle:${subject}:${now}`;
  // Points leg.
  let settledPoints = 0;
  const pst = pointsState(db, subject, now);
  if (pst && pst.status === 'active' && pst.balancePoints > 0) {
    const legPoints = Math.min(pst.balancePoints, owedCents);
    if (legPoints > 0) {
      const spend = pointsSpend(db, {
        subject, amountPoints: legPoints, kind: 'spend_payg',
        refType: 'payg_debt', refId: '',
        idempotencyKey: `${baseKey}:points`,
        actor, allowOverCap: true, now,
      });
      if (spend.ok) {
        settlePaygDebt(db, subject, centsToUsd(legPoints), now);
        settledPoints = legPoints;
        audit(db, actor, 'points_payg_autosettle', `${subject} settled $${centsToUsd(legPoints)} of payg debt from points`);
        owedCents = owedCentsOf();
      }
    }
  }
  // Cash leg.
  let settledCashCents = 0;
  if (owedCents > 0 && wst.status === 'active' && wst.balanceCents > 0) {
    const cents = Math.min(wst.balanceCents, owedCents);
    if (cents > 0) {
      const spend = walletSpend(db, {
        subject, amountCents: cents, kind: 'spend_payg',
        refType: 'payg_debt', refId: '',
        idempotencyKey: baseKey,
        actor, allowOverCap: true, now,
      });
      if (!spend.ok) return { ok: true, settledCents: settledPoints, settledPoints, skipped: spend.error };
      settlePaygDebt(db, subject, centsToUsd(cents), now);
      settledCashCents = cents;
      audit(db, actor, 'wallet_payg_autosettle', `${subject} settled $${centsToUsd(cents)} of payg debt from balance`);
    }
  }
  return {
    ok: true,
    settledCents: settledCashCents + settledPoints,
    settledPoints,
    settledCashCents,
    balanceCents: walletState(db, subject, now)?.balanceCents ?? wst.balanceCents,
    balancePoints: pointsState(db, subject, now)?.balancePoints ?? 0,
  };
}

// Grant the entitlement for a confirmed plugin order. Idempotent on order_no (one order,
// one entitlement); at most one ACTIVE entitlement per (subject, plugin) — a second
// confirmed order for an already-owned plugin returns the existing row instead of
// minting a second key. The license key is the endpoint credential (design section 4).
export function grantPluginEntitlement(db, order, now = Date.now()) {
  // Tolerate both the DB-row shape (order_no/plugin_id) and the view shape
  // (orderNo/pluginId) so a caller passing the wrong one cannot silently
  // no-op the uniqueness guards below.
  const orderNo = order?.order_no ?? order?.orderNo;
  const pluginId = order?.plugin_id ?? order?.pluginId;
  if (!orderNo || !pluginId || !order?.subject) return null; /* loopnight32 */
  const existing = db.prepare('SELECT * FROM plugin_entitlements WHERE order_no = ?').get(orderNo);
  /* loopnight32: an entitlement row for this order number but another
     subject/plugin must never be handed to this caller (license leak). */
  if (existing) return (existing.subject === order.subject && String(existing.plugin_id) === String(pluginId)) ? existing : null;
  const active = db.prepare(`SELECT * FROM plugin_entitlements WHERE subject = ? AND plugin_id = ? AND status = 'active'`).get(order.subject, pluginId);
  if (active) return active;
  const licenseKey = `bwp_${randomBytes(16).toString('hex')}`;
  db.prepare(`INSERT INTO plugin_entitlements (subject, plugin_id, order_no, license_key, status, created_at)
    VALUES (?, ?, ?, ?, 'active', ?)`).run(order.subject, pluginId, orderNo, licenseKey, now);
  return db.prepare('SELECT * FROM plugin_entitlements WHERE order_no = ?').get(orderNo);
}

export function activeEntitlement(db, subject, pluginId) {
  if (!subject) return null;
  const resolved = resolveSubject(db, subject);
  return db.prepare(`SELECT * FROM plugin_entitlements WHERE subject = ? AND plugin_id = ? AND status = 'active'`).get(resolved, pluginId) || null;
}

export function entitlementByKey(db, licenseKey) {
  if (!licenseKey) return null;
  return db.prepare('SELECT * FROM plugin_entitlements WHERE license_key = ?').get(String(licenseKey)) || null;
}

// The single entitlement gate: pending/claimed -> confirmed applies the order's effect once.
// Stars orders arrive already claimed by mark-paid; chain orders arrive claimed by the user's
// tx submission and are confirmed from HQ.
export function confirmSubOrder(db, cfg, orderNo, { actor = 'billing' } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.status === 'confirmed') {
    /* loop111: a plugin order confirmed by the old grant-after-CAS
       order could crash with NO entitlement, and every replay
       answered alreadyConfirmed forever. Heal exactly that shape:
       confirmed + no refund state + no entitlement row for this
       order + none active. A revoked/suspended row for this order
       (HQ action / refund) is respected, never resurrected. */
    if (row.kind === 'plugin' && !row.refund_state) {
      const byOrder = db.prepare('SELECT * FROM plugin_entitlements WHERE order_no = ?').get(row.order_no);
      if (!byOrder && !activeEntitlement(db, row.subject, row.plugin_id)) {
        const entitlement = grantPluginEntitlement(db, row, now);
        if (!entitlement) return { ok: false, error: 'entitlement_conflict', order: row };
        audit(db, actor, 'plugin_entitlement_healed', `${row.order_no} ${row.plugin_id} — confirmed order had no entitlement, granted on replay`);
        return { ok: true, alreadyConfirmed: true, healed: true, order: row, entitlement };
      }
    }
    return { ok: true, alreadyConfirmed: true, order: row };
  }
  if (row.status !== 'pending' && row.status !== 'claimed') return { ok: false, error: 'not_confirmable' };
  if (HOSTED_RETIRED_KINDS.has(row.kind)) return hostedRetiredOrder(db, row, actor, now);
  /* loopnight32: unknown kinds fell through to applyPaidTier. */
  if (!['wallet_topup', 'points_pack', 'plugin'].includes(row.kind)) return { ok: false, error: 'bad_kind', order: row };
  // Wallet top-ups land BEFORE the status CAS (T-175 W2): the wallet
  // landing is this kind's whole effect, and a refused landing (fully
  // frozen account, daily-cap race) must leave the order un-confirmed —
  // flagged for HQ on the wallet face and retryable from the HQ
  // sub-orders confirm action once the cause is fixed — never
  // confirmed-but-unlanded. The landing itself is idempotent per order.
  let topup = null;
  if (row.kind === 'wallet_topup') {
    topup = landWalletTopup(db, row, actor, now);
    if (!topup.ok) {
      walletNoteAnomaly(db, row.subject, 'topup_landing_failed', `${row.order_no} ${topup.error || ''}`.trim(), { actor });
      audit(db, actor, 'wallet_topup_landing_failed', `${row.order_no} $${row.amount_usd} via ${row.channel}: ${topup.error || 'unknown'} — order left unconfirmed for HQ handling`);
      return { ok: false, error: topup.error || 'wallet_landing_failed', order: row };
    }
  }
  // Points packs land the same way (T-202): the grant is the order's
  // whole effect, so it too precedes the CAS and a refused grant leaves
  // the order un-confirmed, flagged on the points face for HQ.
  let pack = null;
  if (row.kind === 'points_pack') {
    pack = landPointsPack(db, row, actor, now);
    if (!pack.ok) {
      pointsNoteAnomaly(db, row.subject, 'pack_landing_failed', `${row.order_no} ${pack.error || ''}`.trim(), { actor });
      audit(db, actor, 'points_pack_landing_failed', `${row.order_no} $${row.amount_usd} via ${row.channel}: ${pack.error || 'unknown'} — order left unconfirmed for HQ handling`);
      return { ok: false, error: pack.error || 'points_landing_failed', order: row };
    }
  }
  /* loop111: plugin entitlement lands BEFORE the status CAS, like
     the wallet/points landings above — grant-after-CAS meant a crash
     (or a null grant: entitlement row owned by another subject)
     confirmed the order with nothing granted and no retry path.
     A null grant now refuses un-confirmed; if the CAS then loses to
     a cancel, an entitlement WE just created is revoked again. */
  let entitlement = null;
  let createdEntitlement = false;
  if (row.kind === 'plugin') {
    const preExisting = db.prepare('SELECT id FROM plugin_entitlements WHERE order_no = ?').get(row.order_no)
      || activeEntitlement(db, row.subject, row.plugin_id);
    entitlement = grantPluginEntitlement(db, row, now);
    if (!entitlement) {
      audit(db, actor, 'plugin_entitlement_conflict', `${row.order_no} ${row.plugin_id} — grant refused, order left unconfirmed`);
      return { ok: false, error: 'entitlement_conflict', order: row };
    }
    createdEntitlement = !preExisting && entitlement.order_no === row.order_no;
  }
  const claim = db.prepare(`UPDATE sub_orders SET status = 'confirmed', confirmed_at = ?, updated_at = ?
    WHERE id = ? AND status IN ('pending','claimed')`).run(now, now, row.id);
  if (!claim.changes) {
    const fresh = getSubOrder(db, orderNo);
    if (fresh?.status === 'confirmed') return { ok: true, alreadyConfirmed: true, order: fresh, entitlement };
    if (createdEntitlement) {
      db.prepare(`UPDATE plugin_entitlements SET status = 'revoked', revoked_at = ?, revoke_reason = 'confirm_cas_failed'
        WHERE order_no = ? AND status = 'active'`).run(now, row.order_no);
    }
    return { ok: false, error: 'not_confirmable' };
  }
  if (row.kind === 'wallet_topup') {
    audit(db, actor, 'wallet_topup_confirmed', `${row.order_no} $${row.amount_usd} via ${row.channel} landed in wallet${topup?.settled?.settledCents ? `; payg autosettle $${centsToUsd(topup.settled.settledCents)}` : ''}`);
    return { ok: true, order: getSubOrder(db, orderNo), wallet: topup };
  }
  if (row.kind === 'points_pack') {
    audit(db, actor, 'points_pack_confirmed', `${row.order_no} ${row.tier} $${row.amount_usd} via ${row.channel} landed as points${pack?.settled?.settledCents ? `; payg autosettle $${centsToUsd(pack.settled.settledCents)}` : ''}`);
    return { ok: true, order: getSubOrder(db, orderNo), points: pack };
  }
  // Plugin purchases branch FIRST: they never touch the subscription ledger (no tier,
  // no payg debt, no billing state) — the only effect is the entitlement grant, keyed
  // on the order's frozen amount, not the market row's current price (design 4.2).
  if (row.kind === 'plugin') {
    if (entitlement && entitlement.order_no !== row.order_no) {
      /* Paid twice for one licence (two open orders, both paid
         externally): the grant is the earlier order's row. Money
         side needs a human refund decision — audit it loudly. */
      audit(db, actor, 'plugin_duplicate_purchase', `${row.order_no} ${row.plugin_id} $${row.amount_usd} via ${row.channel} — already entitled via ${entitlement.order_no}, manual refund decision required`);
    }
    audit(db, actor, 'plugin_entitlement_granted', `${row.order_no} ${row.plugin_id} $${row.amount_usd} via ${row.channel}`);
    return { ok: true, order: getSubOrder(db, orderNo), entitlement };
  }
  if (row.kind === 'payg') settlePaygDebt(db, row.subject, Number(row.amount_usd), now);
  else applyPaidTier(db, cfg, row.subject, row.tier, { now, actor });
  audit(db, actor, 'sub_order_confirmed', `${row.order_no} ${row.kind} ${row.tier || ''} $${row.amount_usd} via ${row.channel}`);
  return { ok: true, order: getSubOrder(db, orderNo), state: billingState(db, cfg, row.subject, now) };
}

// Settle a channel='balance' order from the wallet (T-175 W2): spend first
// (the engine refuses insufficient balance / frozen / over-$200-cap with
// NOTHING deducted — no partial charges, ever), then the single
// confirmSubOrder gate applies the entitlement. If the gate refuses after
// the spend landed, the spend is reversed with a refund_return row keyed
// on the same order, so a balance order never ends half-settled. Calling
// again after a crash converges: the spend is idempotent per order and a
// confirmed order short-circuits at the gate.
//
// Since T-202 the spend is a SPLIT: points first (the restricted book),
// cash for the remainder (design section 4). The split is pre-checked
// against BOTH books before anything moves — a shortfall anywhere
// refuses the whole order with zero ledger trace, exactly like the
// cash-only path. The points leg exists only on own-service surfaces:
// subscribe / payg always, plugin orders only when the plugin is an
// OFFICIAL plugin (second structural gate behind the cash-only store).
export function paySubOrderWithBalance(db, cfg, orderNo, { actor = 'billing:balance' } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (HOSTED_RETIRED_KINDS.has(row.kind)) return { ok: false, error: 'hosted_retired', order: row };
  if (row.channel !== 'balance') return { ok: false, error: 'not_balance_order' };
  if (row.status === 'confirmed') return { ok: true, alreadyConfirmed: true, order: row };
  if (row.status !== 'pending') return { ok: false, error: 'not_payable' };
  const spendKind = { subscribe: 'spend_subscribe', plugin: 'spend_plugin', payg: 'spend_payg' }[row.kind];
  if (!spendKind) return { ok: false, error: 'bad_kind' };
  const amountCents = usdToCents(row.amount_usd);
  if (amountCents === null || amountCents <= 0
    || Math.abs(Number(row.amount_usd) * 100 - amountCents) > 1e-6) return { ok: false, error: 'bad_amount' }; /* loop111 sub-cent */
  /* loop111: balance-paying a plugin the buyer already owns (order
     minted before the first purchase landed) charged for nothing.
     Refuse before any spend; an entitlement from THIS order (grant
     landed, confirm crashed) still proceeds to converge. */
  if (row.kind === 'plugin') {
    const owned = activeEntitlement(db, row.subject, row.plugin_id);
    if (owned && owned.order_no !== row.order_no) return { ok: false, error: 'already_owned', order: row };
  }
  // --- split pre-check (no movement yet) ---
  /* loopnight32: the split was recomputed from CURRENT balances on
     every attempt. A crash after the points leg landed made the
     retry see a smaller points balance, grow the cash leg, and
     charge the order twice (points 60 + cash 100 on a 100 order).
     Landed legs now PIN the split; a leg that was reversed retries
     under a fresh key generation instead of reading its own spend
     back as a duplicate while the refund stands. */
  const legOf = (table, baseKey, revBaseKey) => {
    let key = baseKey; let revKey = revBaseKey;
    for (let gen = 1; gen <= 5; gen++) {
      const spendRow = db.prepare(`SELECT * FROM ${table} WHERE idempotency_key = ?`).get(key) || null;
      const revRow = db.prepare(`SELECT * FROM ${table} WHERE idempotency_key = ?`).get(revKey) || null;
      if (!spendRow || !revRow) return { key, revKey, spendRow };
      key = `${baseKey}:r${gen + 1}`; revKey = `${revBaseKey}:r${gen + 1}`;
    }
    return { key, revKey, spendRow: null };
  };
  const pointsLeg = legOf('points_ledger', `suborder-spend-points:${row.order_no}`, `suborder-spend-points-reversal:${row.order_no}`);
  const cashLeg = legOf('wallet_ledger', `suborder-spend:${row.order_no}`, `suborder-spend-reversal:${row.order_no}`);
  const landedOf = (leg, amtField) => {
    if (!leg.spendRow) return null;
    const amt = -Number(leg.spendRow[amtField]);
    return Number.isInteger(amt) && amt > 0 && leg.spendRow.subject === resolveSubject(db, row.subject) ? amt : -1;
  };
  const pointsLanded = landedOf(pointsLeg, 'amount_points');
  const cashLanded = landedOf(cashLeg, 'amount_cents');
  if (pointsLanded === -1 || cashLanded === -1) return { ok: false, error: 'idempotency_conflict', order: row };
  if (pointsLanded !== null && cashLanded !== null && pointsLanded + cashLanded !== amountCents) {
    return { ok: false, error: 'idempotency_conflict', order: row };
  }
  const pointsAllowed = row.kind !== 'plugin' || OFFICIAL_BY_ID.has(String(row.plugin_id || ''));
  const pst = pointsAllowed ? pointsState(db, row.subject, now) : null;
  const pointsAvail = pst && pst.status === 'active' ? Math.min(pst.balancePoints, POINTS_SPEND_SINGLE_CAP) : 0;
  const pointsPart = pointsLanded !== null ? pointsLanded
    : cashLanded !== null ? amountCents - cashLanded
    : Math.min(pointsAvail, amountCents);
  const cashPart = amountCents - pointsPart;
  if (pointsPart < 0 || cashPart < 0) return { ok: false, error: 'idempotency_conflict', order: row };
  let wst = null;
  if (cashPart > 0 && cashLanded === null) {
    wst = walletState(db, row.subject, now);
    if (!wst || wst.status !== 'active') {
      // Points alone cannot cover it and cash is unusable — refuse with
      // the cash book's own error vocabulary, nothing spent.
      if (pointsPart < amountCents) return { ok: false, error: 'wallet_frozen', order: row };
    } else if (wst.balanceCents < cashPart) {
      return { ok: false, error: 'insufficient_balance', order: row };
    }
  }
  // --- spend: points leg, then cash leg ---
  let pointsSpendRow = null;
  if (pointsPart > 0) {
    const ps = pointsSpend(db, {
      subject: row.subject, amountPoints: pointsPart, kind: spendKind,
      refType: 'sub_order', refId: row.order_no,
      idempotencyKey: pointsLeg.key, actor, now,
    });
    if (!ps.ok) return { ok: false, error: ps.error, order: row };
    pointsSpendRow = ps;
  }
  let spend = null;
  if (cashPart > 0) {
    spend = walletSpend(db, {
      subject: row.subject, amountCents: cashPart, kind: spendKind,
      refType: 'sub_order', refId: row.order_no,
      idempotencyKey: cashLeg.key, actor, now,
    });
    if (!spend.ok) {
      if (pointsSpendRow) {
        const pr = pointsRefund(db, {
          subject: row.subject, amountPoints: pointsPart, refType: 'sub_order', refId: row.order_no,
          idempotencyKey: pointsLeg.revKey, actor,
          note: `points spend reversed: cash leg refused (${spend.error || 'unknown'})`, now,
        });
        /* loop111: a refused reversal was silently dropped — points
           taken, order unpaid, nothing recorded. Audit for HQ; the
           leg keys let a retry converge. */
        if (!pr.ok) audit(db, actor, 'balance_spend_refund_failed', `${row.order_no} points ${pointsPart} reversal refused: ${pr.error || 'unknown'} — manual return required`);
      }
      return { ok: false, error: spend.error, order: row };
    }
  }
  const done = confirmSubOrder(db, cfg, row.order_no, { actor }, now);
  if (!done.ok) {
    if (spend) {
      const wr = walletRefund(db, {
        subject: row.subject, amountCents: cashPart, refType: 'sub_order', refId: row.order_no,
        idempotencyKey: cashLeg.revKey, actor,
        note: `balance spend reversed: confirm refused (${done.error || 'unknown'})`, now,
      });
      if (!wr.ok) audit(db, actor, 'balance_spend_refund_failed', `${row.order_no} cash ${cashPart}c reversal refused: ${wr.error || 'unknown'} — manual return required`);
    }
    if (pointsSpendRow) {
      const pr = pointsRefund(db, {
        subject: row.subject, amountPoints: pointsPart, refType: 'sub_order', refId: row.order_no,
        idempotencyKey: pointsLeg.revKey, actor,
        note: `points spend reversed: confirm refused (${done.error || 'unknown'})`, now,
      });
      if (!pr.ok) audit(db, actor, 'balance_spend_refund_failed', `${row.order_no} points ${pointsPart} reversal refused: ${pr.error || 'unknown'} — manual return required`);
    }
    audit(db, actor, 'wallet_balance_spend_reversed', `${row.order_no} $${row.amount_usd} — confirm refused (${done.error || 'unknown'}), spend returned`);
    return { ok: false, error: done.error || 'confirm_failed', order: getSubOrder(db, orderNo) };
  }
  audit(db, actor, 'wallet_balance_paid', `${row.order_no} ${row.kind} $${row.amount_usd} from balance${pointsPart ? ` (points ${pointsPart} + cash ${cashPart})` : ''}`);
  return {
    ok: true, order: done.order, state: done.state,
    balanceCents: spend ? spend.balanceCents : (wst ? wst.balanceCents : walletState(db, row.subject, now)?.balanceCents ?? 0),
    pointsSpent: pointsPart,
    balancePoints: pointsState(db, row.subject, now)?.balancePoints ?? 0,
  };
}

// hosted-stop1 renewal recorder (card/hosted channels): cancelled renewal
// row carries the transaction id (single-use), refund flag set, audit
// written, NO cycle extension.
function hostedRetiredRenewal(db, cfg, row, { channel, actor, transactionId }, now) {
  const txn = String(transactionId || '').trim();
  if (txn) {
    const prior = db.prepare('SELECT * FROM sub_orders WHERE charge_id = ?').get(txn);
    if (prior) return { ok: true, retired: true, alreadyPaid: true, order: prior, state: billingState(db, cfg, row.subject, now) };
  } else {
    /* loopcont7: a transaction-less paid event redelivered under a fresh
       event id minted a duplicate refund-pending renewal row every time
       (the pre-retirement 20-day age gate was bypassed by this path).
       Same subject/tier/channel/amount with no charge id inside 20 days
       is the same payment wearing a new envelope — record it once. */
    const prior = db.prepare(`SELECT * FROM sub_orders WHERE kind = 'renewal' AND status = 'cancelled'
        AND charge_id IS NULL AND subject = ? AND tier = ? AND channel = ? AND amount_usd = ?
        AND refund_source = 'hosted_stop_late_payment' AND created_at > ?
      ORDER BY id DESC LIMIT 1`).get(row.subject, row.tier, channel, row.amount_usd, now - 20 * 24 * 3600 * 1000);
    if (prior) return { ok: true, retired: true, alreadyPaid: true, order: prior, state: billingState(db, cfg, row.subject, now) };
  }
  const renewalNo = newOrderNo(db);
  try {
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, charge_id, refund_state, refund_source, refund_flagged_at, created_at, updated_at)
      VALUES (?,?, 'renewal', ?, ?, ?, 'cancelled', ?, 'rollback_pending', 'hosted_stop_late_payment', ?, ?, ?)`).run(
      renewalNo, row.subject, row.tier, row.amount_usd, channel, txn || null, now, now, now);
  } catch { return { ok: true, retired: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) }; }
  audit(db, actor, 'hosted_stop_late_payment_no_entitlement', `${row.order_no} -> ${renewalNo} txn=${txn} via ${channel}-renewal — recorded, no entitlement`);
  return { ok: true, retired: true, order: getSubOrder(db, renewalNo), state: billingState(db, cfg, row.subject, now) };
}

/* loopcont7: a paid event landing on a CLOSED (cancelled/expired) retired
   order. Before this, the Creem/hosted landings answered not_payable ->
   grant_failed -> HTTP 500 with the event unrecorded, so the provider
   retried forever and the money was never booked (the Stars landing
   already records this case since loopcont1). Rules: same transaction =
   replay no-op; a different transaction = a second real payment, booked
   as a cancelled renewal row with refund flag; no transaction recorded
   yet = first late payment, booked on the order itself. Never any
   entitlement. Returns null for non-retired kinds (unchanged refusal). */
function hostedRetiredClosedOrder(db, cfg, row, { channel, actor, transactionId, renewals = true }, now) {
  if (!HOSTED_RETIRED_KINDS.has(row.kind)) return null;
  if (row.status !== 'cancelled' && row.status !== 'expired') return null;
  const txn = String(transactionId || '').trim();
  if (txn && row.charge_id === txn) {
    return { ok: true, retired: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
  }
  if (txn && row.charge_id) {
    const r = hostedRetiredRenewal(db, cfg, row, { channel, actor, transactionId: txn }, now);
    return renewals ? r : { ...r, doublePayment: !r.alreadyPaid };
  }
  if (!txn && row.charge_id) {
    // A payment is already booked on this order and this event carries no
    // transaction id to tell a second payment apart — same stance as the
    // transaction-less age gate: treat as redelivery, book nothing twice.
    return { ok: true, retired: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
  }
  let upd;
  try {
    upd = db.prepare(`UPDATE sub_orders SET charge_id = ?, refund_state = 'rollback_pending',
        refund_source = 'hosted_stop_late_payment', refund_flagged_at = ?, updated_at = ?
      WHERE id = ? AND charge_id IS NULL AND status IN ('cancelled','expired')`).run(txn || null, now, now, row.id);
  } catch { return { ok: true, retired: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) }; }
  if (!upd.changes) {
    const fresh = getSubOrder(db, row.order_no);
    return { ok: true, retired: true, alreadyPaid: true, order: fresh || row, state: billingState(db, cfg, row.subject, now) };
  }
  audit(db, actor, 'hosted_stop_late_payment_no_entitlement',
    `${row.order_no} ${row.kind} ${row.tier || ''} $${row.amount_usd} via ${channel} paid after ${row.status} — recorded, no entitlement granted, refund handling required`);
  return { ok: true, retired: true, order: getSubOrder(db, row.order_no), state: billingState(db, cfg, row.subject, now) };
}

// Stars subscription renewal landing: a NEW charge id on an already-confirmed
// subscribe order is how Telegram's recurring Stars charge arrives (same invoice
// payload, fresh charge, no new order). Classification is deliberately strict —
// the order must be a confirmed Stars subscribe order, the amount must equal the
// original order's Stars amount, the charge must be unused anywhere, and the
// payment must be classified as recurring: either the gateway flags it
// (isRecurring, from successful_payment.is_recurring) or the original order was
// confirmed at least RENEWAL_MIN_AGE_MS ago (a subscription cannot renew minutes
// after it was bought; the gateway flag is the primary signal, the age gate keeps
// renewals landing until the flag is plumbed through). A landed renewal writes
// its own kind='renewal' order row (born confirmed, carrying the new charge id —
// so the charge stays single-use under the same UNIQUE index) and extends the
// paid cycle through applyRenewal. Replay of the same renewal charge is a no-op.
const RENEWAL_MIN_AGE_MS = 25 * 24 * 3600 * 1000;

function applyStarsRenewal(db, cfg, row, { telegramChargeId, amountStars, isRecurring }, now) {
  if (row.kind !== 'subscribe' || row.status !== 'confirmed') return null;
  /* loopnight32: amount was checked only in the unreachable legacy
     block — a wrong-amount charge was recorded as a retired renewal
     and consumed. Replay of the same charge still short-circuits. */
  const priorCharge = db.prepare('SELECT * FROM sub_orders WHERE charge_id = ?').get(String(telegramChargeId));
  if (!priorCharge && Number(amountStars) !== Number(row.amount_stars)) return null;
  // hosted-stop1: a recurring Stars charge after cutover is recorded as a
  // cancelled renewal (charge stays single-use) and grants nothing.
  {
    const prior = db.prepare('SELECT * FROM sub_orders WHERE charge_id = ?').get(String(telegramChargeId));
    if (prior) return { ok: true, retired: true, alreadyPaid: true, order: prior, state: billingState(db, cfg, row.subject, now) };
    const renewalNo = newOrderNo(db);
    try {
      db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, charge_id, refund_state, refund_source, refund_flagged_at, created_at, updated_at)
        VALUES (?,?, 'renewal', ?, ?, ?, 'stars', 'cancelled', ?, 'rollback_pending', 'hosted_stop_late_payment', ?, ?, ?)`).run(
        renewalNo, row.subject, row.tier, row.amount_usd, row.amount_stars, telegramChargeId, now, now, now);
    } catch { return { ok: true, retired: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) }; }
    audit(db, 'internal:stars', 'hosted_stop_late_payment_no_entitlement', `${row.order_no} -> ${renewalNo} charge=${telegramChargeId} via stars-renewal — recorded, no entitlement`);
    return { ok: true, retired: true, order: getSubOrder(db, renewalNo), state: billingState(db, cfg, row.subject, now) };
  }
  if (Number(amountStars) !== Number(row.amount_stars)) return null;
  const priorRenewal = db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(String(telegramChargeId));
  if (priorRenewal) return { ok: true, alreadyRenewed: true, order: priorRenewal, state: billingState(db, cfg, row.subject, now) };
  const chargeUsed = db.prepare('SELECT order_no FROM sub_orders WHERE charge_id = ?').get(String(telegramChargeId));
  if (chargeUsed) return null; // the charge paid a different order — caller answers 409
  const aged = row.confirmed_at && now - Number(row.confirmed_at) >= RENEWAL_MIN_AGE_MS;
  if (!isRecurring && !aged) return null;
  const renewalNo = newOrderNo(db);
  try {
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, amount_stars, channel, status, charge_id, confirmed_at, created_at, updated_at)
      VALUES (?,?, 'renewal', ?, ?, ?, 'stars', 'confirmed', ?, ?, ?, ?)`).run(
      renewalNo, row.subject, row.tier, row.amount_usd, row.amount_stars, telegramChargeId, now, now, now);
  } catch {
    // Lost a race on the charge-id UNIQUE index: the same renewal landed first.
    const landed = db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(String(telegramChargeId));
    if (landed) return { ok: true, alreadyRenewed: true, order: landed, state: billingState(db, cfg, row.subject, now) };
    return null;
  }
  const state = applyRenewal(db, cfg, row.subject, row.tier, { now, actor: 'internal:stars' });
  audit(db, 'internal:stars', 'sub_order_renewed', `${row.order_no} -> ${renewalNo} charge=${telegramChargeId} via ${isRecurring ? 'recurring-flag' : 'aged-order'}`);
  return { ok: true, renewed: true, order: getSubOrder(db, renewalNo), state };
}

// Stars landing: the gateway's verified successful_payment claims the order by charge id —
// one conditional update, replay with the same charge id is a no-op 200, a different charge
// id on a claimed order is a conflict (mirrors the shop mark-paid contract) — EXCEPT a
// Stars subscription renewal, which is a different charge on a confirmed subscribe
// order by design and lands through applyStarsRenewal above.
export function markSubOrderPaidStars(db, cfg, { orderNo, telegramChargeId, amountStars, isRecurring = false } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, status: 404, error: 'not_found' };
  /* loop111: an empty charge id claimed + confirmed with charge_id=''
     (no payment evidence, and '' is not single-use). The internal
     face already requires it; the engine now does too. */
  if (!String(telegramChargeId || '').trim()) return { ok: false, status: 400, error: 'bad_charge_id' };
  if (row.channel !== 'stars') return { ok: false, status: 400, error: 'not_stars_order' };
  if (row.charge_id) {
    if (row.charge_id === telegramChargeId) {
      if (Number(amountStars) !== Number(row.amount_stars)) return { ok: false, status: 400, error: 'amount_mismatch' }; /* loop111 replay amount */
      /* loopnight32: claimed-but-unconfirmed (landing refused: frozen
         wallet / cap race) must RESUME the confirm on replay, like
         the Creem/hosted landings — alreadyPaid stranded the money. */
      if (row.status === 'claimed' || row.status === 'pending') {
        const done = confirmSubOrder(db, cfg, row.order_no, { actor: 'internal:stars' }, now);
        if (!done.ok) return { ok: false, status: 409, error: done.error || 'confirm_failed', order: done.order || row };
        return { ok: true, resumed: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, retired: Boolean(done.retired) };
      }
      return { ok: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
    }
    const renewal = applyStarsRenewal(db, cfg, row, { telegramChargeId, amountStars, isRecurring }, now);
    if (renewal) return renewal;
    /* loopcont7: a second Stars charge on a closed retired order was a
       bare 409 — the money moved and nothing booked it. Record it like
       the hosted channels now do. */
    if ((row.status === 'cancelled' || row.status === 'expired') && HOSTED_RETIRED_KINDS.has(row.kind)) {
      return hostedRetiredRenewal(db, cfg, row, { channel: 'stars', actor: 'internal:stars', transactionId: telegramChargeId }, now);
    }
    return { ok: false, status: 409, error: 'already_paid' };
  }
  // A charge id is single-use across ALL orders (UNIQUE index): if it already paid another
  // order, this is a conflict — classify it here instead of letting the claim UPDATE throw.
  const prior = db.prepare('SELECT order_no FROM sub_orders WHERE charge_id = ?').get(String(telegramChargeId));
  if (prior) return { ok: false, status: 409, error: 'already_paid' };
  if (Number(amountStars) !== Number(row.amount_stars)) return { ok: false, status: 400, error: 'amount_mismatch' };
  /* loopcont1: Stars paid on a cancelled/expired order (the cancel
     exit + lazy expiry above made this reachable from the pay page:
     cancel here, pay in the bot anyway). The money moved — never
     strand it behind a bare 409. Same口径 as the NOWPayments
     late-payment leg: record the charge (stays single-use), flag
     for a human grant-or-refund decision, grant nothing here. */
  if (row.status === 'cancelled' || row.status === 'expired') {
    let upd;
    try {
      upd = db.prepare(`UPDATE sub_orders SET charge_id = ?, refund_state = 'rollback_pending',
          refund_source = 'late_payment_closed_order', refund_flagged_at = ?, updated_at = ?
        WHERE id = ? AND charge_id IS NULL AND status IN ('cancelled','expired')`).run(telegramChargeId, now, now, row.id);
    } catch { return { ok: false, status: 409, error: 'already_paid' }; }
    if (!upd.changes) return { ok: false, status: 409, error: 'not_payable' };
    audit(db, 'internal:stars', 'stars_late_payment_closed_order',
      `${row.order_no} charge=${telegramChargeId} stars=${amountStars} paid after ${row.status} — recorded, manual grant-or-refund decision required`);
    return { ok: true, latePayment: true, order: getSubOrder(db, row.order_no), state: billingState(db, cfg, row.subject, now) };
  }
  if (row.status !== 'pending') return { ok: false, status: 409, error: 'not_payable' };
  let claim;
  try {
    claim = db.prepare(`UPDATE sub_orders SET charge_id = ?, status = 'claimed', updated_at = ?
      WHERE id = ? AND charge_id IS NULL AND status = 'pending'`).run(telegramChargeId, now, row.id);
  } catch {
    // Lost a race on the charge-id UNIQUE index: the charge landed on another order first.
    return { ok: false, status: 409, error: 'already_paid' };
  }
  if (!claim.changes) {
    const fresh = getSubOrder(db, orderNo);
    if (fresh?.charge_id === telegramChargeId) return { ok: true, alreadyPaid: true, order: fresh, state: billingState(db, cfg, row.subject, now) };
    if (fresh?.charge_id) return { ok: false, status: 409, error: 'already_paid' };
    return { ok: false, status: 409, error: 'not_payable' };
  }
  audit(db, 'internal:stars', 'sub_order_mark_paid', `${row.order_no} charge=${telegramChargeId} stars=${amountStars}`);
  const done = confirmSubOrder(db, cfg, row.order_no, { actor: 'internal:stars' }, now);
  /* loopnight32: a refused landing reported ok:true to the gateway. */
  if (!done.ok) return { ok: false, status: 409, error: done.error || 'confirm_failed', order: done.order || getSubOrder(db, row.order_no) };
  return { ok: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, retired: Boolean(done.retired) };
}

// —— Creem card channel (botpay P1) ——
// Attach provider ids learned at checkout creation or from webhook events.
// Only non-empty values overwrite, so a later event carrying fewer ids can
// never erase one we already know.
export function attachCreemCheckout(db, orderNo, { checkoutId = '', subscriptionId = '', customerId = '', orderId = '' } = {}, now = Date.now()) {
  const sets = [];
  const vals = [];
  if (checkoutId) { sets.push('creem_checkout_id = ?'); vals.push(String(checkoutId).slice(0, 256)); }
  if (subscriptionId) { sets.push('creem_subscription_id = ?'); vals.push(String(subscriptionId).slice(0, 256)); }
  if (customerId) { sets.push('creem_customer_id = ?'); vals.push(String(customerId).slice(0, 256)); }
  if (orderId) { sets.push('creem_order_id = ?'); vals.push(String(orderId).slice(0, 256)); }
  if (!sets.length) return getSubOrder(db, orderNo);
  db.prepare(`UPDATE sub_orders SET ${sets.join(', ')}, updated_at = ? WHERE order_no = ?`).run(...vals, now, String(orderNo));
  return getSubOrder(db, orderNo);
}

// Creem renewal landing (mirrors the Stars discipline): a subscription.paid
// event on an ALREADY-confirmed card order is a renewal cycle. It lands
// only with evidence of a NEW payment — a transaction id never used on any
// order (stored on the renewal row's charge_id, so the UNIQUE index keeps
// it single-use), or, when the event carries no transaction id, an order
// old enough to have completed a cycle (20 days; slightly under the Stars
// 25 — Creem's paid event is itself a provider-asserted payment, the age
// gate only backstops transaction-less replays wearing a fresh event id).
// Anything else is a duplicate delivery and lands nothing.
const CREEM_RENEWAL_MIN_AGE_MS = 20 * 24 * 3600 * 1000;

function applyCreemRenewal(db, cfg, row, { transactionId }, now) {
  if (row.kind !== 'subscribe' || row.status !== 'confirmed') return null;
  return hostedRetiredRenewal(db, cfg, row, { channel: 'card', actor: 'creem:webhook', transactionId }, now);
  const txn = String(transactionId || '').trim();
  if (txn) {
    const priorRenewal = db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(txn);
    if (priorRenewal) return { ok: true, alreadyRenewed: true, order: priorRenewal, state: billingState(db, cfg, row.subject, now) };
    const chargeUsed = db.prepare('SELECT order_no FROM sub_orders WHERE charge_id = ?').get(txn);
    if (chargeUsed) return null;
  } else if (!(row.confirmed_at && now - Number(row.confirmed_at) >= CREEM_RENEWAL_MIN_AGE_MS)) {
    return null;
  }
  const renewalNo = newOrderNo(db);
  try {
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, charge_id, creem_subscription_id, confirmed_at, created_at, updated_at)
      VALUES (?,?, 'renewal', ?, ?, 'card', 'confirmed', ?, ?, ?, ?, ?)`).run(
      renewalNo, row.subject, row.tier, row.amount_usd, txn || null, row.creem_subscription_id || '', now, now, now);
  } catch {
    const landed = txn ? db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(txn) : null;
    if (landed) return { ok: true, alreadyRenewed: true, order: landed, state: billingState(db, cfg, row.subject, now) };
    return null;
  }
  const state = applyRenewal(db, cfg, row.subject, row.tier, { now, actor: 'creem:webhook' });
  audit(db, 'creem:webhook', 'sub_order_renewed', `${row.order_no} -> ${renewalNo} via creem`);
  return { ok: true, renewed: true, order: getSubOrder(db, renewalNo), state };
}

// Creem landing: the signed webhook's subscription.paid is the ONLY card
// event that moves money into entitlements. First payment: claim the
// pending order with one conditional update, then confirm through the
// single gate. Payment on a confirmed order: renewal landing above.
// Everything else (cancelled/expired orders, foreign channels) is refused
// without side effects — the webhook face still answers 200 and records
// the event, because a refused grant is a business fact, not a delivery
// failure worth retrying.
export function markSubOrderPaidCreem(db, cfg, { orderNo, subscriptionId = '', customerId = '', transactionId = '' } = {}, now = Date.now()) {
  let row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.channel !== 'card') return { ok: false, error: 'not_card_order' };
  if (subscriptionId || customerId) {
    attachCreemCheckout(db, orderNo, { subscriptionId, customerId }, now);
    row = getSubOrder(db, orderNo) || row;
  }
  if (row.status === 'confirmed') {
    // The first payment's transaction id sits on the order (charge_id), so
    // a redelivery of THAT payment — under any event id — is recognized
    // before the renewal classification ever sees it.
    if (row.charge_id && transactionId && row.charge_id === String(transactionId)) {
      return { ok: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
    }
    const renewal = applyCreemRenewal(db, cfg, row, { transactionId }, now);
    if (renewal) return renewal;
    return { ok: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
  }
  if (row.status === 'claimed' && transactionId && row.charge_id === String(transactionId)) {
    // Resume: a previous delivery claimed this order with THIS transaction
    // but died before the gate finished. Confirming again is idempotent —
    // the retry converges instead of stranding the payment (Fable review
    // 2026-11-30, finding 1).
    const done = confirmSubOrder(db, cfg, row.order_no, { actor: 'creem:webhook' }, now);
    if (!done.ok) return done;
    return { ok: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, resumed: true, retired: Boolean(done.retired) };
  }
  if (row.status !== 'pending') {
    const closed = hostedRetiredClosedOrder(db, cfg, row, { channel: 'card', actor: 'creem:webhook', transactionId }, now);
    if (closed) return closed;
    const late24 = latePaymentClosedOrder(db, row, { channel: 'card', actor: 'creem:webhook', transactionId }, now); /* loopcont24 */
    if (late24) return late24;
    return { ok: false, error: 'not_payable' };
  }
  // Claim + record the paying transaction in one conditional update (the
  // charge_id UNIQUE index keeps one transaction from ever paying twice,
  // across all orders — same discipline as the Stars landing).
  let claim;
  try {
    claim = db.prepare(`UPDATE sub_orders SET status = 'claimed', charge_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'`)
      .run(transactionId ? String(transactionId) : null, now, row.id);
  } catch {
    return { ok: false, error: 'already_paid' };
  }
  if (!claim.changes) {
    const fresh = getSubOrder(db, orderNo);
    if (fresh?.status === 'confirmed') return { ok: true, alreadyPaid: true, order: fresh, state: billingState(db, cfg, fresh.subject, now) };
    return { ok: false, error: 'not_payable' };
  }
  audit(db, 'creem:webhook', 'sub_order_mark_paid', `${row.order_no} via creem`);
  const done = confirmSubOrder(db, cfg, row.order_no, { actor: 'creem:webhook' }, now);
  if (!done.ok) {
    // Roll the claim back: the webhook answers non-200, Creem retries, and
    // the retry must find the order payable — never stranded in 'claimed'.
    db.prepare(`UPDATE sub_orders SET status = 'pending', charge_id = NULL, updated_at = ? WHERE order_no = ? AND status = 'claimed' AND charge_id IS ?`)
      .run(Date.now(), row.order_no, transactionId ? String(transactionId) : null);
    return done;
  }
  return { ok: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, retired: Boolean(done.retired) };
}

// —— Hosted-provider landing shared by Waffo + NOWPayments (botpay dual-track) ——
// The Creem landing above stays as-is (P1, production-shaped); the two
// channels added by the dual-track batch share this twin, parameterized by
// channel + audit actor. The discipline is identical: the provider's paid
// assertion claims the pending order with ONE conditional update that also
// records the paying transaction on charge_id (the UNIQUE index keeps one
// transaction from ever paying twice, across all orders), then entitlement
// flows through the single confirmSubOrder gate — never around it.
// `renewals` differs per provider truth: Waffo sells real subscriptions,
// so a NEW transaction on a confirmed order is a renewal cycle (same
// landing as Creem's, same 20-day transaction-less age backstop);
// NOWPayments sells one-time purchases, so a second, different payment on
// a confirmed order is NOT a renewal — it is a double payment, audited for
// manual handling and granted nothing.
const HOSTED_RENEWAL_MIN_AGE_MS = 20 * 24 * 3600 * 1000;

function applyHostedRenewal(db, cfg, row, { channel, actor, transactionId }, now) {
  if (row.kind !== 'subscribe' || row.status !== 'confirmed') return null;
  return hostedRetiredRenewal(db, cfg, row, { channel, actor, transactionId }, now);
  const txn = String(transactionId || '').trim();
  if (txn) {
    const priorRenewal = db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(txn);
    if (priorRenewal) return { ok: true, alreadyRenewed: true, order: priorRenewal, state: billingState(db, cfg, row.subject, now) };
    const chargeUsed = db.prepare('SELECT order_no FROM sub_orders WHERE charge_id = ?').get(txn);
    if (chargeUsed) return null;
  } else if (!(row.confirmed_at && now - Number(row.confirmed_at) >= HOSTED_RENEWAL_MIN_AGE_MS)) {
    return null;
  }
  const renewalNo = newOrderNo(db);
  try {
    db.prepare(`INSERT INTO sub_orders (order_no, subject, kind, tier, amount_usd, channel, status, charge_id, confirmed_at, created_at, updated_at)
      VALUES (?,?, 'renewal', ?, ?, ?, 'confirmed', ?, ?, ?, ?)`).run(
      renewalNo, row.subject, row.tier, row.amount_usd, channel, txn || null, now, now, now);
  } catch {
    const landed = txn ? db.prepare("SELECT * FROM sub_orders WHERE charge_id = ? AND kind = 'renewal'").get(txn) : null;
    if (landed) return { ok: true, alreadyRenewed: true, order: landed, state: billingState(db, cfg, row.subject, now) };
    return null;
  }
  const state = applyRenewal(db, cfg, row.subject, row.tier, { now, actor });
  audit(db, actor, 'sub_order_renewed', `${row.order_no} -> ${renewalNo} via ${channel}`);
  return { ok: true, renewed: true, order: getSubOrder(db, renewalNo), state };
}

/* loopcont24: a hosted-provider payment landing on a CLOSED
   (cancelled/expired) non-retired order — wallet top-up / plugin —
   answered not_payable, which the NOWPayments/Waffo faces turned
   into grant_failed + HTTP 500: the provider retried forever and
   the money was never booked (the Stars landing records this case
   since loopcont1, retired kinds since loopcont7). Same口径 here:
   record the charge (stays single-use), flag rollback_pending for
   a human grant-or-refund decision, grant nothing, answer ok so
   the provider stops retrying. Claimed orders are NOT handled
   here: a different transaction on a claimed order keeps the
   not_payable refusal so the provider retry can land once the
   first claim confirms (then it is a confirmed double payment)
   or rolls back to pending — answering ok would burn the retry.
   Returns null when the order is not closed. */
export function latePaymentClosedOrder(db, row, { channel, actor, transactionId = '' } = {}, now = Date.now()) {
  const txn = String(transactionId || '').trim();
  if (row.status !== 'cancelled' && row.status !== 'expired') return null;
  if (txn && row.charge_id === txn) return { ok: true, latePayment: true, alreadyPaid: true, order: row };
  if (txn && row.charge_id) {
    audit(db, actor, 'sub_order_double_payment', `${row.order_no} second transaction=${txn} on a ${row.status} ${channel} order — manual handling, nothing granted`);
    return { ok: true, latePayment: true, doublePayment: true, order: row };
  }
  if (txn) {
    const prior = db.prepare('SELECT order_no FROM sub_orders WHERE charge_id = ?').get(txn);
    if (prior) {
      audit(db, actor, 'sub_order_double_payment', `${row.order_no} transaction=${txn} already booked on ${prior.order_no} — nothing granted twice`);
      return { ok: true, latePayment: true, alreadyPaid: true, order: row };
    }
  }
  let upd;
  try {
    upd = db.prepare(`UPDATE sub_orders SET charge_id = ?, refund_state = 'rollback_pending',
        refund_source = 'late_payment_closed_order', refund_flagged_at = ?, updated_at = ?
      WHERE id = ? AND charge_id IS NULL AND status IN ('cancelled','expired')`).run(txn || null, now, now, row.id);
  } catch { return { ok: true, latePayment: true, alreadyPaid: true, order: getSubOrder(db, row.order_no) || row }; }
  if (!upd.changes) return { ok: true, latePayment: true, alreadyPaid: true, order: getSubOrder(db, row.order_no) || row };
  audit(db, actor, 'late_payment_closed_order',
    `${row.order_no} ${row.kind} $${row.amount_usd} via ${channel} txn=${txn} paid after ${row.status} — recorded, manual grant-or-refund decision required`);
  return { ok: true, latePayment: true, order: getSubOrder(db, row.order_no) };
}

export function markSubOrderPaidHosted(db, cfg, { orderNo, channel, actor, transactionId = '', renewals = false } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.channel !== channel) return { ok: false, error: 'wrong_channel' };
  const txn = String(transactionId || '').trim();
  if (row.status === 'confirmed') {
    // The first payment's transaction id sits on the order (charge_id), so
    // a redelivery of THAT payment is recognized before anything else.
    if (row.charge_id && txn && row.charge_id === txn) {
      return { ok: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
    }
    if (renewals) {
      const renewal = applyHostedRenewal(db, cfg, row, { channel, actor, transactionId: txn }, now);
      if (renewal) return renewal;
      return { ok: true, alreadyPaid: true, order: row, state: billingState(db, cfg, row.subject, now) };
    }
    // One-time channel: a different transaction on a confirmed order is a
    // double payment — audit it for manual handling, grant nothing.
    /* loopcont7: on a RETIRED kind the second payment is real money with
       no entitlement behind it — book the refund-pending row too, not
       just the audit line (renewal channels already did). */
    if (txn && HOSTED_RETIRED_KINDS.has(row.kind)) {
      const r = hostedRetiredRenewal(db, cfg, row, { channel, actor, transactionId: txn }, now);
      audit(db, actor, 'sub_order_double_payment', `${row.order_no} second transaction=${txn} on a confirmed ${channel} order — recorded for refund, nothing granted`);
      return { ...r, doublePayment: !r.alreadyPaid };
    }
    if (txn) audit(db, actor, 'sub_order_double_payment', `${row.order_no} second transaction=${txn} on a confirmed ${channel} order — manual handling, nothing granted`);
    return { ok: true, alreadyPaid: true, doublePayment: Boolean(txn), order: row, state: billingState(db, cfg, row.subject, now) };
  }
  if (row.status === 'claimed' && txn && row.charge_id === txn) {
    // Resume (see the Creem landing): a previous delivery claimed this
    // order with THIS transaction but died before the gate finished.
    const done = confirmSubOrder(db, cfg, row.order_no, { actor }, now);
    if (!done.ok) return done;
    return { ok: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, resumed: true, retired: Boolean(done.retired) };
  }
  if (row.status !== 'pending') {
    const closed = hostedRetiredClosedOrder(db, cfg, row, { channel, actor, transactionId: txn, renewals }, now);
    if (closed) return closed;
    const late24 = latePaymentClosedOrder(db, row, { channel, actor, transactionId: txn }, now); /* loopcont24 */
    if (late24) return late24;
    return { ok: false, error: 'not_payable' };
  }
  let claim;
  try {
    claim = db.prepare(`UPDATE sub_orders SET status = 'claimed', charge_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'`)
      .run(txn || null, now, row.id);
  } catch {
    return { ok: false, error: 'already_paid' };
  }
  if (!claim.changes) {
    const fresh = getSubOrder(db, orderNo);
    if (fresh?.status === 'confirmed') return { ok: true, alreadyPaid: true, order: fresh, state: billingState(db, cfg, fresh.subject, now) };
    return { ok: false, error: 'not_payable' };
  }
  audit(db, actor, 'sub_order_mark_paid', `${row.order_no} via ${channel}`);
  const done = confirmSubOrder(db, cfg, row.order_no, { actor }, now);
  if (!done.ok) {
    // Roll the claim back so the provider's retry finds the order payable
    // (Fable review 2026-11-30, finding 1).
    db.prepare(`UPDATE sub_orders SET status = 'pending', charge_id = NULL, updated_at = ? WHERE order_no = ? AND status = 'claimed' AND charge_id IS ?`)
      .run(Date.now(), row.order_no, txn || null);
    return done;
  }
  return { ok: true, order: done.order, state: done.state || (done.retired ? billingState(db, cfg, row.subject, now) : undefined) /* loopcont7: billingState ensure-inserts a subscriptions row — never on the plugin/topup path */, retired: Boolean(done.retired) };
}

// Attach provider ids for the dual-track channels (only non-empty values
// overwrite, same rule as attachCreemCheckout).
export function attachWaffoCheckout(db, orderNo, { sessionId = '', waffoOrderId = '' } = {}, now = Date.now()) {
  const sets = [];
  const vals = [];
  if (sessionId) { sets.push('waffo_session_id = ?'); vals.push(String(sessionId).slice(0, 256)); }
  if (waffoOrderId) { sets.push('waffo_order_id = ?'); vals.push(String(waffoOrderId).slice(0, 256)); }
  if (!sets.length) return getSubOrder(db, orderNo);
  db.prepare(`UPDATE sub_orders SET ${sets.join(', ')}, updated_at = ? WHERE order_no = ?`).run(...vals, now, String(orderNo));
  return getSubOrder(db, orderNo);
}

export function attachNowPaymentsInvoice(db, orderNo, { invoiceId = '', paymentId = '', paymentAuthoritative = false } = {}, now = Date.now()) {
  const sets = [];
  const vals = [];
  if (invoiceId) { sets.push('np_invoice_id = ?'); vals.push(String(invoiceId).slice(0, 256)); }
  if (paymentId) {
    // np_payment_id is forensic: progress IPNs may only fill an empty slot
    // (first-write-wins), the settling `finished` IPN overwrites — a later
    // progress event must never mask which payment actually settled
    // (Fable review 2026-11-30, finding 6). charge_id stays authoritative.
    sets.push(paymentAuthoritative ? 'np_payment_id = ?' : 'np_payment_id = COALESCE(np_payment_id, ?)');
    vals.push(String(paymentId).slice(0, 256));
  }
  if (!sets.length) return getSubOrder(db, orderNo);
  db.prepare(`UPDATE sub_orders SET ${sets.join(', ')}, updated_at = ? WHERE order_no = ?`).run(...vals, now, String(orderNo));
  return getSubOrder(db, orderNo);
}

// Refund/dispute landing — the flag half of the rollback story: the event
// is recognized, the order is flagged refund_state='rollback_pending', and
// an audit row is written so HQ sees it (the HQ sub-orders page surfaces
// the flag and the sidebar badge counts it). The flag itself revokes
// nothing; executeSubOrderRollback below is the execution half, and the
// channel handlers run both back to back via handleSubOrderRefund.
export function flagSubOrderRefundPending(db, orderNo, { source = 'refund', eventId = '', refundId = '', amountUsd = null, actor = 'creem:webhook' } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  /* loopnight32: Infinity/NaN refund amounts poisoned the partial-
     refund comparison in the rollback executor. */
  const refundAmt = amountUsd === null || amountUsd === undefined ? null : Number(amountUsd);
  if (refundAmt !== null && (!Number.isFinite(refundAmt) || refundAmt < 0)) return { ok: false, error: 'bad_amount', order: row };
  if (row.refund_state === 'rollback_pending') {
    /* loop111: a partial refund flagged first, then the FULL refund
       event, was alreadyFlagged-ignored — the stored partial amount
       deferred the rollback forever. Keep the largest reported
       refund amount (full-after-partial now executes). */
    if (refundAmt !== null && (row.refund_amount_usd === null || row.refund_amount_usd === undefined
      || refundAmt > Number(row.refund_amount_usd))) {
      db.prepare(`UPDATE sub_orders SET refund_amount_usd = ?, refund_source = ?, refund_event_id = ?, updated_at = ?
        WHERE id = ? AND refund_state = 'rollback_pending'`).run(
        refundAmt, String(source || 'refund').slice(0, 64), String(eventId || refundId || '').slice(0, 256), now, row.id);
      audit(db, actor, 'sub_order_refund_amount_updated', `${row.order_no} refund amount ${row.refund_amount_usd ?? ''} -> ${refundAmt}`);
      return { ok: true, alreadyFlagged: true, amountUpdated: true, order: getSubOrder(db, orderNo) };
    }
    return { ok: true, alreadyFlagged: true, order: row };
  }
  if (row.refund_state === 'rolled_back') return { ok: true, alreadyRolledBack: true, order: row };
  if (row.refund_state === 'rolling_back') return { ok: true, inProgress: true, order: row };
  if (row.status !== 'confirmed' && row.status !== 'claimed') return { ok: true, notApplicable: true, order: row };
  const upd = db.prepare(`UPDATE sub_orders SET refund_state = 'rollback_pending', refund_source = ?, refund_event_id = ?, refund_amount_usd = ?, refund_flagged_at = ?, updated_at = ?
    WHERE id = ? AND (refund_state IS NULL OR refund_state = '')`).run(
    String(source || 'refund').slice(0, 64), String(eventId || refundId || '').slice(0, 256), refundAmt, now, now, row.id);
  if (!upd.changes) {
    const fresh = getSubOrder(db, orderNo);
    if (fresh?.refund_state === 'rollback_pending') return { ok: true, alreadyFlagged: true, order: fresh };
    if (fresh?.refund_state === 'rolled_back') return { ok: true, alreadyRolledBack: true, order: fresh };
    if (fresh?.refund_state === 'rolling_back') return { ok: true, inProgress: true, order: fresh };
    return { ok: false, error: 'flag_failed' };
  }
  audit(db, actor, 'sub_order_refund_pending',
    `${row.order_no} source=${source} event=${eventId || refundId || ''} amount=${amountUsd ?? ''} — flagged; automatic rollback executes next, deferred cases stay for HQ`);
  return { ok: true, flagged: true, order: getSubOrder(db, orderNo) };
}

// Refund rollback execution — the second half of the rollback story
// (golive batch, 2026-12-02; one implementation for every channel —
// Creem, Waffo and NOWPayments all land here through handleSubOrderRefund,
// and the HQ sub-orders page runs the same function by hand for orders
// the webhook path deferred). Reverses exactly what confirmSubOrder
// granted, per kind, through the ledgers' own primitives:
//  - subscribe / renewal: billing.rollbackPaidTier — one paid cycle is
//    cut from the period, and if that ends the entitlement the unused
//    part of the current round's paid grant is clawed back.
//  - payg: the extinguished debt is restored (billing.restorePaygDebt).
//  - plugin: the entitlement row is revoked (status + revoked_at +
//    reason; the license key stops resolving as active).
//  - wallet_topup: wallet.walletReverseTopup claws the unspent balance
//    back (a spent remainder flags/freezes the wallet per its own rules).
// A 'claimed' (never confirmed) order granted nothing, so its rollback
// is a plain cancel. Two cases DEFER to HQ instead of executing — the
// flag is released back to 'rollback_pending' and an audit row says why:
// a partial refund (never revoke a whole entitlement for part of the
// money) and a subscribe order whose tier the account has since moved
// past (cutting the period would revoke a different order's value).
// Idempotency: the state machine '' -> rollback_pending -> rolling_back
// -> rolled_back is CAS-guarded at both steps, and every effect is
// itself idempotent (round-keyed clawback ledger row, audit-keyed payg
// restore, status-transition plugin revoke, wallet reverse key), so a
// crash mid-execution resumes and converges on the provider's retry.
export function executeSubOrderRollback(db, cfg, orderNo, { actor = 'billing:rollback', now = Date.now() } = {}) {
  let row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.refund_state === 'rolled_back') return { ok: true, alreadyRolledBack: true, order: row };
  if (row.refund_state !== 'rollback_pending' && row.refund_state !== 'rolling_back') {
    return { ok: true, notApplicable: true, order: row };
  }
  if (row.refund_amount_usd !== null && row.refund_amount_usd !== undefined
    && Number(row.refund_amount_usd) < Number(row.amount_usd) - 0.001) {
    audit(db, actor, 'sub_order_rollback_deferred',
      `${row.order_no} partial refund $${row.refund_amount_usd} of $${row.amount_usd} — manual review, entitlement untouched`);
    return { ok: true, deferred: 'partial_refund', order: row };
  }
  if (row.refund_state === 'rollback_pending') {
    const claim = db.prepare(`UPDATE sub_orders SET refund_state = 'rolling_back', updated_at = ?
      WHERE id = ? AND refund_state = 'rollback_pending'`).run(now, row.id);
    if (!claim.changes) {
      const fresh = getSubOrder(db, orderNo);
      return fresh?.refund_state === 'rolled_back'
        ? { ok: true, alreadyRolledBack: true, order: fresh }
        : { ok: true, inProgress: true, order: fresh };
    }
    row = getSubOrder(db, orderNo);
  }
  const effects = {};
  try {
    if (row.status === 'claimed') {
      db.prepare(`UPDATE sub_orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'claimed'`).run(now, row.id);
      effects.cancelledClaim = true;
    } else if (row.status === 'confirmed') {
      if (row.kind === 'subscribe' || row.kind === 'renewal') {
        const sub = db.prepare('SELECT tier FROM subscriptions WHERE subject = ?').get(resolveSubject(db, row.subject));
        const curTier = sub?.tier || 'free';
        if (curTier !== 'free' && row.tier && curTier !== row.tier) {
          db.prepare(`UPDATE sub_orders SET refund_state = 'rollback_pending', updated_at = ?
            WHERE id = ? AND refund_state = 'rolling_back'`).run(now, row.id);
          audit(db, actor, 'sub_order_rollback_deferred',
            `${row.order_no} tier moved ${row.tier} -> ${curTier} — manual review, entitlement untouched`);
          return { ok: true, deferred: 'tier_moved', order: getSubOrder(db, orderNo) };
        }
        effects.tier = rollbackPaidTier(db, cfg, row.subject, { now, actor, orderRef: row.order_no, orderTier: row.tier });
      } else if (row.kind === 'payg') {
        const done = db.prepare("SELECT id FROM audit_log WHERE action = 'sub_order_rollback_payg' AND detail LIKE ?")
          .get(`${row.order_no} %`);
        if (!done) {
          const owed = restorePaygDebt(db, row.subject, Number(row.amount_usd), now);
          audit(db, actor, 'sub_order_rollback_payg', `${row.order_no} restored payg debt $${row.amount_usd} (owed now $${owed})`);
          effects.paygRestoredUsd = Number(row.amount_usd);
        }
      } else if (row.kind === 'plugin') {
        // loopfix7: suspended entitlements revoke too — refunding a
        // suspended plugin left the key able to return to active.
        const upd = db.prepare(`UPDATE plugin_entitlements SET status = 'revoked', revoked_at = ?, revoke_reason = ?
          WHERE order_no = ? AND status IN ('active', 'suspended')`)
          .run(now, `refund rollback (${row.refund_source || 'refund'})`, row.order_no);
        effects.pluginRevoked = upd.changes > 0;
      } else if (row.kind === 'wallet_topup') {
        const rev = walletReverseTopup(db, {
          subject: row.subject, topupIdempotencyKey: `suborder:${row.order_no}`,
          actor, note: `refund rollback of top-up order ${row.order_no}`, now,
        });
        if (!rev.ok) return { ok: false, error: rev.error || 'wallet_reverse_failed', order: row };
        effects.wallet = { clawedCents: rev.clawedCents, shortfallCents: rev.shortfallCents };
        /* loop111: a partly-spent top-up shortfall closed the order
           rolled_back (points defer, wallet did not) — the HQ queue
           badge counts rollback_pending, so the unclawed remainder
           vanished from view. Defer like points. */
        if (rev.shortfallCents > 0) {
          db.prepare(`UPDATE sub_orders SET refund_state = 'rollback_pending', updated_at = ?
            WHERE id = ? AND refund_state = 'rolling_back'`).run(now, row.id);
          audit(db, actor, 'sub_order_rollback_deferred',
            `${row.order_no} wallet top-up partly spent: clawed ${rev.clawedCents}c, ${rev.shortfallCents}c already spent — manual review`);
          return { ok: true, deferred: 'wallet_partly_spent', effects, order: getSubOrder(db, orderNo) };
        }
      } else if (row.kind === 'points_pack') {
        // Points pack rollback (T-202 design section 5): claw back what
        // of the grant is still unspent. A shortfall means part of the
        // pack was already consumed as services — the money went out
        // through the provider, the value is gone — so the rollback
        // DEFERS to HQ (same posture as tier_moved): the clawed part
        // stays clawed, the order returns to rollback_pending with the
        // spent figure in the audit line for manual adjudication.
        const rev = pointsReverseGrant(db, {
          subject: row.subject, grantIdempotencyKey: `suborder:${row.order_no}`,
          actor, note: `refund rollback of points pack order ${row.order_no}`, now,
        });
        if (!rev.ok) return { ok: false, error: rev.error || 'points_reverse_failed', order: row };
        effects.points = { clawedPoints: rev.clawedPoints, shortfallPoints: rev.shortfallPoints };
        if (rev.shortfallPoints > 0) {
          db.prepare(`UPDATE sub_orders SET refund_state = 'rollback_pending', updated_at = ?
            WHERE id = ? AND refund_state = 'rolling_back'`).run(now, row.id);
          audit(db, actor, 'sub_order_rollback_deferred',
            `${row.order_no} points partly spent: clawed ${rev.clawedPoints} of the pack, ${rev.shortfallPoints} points already consumed — manual review`);
          return { ok: true, deferred: 'points_partly_spent', effects, order: getSubOrder(db, orderNo) };
        }
      } else {
        /* loop111: an unknown kind fell through every branch and was
           marked rolled_back revoking nothing. Defer for HQ. */
        db.prepare(`UPDATE sub_orders SET refund_state = 'rollback_pending', updated_at = ?
          WHERE id = ? AND refund_state = 'rolling_back'`).run(now, row.id);
        audit(db, actor, 'sub_order_rollback_deferred',
          `${row.order_no} unknown kind ${row.kind} — manual review, nothing revoked`);
        return { ok: true, deferred: 'unknown_kind', effects, order: getSubOrder(db, orderNo) };
      }
    }
  } catch (e) {
    return { ok: false, error: 'rollback_exception', detail: String(e?.message || e), order: row };
  }
  const fin = db.prepare(`UPDATE sub_orders SET refund_state = 'rolled_back', refund_rolled_back_at = ?, updated_at = ?
    WHERE id = ? AND refund_state = 'rolling_back'`).run(now, now, row.id);
  if (!fin.changes) {
    const fresh = getSubOrder(db, orderNo);
    return { ok: true, alreadyRolledBack: fresh?.refund_state === 'rolled_back', order: fresh };
  }
  audit(db, actor, 'sub_order_rolled_back',
    `${row.order_no} ${row.kind} ${row.tier || ''} $${row.amount_usd} via ${row.channel} source=${row.refund_source || ''} effects=${JSON.stringify(effects)}`);
  return { ok: true, executed: true, effects, order: getSubOrder(db, orderNo) };
}

// The one refund entry point every channel handler calls: flag, then
// execute. A failure in either half reports ok:false so the caller can
// answer non-200 and the provider's retry re-runs the (idempotent) pair.
export function handleSubOrderRefund(db, cfg, orderNo, flagArgs = {}, now = Date.now()) {
  const f = flagSubOrderRefundPending(db, orderNo, flagArgs, now);
  if (!f.ok) return { ok: false, stage: 'flag', error: f.error || 'flag_failed' };
  if (f.notApplicable) return { ok: true, stage: 'flag', notApplicable: true };
  if (f.alreadyRolledBack) return { ok: true, stage: 'rollback', alreadyRolledBack: true };
  if (f.inProgress) return { ok: true, stage: 'rollback', inProgress: true };
  const rb = executeSubOrderRollback(db, cfg, orderNo, { actor: flagArgs.actor || 'billing:rollback', now });
  if (!rb.ok) return { ok: false, stage: 'rollback', error: rb.error || 'rollback_failed' };
  return { ok: true, stage: 'rollback', flagged: Boolean(f.flagged), alreadyFlagged: Boolean(f.alreadyFlagged), ...rb };
}

// Chain claim: the user submits the tx hash for their order. The hash is written with one
// conditional update guarded by the UNIQUE index — a hash already attached to any order
// (including a race) fails the write and the claim is refused.
export function claimSubOrderTx(db, orderNo, { txHash, subject } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (subject && resolveSubject(db, row.subject) !== resolveSubject(db, subject)) return { ok: false, error: 'not_owner' };
  if (row.channel !== 'chain') return { ok: false, error: 'not_chain_order' };
  if (row.status !== 'pending') return { ok: false, error: 'not_claimable' };
  let tx = String(txHash || '').trim();
  /* loopnight32: hex tx hashes are case-insensitive — upper/lower
     spellings of one payment claimed two orders past the UNIQUE index. */
  if (/^0x[0-9a-fA-F]+$/.test(tx) || /^[0-9a-fA-F]{64}$/.test(tx)) tx = tx.toLowerCase();
  if (tx.length < 16 || tx.length > 128) return { ok: false, error: 'bad_tx' };
  try {
    const upd = db.prepare(`UPDATE sub_orders SET tx_hash = ?, status = 'claimed', updated_at = ?
      WHERE id = ? AND status = 'pending' AND tx_hash IS NULL`).run(tx, now, row.id);
    if (!upd.changes) return { ok: false, error: 'not_claimable' };
  } catch {
    return { ok: false, error: 'tx_reused' };
  }
  audit(db, `subject:${row.subject}`, 'sub_order_tx_claimed', `${row.order_no} tx=${tx.slice(0, 16)}…`);
  return { ok: true, order: getSubOrder(db, orderNo) };
}

export function cancelSubOrder(db, orderNo, { subject, actor = 'billing' } = {}, now = Date.now()) {
  const row = getSubOrder(db, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  if (subject && resolveSubject(db, row.subject) !== resolveSubject(db, subject)) return { ok: false, error: 'not_owner' };
  if (row.status !== 'pending') return { ok: false, error: 'not_cancellable' };
  /* loopcont1: CAS — the unconditional UPDATE could cancel an order
     a payment had just claimed/confirmed between the read and here. */
  const upd = db.prepare("UPDATE sub_orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'").run(now, row.id);
  if (!upd.changes) return { ok: false, error: 'not_cancellable' };
  audit(db, actor, 'sub_order_cancelled', row.order_no);
  return { ok: true, order: getSubOrder(db, orderNo) };
}

export function orderView(row) {
  if (!row) return null;
  return {
    orderNo: row.order_no, subject: row.subject, kind: row.kind, tier: row.tier, pluginId: row.plugin_id || '',
    amountUsd: Number(row.amount_usd), amountStars: row.amount_stars ? Number(row.amount_stars) : null,
    channel: row.channel, chain: row.chain, payAddress: row.pay_address,
    uniqueAmountUsd: row.unique_amount_usd ? Number(row.unique_amount_usd) : null,
    memoCode: row.memo_code, status: row.status,
    refundState: row.refund_state || '',
    creemCheckoutId: row.creem_checkout_id || '', creemSubscriptionId: row.creem_subscription_id || '',
    waffoSessionId: row.waffo_session_id || '', waffoOrderId: row.waffo_order_id || '',
    npInvoiceId: row.np_invoice_id || '', npPaymentId: row.np_payment_id || '',
    createdAt: Number(row.created_at), confirmedAt: row.confirmed_at ? Number(row.confirmed_at) : null,
  };
}
