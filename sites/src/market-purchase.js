// In-conversation plugin purchase + developer status (T-176 batch 2,
// 2026-12-02): the server half behind the chat faces registered in
// pages-chat.js —
//
//   GET  /agent/market/purchase/:pluginId   the purchase card's view
//   POST /agent/market/purchase/order       { pluginId, channel }
//   GET  /agent/market/purchase/order/:no   owner-only order status
//   GET  /agent/market/submissions          the caller's own submissions
//
// All four are always on (same as the batch-1 drawer faces; the
// former marketChat switch was removed 2026-12-03) and none of them
// is gated by reviewHide: the conversation is the sanctioned
// storefront while the market pages stay hidden.
//
// Money discipline: this module never moves money itself. Orders are
// minted by createPluginOrder and settled ONLY through the existing
// gates — Stars / NOWPayments land via mark-paid / the signed IPN into
// confirmSubOrder, balance settles through paySubOrderWithBalance
// (wallet spend -> the same single confirm gate -> the entitlement
// grant). The purchase card the AI triggers ([plugin_purchase_
// required]) and the drawer's buy button call these exact faces, so
// there is one card, one gate, no second path. The AI never pays:
// every leg here starts from the signed-in user's own click.
import { publishedPlugin, pluginDisplayName, processSubmission } from './pages-plugin.js';
import { pick } from './i18n.js';
import {
  createPluginOrder, getSubOrder, activeEntitlement, expireStaleSubOrder,
  paySubOrderWithBalance, cancelSubOrder, attachNowPaymentsInvoice,
} from './sub-orders.js';
import { siteSubject, resolveSubject } from './billing.js';
import { walletState } from './wallet.js';
import { nowPaymentsEnabled, createNowPaymentsInvoice, nowPaymentsInvoiceUrl } from './nowpayments.js';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight29 */

// Same bot the market pages' Stars leg deep-links to (pages-plugin.js
// AI_BOT_USERNAME): the gateway claims sub_<orderNo> for the buyer.
const AI_BOT_USERNAME = 'botworkai';

function jsonField(v, dflt) {
  if (v == null || v === '') return dflt;
  if (typeof v === 'object') return v;
  try { const p = JSON.parse(v); return p ?? dflt; } catch { return dflt; }
}

// The purchase card's whole world for one plugin, from the caller's
// seat: catalogue truth (published row, price from the row only), the
// caller's entitlement, and the state of each payment leg. Free rows
// and unknown ids have no purchase card (null).
export function pluginPurchaseView(db, cfg, user, pluginId, lang) {
  const r = publishedPlugin(db, String(pluginId || ''));
  if (!r) return null;
  const priceCents = Math.max(0, Math.floor(Number(r.price_cents) || 0)); /* loopnight29 */
  if (priceCents <= 0) return null;
  const subject = siteSubject(user.id);
  const ent = activeEntitlement(db, subject, r.id);
  const wst = walletState(db, subject);
  const balanceCents = wst?.balanceCents ?? 0;
  return {
    pluginId: r.id,
    name: pluginDisplayName(r, lang),
    publisher: cleanDisplayName(String(r.publisher || ''), 120), /* loopnight29 */
    priceCents,
    entitled: Boolean(ent),
    licenseKey: ent ? String(ent.license_key || '') : '',
    balanceCents,
    balanceEnough: balanceCents >= priceCents,
    walletStatus: wst?.status || 'active',
    cryptoEnabled: nowPaymentsEnabled(cfg),
  };
}

// One payment leg, started by the owner's own click on the card.
// channel: 'stars' | 'balance' | 'crypto'.
export async function createPluginPurchase(db, cfg, user, { pluginId, channel }, fetchImpl) {
  const view = pluginPurchaseView(db, cfg, user, pluginId, 'en');
  if (!view) return { ok: false, error: 'not_purchasable' };
  if (view.entitled) return { ok: true, alreadyOwned: true, status: 'paid', view };
  const subject = siteSubject(user.id);
  /* loopnight29: a double-click (or a second card) minted a second
     payable order for the same plugin — the buy component deduped,
     this face did not. An open order is THE order: hand it back with
     its own leg's link instead of minting another. */
  if (channel === 'stars' || channel === 'crypto') {
    /* loopcont1: expire a stale pending order instead of re-offering
       it forever (same 24h TTL as the web pay page). */
    const openRow = db.prepare(`SELECT * FROM sub_orders WHERE subject = ? AND plugin_id = ? AND kind = 'plugin'
      AND status IN ('pending','claimed') ORDER BY id DESC`).get(resolveSubject(db, subject), view.pluginId);
    const open = expireStaleSubOrder(db, openRow);
    // (expired just now -> open is closed; fall through, mint fresh)
    if (open && (open.status === 'pending' || open.status === 'claimed')) {
    if (open && open.channel === 'stars') {
      return { ok: true, orderNo: open.order_no, channel: 'stars', status: 'pending', reused: true,
        starsUrl: `https://t.me/${AI_BOT_USERNAME}?start=sub_${open.order_no}` };
    }
    if (open && open.channel === 'crypto' && open.np_invoice_id) {
      return { ok: true, orderNo: open.order_no, channel: 'crypto', status: 'pending', reused: true,
        invoiceUrl: nowPaymentsInvoiceUrl(open.np_invoice_id) };
    }
    if (open && open.channel !== 'balance') {
      return { ok: true, orderNo: open.order_no, channel: open.channel, status: 'pending', reused: true };
    }
    }
  }
  if (channel === 'stars') {
    const r = createPluginOrder(db, cfg, subject, { pluginId: view.pluginId, channel: 'stars' });
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true, orderNo: r.orderNo, channel, status: 'pending',
      starsUrl: `https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}`,
    };
  }
  if (channel === 'balance') {
    /* loopcont22: an open Stars/crypto order for this plugin stayed
       payable after a balance purchase settled — paying it later
       charged the buyer twice for one licence. A claimed order may
       already be paid externally: refuse and let it resolve. Plain
       pending orders are cancelled (the buyer just chose balance). */
    const openRows22 = db.prepare(`SELECT * FROM sub_orders WHERE subject = ? AND plugin_id = ? AND kind = 'plugin'
      AND status IN ('pending','claimed') ORDER BY id DESC`).all(resolveSubject(db, subject), view.pluginId)
      .map((row) => expireStaleSubOrder(db, row))
      .filter((row) => row && (row.status === 'pending' || row.status === 'claimed'));
    if (openRows22.some((row) => row.status === 'claimed')) return { ok: false, error: 'open_order_claimed' };
    for (const row of openRows22) cancelSubOrder(db, row.order_no, { subject, actor: 'billing:balance:chat' });
    // Create + settle in one request (the subscription balance rail's
    // shape): the spend runs first inside paySubOrderWithBalance and
    // the confirm gate grants the entitlement. A refused spend cancels
    // the newborn order — no pending balance husks pile up.
    const r = createPluginOrder(db, cfg, subject, { pluginId: view.pluginId, channel: 'balance' });
    if (!r.ok) return { ok: false, error: r.error };
    const paid = paySubOrderWithBalance(db, cfg, r.orderNo, { actor: 'billing:balance:chat' });
    if (!paid.ok) {
      cancelSubOrder(db, r.orderNo, { actor: 'billing:balance:chat' });
      const out = { ok: false, error: paid.error || 'pay_failed' };
      if (paid.error === 'insufficient_balance') {
        const wst = walletState(db, subject);
        out.shortfallCents = Math.max(0, view.priceCents - (wst?.balanceCents ?? 0));
      }
      return out;
    }
    const ent = activeEntitlement(db, subject, view.pluginId);
    return {
      ok: true, orderNo: r.orderNo, channel, status: 'paid',
      licenseKey: ent ? String(ent.license_key || '') : '',
      balanceCents: paid.balanceCents,
    };
  }
  if (channel === 'crypto') {
    // Honest-unavailable discipline: an unconfigured NOWPayments rail
    // refuses BEFORE any order exists — the card shows a note, never
    // a button that cannot work.
    if (!nowPaymentsEnabled(cfg)) return { ok: false, error: 'crypto_unavailable' };
    const r = createPluginOrder(db, cfg, subject, { pluginId: view.pluginId, channel: 'crypto' });
    if (!r.ok) return { ok: false, error: r.error };
    const inv = await createNowPaymentsInvoice(cfg, {
      orderNo: r.orderNo, amountUsd: r.amountUsd,
      callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
      description: `Bot Work plugin ${view.pluginId}`,
    }, fetchImpl || globalThis.fetch);
    if (!inv.ok) {
      cancelSubOrder(db, r.orderNo, { actor: 'billing:crypto:chat' });
      return { ok: false, error: 'invoice_failed' };
    }
    attachNowPaymentsInvoice(db, r.orderNo, { invoiceId: inv.invoiceId });
    return { ok: true, orderNo: r.orderNo, channel, status: 'pending', invoiceUrl: inv.invoiceUrl };
  }
  return { ok: false, error: 'bad_channel' };
}

// Owner-only status poll for the external legs (Stars / crypto land
// asynchronously through the gateway / IPN): the card flips to its
// install state from THIS answer, never from a guess. Another
// account's order number simply does not resolve.
export function pluginPurchaseOrderStatus(db, user, orderNo) {
  const o = expireStaleSubOrder(db, getSubOrder(db, String(orderNo || ''))); /* loopcont1: poll reports expired, not pending forever */
  if (!o || o.kind !== 'plugin') return null;
  if (resolveSubject(db, o.subject) !== resolveSubject(db, siteSubject(user.id))) return null;
  const confirmed = o.status === 'confirmed';
  return {
    orderNo: o.order_no,
    pluginId: o.plugin_id,
    channel: o.channel,
    status: o.status,
    entitled: confirmed ? Boolean(activeEntitlement(db, o.subject, o.plugin_id)) : false,
  };
}

// Developer status (design 3.6, status half): the caller's OWN
// submissions only — the WHERE clause is the boundary, another
// developer's rows never leave the table. The stage is a read-only
// projection of the pipeline's own columns (status / ai_status /
// screening_json / human_note): screening_failed carries the failed
// screening items as its reason, a human verdict carries human_note,
// and nothing here can move a submission — publishing stays the HQ
// human action, the AI review stays advisory.
export function mySubmissionsFor(db, userId) {
  const rows = db.prepare('SELECT * FROM plugin_submissions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId);
  return rows.map((s) => {
    const screening = jsonField(s.screening_json, {});
    const fails = Array.isArray(screening?.items)
      ? screening.items.filter((i) => i && !i.ok).slice(0, 20)
          .map((i) => ({ key: truncateChars(String(i.key || ''), 64), detail: truncateChars(String(i.detail || ''), 500) }))
      : []; /* loopnight29 */
    let ai = null;
    if (s.ai_status === 'done') {
      const op = jsonField(s.ai_opinion_json, null);
      if (op) ai = { recommendation: truncateChars(String(op.recommendation || ''), 64), summary: truncateChars(String(op.summary || ''), 2000) }; /* loopnight29 */
    }
    let stage;
    if (s.status === 'screening_failed') stage = 'screening_failed';
    else if (s.status === 'published') stage = 'published';
    else if (s.status === 'rejected') stage = 'rejected';
    else if (s.status === 'changes_requested') stage = 'changes';
    else if (s.ai_status === 'not_started' || s.ai_status === 'pending') stage = 'ai';
    else stage = 'human'; // AI done / unconfigured / failed -> the human decides
    return {
      id: s.id,
      pluginId: s.plugin_id,
      version: s.version,
      revision: s.revision,
      stage,
      screeningFails: stage === 'screening_failed' ? fails : [],
      ai,
      humanNote: (stage === 'rejected' || stage === 'changes') ? truncateChars(String(s.human_note || ''), 2000) : '', /* loopnight29 */
      // Batch 3: a row the pipeline lets its owner revise carries the
      // resubmit form's prefill — the owner's OWN publisher/contact
      // and their public key (a public key is not a secret; the page
      // form on /submit/mine prefills it the same way).
      resubmittable: s.status === 'screening_failed' || s.status === 'changes_requested',
      publisherName: String(s.publisher_name || ''),
      contact: String(s.contact || ''),
      pubkeyPem: String(s.signer_pubkey_pem || ''),
      createdAt: s.created_at,
      updatedAt: s.updated_at,
    };
  });
}

/* ---------- developer submit flow (T-176 batch 3, design 3.6) ----------
 *
 * The drawer form posts here; the WORK runs in the one shared
 * pipeline (pages-plugin.js processSubmission — the same parse,
 * limits, machine screening, AI-review trigger and queue insert the
 * /submit page has always used). Nothing in this face can publish:
 * a passing bundle lands at pending_review and only the HQ human
 * action moves it further, exactly like a page submission. Errors
 * come back as the pipeline's own code plus its localized text from
 * the plugin dictionary (the same strings the page shows).
 */
function submissionError(lang, code) {
  const t = pick('plugin', lang);
  const key = String(code || '').split(':')[0];
  return { ok: false, error: String(code || 'unknown'), errorText: t.submit?.errors?.[key] || t.submit?.errors?.unknown || 'unknown' };
}

export async function createMarketSubmission(ctx, fields) {
  const r = await processSubmission(ctx, fields, null);
  if (!r.ok) return submissionError(ctx.lang, r.error);
  const mine = mySubmissionsFor(ctx.db, ctx.user.id);
  const proj = mine.find((s) => s.id === r.submission.id) || null;
  // The projection speaks in stages; the raw pipeline status rides
  // along so a caller can tell screening_failed from pending_review
  // without re-deriving it.
  return { ok: true, submission: proj ? { ...proj, status: r.submission.status } : null, submissions: mine };
}

export async function resubmitMarketSubmission(ctx, id, fields) {
  const existing = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE id = ? AND user_id = ?')
    .get(Number(id), ctx.user.id);
  // The page route's gate, verbatim: only the owner's own row in a
  // revisable state exists for this face — anything else is a 404,
  // so another developer's row cannot even be probed through it.
  if (!existing || (existing.status !== 'screening_failed' && existing.status !== 'changes_requested')) {
    return { ok: false, error: 'not_found' };
  }
  const r = await processSubmission(ctx, fields, existing);
  if (!r.ok) return submissionError(ctx.lang, r.error);
  const mine = mySubmissionsFor(ctx.db, ctx.user.id);
  const proj = mine.find((s) => s.id === r.submission.id) || null;
  return { ok: true, submission: proj ? { ...proj, status: r.submission.status } : null, submissions: mine };
}
