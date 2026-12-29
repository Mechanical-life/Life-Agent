import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { isPoolBand, poolBandForModel } from './brand.js';

// Official configuration layer (entered in HQ; user decision 2026-11-11 18:44): one settings key-value table carries all
// official fixed credentials; sensitive values return only "configured + last-4 mask" on the read side, and the write side only replaces, never echoes
// (the SA vault.js credential-handling policy: originals go in but never out; the UI sees only status).
// Effect: after saving, applyDbSettings overwrites the DB values into the in-process cfg (same fields as config.json/env),
// and downstream consumers (mailer / OAuth / chat model hooks / upstream shop) keep reading cfg, unaware of the source.

// key -> its landing spot on cfg plus metadata. A secret's value is never returned to the browser in full.
// T-144 B5: numeric settings render as controls, not bare number inputs —
// ctl "stepper" = small-range integer (clamps at numMin only, no max);
// ctl "wake" = wake slider over numRange with numStep; the POST handler
// already rejects out-of-range values via def.numRange (see hq.js).
// numDefault is the code fallback (config.js / groups.js / e2ee.js),
// used only as the display value while the row is blank; a blank row
// still submits blank until the admin touches the control (no silent
// change). Wake bounds are B5-chosen (max = 10x default, day counts
// capped at 365) and adjustable — see the B5 batch report.
export const SETTING_DEFS = [
  { key: 'shopUpstreamBaseUrl', labelKey: 'shopUpstreamBaseUrl', secret: false, group: 'shop', apply: (cfg, v) => { cfg.shopUpstreamBaseUrl = v; } },
  { key: 'shopUpstreamApiKey', labelKey: 'shopUpstreamApiKey', secret: true, group: 'shop', apply: (cfg, v) => { cfg.shopUpstreamApiKey = v; } },
  // Bunny upstream (T-117, owner decision 2026-11-17: keys are entered by the owner in HQ, never via chat or the assistant):
  // the store-resale key and the SheerID verification key are separate credentials from two separate Bunny services, stored side by side.
  // This batch is storage only — provider wiring, catalog sync and pricing land in the T-117 backend batches, not here.
  { key: 'bunnyBaseUrl', labelKey: 'bunnyBaseUrl', secret: false, group: 'shop', apply: (cfg, v) => { cfg.bunnyBaseUrl = v; } },
  { key: 'bunnyApiKey', labelKey: 'bunnyApiKey', secret: true, group: 'shop', apply: (cfg, v) => { cfg.bunnyApiKey = v; } },
  { key: 'bunnySheerIdApiKey', labelKey: 'bunnySheerIdApiKey', secret: true, group: 'shop', apply: (cfg, v) => { cfg.bunnySheerIdApiKey = v; } },
  // (price_uplift_pp / bunnyMarkupTiers retired from the settings surface 2026-11-23, owner ruling: formula
  // pricing unified to the single cost x1.075 pull rule, so the tiered-pricing controls drive nothing.
  // Stored rows may still exist in the settings table; they are inert and are never written again.)
  // Shop receiving (user decision 2026-11-11 19:06: receiving is configured in the HQ console): the address is either the same source as the main site or filled in at the console;
  // the user surface calls it only the "receiving address"; the note text is written by admins, multi-line. All three items are public information, not secrets.
  { key: 'shopPayAddress', labelKey: 'shopPayAddress', secret: false, group: 'shop', apply: (cfg, v) => { cfg.shopPayAddress = v; } },
  { key: 'shopPayNetwork', labelKey: 'shopPayNetwork', secret: false, group: 'shop', apply: (cfg, v) => { cfg.shopPayNetwork = v; } },
  { key: 'shopPayNote', labelKey: 'shopPayNote', secret: false, multiline: true, group: 'shop', apply: (cfg, v) => { cfg.shopPayNote = v; } },
  // Subscription payment page (2026-11-20): the multi-chain receiving addresses are ONE JSON
  // list ([{chain, asset, address}]); a malformed value parses to an empty list (the payment
  // page then honestly offers no chain channel). Stars-per-USD is the subscription invoice
  // conversion shared with the gateways (their env default is the same 50).
  { key: 'subPayAddresses', labelKey: 'subPayAddresses', secret: false, multiline: true, group: 'shop', apply: (cfg, v) => { cfg.subPayAddresses = parseSubPayAddresses(v); } },
  { key: 'subStarsPerUsd', labelKey: 'subStarsPerUsd', secret: false, numeric: true, group: 'shop', ctl: 'wake', numRange: [1, 500], numStep: 1, numDefault: 50, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.subStarsPerUsd = n; } },
  // Owner exemption whitelist for subscriptions (2026-11-20): comma-separated site user ids
  // (full subject keys like u:12 / tg:123 also accepted); whitelisted subjects never subscribe,
  // never burn credits and pass every tier gate.
  { key: 'subscriptionOwnerUids', labelKey: 'subscriptionOwnerUids', secret: false, group: 'ops', apply: (cfg, v) => { cfg.subscriptionOwnerUids = v ? v.split(',').map(s => s.trim()).filter(Boolean) : []; } },
  // After-sales policy parameters (T-31 S1, ruling section 6: acceptance days and free change-of-mind refund counts go into the settings shop group, HQ-configurable):
  // shopAfterSaleDays = acceptance days for bad-card after-sales cases from delivery (default 7); shopRefundFreeChanges = free unshipped change-of-mind refunds per account or
  // receiving address within 30 days (default 2); beyond that, unshipped refunds deduct the actual network fee.
  { key: 'shopAfterSaleDays', labelKey: 'shopAfterSaleDays', secret: false, numeric: true, group: 'shop', ctl: 'stepper', numMin: 1, numDefault: 7, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.shopAfterSaleDays = n; } },
  { key: 'shopRefundFreeChanges', labelKey: 'shopRefundFreeChanges', secret: false, numeric: true, group: 'shop', ctl: 'stepper', numMin: 0, numDefault: 2, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n >= 0) cfg.shopRefundFreeChanges = n; } },
  { key: 'resendApiKey', labelKey: 'resendApiKey', secret: true, group: 'mail', apply: (cfg, v) => { cfg.resendApiKey = v; } },
  { key: 'mailFrom', labelKey: 'mailFrom', secret: false, group: 'mail', apply: (cfg, v) => { cfg.mailFrom = v; } },
  // In-house human-verification master switch (T-45): same gate for sign-in / code issuing; '1' on (default), '0' emergency off.
  { key: 'humanCheckEnabled', labelKey: 'humanCheckEnabled', secret: false, toggle: true, group: 'ops', apply: (cfg, v) => { cfg.humanCheckEnabled = String(v).trim() === '1'; } },
  // CF Turnstile for the sign-in page (owner-keyed in HQ, 2026-11-17): only the login challenge gets a settings slot — the
  // site-wide challenge is configured on the Cloudflare side and deliberately has none. Storage only: no page reads these
  // values yet; wiring the login widget is a separate batch (the T-45 hooks in config.js/mailer.js stay as they are).
  { key: 'turnstileLoginSiteKey', labelKey: 'turnstileLoginSiteKey', secret: false, group: 'ops', apply: (cfg, v) => { cfg.turnstileLoginSiteKey = v; } },
  { key: 'turnstileLoginSecretKey', labelKey: 'turnstileLoginSecretKey', secret: true, group: 'ops', apply: (cfg, v) => { cfg.turnstileLoginSecretKey = v; } },
  { key: 'githubClientId', labelKey: 'githubClientId', secret: false, group: 'oauth', apply: (cfg, v) => { cfg.oauth.github.clientId = v; } },
  { key: 'githubClientSecret', labelKey: 'githubClientSecret', secret: true, group: 'oauth', apply: (cfg, v) => { cfg.oauth.github.clientSecret = v; } },
  { key: 'googleClientId', labelKey: 'googleClientId', secret: false, group: 'oauth', apply: (cfg, v) => { cfg.oauth.google.clientId = v; } },
  { key: 'googleClientSecret', labelKey: 'googleClientSecret', secret: true, group: 'oauth', apply: (cfg, v) => { cfg.oauth.google.clientSecret = v; } },
  { key: 'telegramBotUsername', labelKey: 'telegramBotUsername', secret: false, group: 'oauth', apply: (cfg, v) => { cfg.oauth.telegram.botUsername = v; } },
  { key: 'telegramBotToken', labelKey: 'telegramBotToken', secret: true, group: 'oauth', apply: (cfg, v) => { cfg.oauth.telegram.botToken = v; } },
  // Telegram sign-in OIDC (F-2, T-72 group 4): the Client ID/Secret issued on the BotFather "Login Widget (OIDC)" tab,
  // a separate credential set from the bot username/token above, with two purposes (sign-in uses the OIDC authorization-code flow,
  // the bot backend uses the Bot API token); neither replaces the other.
  { key: 'telegramClientId', labelKey: 'telegramClientId', secret: false, group: 'oauth', apply: (cfg, v) => { cfg.oauth.telegram.clientId = String(v).trim(); } },
  { key: 'telegramClientSecret', labelKey: 'telegramClientSecret', secret: true, group: 'oauth', apply: (cfg, v) => { cfg.oauth.telegram.clientSecret = String(v).trim(); } },
  // TG Mini App bridge (T-32): webhook path random segment — the webhook hangs at /tg/hook/<segment> and the segment value is the gate;
  // when unconfigured, the bot backend sleeps (endpoints 404). Same group and surface as telegramBotToken; changing the segment changes the webhook address.
  { key: 'telegramWebhookSecret', labelKey: 'telegramWebhookSecret', secret: true, group: 'oauth', apply: (cfg, v) => { cfg.telegramWebhookSecret = v; } },
  { key: 'modelApiUrl', labelKey: 'modelApiUrl', secret: false, group: 'ai', apply: (cfg, v) => { cfg.modelApiUrl = v; } },
  { key: 'modelName', labelKey: 'modelName', secret: false, group: 'ai', apply: (cfg, v) => { cfg.modelName = v; } },
  // Hosted agent gateway keys (2026-11-18): the ticket key gets an HQ slot in the ai group — a DB row wins,
  // config.json/env stays the cold-start fallback (the same read order as every other official key), and
  // clearing it in HQ turns hosted mode off, exactly like an empty config value.
  { key: 'hostedTicketKey', labelKey: 'hostedTicketKey', secret: true, group: 'ai', apply: (cfg, v) => { cfg.hostedTicketKey = v; } },
  // Hosted plugin narrow gate (2026-11-22): the entitlement assertion secret — sites signs,
  // the framework verifies (its AF_PLUGIN_ENTITLEMENT_SECRET must carry the same value).
  // Its own slot, never shared with the ticket key above; clearing it turns assertion
  // signing/verification off while the rest of the narrow gate keeps working.
  { key: 'pluginEntitlementSecret', labelKey: 'pluginEntitlementSecret', secret: true, group: 'ai', apply: (cfg, v) => { cfg.pluginEntitlementSecret = v; } },
  // Plugin submission AI review (plugin market batch 2): an OpenAI-compatible chat endpoint
  // used ONLY to draft a first-pass opinion for the human reviewer — it can never publish.
  // Unconfigured = the queue honestly shows "AI not configured" and review is fully manual.
  { key: 'pluginReviewAiKey', labelKey: 'pluginReviewAiKey', secret: true, group: 'ai', apply: (cfg, v) => { cfg.pluginReviewAiKey = v; } },
  { key: 'pluginReviewAiBase', labelKey: 'pluginReviewAiBase', secret: false, group: 'ai', apply: (cfg, v) => { cfg.pluginReviewAiBase = v; } },
  { key: 'pluginReviewAiModel', labelKey: 'pluginReviewAiModel', secret: false, group: 'ai', apply: (cfg, v) => { cfg.pluginReviewAiModel = v; } },
  // The platform model-key pool for hosted runs: a JSON array in ONE settings row, edited through the
  // dedicated pool editor on the settings page (pool: true — the generic settings form never renders it).
  // apply parses it into cfg.hostedModelKeyPool so the gateway resolves the default entry from cfg.
  { key: 'hostedModelKeys', labelKey: 'hostedModelKeys', secret: true, group: 'ai', pool: true, apply: (cfg, v) => { cfg.hostedModelKeyPool = parseHostedModelKeys(v); } },
  // Key-pool failover master switch (T-169 phase 1, ruling 2026-12-01 #2): ON (the default —
  // an absent row reads as on) the gateway dispatches the same-band credential GROUP
  // (modelCreds, order = priority) so the framework failover chain actually turns for pool
  // runs; OFF reverts to the legacy single-entry dispatch. cfg.poolFailover is set only when
  // a row exists; consumers must treat undefined as ON (see hosted.js poolDispatch).
  { key: 'hostedPoolFailover', labelKey: 'hostedPoolFailover', toggle: true, group: 'ai', apply: (cfg, v) => { cfg.poolFailover = v === '1'; } },
  // Deployed framework package version (T-169 phase 2 capability gate): the framework
  // exposes no runtime package-version probe (its /api/health carries only the protocol
  // number), so the version of record is written here by whichever deploy step ships the
  // framework package. Feature gates that depend on a minimum framework release (the
  // marathon race needs >= 1.8.53) read cfg.frameworkRelease; an absent row reads as ''
  // = no recorded capability, and such gates stay closed (an old framework silently
  // ignores unknown run-body fields, so guessing "capable" would fake the feature).
  { key: 'hostedFrameworkRelease', labelKey: 'hostedFrameworkRelease', secret: false, group: 'ai', apply: (cfg, v) => { cfg.frameworkRelease = String(v || '').trim(); } },
  // —— Telegram 机器人（双机器人 T1 批）：AI 机器人 @botworkai 与商店机器人
  // @storehubapp 各一份 token/启用开关/webhook 密钥（预留）。token 保存时由
  // HQ 向 Telegram getMe 核对用户名（hq.js checkBotToken），对不上不落库；
  // 核对结果存 tgAiBotCheck / tgStoreBotCheck（旁路状态行，不进通用表单）。
  { key: 'tgAiBotToken', labelKey: 'tgAiBotToken', secret: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).aiToken = v; } },
  { key: 'tgAiBotEnabled', labelKey: 'tgAiBotEnabled', toggle: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).aiEnabled = v === '1'; } },
  { key: 'tgAiBotWebhookSecret', labelKey: 'tgAiBotWebhookSecret', secret: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).aiWebhookSecret = v; } },
  { key: 'tgStoreBotToken', labelKey: 'tgStoreBotToken', secret: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).storeToken = v; } },
  { key: 'tgStoreBotEnabled', labelKey: 'tgStoreBotEnabled', toggle: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).storeEnabled = v === '1'; } },
  { key: 'tgStoreBotWebhookSecret', labelKey: 'tgStoreBotWebhookSecret', secret: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).storeWebhookSecret = v; } },
  // 搜索 API 钥（Tavily，2026-11-20 晚「外部主力＋自建兜底」批）：AI 机器人
  // 搜索的主力通道，机主在 HQ 自填、助手不经手（与机器人 token 同口径）。
  // 保存后经下发桥进网关配置文件（tgBots.searchApiKey），网关监管器据此
  // 热重建 AI 网关换上带钥搜索装配；留空/未填＝网关只用自托管 SearXNG 兜底。
  { key: 'tgSearchApiKey', labelKey: 'tgSearchApiKey', secret: true, group: 'bots', apply: (cfg, v) => { (cfg.tgBots ??= {}).searchApiKey = v; } },
  // Operations parameters (gap-fill batch): operations items that previously could only change via config.json/env all move into HQ —
  // support email (shown on the help page and in the footer), daily code-issuing cap (risk-control parameter), HQ sign-in IP allowlist (security switch).
  { key: 'supportEmail', labelKey: 'supportEmail', secret: false, group: 'ops', apply: (cfg, v) => { cfg.supportEmail = v; } },
  { key: 'codeDailyEmailLimit', labelKey: 'codeDailyEmailLimit', secret: false, numeric: true, group: 'ops', ctl: 'stepper', numMin: 1, numDefault: 10, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.codeDailyEmailLimit = n; } },
  { key: 'codeDailyIpLimit', labelKey: 'codeDailyIpLimit', secret: false, numeric: true, group: 'ops', ctl: 'stepper', numMin: 1, numDefault: 20, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.codeDailyIpLimit = n; } },
  { key: 'hqIpAllowlist', labelKey: 'hqIpAllowlist', secret: false, group: 'ops', apply: (cfg, v) => { cfg.hqIpAllowlist = v ? v.split(',').map(s => s.trim()).filter(Boolean) : []; } },
  // Public leaderboard master gate (item 161 policy pinned down, T-26): off by default — no public leaderboard surface anywhere on the site;
  // this switch is the only release gate for any future public leaderboard; while off, the framework-side buildLeaderboard computes internally only and is never exposed.
  { key: 'leaderboardPublic', labelKey: 'leaderboardPublic', secret: false, toggle: true, group: 'ops', apply: (cfg, v) => { cfg.leaderboardPublic = String(v).trim() === '1'; } },
  // Bute emergency retraction (T-15 recommendation): a version number filled in here is immediately hidden from the manifest and the bute download page (delisted).
  { key: 'buteDelisted', labelKey: 'buteDelisted', secret: false, group: 'ops', apply: (cfg, v) => { cfg.buteDelisted = v ? v.split(',').map(s => s.trim()).filter(Boolean) : []; } },
  // Provider directory ordering (T-68 D-5 part 2): the persistence landing spot for provider-card-wall drag ordering — a comma-separated list of
  // provider stable ids (upstream,resend,github,google,telegram,model,buff,bunny,bunnySheerId,turnstileLogin); the read side in hq.js catalogEntries sorts by this order, ignores unknown ids,
  // and appends unlisted ones at the end in default order. No new table, and it does not enter the cfg business surface.
  { key: 'hqProviderOrder', labelKey: 'hqProviderOrder', secret: false, group: 'ops', apply: (cfg, v) => { cfg.hqProviderOrder = v; } },
  // Community channels (T-28): community.'s real channel links come only from here; when unconfigured, pages honestly show "opening soon" and never fabricate a link.
  { key: 'communityTelegramUrl', labelKey: 'communityTelegramUrl', secret: false, group: 'community', apply: (cfg, v) => { cfg.communityTelegramUrl = v; } },
  { key: 'communityForumUrl', labelKey: 'communityForumUrl', secret: false, group: 'community', apply: (cfg, v) => { cfg.communityForumUrl = v; } },
  // Report evidence retention (T-35 design section 11 E6): days the evidence body is kept after a case closes (default 90); on expiry it is cleared automatically, keeping only the ruling record.
  { key: 'communityReportEvidenceDays', labelKey: 'communityReportEvidenceDays', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 365], numStep: 1, numDefault: 90, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityReportEvidenceDays = n; } },
  // Group-chat parameters (T-35 phase 2, design section 3.1): send rate (messages per user per group per minute), single-message length cap,
  // private-group member cap, per-person private-group creation cap. The read side in groups.js takes DB values as authoritative and falls back to the defaults here.
  { key: 'communityGroupMsgPerMin', labelKey: 'communityGroupMsgPerMin', secret: false, numeric: true, group: 'community', ctl: 'stepper', numMin: 1, numDefault: 20, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityGroupMsgPerMin = n; } },
  { key: 'communityGroupMsgMax', labelKey: 'communityGroupMsgMax', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 20000], numStep: 100, numDefault: 2000, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityGroupMsgMax = n; } },
  { key: 'communityGroupMaxMembers', labelKey: 'communityGroupMaxMembers', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 2000], numStep: 1, numDefault: 200, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityGroupMaxMembers = n; } },
  { key: 'communityGroupMaxPerUser', labelKey: 'communityGroupMaxPerUser', secret: false, numeric: true, group: 'community', ctl: 'stepper', numMin: 1, numDefault: 5, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityGroupMaxPerUser = n; } },
  // E2EE mailbox parameters (T-35 phase 3, design section 4.4): per-device unfetched ciphertext cap (over the cap, new packages are rejected and the
  // sender is told "the peer's mailbox is full"), ciphertext retention days (deleted automatically at expiry; deleted right after fetch acknowledgement, without waiting for expiry).
  { key: 'communityE2eeMailboxMax', labelKey: 'communityE2eeMailboxMax', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 5000], numStep: 10, numDefault: 500, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeMailboxMax = n; } },
  { key: 'communityE2eeMailboxDays', labelKey: 'communityE2eeMailboxDays', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 365], numStep: 1, numDefault: 30, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeMailboxDays = n; } },
  // E2EE anti-abuse parameters (2026-11-12 audit fix batch): deposit rate/quota (P1-1), device count and
  // registration caps (P2-4), directory-fetch target-dimension aggregate rate limit (P2-5). The read sides in e2ee.js/pages-dm.js
  // take DB values as authoritative and fall back to code defaults (60/2000/10/5/600).
  { key: 'communityE2eeDepositPerMin', labelKey: 'communityE2eeDepositPerMin', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 600], numStep: 1, numDefault: 60, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeDepositPerMin = n; } },
  { key: 'communityE2eeDepositPairDaily', labelKey: 'communityE2eeDepositPairDaily', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 20000], numStep: 100, numDefault: 2000, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeDepositPairDaily = n; } },
  { key: 'communityE2eeMaxDevices', labelKey: 'communityE2eeMaxDevices', secret: false, numeric: true, group: 'community', ctl: 'stepper', numMin: 1, numDefault: 10, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeMaxDevices = n; } },
  { key: 'communityE2eeDeviceRegPerDay', labelKey: 'communityE2eeDeviceRegPerDay', secret: false, numeric: true, group: 'community', ctl: 'stepper', numMin: 1, numDefault: 5, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeDeviceRegPerDay = n; } },
  { key: 'communityE2eeBundleTargetPerHour', labelKey: 'communityE2eeBundleTargetPerHour', secret: false, numeric: true, group: 'community', ctl: 'wake', numRange: [1, 6000], numStep: 10, numDefault: 600, apply: (cfg, v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) cfg.communityE2eeBundleTargetPerHour = n; } },
  // Waffo Pancake card channel (assembly prep, 2026-12-01): the HQ surface for the
  // values src/waffo.js consumes via cfg (waffoSettings). Assembly was storage
  // only; the golive wiring (2026-12-02) lives at the end of applyDbSettings:
  // once the waffoEnabled row exists, the derived checkout/webhook flags are
  // recomputed from the DB-applied values on every apply (boot + HQ save), so
  // filling these fields plus the master toggle DOES turn the channel on —
  // and flipping the toggle off closes checkout consumption immediately.
  // The merchant/store/product ids are public identifiers (they appear in checkout
  // URLs); config.js carries the production ids as cold-start defaults and the
  // production settings rows are seeded at deploy time. The private key is entered
  // by the owner in HQ only (never via chat), stored envelope-encrypted like every
  // secret row; the webhook public key is a public key, stored as a plain field.
  { key: 'waffoEnabled', labelKey: 'waffoEnabled', toggle: true, group: 'waffo', apply: (cfg, v) => { cfg.waffoEnabled = v === '1'; } },
  { key: 'waffoMerchantId', labelKey: 'waffoMerchantId', secret: false, group: 'waffo', apply: (cfg, v) => { cfg.waffoMerchantId = v; } },
  { key: 'waffoStoreId', labelKey: 'waffoStoreId', secret: false, group: 'waffo', apply: (cfg, v) => { cfg.waffoStoreId = v; } },
  { key: 'waffoProductPlus', labelKey: 'waffoProductPlus', secret: false, group: 'waffo', apply: (cfg, v) => { (cfg.waffoProducts ??= {}).plus = v; } },
  { key: 'waffoProductPro', labelKey: 'waffoProductPro', secret: false, group: 'waffo', apply: (cfg, v) => { (cfg.waffoProducts ??= {}).pro = v; } },
  { key: 'waffoProductUltra', labelKey: 'waffoProductUltra', secret: false, group: 'waffo', apply: (cfg, v) => { (cfg.waffoProducts ??= {}).ultra = v; } },
  { key: 'waffoProductStore', labelKey: 'waffoProductStore', secret: false, group: 'waffo', apply: (cfg, v) => { (cfg.waffoProducts ??= {}).store = v; } },
  { key: 'waffoProductPoints', labelKey: 'waffoProductPoints', secret: false, group: 'waffo', apply: (cfg, v) => { (cfg.waffoProducts ??= {}).points = v; } },
  { key: 'waffoPrivateKey', labelKey: 'waffoPrivateKey', secret: true, group: 'waffo', apply: (cfg, v) => { cfg.waffoPrivateKey = v; } },
  { key: 'waffoWebhookPublicKey', labelKey: 'waffoWebhookPublicKey', secret: false, group: 'waffo', apply: (cfg, v) => { cfg.waffoWebhookPublicKey = v; } },
  // NOWPayments crypto bridge (HQ assembly, T-174, 2026-12-01): the owner
  // registered the NOWPayments account personally and enters the keys here
  // in HQ (never via chat). The defs land in the cfg.cryptoBridge staging
  // namespace; the live path (src/nowpayments.js, the IPN face, the
  // subscription page) reads cfg.nowPaymentsApiKey /
  // cfg.nowPaymentsIpnSecret / cfg.nowPaymentsEnabled, which loadConfig
  // derives ONCE from env/config.json. The T-205 golive wiring bridges the
  // staged values into those live fields at the end of applyDbSettings
  // (same shape as the Waffo derivation above it), so the env-shaped read
  // sites stay untouched and HQ takeover applies from the first save.
  { key: 'nowpaymentsEnabled', labelKey: 'nowpaymentsEnabled', toggle: true, group: 'crypto', apply: (cfg, v) => { (cfg.cryptoBridge ??= {}).enabled = v === '1'; } },
  { key: 'nowpaymentsApiKey', labelKey: 'nowpaymentsApiKey', secret: true, group: 'crypto', apply: (cfg, v) => { (cfg.cryptoBridge ??= {}).apiKey = v; } },
  { key: 'nowpaymentsIpnSecret', labelKey: 'nowpaymentsIpnSecret', secret: true, group: 'crypto', apply: (cfg, v) => { (cfg.cryptoBridge ??= {}).ipnSecret = v; } },
];
// Group titles and field-label texts live in the hq dictionary at settings.groups / settings.labels (keyed in T-27);
// this table keeps only group id order and field metadata.
export const SETTING_GROUPS = ['shop', 'mail', 'oauth', 'ai', 'ops', 'community', 'bots', 'waffo', 'crypto'];
// Bunny's public API root: the effective base URL when neither HQ settings nor cfg carry one (read side falls back to this).
export const BUNNY_BASE_URL_DEFAULT = 'https://bunnytoolsbot.tech/api/v1';
const DEF_BY_KEY = Object.fromEntries(SETTING_DEFS.map(d => [d.key, d]));
/* loopnight32: DEF_BY_KEY['constructor'] inherited Object's
   constructor — setSetting's unknown-key guard passed for it. */
const defOf = (key) => (Object.prototype.hasOwnProperty.call(DEF_BY_KEY, key) ? DEF_BY_KEY[key] : undefined);

// —— Envelope encryption for secret settings (T-125 remainder, 2026-12-01) ——
// Secret rows (SETTING_DEFS secret: true) are stored AES-256-GCM encrypted
// under a master key that lives ONLY in server config / env
// (cfg.settingsEncKey, from BOTSWORK_SETTINGS_ENC_KEY or config.json
// settingsEncKey — never in code, never in the package). Stored form:
//   enc:v1:<base64 iv>:<base64 auth tag>:<base64 ciphertext>
// Compatibility contract:
//   - rows without the enc:v1: prefix are legacy plaintext: reads return
//     them as-is; the next write of that key stores ciphertext (migration
//     on write, no bulk rewrite, no downtime);
//   - no key configured = the layer is off and values store as plaintext
//     (dev / test behaviour, identical to before this batch);
//   - an enc:v1: row with a missing or WRONG key throws loudly
//     (settings_enc_key_missing / settings_decrypt_failed) — a secret is
//     never silently replaced by '' or by the ciphertext itself.
// Non-secret rows are never touched by this layer.
const ENC_PREFIX = 'enc:v1:';
let encKeyBuf = null;

function parseSettingsEncKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, 'hex');
  try {
    const b = Buffer.from(s, 'base64');
    if (b.length === 32) return b;
  } catch { /* fall through to derivation */ }
  // Any other non-empty string is a passphrase: derive the 32-byte key.
  return createHash('sha256').update(s, 'utf8').digest();
}

export function setSettingsEncKey(raw) {
  encKeyBuf = parseSettingsEncKey(raw);
  return Boolean(encKeyBuf);
}

export function settingsEncKeyConfigured() {
  return Boolean(encKeyBuf || parseSettingsEncKey(process.env.BOTSWORK_SETTINGS_ENC_KEY || ''));
}

function currentSettingsEncKey() {
  if (encKeyBuf) return encKeyBuf;
  // Env fallback so reads/writes are covered even before applyDbSettings
  // has run in this process (the config.json path is wired in there).
  encKeyBuf = parseSettingsEncKey(process.env.BOTSWORK_SETTINGS_ENC_KEY || '');
  return encKeyBuf;
}

export function encryptSecretValue(plain) {
  const key = currentSettingsEncKey();
  /* loop113: object/array/boolean plaintext was String()-coerced
     and stored ("[object Object]" as a secret). Strings and
     numbers only; anything else is a caller bug, loudly. */
  if (plain !== null && plain !== undefined
      && typeof plain !== 'string' && typeof plain !== 'number') {
    throw new Error('settings_secret_not_string');
  }
  const s = String(plain ?? '');
  if (!key || s === '') return s;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  return `${ENC_PREFIX}${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

export function decryptSecretValue(stored) {
  if (stored !== null && stored !== undefined && typeof stored !== 'string') {
    throw new Error('settings_decrypt_failed'); /* loop113 */
  }
  const s = String(stored ?? '');
  if (!s.startsWith(ENC_PREFIX)) return s; // legacy plaintext row
  const key = currentSettingsEncKey();
  if (!key) throw new Error('settings_enc_key_missing');
  const parts = s.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3 || s.length > 4_194_304) throw new Error('settings_decrypt_failed');
  /* loop113: canonical base64 + exact iv/tag lengths — junk
     characters were silently ignored by Buffer.from, and short
     tags took the deprecated weak-tag path. */
  const b64 = /^[A-Za-z0-9+/]+={0,2}$/;
  if (!parts.every((part) => part && b64.test(part))) throw new Error('settings_decrypt_failed');
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const ct = Buffer.from(parts[2], 'base64');
  if (iv.length !== 12 || tag.length !== 16 || !ct.length
      || iv.toString('base64') !== parts[0] || tag.toString('base64') !== parts[1]
      || ct.toString('base64') !== parts[2]) throw new Error('settings_decrypt_failed');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('settings_decrypt_failed');
  }
}

export function getSetting(db, key) {
  if (typeof key !== 'string' || !key) return ''; /* loop113 */
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return '';
  const raw = String(row.value || '');
  if (defOf(key)?.secret) return decryptSecretValue(raw);
  /* loop113: a non-def row (bot-check status etc.) reads plain,
     but envelope ciphertext under an unknown/non-secret key
     never leaves as a value. */
  if (raw.startsWith(ENC_PREFIX)) return '';
  return raw;
}

export function setSetting(db, key, value, actor = '') {
  if (!defOf(key)) throw new Error('unknown_setting');
  if (value !== null && value !== undefined
      && typeof value !== 'string' && typeof value !== 'number') {
    throw new Error('settings_value_not_string'); /* loop113 */
  }
  const plain = String(value ?? '');
  if (plain.length > 1_048_576) throw new Error('settings_value_too_large'); /* loop113 */
  const stored = defOf(key).secret ? encryptSecretValue(plain) : plain;
  db.prepare(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(key, stored, Date.now(), typeof actor === 'string' ? actor.slice(0, 200) : ''); /* loop113 */
}

// Masking: reveal only the last 4 characters (not even the prefix). Empty values return ''.
export function maskSecret(v) {
  const s = String(v || '');
  if (!s) return '';
  /* loopnight32: a <=8-char secret was revealed whole (last-4 of a
     short PIN is the PIN). Short values mask entirely.
     loop113: extended to <=12 — last-4 of a 9-char secret is
     nearly half of it; real API keys are far longer. */
  if (s.length <= 12) return '••••••';
  return `••••••${s.slice(-4)}`;
}

// The view for HQ pages: secrets give only configured + masked; originals never leave the server.
export function settingsView(db) {
  return SETTING_DEFS.map(d => {
    /* loop113: one corrupt/wrong-key secret row must not take
       down the whole HQ settings view; it reports configured
       with an empty mask and a decryptError flag. */
    try {
      const v = getSetting(db, d.key);
      return { ...d, configured: Boolean(v), masked: d.secret ? maskSecret(v) : v };
    } catch {
      return { ...d, configured: true, masked: '', decryptError: true };
    }
  });
}

// Overwrite DB settings into cfg (called at startup and after every HQ save). Policy: a row in the DB = HQ has taken over
// that key, and the row value (including empty) is the effective value — so "clearing a key" takes effect immediately without a restart; only keys with no DB row leave
// cfg alone, with config.json/env as the cold-start fallback. After overwriting, recompute the OAuth channel switches.
export function applyDbSettings(db, cfg) {
  // Wire the envelope-encryption master key from server config (never
  // from the DB itself) before any row is read.
  if (cfg && 'settingsEncKey' in cfg) setSettingsEncKey(cfg.settingsEncKey);
  /* loop113: pre-read/decrypt every row BEFORE applying any —
     a corrupt secret previously threw mid-loop, leaving cfg
     half-applied (later settings and oauthEnabled never landed)
     while the process carried on. Failure is still loud, but
     cfg is untouched. */
  const rows113 = [];
  for (const d of SETTING_DEFS) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(d.key);
    // Row presence decides takeover; the VALUE goes through getSetting so
    // secret rows arrive decrypted (never as enc:v1: ciphertext).
    if (row) rows113.push([d, getSetting(db, d.key)]);
  }
  for (const [d, v] of rows113) d.apply(cfg, v);
  cfg.oauthEnabled = {
    github: Boolean(cfg.oauth.github.clientId && cfg.oauth.github.clientSecret),
    google: Boolean(cfg.oauth.google.clientId && cfg.oauth.google.clientSecret),
    // F-2 (T-72): same policy as config.js — Telegram sign-in enablement looks at OIDC credentials, no longer at the bot token.
    telegram: Boolean(cfg.oauth.telegram.clientId && cfg.oauth.telegram.clientSecret),
  };
  // Waffo golive wiring (2026-12-02): once the HQ Waffo group exists (the
  // waffoEnabled row is present), the derived channel flags follow the
  // DB-applied values instead of the loadConfig snapshot — checkout is
  // gated by the HQ master toggle (the consumption master gate: toggle off
  // = no button, no session creation), while the webhook flag follows the
  // public key + store id alone, NOT the toggle: refund/chargeback events
  // for orders already paid must keep landing after selling is switched
  // off, or their rollbacks would strand. With no waffoEnabled row the
  // deployment is env/config-only and loadConfig's derivation stands.
  if (db.prepare('SELECT value FROM settings WHERE key = ?').get('waffoEnabled')) {
    cfg.waffoCheckoutEnabled = Boolean(cfg.waffoEnabled && cfg.waffoMerchantId && cfg.waffoPrivateKey
      && cfg.waffoProducts?.plus && cfg.waffoProducts?.pro && cfg.waffoProducts?.ultra);
    cfg.waffoStoreCheckoutEnabled = Boolean(cfg.waffoEnabled && cfg.waffoMerchantId && cfg.waffoPrivateKey
      && cfg.waffoProducts?.store);
    cfg.waffoPointsCheckoutEnabled = Boolean(cfg.waffoEnabled && cfg.waffoMerchantId && cfg.waffoPrivateKey
      && cfg.waffoProducts?.points);
    cfg.waffoWebhookEnabled = Boolean(cfg.waffoWebhookPublicKey && cfg.waffoStoreId);
  }
  // NOWPayments golive wiring (T-205, 2026-12-03): the HQ crypto group
  // (T-174) lands its values in the cfg.cryptoBridge staging namespace,
  // while every live consumer — invoice creation, the subscription /
  // wallet / store pages and the IPN face — reads the env-shaped fields
  // cfg.nowPaymentsApiKey / cfg.nowPaymentsIpnSecret /
  // cfg.nowPaymentsEnabled that loadConfig derives ONCE from env /
  // config.json. Once the HQ group exists (the nowpaymentsApiKey row is
  // present), bridge the staged values into the live fields and re-derive
  // the channel flag from the DB-applied values: the checkout channel
  // exists only with the HQ master toggle ON and BOTH keys present (the
  // nowPaymentsEnabled() helper prefers this boolean, so it must be
  // overwritten here, not left at loadConfig's env snapshot). The IPN
  // face keys off cfg.nowPaymentsIpnSecret alone (nowpayments-webhook.js),
  // NOT the toggle — an order paid while selling was on must still land
  // after the toggle is switched off, exactly like the Waffo webhook flag
  // above. With no nowpaymentsApiKey row the deployment is env/config-only
  // and loadConfig's derivation stands.
  if (db.prepare('SELECT value FROM settings WHERE key = ?').get('nowpaymentsApiKey')) {
    cfg.nowPaymentsApiKey = cfg.cryptoBridge?.apiKey || '';
    cfg.nowPaymentsIpnSecret = cfg.cryptoBridge?.ipnSecret || '';
    cfg.nowPaymentsEnabled = Boolean(cfg.cryptoBridge?.enabled && cfg.nowPaymentsApiKey && cfg.nowPaymentsIpnSecret);
  }
  return cfg;
}

// —— Waffo read port (assembly prep, 2026-12-01) ——
// The single read surface for the future checkout/webhook wiring batches:
// every value comes through getSetting, so the private key arrives DECRYPTED
// (never as enc:v1: ciphertext) and legacy/plaintext rows read as-is.
// `configured` = the full identifier + key set is present; `ready` adds the
// HQ master toggle. Nothing consumes this yet — the batch that wires
// checkout or callbacks is the one that starts calling it.
export function getWaffoConfig(db) {
  const out = {
    enabled: getSetting(db, 'waffoEnabled') === '1',
    merchantId: getSetting(db, 'waffoMerchantId'),
    storeId: getSetting(db, 'waffoStoreId'),
    products: {
      plus: getSetting(db, 'waffoProductPlus'),
      pro: getSetting(db, 'waffoProductPro'),
      ultra: getSetting(db, 'waffoProductUltra'),
      store: getSetting(db, 'waffoProductStore'),
      points: getSetting(db, 'waffoProductPoints'),
    },
    privateKey: getSetting(db, 'waffoPrivateKey'),
    webhookPublicKey: getSetting(db, 'waffoWebhookPublicKey'),
  };
  out.configured = Boolean(out.merchantId && out.storeId && out.privateKey
    && out.products.plus && out.products.pro && out.products.ultra);
  out.ready = Boolean(out.enabled && out.configured);
  return out;
}

// —— NOWPayments crypto-bridge read port (HQ assembly, T-174) ——
// Same contract as getWaffoConfig: every value comes through getSetting,
// so both secrets arrive DECRYPTED (never enc:v1: ciphertext) and legacy
// plaintext rows read as-is. `configured` = both keys present; `ready`
// adds the HQ master toggle. This port is the HQ-side readiness surface;
// the LIVE channel does not read it — since T-205 the live fields are
// bridged from the same DB rows inside applyDbSettings, so `ready` here
// and the derived cfg.nowPaymentsEnabled there agree by construction.
export function getCryptoBridgeConfig(db) {
  const out = {
    enabled: getSetting(db, 'nowpaymentsEnabled') === '1',
    apiKey: getSetting(db, 'nowpaymentsApiKey'),
    ipnSecret: getSetting(db, 'nowpaymentsIpnSecret'),
  };
  out.configured = Boolean(out.apiKey && out.ipnSecret);
  out.ready = Boolean(out.enabled && out.configured);
  return out;
}

// —— Hosted model-key pool (2026-11-18) ——
// Provider ids the framework's main engine accepts natively — the same ids as the chat page's
// provider directory (src/pages-chat.js providerDirectory, minus its info-only Bot Work row) —
// plus 'openai-compatible' for custom OpenAI-shaped endpoints (baseUrl required there).
export const HOSTED_MODEL_PROVIDERS = [
  'openai', 'anthropic', 'google', 'xai', 'mistral', 'cohere',
  'deepseek', 'qwen', 'kimi', 'glm', 'openrouter', 'ollama', 'openai-compatible',
];

// Normalize whatever is stored (JSON string or array) into clean pool
// entries: { id, provider, model, key, baseUrl, enabled, isDefault, band }.
// Entries without a known provider or without a key are dropped; at
// most one entry keeps the default flag (the first flagged one wins).
// Band (2026-11-22): an explicit valid band (huil/scode/ucode) is kept
// verbatim; a missing or invalid one is inferred from the model name
// (opus→ucode, sonnet→scode, haiku→huil, anything else ''), so stored
// rows converge to the banded shape on every save round-trip.
export function parseHostedModelKeys(raw) {
  let arr = raw;
  if (typeof raw === 'string') { try { arr = JSON.parse(raw || '[]'); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out = [];
  let defaultSeen = false;
  const seenIds = new Set(); /* loopnight32: duplicate ids collided in health/role maps */
  /* loop113: iterate the whole list and cap the OUTPUT at 64 —
     64 invalid head entries previously crowded out every valid
     entry behind them. Field shapes are strict: object key/model/
     baseUrl coerced to "[object Object]" and enabled:'false'/0
     read as ENABLED (a disabled pool key kept burning, and
     serialize round-tripped it to enabled:true). */
  for (const e of arr) {
    if (out.length >= 64) break;
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    const provider = typeof e.provider === 'string' ? e.provider : '';
    if (!HOSTED_MODEL_PROVIDERS.includes(provider)) continue;
    const key = typeof e.key === 'string' ? e.key.trim() : '';
    if (!key || key.length > 8192 || /\s/.test(key)) continue;
    const model = typeof e.model === 'string' ? e.model.trim() : '';
    if (!model || model.length > 512 || /[\u0000-\u001f\u007f]/.test(model)) continue;
    const baseRaw113 = e.baseUrl === undefined || e.baseUrl === null ? '' : e.baseUrl;
    if (typeof baseRaw113 !== 'string' || baseRaw113.length > 2048
        || /[\u0000-\u0020\u007f]/.test(baseRaw113)) continue;
    if (baseRaw113) {
      let bu113;
      try { bu113 = new URL(baseRaw113.trim()); } catch { continue; }
      if ((bu113.protocol !== 'http:' && bu113.protocol !== 'https:')
          || !bu113.hostname || bu113.username || bu113.password || bu113.hash) continue;
    }
    const isDefault = e.isDefault === true && !defaultSeen;
    if (isDefault) defaultSeen = true;
    let entryId = (typeof e.id === 'string' || typeof e.id === 'number'
      ? String(e.id) : '').slice(0, 64) || randomBytes(6).toString('hex');
    while (seenIds.has(entryId)) entryId = randomBytes(6).toString('hex');
    seenIds.add(entryId);
    out.push({
      id: entryId,
      provider,
      model,
      key,
      // baseUrl rides the entry for openai-compatible / anthropic (framework cred contract)
      // and for ollama (T-169 form split: the local service address is recorded on the
      // entry; the framework cred contract does not carry it for ollama today, so the
      // dispatch shape below never attaches it there — see poolCredOfEntry).
      baseUrl: provider === 'openai-compatible' || provider === 'anthropic' || provider === 'ollama' ? baseRaw113.trim().replace(/\/+$/, '') : '', /* loop113 */
      // Usage dialect (2026-11-29): the framework bills Fable-style relays wrong without it —
      // their Anthropic-shaped input_tokens already includes the cache-read part, so the
      // official-shape normalization would count it twice. Only the one registered value
      // survives parsing; anything else normalizes to '' (official shape).
      usageDialect: e.usageDialect === 'total-includes-cache' ? 'total-includes-cache' : '',
      enabled: !(e.enabled === false || e.enabled === 'false' || e.enabled === 0 || e.enabled === '0' || e.enabled === null), /* loop113 */
      isDefault,
      band: isPoolBand(e.band) ? e.band : poolBandForModel(model),
    });
  }
  return out;
}

// Idempotent band backfill (2026-11-22): fill `band` from the model name
// where an entry lacks a valid one; an existing valid band is NEVER
// overwritten. Pure — used by scripts/backfill-hosted-bands.mjs and
// pinned by tests; the production run is the coordinator's step.
export function backfillHostedBands(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return e;
    if (isPoolBand(e.band)) return { ...e };
    const inferred = poolBandForModel(e.model);
    return inferred ? { ...e, band: inferred } : { ...e };
  });
}

export function serializeHostedModelKeys(entries) {
  return JSON.stringify(parseHostedModelKeys(entries));
}

// The credential the gateway sends for a hosted run when the user did
// not bring their own. Band-aware (2026-11-22): when a pool band
// (huil/scode/ucode) is requested, the enabled entry carrying that band
// wins; when no enabled entry carries it, resolution falls back to the
// default enabled entry (an entry flagged default wins; otherwise the
// first enabled one). Null when the pool has no enabled entry — every
// sites admission face then refuses the run (ai_unavailable) rather
// than forwarding it credential-less to the framework's env/vault
// fallback (vault-fallback seal, 2026-12-16; see hosted.js).
export function resolveHostedPoolEntry(entries, band) {
  const enabled = parseHostedModelKeys(entries).filter((e) => e.enabled);
  if (!enabled.length) return null;
  return (isPoolBand(band) && enabled.find((e) => e.band === band))
    || enabled.find((e) => e.isDefault) || enabled[0];
}
export function resolveHostedModelCred(entries, band) {
  const pickEntry = resolveHostedPoolEntry(entries, band);
  if (!pickEntry) return null;
  return poolCredOfEntry(pickEntry);
}

// The wire shape of one pool entry as a run credential. baseUrl attaches ONLY
// where the framework cred contract accepts it (openai-compatible, anthropic);
// an ollama entry's recorded service address stays on the entry and never rides
// the cred (the framework rejects baseUrl for other providers — attaching it
// would fail the whole run's credential validation).
export function poolCredOfEntry(pickEntry) {
  return {
    provider: pickEntry.provider,
    model: pickEntry.model,
    key: pickEntry.key,
    ...((pickEntry.provider === 'openai-compatible' || pickEntry.provider === 'anthropic') && pickEntry.baseUrl ? { baseUrl: pickEntry.baseUrl } : {}),
    ...(pickEntry.usageDialect ? { usageDialect: pickEntry.usageDialect } : {}),
  };
}

// —— Credential-group dispatch (T-169 phase 1, design §3.2) ——
// Order in the stored array is the ONLY priority truth: within a band, the
// first enabled entry is the primary, the rest are standbys in order. The
// group is capped at 7 (the framework chain caps at 8 and the platform
// fallback takes the last slot). Health filtering (design §3.5) drops
// cooldown/impaired entries — but never the whole band: when every candidate
// is filtered out, the first enabled candidate is dispatched anyway (a
// possibly-recovered key beats a certainly-dead band; the run's outcome then
// corrects the health row). The head of the returned group is exactly
// resolveHostedPoolEntry's pick whenever that pick survives filtering, so
// single-pick consumers and group consumers can never disagree about who
// leads. `health` is a Map(entryId -> health row) as loaded by
// pool-attribution.js loadPoolHealth; absent health = everything ok.
export const POOL_GROUP_CAP = 7;
export function resolveHostedPoolGroup(entries, band, { health = null, now = Date.now() } = {}) {
  const parsed = parseHostedModelKeys(entries);
  const enabled = parsed.filter((e) => e.enabled);
  if (!enabled.length) return null;
  const head = (isPoolBand(band) && enabled.find((e) => e.band === band))
    || enabled.find((e) => e.isDefault) || enabled[0];
  const bandContext = isPoolBand(head.band) ? head.band : '';
  const candidates = bandContext
    ? enabled.filter((e) => e.band === bandContext)
    : [head];
  const blocked = (e) => {
    const h = health && health.get(e.id);
    if (!h) return false;
    if (h.state === 'impaired') return true;
    if (h.state === 'cooldown' && Number(h.cooldown_until) > now) return true;
    return false;
  };
  let group = candidates.filter((e) => !blocked(e));
  if (!group.length) group = [candidates[0]];
  group = group.slice(0, POOL_GROUP_CAP);
  return {
    entries: group,
    entryIds: group.map((e) => e.id),
    creds: group.map((e) => poolCredOfEntry(e)),
    band: bandContext,
  };
}

// Derived per-entry role view for HQ (design §3.1: roles are PRESENTATION,
// derived from the same stored order the resolver reads — never stored).
// Returns a Map(entryId -> { bandPos, bandSize, overLimit }) where bandPos is
// the 1-based position among the band's ENABLED entries (0 = not applicable:
// disabled entry or bandless), and overLimit marks enabled entries past the
// dispatch cap (position > POOL_GROUP_CAP within their band).
export function derivePoolRoles(entries) {
  const parsed = parseHostedModelKeys(entries);
  const byBand = new Map();
  for (const e of parsed) {
    if (!e.enabled || !isPoolBand(e.band)) continue;
    if (!byBand.has(e.band)) byBand.set(e.band, []);
    byBand.get(e.band).push(e.id);
  }
  const out = new Map();
  for (const e of parsed) {
    const list = isPoolBand(e.band) ? byBand.get(e.band) || [] : [];
    const idx = e.enabled ? list.indexOf(e.id) : -1;
    out.set(e.id, {
      bandPos: idx >= 0 ? idx + 1 : 0,
      bandSize: list.length,
      overLimit: idx >= POOL_GROUP_CAP,
    });
  }
  return out;
}

// Subscription payment-page receiving addresses (2026-11-20): normalize the HQ JSON list into
// clean {chain, asset, address} entries; anything malformed is dropped, never half-applied.
export function parseSubPayAddresses(raw) {
  let arr = raw;
  if (typeof raw === 'string') { try { arr = JSON.parse(raw || '[]'); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seenChains = new Set(); /* loopnight32: duplicate chain rows shadowed each other */
  /* loop113: strict string shapes, output capped at 32, chain
     dedupe case-insensitive, and an over-long address is DROPPED
     — silently truncating a payment address to 128 chars sends
     funds to a different address. */
  for (const e of arr) {
    if (out.length >= 32) break;
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    if (typeof e.chain !== 'string' || typeof e.address !== 'string') continue;
    const chain = e.chain.trim();
    const address = e.address.trim();
    if (!chain || chain.length > 40 || !address || address.length > 128
        || /\s/.test(address)) continue;
    const chainKey113 = chain.toLowerCase();
    if (seenChains.has(chainKey113)) continue;
    seenChains.add(chainKey113);
    out.push({ chain, asset: typeof e.asset === 'string' ? e.asset.trim().slice(0, 16) : '', address });
  }
  return out;
}

// HQ read view of the pool: keys leave only as masks, never in full.
export function hostedModelKeysView(entries) {
  return parseHostedModelKeys(entries).map((e) => ({ ...e, key: '', masked: maskSecret(e.key) }));
}
