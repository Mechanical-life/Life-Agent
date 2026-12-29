// decouple D13 (2026-12-24, prepared, not yet deployed): data
// half of db.js openDb, verbatim -- every seed/backfill/
// migration openDb ran, in db-core-schema.js DDL-part order
// (db.js openDb is the sequence truth). Imports only
// official-plugins.js (the seed catalogue). No new data
// migration in D13: each segment keeps its original
// idempotency -- seeds INSERT OR IGNORE, backfills are
// WHERE-guarded no-ops once applied, migrateWelcomeColumn's
// UPDATE runs only inside its column-add branch (never
// re-clobbers a pending account), migrateUserApiConfigSlots
// probes the slot column and rebuilds in one transaction
// (rollback = pre-batch DB backup, per its own comment).
// Rolling D13 back therefore needs no data rollback: the
// same statements run from db.js again, all no-ops.
import { OFFICIAL_PLUGINS, officialRowFields } from './official-plugins.js';

export function seedCoreCatalog(db) {
  // Plugin market seed (batch 2): the six official plugins replace the batch-1 example
  // stock (the example rows are no longer seeded; a production database keeps whatever
  // rows it already has — removing them there is a deployment-batch action). Official
  // rows are published with their manifest attached but UNSIGNED: the signing script
  // (scripts/sign-official-plugins.mjs) fills signature_json/signature_verified, and the
  // bundle endpoint refuses unsigned rows (503 not_signed) until then.
  const seedPlugin = db.prepare(`INSERT OR IGNORE INTO market_plugins
    (id, version, kind, name, publisher, description, model_description, manifest_version, host_range, runtime_tier, license, permissions, contributions, signer, source_url, review_status, price_cents, category, manifest_json, created_at, updated_at)
    VALUES (?, ?, 'plugin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'published', ?, ?, ?, ?, ?)`);
  const seedNow = Date.now();
  for (const entry of OFFICIAL_PLUGINS) {
    const f = officialRowFields(entry);
    seedPlugin.run(f.id, f.version, f.name, f.publisher, f.description, f.model_description,
      f.manifest_version, f.host_range, f.runtime_tier, f.license, f.permissions,
      f.contributions, f.signer, f.price_cents, f.category, f.manifest_json, seedNow, seedNow);
  }
  // Official preset public groups (design section 3.1: General Hall / Framework Development / Node Operations / Skill Workshop; display names come from
  // the i18n community.groupNames dictionary and are not stored; owner NULL = platform-owned)
  const seedGroup = db.prepare(`INSERT OR IGNORE INTO groups (kind, slug, name, owner_user_id, created_at) VALUES ('official', ?, '', NULL, ?)`);
  for (const slug of ['lobby', 'framework', 'ops', 'workshop']) seedGroup.run(slug, Date.now());
  // Forum boards (official preset four boards, design section 2; display names come from the i18n community.boards dictionary and are not stored)
  const seedBoard = db.prepare('INSERT OR IGNORE INTO forum_boards (slug, sort) VALUES (?,?)');
  seedBoard.run('discussion', 1);
  seedBoard.run('help', 2);
  seedBoard.run('share', 3);
  seedBoard.run('showcase', 4);
}

export function backfillSessionExpiry(db) {
  db.prepare('UPDATE sessions SET expires_at = ? WHERE expires_at IS NULL').run(Date.now() + 30 * 24 * 3600 * 1000);
}

export function migrateWelcomeColumn(db) {
  // Welcome hybrid batch (2026-11-25): account-level "welcome flow done"
  // marker. NULL = the account still owes the first-run welcome (in-chat
  // swipe intro + welcome card). The column is added exactly once; in the
  // same breath every PRE-EXISTING account is backfilled as done (they
  // predate the feature and must never be ambushed by it — "old accounts
  // never trigger"), while accounts created afterwards default to NULL
  // and get the welcome on their first chat-face visit. Backfill value =
  // the account's own created_at (a truthful "settled before it existed"
  // stamp); the UPDATE is part of the one-time column-add branch, so it
  // can never re-run and clobber a genuinely pending new account.
  {
    const ucols = db.prepare('PRAGMA table_info(users)').all().map(r => r.name);
    if (!ucols.includes('welcome_done_at')) {
      db.exec('ALTER TABLE users ADD COLUMN welcome_done_at INTEGER');
      db.exec('UPDATE users SET welcome_done_at = created_at WHERE welcome_done_at IS NULL');
    }
  }
}

export function backfillProductProvider(db) {
  // Backfill: every pre-T-117 api product came from the one existing upstream (TunVN)
  db.exec(`UPDATE products SET upstream_provider = 'tunvn' WHERE source = 'api' AND (upstream_provider IS NULL OR upstream_provider = '')`);
}

export function backfillProductSourceMap(db) {
  // Backfill the source map for pre-existing api products: the products mirror columns are their primary source.
  // The USDT snapshot is only derivable here for USDT/USD-denominated costs; VND costs stay NULL (unknown) until
  // the product is re-bound from a catalog fetch that carries the live usdt_vnd rate.
  db.exec(`INSERT OR IGNORE INTO product_source_map (product_id, provider, upstream_id, upstream_name, role, cost_snapshot, cost_native, cost_currency, created_at, updated_at)
    SELECT id, upstream_provider, upstream_id, upstream_name, 'primary',
      CASE WHEN cost_currency IN ('USDT', 'USD') THEN cost_price ELSE NULL END, cost_price, cost_currency, created_at, updated_at
    FROM products WHERE source = 'api' AND upstream_id IS NOT NULL AND upstream_provider IS NOT NULL`);
}

export function migrateUserApiConfigSlots(db) {
  // Model-slots batch1 (2026-12-19): user_api_configs gains a slot
  // dimension. The old table is one row per account (PK user_id); the
  // new one is one row per (account, function slot) with every legacy
  // row landing in slot 'chat', so the standing chat credential reads
  // exactly as before. Rebuild runs in one transaction; rollback is
  // the pre-batch DB backup, or rebuilding back keeping slot='chat'
  // rows only (aux slot rows would be dropped — export them first if
  // a rollback ever needs them). Idempotent: slot column present =
  // already migrated, never re-runs.
  {
    const uacCols = db.prepare('PRAGMA table_info(user_api_configs)').all().map(r => r.name);
    if (uacCols.length && !uacCols.includes('slot')) {
      db.exec('BEGIN IMMEDIATE'); /* loopnight23 */
      try {
        db.exec(`CREATE TABLE user_api_configs_slots (
          user_id INTEGER NOT NULL,
          slot TEXT NOT NULL DEFAULT 'chat',
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          base_url TEXT NOT NULL DEFAULT '',
          api_key TEXT NOT NULL,
          updated_at INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, slot)
        )`);
        db.exec(`INSERT INTO user_api_configs_slots (user_id, slot, provider, model, base_url, api_key, updated_at)
          SELECT user_id, 'chat', provider, model, base_url, api_key, updated_at FROM user_api_configs`);
        db.exec('DROP TABLE user_api_configs');
        db.exec('ALTER TABLE user_api_configs_slots RENAME TO user_api_configs');
        db.exec('COMMIT');
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw e;
      }
    }
  }
}
