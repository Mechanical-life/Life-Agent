// decouple D7 (2026-12-23): DB schema convergence, first slice.
// Sites has ONE SQLite database but its DDL historically lived in
// db.js (core, at openDb) plus ten domain modules each lazily
// running its CREATE TABLE (IF NOT EXISTS) from an ensure* fn.
// This zero-import leaf is where scattered DDL converges, one
// domain per slice, verbatim: same statements, same call sites,
// no data touched. First slice = the three pure-DDL domains
// (user-prefs / download-links / phase45: no ALTER, no data side
// effect, no cross-ensure call); their origin modules import and
// re-export the ensure name, so export surfaces are unchanged.
//
// SCHEMA_REGISTRY below is the checked inventory of ALL sites DDL
// (core + scattered, incl. the p69_orgs/p69_org_members duplicate
// definitions in phase69.js and spaces.js). unit-d7 rescans src/
// and fails if registry and code drift apart. status: core =
// stays in db.js for now (seeds/backfills interleaved), migrated-d7
// = DDL lives in this file, pending = still in its origin module.
// There is no PRAGMA user_version / migration ledger on the sites
// DB (framework memory/protocol stores have one; sites/TG do not)
// — convergence first, versioning is a separate decision.
//
// decouple D8 (2026-12-24): second slice (registry D7b) —
// ext-apps (ensureExtAppsTables: 3 tables + 2 indexes + the ALTER
// add-column loop over bw_ext_app_actions, isolated, no
// cross-ensure call) moved verbatim below; ext-apps.js imports and
// re-exports it. status migrated-d8 marks this slice. The auth
// cluster (app-api/qr-login/quick-login) stays pending for its
// own window.
//
// decouple D9 (2026-12-24): third slice — four-surfaces DDL
// (ensureFourDdlTables: 4 tables + 1 index + swallow-all ALTER
// loop) moved verbatim below. ensureFourTables itself stays in
// four-surfaces.js as a wrapper because it first calls
// ensureSpacesTables+ensurePhase69Tables (cross-ensure order
// preserved, leaf stays zero-import). status migrated-d9.
//
// decouple D10 (2026-12-24, prepared, not yet deployed): fourth
// slice -- the auth cluster (registry D7c). ensureAppTables /
// ensureQrTables / ensureQuickLoginTables (5 tables + 6 indexes
// + the app_tokens family_id/rotated_at ALTER loop) moved
// verbatim below; origin modules import and re-export them.
// ensureQuickLoginTables still calls ensureAppTables first,
// now the leaf-local copy -- order unchanged. status
// migrated-d10. Remaining pending: spaces + phase69 (D7d,
// p69 duplicate + data-lock split), db.js core (D7e), auth.js
// lazy ALTER (auth-alter).
//
// decouple D11 (2026-12-24, prepared, not yet deployed): fifth
// slice (registry D7d) -- spaces + phase69. ensurePhase69Tables
// (9 tables + client_id ALTER/partial unique indexes) moved
// verbatim below; phase69.js imports and re-exports it.
// ensureSpacesDdlTables is the DDL half of ensureSpacesTables
// (10 tables + team_open ALTER) verbatim; the legacy published-
// space DATA lock stays in the spaces.js wrapper (tokenVersion/
// audit are spaces locals), called after this leaf in the same
// order. The p69_orgs/p69_org_members duplicate definitions are
// preserved verbatim in BOTH leaf functions: spaces code reads
// p69_orgs after ensureSpacesTables, so dropping one copy would
// change fresh-DB behaviour -- dedupe is a separate decision.
// status migrated-d11. Remaining pending: db.js core (D7e),
// auth.js lazy ALTER (auth-alter).
//
// decouple D12 (2026-12-24, prepared, not yet deployed): sixth
// slice -- auth-alter, the last pending scattered domain. The
// session-column probe (PRAGMA table_info(sessions) + lazy
// ALTER sessions ADD cookie_issued_at, sso1) moved verbatim to
// ensureAuthSessionCols below, returning the same Set; the
// WeakMap cache stays in auth.js sessionCols, order and
// swallow-all try/catch unchanged. status migrated-d12.
// Remaining un-migrated: db.js core only (D7e).
//
// decouple D13 (2026-12-24, prepared, not yet deployed):
// seventh and last slice -- db.js core (D7e) DDL/data split.
// openDb interleaved 90 tables + 84 addColumnIfMissing calls
// with six data segments; reordering would change behaviour
// (welcome backfill branch, provider backfill before its
// unique index, slot-rebuild transaction), so the body was
// cut verbatim at the data boundaries: DDL parts
// ensureCoreDdl1..7 in zero-import db-core-schema.js, data
// parts in db-core-data.js (imports only official-plugins),
// db.js openDb calling them in the exact original sequence.
// status migrated-d13. No un-migrated domain remains;
// p69 dedupe and user_version versioning stay separate
// decisions.

export const SCHEMA_REGISTRY = Object.freeze([
  Object.freeze({
    domain: "core", originFile: "db.js", ddlFile: "db-core-schema.js",
    ensure: "ensureCoreDdl1..7", status: "migrated-d13",
    tables: Object.freeze(["users", "identities", "sessions", "device_sightings", "email_codes", "code_send_log", "human_challenges", "pending_flows", "feedback", "hq_admins", "hq_sessions", "audit_log", "settings", "products", "product_i18n", "product_search_keys", "product_source_map", "upstream_calls", "orders", "after_sales", "community_profiles", "community_handles_retired", "forum_boards", "forum_posts", "forum_replies", "forum_mentions", "announcements", "announcement_reads", "community_reports", "groups", "group_members", "group_invites", "group_messages", "group_message_reactions", "tg_prefs", "tg_notified", "e2ee_identity", "e2ee_devices", "e2ee_prekeys", "e2ee_mailbox", "e2ee_invites", "lookup_guards", "hosted_bots", "hosted_sessions", "hosted_usage", "hosted_upload_ledger", "user_api_configs", "slot_usage_daily", "subscriptions", "credit_ledger", "billing_runs_day", "sub_orders", "wallet_accounts", "wallet_ledger", "wallet_rules", "points_accounts", "points_ledger", "pool_entry_health", "pool_entry_usage_hourly", "pool_entry_usage_daily", "market_plugins", "component_links", "user_mcp_connections", "user_mcp_tool_prefs", "user_mcp_bot_enable", "user_tool_bot_disable", "creem_webhook_events", "waffo_webhook_events", "nowpayments_ipn_events", "plugin_entitlements", "hosted_plugin_installs", "plugin_install_grants", "plugin_submissions", "short_links", "qr_cache", "oauth_clients", "oauth_codes", "oauth_tokens", "oauth_refresh_spent", "ext_runs", "ext_sessions", "ext_idempotency", "ext_ask_sessions", "ext_workspace_files", "ext_a2a_tasks", "bw_groups", "bw_group_members", "bw_group_messages", "delegation_grants", "chat_shares"]),
    note: "90 tables + 84 addColumnIfMissing calls in db-core-schema.js ensureCoreDdl1..7 (D13, zero-import leaf); six seed/backfill/migration segments in db-core-data.js; db.js openDb calls DDL/data parts in the exact original interleaved sequence \u2014 order is load-bearing, do not hoist across part boundaries",
  }),
  Object.freeze({
    domain: "app-api", originFile: "app-api.js", ddlFile: "schema-registry.js",
    ensure: "ensureAppTables", status: "migrated-d10",
    tables: Object.freeze(["app_tokens"]),
    note: "DDL+ALTER family_id/rotated_at in schema-registry ensureAppTables (D10); app-api.js imports+re-exports",
  }),
  Object.freeze({
    domain: "download-links", originFile: "download-links.js", ddlFile: "schema-registry.js",
    ensure: "ensureDownloadLinksTable", status: "migrated-d7",
    tables: Object.freeze(["download_links"]),
    note: "pure DDL (table+index), moved verbatim to schema-registry.js",
  }),
  Object.freeze({
    domain: "ext-apps", originFile: "ext-apps.js", ddlFile: "schema-registry.js",
    ensure: "ensureExtAppsTables", status: "migrated-d8",
    tables: Object.freeze(["bw_ext_apps", "bw_ext_app_actions", "bw_ext_app_audit"]),
    note: "3 tables + 2 indexes + ALTER add-column loop over bw_ext_app_actions, moved verbatim to schema-registry.js (D8)",
  }),
  Object.freeze({
    domain: "four-surfaces", originFile: "four-surfaces.js", ddlFile: "schema-registry.js",
    ensure: "ensureFourTables", status: "migrated-d9",
    tables: Object.freeze(["bw_goals", "bw_feed_prefs", "bw_feed_profile", "bw_feed_cache"]),
    note: "DDL in schema-registry ensureFourDdlTables (D9); ensureFourTables wrapper in four-surfaces.js calls ensureSpacesTables+ensurePhase69Tables first, order unchanged; ALTER loop wrapped in swallow-all try/catch",
  }),
  Object.freeze({
    domain: "phase45", originFile: "phase45.js", ddlFile: "schema-registry.js",
    ensure: "ensureFlowTable", status: "migrated-d7",
    tables: Object.freeze(["phase45_flows"]),
    note: "pure DDL (table+index), moved verbatim to schema-registry.js",
  }),
  Object.freeze({
    domain: "phase69", originFile: "phase69.js", ddlFile: "schema-registry.js",
    ensure: "ensurePhase69Tables", status: "migrated-d11",
    tables: Object.freeze(["p69_tg_chats", "p69_tg_usage", "p69_channel_posts", "p69_orgs", "p69_org_members", "p69_audit", "p69_devices", "p69_dispatch", "p69_artifacts"]),
    note: "DDL+client_id ALTER in schema-registry ensurePhase69Tables (D11); phase69.js imports+re-exports; p69_orgs/p69_org_members duplicate definition preserved verbatim in ensureSpacesDdlTables (spaces reads p69_orgs after its ensure; spaces copy lacks p69_members_user index) \u2014 dedupe is a separate decision",
  }),
  Object.freeze({
    domain: "qr-login", originFile: "qr-login.js", ddlFile: "schema-registry.js",
    ensure: "ensureQrTables", status: "migrated-d10",
    tables: Object.freeze(["qr_login_tickets"]),
    note: "pure DDL in schema-registry ensureQrTables (D10); createQrApi also calls ensureAppTables (leaf)",
  }),
  Object.freeze({
    domain: "quick-login", originFile: "quick-login.js", ddlFile: "schema-registry.js",
    ensure: "ensureQuickLoginTables", status: "migrated-d10",
    tables: Object.freeze(["app_oauth_codes", "app_magic_tokens", "app_login_tickets"]),
    note: "DDL in schema-registry ensureQuickLoginTables (D10), still calls ensureAppTables first (leaf-local); quick-login.js no longer imports app-api.js",
  }),
  Object.freeze({
    domain: "spaces", originFile: "spaces.js", ddlFile: "schema-registry.js",
    ensure: "ensureSpacesTables", status: "migrated-d11",
    tables: Object.freeze(["bw_households", "bw_household_members", "bw_spaces", "bw_space_versions", "bw_space_data", "bw_invites", "bw_notifications", "p69_orgs", "p69_org_members", "bw_workspace_audit"]),
    note: "DDL+team_open ALTER in schema-registry ensureSpacesDdlTables (D11); legacy published-space lock DATA migration stays in spaces.js ensureSpacesTables wrapper after the leaf call, order unchanged; p69 duplicate preserved verbatim (see phase69 note)",
  }),
  Object.freeze({
    domain: "user-prefs", originFile: "user-prefs.js", ddlFile: "schema-registry.js",
    ensure: "ensurePrefsTable", status: "migrated-d7",
    tables: Object.freeze(["bw_user_prefs"]),
    note: "pure DDL (table only), moved verbatim to schema-registry.js",
  }),
  Object.freeze({
    domain: "auth-alter", originFile: "auth.js", ddlFile: "schema-registry.js",
    ensure: "ensureAuthSessionCols", status: "migrated-d12",
    tables: Object.freeze([]),
    note: "no CREATE TABLE (sessions is core); lazy ALTER sessions ADD cookie_issued_at in schema-registry ensureAuthSessionCols (D12); WeakMap cache stays in auth.js sessionCols",
  }),
]);

export function ensurePrefsTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS bw_user_prefs (
    user_id INTEGER PRIMARY KEY, prefs_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL DEFAULT 0)`);
}

export function ensureDownloadLinksTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS download_links (
      jti TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      bot TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      use_count INTEGER NOT NULL DEFAULT 0,
      last_used_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_download_links_uid ON download_links(uid, created_at);
  `);
}

export function ensureFlowTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS phase45_flows (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL,
    graph_json TEXT NOT NULL, budget_cap INTEGER NOT NULL DEFAULT 500,
    enabled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS phase45_flows_user ON phase45_flows(user_id, updated_at);`);
}

export function ensureExtAppsTables(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS bw_ext_apps (
    user_id INTEGER NOT NULL, app_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'none',
    installed_version TEXT NOT NULL DEFAULT '',
    storage_bytes INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, app_id));
  CREATE TABLE IF NOT EXISTS bw_ext_app_actions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, app_id TEXT NOT NULL,
    kind TEXT NOT NULL, tier TEXT NOT NULL, target TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
    source TEXT NOT NULL DEFAULT 'workspace',
    created_at INTEGER NOT NULL, decided_at INTEGER, done_at INTEGER);
  CREATE INDEX IF NOT EXISTS bw_ext_act_user ON bw_ext_app_actions(user_id, status, created_at);
  CREATE TABLE IF NOT EXISTS bw_ext_app_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    app_id TEXT NOT NULL DEFAULT '', action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bw_ext_audit_user ON bw_ext_app_audit(user_id, created_at);`);
  // Safety loop (2026-12-14): expiry / claim / result columns.
  const cols = db.prepare('PRAGMA table_info(bw_ext_app_actions)').all().map((c) => c.name);
  for (const [name, decl] of [['expires_at', 'INTEGER'], ['claimed_at', 'INTEGER'],
    ['device_id', "TEXT NOT NULL DEFAULT ''"], ['result', "TEXT NOT NULL DEFAULT ''"],
    ['digest', "TEXT NOT NULL DEFAULT ''"]]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE bw_ext_app_actions ADD COLUMN ${name} ${decl}`);
  }
}

export function ensureFourDdlTables(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS bw_goals (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0,
    auto_update INTEGER NOT NULL DEFAULT 1, pending_status TEXT NOT NULL DEFAULT '',
    pending_by TEXT NOT NULL DEFAULT '', links_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
  CREATE INDEX IF NOT EXISTS bw_goals_user ON bw_goals(user_id, done, updated_at);
  CREATE TABLE IF NOT EXISTS bw_feed_prefs (
    user_id INTEGER NOT NULL, topic TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'less',
    weight REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, prev_weight REAL,
    PRIMARY KEY (user_id, topic));
  CREATE TABLE IF NOT EXISTS bw_feed_profile (
    user_id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,
    tags_json TEXT NOT NULL DEFAULT '[]', weights_json TEXT NOT NULL DEFAULT '{}',
    read_json TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS bw_feed_cache (
    source TEXT PRIMARY KEY, payload_json TEXT NOT NULL DEFAULT '[]',
    fetched_at INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '');`);
  /* loopnight93 migrations: goal soft-delete + feed-pref exact undo */
  for (const [tbl93, col93, ddl93] of [['bw_goals', 'deleted_at', 'INTEGER'], ['bw_feed_prefs', 'prev_weight', 'REAL']]) {
    try {
      const cols93 = db.prepare(`PRAGMA table_info(${tbl93})`).all().map((r) => r.name);
      if (cols93.length && !cols93.includes(col93)) db.exec(`ALTER TABLE ${tbl93} ADD COLUMN ${col93} ${ddl93}`);
    } catch { /* ensureFourTables must never break the surface */ }
  }
}

export function ensureAppTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      token_hash TEXT NOT NULL UNIQUE,
      session_token_hash TEXT NOT NULL DEFAULT '',
      device_id TEXT NOT NULL DEFAULT '',
      device_name TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      last_used_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_app_tokens_user ON app_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_app_tokens_device ON app_tokens(user_id, device_id);
  `);
  // sso1: token-family columns for refresh rotation + reuse detection.
  // Idempotent lazy migration; legacy rows keep family_id='' and fall
  // back to user+device as their family.
  try {
    const cols = db.prepare('PRAGMA table_info(app_tokens)').all().map((r) => r.name);
    if (!cols.includes('family_id')) db.exec("ALTER TABLE app_tokens ADD COLUMN family_id TEXT NOT NULL DEFAULT ''");
    if (!cols.includes('rotated_at')) db.exec('ALTER TABLE app_tokens ADD COLUMN rotated_at INTEGER');
  } catch { /* table shape already current */ }
}

export function ensureQrTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS qr_login_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_hash TEXT NOT NULL UNIQUE,
      bind_hash TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      user_id INTEGER,
      return_to TEXT NOT NULL DEFAULT '',
      browser_ua TEXT NOT NULL DEFAULT '',
      browser_ip TEXT NOT NULL DEFAULT '',
      browser_country TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      scanned_at INTEGER,
      approved_at INTEGER,
      redeemed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_qr_tickets_expires ON qr_login_tickets(expires_at);
  `);
}

export function ensureQuickLoginTables(db) {
  ensureAppTables(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_oauth_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      client_id TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      device_label TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS app_magic_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      email TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS app_login_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      state TEXT NOT NULL DEFAULT 'pending',
      user_id INTEGER,
      tg_id TEXT NOT NULL DEFAULT '',
      device_id TEXT NOT NULL DEFAULT '',
      device_name TEXT NOT NULL DEFAULT '',
      deny_reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      decided_at INTEGER,
      redeemed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_app_oauth_codes_expires ON app_oauth_codes(expires_at);
    CREATE INDEX IF NOT EXISTS idx_app_magic_expires ON app_magic_tokens(expires_at);
    CREATE INDEX IF NOT EXISTS idx_app_login_tickets_expires ON app_login_tickets(expires_at);
  `);
}

export function ensureSpacesDdlTables(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS bw_households (
    id TEXT PRIMARY KEY, owner_user_id INTEGER NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS bw_household_members (
    household_id TEXT NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'viewer',
    created_at INTEGER NOT NULL, PRIMARY KEY (household_id, user_id));
  CREATE INDEX IF NOT EXISTS bw_hm_user ON bw_household_members(user_id);
  CREATE TABLE IF NOT EXISTS bw_spaces (
    id TEXT PRIMARY KEY, household_id TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'app', description TEXT NOT NULL DEFAULT '',
    html TEXT NOT NULL DEFAULT '', published INTEGER NOT NULL DEFAULT 0,
    team_open INTEGER NOT NULL DEFAULT 0,
    public_data INTEGER NOT NULL DEFAULT 0, data_token_hash TEXT NOT NULL DEFAULT '',
    views INTEGER NOT NULL DEFAULT 0, created_by INTEGER NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bw_spaces_hh ON bw_spaces(household_id, updated_at);
  CREATE TABLE IF NOT EXISTS bw_space_versions (
    id TEXT PRIMARY KEY, space_id TEXT NOT NULL, title TEXT NOT NULL, html TEXT NOT NULL,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bw_sv_space ON bw_space_versions(space_id, created_at);
  CREATE TABLE IF NOT EXISTS bw_space_data (
    space_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
    updated_at INTEGER NOT NULL, PRIMARY KEY (space_id, key));
  CREATE TABLE IF NOT EXISTS bw_invites (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, scope_id TEXT NOT NULL,
    invitee_user_id INTEGER NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    proposed_by INTEGER NOT NULL DEFAULT 0, invited_by INTEGER NOT NULL DEFAULT 0,
    decided_by INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bw_inv_invitee ON bw_invites(invitee_user_id, status);
  CREATE INDEX IF NOT EXISTS bw_inv_scope ON bw_invites(scope, scope_id, status);
  CREATE TABLE IF NOT EXISTS bw_notifications (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '', ref_id TEXT NOT NULL DEFAULT '',
    read_at INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS bw_notif_user ON bw_notifications(user_id, read_at, created_at);
  CREATE TABLE IF NOT EXISTS p69_orgs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_user_id INTEGER NOT NULL,
    seats INTEGER NOT NULL DEFAULT 5, budget_cap_credits REAL NOT NULL DEFAULT 0,
    budget_enforced INTEGER NOT NULL DEFAULT 0, retention_days INTEGER NOT NULL DEFAULT 365,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS p69_org_members (
    org_id TEXT NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    created_at INTEGER NOT NULL, PRIMARY KEY (org_id, user_id));
  CREATE TABLE IF NOT EXISTS bw_workspace_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, scope_id TEXT NOT NULL,
    actor_user_id INTEGER NOT NULL DEFAULT 0, action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);`);
  const cols = db.prepare('PRAGMA table_info(bw_spaces)').all().map((r) => r.name);
  if (!cols.includes('team_open')) db.exec('ALTER TABLE bw_spaces ADD COLUMN team_open INTEGER NOT NULL DEFAULT 0');
}

export function ensurePhase69Tables(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS p69_tg_chats (
    chat_id TEXT PRIMARY KEY, owner_user_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'group',
    title TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
    admins_only INTEGER NOT NULL DEFAULT 0, quota_mode TEXT NOT NULL DEFAULT 'actor',
    daily_cap INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_tg_chats_owner ON p69_tg_chats(owner_user_id);
  CREATE TABLE IF NOT EXISTS p69_tg_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, actor_tg_id TEXT NOT NULL DEFAULT '',
    billing_subject TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_tg_usage_chat_day ON p69_tg_usage(chat_id, day);
  CREATE TABLE IF NOT EXISTS p69_channel_posts (
    id TEXT PRIMARY KEY, owner_user_id INTEGER NOT NULL, chat_id TEXT NOT NULL,
    text TEXT NOT NULL, material_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
    scheduled_at INTEGER, approved_by INTEGER, sent_at INTEGER, error TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_posts_owner ON p69_channel_posts(owner_user_id, status, scheduled_at);
  CREATE TABLE IF NOT EXISTS p69_orgs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_user_id INTEGER NOT NULL,
    seats INTEGER NOT NULL DEFAULT 5, budget_cap_credits REAL NOT NULL DEFAULT 0,
    budget_enforced INTEGER NOT NULL DEFAULT 0, retention_days INTEGER NOT NULL DEFAULT 365,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS p69_org_members (
    org_id TEXT NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    created_at INTEGER NOT NULL, PRIMARY KEY (org_id, user_id));
  CREATE INDEX IF NOT EXISTS p69_members_user ON p69_org_members(user_id);
  CREATE TABLE IF NOT EXISTS p69_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL DEFAULT '',
    actor_user_id INTEGER NOT NULL DEFAULT 0, action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_audit_org ON p69_audit(org_id, created_at);
  CREATE TABLE IF NOT EXISTS p69_devices (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'web', last_seen INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS p69_dispatch (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device_id TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL, title TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending', result TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_dispatch_user ON p69_dispatch(user_id, status, created_at);
  CREATE TABLE IF NOT EXISTS p69_artifacts (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'note', content TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS p69_artifacts_user ON p69_artifacts(user_id, updated_at);`);
  // Offline-queue idempotency (2026-12-16): a client-minted
  // clientId per submission; a retry after a lost response returns
  // the existing row instead of creating a duplicate. Additive
  // columns + partial unique indexes; legacy rows keep client_id=''.
  for (const table of ['p69_dispatch', 'p69_artifacts']) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes('client_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN client_id TEXT NOT NULL DEFAULT ''`);
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_client
      ON ${table}(user_id, client_id) WHERE client_id <> ''`);
  }
}

export function ensureAuthSessionCols(db) {
  // sso1 (2026-12-19): cookie_issued_at tracks the last bw_session
  // cookie (re)issue so active web sessions can slide the cookie
  // itself, not only the server row. Idempotent lazy migration.
  try {
    let cols = db.prepare('PRAGMA table_info(sessions)').all().map(r => r.name);
    if (cols.length && !cols.includes('cookie_issued_at')) {
      db.exec('ALTER TABLE sessions ADD COLUMN cookie_issued_at INTEGER');
      cols = [...cols, 'cookie_issued_at'];
    }
    return new Set(cols);
  } catch { return new Set(); }
}
