// decouple D13 (2026-12-24, prepared, not yet deployed): core
// DDL half of db.js openDb, verbatim. Zero-import leaf: the 90
// CREATE TABLE IF NOT EXISTS, indexes and 84 addColumnIfMissing
// calls, cut into ensureCoreDdl1..7 at the points where openDb
// interleaves a data segment (seed/backfill/migration, now in
// db-core-data.js). The cut preserves statement order exactly:
// db.js openDb is the sequence truth and calls DDL/data parts
// alternately as the original body ran. Do not reorder parts
// or hoist a data segment across a part boundary -- the
// welcome backfill, provider unique index and slot rebuild
// all depend on their position (see db-core-data.js header).

function addColumnIfMissing(db, table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

export function ensureCoreDdl1(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE,
      password_hash TEXT,
      display_name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS identities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL,
      provider_uid TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(provider, provider_uid)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      token_hash TEXT NOT NULL UNIQUE,
      device TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      expires_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    -- Seen device/region records (the ledger behind new-device / new-region sign-in alerts, T-26 adopting the T-15 recommendation):
    -- one row = a user signed in with a given device label + a given region; no row at sign-in = new device; device row exists but region row missing = new region.
    CREATE TABLE IF NOT EXISTS device_sightings (
      user_id INTEGER NOT NULL REFERENCES users(id),
      device TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      PRIMARY KEY (user_id, device, region)
    );
    CREATE INDEX IF NOT EXISTS idx_identities_user ON identities(user_id);
    -- Email verification codes: only HMAC hashes are stored, never plaintext
    CREATE TABLE IF NOT EXISTS email_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hmac TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_codes_email ON email_codes(email, purpose);
    CREATE TABLE IF NOT EXISTS code_send_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sendlog_email ON code_send_log(email, created_at);
    CREATE INDEX IF NOT EXISTS idx_sendlog_ip ON code_send_log(ip, created_at);
    -- In-house human-verification challenges (T-45): server-issued challenges, one-time tokens, answers stored only as HMAC;
    -- one row = one issued challenge; any verification attempt (pass or fail) consumes it; expiry invalidates it automatically. See src/human.js.
    CREATE TABLE IF NOT EXISTS human_challenges (
      token TEXT PRIMARY KEY,
      answer_hmac TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0
    );
    -- Pending flows (sign-up code verification / recovery / email change): parked server-side, the token rides in an HttpOnly cookie
    CREATE TABLE IF NOT EXISTS pending_flows (
      token TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      email TEXT NOT NULL,
      payload TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    -- AI public-beta feedback (stored in the DB, visible in HQ)
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      rating TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      context TEXT NOT NULL DEFAULT '',
      model_version TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    -- HQ admins (separate from user accounts; root is created once by the hq-init CLI)
    CREATE TABLE IF NOT EXISTS hq_admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      totp_secret TEXT,
      totp_bound INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS hq_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL REFERENCES hq_admins(id),
      token_hash TEXT NOT NULL UNIQUE,
      stage TEXT NOT NULL DEFAULT 'bind',
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    -- Official configuration (fixed credentials and switches entered in HQ; key-value table shape,
    -- the read side returns only masks, the write side only replaces and never echoes — see settings.js)
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT ''
    );
    -- Shop products (dual source: local = added manually by admins / api = bound to an upstream product_id; see shop.js)
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL DEFAULT 'local',
      upstream_id TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USDT',
      cost_price REAL,
      cost_currency TEXT,
      status TEXT NOT NULL DEFAULT 'off',
      fulfillment TEXT NOT NULL DEFAULT 'manual',
      required_fields TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_status ON products(status, id);
    -- Product copy in many languages (T-117 design section 1.1): one row per (product, lang); name_src_hash snapshots the
    -- hash of products.upstream_name at the time the row was written — a later upstream rename makes the row stale (never auto-overwritten).
    CREATE TABLE IF NOT EXISTS product_i18n (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      lang TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      how_to_use TEXT NOT NULL DEFAULT '',
      after_sale_note TEXT NOT NULL DEFAULT '',
      name_src_hash TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (product_id, lang)
    );
    -- Product SEARCH keyword corpus (T-173 batch 1, design section 5): an index-only layer that widens how
    -- products are FOUND, never how they are shown — products.name/description stay upstream-verbatim and are
    -- never written by this layer. One row per (product, lang, origin): 'rule' rows are rebuilt deterministically
    -- (category word tables / alias table / duration-spec normalization), 'ai' rows are machine-generated search
    -- terms, 'human' rows are HQ-pinned and never overwritten. src_hash = copySrcHash(name+description) at write
    -- time — the same staleness discipline as product_i18n.src_hash. lang='src' holds the language-neutral keys
    -- (brand/model aliases + normalized duration forms). Fully independent of product_i18n: neither reads the other.
    CREATE TABLE IF NOT EXISTS product_search_keys (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      lang TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'rule',
      keys_text TEXT NOT NULL DEFAULT '',
      src_hash TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (product_id, lang, origin)
    );
    -- Product sources (T-117 design section 2.4, landed in the multi-upstream batch): one products row may be supplied by
    -- several upstreams; (provider, upstream_id) is unique across the shop, role primary is the fulfillment/pricing binding,
    -- cost_snapshot is the USDT-converted cost at bind time (NULL = unknown, which blocks automatic fallback).
    CREATE TABLE IF NOT EXISTS product_source_map (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      upstream_id TEXT NOT NULL,
      upstream_name TEXT,
      role TEXT NOT NULL DEFAULT 'secondary',
      cost_snapshot REAL,
      cost_currency TEXT,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (product_id, provider),
      UNIQUE (provider, upstream_id)
    );
    -- Upstream call evidence chain (T-117 design section 3.2): one row per fulfillment buy call; the request summary never
    -- carries delivery plaintext. For Bunny (no order-query endpoint) the total_spent before/after difference is the
    -- only proof of whether a timed-out create actually charged the wallet.
    CREATE TABLE IF NOT EXISTS upstream_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      provider TEXT NOT NULL DEFAULT '',
      endpoint TEXT NOT NULL DEFAULT '',
      request_summary TEXT NOT NULL DEFAULT '',
      response_status INTEGER,
      order_code TEXT NOT NULL DEFAULT '',
      total_spent_before REAL,
      total_spent_after REAL,
      ms INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_upstream_calls_order ON upstream_calls(order_id, id);
    -- Shop orders (order-lookup passwords stored only as HMAC, same policy as verification codes; the state machine lives in shop.js)
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USDT',
      field_values TEXT NOT NULL DEFAULT '{}',
      lookup_hmac TEXT NOT NULL,
      user_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending_payment',
      upstream_order_group TEXT,
      delivery_items TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, id);
    -- Shop after-sales cases (T-31 S1; policy source of truth = t31-decisions section 6): one order may have many cases (after a rejection, a new one may be filed within the acceptance window),
    -- at most one open case (requested/processing/approved) at a time, backstopped by a partial unique index.
    -- orders.status follows only the ruled refund branch (refund_requested/refund_approved/refunded);
    -- prev_status stores a snapshot of the order status at filing time; on rejection/exchange the order returns to it. This table is the handling-detail source of truth.
    CREATE TABLE IF NOT EXISTS after_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      order_no TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'other',
      origin TEXT NOT NULL DEFAULT 'buyer',
      reason TEXT NOT NULL DEFAULT '',
      refund_address TEXT NOT NULL DEFAULT '',
      prev_status TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'requested',
      reject_reason TEXT NOT NULL DEFAULT '',
      hq_note TEXT NOT NULL DEFAULT '',
      upstream_check TEXT NOT NULL DEFAULT '',
      refund_tx TEXT NOT NULL DEFAULT '',
      refund_amount REAL,
      fee_deducted REAL NOT NULL DEFAULT 0,
      exchange_items TEXT NOT NULL DEFAULT '',
      decided_by TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      decided_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_as_order ON after_sales(order_id, id);
    CREATE INDEX IF NOT EXISTS idx_as_status ON after_sales(status, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_as_one_open ON after_sales(order_id) WHERE status IN ('requested','processing','approved');
    -- Community phase 1 (T-35): handle public identities, four forum boards, official announcements, report queue.
    -- Design source of truth: goals/bot-work-site-group/hidden_files/t35-community-design.md sections 7/11.
    CREATE TABLE IF NOT EXISTS community_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      handle TEXT NOT NULL UNIQUE,
      bio TEXT NOT NULL DEFAULT '',
      links TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    -- Handles retired by account deletion (F1 final: never recycled for re-registration, so old links/mentions cannot point at a new owner)
    CREATE TABLE IF NOT EXISTS community_handles_retired (
      handle TEXT PRIMARY KEY,
      retired_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS forum_boards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      sort INTEGER NOT NULL DEFAULT 0
    );
    -- user_id nullable: on real deletion after the cooling-off period it is set NULL to anonymize while keeping the row (F1 final); the render layer shows "deleted user"
    CREATE TABLE IF NOT EXISTS forum_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id INTEGER NOT NULL REFERENCES forum_boards(id),
      user_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      meta TEXT NOT NULL DEFAULT '{}',
      solved INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_posts_board ON forum_posts(board_id, pinned, id);
    CREATE TABLE IF NOT EXISTS forum_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES forum_posts(id),
      user_id INTEGER,
      body TEXT NOT NULL DEFAULT '',
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_replies_post ON forum_replies(post_id, id);
    -- Mentions store user_id, not the handle string (linkage E3): @handle in body text is only input sugar
    CREATE TABLE IF NOT EXISTS forum_mentions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      ref_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mentions_ref ON forum_mentions(kind, ref_id);
    -- Announcements: one post as multiple (id, lang) rows; region/pinned/sort/published_at/offline_at belong to the post level (F3 final)
    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER NOT NULL,
      lang TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT 'all',
      pinned INTEGER NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 0,
      published_at INTEGER,
      offline_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (id, lang)
    );
    CREATE TABLE IF NOT EXISTS announcement_reads (
      user_id INTEGER NOT NULL,
      announcement_id INTEGER NOT NULL,
      read_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, announcement_id)
    );
    -- Report queue (public surface): target_ref locates the target; evidence stores a content snapshot from report time (sensitive-data policy:
    -- when the post-case retention period expires, expireReportEvidence clears the body and keeps only the ruling record; the retention period is configured on the HQ surface)
    CREATE TABLE IF NOT EXISTS community_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER,
      target_kind TEXT NOT NULL,
      target_ref INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT NOT NULL DEFAULT '',
      decided_by TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      decided_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_reports_status ON community_reports(status, id);
    -- Community phase 2 (T-35): group chat — official preset public groups + invite-only private groups, all on the plaintext governable surface (design section 3.1).
    -- member_epoch lives on groups: the membership-set version number, +1 on every membership change (design section 11 F2 final,
    -- pre-seeding the sync signal for the phase-4 sender-keys rotation; phase 2 lands the column and maintains it).
    -- owner_user_id nullable: official groups have owner NULL (platform-owned, no succession problem); private groups are owned by their creator.
    -- dissolved_at: set on dissolution (the row is kept as governance evidence; lists/entries always hide it).
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'private',
      slug TEXT UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      owner_user_id INTEGER,
      member_epoch INTEGER NOT NULL DEFAULT 1,
      dissolved_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id INTEGER NOT NULL REFERENCES groups(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      role TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL,
      muted_until INTEGER,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_gmembers_user ON group_members(user_id, group_id);
    CREATE TABLE IF NOT EXISTS group_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id),
      inviter_id INTEGER,
      invitee_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      decided_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_ginvites_invitee ON group_invites(invitee_id, status, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ginvites_pending ON group_invites(group_id, invitee_id) WHERE status = 'pending';
    -- user_id nullable: on real deletion after the cooling-off period it is set NULL to anonymize while keeping the row (F1 phase-2 final); the render layer shows "deleted user"
    CREATE TABLE IF NOT EXISTS group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id),
      user_id INTEGER,
      body TEXT NOT NULL DEFAULT '',
      deleted_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gmsgs_group ON group_messages(group_id, id);
    -- F26 reaction pills (T-72): the fixed emoji set is pinned server-side (groups.js REACTION_EMOJIS);
    -- one row at most per person per message per emoji (the primary key is the toggle policy).
    CREATE TABLE IF NOT EXISTS group_message_reactions (
      message_id INTEGER NOT NULL REFERENCES group_messages(id),
      user_id INTEGER NOT NULL,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );
    CREATE INDEX IF NOT EXISTS idx_gmrx_msg ON group_message_reactions(message_id);
    -- TG Mini App bridge (T-32): notification preferences (keyed by BotWork account id; read/written by the P5 page, consumed by the bot poller);
    -- the three switches default to all-on (no row = all on). tg_notified is the notification dedup ledger: keys look like int:<interruptId>
    -- or run:<sessionId>:<terminal key>; the same key is pushed to the same user at most once (design section 3.3 dedup policy).
    CREATE TABLE IF NOT EXISTS tg_prefs (
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      approval INTEGER NOT NULL DEFAULT 1,
      done INTEGER NOT NULL DEFAULT 1,
      failed INTEGER NOT NULL DEFAULT 1,
      lang TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tg_notified (
      user_id INTEGER NOT NULL REFERENCES users(id),
      key TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, key)
    );
    -- Community phase 3 (T-35): DM E2EE server surface (design section 4.4) — stores only public-key material and ciphertext mailboxes,
    -- with no conversation-relationship table: mailbox rows are the only relationship trace, disappearing on fetch/expiry.
    -- e2ee_identity: identity public keys are append-only and never rebindable (section 4.2 red line): user_id primary key + application-layer double check;
    -- identity_dh_pub is endorsed by a signature from the identity key (sig stored in the row; verified by both the directory and clients).
    CREATE TABLE IF NOT EXISTS e2ee_identity (
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      identity_pub BLOB NOT NULL,
      identity_dh_pub BLOB NOT NULL,
      identity_dh_sig BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS e2ee_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      device_pub BLOB NOT NULL,
      device_dh_pub BLOB NOT NULL,
      cert_sig BLOB NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_e2ee_devices_user ON e2ee_devices(user_id, revoked_at);
    -- Prekeys: kind=signed keeps one row per device (key_id rotation replaces the row); onetime rows are marked used_at when taken.
    CREATE TABLE IF NOT EXISTS e2ee_prekeys (
      user_id INTEGER NOT NULL REFERENCES users(id),
      device_id INTEGER NOT NULL REFERENCES e2ee_devices(id),
      kind TEXT NOT NULL,
      key_id INTEGER NOT NULL,
      pub BLOB NOT NULL,
      sig BLOB,
      used_at INTEGER,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (device_id, kind, key_id)
    );
    CREATE INDEX IF NOT EXISTS idx_e2ee_prekeys_fetch ON e2ee_prekeys(device_id, kind, used_at);
    -- Ciphertext mailbox: envelope is a client ciphertext package (the server never parses it); expired rows are deleted automatically at expires_at.
    CREATE TABLE IF NOT EXISTS e2ee_mailbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      to_user_id INTEGER NOT NULL REFERENCES users(id),
      to_device_id INTEGER NOT NULL REFERENCES e2ee_devices(id),
      from_user_id INTEGER NOT NULL REFERENCES users(id),
      envelope BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_e2ee_mailbox_to ON e2ee_mailbox(to_user_id, to_device_id, id);
    CREATE INDEX IF NOT EXISTS idx_e2ee_mailbox_exp ON e2ee_mailbox(expires_at);
    -- Enable invitations (design section 3.2: when the peer has not enabled E2EE, only an invitation notice is given; no plaintext downgrade):
    -- one row = one pending invitation; cleared automatically once the peer enables; not a conversation-relationship table.
    CREATE TABLE IF NOT EXISTS e2ee_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_user_id INTEGER NOT NULL REFERENCES users(id),
      to_user_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      UNIQUE (from_user_id, to_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_e2ee_invites_to ON e2ee_invites(to_user_id, id);
    -- Order-lookup brute-force guard (T-73 S-2): failure counts and lock expiry keyed by order number; rows are created only for orders
    -- that really exist (nonexistent order numbers create no row, so spraying cannot bloat the table); a successful verification deletes the row and resets the count.
    CREATE TABLE IF NOT EXISTS lookup_guards (
      order_no TEXT PRIMARY KEY,
      fails INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    -- Hosted agent gateway (T-108 batch 31): the gateway's own books. Framework bot/session
    -- records carry no owner field by design (batch 30), so ownership lives here: which framework
    -- bots and sessions belong to which site user, plus the per-user quota ledgers (runs per day,
    -- and lifetime uploaded bytes counted toward the per-user workspace cap).
    CREATE TABLE IF NOT EXISTS hosted_bots (
      user_id INTEGER NOT NULL,
      local_bot_id TEXT NOT NULL,
      fw_bot_id TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, local_bot_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_hosted_bots_fw ON hosted_bots (fw_bot_id);
    CREATE TABLE IF NOT EXISTS hosted_sessions (
      fw_session_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      fw_bot_id TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS hosted_usage (
      user_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      runs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );
    CREATE TABLE IF NOT EXISTS hosted_upload_ledger (
      user_id INTEGER PRIMARY KEY,
      bytes INTEGER NOT NULL DEFAULT 0
    );
    -- Account-level user API configuration (upgrade batch 2, 2026-11-18): ONE standing
    -- config per account ("我的 API" on the account page), shared by all of the user's
    -- bots. A row exists only while the config is enabled — removing it deletes the key
    -- with it and hosted runs fall back to the platform default. The key is stored only
    -- here (account side); read paths hand out a mask + last 4, never the full value.
    CREATE TABLE IF NOT EXISTS user_api_configs (
      user_id INTEGER NOT NULL,
      slot TEXT NOT NULL DEFAULT 'chat',
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      base_url TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, slot)
    );
    -- Model-slots batch1 (2026-12-19): per-slot dispatch counts (function
    -- slot + source slot), so slot usage is separable from chat usage
    -- without inventing token numbers the provider never reported here.
    CREATE TABLE IF NOT EXISTS slot_usage_daily (
      user_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      slot TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      dispatches INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day, slot, source)
    );
    -- Subscription & credits (2026-11-20, subscription build stage 1 + identity ruling): the
    -- sites backend is the single source of truth for plans and credit balances — the Telegram
    -- gateway reads/writes only through /internal/billing (src/billing-internal.js), never the
    -- tables directly. The entitlement subject is a TEXT key, not a users FK: 'u:<site user id>'
    -- for website accounts and 'tg:<telegram user id>' for Telegram-only identities, which hold
    -- a full independent subscription/ledger without any website account (binding is optional;
    -- on bind the TG subject merges into the site subject — see billing.js mergeSubjects and
    -- the subscriptions.merged_into tombstone).
    -- subscriptions: one row per subject (created lazily on first billing read); tier is the
    -- currently effective plan; period_* bound the paid 30-day cycle (NULL on the default tier);
    -- pending_tier is a bought downgrade waiting for the cycle end; anchor_at starts the 7-day
    -- credit-round clock (site subjects: the account's created_at; TG subjects: first sight);
    -- last_round_* anchor the idempotent round issuance.
    CREATE TABLE IF NOT EXISTS subscriptions (
      subject TEXT PRIMARY KEY,
      tier TEXT NOT NULL DEFAULT 'free',
      period_start INTEGER,
      period_end INTEGER,
      pending_tier TEXT,
      anchor_at INTEGER NOT NULL DEFAULT 0,
      merged_into TEXT,
      payg_enabled INTEGER NOT NULL DEFAULT 0,
      payg_owed_usd REAL NOT NULL DEFAULT 0,
      payg_multiplier REAL,
      last_round_key TEXT NOT NULL DEFAULT '',
      last_round_tier TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    -- credit_ledger: append-only; the balance is the SUM of credits over all rows (balance_after
    -- snapshots it per row). kind: grant (round issuance) / topup (in-round upgrade difference) /
    -- expire (round-end zeroing, no cross-round carry) / run_charge / payg_charge / adjust
    -- (incl. merge moves). idempotency_key is UNIQUE (NULLs allowed) so grants, topups, merges
    -- and run settlements land exactly once.
    CREATE TABLE IF NOT EXISTS credit_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      kind TEXT NOT NULL,
      credits REAL NOT NULL DEFAULT 0,
      balance_after REAL NOT NULL DEFAULT 0,
      round_key TEXT NOT NULL DEFAULT '',
      run_ref TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      band TEXT NOT NULL DEFAULT '',
      multiplier REAL,
      cost_usd REAL,
      payg_usd REAL,
      idempotency_key TEXT UNIQUE,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_credit_ledger_subject ON credit_ledger(subject, id);
    -- Daily platform-run counts across BOTH surfaces (hosted web + Telegram), the free tier's
    -- 20/day gate reads the sum over surfaces. Hosted admissions also keep writing hosted_usage
    -- (the pre-existing runs bar reads it); this table is the billing-side merged count.
    CREATE TABLE IF NOT EXISTS billing_runs_day (
      subject TEXT NOT NULL,
      day TEXT NOT NULL,
      surface TEXT NOT NULL DEFAULT '',
      runs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (subject, day, surface)
    );
    -- Subscription payment orders (separate from shop orders): Stars orders are claimed by the
    -- gateway's mark-paid call; chain orders are matched by (address, unique amount) + a user-
    -- submitted tx hash (UNIQUE, so one chain payment can never credit two orders) and confirmed
    -- in HQ. status: pending / claimed / confirmed / cancelled / expired.
    CREATE TABLE IF NOT EXISTS sub_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      subject TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'subscribe',
      tier TEXT NOT NULL DEFAULT '',
      amount_usd REAL NOT NULL DEFAULT 0,
      amount_stars INTEGER,
      channel TEXT NOT NULL DEFAULT 'stars',
      chain TEXT NOT NULL DEFAULT '',
      pay_address TEXT NOT NULL DEFAULT '',
      unique_amount_usd REAL,
      memo_code TEXT NOT NULL DEFAULT '',
      tx_hash TEXT UNIQUE,
      charge_id TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      confirmed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sub_orders_subject ON sub_orders(subject, id);
    CREATE INDEX IF NOT EXISTS idx_sub_orders_status ON sub_orders(status, id);
    -- Balance wallet (T-175 W1 ledger core, design conversational-wallet-design-2026-12-01):
    -- the user's real money, kept strictly apart from the credit ledger (granted quota).
    -- Closed wallet: top-up and own-consumption only — no transfers, no withdrawals.
    -- Amounts are INTEGER CENTS (USD), never floats; balances never expire. The engine is
    -- src/wallet.js — the only writer. wallet_accounts: one row per subject (same subject
    -- key as subscriptions/credit_ledger); status active / no_spend (frozen for spending,
    -- top-ups still land) / frozen (nothing moves); payg_autosettle is the pre-authorized
    -- pay-as-you-go debt settlement switch (default ON, consumed by W2); flagged marks an
    -- account needing HQ adjudication (e.g. a top-up reversal that could not be fully clawed
    -- back). wallet_ledger: append-only, balance = SUM(amount_cents) with a per-row
    -- balance_after_cents snapshot, idempotency_key UNIQUE so every money movement lands
    -- exactly once (same discipline as credit_ledger).
    CREATE TABLE IF NOT EXISTS wallet_accounts (
      subject TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'active',
      payg_autosettle INTEGER NOT NULL DEFAULT 1,
      flagged INTEGER NOT NULL DEFAULT 0,
      flag_note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      balance_after_cents INTEGER NOT NULL DEFAULT 0,
      ref_type TEXT NOT NULL DEFAULT '',
      ref_id TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      actor TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_subject ON wallet_ledger(subject, id);
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created ON wallet_ledger(created_at, id);
    -- Wallet standing rules (T-175 W3, design section 4.3): the #wallet
    -- delegate form registers RULES, never instant movements — a rule is
    -- created/revoked only through the deterministic confirmation card,
    -- and every firing leaves a trace (last_fired_at + the surface that
    -- showed it). kind 'low_balance': threshold_cents is the balance
    -- floor; the alert surfaces deterministically on the wallet faces
    -- (drawer / @wallet facts / wallet page) and re-arms once the
    -- balance recovers to the threshold. Auto-renew and monthly
    -- statement rules need a scheduler + push channel the site does
    -- not own (TG gateway side) and are NOT registered by this table's
    -- first consumer.
    CREATE TABLE IF NOT EXISTS wallet_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      kind TEXT NOT NULL,
      threshold_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      last_fired_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_rules_user ON wallet_rules(user_id, status);
    -- Points bucket (T-202, design points-pack-design-2026-12-03): the
    -- usage-meter unit sold as one-time points packs. Points are NOT
    -- money: non-transferable, non-withdrawable, never redeemable for
    -- cash, spendable ONLY on this platform's own services (payg,
    -- subscriptions, official plugins) — structurally incapable of
    -- buying store goods (src/shop.js never touches this book). A fully
    -- separate ledger from the cash wallet on purpose: 1 point = $0.01
    -- of own-service purchasing power, integer points, permanent. The
    -- engine is src/points.js — the only writer. Account/ledger shapes
    -- mirror the wallet's so the disciplines (append-only, idempotency
    -- keys, balance_after snapshots) carry over unchanged.
    CREATE TABLE IF NOT EXISTS points_accounts (
      subject TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'active',
      flagged INTEGER NOT NULL DEFAULT 0,
      flag_note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS points_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount_points INTEGER NOT NULL DEFAULT 0,
      balance_after_points INTEGER NOT NULL DEFAULT 0,
      ref_type TEXT NOT NULL DEFAULT '',
      ref_id TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      actor TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_points_ledger_subject ON points_ledger(subject, id);
    CREATE INDEX IF NOT EXISTS idx_points_ledger_created ON points_ledger(created_at, id);
    -- Key-pool health + per-entry usage (T-169 phase 1, design pool-priority-visibility-design-2026-12-01):
    -- the pool's order in the hostedModelKeys setting stays the ONLY priority truth; these
    -- tables carry what the order cannot: per-entry health (written ONLY by the settlement
    -- attribution consumer in src/pool-attribution.js and by HQ recover/edit actions) and
    -- per-entry usage aggregates for the HQ cards. pool_entry_health: state ok / cooldown /
    -- impaired; reason_class is a failure-class code (auth / quota / overloaded /
    -- provider-unreachable / upstream-error / unknown), never upstream raw text.
    -- pool_entry_usage_hourly keeps 8 days, pool_entry_usage_daily 90 days (cleanup in
    -- pool-attribution.js, driven by the server hourly sweep).
    CREATE TABLE IF NOT EXISTS pool_entry_health (
      entry_id TEXT PRIMARY KEY,
      state TEXT NOT NULL DEFAULT 'ok',
      reason_class TEXT NOT NULL DEFAULT '',
      consec_failures INTEGER NOT NULL DEFAULT 0,
      cooldown_until INTEGER NOT NULL DEFAULT 0,
      last_error_at INTEGER NOT NULL DEFAULT 0,
      last_call_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pool_entry_usage_hourly (
      entry_id TEXT NOT NULL,
      hour_bucket INTEGER NOT NULL,
      calls INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (entry_id, hour_bucket)
    );
    CREATE TABLE IF NOT EXISTS pool_entry_usage_daily (
      entry_id TEXT NOT NULL,
      day_bucket TEXT NOT NULL,
      calls INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (entry_id, day_bucket)
    );
    -- Plugin market directory (plugin market batch 1, design plugin-market-design-2026-11-21):
    -- one row per (plugin id, version) so several versions can coexist; the public market
    -- shows only review_status='published' rows (latest version per id). permissions and
    -- contributions are stored as the manifest's JSON, verbatim (publisher-native content).
    CREATE TABLE IF NOT EXISTS market_plugins (
      id TEXT NOT NULL,
      version TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'plugin',
      name TEXT NOT NULL DEFAULT '',
      publisher TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      model_description TEXT NOT NULL DEFAULT '',
      manifest_version INTEGER NOT NULL DEFAULT 1,
      host_range TEXT NOT NULL DEFAULT '',
      runtime_tier TEXT NOT NULL DEFAULT 'L1',
      license TEXT NOT NULL DEFAULT '',
      permissions TEXT NOT NULL DEFAULT '{}',
      contributions TEXT NOT NULL DEFAULT '{}',
      signer TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      review_status TEXT NOT NULL DEFAULT 'draft',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (id, version)
    );
    CREATE INDEX IF NOT EXISTS idx_market_plugins_status ON market_plugins(review_status, id);
    -- Web component links (approval cards on plugin.botswork.me/c/<token>): the row IS the
    -- link lifecycle — display data lives here server-side (never in the token), used_at is
    -- the single-use gate. The row records no decision outcome: the verdict's single source
    -- of truth stays in the framework's resume chain.
    CREATE TABLE IF NOT EXISTS component_links (
      jti TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'ap',
      uid TEXT NOT NULL DEFAULT '',
      interrupt_id TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL DEFAULT '',
      chat_id TEXT NOT NULL DEFAULT '',
      tool TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      effect TEXT NOT NULL DEFAULT '',
      tier TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT 'en',
      expires_at INTEGER NOT NULL DEFAULT 0,
      used_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  db.exec(`
    -- Linker hub (T-170 phase 1, design linker-hub-design-2026-12-01):
    -- account-level MCP connections the account's hosted bots may use.
    -- Connections belong to the ACCOUNT (user_id), never to one bot;
    -- per-bot reach is the enable set in user_mcp_bot_enable, per-tool
    -- owner rulings live in user_mcp_tool_prefs. The framework run
    -- contract (1.8.49, field mcpServers) is assembled from these three
    -- tables at run dispatch; credentials ride the run body only and
    -- are stored here ONLY as settings-envelope ciphertext (enc:v1:,
    -- src/settings.js) — never plaintext, never projected back out.
    -- id is the framework contract id (^[A-Za-z0-9][A-Za-z0-9_-]*$,
    -- <=64): it becomes the middle segment of every tool name
    -- (mcp.<id>.<tool>), so its shape is a safety boundary.
    -- last_status / last_error_class are the connection health book:
    -- written by the site-side connection test and by the run-finished
    -- health consumer (framework completion payload, whitelist classes
    -- unreachable|auth|protocol|refused|unknown). origin is 'custom'
    -- for owner-pasted endpoints (unverified badge) or the directory
    -- preset id the add flow started from (verified badge).
    CREATE TABLE IF NOT EXISTS user_mcp_connections (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      cred_enc TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'custom',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_status TEXT NOT NULL DEFAULT '',
      last_error_class TEXT NOT NULL DEFAULT '',
      last_tested_at INTEGER NOT NULL DEFAULT 0,
      tools_json TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_user_mcp_connections_user ON user_mcp_connections(user_id, created_at);
    -- Owner's per-tool ruling for one connection: state ask (default,
    -- approve every call) / always (standing allow — the framework
    -- only honours it together with risk_class='read') / off (the
    -- tool is never registered for the model). risk_class is the
    -- OWNER-DECLARED class (read|write|exec); the framework never
    -- derives it from server annotations.
    CREATE TABLE IF NOT EXISTS user_mcp_tool_prefs (
      connection_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'ask',
      risk_class TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (connection_id, tool_name)
    );
    -- Per-bot reach overrides: a connected MCP reaches every bot by
    -- default. A row with enabled=0 is an explicit opt-out for that
    -- bot; enabled=1 / no row both mean available (master switch on).
    CREATE TABLE IF NOT EXISTS user_mcp_bot_enable (
      connection_id TEXT NOT NULL,
      fw_bot_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (connection_id, fw_bot_id)
    );
    -- Per-assistant built-in tool opt-outs (tool-wiring slice 1,
    -- 2026-12-16): one row = the owner switched that built-in tool
    -- OFF for that assistant. Absence of a row IS the default-on
    -- state, so upgrades with no stored choices change nothing and
    -- re-enabling deletes the row. Keyed by account + framework
    -- bot id, mirroring user_mcp_bot_enable; tool_name is validated
    -- against the tool-centre catalog snapshot at write time
    -- (src/tool-prefs.js). Assembled into the run body as
    -- disabledTools / accountDisabledToolsByBot at dispatch.
    CREATE TABLE IF NOT EXISTS user_tool_bot_disable (
      user_id INTEGER NOT NULL,
      fw_bot_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, fw_bot_id, tool_name)
    );
  `);
  // Plugin market batch 2 (design plugin-market-batch2-design-2026-11-21): price/category/
  // bundle columns, the submissions pipeline table, paid entitlements, and the qrlink
  // plugin's own storage. addColumnIfMissing covers databases created by batch 1.
  addColumnIfMissing(db, 'slot_usage_daily', 'input_tokens', 'input_tokens INTEGER NOT NULL DEFAULT 0'); /* loopcont19 */
  addColumnIfMissing(db, 'slot_usage_daily', 'output_tokens', 'output_tokens INTEGER NOT NULL DEFAULT 0'); /* loopcont19 */
  addColumnIfMissing(db, 'market_plugins', 'price_cents', 'price_cents INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'market_plugins', 'category', `category TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'market_plugins', 'manifest_json', `manifest_json TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'market_plugins', 'signature_json', `signature_json TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'market_plugins', 'signature_verified', 'signature_verified INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'market_plugins', 'signer_fingerprint', `signer_fingerprint TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'plugin_id', `plugin_id TEXT NOT NULL DEFAULT ''`);
  // botpay P1 (Creem card channel, 2026-11-30): provider ids on the order,
  // plus the refund-rollback flag. refund_state '' = nothing to roll back;
  // 'rollback_pending' = a refund/dispute webhook event arrived (audit row
  // written at flag time); 'rolling_back' = the automatic rollback claimed
  // the order and is executing; 'rolled_back' = the entitlement reversal
  // completed (executeSubOrderRollback in sub-orders.js, golive batch
  // 2026-12-02 — the automatic rollback whose absence blocked live selling
  // in botpay-p1-testmode-report-2026-11-30).
  addColumnIfMissing(db, 'sub_orders', 'creem_checkout_id', `creem_checkout_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'creem_subscription_id', `creem_subscription_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'creem_customer_id', `creem_customer_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'creem_order_id', `creem_order_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'refund_state', `refund_state TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'refund_source', `refund_source TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'refund_event_id', `refund_event_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'refund_amount_usd', 'refund_amount_usd REAL');
  addColumnIfMissing(db, 'sub_orders', 'refund_flagged_at', 'refund_flagged_at INTEGER');
  addColumnIfMissing(db, 'sub_orders', 'refund_rolled_back_at', 'refund_rolled_back_at INTEGER');
  // botpay dual-track (Waffo + NOWPayments, 2026-11-30): provider ids for
  // the two added channels, same add-only discipline as the Creem columns.
  // Waffo: the checkout session id (create-session) and Waffo's own order
  // id (ORD_…, carried on every webhook event as data.orderId).
  // NOWPayments: the invoice id and the paying payment id (the IPN's
  // payment_id doubles as the order's charge id once landed).
  addColumnIfMissing(db, 'sub_orders', 'waffo_session_id', `waffo_session_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'waffo_order_id', `waffo_order_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'np_invoice_id', `np_invoice_id TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'sub_orders', 'np_payment_id', `np_payment_id TEXT NOT NULL DEFAULT ''`);
  db.exec(`
    -- Creem webhook event ledger: one row per DELIVERED event id; the
    -- UNIQUE event_id is the idempotency spine (a redelivery is a no-op),
    -- and the row doubles as the audit trail for what each event did.
    CREATE TABLE IF NOT EXISTS creem_webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL DEFAULT '',
      object_id TEXT NOT NULL DEFAULT '',
      order_no TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      received_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_creem_events_order ON creem_webhook_events(order_no, id);
    -- Waffo webhook event ledger: same idempotency spine as Creem's, but
    -- the unique key is the (eventType, eventId) pair Waffo's own docs
    -- prescribe — several event types reuse a bare entity id as eventId,
    -- so the type must ride in the key.
    CREATE TABLE IF NOT EXISTS waffo_webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL DEFAULT '',
      event_id TEXT NOT NULL DEFAULT '',
      object_id TEXT NOT NULL DEFAULT '',
      order_no TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      received_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_waffo_events_order ON waffo_webhook_events(order_no, id);
    -- NOWPayments IPN ledger: one row per (payment_id, payment_status)
    -- delivery — IPNs repeat and arrive out of order, so the pair is the
    -- unit of idempotency; the row doubles as the audit trail.
    CREATE TABLE IF NOT EXISTS nowpayments_ipn_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      payment_id TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT '',
      order_no TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      received_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_np_events_order ON nowpayments_ipn_events(order_no, id);
  `);
  // In-chat paid component (2026-11-21): 'pb' component_links rows carry
  // the plugin they sell; 'ap' rows keep it empty.
  addColumnIfMissing(db, 'component_links', 'plugin_id', `plugin_id TEXT NOT NULL DEFAULT ''`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS plugin_entitlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL DEFAULT '',
      plugin_id TEXT NOT NULL DEFAULT '',
      order_no TEXT UNIQUE,
      license_key TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL DEFAULT 0,
      revoked_at INTEGER,
      revoke_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_entitlements_subject ON plugin_entitlements(subject, plugin_id);
    CREATE INDEX IF NOT EXISTS idx_entitlements_key ON plugin_entitlements(license_key);
    -- Hosted plugin narrow gate, batch B (2026-11-22): the sites-side
    -- ledger of the point-install actions THIS gateway drove through
    -- the framework's hosted-ticket plugin face (install / uninstall /
    -- disable / enable, via src/plugin-hosted.js). The framework owns
    -- the install records and the ownership fold; this ledger is the
    -- market surface's own book for the "my bot plugins" list — one
    -- row per (user, bot, plugin) the user manages from the web, with
    -- the last driven state ('installed' | 'disabled'); uninstall
    -- deletes the row. Actions the assistant itself takes in a chat
    -- never pass through here and are not listed (the page says so).
    CREATE TABLE IF NOT EXISTS hosted_plugin_installs (
      user_id INTEGER NOT NULL,
      fw_bot_id TEXT NOT NULL DEFAULT '',
      plugin_id TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'installed',
      version TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, fw_bot_id, plugin_id)
    );
    -- One-shot fetch grants for paid bundles (batch B): when a signed-in
    -- owner starts a hosted point-install of a PAID plugin, the gateway
    -- records a grant; the framework's anonymous bundle fetch with
    -- ?entitled=1 is served only while a live grant exists for that
    -- plugin, and serving consumes it. 120-second life, single use —
    -- the window exists only while a legitimate entitled install is
    -- in flight, and the bundle the fetch returns additionally carries
    -- the signed entitlement assertion for the grant's bot.
    CREATE TABLE IF NOT EXISTS plugin_install_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plugin_id TEXT NOT NULL DEFAULT '',
      fw_bot_id TEXT NOT NULL DEFAULT '',
      user_id INTEGER NOT NULL DEFAULT 0,
      exp INTEGER NOT NULL DEFAULT 0,
      used_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_install_grants_plugin ON plugin_install_grants(plugin_id, exp);
    CREATE TABLE IF NOT EXISTS plugin_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plugin_id TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      bundle_json TEXT NOT NULL DEFAULT '',
      signer_pubkey_pem TEXT NOT NULL DEFAULT '',
      signer_fingerprint TEXT NOT NULL DEFAULT '',
      publisher_name TEXT NOT NULL DEFAULT '',
      contact TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_review',
      screening_json TEXT NOT NULL DEFAULT '',
      ai_status TEXT NOT NULL DEFAULT 'not_started',
      ai_opinion_json TEXT NOT NULL DEFAULT '',
      ai_model TEXT NOT NULL DEFAULT '',
      ai_at INTEGER,
      human_note TEXT NOT NULL DEFAULT '',
      market_row_version TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_submissions_user ON plugin_submissions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_submissions_plugin ON plugin_submissions(plugin_id, version);
    CREATE TABLE IF NOT EXISTS short_links (
      code TEXT PRIMARY KEY,
      target TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      hits INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS qr_cache (
      hash TEXT PRIMARY KEY,
      content TEXT NOT NULL DEFAULT '',
      png BLOB,
      created_at INTEGER NOT NULL DEFAULT 0
    );
  `);
}

export function ensureCoreDdl2(db) {
  // Incremental users columns (smooth upgrade for old skeleton databases; applies to new databases too)
  // Session server-side expiry (2026-12-13 audit): existing rows get a
  // full 30-day grace window from migration time, never an instant logout.
  addColumnIfMissing(db, 'sessions', 'expires_at', 'expires_at INTEGER');
  // loopfix8 HQ TOTP guard: last accepted counter (anti-replay) +
  // per-admin failure count / lock deadline.
  addColumnIfMissing(db, 'hq_admins', 'totp_last_counter', 'totp_last_counter INTEGER');
  addColumnIfMissing(db, 'hq_admins', 'totp_fail_count', 'totp_fail_count INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'hq_admins', 'totp_locked_until', 'totp_locked_until INTEGER NOT NULL DEFAULT 0');
}

export function ensureCoreDdl3(db) {
  addColumnIfMissing(db, 'users', 'status', `status TEXT NOT NULL DEFAULT 'active'`);
  /* loopcont29: slot usage carries real token counts (chat settle),
     not dispatch counts only — old rows read 0 until new settles. */
  addColumnIfMissing(db, 'slot_usage_daily', 'input_tokens', 'input_tokens INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'slot_usage_daily', 'output_tokens', 'output_tokens INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'deletion_requested_at', 'deletion_requested_at INTEGER');
  addColumnIfMissing(db, 'users', 'train_consent', 'train_consent INTEGER NOT NULL DEFAULT 0');
  // Peer-delegation phase 1 (2026-11-29): the account-level budget for
  // one bot-to-bot delegation chain, in credits (design Q5: default
  // 25, owner-configurable 1–200). NULL = the default applies. Group
  // chains keep their own per-group column (bw_groups.chain_budget_credits).
  addColumnIfMissing(db, 'users', 'chain_budget_credits', 'chain_budget_credits INTEGER');
}

export function ensureCoreDdl4(db) {
  // Incremental orders columns (Buff async fulfillment): upstream batch_id and per-row status detail JSON
  addColumnIfMissing(db, 'orders', 'upstream_batch_id', 'upstream_batch_id TEXT');
  addColumnIfMissing(db, 'orders', 'fulfill_detail', `fulfill_detail TEXT NOT NULL DEFAULT ''`);
  // Incremental shop columns (multi-upstream batch, T-117 design sections 2.2/2.4/3.2/3.5): price_mode marks formula-priced
  // ('auto') vs hand-priced ('manual') products; warranty_snapshot freezes the product's warranty_info at order time so a
  // later product edit or delisting never rewrites a sold order's warranty; upstream_provider / upstream_cost record the
  // source that actually fulfilled and its converted cost; fulfill_claimed_at is the fulfillment claim lock.
  addColumnIfMissing(db, 'products', 'price_mode', `price_mode TEXT NOT NULL DEFAULT 'manual'`);
  addColumnIfMissing(db, 'product_source_map', 'cost_native', 'cost_native REAL');
  addColumnIfMissing(db, 'orders', 'warranty_snapshot', 'warranty_snapshot TEXT');
  addColumnIfMissing(db, 'orders', 'upstream_provider', 'upstream_provider TEXT');
  addColumnIfMissing(db, 'orders', 'upstream_cost', 'upstream_cost REAL');
  addColumnIfMissing(db, 'orders', 'fulfill_claimed_at', 'fulfill_claimed_at INTEGER');
  // Incremental orders columns (store-bot Stars payment, 2026-11-19): the payment facts a Telegram Stars
  // successful_payment lands on the order via POST /internal/shop/orders/mark-paid — channel ('stars'),
  // the Telegram payment charge id (idempotency key + refund/after-sale locator) and the Stars amount
  // actually paid (reconciliation). All nullable: web/HQ manual-confirm orders keep them NULL forever.
  addColumnIfMissing(db, 'orders', 'pay_channel', 'pay_channel TEXT');
  addColumnIfMissing(db, 'orders', 'pay_charge_id', 'pay_charge_id TEXT');
  addColumnIfMissing(db, 'orders', 'pay_amount_stars', 'pay_amount_stars INTEGER');
  // loopcont2: miniapp cart merged checkout — orders created in one
  // cart checkout share a cart_group (BWCRT…); one payment (balance /
  // Waffo card / Stars) lands on the whole group. NULL = single order.
  addColumnIfMissing(db, 'orders', 'cart_group', 'cart_group TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_cart_group ON orders(cart_group)');
  // loopcont20: /buy client idempotency key (sha256 of buyer+key,
  // never the raw key). NULL = keyless caller, semantics unchanged;
  // the partial unique index is the race backstop for two
  // concurrent retries of one purchase intent.
  addColumnIfMissing(db, 'orders', 'buy_idem', 'buy_idem TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_buy_idem ON orders(buy_idem) WHERE buy_idem IS NOT NULL');

  // Incremental products columns (T-117 design section 1.1): upstream_provider namespaces upstream_id (both upstreams use bare
  // numeric ids and would collide); upstream_name is the internal upstream-name snapshot (never shown on the user surface);
  // category is our own shelf classification key (shop.js SHOP_CATEGORIES); image_path our own product image (empty = logo fallback);
  // warranty_info is the upstream structured warranty snapshot (JSON); stock_cache/stock_synced_at are display-only stock cache
  // (fulfillment always re-checks live stock; the cache is never a fulfillment basis).
  addColumnIfMissing(db, 'products', 'upstream_provider', 'upstream_provider TEXT');
  addColumnIfMissing(db, 'products', 'upstream_name', 'upstream_name TEXT');
  // Upstream native category snapshot (owner native-content ruling 2026-11-19): the catalog's own category text,
  // verbatim (Bunny carries one, Shopbot has no category field at all). Kept apart from `category` on purpose:
  // the shelf category is our closed key set (chips + dictionary names), free upstream text must never land in it.
  addColumnIfMissing(db, 'products', 'upstream_category', `upstream_category TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'products', 'category', `category TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'products', 'image_path', `image_path TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'products', 'warranty_info', 'warranty_info TEXT');
  addColumnIfMissing(db, 'products', 'stock_cache', 'stock_cache INTEGER');
  addColumnIfMissing(db, 'products', 'stock_synced_at', 'stock_synced_at INTEGER');
  // T-218: set when a catalog sync finds the product's primary upstream item gone from the
  // provider's current catalog — the sync auto-delists the row (status off, stock cache
  // zeroed) and stamps this so HQ can tell "delisted upstream" apart from a genuine sell-out
  // or a manual toggle. Cleared by the next sync that sees the item again (which also flips
  // the row back on): the shelf is a full mirror of the upstream catalogs.
  addColumnIfMissing(db, 'products', 'upstream_missing_at', 'upstream_missing_at INTEGER');
  // Product-copy translation provenance (shop i18n batch, 2026-11-24): origin marks who wrote a product_i18n row
  // ('human' = HQ editor / import & pull seeds of the original text; 'ai' = machine translation written by
  // src/shop-i18n-ai.js). src_hash snapshots the sha256 of the source copy (products.name + description) an AI
  // row was translated from — a later source edit makes the row stale by hash comparison, never by name alone.
  addColumnIfMissing(db, 'product_i18n', 'origin', `origin TEXT NOT NULL DEFAULT 'human'`);
  addColumnIfMissing(db, 'product_i18n', 'src_hash', `src_hash TEXT NOT NULL DEFAULT ''`);
}

export function ensureCoreDdl5(db) {
  // The unique index guards the provider namespace going forward; a legacy database carrying duplicate bindings
  // (the pre-T-117 import path had no uniqueness check) must not take the whole site down at boot — log and continue.
  try {
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_products_provider_upstream ON products(upstream_provider, upstream_id) WHERE upstream_id IS NOT NULL`);
  } catch (e) {
    console.error('products provider/upstream unique index skipped:', e.message);
  }
}

export function ensureCoreDdl6(db) {
  // Incremental tg_prefs column (T-32): notification language (this site's language code, mapped from the bot's language_code)
  addColumnIfMissing(db, 'tg_prefs', 'lang', `lang TEXT NOT NULL DEFAULT ''`);
  // —— External connections base (A2A+MCP P0, design a2a-mcp-design-2026-11-27 §2/§6) ——
  // bot_ref: the public, unguessable reference for a hosted bot (128-bit random, owner
  // rotatable — rotation invalidates old Cards/links). Internal bot ids never leave
  // the server; every external surface addresses bots by bot_ref only.
}

export function ensureCoreDdl7(db) {
  addColumnIfMissing(db, 'hosted_bots', 'bot_ref', 'bot_ref TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_hosted_bots_ref ON hosted_bots (bot_ref) WHERE bot_ref IS NOT NULL');
  // Billing seam fields (design §2.3): written on every settlement row from this batch
  // on; payer defaults to the run's own subject, adapter is 'credits' (the only
  // implementation until the owner settles the payment question), external_ref stays
  // NULL until an external settlement adapter exists. Historical rows keep payer NULL
  // (= the subject itself) and adapter 'credits' by default.
  addColumnIfMissing(db, 'credit_ledger', 'payer', 'payer TEXT');
  addColumnIfMissing(db, 'credit_ledger', 'adapter', `adapter TEXT NOT NULL DEFAULT 'credits'`);
  addColumnIfMissing(db, 'credit_ledger', 'external_ref', 'external_ref TEXT');
  db.exec(`
    -- OAuth 2.1 authorization server (design §2.1): the site account system doubles as
    -- the AS. Clients arrive by CIMD (client_id is an HTTPS metadata URL), DCR, or HQ
    -- pre-registration; all three land in one table. Tokens are opaque; only SHA-256
    -- hashes are stored (256-bit random secrets need no slow hash).
    CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      client_type TEXT NOT NULL DEFAULT 'public',
      secret_hash TEXT,
      redirect_uris TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'manual',
      meta_fetched_at INTEGER NOT NULL DEFAULT 0,
      banned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0,
      last_used_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS oauth_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      redirect_uri TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT '',
      code_challenge TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL DEFAULT 0,
      used_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      token_hash TEXT PRIMARY KEY,
      refresh_hash TEXT UNIQUE,
      family_id TEXT NOT NULL DEFAULT '',
      client_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT '',
      aud TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      ua TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL DEFAULT 0,
      refresh_expires_at INTEGER NOT NULL DEFAULT 0,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_subject ON oauth_tokens (subject, revoked);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_client ON oauth_tokens (client_id, revoked);
    -- Spent refresh tokens: rotation makes every refresh single-use; a re-presented
    -- spent token is a theft signal and revokes the whole family (design §2.1).
    CREATE TABLE IF NOT EXISTS oauth_refresh_spent (
      refresh_hash TEXT PRIMARY KEY,
      family_id TEXT NOT NULL DEFAULT '',
      spent_at INTEGER NOT NULL DEFAULT 0
    );
    -- External run book (design §6.3): one row per run admitted through the external
    -- faces. The public run id is issued HERE (opaque, 'run_' + 128-bit random); the
    -- framework's own run id stays inside the trust boundary and is never exposed.
    -- payer/adapter/external_ref are the §2.3 seam fields on the admission record.
    CREATE TABLE IF NOT EXISTS ext_runs (
      run_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      user_id INTEGER NOT NULL DEFAULT 0,
      client_id TEXT NOT NULL DEFAULT '',
      surface TEXT NOT NULL DEFAULT 'mcp',
      bot_ref TEXT NOT NULL DEFAULT '',
      fw_bot_id TEXT NOT NULL DEFAULT '',
      fw_session_id TEXT NOT NULL DEFAULT '',
      fw_run_id TEXT NOT NULL DEFAULT '',
      payer TEXT NOT NULL DEFAULT '',
      adapter TEXT NOT NULL DEFAULT 'credits',
      external_ref TEXT,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ext_runs_subject ON ext_runs (subject, created_at);
    -- External session lineages: one framework session per (subject, client, bot),
    -- so an external client's conversation never mixes with the web/TG sessions.
    CREATE TABLE IF NOT EXISTS ext_sessions (
      subject TEXT NOT NULL,
      client_id TEXT NOT NULL DEFAULT '',
      bot_ref TEXT NOT NULL DEFAULT '',
      fw_session_id TEXT NOT NULL DEFAULT '',
      fw_bot_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      last_used_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (subject, client_id, bot_ref)
    );
    -- Admission idempotency (design §7-2): client Idempotency-Key -> issued run id,
    -- kept 24h. The fallback (subject, client, bot, task hash, 5 min) lives in code.
    CREATE TABLE IF NOT EXISTS ext_idempotency (
      key_hash TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      run_id TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  // The audience a code was issued for (RFC 8707 resource), carried into the token.
  addColumnIfMissing(db, 'oauth_codes', 'aud', `aud TEXT NOT NULL DEFAULT ''`);
  // —— MCP phase 2A (design a2a-mcp-phase2-design-2026-11-27 §二/§三/§五/§六) ——
  // ext_runs grows the record kinds and the chain/attribution stamps: kind
  // separates whole-task runs ('run') from light one-round asks ('ask') and
  // direct model questions ('ask_model') in the ONE id space (R6); the chain
  // stamps land at admission (initiating hop) and identify every hop for the
  // per-hop billing rule (§5.1) and the future BotPay settlement (§6.2).
  // ask_model has no framework session: its terminal outcome is stored on the
  // row itself (state_override/result_text/result_usage) and the shared
  // projection reads it back verbatim.
  addColumnIfMissing(db, 'ext_runs', 'kind', `kind TEXT NOT NULL DEFAULT 'run'`);
  addColumnIfMissing(db, 'ext_runs', 'chain_id', 'chain_id TEXT');
  addColumnIfMissing(db, 'ext_runs', 'on_behalf_of', 'on_behalf_of TEXT');
  addColumnIfMissing(db, 'ext_runs', 'consuming_agent', 'consuming_agent TEXT');
  addColumnIfMissing(db, 'ext_runs', 'depth', 'depth INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'ext_runs', 'task_hash', 'task_hash TEXT');
  addColumnIfMissing(db, 'ext_runs', 'state_override', 'state_override TEXT');
  addColumnIfMissing(db, 'ext_runs', 'result_text', 'result_text TEXT');
  addColumnIfMissing(db, 'ext_runs', 'result_usage', 'result_usage TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_ext_runs_chain ON ext_runs (chain_id, created_at)');
  // Ask lineages: one framework session per (subject, client, bot) DEDICATED
  // to asks, separate from the run lineage — a long or parked delegate run
  // can never block asks on the framework session, and ask turns accumulate
  // their own recent context (§3.1/§十一-2).
  db.exec(`
    CREATE TABLE IF NOT EXISTS ext_ask_sessions (
      subject TEXT NOT NULL,
      client_id TEXT NOT NULL DEFAULT '',
      bot_ref TEXT NOT NULL DEFAULT '',
      fw_session_id TEXT NOT NULL DEFAULT '',
      fw_bot_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      last_used_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (subject, client_id, bot_ref)
    );
  `);
  // —— MCP phase 2B (design §4.2/§4.5/§10.5): the external workspace ——
  // One file sandbox per (subject, client_id): the files an external AI
  // app keeps through its Bot Work connection. Paths are VIRTUAL keys —
  // they never name a filesystem path (see the workspace service in
  // hosted.js) — and the sandbox is shared with NOTHING else: not the
  // website file pages, not agent workspaces, not other clients of the
  // same account. Content rides in the row; size is its UTF-8 byte count,
  // which is what the quotas (§4.2: 10 MB per file, 50 MB per sandbox,
  // both cfg-tunable) are summed over.
  db.exec(`
    CREATE TABLE IF NOT EXISTS ext_workspace_files (
      subject TEXT NOT NULL,
      client_id TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (subject, client_id, path)
    );
  `);
  // —— A2A public face (MCP phase-2 P2): task→subject binding book ——
  // The framework's A2A face authorizes a single internal bearer, so
  // its task store cannot tell one external caller from another — task
  // OWNERSHIP lives here. One row per task admitted through the sites
  // A2A bridge: the framework task id, the calling subject that owns
  // it, the chain attribution stamps (§6.2, consuming channel 'a2a' —
  // the row's surface column; the stamps never ride the A2A wire) and
  // the settlement state. GetTask/CancelTask/ListTasks consult this
  // table BEFORE the framework is asked, so another subject's task id
  // is the same-shape not-found as a missing one. Settlement is
  // settle-on-read: a terminal task view carrying model usage settles
  // through billing.settleRun under runRef = task id (its idempotency
  // key makes a second settle a no-op); `settled` marks the row
  // accounted either way (a zero-usage terminal writes no ledger row,
  // only the ext_hop_free audit line — M12 per-hop rule).
  db.exec(`
    CREATE TABLE IF NOT EXISTS ext_a2a_tasks (
      task_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      user_id INTEGER NOT NULL DEFAULT 0,
      client_id TEXT NOT NULL DEFAULT '',
      bot_ref TEXT NOT NULL DEFAULT '',
      fw_bot_id TEXT NOT NULL DEFAULT '',
      chain_id TEXT NOT NULL DEFAULT '',
      on_behalf_of TEXT NOT NULL DEFAULT '',
      consuming_agent TEXT NOT NULL DEFAULT '',
      task_hash TEXT NOT NULL DEFAULT '',
      surface TEXT NOT NULL DEFAULT 'a2a',
      state TEXT NOT NULL DEFAULT '',
      settled INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      platform_model TEXT NOT NULL DEFAULT '',
      verdict_mode TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ext_a2a_tasks_subject ON ext_a2a_tasks (subject, created_at);
    CREATE INDEX IF NOT EXISTS idx_ext_a2a_tasks_chain ON ext_a2a_tasks (chain_id, created_at);
  `);
  // A2A inbound access tier (inbound-open batch, 2026-11-28): WHO may
  // submit tasks to this bot over the A2A face, set by the bot's owner
  // (bot settings page → hosted /bots/a2a-access). Three modes:
  // 'owner-only' (the default — the pre-batch fence, unchanged),
  // 'any-account' (any Bot Work account holding an A2A token), and
  // 'allowlist' (only the subjects / OAuth client ids in a2a_allowlist,
  // a JSON array of strings). This is the TASKING gate; public card
  // discoverability stays on the separate operator list
  // (cfg.extA2aAgents) — the two never stand in for each other.
  addColumnIfMissing(db, 'hosted_bots', 'a2a_access', `a2a_access TEXT NOT NULL DEFAULT 'owner-only'`);
  addColumnIfMissing(db, 'hosted_bots', 'a2a_allowlist', `a2a_allowlist TEXT NOT NULL DEFAULT '[]'`);
  // Model-band preference (model-switch batch, 2026-11-28): the owner's
  // standing per-bot band pick from the composer model button
  // (huil/scode/ucode; NULL = follow the framework profile default).
  // It is a STANDING preference, not a per-run explicit pick: at run
  // admission an out-of-tier preference clamps DOWN to the account's
  // maxBand instead of answering model_locked (the T-129 ruling — a
  // downgraded account must never dead-end on a stale preference).
  addColumnIfMissing(db, 'hosted_bots', 'band_pref', 'band_pref TEXT');
  // Thinking-effort preference (T-231 B2, 2026-12-09): the owner's
  // standing per-bot effort pick from the model sheet
  // (light/medium/high; NULL = auto, i.e. no effort field rides the
  // run and the vendor default rules — byte-identical to before).
  // Read at run admission and forwarded as the framework run body's
  // `effort`; never tier-gated (effort is depth, not a band).
  addColumnIfMissing(db, 'hosted_bots', 'effort_pref', 'effort_pref TEXT');
  // simfix2 rename/delete (2026-12-19): sites book is the soft-delete
  // and rename-overlay truth. display_name overlays the framework bot
  // name in list faces (framework profile writes are denied to hosted
  // tickets, so the book carries the owner's rename); deleted_at is a
  // soft delete — rows, sessions and the framework bot stay for
  // restore, every live face filters it out. Same pair for sessions:
  // title_override overlays the framework summary/title in list faces.
  addColumnIfMissing(db, 'hosted_bots', 'display_name', 'display_name TEXT');
  addColumnIfMissing(db, 'hosted_bots', 'deleted_at', 'deleted_at INTEGER');
  addColumnIfMissing(db, 'hosted_sessions', 'title_override', 'title_override TEXT');
  addColumnIfMissing(db, 'hosted_sessions', 'deleted_at', 'deleted_at INTEGER');
  // BW group (BW 群 P1, 2026-11-28; design: bw-group-design-2026-11-28):
  // the account-private multi-agent orchestration room. A SEPARATE
  // table family from the community groups/group_members/group_messages
  // above — those key members to human users; bw_ members key to AGENTS
  // (bot_refs), the owner row is system-fixed (role='owner', status
  // always 'active', every write path refuses to touch it), and the
  // message flow is an orchestration ledger (task cards + results hung
  // on chain ids), not a chat transcript. One group per account is a
  // hard constraint (UNIQUE on owner_user_id). Task truth stays in the
  // existing run books (ext_runs / framework runs); bw_group_messages
  // only hangs presentation state (state_cache) on chain_id + run_ref.
  db.exec(`
    CREATE TABLE IF NOT EXISTS bw_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT 'BW 群',
      commander_member_id INTEGER,
      rules_text TEXT NOT NULL DEFAULT '',
      rules_version INTEGER NOT NULL DEFAULT 0,
      summary_text TEXT NOT NULL DEFAULT '',
      summary_version INTEGER NOT NULL DEFAULT 0,
      duty_default_enabled INTEGER NOT NULL DEFAULT 1,
      chain_budget_credits INTEGER,
      created_at INTEGER NOT NULL DEFAULT 0,
      dissolved_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS bw_group_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      member_kind TEXT NOT NULL,
      member_ref TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      joined_at INTEGER NOT NULL DEFAULT 0,
      left_at INTEGER,
      UNIQUE (group_id, member_kind, member_ref)
    );
    CREATE INDEX IF NOT EXISTS idx_bw_group_members_group ON bw_group_members (group_id, status);
    CREATE TABLE IF NOT EXISTS bw_group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      sender_kind TEXT NOT NULL,
      sender_ref TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      rich_json TEXT,
      meta_json TEXT,
      parent_message_id INTEGER,
      chain_id TEXT,
      run_ref TEXT,
      state_cache TEXT,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_bw_group_messages_group ON bw_group_messages (group_id, id);
  `);
  // Standing delegation grants (T-166 phase 1; initiation-gate
  // tier 3, ruled 2026-11-28): the owner pre-authorizes an ordered
  // bot pair (from → to, to = '*' for any sibling) so delegations
  // on that pair skip the delegation card. This table is the ONLY
  // store; every hosted run carries a snapshot of the user's rows
  // in its payload (delegationGrants) and the framework's gate
  // checks the pair against that snapshot — revoke here takes
  // effect on the next run, never mid-chain. External (ext_) targets
  // can never be a to_bot_id: the gate refuses tier 3 for them by
  // construction, and the write endpoint rejects them up front too.
  db.exec(`
    CREATE TABLE IF NOT EXISTS delegation_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      from_bot_id TEXT NOT NULL,
      to_bot_id TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, from_bot_id, to_bot_id)
    );
    CREATE INDEX IF NOT EXISTS idx_delegation_grants_user ON delegation_grants (user_id);
    -- Chat share snapshots (T-231 B7, 2026-12-09): read-only conversation
    -- snapshots behind signed short tokens (src/chat-share.js). Payload is
    -- the server-built whitelist projection (role/text/ts), never raw
    -- client HTML. revoked_at 0 = live.
    CREATE TABLE IF NOT EXISTS chat_shares (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      bot_name TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'chat',
      payload TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL DEFAULT 0,
      revoked_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_chat_shares_user ON chat_shares (user_id, created_at);
  `);
  // Settlement rows redundantly carry the chain attribution (§6.3): HQ
  // reconciles per chain by reading the ledger alone, and the chain budget
  // bucket (§3.4) is a SUM over these rows. Web/TG rows keep them NULL.
  // Per-group chain budget override (user ruling 2026-11-28 20:01:
  // the 25-credit group chain cap is an owner-editable group setting,
  // NULL = deployment default). Added after the CREATE TABLE so dev
  // databases born earlier in this batch pick it up too.
  addColumnIfMissing(db, 'bw_groups', 'chain_budget_credits', 'chain_budget_credits INTEGER');
  addColumnIfMissing(db, 'credit_ledger', 'chain_id', 'chain_id TEXT');
  addColumnIfMissing(db, 'credit_ledger', 'consuming_agent', 'consuming_agent TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_credit_ledger_chain ON credit_ledger (chain_id)');
}
