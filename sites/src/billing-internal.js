// Billing internal JSON face (2026-11-20, subscription build): the Telegram gateway's ONLY
// path to the subscription books — state reads, run admission/settlement, secretary tier
// checks, Stars order landing and the bind merge. Same access discipline as the shop internal
// face: loopback peer + shared-secret header (x-bw-internal-secret, the same secret the
// gateway already holds for the shop face), fail-closed when unconfigured. Subjects are
// explicit: every call names a site uid, a Telegram id, or a full subject key — a TG-only
// user is a first-class subject here and never needs a website account.
import { timingSafeEqual } from 'node:crypto';
import { isLoopbackIp } from './client-ip.js'; /* loopnight32 */
import { TIERS, TIER_ORDER, billingState, checkRun, isOwnerSubject, recordRun, releaseDailyRunToken, reserveDailyRunToken, settleRun, subjectOf, mergeSubjects, setPaygEnabled } from './billing.js';
import { deductionBudgetFor } from './deduction-budget.js';
import { createSubOrder, createPaygOrder, createWalletTopupOrder, markSubOrderPaidStars, getSubOrder, orderView, starsForUsd } from './sub-orders.js';
import { walletState, walletLedgerList } from './wallet.js';
import { userApiCred, resolveAccountAuxCreds, frameworkAuxCreds } from './user-api.js'; // hosted-stop1 + model-slots batch1

export const BILLING_INTERNAL_PREFIX = '/internal/billing';
const BODY_CAP = 64 * 1024;

/* loopnight32: numeric loopback (client-ip) — expanded/mapped forms
   (0:0:…:1, ::ffff:7f00:1) were refused here while the central
   internal gate accepted them; one definition everywhere. */
const isLoopback = isLoopbackIp;
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

export function createBillingInternal({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }
  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > BODY_CAP) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }
  const subj = (src) => subjectOf(src || {});

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }
    const q = url.searchParams;

    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/plans`) {
      // hosted-stop1: no subscription plans exist. Empty catalogue +
      // byokOnly so TG renders the own-API guidance, never a price list.
      return send(res, 200, { ok: true, plans: [], byokOnly: true, starsPerUsd: Number(cfg.subStarsPerUsd) > 0 ? Number(cfg.subStarsPerUsd) : 50 });
    }

    // hosted-stop1: account model credential for the TG gateway (bound
    // users only). Loopback + shared-secret already enforced above; the
    // credential goes to the gateway process only, never to a browser.
    // TG-only subjects have no account config and get modelCred:null.
    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/model-cred`) {
      const s = subj({ uid: q.get('uid'), tgId: q.get('tgId'), subject: q.get('subject') });
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const uid = s.startsWith('u:') ? Number(s.slice(2)) : null;
      const cred = uid ? userApiCred(db, uid) : null;
      return send(res, 200, { ok: true, modelCred: cred, auxCreds: uid ? frameworkAuxCreds(resolveAccountAuxCreds(db, uid).creds) : {} /* loopcont19 */, byokOnly: true });
    }

    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/state`) {
      const s = subj({ uid: q.get('uid'), tgId: q.get('tgId'), subject: q.get('subject') });
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const st = billingState(db, cfg, s);
      if (!st) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      // hosted-stop reconcile (TG contract): BYOK presence only —
      // provider/model, never the key or its masked form. Configured
      // means a usable credential (decrypt+shape ok), not just a row.
      const stUid = st.subject && st.subject.startsWith('u:') ? Number(st.subject.slice(2)) : null;
      const stCred = stUid ? userApiCred(db, stUid) : null;
      st.byokConfigured = Boolean(stCred);
      st.byokProvider = stCred ? stCred.provider : null;
      st.byokModel = stCred ? stCred.model : null;
      return send(res, 200, { ok: true, state: st });
    }

    // Wallet read faces (T-175 W3, design 4.1): the TG gateway's
    // /wallet command reads the same books through here — balance,
    // status and recent ledger, strictly read-only (a TG-side ask
    // never moves money; top-ups from TG mint orders through the
    // /orders face above with kind='wallet_topup', landed by the
    // existing mark-paid path).
    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/wallet/state`) {
      const s = subj({ uid: q.get('uid'), tgId: q.get('tgId'), subject: q.get('subject') });
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const w = walletState(db, s);
      if (!w) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      return send(res, 200, {
        ok: true,
        wallet: {
          subject: w.subject, status: w.status, paygAutosettle: w.paygAutosettle,
          flagged: w.flagged, balanceCents: w.balanceCents,
        },
      });
    }

    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/wallet/ledger`) {
      const s = subj({ uid: q.get('uid'), tgId: q.get('tgId'), subject: q.get('subject') });
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const limit = Math.min(50, Math.max(1, Math.floor(Number(q.get('limit'))) || 10)); /* loopnight13 floor */
      const rows = walletLedgerList(db, s, { limit }).map((r) => ({
        kind: r.kind, amountCents: Number(r.amount_cents),
        balanceAfterCents: Number(r.balance_after_cents), createdAt: Number(r.created_at),
      }));
      return send(res, 200, { ok: true, rows });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/check`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const v = checkRun(db, cfg, s, { model: String(body.model || '').slice(0, 200), byok: body.byok === true });
      // Loop round 12: opt-in pending reservation for the free daily
      // cap, minted synchronously with the verdict (no await between
      // checkRun and reserve) so concurrent TG admissions cannot all
      // pass at 19/20. Sibling of `verdict` like deductionBudget (the
      // verdict shape is pinned). Only an allowed free-tier verdict
      // mints: paid/owner/byok have no daily cap to reserve against,
      // and a refused verdict must not hold a slot. Legacy callers
      // that never send reserveDaily keep the old contract exactly.
      const dailyToken = false && (body.reserveDaily === true && v.allowed && v.tier === 'free') // hosted-stop1: BYOK has no daily cap to reserve
        ? reserveDailyRunToken(db, v.subject || s)
        : null;
      // Deduction budget (T-234 D1): TG-origin runs are started by
      // the gateway in the framework process, so the site cannot put
      // the budget on that run body itself — it hands the tabled row
      // to the gateway alongside the verdict, and the gateway
      // forwards it verbatim as body.deductionBudget. Sibling of
      // `verdict`, never inside it: the verdict shape is pinned
      // (T-129), and checkRun's BYOK verdict carries no tier and
      // masks the owner mode, so owner is resolved here against the
      // verdict's resolved subject (a merged TG subject lands on the
      // site subject). Only meaningful when verdict.allowed.
      const deductionBudget = deductionBudgetFor({
        /* loop140: pass the verdict mode — a blocked verdict must
           not carry an unthrottled owner/byok budget sibling. */
        mode: v.mode,
        byok: body.byok === true,
        owner: isOwnerSubject(cfg, v.subject || s),
      });
      // hosted-stop reconcile (TG contract): wantModelCred form.
      // The credential owner uid is cross-checked against the resolved
      // subject — naming another account's uid must never pull its key.
      // No usable key = verdict byok_required (not an unconditional
      // byok allow); cred rides as a verdict sibling, deductionBudget
      // precedent. Legacy callers without wantModelCred are unchanged.
      if (body.wantModelCred === true && body.byok === true) {
        const uid = Number(body.uid);
        const resolved = v.subject || s;
        if (!Number.isInteger(uid) || uid <= 0 || resolved !== `u:${uid}`) {
          return send(res, 200, { ok: true, verdict: { allowed: false, mode: 'blocked', reason: 'byok_required', subject: resolved } });
        }
        const modelCred = userApiCred(db, uid);
        if (!modelCred) {
          return send(res, 200, { ok: true, verdict: { allowed: false, mode: 'blocked', reason: 'byok_required', subject: resolved } });
        }
        return send(res, 200, { ok: true, verdict: { allowed: true, mode: 'byok', subject: resolved }, modelCred, auxCreds: frameworkAuxCreds(resolveAccountAuxCreds(db, uid).creds), /* loopcont19 */ deductionBudget });
      }
      return send(res, 200, { ok: true, verdict: v, deductionBudget, ...(dailyToken ? { dailyToken } : {}) });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/record-run`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      // Pending converts to the day book in the same tick: release
      // the reservation and record, never both counted, never neither.
      // An unknown/stale token still records — the run did start.
      if (body.dailyToken) releaseDailyRunToken(db, s, body.dailyToken);
      const total = recordRun(db, s, String(body.surface || 'tg'));
      return send(res, 200, { ok: true, runsToday: total });
    }

    // Admission failed after a reserving check (startRun refused,
    // session rebuild exhausted, queue re-entry): free the pending
    // slot so a failed admission never burns the day. Idempotent —
    // unknown/stale/wrong-subject tokens free nothing and still 200.
    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/release-run`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const released = releaseDailyRunToken(db, s, body.dailyToken);
      return send(res, 200, { ok: true, released });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/settle`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = settleRun(db, cfg, s, {
        runRef: String(body.runRef || ''), costUsd: Number(body.costUsd) || 0,
        tokens: Number(body.tokens) || 0, model: String(body.model || ''),
        byok: body.byok === true, mode: String(body.mode || ''),
      });
      if (!r.ok) { send(res, 400, { ok: false, error: r.error || 'settle_failed' }); return true; }
      return send(res, 200, { ok: true, result: r });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/payg`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      /* loop152: omitted/garbage enabled silently disabled payg
         under ok:true (autosettle JSON shape, loop151). */
      if (typeof body.enabled !== 'boolean') { send(res, 400, { ok: false, error: 'invalid_enabled' }); return true; }
      setPaygEnabled(db, s, body.enabled);
      return send(res, 200, { ok: true, state: billingState(db, cfg, s) });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/orders`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const s = subj(body);
      if (!s) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      /* loopnight32: an unknown/typo kind fell through to a subscribe
         order; only named kinds mint orders. */
      if (!['payg', 'wallet_topup', 'subscribe'].includes(body.kind)) { send(res, 400, { ok: false, error: 'bad_kind' }); return true; }
      const r = body.kind === 'payg'
        ? createPaygOrder(db, cfg, s, { channel: String(body.channel || 'stars').slice(0, 32), chain: String(body.chain || '').slice(0, 64) })
        : body.kind === 'wallet_topup'
          ? createWalletTopupOrder(db, cfg, s, { amountUsd: Number(body.amountUsd), channel: String(body.channel || 'stars').slice(0, 32) })
          : createSubOrder(db, cfg, s, { tier: String(body.tier || '').slice(0, 32), channel: String(body.channel || 'stars').slice(0, 32), chain: String(body.chain || '').slice(0, 64) });
      if (!r.ok) { send(res, 400, { ok: false, error: r.error }); return true; }
      return send(res, 200, { ok: true, order: r });
    }

    if (req.method === 'GET' && path === `${BILLING_INTERNAL_PREFIX}/order`) {
      const row = getSubOrder(db, q.get('orderNo'));
      if (!row) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      return send(res, 200, { ok: true, order: orderView(row) });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/orders/mark-paid`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const orderNo = String(body.orderNo || '').trim().slice(0, 128);
      const chargeId = String(body.telegramChargeId || '').trim().slice(0, 256); /* loopnight32 caps */
      const amountStars = body.amountStars;
      if (!orderNo || !chargeId || !Number.isInteger(amountStars) || amountStars <= 0) {
        send(res, 400, { ok: false, error: 'bad_request' }); return true;
      }
      const r = markSubOrderPaidStars(db, cfg, { orderNo, telegramChargeId: chargeId, amountStars, isRecurring: body.isRecurring === true });
      if (!r.ok) { send(res, r.status || 400, { ok: false, error: r.error }); return true; }
      return send(res, 200, { ok: true, order: orderView(r.order || getSubOrder(db, orderNo)), alreadyPaid: Boolean(r.alreadyPaid), renewed: Boolean(r.renewed), alreadyRenewed: Boolean(r.alreadyRenewed), state: r.state });
    }

    if (req.method === 'POST' && path === `${BILLING_INTERNAL_PREFIX}/merge`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const tg = subjectOf({ tgId: body.tgId, subject: body.tgSubject });
      const site = subjectOf({ uid: body.uid, subject: body.subject });
      if (!tg || !site || !tg.startsWith('tg:') || !site.startsWith('u:')) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = mergeSubjects(db, cfg, tg, site, { actor: 'internal:merge' });
      if (!r.ok) { send(res, 400, { ok: false, error: r.error }); return true; }
      return send(res, 200, { ok: true, merge: r, state: billingState(db, cfg, site) });
    }

    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }

  return handle;
}
