// Account database: node:sqlite. One account set and one database for the whole BotWork line (auth/chat/bute/help/shop share it),
// a separate account universe from egame.dev, never connected. Finalized rebuild 2026-11-11: default database data/botswork.db;
// the old data/auth.db is retired — no migration, no reads, left in place.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
// decouple D13: core DDL lives in db-core-schema.js (zero-import
// leaf), seed/backfill/migration data in db-core-data.js;
// openDb below is the exact original interleaved sequence.
import { ensureCoreDdl1, ensureCoreDdl2, ensureCoreDdl3, ensureCoreDdl4, ensureCoreDdl5, ensureCoreDdl6, ensureCoreDdl7 } from './db-core-schema.js';
import { seedCoreCatalog, backfillSessionExpiry, migrateWelcomeColumn, backfillProductProvider, backfillProductSourceMap, migrateUserApiConfigSlots } from './db-core-data.js';

export function openDb(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  // T-125: WAL journal + busy timeout. Several processes share this file (sites, HQ,
  // gateways); WAL lets readers proceed alongside the single writer, and brief lock
  // contention waits up to 5s instead of failing with SQLITE_BUSY. (On ':memory:'
  // the journal pragma is a harmless no-op.)
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  /* loopnight23: without journal_size_limit the WAL file never
     shrinks back after a checkpoint (prod: 4.1MB WAL beside a 4.9MB
     DB); cap it so checkpoints return the space. */
  db.exec('PRAGMA journal_size_limit = 8388608;');
  ensureCoreDdl1(db);
  seedCoreCatalog(db);
  ensureCoreDdl2(db);
  backfillSessionExpiry(db);
  ensureCoreDdl3(db);
  migrateWelcomeColumn(db);
  ensureCoreDdl4(db);
  backfillProductProvider(db);
  ensureCoreDdl5(db);
  backfillProductSourceMap(db);
  ensureCoreDdl6(db);
  migrateUserApiConfigSlots(db);
  ensureCoreDdl7(db);
  return db;
}

// Group-owner succession (phase-2 final, design section 11.3 F1 group row): when the owner leaves (leaving the group / account deletion), ownership passes to
// the earliest-joined current member in the group (joined_at ascending, ties by user_id ascending), member_epoch +1;
// if no members remain, the group dissolves (dissolved_at set, row kept as governance evidence). The owner's member row must already be deleted before calling.
// Official groups have owner NULL and never go through succession. Returns 'transferred' | 'dissolved' | 'noop'.
export function groupOwnerSuccession(db, groupId, now = Date.now()) {
  const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!g || g.dissolved_at || g.owner_user_id == null) return 'noop';
  const next = db.prepare('SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at ASC, user_id ASC LIMIT 1').get(groupId);
  if (next) {
    /* loopnight115: successor may be muted; an owner cannot be
       unmuted (muteMember refuses the owner), so clear it here. */
    db.prepare("UPDATE group_members SET role = 'owner', muted_until = NULL WHERE group_id = ? AND user_id = ?").run(groupId, next.user_id);
    db.prepare('UPDATE groups SET owner_user_id = ?, member_epoch = member_epoch + 1 WHERE id = ?').run(next.user_id, groupId);
    return 'transferred';
  }
  db.prepare('UPDATE groups SET owner_user_id = NULL, dissolved_at = ?, member_epoch = member_epoch + 1 WHERE id = ?').run(now, groupId);
  return 'dissolved';
}

// Real deletion after the account-deletion cooling-off period (7 days).
// loopnight19: the cascade used to cover only the tables that existed
// when it was written — BYOK keys (user_api_configs), MCP credentials
// (user_mcp_connections.cred_enc), live chat-share payloads, bots/
// sessions, ext workspace content, spaces/households, goals/feed
// profile, sign-in tickets and more survived "real deletion", and a
// crash mid-cascade left a half-deleted account. Now: one transaction
// per account, every user-keyed table handled (lazy tables guarded by
// existence), team surfaces (household/org/community group) pass to
// the earliest remaining member instead of dying with the owner.
// Deliberately kept: orders (anonymized — financial record, guest
// lookup still works), wallet/points ledgers + accounts (money books;
// retention is a policy decision, not a cascade bug), audit logs
// (governance evidence), forum/feedback/reports (anonymized as before),
// published plugin submissions (public attribution; contact scrubbed).
export const DELETION_COOLING_MS = 7 * 24 * 3600 * 1000;
function purgeTableOk(db, name) {
  try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name); } catch { return false; }
}
function purgeDel(db, table, where, ...args) {
  if (!purgeTableOk(db, table)) return 0;
  return Number(db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(...args).changes);
}
function purgeOneAccount(db, user, now) {
  const uid = user.id;
  const subj = `u:${uid}`;
  // Credentials + identity first: nothing may authenticate as them again.
  for (const t of ['sessions', 'device_sightings', 'identities', 'tg_prefs', 'tg_notified',
    'app_tokens', 'app_magic_tokens', 'app_oauth_codes', 'app_login_tickets', 'qr_login_tickets']) {
    purgeDel(db, t, 'user_id = ?', uid);
  }
  if (user.email) {
    purgeDel(db, 'email_codes', 'email = ?', user.email);
    purgeDel(db, 'pending_flows', 'email = ?', user.email);
    purgeDel(db, 'code_send_log', 'email = ?', user.email);
  }
  purgeDel(db, 'download_links', 'uid = ?', String(uid));
  purgeDel(db, 'component_links', 'uid = ?', String(uid));
  // Secrets the account entrusted to us: BYOK keys + MCP credentials
  // (child prefs first, keyed by connection id).
  if (purgeTableOk(db, 'user_mcp_connections')) {
    purgeDel(db, 'user_mcp_tool_prefs', 'connection_id IN (SELECT id FROM user_mcp_connections WHERE user_id = ?)', uid);
    purgeDel(db, 'user_mcp_bot_enable', 'connection_id IN (SELECT id FROM user_mcp_connections WHERE user_id = ?)', uid);
  }
  for (const t of ['user_api_configs', 'user_mcp_connections', 'user_tool_bot_disable', 'delegation_grants']) {
    purgeDel(db, t, 'user_id = ?', uid);
  }
  // Subscription / external-connection books (TG-only subjects untouched).
  for (const t of ['subscriptions', 'credit_ledger', 'billing_runs_day', 'sub_orders',
    'oauth_tokens', 'oauth_codes', 'plugin_entitlements',
    'ext_a2a_tasks', 'ext_ask_sessions', 'ext_idempotency', 'ext_runs', 'ext_sessions', 'ext_workspace_files']) {
    purgeDel(db, t, 'subject = ?', subj);
  }
  purgeDel(db, 'ext_a2a_tasks', 'user_id = ?', uid);
  purgeDel(db, 'ext_runs', 'user_id = ?', uid);
  // Personal content + product state.
  for (const t of ['chat_shares', 'hosted_bots', 'hosted_sessions', 'hosted_usage', 'hosted_upload_ledger',
    'slot_usage_daily', 'hosted_plugin_installs', 'plugin_install_grants', 'wallet_rules',
    'bw_ext_apps', 'bw_ext_app_actions', 'bw_ext_app_audit', 'bw_feed_prefs', 'bw_feed_profile',
    'bw_goals', 'bw_notifications', 'bw_user_prefs', 'phase45_flows',
    'p69_artifacts', 'p69_devices', 'p69_dispatch', 'group_message_reactions']) {
    purgeDel(db, t, 'user_id = ?', uid);
  }
  purgeDel(db, 'p69_channel_posts', 'owner_user_id = ?', uid);
  purgeDel(db, 'p69_tg_chats', 'owner_user_id = ?', uid);
  // Plugin submissions: unpublished work dies; published rows stay as
  // public attribution with the private contact scrubbed.
  if (purgeTableOk(db, 'plugin_submissions')) {
    db.prepare("DELETE FROM plugin_submissions WHERE user_id = ? AND status != 'published'").run(uid);
    db.prepare("UPDATE plugin_submissions SET user_id = 0, contact = '' WHERE user_id = ?").run(uid);
  }
  // Orders stay as anonymized financial records.
  if (purgeTableOk(db, 'orders')) db.prepare('UPDATE orders SET user_id = NULL WHERE user_id = ?').run(uid);
  // Community surface (T-35): handle retired, posts/replies anonymized.
  if (purgeTableOk(db, 'feedback')) db.prepare('UPDATE feedback SET user_id = NULL WHERE user_id = ?').run(uid);
  const prof = purgeTableOk(db, 'community_profiles')
    ? db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(uid) : null;
  if (prof) db.prepare('INSERT OR IGNORE INTO community_handles_retired (handle, retired_at) VALUES (?,?)').run(prof.handle, now);
  purgeDel(db, 'community_profiles', 'user_id = ?', uid);
  if (purgeTableOk(db, 'forum_posts')) db.prepare('UPDATE forum_posts SET user_id = NULL WHERE user_id = ?').run(uid);
  if (purgeTableOk(db, 'forum_replies')) db.prepare('UPDATE forum_replies SET user_id = NULL WHERE user_id = ?').run(uid);
  purgeDel(db, 'forum_mentions', 'user_id = ?', uid);
  purgeDel(db, 'announcement_reads', 'user_id = ?', uid);
  if (purgeTableOk(db, 'community_reports')) db.prepare('UPDATE community_reports SET reporter_id = NULL WHERE reporter_id = ?').run(uid);
  // Community groups: succession to earliest remaining member.
  const ownedGroups = purgeTableOk(db, 'groups')
    ? db.prepare('SELECT id FROM groups WHERE owner_user_id = ? AND dissolved_at IS NULL').all(uid) : [];
  purgeDel(db, 'group_members', 'user_id = ?', uid);
  purgeDel(db, 'group_invites', 'inviter_id = ? OR invitee_id = ?', uid, uid);
  if (purgeTableOk(db, 'group_messages')) db.prepare('UPDATE group_messages SET user_id = NULL WHERE user_id = ?').run(uid);
  for (const g of ownedGroups) groupOwnerSuccession(db, g.id, now);
  // E2EE: both sides, child tables before the identity row.
  purgeDel(db, 'e2ee_mailbox', 'to_user_id = ? OR from_user_id = ?', uid, uid);
  purgeDel(db, 'e2ee_prekeys', 'user_id = ?', uid);
  purgeDel(db, 'e2ee_devices', 'user_id = ?', uid);
  purgeDel(db, 'e2ee_identity', 'user_id = ?', uid);
  purgeDel(db, 'e2ee_invites', 'from_user_id = ? OR to_user_id = ?', uid, uid);
  // BW group (personal agent group): messages/members/group die together.
  if (purgeTableOk(db, 'bw_groups')) {
    const bg = db.prepare('SELECT id FROM bw_groups WHERE owner_user_id = ?').get(uid);
    if (bg) {
      purgeDel(db, 'bw_group_messages', 'group_id = ?', bg.id);
      purgeDel(db, 'bw_group_members', 'group_id = ?', bg.id);
      purgeDel(db, 'bw_groups', 'id = ?', bg.id);
    }
  }
  // Household + spaces: transfer to the earliest member who does not
  // already own a household (owner is UNIQUE); if every member owns
  // one, spaces move into the earliest member's household; if the
  // owner was alone, household and spaces are deleted with them.
  if (purgeTableOk(db, 'bw_households')) {
    const hh = db.prepare('SELECT id FROM bw_households WHERE owner_user_id = ?').get(uid);
    if (hh) {
      const members = purgeTableOk(db, 'bw_household_members')
        ? db.prepare('SELECT user_id FROM bw_household_members WHERE household_id = ? AND user_id != ? ORDER BY created_at ASC, user_id ASC').all(hh.id, uid) : [];
      const heir = members.find((m) => !db.prepare('SELECT 1 FROM bw_households WHERE owner_user_id = ?').get(m.user_id));
      if (heir) {
        db.prepare('UPDATE bw_households SET owner_user_id = ?, updated_at = ? WHERE id = ?').run(heir.user_id, now, hh.id);
        db.prepare("UPDATE bw_household_members SET role = 'owner' WHERE household_id = ? AND user_id = ?").run(hh.id, heir.user_id);
      } else if (members.length) {
        const target = db.prepare('SELECT id FROM bw_households WHERE owner_user_id = ?').get(members[0].user_id);
        if (target && purgeTableOk(db, 'bw_spaces')) {
          db.prepare('UPDATE bw_spaces SET household_id = ? WHERE household_id = ?').run(target.id, hh.id);
        }
        purgeDel(db, 'bw_household_members', 'household_id = ?', hh.id);
        purgeDel(db, 'bw_households', 'id = ?', hh.id);
      } else {
        if (purgeTableOk(db, 'bw_spaces')) {
          purgeDel(db, 'bw_space_data', 'space_id IN (SELECT id FROM bw_spaces WHERE household_id = ?)', hh.id);
          purgeDel(db, 'bw_space_versions', 'space_id IN (SELECT id FROM bw_spaces WHERE household_id = ?)', hh.id);
          purgeDel(db, 'bw_spaces', 'household_id = ?', hh.id);
        }
        purgeDel(db, 'bw_household_members', 'household_id = ?', hh.id);
        purgeDel(db, 'bw_households', 'id = ?', hh.id);
      }
    }
  }
  purgeDel(db, 'bw_household_members', 'user_id = ?', uid);
  purgeDel(db, 'bw_invites', 'invitee_user_id = ? OR proposed_by = ? OR invited_by = ?', uid, uid, uid);
  // Orgs: transfer to earliest remaining member, else delete.
  if (purgeTableOk(db, 'p69_orgs')) {
    const orgs = db.prepare('SELECT id FROM p69_orgs WHERE owner_user_id = ?').all(uid);
    for (const org of orgs) {
      const next = purgeTableOk(db, 'p69_org_members')
        ? db.prepare('SELECT user_id FROM p69_org_members WHERE org_id = ? AND user_id != ? ORDER BY created_at ASC, user_id ASC LIMIT 1').get(org.id, uid) : null;
      if (next) {
        db.prepare('UPDATE p69_orgs SET owner_user_id = ?, updated_at = ? WHERE id = ?').run(next.user_id, now, org.id);
        db.prepare("UPDATE p69_org_members SET role = 'owner' WHERE org_id = ? AND user_id = ?").run(org.id, next.user_id);
      } else {
        purgeDel(db, 'p69_org_members', 'org_id = ?', org.id);
        purgeDel(db, 'p69_orgs', 'id = ?', org.id);
      }
    }
  }
  purgeDel(db, 'p69_org_members', 'user_id = ?', uid);
  db.prepare('DELETE FROM users WHERE id = ?').run(uid);
}
export function purgeExpiredDeletions(db, now = Date.now()) {
  const cutoff = now - DELETION_COOLING_MS;
  const rows = db.prepare('SELECT id, email FROM users WHERE deletion_requested_at IS NOT NULL AND deletion_requested_at <= ?').all(cutoff);
  let purged = 0;
  for (const r of rows) {
    // One transaction per account: a failure leaves that account
    // whole for the next sweep instead of half-deleted, and never
    // blocks the accounts behind it.
    const ownTx = !db.isTransaction;
    try {
      if (ownTx) db.exec('BEGIN IMMEDIATE');
      purgeOneAccount(db, r, now);
      if (ownTx) db.exec('COMMIT');
      purged++;
    } catch (e) {
      if (ownTx) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } }
      console.error('[botswork-sites] account purge failed, will retry next sweep', r.id, e);
    }
  }
  return purged;
}

// loopnight19: expired credential rows were never swept — abandoned
// pending flows kept their payload (a register payload carries the
// password hash), email-code HMACs, magic/OAuth/QR tickets and
// component-link summaries accumulated forever. Rows dead for over
// 24h are deleted (same grace the QR/quick-login sweeps already
// used); live rows are untouched. User-visible history surfaces
// (download links, chat shares) and forensic logs (code_send_log,
// audit_log) keep their own retention policy — not swept here.
export function purgeExpiredCredentials(db, now = Date.now()) {
  const cutoff = now - 24 * 3600 * 1000;
  let n = 0;
  for (const t of ['email_codes', 'pending_flows', 'app_magic_tokens', 'app_login_tickets',
    'app_oauth_codes', 'qr_login_tickets', 'oauth_codes', 'component_links', 'human_challenges']) {
    n += purgeDel(db, t, 'expires_at > 0 AND expires_at < ?', cutoff);
  }
  n += purgeDel(db, 'sessions', 'expires_at IS NOT NULL AND expires_at < ?', cutoff);
  return n;
}
export function audit(db, actor, action, detail = '') {
  /* loopnight30: actor/action were unbounded and detail could carry
     raw CR/LF — a login attempt with a crafted 64KB "email" parked
     it in audit_log verbatim and could forge extra log lines in
     every export. One bounded single line per field. */
  const line = (v, n) => String(v ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').slice(0, n);
  db.prepare('INSERT INTO audit_log (actor, action, detail, created_at) VALUES (?,?,?,?)')
    .run(line(actor, 200), line(action, 100), line(detail, 300), Date.now());
}
