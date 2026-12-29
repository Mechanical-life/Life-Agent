// Conversational wallet face (T-175 W3; design conversational-wallet-
// design-2026-12-01 sections 4.1-4.5): the drawer's JSON state, the
// @wallet pseudo-executor (kind='wallet', ask form — read-only facts
// pinned into the run, never a movement), and the #wallet delegate
// form (deterministic draft -> confirmation card -> engine execution).
//
// Discipline carried from the design:
//  - Money moves ONLY through src/wallet.js (via the W2 order paths in
//    src/sub-orders.js / src/shop.js). This module assembles, parses
//    and confirms; it never writes a ledger row itself.
//  - A model can never move money: the ONLY execution trigger is the
//    owner's own confirm call on a draft this module minted from the
//    owner's own segment text. Amounts are integer cents end to end.
//  - Blocked drafts (over the $200 spend cap, insufficient balance,
//    frozen wallet, a product needing order details) are minted with
//    id=null and a blocked code: the card explains, offers no button,
//    and confirm-time checks re-run authoritatively regardless.
//  - Drafts live 30 minutes; an expired draft is a REFUSAL (the
//    standing timeout-equals-rejection ruling), never a late execution.
import { randomBytes, randomInt } from 'node:crypto';
import { foldSearch } from './search-fold.js'; /* loopnight63 */
import { pick, htmlLang } from './i18n.js'; /* loop74 */
import { capMap } from './client-ip.js';
import { siteSubject, billingState, priceForTierChange, TIERS } from './billing.js';
import {
  walletState, walletLedgerList, walletSetAutosettle, walletTopupAmountCheck, centsToUsd, usdToCents,
  WALLET_SPEND_SINGLE_CAP_CENTS, WALLET_TOPUP_MIN_CENTS, WALLET_TOPUP_SINGLE_CAP_CENTS,
} from './wallet.js';
import {
  createSubOrder, paySubOrderWithBalance, createWalletTopupOrder, createPointsPackOrder, attachNowPaymentsInvoice,
  attachWaffoCheckout, POINTS_PACKS, POINTS_PACK_KEYS,
} from './sub-orders.js';
import { pointsState, pointsLedgerList } from './points.js';
import { createWaffoPointsCheckout, waffoPointsCheckoutEnabled } from './waffo.js';
import {
  listProducts, getProduct, productCopy, parseFieldSpec, createOrder, payOrderWithBalance, livePriceQuote,
} from './shop.js';
import { shopQueryTokens, shopSearchScore, shopLangKey } from './shop-search.js';
import { getSearchKeysMap } from './shop-search-keys.js';
import { createNowPaymentsInvoice, nowPaymentsEnabled } from './nowpayments.js';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight29 */

export const WALLET_TARGET_ID = 'wallet';
const AI_BOT_USERNAME = 'botworkai';
export const WALLET_TOPUP_PRESETS_USD = [5, 10, 20, 50];
const DRAFT_TTL_MS = 30 * 60 * 1000;

const fmtC = (cents) => { if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; const n = Number(cents); if (!Number.isFinite(n)) return '—'; const r = Math.round(n); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }; /* loop103: grouped like shop/plugin (was $1234567.89); unknown != $0.00; -0.4c != -$0.00 */
const fmtPts = (n, lang) => { const v = Number(n); return Number.isFinite(v) ? v.toLocaleString(htmlLang(lang), { maximumFractionDigits: 2 }) : '—'; }; /* loopnight99 + loop74: UI language, tw->zh-TW */
const fmtDay = (ts) => { const d = new Date(ts); return ts && !isNaN(d.getTime()) ? d.toISOString().slice(0, 16).replace('T', ' ') : ''; }; /* loopnight12 */

function kindLabel(l, kind) {
  if (String(kind).startsWith('topup_')) return l.walKTopup;
  /* loopnight29: '__proto__'/'constructor' kinds resolved through the
     prototype and rendered [object Object] into facts/cards. */
  const map = {
    spend_subscribe: l.walKSpendSub, spend_plugin: l.walKSpendPlugin,
    spend_shop: l.walKSpendShop, spend_payg: l.walKSpendPayg,
    gift_spend: l.walKGift, refund_return: l.walKRefund, adjust: l.walKAdjust,
  };
  return Object.hasOwn(map, kind) ? map[kind] : truncateChars(String(kind || ''), 64);
}

function pointsKindLabel(l, kind) {
  const map = {
    grant_pack: l.ptsKGrant, spend_subscribe: l.walKSpendSub, spend_plugin: l.walKSpendPlugin,
    spend_payg: l.walKSpendPayg, refund_return: l.walKRefund,
    grant_reversal: l.ptsKReversal, adjust: l.walKAdjust,
  };
  return Object.hasOwn(map, kind) ? map[kind] : truncateChars(String(kind || ''), 64); /* loopnight29 */
}

/* ---------- @wallet candidate (picker, top of the list) ---------- */

const CANDIDATE_NAMES = {
  zh: '钱包', tw: '錢包', en: 'Wallet', ja: 'ウォレット', ko: '지갑',
  es: 'Cartera', fr: 'Portefeuille', de: 'Wallet', ru: 'Кошелёк', pt: 'Carteira',
  it: 'Portafoglio', ar: 'المحفظة', hi: 'वॉलेट', id: 'Dompet', vi: 'Ví',
};
const CANDIDATE_DESCS = {
  zh: '查余额与流水 · 派活花钱走确认卡',
  tw: '查餘額與流水 · 派活花錢走確認卡',
  en: 'Balance & activity · spending goes through a confirmation card',
  ja: '残高と履歴 · 支出は確認カード経由',
  ko: '잔액 및 내역 · 지출은 확인 카드로 진행',
  es: 'Saldo y movimientos · el gasto pasa por una tarjeta de confirmación',
  fr: 'Solde et activité · les dépenses passent par une carte de confirmation',
  de: 'Guthaben & Verlauf · Ausgaben nur per Bestätigungskarte',
  ru: 'Баланс и история · траты только через карточку подтверждения',
  pt: 'Saldo e atividade · gastos passam por um cartão de confirmação',
  it: 'Saldo e movimenti · le spese passano da una scheda di conferma',
  ar: 'الرصيد والنشاط · الإنفاق عبر بطاقة تأكيد',
  hi: 'बैलेंस और गतिविधि · खर्च पुष्टि कार्ड से होता है',
  id: 'Saldo & aktivitas · pengeluaran lewat kartu konfirmasi',
  vi: 'Số dư & hoạt động · chi tiêu qua thẻ xác nhận',
};

export function walletCandidateFor(lang) {
  return {
    id: WALLET_TARGET_ID,
    name: CANDIDATE_NAMES[lang] || CANDIDATE_NAMES.en,
    kind: 'wallet',
    status: 'active',
    description: CANDIDATE_DESCS[lang] || CANDIDATE_DESCS.en,
  };
}

/* ---------- shared state assembly (drawer + card + facts) ---------- */

function ledgerView(db, subject, lang, limit) {
  const l = pick('auth', lang);
  return walletLedgerList(db, subject, { limit }).map((r) => ({
    kind: r.kind,
    kindLabel: kindLabel(l, r.kind),
    amountCents: Number.isFinite(Number(r.amount_cents)) ? Number(r.amount_cents) : 0, /* loopnight29 */
    amountText: `${Number(r.amount_cents) < 0 ? '-' : '+'}${fmtC(Math.abs(Number(r.amount_cents) || 0))}`,
    at: Number(r.created_at),
    dayText: fmtDay(Number(r.created_at)),
  }));
}

function pointsLedgerView(db, subject, lang, limit) {
  const l = pick('auth', lang);
  return pointsLedgerList(db, subject, { limit }).map((r) => ({
    kind: r.kind,
    kindLabel: pointsKindLabel(l, r.kind),
    amountPoints: Number(r.amount_points),
    amountText: `${Math.round(Number(r.amount_points) * 100) < 0 ? '-' : '+'}${fmtPts(Math.abs(Number(r.amount_points)), lang)}`, /* loopnight99 */
    at: Number(r.created_at),
    dayText: fmtDay(Number(r.created_at)),
  }));
}

// Low-balance rule evaluation (design 4.3): a firing surfaces
// deterministically on every wallet face and is stamped so it does
// not nag on every read; it re-arms once the balance recovers to the
// threshold. Returns the firing rule or null.
export function evaluateLowBalanceRule(db, subject, balanceCents, now = Date.now()) {
  const rule = db.prepare("SELECT * FROM wallet_rules WHERE subject = ? AND kind = 'low_balance' AND status = 'active' ORDER BY id ASC LIMIT 1").get(subject);
  if (!rule) return null;
  if (balanceCents >= Number(rule.threshold_cents)) {
    if (Number(rule.last_fired_at) !== 0) {
      db.prepare('UPDATE wallet_rules SET last_fired_at = 0, updated_at = ? WHERE id = ?').run(now, rule.id);
    }
    return null;
  }
  if (Number(rule.last_fired_at) === 0) {
    /* loopnight29: CAS — two concurrent reads both saw last_fired=0
       and both fired the alert. Only the claimer reports it. */
    const upd = db.prepare('UPDATE wallet_rules SET last_fired_at = ?, updated_at = ? WHERE id = ? AND last_fired_at = 0').run(now, now, rule.id);
    if (!upd.changes) return null;
    return { id: rule.id, thresholdCents: Number(rule.threshold_cents), thresholdText: fmtC(Number(rule.threshold_cents)) };
  }
  return null;
}

export function walletRulesFor(db, subject) {
  return db.prepare("SELECT * FROM wallet_rules WHERE subject = ? AND status = 'active' ORDER BY id ASC LIMIT 20").all(subject) /* loopnight29 */
    .map((r) => ({
      id: r.id, kind: r.kind,
      thresholdCents: Number(r.threshold_cents), thresholdText: fmtC(Number(r.threshold_cents)),
      createdAt: Number(r.created_at),
    }));
}

// The one state object every conversational wallet surface renders
// from — the same books the /account/wallet page reads (W2), never a
// second set of numbers.
export function walletChatState(env, userId) {
  const { db, cfg, lang } = env;
  const subject = siteSubject(userId);
  const wst = walletState(db, subject);
  if (!wst) return null;
  const bs = billingState(db, cfg, subject);
  const alert = evaluateLowBalanceRule(db, subject, wst.balanceCents);
  const tiers = []; // hosted-stop1: no subscription tiers for sale
  const pst = pointsState(db, subject);
  return {
    ok: true,
    subject,
    balanceCents: wst.balanceCents,
    balanceText: fmtC(wst.balanceCents),
    status: wst.status,
    paygAutosettle: wst.paygAutosettle,
    credits: null, // hosted-stop1: frozen credits are not displayed
    ledger: ledgerView(db, subject, lang, 10),
    cryptoEnabled: nowPaymentsEnabled(cfg),
    topupPresets: WALLET_TOPUP_PRESETS_USD,
    // Custom-amount bounds (T-219): the drawer renders the per-leg floor
    // as the input hint; the server re-checks authoritatively at order
    // creation (createWalletTopupOrder -> walletTopupAmountCheck).
    topupMinCents: { ...WALLET_TOPUP_MIN_CENTS },
    topupSingleCapCents: WALLET_TOPUP_SINGLE_CAP_CENTS,
    tiers,
    rules: walletRulesFor(db, subject),
    lowBalanceAlert: alert,
    // Points book (T-202): a separate balance with its own ledger and
    // its own rules — never merged into the cash numbers above.
    points: {
      balancePoints: pst ? pst.balancePoints : 0,
      balanceText: fmtPts(pst ? pst.balancePoints : 0, lang),
      status: pst ? pst.status : 'active',
      ledger: pointsLedgerView(db, subject, lang, 5),
      packs: [], // hosted-stop1: points packs are not sold; balance/ledger remain
      cardEnabled: waffoPointsCheckoutEnabled(cfg),
      cryptoEnabled: nowPaymentsEnabled(cfg),
    },
  };
}

/* ---------- @wallet: deterministic facts pinned into the run ---------- */

const FACTS_ZH = (s, qs147 = []) => [
  '[钱包事实 · 由站点钱包服务确定性提供，不是模型推测]',
  ...(qs147.length ? [`用户向钱包服务咨询：${qs147.map((q) => `「${q}」`).join('')}`] : []), /* loop147 */
  `当前余额：${s.balanceText}（余额是钱，永久有效；只能在本平台消费，不能转账、不能提现）`,
  `服务点数：${s.points.balanceText} 点（点数不是钱：不可转让、不可提现、不可兑回现金；只能用于本平台自家服务（如官方插件）。商店里的第三方商品只能用余额买，不能用点数）`,
  `钱包状态：${s.status === 'active' ? '正常' : s.status}`,
  s.lowBalanceAlert ? `低余额提醒已触发：余额低于你设定的 ${s.lowBalanceAlert.thresholdText}。` : '',
  '最近流水：',
  ...(s.ledger.length ? s.ledger.slice(0, 5).map((r) => `- ${r.dayText} UTC ${r.kindLabel} ${r.amountText}`) : ['- （暂无流水）']),
  '充值办法：在对话里输入 /wallet 打开钱包抽屉，或到账号页的钱包页，用 Telegram Stars 或加密货币充值。对话模型使用用户自己的 API（BYOK），不在钱包里购买。',
  '请只基于以上事实回答用户关于钱包的问题，不要编造任何数字。钱包服务本身不动账：要充值或消费，请引导用户用 /wallet 抽屉，或用 #钱包 派活并在确认卡上确认。',
  '[/钱包事实]',
].filter(Boolean).join('\n');

const FACTS_EN = (s, qs147 = []) => [
  '[Wallet facts · provided deterministically by the site wallet service, not model guesses]',
  ...(qs147.length ? [`The user asked the wallet service: ${qs147.map((q) => `"${q}"`).join(' ')}`] : []), /* loop147 */
  `Current balance: ${s.balanceText} (balance is money, never expires; spendable only on this platform — no transfers, no withdrawals)`,
  `Service points: ${s.points.balanceText} (points are NOT money: non-transferable, non-withdrawable, never redeemable for cash; usable only on this platform's own services (e.g. official plugins). Third-party store goods can only be bought with balance, never with points)`,
  `Wallet status: ${s.status}`,
  s.lowBalanceAlert ? `Low-balance alert fired: the balance is below your ${s.lowBalanceAlert.thresholdText} threshold.` : '',
  'Recent activity:',
  ...(s.ledger.length ? s.ledger.slice(0, 5).map((r) => `- ${r.dayText} UTC ${r.kindLabel} ${r.amountText}`) : ['- (no activity yet)']),
  'How to top up: type /wallet in the conversation to open the wallet drawer, or use the wallet page under the account, with Telegram Stars or crypto. Chat models run on your own API (BYOK) and are not bought in the wallet.',
  'Answer the user\'s wallet questions from these facts only; never invent figures. The wallet service itself never moves money: for top-ups or spending, point the user to the /wallet drawer, or to a #wallet delegation confirmed on its card.',
  '[/Wallet facts]',
].filter(Boolean).join('\n');

export function walletAskFor(env, userId, tasks147 = []) {
  const state = walletChatState(env, userId);
  if (!state) return null;
  const zh = env.lang === 'zh' || env.lang === 'tw';
  /* loop147: every @钱包 ask carries its own question. The balance
     facts are constant, so they are pinned ONCE (dedup is right —
     repeating the block per ask would be the silly opposite), but
     the questions were dropped entirely: unlike @商店/@插件市场
     the wallet facts never named what was asked, so a second
     @钱包 question had no binding to the facts. Questions are
     cleaned/bounded like the market ask (loopnight29: a crafted
     question must not forge the facts block's closing marker),
     identical repeats deduped, at most 5. */
  const qs147 = [...new Set((Array.isArray(tasks147) ? tasks147 : [tasks147])
    .map((t) => cleanDisplayName(String(t || ''), 500).replace(/\[\/?(钱包事实|Wallet facts)\]/g, '')).filter(Boolean))].slice(0, 5); /* loop147: marker text itself stripped */
  return {
    factsText: (zh ? FACTS_ZH : FACTS_EN)(state, qs147),
    card: {
      query: qs147.join(' / '), /* loop147: additive, market/store card shape */
      balanceCents: state.balanceCents, balanceText: state.balanceText, status: state.status,
      credits: state.credits, ledger: state.ledger.slice(0, 5),
      points: { balancePoints: state.points.balancePoints, balanceText: state.points.balanceText },
      lowBalanceAlert: state.lowBalanceAlert,
    },
  };
}

/* ---------- #wallet: intent parsing (deterministic, conservative) ---------- */

/* loopnight29: the old amount regex read ".5" as $5, "1,000" as $1,
   "-5" as +$5 and "10.999" as $10.99 — a confirmation card for the
   wrong money. Parse the amount the user actually wrote, or none. */
/* loopnight99: '10,50' (de/fr/es/pt/it/ru/vi decimal comma) read as $10;
   fullwidth digits read as no amount. Comma-decimal is its own branch. */
const AMOUNT_RE = /(?:^|[^\d.,-])\$?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+,\d{1,2}|\d+(?:\.\d{1,2})?|\.\d{1,2})(?![\d.,])/;

export function parseWalletTask(task) {
  const t = String(task || '').trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/．/g, '.').replace(/，/g, ','); /* loopnight99 */
  if (!t) return { type: 'unknown' };
  /* loopnight29: "不要充值10美元" minted a top-up draft. */
  if (/(不要|勿|禁止|取消|不用|无需|别(?!忘)|do not|don't|never)/i.test(t)) return { type: 'unknown' };
  const amountM = AMOUNT_RE.exec(t);
  const amountUsd = amountM ? Number(/^\d+,\d{1,2}$/.test(amountM[1]) ? amountM[1].replace(',', '.') : amountM[1].replace(/,/g, '')) : null; /* loopnight99 */
  // Standing rule: low-balance alert （提醒 + 门槛 + 金额）.
  if (/(提醒|通知|告诉我|alert|remind|notify)/i.test(t) && /(低于|少于|不足|不到|below|under|less than)/i.test(t) && amountUsd !== null) {
    return { type: 'rule_low_balance', thresholdCents: usdToCents(amountUsd) };
  }
  // Points pack purchase (T-202) — checked BEFORE the cash top-up
  // intent because "充值点数" contains the top-up verb. The pack is
  // located by its price ($10/$20/$30/$45/$55) or an explicit pack key;
  // the payment leg by wording (card words -> card leg, crypto words
  // -> crypto, default Stars).
  if (/(点数|points)/i.test(t) && /(买|购|充值|充|buy|purchase|top\s?up|get)/i.test(t)) {
    return { type: 'retired' }; // hosted-stop1
    const channel = /(银行卡|卡付|刷卡|card)/i.test(t) ? 'waffo'
      : /(加密|crypto|usdt|nowpayments)/i.test(t) ? 'crypto' : 'stars';
    const keyM = /\b(p10|p20|p30|p45|p55)\b/i.exec(t);
    const pack = keyM ? keyM[1].toLowerCase()
      : (amountUsd !== null ? (Object.values(POINTS_PACKS).find((p) => p.priceUsd === amountUsd)?.key || null) : null);
    return { type: 'points', channel, pack };
  }
  // Top-up.
  if (/(充值|充钱|续充|加钱|top\s?up|recharge|add funds)/i.test(t)) {
    const channel = /(加密|crypto|nowpayments|usdt)/i.test(t) ? 'crypto' : 'stars';
    if (amountUsd === null) return { type: 'topup', channel, amountUsd: null };
    return { type: 'topup', channel, amountUsd };
  }
  // Subscription tier.
  const tierM = /\b(plus|pro|ultra)\b/i.exec(t) || /(Plus|Pro|Ultra)/.exec(t);
  if (tierM && /(买|订|开|升|续|购|buy|subscribe|upgrade|renew|purchase)/i.test(t)) {
    return { type: 'retired' }; // hosted-stop1
  }
  // Shop product: strip the leading buy verb and any quantity phrase.
  const qM = /^(?:帮我|请)?\s*(?:买|购买|下单|订购|buy|order|purchase)\s*/i.exec(t);
  if (qM) {
    let query = t.slice(qM[0].length).trim();
    let quantity = 1;
    const qtyM = /(\d{1,2})\s*(?:个|件|份|台|本|套|瓶|盒)/.exec(query) || /[x×]\s*(\d{1,2})\b/i.exec(query);
    if (qtyM) { quantity = Math.min(10, Math.max(1, Number(qtyM[1]))); query = query.replace(qtyM[0], ' ').trim(); }
    query = truncateChars(query.replace(/\s+/g, ' '), 80); /* loopnight29 */
    if (query) return { type: 'shop', query, quantity };
  }
  return { type: 'unknown' };
}

/* ---------- shop top-hit search (mirrors the internal face) ---------- */

export function searchShopTop(db, query, lang) {
  const rows = listProducts(db, { onSaleOnly: true });
  if (!rows.length) return null;
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return null;
  const tokens = shopQueryTokens(needle, lang || null);
  if (tokens.length) {
    const keysMap = getSearchKeysMap(db, rows.map((p) => p.id), [shopLangKey(lang) || 'zh', 'zh', 'en']);
    let best = null;
    for (const p of rows) {
      const copy = productCopy(db, p, lang);
      const zhCopy = lang === 'zh' ? copy : productCopy(db, p, 'zh');
      const enCopy = lang === 'en' ? copy : productCopy(db, p, 'en');
      const nameText = `${copy.name} ${p.name} ${zhCopy.name} ${enCopy.name}`;
      const descText = `${copy.description} ${zhCopy.description}`;
      const score = shopSearchScore(tokens, nameText, descText, keysMap.get(p.id) || '');
      if (score > 0 && (!best || score > best.score)) best = { p, score };
    }
    return best ? best.p : null;
  }
  return rows.find((p) => {
    const copy = productCopy(db, p, lang);
    return foldSearch(`${copy.name} ${p.name} ${copy.description}`).includes(foldSearch(needle)); /* loopnight63 */
  }) || null;
}

/* ---------- drafts: mint, view, confirm, cancel ---------- */

const drafts = new Map(); // `${userId}:${id}` -> draft record
const draftKey = (userId, id) => `${userId}:${id}`;

function sweepDrafts(now = Date.now()) {
  for (const [k, d] of drafts) {
    if (d.status === 'pending' && now - d.createdAt > DRAFT_TTL_MS) d.status = 'expired';
    if (d.status !== 'confirming' && now - d.createdAt > DRAFT_TTL_MS * 4) drafts.delete(k); /* loopnight29 */
  }
}

function draftView(d) {
  return {
    id: d.id, kind: d.kind, status: d.status,
    ...(d.tier ? { tier: d.tier } : {}),
    ...(d.productName ? { productName: d.productName } : {}),
    ...(d.quantity ? { quantity: d.quantity } : {}),
    ...(d.channel ? { channel: d.channel } : {}),
    ...(d.pack ? { pack: d.pack } : {}),
    amountCents: d.amountCents, amountText: fmtC(d.amountCents),
    ...(d.thresholdCents != null ? { thresholdCents: d.thresholdCents, thresholdText: fmtC(d.thresholdCents) } : {}),
    balanceText: d.balanceText,
    ...(d.balanceAfterText ? { balanceAfterText: d.balanceAfterText } : {}),
    blocked: d.blocked || null,
    ...(d.result ? { result: d.result } : {}),
  };
}

function spendBlocks(env, subject, amountCents) {
  const wst = walletState(env.db, subject);
  if (!wst) return { code: 'bad_subject' };
  if (wst.status === 'frozen') return { code: 'wallet_frozen' };
  if (wst.status !== 'active') return { code: 'wallet_no_spend' };
  if (amountCents > WALLET_SPEND_SINGLE_CAP_CENTS) return { code: 'over_cap', capText: fmtC(WALLET_SPEND_SINGLE_CAP_CENTS) };
  if (wst.balanceCents < amountCents) {
    return { code: 'insufficient', shortfallText: fmtC(amountCents - wst.balanceCents) };
  }
  return null;
}

// Mint a draft (or a blocked, button-less info view) from one #wallet
// segment's task text. Returns the client view; null when the segment
// produced nothing renderable.
export function createWalletDraft(env, userId, task) {
  sweepDrafts();
  const { db, cfg, lang } = env;
  const subject = siteSubject(userId);
  const wst = walletState(db, subject);
  if (!wst) return null;
  const intent = parseWalletTask(task);
  const base = {
    id: null, userId, subject, status: 'pending', createdAt: Date.now(),
    balanceText: fmtC(wst.balanceCents), blocked: null, result: null,
    tier: null, productName: null, quantity: null, channel: null, pack: null,
    amountCents: 0, thresholdCents: null, payload: null,
  };
  const mint = (d) => {
    if (!d.blocked) {
      d.id = randomBytes(8).toString('hex');
      drafts.set(draftKey(userId, d.id), d);
      capMap(drafts, 5000); // loopnight14
    }
    return draftView(d);
  };

  if (intent.type === 'retired') { return mint({ ...base, kind: 'note', blocked: { code: 'hosted_retired' } }); }
  if (intent.type === 'rule_low_balance') {
    const d = { ...base, kind: 'rule_low_balance', thresholdCents: intent.thresholdCents, amountCents: 0 };
    if (intent.thresholdCents === null || intent.thresholdCents <= 0) d.blocked = { code: 'bad_amount' };
    else if (walletRulesFor(db, subject).some((r) => r.kind === 'low_balance')) d.blocked = { code: 'rule_exists' };
    return mint(d);
  }
  if (intent.type === 'topup') {
    const d = { ...base, kind: 'topup', channel: intent.channel };
    if (intent.amountUsd === null) { d.blocked = { code: 'amount_missing' }; return mint(d); }
    d.amountCents = usdToCents(intent.amountUsd) ?? 0;
    if (wst.status === 'frozen') d.blocked = { code: 'wallet_frozen' };
    else if (intent.channel === 'crypto' && !nowPaymentsEnabled(cfg)) d.blocked = { code: 'crypto_unavailable' };
    else {
      const cap = walletTopupAmountCheck(db, subject, intent.channel, d.amountCents);
      if (!cap.ok) d.blocked = cap.error === 'topup_below_min'
        ? { code: cap.error, minText: fmtC(cap.minCents) }
        : { code: cap.error };
    }
    d.payload = { amountUsd: intent.amountUsd, channel: intent.channel };
    return mint(d);
  }
  if (intent.type === 'points') {
    const d = { ...base, kind: 'points', channel: intent.channel, pack: intent.pack };
    if (!intent.pack || !POINTS_PACKS[intent.pack]) { d.blocked = { code: 'pack_missing' }; return mint(d); }
    const def = POINTS_PACKS[intent.pack];
    d.amountCents = usdToCents(def.priceUsd) ?? 0;
    const pst = pointsState(db, subject);
    if (pst && pst.status === 'frozen') d.blocked = { code: 'wallet_frozen' };
    else if (intent.channel === 'waffo' && !waffoPointsCheckoutEnabled(cfg)) d.blocked = { code: 'points_card_unavailable' };
    else if (intent.channel === 'crypto' && !nowPaymentsEnabled(cfg)) d.blocked = { code: 'crypto_unavailable' };
    d.payload = { pack: intent.pack, channel: intent.channel };
    return mint(d);
  }
  if (intent.type === 'subscribe') {
    const price = priceForTierChange(db, cfg, subject, intent.tier);
    const d = { ...base, kind: 'subscribe', tier: intent.tier };
    if (!price) { d.blocked = { code: 'bad_request' }; return mint(d); }
    if (price.kind === 'downgrade') { d.blocked = { code: 'downgrade_scheduled' }; return mint(d); }
    d.amountCents = usdToCents(price.amountUsd) ?? 0;
    d.blocked = spendBlocks(env, subject, d.amountCents);
    if (!d.blocked) d.balanceAfterText = fmtC(wst.balanceCents - d.amountCents);
    d.payload = { tier: intent.tier };
    return mint(d);
  }
  if (intent.type === 'shop') {
    const product = searchShopTop(db, intent.query, lang);
    const d = { ...base, kind: 'shop', quantity: intent.quantity };
    if (!product) { d.blocked = { code: 'not_found' }; return mint(d); }
    const copy = productCopy(db, product, lang);
    d.productName = cleanDisplayName(String(copy.name || product.name || ''), 120); /* loopnight29 */
    const cur = String(product.currency || '').toUpperCase();
    if (cur !== 'USD' && cur !== 'USDT') { d.blocked = { code: 'currency_unsupported' }; return mint(d); }
    const spec = parseFieldSpec(product.required_fields);
    if (Array.isArray(spec) && spec.some((f) => f && f.required)) { d.blocked = { code: 'needs_details' }; return mint(d); }
    d.amountCents = usdToCents(Number(product.price) * intent.quantity) ?? 0;
    d.blocked = spendBlocks(env, subject, d.amountCents);
    if (!d.blocked) d.balanceAfterText = fmtC(wst.balanceCents - d.amountCents);
    d.payload = { productId: product.id, quantity: intent.quantity };
    return mint(d);
  }
  return mint({ ...base, kind: 'note', blocked: { code: 'not_actionable' } });
}

export function getWalletDraft(userId, id) {
  sweepDrafts();
  const d = drafts.get(draftKey(userId, String(id || '')));
  return d || null;
}

export function cancelWalletDraft(userId, id) {
  const d = getWalletDraft(userId, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'pending') d.status = 'cancelled';
  return { ok: true, draft: draftView(d) };
}

export async function confirmWalletDraft(env, userId, id) {
  const d = getWalletDraft(userId, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'expired') return { ok: false, error: 'expired', draft: draftView(d) };
  if (d.status !== 'pending') return { ok: false, error: 'not_pending', draft: draftView(d) };
  // Flip synchronously before any await: a double-tap can never run
  // the execution twice (the engine paths are idempotent per order
  // as a second line of defence).
  d.status = 'confirming';
  const { db, cfg } = env;
  const actor = `wallet-chat:user:${userId}`;
  try {
    if (d.kind === 'rule_low_balance') {
      /* loopnight29: a rule created elsewhere since mint must not
         stack a second one from this stale draft. */
      if (walletRulesFor(db, d.subject).some((r) => r.kind === 'low_balance')) {
        d.status = 'pending'; return { ok: false, error: 'rule_exists', draft: draftView(d) };
      }
      const now = Date.now();
      const info = db.prepare(`INSERT INTO wallet_rules (user_id, subject, kind, threshold_cents, status, last_fired_at, created_at, updated_at)
        VALUES (?,?, 'low_balance', ?, 'active', 0, ?, ?)`).run(userId, d.subject, d.thresholdCents, now, now);
      d.result = { ruleId: Number(info.lastInsertRowid) };
    } else if (d.kind === 'topup') {
      /* loopnight29: order-once (the store draft's discipline) — an
         invoice failure returned the draft to pending and a retry
         minted a SECOND payable top-up order. */
      let r;
      if (d.payload.orderNo) {
        const row = db.prepare('SELECT amount_usd FROM sub_orders WHERE order_no = ?').get(d.payload.orderNo);
        r = { ok: true, orderNo: d.payload.orderNo, amountUsd: Number(row?.amount_usd) || d.payload.amountUsd };
      } else {
        r = createWalletTopupOrder(db, cfg, d.subject, { amountUsd: d.payload.amountUsd, channel: d.payload.channel });
        if (!r.ok) { d.status = 'pending'; return { ok: false, error: r.error, draft: draftView(d) }; }
        d.payload.orderNo = r.orderNo;
      }
      if (d.payload.channel === 'stars') {
        d.result = { orderNo: r.orderNo, deepLink: `https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}` };
      } else {
        const inv = await createNowPaymentsInvoice(cfg, {
          orderNo: r.orderNo, amountUsd: r.amountUsd,
          callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
          successUrl: `https://${cfg.rootDomain}/account/wallet`,
          cancelUrl: `https://${cfg.rootDomain}/account/wallet`,
          description: 'Bot Work wallet top-up',
        });
        if (!inv.ok) { d.status = 'pending'; return { ok: false, error: 'invoice_failed', draft: draftView(d) }; }
        attachNowPaymentsInvoice(db, r.orderNo, { invoiceId: inv.invoiceId });
        d.result = { orderNo: r.orderNo, invoiceUrl: inv.invoiceUrl };
      }
    } else if (d.kind === 'points') {
      const r = createPointsPackOrder(db, cfg, d.subject, { pack: d.payload.pack, channel: d.payload.channel });
      if (!r.ok) { d.status = 'pending'; return { ok: false, error: r.error, draft: draftView(d) }; }
      if (d.payload.channel === 'stars') {
        d.result = { orderNo: r.orderNo, deepLink: `https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}` };
      } else if (d.payload.channel === 'waffo') {
        const co = await createWaffoPointsCheckout(cfg, {
          orderNo: r.orderNo, amountUsd: r.amountUsd,
          successUrl: `https://${cfg.rootDomain}/account/wallet`,
        });
        if (!co.ok) { d.status = 'pending'; return { ok: false, error: 'checkout_failed', draft: draftView(d) }; }
        attachWaffoCheckout(db, r.orderNo, { sessionId: co.sessionId });
        d.result = { orderNo: r.orderNo, checkoutUrl: co.checkoutUrl };
      } else {
        const inv = await createNowPaymentsInvoice(cfg, {
          orderNo: r.orderNo, amountUsd: r.amountUsd,
          callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
          successUrl: `https://${cfg.rootDomain}/account/wallet`,
          cancelUrl: `https://${cfg.rootDomain}/account/wallet`,
          description: `Bot Work points pack ${d.payload.pack}`,
        });
        if (!inv.ok) { d.status = 'pending'; return { ok: false, error: 'invoice_failed', draft: draftView(d) }; }
        attachNowPaymentsInvoice(db, r.orderNo, { invoiceId: inv.invoiceId });
        d.result = { orderNo: r.orderNo, invoiceUrl: inv.invoiceUrl };
      }
    } else if (d.kind === 'subscribe') {
      const o = createSubOrder(db, cfg, d.subject, { tier: d.payload.tier, channel: 'balance' });
      if (!o.ok) { d.status = 'pending'; return { ok: false, error: o.error, draft: draftView(d) }; }
      const paid = paySubOrderWithBalance(db, cfg, o.orderNo, { actor });
      if (!paid.ok) { d.status = 'pending'; return { ok: false, error: paid.error, draft: draftView(d) }; }
      d.result = { orderNo: o.orderNo, balanceText: fmtC(paid.balanceCents) };
    } else if (d.kind === 'shop') {
      const product = getProduct(db, d.payload.productId);
      if (!product || product.status !== 'on') { d.status = 'pending'; return { ok: false, error: 'not_found', draft: draftView(d) }; }
      const quote = await livePriceQuote(db, cfg, product, { quantity: d.payload.quantity, fetchImpl: env.fetchImpl });
      if (quote.mode === 'live' && !quote.ok) { d.status = 'pending'; return { ok: false, error: quote.error, draft: draftView(d) }; }
      /* loopnight29: the card showed amountCents at mint; a price move
         since then charged a different amount than confirmed, and the
         spend cap/balance were only judged at mint. Re-judge both —
         a changed price is a refusal, never a silent re-price. */
      const unitNow = quote.mode === 'live' ? Number(quote.unitPrice) : Number(product.price);
      const centsNow = usdToCents(unitNow * d.payload.quantity);
      if (!d.payload.orderNo && centsNow !== d.amountCents) {
        d.status = 'pending'; return { ok: false, error: 'price_changed', draft: draftView(d) };
      }
      if (!d.payload.orderNo) {
        const block = spendBlocks(env, d.subject, d.amountCents);
        if (block) { d.status = 'pending'; return { ok: false, error: block.code, draft: draftView(d) }; }
      }
      /* loopnight29: order-once — a failed payment leg retried into a
         second order for the same confirmed draft. */
      let order;
      if (d.payload.orderNo) {
        order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(d.payload.orderNo);
        if (!order) { d.status = 'pending'; return { ok: false, error: 'not_found', draft: draftView(d) }; }
      } else {
        order = createOrder(db, cfg, {
          product, quantity: d.payload.quantity, fieldValues: {},
          lookupPassword: String(randomInt(0, 1000000)).padStart(6, '0'),
          userId, ...(quote.mode === 'live' ? { unitPrice: quote.unitPrice } : {}),
        });
        d.payload.orderNo = order.order_no;
      }
      const paid = await payOrderWithBalance(db, cfg, order, { fetchImpl: env.fetchImpl, actor });
      if (!paid.ok) { d.status = 'pending'; return { ok: false, error: paid.error, draft: draftView(d) }; }
      d.result = { orderNo: order.order_no, balanceText: fmtC(paid.balanceCents) };
    } else {
      d.status = 'pending';
      return { ok: false, error: 'bad_kind', draft: draftView(d) };
    }
  } catch (e) {
    d.status = 'pending';
    throw e;
  }
  d.status = 'confirmed';
  return { ok: true, draft: draftView(d) };
}

/* ---------- segment handling at run admission (hosted.js) ---------- */

// Split the wallet segments out of one run's composer segments:
// '@' asks produce the pinned facts + the deterministic card; '#'
// delegations mint confirmation drafts. Returns { ask, drafts,
// taskPrefix } — the caller strips the segments from what the
// framework receives and prepends taskPrefix to the task text.
export function handleWalletSegments(env, userId, segs) {
  let ask = null;
  let taskPrefix = '';
  const draftViews = [];
  let mintedDrafts = 0;
  const askTasks147 = []; /* loop147: collect every @钱包 question, pin facts once */
  for (const seg of segs) {
    if (seg.sigil === '@') {
      askTasks147.push(seg.task);
    } else if (seg.sigil === '#' && mintedDrafts < 4) {
      /* loop144: the cap bounds MINTED drafts (loopnight29, store
         loop143 same shape) — a blocked info view mints nothing,
         so four of them must not crowd out a later valid #钱包. */
      const view = createWalletDraft(env, userId, seg.task);
      if (view) {
        draftViews.push(view);
        if (!view.blocked) mintedDrafts++;
      }
    }
  }
  if (askTasks147.length) {
    ask = walletAskFor(env, userId, askTasks147);
    if (ask) taskPrefix = `${ask.factsText}\n\n`;
  }
  return { ask, drafts: draftViews, taskPrefix };
}

/* ---------- drawer actions (the /wallet drawer's own buttons) ---------- */

export async function walletTopupAction(env, userId, { channel = 'stars', amountUsd } = {}) {
  const { db, cfg } = env;
  const amt = Number(amountUsd);
  // Presets OR any custom amount (T-219): the shape check lives here,
  // the bounds (per-leg floor, $500 single / $1,000 daily caps) live in
  // createWalletTopupOrder -> walletTopupAmountCheck, whose verdict is
  // returned verbatim below.
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'bad_amount' };
  if (channel !== 'stars' && channel !== 'crypto') return { ok: false, error: 'bad_channel' };
  // Fail closed BEFORE the order exists (same discipline as the
  // wallet page): unconfigured crypto has no order minted for it.
  if (channel === 'crypto' && !nowPaymentsEnabled(cfg)) return { ok: false, error: 'crypto_unavailable' };
  const subject = siteSubject(userId);
  const r = createWalletTopupOrder(db, cfg, subject, { amountUsd: amt, channel });
  if (!r.ok) return { ok: false, error: r.error, ...(r.minCents ? { minCents: r.minCents } : {}) };
  if (channel === 'stars') {
    return { ok: true, orderNo: r.orderNo, deepLink: `https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}` };
  }
  const inv = await createNowPaymentsInvoice(cfg, {
    orderNo: r.orderNo, amountUsd: r.amountUsd,
    callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
    successUrl: `https://${cfg.rootDomain}/account/wallet`,
    cancelUrl: `https://${cfg.rootDomain}/account/wallet`,
    description: 'Bot Work wallet top-up',
  });
  if (!inv.ok) return { ok: false, error: 'invoice_failed' };
  attachNowPaymentsInvoice(db, r.orderNo, { invoiceId: inv.invoiceId });
  return { ok: true, orderNo: r.orderNo, invoiceUrl: inv.invoiceUrl };
}

export async function walletPointsBuyAction(env, userId, { pack, channel = 'stars' } = {}) {
  return { ok: false, error: 'hosted_retired' }; // hosted-stop1
  const { db, cfg } = env;
  const def = POINTS_PACKS[String(pack || '')];
  if (!def) return { ok: false, error: 'bad_pack' };
  if (channel !== 'stars' && channel !== 'waffo' && channel !== 'crypto') return { ok: false, error: 'bad_channel' };
  // Fail closed BEFORE the order exists, per leg (drawer discipline).
  if (channel === 'waffo' && !waffoPointsCheckoutEnabled(cfg)) return { ok: false, error: 'points_card_unavailable' };
  if (channel === 'crypto' && !nowPaymentsEnabled(cfg)) return { ok: false, error: 'crypto_unavailable' };
  const subject = siteSubject(userId);
  const r = createPointsPackOrder(db, cfg, subject, { pack: def.key, channel });
  if (!r.ok) return { ok: false, error: r.error };
  if (channel === 'stars') {
    return { ok: true, orderNo: r.orderNo, deepLink: `https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}` };
  }
  if (channel === 'waffo') {
    const co = await createWaffoPointsCheckout(cfg, {
      orderNo: r.orderNo, amountUsd: r.amountUsd,
      successUrl: `https://${cfg.rootDomain}/account/wallet`,
    });
    if (!co.ok) return { ok: false, error: 'checkout_failed' };
    attachWaffoCheckout(db, r.orderNo, { sessionId: co.sessionId });
    return { ok: true, orderNo: r.orderNo, checkoutUrl: co.checkoutUrl };
  }
  const inv = await createNowPaymentsInvoice(cfg, {
    orderNo: r.orderNo, amountUsd: r.amountUsd,
    callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
    successUrl: `https://${cfg.rootDomain}/account/wallet`,
    cancelUrl: `https://${cfg.rootDomain}/account/wallet`,
    description: `Bot Work points pack ${def.key}`,
  });
  if (!inv.ok) return { ok: false, error: 'invoice_failed' };
  attachNowPaymentsInvoice(db, r.orderNo, { invoiceId: inv.invoiceId });
  return { ok: true, orderNo: r.orderNo, invoiceUrl: inv.invoiceUrl };
}

export function walletSubscribeAction(env, userId, { tier } = {}) {
  return { ok: false, error: 'hosted_retired' }; // hosted-stop1
  const { db, cfg } = env;
  if (!TIERS[tier] || tier === 'free') return { ok: false, error: 'bad_request' };
  const subject = siteSubject(userId);
  const o = createSubOrder(db, cfg, subject, { tier, channel: 'balance' });
  if (!o.ok) return { ok: false, error: o.error };
  const paid = paySubOrderWithBalance(db, cfg, o.orderNo, { actor: `wallet-chat:user:${userId}` });
  if (!paid.ok) return { ok: false, error: paid.error };
  return { ok: true, orderNo: o.orderNo, balanceCents: paid.balanceCents, balanceText: fmtC(paid.balanceCents) };
}

export function walletAutosettleAction(env, userId, enabled) {
  const subject = siteSubject(userId);
  /* loop151: discarded walletSetAutosettle's {ok:false} and always
     claimed success. Propagate the verdict. */
  const r151 = walletSetAutosettle(env.db, subject, !!enabled, { actor: `user:${userId}` });
  return r151.ok ? { ok: true } : { ok: false, error: r151.error || 'autosettle_failed' };
}

export function walletRuleRevoke(env, userId, ruleId) {
  const row = env.db.prepare('SELECT * FROM wallet_rules WHERE id = ? AND user_id = ?').get(Number(ruleId), userId);
  if (!row) return { ok: false, error: 'not_found' };
  env.db.prepare("UPDATE wallet_rules SET status = 'revoked', updated_at = ? WHERE id = ?").run(Date.now(), row.id);
  return { ok: true };
}
