// Configuration layer: every domain, port and credential is read from here.
// Source precedence: environment variables > config.json > built-in defaults.
// Credential fields default to empty — an unconfigured quick-login channel is not rendered on pages and its server endpoints return 404 directly.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FW_BASE_URL } from './endpoints.js'; // decouple D1

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadFileConfig() {
  const p = join(ROOT, 'config.json');
  if (!existsSync(p)) return {};
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch { return {}; }
}

const fileCfgRaw = loadFileConfig();
/* loopnight32: a config.json that parses to a non-object (array /
   string / null) silently emptied every credential slot. */
const fileCfg = fileCfgRaw && typeof fileCfgRaw === 'object' && !Array.isArray(fileCfgRaw) ? fileCfgRaw : {};
/* loopnight32: NaN/negative numeric config made cap comparisons
   false (= unlimited) downstream. Fall back to the default. */
const numOr = (v, dflt, { min = null, max = null } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  if (min !== null && n < min) return dflt;
  if (max !== null && n > max) return dflt;
  return n;
};
const env = process.env;
// T-77 O-3: the built-in model display name. Pages render the localized
// beta title instead when the configured value is still this default,
// so the /ai heading follows the page language; a custom value set in
// HQ is shown as-is.
export const DEFAULT_MODEL_NAME = 'Bot Work 自研模型 · 公测版';
const pick = (envKey, fileVal, dflt) =>
  env[envKey] !== undefined && env[envKey] !== '' ? env[envKey] : (fileVal !== undefined ? fileVal : dflt);

export function loadConfig(overrides = {}) {
  const oauth = fileCfg.oauth || {};
  const cfg = {
    root: ROOT,
    // Listen port (default 8899, changeable)
    port: numOr(pick('BOTSWORK_PORT', fileCfg.port, 8899), 8899, { min: 1, max: 65535 }),
    // Shop internal JSON face secret (T3): the store Telegram gateway calls /internal/shop/* with the
    // shared-secret header; empty = the face is closed (fail-closed, same policy as the hosted ticket key).
    shopInternalSecret: pick('BOTSWORK_SHOP_INTERNAL_SECRET', fileCfg.shopInternalSecret, ''),
    // External-connections revocation push (A2A+MCP P0): when a token family is
    // revoked, the OAuth book POSTs here so botwork-ext drops its introspection
    // cache at once; empty = push disabled (the gateway's ≤30 s cache TTL is
    // the backstop the design accepts).
    extInvalidateUrl: pick('BOTSWORK_EXT_INVALIDATE_URL', fileCfg.extInvalidateUrl, ''),
    // A2A public face (MCP phase-2 P2 bridge): the framework's A2A face
    // takes no hosted ticket — it authorizes ONE internal bearer
    // (AF_A2A_BEARER on the framework side). The sites bridge is the only
    // caller and reads the same value from THIS slot (config.json key
    // extA2aBearer / env BOTSWORK_EXT_A2A_BEARER; injected on the server
    // at deploy time, never committed, never logged). Empty = the bridge
    // calls without a bearer and the framework face answers 401, which
    // the bridge surfaces as upstream_unavailable (fail-closed).
    extA2aBearer: pick('BOTSWORK_EXT_A2A_BEARER', fileCfg.extA2aBearer, ''),
    // A2A reachability allowlist (phase-2 design §2.1 visibility): the
    // botRefs (public bot_ references) whose agents may be DISCOVERED
    // over the A2A face — this operator list is the endorsement gate
    // for the public card, DEFAULT EMPTY = no agent is A2A-reachable
    // (safe side). Registry rows for listed bots carry 'a2a' in
    // surfaces; every other row does not. Who may SUBMIT tasks to a
    // listed agent is a separate, owner-set tier (hosted_bots
    // .a2a_access: owner-only default / any-account / allowlist) —
    // the two gates never stand in for each other.
    extA2aAgents: Array.isArray(fileCfg.extA2aAgents) ? fileCfg.extA2aAgents.map(String) : [],
    // Cross-subject A2A lane (inbound-open batch): when a caller tasks
    // SOMEONE ELSE'S bot, admissions get a stricter concurrency cap
    // (default 1 open task) and daily cap (default half the caller's
    // hostedMaxRunsPerDay). Own-bot A2A traffic never uses this lane.
    extA2aCrossMaxConcurrent: numOr(pick('BOTSWORK_EXT_A2A_CROSS_CONC', fileCfg.extA2aCrossMaxConcurrent, 1), 1, { min: 0 }),
    extA2aCrossMaxPerDay: numOr(pick('BOTSWORK_EXT_A2A_CROSS_PER_DAY', fileCfg.extA2aCrossMaxPerDay, 0), 0, { min: 0 }),
    // BW group (BW 群 P1, 2026-11-28): group-originated chains get
    // their own settled-credit budget (vs the 5-credit default chain
    // cap on the external faces). The budget DEFAULT is 25 credits
    // per chain, but per the user ruling of 2026-11-28 20:01 it is an
    // owner-editable GROUP setting (bw_groups.chain_budget_credits,
    // 1–200, null = this default) — this knob only sets the fallback.
    // Plus a per-instruction root-dispatch cap (8), a per-subtask
    // rework cap carried in the commander briefing (2), and a hard
    // ceiling on the assembled group context (about 2000 tokens).
    bwGroupChainBudgetCredits: numOr(pick('BOTSWORK_BWGROUP_CHAIN_BUDGET', fileCfg.bwGroupChainBudgetCredits, 25), 25, { min: 1 }),
    bwGroupMaxDispatch: numOr(pick('BOTSWORK_BWGROUP_MAX_DISPATCH', fileCfg.bwGroupMaxDispatch, 8), 8, { min: 1 }),
    bwGroupMaxRework: numOr(pick('BOTSWORK_BWGROUP_MAX_REWORK', fileCfg.bwGroupMaxRework, 2), 2, { min: 0 }),
    bwGroupContextTokenCap: numOr(pick('BOTSWORK_BWGROUP_CONTEXT_TOKENS', fileCfg.bwGroupContextTokenCap, 2000), 2000, { min: 1 }),
    // Subscription billing (2026-11-20): Stars-per-USD conversion for subscription invoices
    // (the gateways use the same default of 50; HQ setting subStarsPerUsd is authoritative),
    // the owner-exemption whitelist (site user ids and/or full subject keys, HQ setting
    // subscriptionOwnerUids) and the website payment page's receiving addresses (HQ setting
    // subPayAddresses, a JSON list of {chain, asset, address}). Cold-start fallbacks only.
    subStarsPerUsd: numOr(pick('BOTSWORK_STARS_PER_USD', fileCfg.subStarsPerUsd, 50), 50, { min: 1, max: 10000 }),
    subscriptionOwnerUids: Array.isArray(fileCfg.subscriptionOwnerUids) ? fileCfg.subscriptionOwnerUids.map(String) : [],
    subPayAddresses: Array.isArray(fileCfg.subPayAddresses) ? fileCfg.subPayAddresses : [],
    // botpay P1 (2026-11-30): Creem card payments — configuration ONLY, no
    // key material is ever committed or defaulted. All slots default empty
    // = the card channel does not exist (pay page hides it, the webhook
    // face 404s). Mode defaults to 'test' (test-api.creem.io); 'live' must
    // be chosen explicitly AND paired with live keys before real money can
    // move. Product ids map our tiers to the products created in the Creem
    // dashboard (Plus $20 / Pro $30 / Ultra $55, 30-day subscriptions).
    creemMode: String(pick('BOTSWORK_CREEM_MODE', fileCfg.creemMode, 'test')).toLowerCase() === 'live' ? 'live' : 'test',
    creemApiKey: pick('BOTSWORK_CREEM_API_KEY', fileCfg.creemApiKey, ''),
    creemWebhookSecret: pick('BOTSWORK_CREEM_WEBHOOK_SECRET', fileCfg.creemWebhookSecret, ''),
    creemProducts: {
      plus: pick('BOTSWORK_CREEM_PRODUCT_PLUS', fileCfg.creemProducts?.plus, ''),
      pro: pick('BOTSWORK_CREEM_PRODUCT_PRO', fileCfg.creemProducts?.pro, ''),
      ultra: pick('BOTSWORK_CREEM_PRODUCT_ULTRA', fileCfg.creemProducts?.ultra, ''),
    },
    // botpay dual-track (2026-11-30): Waffo Pancake — the second card rail.
    // Configuration ONLY, same discipline as Creem: every slot defaults
    // empty = the channel does not exist. Waffo has no API key / webhook
    // secret in Creem's sense: API calls are RSA-signed with the merchant
    // private key (PEM, or base64-of-PEM — src/waffo.js normalizes), and
    // webhooks are verified against the platform's per-environment Webhook
    // Public Key. Mode 'test' is the default; 'prod' must be chosen
    // explicitly AND paired with the prod key pair. Product ids map our
    // tiers to the subscription products created in the Waffo dashboard
    // (Plus $20 / Pro $30 / Ultra $55).
    waffoMode: String(pick('BOTSWORK_WAFFO_MODE', fileCfg.waffoMode, 'test')).toLowerCase() === 'prod' ? 'prod' : 'test',
    // Assembly prep (2026-12-01): the merchant / store / product ids are
    // PUBLIC identifiers of this deployment's own production store (they
    // appear in checkout URLs), so they ride as cold-start defaults —
    // env / config.json / HQ settings rows still override them, in that
    // order. Key material NEVER defaults: the private key and the webhook
    // public key stay empty here (the owner enters them in HQ).
    waffoMerchantId: pick('BOTSWORK_WAFFO_MERCHANT_ID', fileCfg.waffoMerchantId, ''),
    waffoPrivateKey: pick('BOTSWORK_WAFFO_PRIVATE_KEY', fileCfg.waffoPrivateKey, ''),
    waffoStoreId: pick('BOTSWORK_WAFFO_STORE_ID', fileCfg.waffoStoreId, ''),
    waffoWebhookPublicKey: pick('BOTSWORK_WAFFO_WEBHOOK_PUBLIC_KEY', fileCfg.waffoWebhookPublicKey, ''),
    waffoProducts: {
      plus: pick('BOTSWORK_WAFFO_PRODUCT_PLUS', fileCfg.waffoProducts?.plus, ''),
      pro: pick('BOTSWORK_WAFFO_PRODUCT_PRO', fileCfg.waffoProducts?.pro, ''),
      ultra: pick('BOTSWORK_WAFFO_PRODUCT_ULTRA', fileCfg.waffoProducts?.ultra, ''),
      // T-195: the ONE generic one-time product the store card leg rides
      // (created 2026-12-02 via the production key, active in prod; the
      // real per-order amount always overrides via priceSnapshot).
      store: pick('BOTSWORK_WAFFO_PRODUCT_STORE', fileCfg.waffoProducts?.store, ''),
      // T-202: the ONE generic one-time product the points-pack card leg
      // rides (same shape as the store leg; created at deploy time via
      // the production key and filled into HQ settings — empty here
      // until then, which keeps the leg dark by derivation).
      points: pick('BOTSWORK_WAFFO_PRODUCT_POINTS', fileCfg.waffoProducts?.points, ''),
    },
    // botpay dual-track (2026-11-30): NOWPayments — the crypto rail
    // (one-time 30-day purchases, no auto-renewal). API key creates the
    // hosted invoices; the IPN secret verifies the payment callbacks. Both
    // default empty = the channel does not exist.
    nowPaymentsApiKey: pick('BOTSWORK_NOWPAYMENTS_API_KEY', fileCfg.nowPaymentsApiKey, ''),
    nowPaymentsIpnSecret: pick('BOTSWORK_NOWPAYMENTS_IPN_SECRET', fileCfg.nowPaymentsIpnSecret, ''),
    // Review-hide master switch (2026-11-30; the Waffo application names
    // the MAIN site, so the main site's review-facing surfaces must not
    // present what sits opposite payment providers' prohibited /
    // restricted lists): when ON, the plugin-market host answers 404
    // on every route and the product store's web face answers 404 to
    // anonymous visitors only (store visibility decision 2026-12-12:
    // a valid bw_session — web sign-in or MLF-Ai app login — is served
    // the store; see the shop gate in server.js). Every navigation /
    // footer / doc / help / home / chat entry pointing at them is not
    // rendered, and the doc/help passages presenting them are not
    // rendered — identically for signed-out and signed-in visitors.
    // Data, orders, entitlements and the machine faces (shop internal
    // JSON face for the TG store gateway, plugin entitlement face) are
    // untouched; the TG bots themselves are not web surfaces and keep
    // working. OFF (the default) restores every surface exactly.
    reviewHide: ['1', 'true'].includes(String(pick('BOTSWORK_REVIEW_HIDE', fileCfg.reviewHide, '0')).toLowerCase()),
    // T-176 (2026-12-02): the in-conversation plugin market (the `+`
    // drawer, the /plugins redirect, the welcome chip's conversation
    // action) is FULLY decoupled from reviewHide: the market's web
    // pages can stay hidden for review while the conversation surface
    // works. Feature-switch cleanup (2026-12-03): the former
    // BOTSWORK_MARKET_CHAT switch is REMOVED — per the standing
    // product rule (functions are always on, entry is the command
    // symbol) the conversation market has no switch at all.
    // Settings envelope-encryption master key (T-125 remainder): secret
    // rows in the settings table are stored AES-256-GCM encrypted under
    // this key (src/settings.js). Server-side only — injected via env or
    // the production config.json at deploy time, never committed with a
    // value, never logged. Empty = the layer is off (plaintext storage,
    // the pre-batch behaviour).
    settingsEncKey: pick('BOTSWORK_SETTINGS_ENC_KEY', fileCfg.settingsEncKey, ''),
    // Search proxy face（框架 web_search 回本机 SearXNG 的能力路径，src/search-proxy.js）：
    // segment 是部署期随机串、未配 = 面不存在（fail-closed）；upstream 缺省本机 SearXNG 回环。
    searchProxySegment: pick('BOTSWORK_SEARCH_PROXY_SEGMENT', fileCfg.searchProxySegment, ''),
    searchProxyUpstream: pick('BOTSWORK_SEARCH_PROXY_UPSTREAM', fileCfg.searchProxyUpstream, 'http://127.0.0.1:8888'),
    host: pick('BOTSWORK_BIND', fileCfg.host, '127.0.0.1'),
    // Preview prefix (2026-11-23, /deta test surface): when set (a single
    // path segment like '/deta'), the whole site group is ADDITIONALLY
    // served under that prefix on the same process and domains — a
    // same-domain, real-device test surface for pre-release builds that
    // shares the production backend and data. Empty (default) = off.
    // server.js strips the prefix inbound and re-applies it to outbound
    // root-relative URLs; anything that is not exactly one clean segment
    // normalises to off (see the normalisation after the literal below).
    previewPrefix: pick('BOTSWORK_PREVIEW_PREFIX', fileCfg.previewPrefix, ''),
    // Root domain: fallback only, for displaying cross-subdomain links; normally derived from the request Host, never hard-coded into logic
    rootDomain: pick('BOTSWORK_ROOT_DOMAIN', fileCfg.rootDomain, 'botswork.me'),
    // Account database: one account set and one database for the whole BotWork line (finalized rebuild, 2026-11-11).
    // The old database data/auth.db is retired as of now — no migration, no reads, left in place; never point at it again.
    dbPath: pick('BOTSWORK_DB', fileCfg.dbPath, join(ROOT, 'data', 'botswork.db')),
    // Whether the session cookie carries Secure (enable when behind an HTTPS reverse proxy)
    cookieSecure: String(pick('BOTSWORK_COOKIE_SECURE', fileCfg.cookieSecure, 'auto')),
    // Session cookie scope: sign-in state shared across all subdomains (.botswork.me); locally/in tests can be empty or localhost
    cookieDomain: pick('BOTSWORK_COOKIE_DOMAIN', fileCfg.cookieDomain, '.botswork.me'),
    supportEmail: pick('BOTSWORK_SUPPORT_EMAIL', fileCfg.supportEmail, 'help@botswork.me'),
    // Run mode: in production codes are never echoed; in dev the code-issuing page may show a dev hint code (local integration only)
    mode: pick('BOTSWORK_MODE', fileCfg.mode, process.env.NODE_ENV === 'development' ? 'dev' : 'production'),
    // Region determination override (local/test use; leave empty in production to use the CF-IPCountry header)
    regionOverride: pick('BOTSWORK_REGION_OVERRIDE', fileCfg.regionOverride, ''),
    // X-Test-Region header gate (audit fix 2026-11-22): the header is honored ONLY when this is explicitly
    // enabled (local/test configs); default off = production ignores the header entirely, so the region
    // compliance gates keyed on detectRegion cannot be flipped by any external request.
    allowTestRegion: ['1', 'true'].includes(String(pick('BOTSWORK_ALLOW_TEST_REGION', fileCfg.allowTestRegion, '0')).toLowerCase()),
    // —— Email verification codes: issuing channel ——
    // Resend API key: when unconfigured, the code-issuing endpoint honestly returns mail_not_configured and never pretends the mail was sent
    resendApiKey: pick('BOTSWORK_RESEND_API_KEY', fileCfg.resendApiKey, ''),
    mailFrom: pick('BOTSWORK_MAIL_FROM', fileCfg.mailFrom, 'Bot Work <noreply@botswork.me>'),
    // Code HMAC key (codes are stored only as HMAC hashes); when unconfigured, random per process (old codes die on restart)
    codeHmacKey: pick('BOTSWORK_CODE_HMAC_KEY', fileCfg.codeHmacKey, ''),
    codeDailyEmailLimit: numOr(pick('BOTSWORK_CODE_DAILY_EMAIL', fileCfg.codeDailyEmailLimit, 10), 10, { min: 1 }),
    codeDailyIpLimit: numOr(pick('BOTSWORK_CODE_DAILY_IP', fileCfg.codeDailyIpLimit, 20), 20, { min: 1 }),
    // —— Human verification (legacy Turnstile hook, kept disabled after the T-45 rework): finalized 2026-11-11 22:16 ——
    //    CF human verification moved to an edge full-page challenge (console side, see CF-CHALLENGE.md); sign-in pages no longer embed the widget;
    //    this site's human gate for sign-in / code issuing uses the in-house check (src/human.js). The two keys below, the same-named settings keys,
    //    and mailer.verifyTurnstile are all kept as disabled hooks: no page may inject the widget again and no endpoint
    //    may call the check again; configuring them has no effect — do not mistake them for verification being on.
    turnstileSiteKey: pick('BOTSWORK_TURNSTILE_SITE_KEY', fileCfg.turnstileSiteKey, ''),
    turnstileSecret: pick('BOTSWORK_TURNSTILE_SECRET', fileCfg.turnstileSecret, ''),
    // —— In-house human-verification switch (T-45): on by default; this is the cold-start fallback, the HQ setting humanCheckEnabled is authoritative.
    //    Off = sign-in / code issuing no longer pose or check challenges (emergency rollback only; while off, the only remaining defense is same-gate rate limiting).
    humanCheckEnabled: String(pick('BOTSWORK_HUMAN_CHECK', fileCfg.humanCheck, '1')) !== '0',
    // —— Chat AI public beta: in-house model service proxy hook; when unconfigured, state plainly that the beta is being connected, never pretend it can chat ——
    modelApiUrl: pick('BOTSWORK_MODEL_API_URL', fileCfg.modelApiUrl, ''),
    // —— api. status probe: when co-located with the BotWork core, probe its /api/health; when unreachable, honestly show not running ——
    botworkApiUrl: pick('BOTSWORK_BOTWORK_API_URL', fileCfg.botworkApiUrl, FW_BASE_URL),
    // —— Hosted agent gateway (T-108 batch 31): the chat page's hosted mode reaches the framework
    //    instance (botworkApiUrl, loopback only) through src/hosted.js. hostedTicketKey is the HMAC
    //    key shared with the framework process (its AF_HOSTED_TICKET_KEY); when empty, hosted mode
    //    is off and the gateway answers plainly instead of pretending. Quota defaults are the
    //    conservative H-7 starter set (per-user concurrency 4 (per-bot 2, per-session 1) / global 12 / 20 runs a day /
    //    10 MB per file / 200 MB of uploads per user toward the workspace cap).
    hostedTicketKey: pick('BOTSWORK_HOSTED_TICKET_KEY', fileCfg.hostedTicketKey, ''),
    hostedMaxConcurrentPerUser: numOr(pick('BOTSWORK_HOSTED_CONC_PER_USER', fileCfg.hostedMaxConcurrentPerUser, 4), 4, { min: 1 }),
    hostedMaxConcurrentPerBot: numOr(pick('BOTSWORK_HOSTED_CONC_PER_BOT', fileCfg.hostedMaxConcurrentPerBot, 2), 2, { min: 1 }),
    hostedMaxConcurrentGlobal: numOr(pick('BOTSWORK_HOSTED_CONC_GLOBAL', fileCfg.hostedMaxConcurrentGlobal, 12), 12, { min: 1 }),
    hostedMaxRunsPerDay: numOr(pick('BOTSWORK_HOSTED_RUNS_PER_DAY', fileCfg.hostedMaxRunsPerDay, 20), 20, { min: 1 }),
    hostedMaxFileBytes: numOr(pick('BOTSWORK_HOSTED_MAX_FILE_BYTES', fileCfg.hostedMaxFileBytes, 10 * 1024 * 1024), 10 * 1024 * 1024, { min: 1 }),
    hostedWorkspaceBytesPerUser: numOr(pick('BOTSWORK_HOSTED_WORKSPACE_BYTES', fileCfg.hostedWorkspaceBytesPerUser, 200 * 1024 * 1024), 200 * 1024 * 1024, { min: 1 }),
    // —— Workspace persistent files (2026-11-23): the files page's durable store is a SEPARATE
    //    channel from staged composer uploads. Its per-file cap is its own key (50 MB, ruling
    //    2026-11-22 23:42) — the staged 10 MB default above must never leak into it. The
    //    per-user quota stays hostedWorkspaceBytesPerUser (200 MB default tier, now measured
    //    as CURRENT stored bytes summed over the user's bots via the framework usage face),
    //    with an optional tier table (JSON {tier: bytes}, same shape as the framework's
    //    AF_WORKSPACE_USER_QUOTA_TIERS) for subscription-tiered quotas; an unparseable
    //    table degrades to {} (= default tier for everyone) with a console warning.
    hostedWorkspacePersistMaxFileBytes: numOr(pick('BOTSWORK_HOSTED_WS_PERSIST_MAX_FILE_BYTES', fileCfg.hostedWorkspacePersistMaxFileBytes, 50 * 1024 * 1024), 50 * 1024 * 1024, { min: 1 }),
    hostedWorkspaceQuotaTiers: (() => {
      const raw = pick('BOTSWORK_HOSTED_WS_QUOTA_TIERS', fileCfg.hostedWorkspaceQuotaTiers, '');
      if (!raw) return {};
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
        const tiers = {};
        for (const [tier, value] of Object.entries(parsed)) {
          if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`tier "${tier}" is not a positive byte count`);
          tiers[tier] = Math.floor(value);
        }
        return tiers;
      } catch (e) {
        console.warn(`[botswork-sites] BOTSWORK_HOSTED_WS_QUOTA_TIERS is not a valid tier→bytes JSON map (${e.message}); ignoring the tier table`);
        return {};
      }
    })(),
    // —— TG Mini App bridge (T-32): webhook random segment (secret-like; the HQ settings surface is authoritative, this is the cold-start fallback);
    //    when unconfigured, /tg/hook/* always 404s and the bot backend sleeps. The bot token shares the oauth.telegram.botToken slot.
    telegramWebhookSecret: pick('BOTSWORK_TG_WEBHOOK_SECRET', fileCfg.telegramWebhookSecret, ''),
    // —— Telegram 双机器人网关桥（T4）：HQ 保存机器人 token 后，站点把
    //    {tgBots:{...}} 写到 tgGatewayConfigPath 指向的文件（两网关进程的
    //    BW_CONFIG_FILE），并经内部 API 轮询状态/签发绑定。密钥未配＝桥关
    //    （账号页绑定区诚实显示未启用、HQ 状态卡显未上报）。configPath
    //    缺省空＝不写文件（部署时显式配，避免开发机乱写）。
    tgGatewayAiUrl: pick('BOTSWORK_TG_GATEWAY_AI_URL', fileCfg.tgGatewayAiUrl, 'http://127.0.0.1:8791'),
    tgGatewayStoreUrl: pick('BOTSWORK_TG_GATEWAY_STORE_URL', fileCfg.tgGatewayStoreUrl, 'http://127.0.0.1:8792'),
    tgGatewaySecret: pick('BOTSWORK_TG_GATEWAY_SECRET', fileCfg.tgGatewaySecret, ''),
    // —— Plugin market batch 2: the official signer key lives ONLY in server config
    // (never in the repo, DB UI or logs); the fingerprint is public and pins the
    // official badge. AI review channel cold-start fallbacks (HQ settings win).
    // —— Hosted plugin narrow gate (2026-11-22): the entitlement assertion
    //    secret. Sites SIGNS short-lived assertions (HMAC over
    //    "plugin-entitlement-v1|botId|pluginId|exp") proving a hosted bot's
    //    paid-plugin entitlement to the framework and to the official
    //    endpoints; the framework only verifies (its AF_PLUGIN_ENTITLEMENT_SECRET
    //    must carry the SAME value). Independent slot on purpose — never
    //    shared with the hosted ticket key or the gateway secret (design
    //    5.3: separate slots, separate rotation). Empty = assertions are
    //    never signed and never accepted, the refresh face stays closed,
    //    and paid hosted installs fall back to the entitled-fetch proof
    //    alone (the framework's own fail-closed call checks still apply).
    pluginEntitlementSecret: pick('BOTSWORK_PLUGIN_ENTITLEMENT_SECRET', fileCfg.pluginEntitlementSecret, ''),
    pluginOfficialSignerKeyPem: pick('BOTSWORK_PLUGIN_OFFICIAL_SIGNER_KEY', fileCfg.pluginOfficialSignerKeyPem, ''),
    pluginOfficialSignerFingerprint: pick('BOTSWORK_PLUGIN_OFFICIAL_SIGNER_FP', fileCfg.pluginOfficialSignerFingerprint, ''),
    pluginReviewAiKey: pick('BOTSWORK_PLUGIN_REVIEW_AI_KEY', fileCfg.pluginReviewAiKey, ''),
    pluginReviewAiBase: pick('BOTSWORK_PLUGIN_REVIEW_AI_BASE', fileCfg.pluginReviewAiBase, 'https://api.deepseek.com'),
    pluginReviewAiModel: pick('BOTSWORK_PLUGIN_REVIEW_AI_MODEL', fileCfg.pluginReviewAiModel, 'deepseek-flash'),
    pluginReviewAiStub: pick('BOTSWORK_PLUGIN_REVIEW_AI_STUB', fileCfg.pluginReviewAiStub, ''),
    // loopcont8: deterministic endpoint-probe stub for test deployments
    // (same pattern as pluginReviewAiStub). Empty in production = the
    // real SSRF-pinned probe runs; '1' answers reachable without network
    // so screening tests do not depend on sandbox DNS resolving public.
    pluginScreenProbeStub: pick('BOTSWORK_PLUGIN_SCREEN_PROBE_STUB', fileCfg.pluginScreenProbeStub, ''),
    // Shop product-copy translation channel (shop i18n batch): dedicated slots, empty by default —
    // shop-i18n-ai.js falls back to the plugin-review AI channel (same DeepSeek account in
    // production) when these are unset, so filling either slot set lights translation up.
    shopTranslateAiKey: pick('BOTSWORK_SHOP_TRANSLATE_AI_KEY', fileCfg.shopTranslateAiKey, ''),
    shopTranslateAiBase: pick('BOTSWORK_SHOP_TRANSLATE_AI_BASE', fileCfg.shopTranslateAiBase, ''),
    shopTranslateAiModel: pick('BOTSWORK_SHOP_TRANSLATE_AI_MODEL', fileCfg.shopTranslateAiModel, ''),
    shopTranslateAiStub: pick('BOTSWORK_SHOP_TRANSLATE_AI_STUB', fileCfg.shopTranslateAiStub, ''),
    tgGatewayConfigPath: pick('BOTSWORK_TG_GATEWAY_CONFIG', fileCfg.tgGatewayConfigPath, ''),
    modelName: pick('BOTSWORK_MODEL_NAME', fileCfg.modelName, DEFAULT_MODEL_NAME),
    // —— help. status page data file (agreed format: see README); with no file, show "no data yet" ——
    statusPath: pick('BOTSWORK_STATUS_PATH', fileCfg.statusPath, join(ROOT, 'data', 'status.json')),
    // —— VPS collector token file (previously served publicly from the SA static directory; after SA's retirement this site serves it under the chat. domain;
    //    defaults to the SA static directory's original path; the collector keeps writing there unchanged) ——
    collectorPath: pick('BOTSWORK_COLLECTOR_PATH', fileCfg.collectorPath, '/root/starts-agents/public/m-5ddf9618ba3248890cf481d9.json'),
    // —— Shop upstream supply API (wholesale side): HQ settings entries are authoritative (DB settings); this is only the cold-start fallback ——
    shopUpstreamBaseUrl: pick('BOTSWORK_SHOP_UPSTREAM_URL', fileCfg.shopUpstreamBaseUrl, ''),
    shopUpstreamApiKey: pick('BOTSWORK_SHOP_UPSTREAM_KEY', fileCfg.shopUpstreamApiKey, ''),
    // —— Bunny Tools reseller API (T-117 second upstream): HQ settings are authoritative; cold-start fallback only.
    // No env/file default for the base URL on purpose: bunny.js falls back to BUNNY_BASE_URL_DEFAULT when all are empty.
    bunnyBaseUrl: pick('BOTSWORK_BUNNY_URL', fileCfg.bunnyBaseUrl, ''),
    bunnyApiKey: pick('BOTSWORK_BUNNY_KEY', fileCfg.bunnyApiKey, ''),
    bunnySheerIdApiKey: pick('BOTSWORK_BUNNY_SHEERID_KEY', fileCfg.bunnySheerIdApiKey, ''),
    // —— Shop retail receiving (user decision, 2026-11-11 19:06: configured in the HQ console): receiving address / network label / payment instructions;
    //    the HQ settings surface (DB settings) is authoritative, this is only the cold-start fallback; when unconfigured, pages honestly show to-be-configured ——
    shopPayAddress: pick('BOTSWORK_SHOP_PAY_ADDRESS', fileCfg.shopPayAddress, ''),
    shopPayNetwork: pick('BOTSWORK_SHOP_PAY_NETWORK', fileCfg.shopPayNetwork, ''),
    shopPayNote: pick('BOTSWORK_SHOP_PAY_NOTE', fileCfg.shopPayNote, ''),
    // —— HQ optional hardening: sign-in IP allowlist (empty by default = off, to avoid locking yourself out) ——
    hqIpAllowlist: Array.isArray(fileCfg.hqIpAllowlist) ? fileCfg.hqIpAllowlist : [],
    // —— Quick-login channels (config switches): if any credential is missing, the whole channel closes ——
    oauth: {
      github: {
        clientId: pick('BOTSWORK_GITHUB_CLIENT_ID', oauth.github?.clientId, ''),
        clientSecret: pick('BOTSWORK_GITHUB_CLIENT_SECRET', oauth.github?.clientSecret, ''),
      },
      google: {
        clientId: pick('BOTSWORK_GOOGLE_CLIENT_ID', oauth.google?.clientId, ''),
        clientSecret: pick('BOTSWORK_GOOGLE_CLIENT_SECRET', oauth.google?.clientSecret, ''),
      },
      telegram: {
        // The bot for the domain set via BotFather /setdomain: username and token are configuration only, never hard-coded
        botUsername: pick('BOTSWORK_TELEGRAM_BOT_USERNAME', oauth.telegram?.botUsername, ''),
        botToken: pick('BOTSWORK_TELEGRAM_BOT_TOKEN', oauth.telegram?.botToken, ''),
        // Sign-in OIDC credentials (F-2): issued by BotFather "Login Widget (OIDC)"; a separate set from the bot token.
        clientId: pick('BOTSWORK_TELEGRAM_CLIENT_ID', oauth.telegram?.clientId, ''),
        clientSecret: pick('BOTSWORK_TELEGRAM_CLIENT_SECRET', oauth.telegram?.clientSecret, ''),
      },
    },
    // —— bute. node package distribution: download entries point at configurable URLs; unreleased shows "coming soon" ——
    releases: Array.isArray(fileCfg.releases) ? fileCfg.releases : [],
    ...overrides,
  };
  // Preview prefix normalisation: exactly one leading-slash segment of
  // [a-z0-9-], lower-cased; anything else (nested paths, trailing slash,
  // dots) turns the surface off rather than half-enabling it. Applied
  // after overrides too, so every entry route lands on the same value.
  /* loopnight32: overrides bypass the literal's numOr guards —
     re-normalise every numeric cap after the spread. */
  cfg.port = numOr(cfg.port, 8899, { min: 1, max: 65535 });
  cfg.extA2aCrossMaxConcurrent = numOr(cfg.extA2aCrossMaxConcurrent, 1, { min: 0 });
  cfg.extA2aCrossMaxPerDay = numOr(cfg.extA2aCrossMaxPerDay, 0, { min: 0 });
  cfg.bwGroupChainBudgetCredits = numOr(cfg.bwGroupChainBudgetCredits, 25, { min: 1 });
  cfg.bwGroupMaxDispatch = numOr(cfg.bwGroupMaxDispatch, 8, { min: 1 });
  cfg.bwGroupMaxRework = numOr(cfg.bwGroupMaxRework, 2, { min: 0 });
  cfg.bwGroupContextTokenCap = numOr(cfg.bwGroupContextTokenCap, 2000, { min: 1 });
  cfg.subStarsPerUsd = numOr(cfg.subStarsPerUsd, 50, { min: 1, max: 10000 });
  cfg.codeDailyEmailLimit = numOr(cfg.codeDailyEmailLimit, 10, { min: 1 });
  cfg.codeDailyIpLimit = numOr(cfg.codeDailyIpLimit, 20, { min: 1 });
  cfg.hostedMaxConcurrentPerUser = numOr(cfg.hostedMaxConcurrentPerUser, 4, { min: 1 });
  cfg.hostedMaxConcurrentPerBot = numOr(cfg.hostedMaxConcurrentPerBot, 2, { min: 1 });
  cfg.hostedMaxConcurrentGlobal = numOr(cfg.hostedMaxConcurrentGlobal, 12, { min: 1 });
  cfg.hostedMaxRunsPerDay = numOr(cfg.hostedMaxRunsPerDay, 20, { min: 1 });
  cfg.hostedMaxFileBytes = numOr(cfg.hostedMaxFileBytes, 10 * 1024 * 1024, { min: 1 });
  cfg.hostedWorkspaceBytesPerUser = numOr(cfg.hostedWorkspaceBytesPerUser, 200 * 1024 * 1024, { min: 1 });
  cfg.hostedWorkspacePersistMaxFileBytes = numOr(cfg.hostedWorkspacePersistMaxFileBytes, 50 * 1024 * 1024, { min: 1 });
  /* loopnight32: overrides could null out oauth/waffoProducts and
     crash the derived-state block below at boot. */
  if (!cfg.oauth || typeof cfg.oauth !== 'object') cfg.oauth = { github: {}, google: {}, telegram: {} };
  for (const k of ['github', 'google', 'telegram']) if (!cfg.oauth[k] || typeof cfg.oauth[k] !== 'object') cfg.oauth[k] = {};
  if (!cfg.waffoProducts || typeof cfg.waffoProducts !== 'object') cfg.waffoProducts = {};
  if (!cfg.creemProducts || typeof cfg.creemProducts !== 'object') cfg.creemProducts = {};
  cfg.previewPrefix = /^\/[a-z0-9][a-z0-9-]*$/i.test(String(cfg.previewPrefix || ''))
    ? String(cfg.previewPrefix).toLowerCase()
    : '';
  // Creem derived state (computed after overrides, like oauthEnabled):
  // the API base follows the mode switch, and the checkout channel is
  // enabled only when the key AND all three product ids are present.
  cfg.creemApiBase = cfg.creemMode === 'live' ? 'https://api.creem.io/v1' : 'https://test-api.creem.io/v1';
  cfg.creemCheckoutEnabled = Boolean(cfg.creemApiKey && cfg.creemProducts?.plus && cfg.creemProducts?.pro && cfg.creemProducts?.ultra);
  // Waffo / NOWPayments derived state (botpay dual-track): checkout exists
  // only with the full credential + product set; the Waffo webhook face
  // keys off the platform public key alone, the NOWPayments IPN face off
  // the IPN secret (mirroring how Creem's face keys off its secret).
  cfg.waffoCheckoutEnabled = Boolean(cfg.waffoMerchantId && cfg.waffoPrivateKey && cfg.waffoProducts?.plus && cfg.waffoProducts?.pro && cfg.waffoProducts?.ultra);
  // T-195: the store card leg has its own derived flag — it needs the
  // generic store product on top of the merchant credentials, but NOT
  // the subscription tiers (either leg must be able to live alone).
  cfg.waffoStoreCheckoutEnabled = Boolean(cfg.waffoMerchantId && cfg.waffoPrivateKey && cfg.waffoProducts?.store);
  // T-202: the points-pack card leg derives identically off ITS product.
  cfg.waffoPointsCheckoutEnabled = Boolean(cfg.waffoMerchantId && cfg.waffoPrivateKey && cfg.waffoProducts?.points);
  // The webhook face exists only with BOTH the platform public key and
  // our store id: without the store id the foreign-store check would be
  // fail-open (Fable review 2026-11-30, finding 5).
  cfg.waffoWebhookEnabled = Boolean(cfg.waffoWebhookPublicKey && cfg.waffoStoreId);
  cfg.nowPaymentsEnabled = Boolean(cfg.nowPaymentsApiKey && cfg.nowPaymentsIpnSecret);
  cfg.oauthEnabled = {
    github: Boolean(cfg.oauth.github.clientId && cfg.oauth.github.clientSecret),
    google: Boolean(cfg.oauth.google.clientId && cfg.oauth.google.clientSecret),
    // F-2 (T-72): Telegram sign-in moved to OIDC — the enable condition is complete OIDC credentials, no longer the
    // bot username/token (that set only serves the bot backend and the Mini App bridge; sign-in is a separate line).
    telegram: Boolean(cfg.oauth.telegram.clientId && cfg.oauth.telegram.clientSecret),
  };
  return cfg;
}

// Callback paths (pinned by the user on 2026-11-11; keep them identical to the callbacks registered in each provider's OAuth app — do not rename)
export const CALLBACK_PATHS = {
  github: '/auth/github/callback',
  google: '/auth/google/callback',
  telegram: '/auth/telegram/callback',
};

// The public scheme of a request, as visitors see it. Behind Cloudflare the
// origin chain (CF -> nginx on :80) overwrites X-Forwarded-Proto with the
// ORIGIN scheme (http), so that header alone would brand every absolute URL
// and redirect as http:// even though the public face is HTTPS-only (the CF
// edge upgrades HTTP to HTTPS). Cloudflare's own CF-Visitor header carries
// the visitor scheme and survives the chain untouched, so it wins; a request
// bearing a CF-Ray id arrived via Cloudflare and its public face is HTTPS.
export function publicProto(req) {
  const h = req?.headers || {};
  const cfv = h['cf-visitor'];
  if (typeof cfv === 'string') {
    try { const s = JSON.parse(cfv)?.scheme; if (s === 'https' || s === 'http') return s; } catch { /* fall through */ }
  }
  const xfp = String(h['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xfp === 'https') return 'https';
  if (h['cf-ray']) return 'https';
  /* loopnight23: X-Forwarded-Proto was returned verbatim — any value
     a client could get past the edge (or a misconfigured proxy hop)
     became the scheme of every absolute URL/redirect/sitemap the
     response carried ('evil://host/...'). Only http/https are
     schemes this site is ever served over. */
  return xfp === 'http' ? 'http' : 'https';
}

export function siteUrl(cfg, req, sub) {
  // Derive the protocol and root domain from the request Host to build absolute cross-subdomain links; fall back to configuration when derivation fails
  const proto = publicProto(req);
  const host = (req?.headers.host || '').toLowerCase().split(':')[0];
  const cfgRoot = String(cfg.rootDomain || 'botswork.me').toLowerCase();
  /* loopnight24: same Host-root pinning as region.rootOfHost — a
     crafted Host ('x.evil.co.uk') turned payment success/return
     URLs into auth.co.uk/... Only the configured root family is
     trusted; anything else pins to the configured root. */
  void host;
  const root = cfgRoot;
  return `${proto}://${sub}.${root}`;
}
