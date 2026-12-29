// In-conversation plugin market (T-176 batch 1, 2026-12-02): the
// server half of the `+` drawer on the chat page. Two JSON faces under
// the chat site's own session auth (registered in pages-chat.js):
//
//   GET  /agent/market/catalog?bot=<localBotId>
//   POST /agent/market/bot-action { pluginId, bot: <localBotId>, action }
//
// Both are always on (the former BW_MARKETCHAT switch was removed in
// the 2026-12-03 feature-switch cleanup) and decoupled from
// reviewHide — the drawer is a conversation surface, not a page.
//
// The catalog row is the drawer's whole world: publicRow's fields plus
// the per-target-bot install state (the hosted_plugin_installs ledger),
// the caller's entitlement for paid rows, and the install gate split
// into display reasons. The gate split mirrors runMarketBotAction's
// refusal order in pages-plugin.js — official, then runtime tier, then
// host range, then entitlement — and the framework compat reason codes
// those map to are noted per reason; the ACTION itself still runs
// through runMarketBotAction, so nothing here can widen a gate: this
// module only describes, the core decides.
import { randomBytes } from 'node:crypto';
import { publishedPlugins, pluginDisplayName, pluginDisplayDesc, isOfficialRow, hostRangeSatisfied, runMarketBotAction } from './pages-plugin.js';
import { listUserBots, ledgerRow, ledgerForUser } from './plugin-hosted.js';
import { activeEntitlement } from './sub-orders.js';
import { siteSubject } from './billing.js';
import { capMap } from './client-ip.js';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight29 */
import { foldSearch, searchHit } from './search-fold.js'; /* loopnight63 */

function jsonField(v, dflt) {
  if (v == null || v === '') return dflt;
  if (typeof v === 'object') return v;
  try { const p = JSON.parse(v); return p ?? dflt; } catch { return dflt; }
}

// Display block reason -> the framework compat gate's reason code for
// the same fact (agent-framework plugins/compat.ts). 'paid' is not a
// compat code — the plugin IS compatible; it is the entitlement gate.
export const MARKET_BLOCK_COMPAT = {
  'not-official': null, // drawer-track rule, not a compat fact
  tier: 'runtime-tier-unsupported',
  host: 'host-version-mismatch',
  paid: null, // entitlement gate (purchase first), not compatibility
};

export function marketDrawerRow(db, cfg, user, r, fwBotId, lang) {
  const official = isOfficialRow(cfg, r);
  const tier = String(r.runtime_tier || '');
  const hostOk = hostRangeSatisfied(r.host_range);
  const cents = Math.max(0, Math.floor(Number(r.price_cents) || 0)); /* loopnight29 */
  const entitled = cents > 0 ? Boolean(activeEntitlement(db, siteSubject(user.id), r.id)) : false;
  const contributions = jsonField(r.contributions, {});
  const tools = Array.isArray(contributions?.tools) ? contributions.tools : [];
  const permissions = jsonField(r.permissions, {});
  let blockReason = null;
  if (!official) blockReason = 'not-official';
  else if (tier !== 'L0') blockReason = 'tier';
  else if (!hostOk) blockReason = 'host';
  else if (cents > 0 && !entitled) blockReason = 'paid';
  const led = fwBotId ? ledgerRow(db, user.id, fwBotId, r.id) : null;
  return {
    id: r.id,
    name: pluginDisplayName(r, lang),
    description: pluginDisplayDesc(r, lang),
    publisher: cleanDisplayName(String(r.publisher || ''), 120), /* loopnight29 */
    version: truncateChars(String(r.version || ''), 64),
    category: truncateChars(String(r.category || ''), 64),
    priceCents: cents,
    official,
    tier,
    hostOk,
    entitled,
    /* loopnight29: manifest arrays are publisher-shaped; cap the
       projection instead of shipping them whole to the drawer. */
    tools: tools.slice(0, 50).map((t) => cleanDisplayName(String(t?.name || ''), 80)).filter(Boolean),
    permNetwork: Array.isArray(permissions?.network) ? permissions.network.slice(0, 50).map((x) => truncateChars(String(x), 200)) : [],
    permSecrets: Array.isArray(permissions?.secrets) ? permissions.secrets.length : 0,
    permTools: Array.isArray(permissions?.tools) ? permissions.tools.length : 0,
    // A plugin that contributes no tools does its work through its own
    // page — with the pages hidden it cannot be used from chat; the
    // drawer says so on the row instead of pretending otherwise.
    pageOnly: tools.length === 0,
    state: led ? String(led.state || '') : '',
    canInstall: blockReason === null,
    blockReason,
    blockCompat: blockReason ? MARKET_BLOCK_COMPAT[blockReason] : null,
  };
}

// The catalog face: the caller's bots (for the drawer's target picker)
// + every published row described against the chosen target bot.
// botLocalId names a hosted_bots.local_bot_id of THIS user; anything
// else (missing, foreign, stale) falls back to the first bot, and to
// no target when the account has no bots at all (browse-only drawer).
export async function marketCatalogFor(ctx, botLocalId) {
  const bots = await listUserBots(ctx.db, ctx.cfg, ctx.user.id);
  const chosen = bots.find((b) => b.localBotId === botLocalId) || bots[0] || null;
  const rows = publishedPlugins(ctx.db).slice(0, 200).map((r) => marketDrawerRow(ctx.db, ctx.cfg, ctx.user, r, chosen?.fwBotId || '', ctx.lang)); /* loopnight29 */
  return { bots, bot: chosen, rows };
}

// The action face: local bot id -> fw bot id (ownership is the lookup
// itself — a bot that is not the caller's simply does not resolve),
// then the shared deterministic core decides (and re-checks ownership
// on its own, two layers as everywhere on this track).
export async function marketActionFor(ctx, { pluginId, botLocalId, action }) {
  const row = ctx.db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
    .get(ctx.user.id, String(botLocalId || ''));
  if (!row) return { code: 'failed' };
  return runMarketBotAction(ctx.db, ctx.cfg, ctx.user, pluginId, { fwBotId: row.fw_bot_id, action });
}

/* ---------- @插件市场 / #插件市场: the market pseudo-executor (batch 3) ---------- */

// The market is a SITE service, not a chain executor (the store /
// wallet precedent): the picker carries a synthesized candidate with
// targetId 'market' and kind 'market'; the hosted admission layer
// intercepts its segments before anything is forwarded — the
// framework has no market target and never sees one. '@' asks pin
// the catalog's deterministic facts (the same published rows the
// drawer reads, plus the caller's own install ledger) into the run
// for the model to answer from — read-only, no install, no ledger
// write, no chain budget. '#' delegations mint a confirmation draft
// (the #wallet / #商店 discipline): the ONLY execution trigger is
// the owner's own confirm on the draft card, and execution runs the
// drawer's one action gate (marketActionFor -> runMarketBotAction)
// — never a second path. A paid, unentitled plugin is NOT
// confirmable here: its draft is blocked 'paid' and the card hands
// the user to the batch-2 purchase card (the AI never pays, and a
// '#' sentence is not a payment). Drafts live 30 minutes; an expired
// draft is a REFUSAL (the standing timeout-equals-rejection ruling).

export const MARKET_TARGET_ID = 'market';
const MARKET_DRAFT_TTL_MS = 30 * 60 * 1000;
const MARKET_ASK_MAX = 20;

const MARKET_CANDIDATE_NAMES = {
  zh: '插件市场', tw: '插件市場', en: 'Plugin Market', ja: 'プラグイン市場', ko: '플러그인 마켓',
  es: 'Mercado de plugins', fr: 'Marché de plugins', de: 'Plugin-Marktplatz', ru: 'Магазин плагинов', pt: 'Mercado de plugins',
  it: 'Mercato dei plugin', ar: 'سوق الإضافات', hi: 'प्लगइन बाज़ार', id: 'Pasar Plugin', vi: 'Chợ plugin',
};
const MARKET_CANDIDATE_DESCS = {
  zh: '问插件与兼容 · 派活安装走确认卡',
  tw: '問插件與相容 · 派活安裝走確認卡',
  en: 'Ask about plugins & compatibility · installs go through a confirmation card',
  ja: 'プラグインと互換性を聞く · インストールは確認カード経由',
  ko: '플러그인 및 호환성 문의 · 설치는 확인 카드로 진행',
  es: 'Pregunta por plugins y compatibilidad · las instalaciones pasan por una tarjeta de confirmación',
  fr: 'Plugins et compatibilité · les installations passent par une carte de confirmation',
  de: 'Plugins & Kompatibilität fragen · Installationen nur per Bestätigungskarte',
  ru: 'Спросить о плагинах и совместимости · установка только через карточку подтверждения',
  pt: 'Pergunte sobre plugins e compatibilidade · instalações passam por um cartão de confirmação',
  it: 'Chiedi plugin e compatibilità · le installazioni passano da una scheda di conferma',
  ar: 'اسأل عن الإضافات والتوافق · التثبيت عبر بطاقة تأكيد',
  hi: 'प्लगइन और संगतता पूछें · इंस्टॉल पुष्टि कार्ड से होते हैं',
  id: 'Tanya plugin & kompatibilitas · pemasangan lewat kartu konfirmasi',
  vi: 'Hỏi về plugin & tương thích · cài đặt qua thẻ xác nhận',
};

export function marketCandidateFor(lang) {
  return {
    id: MARKET_TARGET_ID,
    name: MARKET_CANDIDATE_NAMES[lang] || MARKET_CANDIDATE_NAMES.en,
    kind: 'market',
    status: 'active',
    description: MARKET_CANDIDATE_DESCS[lang] || MARKET_CANDIDATE_DESCS.en,
  };
}

/* ----- @插件市场: catalog facts pinned into the run (read-only) ----- */

// The caller's install state for one plugin, aggregated across
// their bots (the ask answers "do I have it", not "on which bot"):
// installed anywhere wins, then disabled anywhere.
function askStateFor(ledger, pluginId) {
  let state = '';
  for (const row of ledger) {
    if (row.plugin_id !== pluginId) continue;
    if (row.state === 'installed') return 'installed';
    if (row.state === 'disabled') state = 'disabled';
  }
  return state;
}

function pricePhrase(cents, zh) {
  if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; /* loop103: unknown price read Free */
  const c99 = Math.round(Number(cents));
  return Number.isFinite(c99) && c99 > 0 ? `$${(c99 / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : (c99 === 0 ? (zh ? '免费' : 'Free') : '—'); /* loop103 grouped */
}
function statePhrase(state, zh) {
  if (state === 'installed') return zh ? '已安装' : 'installed';
  if (state === 'disabled') return zh ? '已停用' : 'disabled';
  return zh ? '未安装' : 'not installed';
}

const ASK_FACTS_ZH = ({ q, rows }) => [
  '[插件市场事实 · 由站点市场服务确定性提供，不是模型推测]',
  `用户向插件市场服务咨询：「${q}」`,
  rows.length
    ? `当前已发布插件 ${rows.length} 件：`
    : '当前没有已发布的插件。',
  ...rows.map((v) => `- 「${v.name}」（${v.id}）${pricePhrase(v.priceCents, true)} · ${v.official ? '官方' : '第三方'} · ${v.tier || 'L0'} · ${statePhrase(v.state, true)}`),
  '请只基于以上事实回答用户关于这些插件的问题，不要编造价格、兼容性或功能。市场服务本身不安装、不动账：要安装请引导用户用 + 抽屉亲手装，或用 #插件市场 派活并在确认卡上确认；你自己安装时照常走插件工具的既有闸门。',
  '[/插件市场事实]',
].filter(Boolean).join('\n');

const ASK_FACTS_EN = ({ q, rows }) => [
  '[Plugin market facts · provided deterministically by the site market service, not model guesses]',
  `The user asked the plugin market service: "${q}"`,
  rows.length
    ? `${rows.length} published plugin(s):`
    : 'There are no published plugins right now.',
  ...rows.map((v) => `- "${v.name}" (${v.id}) ${pricePhrase(v.priceCents, false)} · ${v.official ? 'official' : 'third-party'} · ${v.tier || 'L0'} · ${statePhrase(v.state, false)}`),
  'Answer the user\'s questions about these plugins from these facts only; never invent prices, compatibility or features. The market service itself never installs or moves money: for an install, point the user to the + drawer, or to a #插件市场 delegation confirmed on its card; your own installs keep going through the plugin tools\' existing gates.',
  '[/Plugin market facts]',
].filter(Boolean).join('\n');

// One @插件市场 ask: pin the whole published catalog's facts (the
// catalog is small and the question is usually about the catalog
// itself — "what's free", "do I have X"). Returns the facts block
// and the deterministic summary card for the client.
export function marketAskFor(env, user, task) {
  const { db, cfg, lang } = env;
  /* loopnight29: the question and plugin names are pinned into the
     run as facts — single-line, bounded, bidi-clean, or a crafted
     name/question forges the facts block's closing marker. */
  const q = cleanDisplayName(String(task || ''), 500);
  const ledger = ledgerForUser(db, user.id);
  const catalog = publishedPlugins(db);
  const views = catalog.slice(0, MARKET_ASK_MAX).map((r) => ({
    id: truncateChars(String(r.id || ''), 128),
    name: pluginDisplayName(r, lang),
    priceCents: Math.max(0, Math.floor(Number(r.price_cents) || 0)),
    official: isOfficialRow(cfg, r),
    tier: String(r.runtime_tier || ''),
    state: askStateFor(ledger, r.id),
  }));
  const zh = lang === 'zh' || lang === 'tw';
  const factsText = (zh ? ASK_FACTS_ZH : ASK_FACTS_EN)({ q, rows: views })
    /* loopnight29: count truth when the catalog outgrows the cap. */
    + (catalog.length > views.length ? (zh ? `\n（另有 ${catalog.length - views.length} 件未列出）` : `\n(${catalog.length - views.length} more not listed)`) : '');
  return {
    factsText,
    card: {
      query: q,
      total: catalog.length,
      items: views.map((v) => ({
        id: v.id, name: v.name,
        priceText: pricePhrase(v.priceCents, zh),
        official: v.official, state: v.state,
      })),
    },
  };
}

/* ----- #插件市场: intent parsing (deterministic, conservative) ----- */

// The action is read off the owner's own words; uninstall/disable
// are matched BEFORE install/enable (uninstall contains "install",
// 停用 must win over a bare 装 elsewhere in the sentence). What
// remains after stripping the verb is the plugin query, matched
// against the published catalog by id / display name.
export function parseMarketTask(task) {
  const t = String(task || '').trim();
  if (!t) return { action: 'install', query: '' };
  /* loopnight29: "不要安装X" minted an install draft for X. A negated
     instruction is not an instruction — no draft target. */
  if (/(不要|别|勿|禁止|取消|不用|无需|do not|don't|never|no need)/i.test(t)) return { action: 'install', query: '' };
  let action = 'install';
  let query = t;
  /* loopnight29: English verbs need word boundaries ("address" is
     not "add", "removed" in a name is not an uninstall order). */
  const rules = [
    ['uninstall', /(卸载|卸掉|删除|移除|\buninstall\b|\bremove\b)/i],
    ['disable', /(停用|禁用|\bdisable\b)/i],
    ['enable', /(启用|开启|\benable\b)/i],
    ['install', /(安装|装上|装个|装|\binstall\b|\badd\b)/i],
  ];
  for (const [a, re] of rules) {
    if (re.test(t)) { action = a; query = t.replace(re, ' '); break; }
  }
  query = truncateChars(query
    .replace(/(帮我|请|麻烦|给我的?机器人|给机器人|插件)/g, ' ')
    .replace(/\s+/g, ' ').trim(), 80); /* loopnight29 */
  return { action, query };
}

// Best catalog match for a free-text query: exact id, then exact
// display name, then id substring, then name substring (the
// caller's language display name or the raw manifest name).
function matchPublishedPlugin(db, cfg, lang, query) {
  const q = foldSearch(String(query || '').trim()); /* loopnight63: cafe/fullwidth match like the drawer search */
  if (!q) return null;
  const rows = publishedPlugins(db);
  const nameOf = (r) => pluginDisplayName(r, lang);
  const exact = rows.find((r) => foldSearch(r.id) === q)
    || rows.find((r) => foldSearch(nameOf(r)) === q || foldSearch(r.name) === q);
  if (exact) return exact;
  /* loopnight29: a one-letter Latin substring matched the first
     catalog row arbitrarily and drafted an action on it. */
  if (q.length < 2 && !/[\u4e00-\u9fff]/.test(q)) return null;
  return rows.find((r) => searchHit(r.id, q))
    || rows.find((r) => searchHit(nameOf(r), q) || searchHit(r.name, q)) /* loopnight63 token-AND */
    || null;
}

/* ----- #插件市场 drafts: mint, view, confirm, cancel ----- */

const marketDrafts = new Map(); // `${userId}:${id}` -> draft record
const marketDraftKey = (userId, id) => `${userId}:${id}`;

function sweepMarketDrafts(now = Date.now()) {
  for (const [k, d] of marketDrafts) {
    if (d.status === 'pending' && now - d.createdAt > MARKET_DRAFT_TTL_MS) d.status = 'expired';
    if (d.status !== 'confirming' && now - d.createdAt > MARKET_DRAFT_TTL_MS * 4) marketDrafts.delete(k); /* loopnight29 */
  }
}

function marketDraftView(d) {
  return {
    id: d.id, kind: 'market_action', status: d.status,
    action: d.action, pluginId: d.pluginId, pluginName: d.pluginName,
    botLocalId: d.botLocalId, botName: d.botName,
    priceCents: d.priceCents,
    blocked: d.blocked || null,
    ...(d.result ? { result: d.result } : {}),
  };
}

// Mint a draft (or a blocked, button-less info view) from one
// #插件市场 segment. The target bot is the caller's first bot — the
// same default the drawer's catalog face picks. Every gate the
// drawer applies is re-judged here through marketDrawerRow (the one
// gate split): a plugin the drawer would refuse is blocked AT MINT
// with the same reason; confirm re-runs the real action gate
// regardless. Paid + unentitled is its own blocked code: the card
// hands over to the purchase card instead of confirming.
export async function createMarketDraft(env, user, task) {
  sweepMarketDrafts();
  const { db, cfg, lang } = env;
  const intent = parseMarketTask(task);
  const base = {
    id: null, userId: user.id, status: 'pending', createdAt: Date.now(),
    blocked: null, result: null,
    action: intent.action, pluginId: null, pluginName: null,
    botLocalId: null, botName: '', priceCents: 0,
  };
  const mint = (d) => {
    if (!d.blocked) {
      d.id = randomBytes(8).toString('hex');
      marketDrafts.set(marketDraftKey(user.id, d.id), d);
      capMap(marketDrafts, 5000); // loopnight14: TTL sweep alone left mint-rate unbounded
    }
    return marketDraftView(d);
  };

  if (!intent.query) return mint({ ...base, blocked: { code: 'not_found' } });
  const row = matchPublishedPlugin(db, cfg, lang, intent.query);
  if (!row) return mint({ ...base, blocked: { code: 'not_found' } });
  const bots = await listUserBots(db, cfg, user.id);
  const bot = bots[0] || null;
  const view = marketDrawerRow(db, cfg, user, row, bot?.fwBotId || '', lang);
  const d = {
    ...base,
    pluginId: row.id, pluginName: view.name,
    botLocalId: bot?.localBotId || null, botName: bot?.name || bot?.localBotId || '',
    priceCents: view.priceCents,
  };
  if (!bot) { d.blocked = { code: 'no_bot' }; return mint(d); }
  if (intent.action === 'install') {
    if (view.state === 'installed') { d.blocked = { code: 'already_installed' }; return mint(d); }
    if (view.state === 'disabled') { d.blocked = { code: 'is_disabled' }; return mint(d); }
    if (view.blockReason === 'paid') { d.blocked = { code: 'paid' }; return mint(d); }
    if (view.blockReason) { d.blocked = { code: view.blockReason }; return mint(d); }
  } else if (intent.action === 'uninstall' || intent.action === 'disable') {
    if (view.state !== 'installed' && view.state !== 'disabled') { d.blocked = { code: 'not_installed' }; return mint(d); }
    if (intent.action === 'disable' && view.state === 'disabled') { d.blocked = { code: 'already_disabled' }; return mint(d); }
  } else if (intent.action === 'enable') {
    if (view.state !== 'disabled') { d.blocked = { code: 'not_disabled' }; return mint(d); }
  }
  return mint(d);
}

export function getMarketDraft(userId, id) {
  sweepMarketDrafts();
  return marketDrafts.get(marketDraftKey(userId, String(id || ''))) || null;
}

export function cancelMarketDraft(userId, id) {
  const d = getMarketDraft(userId, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'pending') d.status = 'cancelled';
  return { ok: true, draft: marketDraftView(d) };
}

export async function confirmMarketDraft(env, user, id) {
  const d = getMarketDraft(user.id, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'expired') return { ok: false, error: 'expired', draft: marketDraftView(d) };
  if (d.status !== 'pending') return { ok: false, error: 'not_pending', draft: marketDraftView(d) };
  // Flip synchronously before any await (the store/wallet drafts'
  // discipline): a double-tap can never run the action gate twice.
  d.status = 'confirming';
  try {
    const r = await marketActionFor(
      { db: env.db, cfg: env.cfg, user },
      { pluginId: d.pluginId, botLocalId: d.botLocalId, action: d.action },
    );
    const okCodes = { install: 'installed', uninstall: 'uninstalled', enable: 'enabled', disable: 'disabled' };
    if (r && r.code === okCodes[d.action]) {
      d.result = { code: r.code };
      d.status = 'confirmed';
      return { ok: true, draft: marketDraftView(d) };
    }
    // The gate refused at confirm time (state moved since mint):
    // back to pending so the owner can re-decide on fresh facts —
    // the refusal code rides the answer, never a silent failure.
    d.status = 'pending';
    return { ok: false, error: (r && r.code) || 'failed', draft: marketDraftView(d) };
  } catch (e) {
    d.status = 'pending';
    throw e;
  }
}

/* ---------- segment handling at run admission (hosted.js) ---------- */

// Split the market segments out of one run's composer segments:
// '@' asks produce the pinned facts + deterministic card; '#'
// delegations mint confirmation drafts. Returns { ask, drafts,
// taskPrefix } — the caller strips the segments from what the
// framework receives and prepends taskPrefix to the task text.
export async function handleMarketSegments(env, user, segs) {
  let ask = null;
  let taskPrefix = '';
  const draftViews = [];
  let mintedDrafts = 0;
  const seenAsk149 = new Set(); /* loop149: identical ask dedup, wallet loop147 precedent */
  for (const seg of segs) {
    if (seg.sigil === '@') {
      /* loop149: the identical @插件市场 question twice pinned the
         same catalog facts twice and doubled the card query. */
      const askKey149 = String(seg.task || '').trim().replace(/\s+/g, ' ');
      if (seenAsk149.has(askKey149)) continue;
      seenAsk149.add(askKey149);
      /* loop144: every @插件市场 ask carries its own question —
         keeping only the first silently dropped the second
         question from the pinned facts and the card (store loop143
         same shape). Facts accumulate per ask; the single summary
         card aggregates the queries (total/items are the same
         catalog, never summed). */
      const a = marketAskFor(env, user, seg.task);
      if (a) {
        taskPrefix += `${a.factsText}\n\n`;
        if (!ask) ask = a;
        else {
          ask = {
            ...ask,
            card: {
              ...ask.card,
              query: [ask.card.query, a.card.query].filter(Boolean).join(' / '),
            },
          };
        }
      }
    } else if (seg.sigil === '#' && mintedDrafts < 4) {
      /* loop144: the cap bounds MINTED drafts (loopnight29) — a
         blocked info view mints nothing, so it must not crowd out
         a later valid #插件市场 segment. */
      const view = await createMarketDraft(env, user, seg.task);
      if (view) {
        draftViews.push(view);
        if (!view.blocked) mintedDrafts++;
      }
    }
  }
  return { ask, drafts: draftViews, taskPrefix };
}
