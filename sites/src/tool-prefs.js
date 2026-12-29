// Per-assistant built-in tool switches (tool-wiring slice 1,
// 2026-12-16): storage + run-dispatch assembly for the tool centre.
//
// Semantics (mirrors user_mcp_bot_enable, the MCP precedent):
// - Default ON. A row in user_tool_bot_disable is an explicit
//   opt-out for ONE assistant (fw_bot_id) of ONE account; absence
//   of a row means the tool is issued as before. Upgrades with no
//   stored choices therefore change nothing, and re-enabling
//   deletes the row instead of storing an "on" state that could
//   drift from the default.
// - Scope is per assistant only in this slice: no account master
//   switch, no session layer, no presets. Other assistants of the
//   same account are unaffected by construction (every read is
//   keyed by fw_bot_id).
// - Only catalog tools can be switched. Unknown names are refused
//   at write time (invalid_tool) so a typo can never become a
//   stored no-op the owner believes is in force. Loop-synthetic
//   meta tools are not in the catalog; tool_task is in the catalog
//   but the loop also injects it synthetically, so it is locked
//   (tool_locked) until that injection can honour a disable —
//   a switch that does nothing is worse than no switch.
// - Dispatch assembly filters stored rows to catalog-known,
//   unlocked names: if a later catalog drops a tool, its stale row
//   degrades to a no-op instead of failing runs. The framework
//   re-validates shape and refuses loudly on malformed lists.
import { TOOL_CATALOG } from './tool-catalog.js';

export const LOCKED_TOOL_NAMES = ['tool_task'];

const CATALOG_NAMES = new Set(TOOL_CATALOG.map((t) => t.name));
const LOCKED = new Set(LOCKED_TOOL_NAMES);

function fail(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function assertOwnedBot(db, userId, fwBotId) {
  if (typeof fwBotId !== 'string' || !fwBotId) throw fail('invalid_bot');
  /* loop126: a soft-deleted assistant takes no switch writes
     (the route's botMapping already refuses it; the leaf agrees). */
  const bot = db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND fw_bot_id = ? AND deleted_at IS NULL')
    .get(userId, fwBotId);
  if (!bot) throw fail('invalid_bot'); // not-owned === not-found, gateway discipline
}

/* loop126: stale rows (tools since dropped from the catalog) sort
   ahead of live names and crowded real opt-outs past the LIMIT —
   the switch read on while the owner had turned it off. Filter to
   catalog names in SQL; the list is then catalog-bounded. */
const CATALOG_PLACEHOLDERS = [...CATALOG_NAMES].map(() => '?').join(',');

/** Disabled built-in tool names for one assistant, sorted. */
export function listDisabledTools(db, userId, fwBotId) {
  return db.prepare(
    `SELECT tool_name FROM user_tool_bot_disable WHERE user_id = ? AND fw_bot_id = ? AND tool_name IN (${CATALOG_PLACEHOLDERS}) ORDER BY tool_name ASC LIMIT 500`, /* loopnight28 */
  ).all(userId, fwBotId, ...CATALOG_NAMES).map((r) => r.tool_name);
}

/**
 * Switch one built-in tool on/off for one assistant. Off inserts
 * the opt-out row; on deletes it (absence is the default). Returns
 * the assistant's full disabled list after the change.
 */
export function setToolEnabled(db, userId, fwBotId, toolName, enabled) {
  assertOwnedBot(db, userId, fwBotId);
  if (typeof toolName !== 'string' || !CATALOG_NAMES.has(toolName)) throw fail('invalid_tool');
  if (LOCKED.has(toolName)) throw fail('tool_locked');
  if (enabled) {
    db.prepare('DELETE FROM user_tool_bot_disable WHERE user_id = ? AND fw_bot_id = ? AND tool_name = ?')
      .run(userId, fwBotId, toolName);
  } else {
    db.prepare(`INSERT INTO user_tool_bot_disable (user_id, fw_bot_id, tool_name, created_at)
      VALUES (?,?,?,?) ON CONFLICT(user_id, fw_bot_id, tool_name) DO NOTHING`)
      .run(userId, fwBotId, toolName, Date.now());
  }
  /* loop134: return the dispatchable set — stale/locked rows in
     the payload made clients paint off-state the run never sees. */
  return dispatchable(listDisabledTools(db, userId, fwBotId));
}

/** Tool-centre read model for one assistant (UI slice consumes this). */
export function toolPrefsPayload(db, userId, fwBotId) {
  assertOwnedBot(db, userId, fwBotId);
  return {
    ok: true,
    disabled: dispatchable(listDisabledTools(db, userId, fwBotId)), /* loop134 */
    locked: [...LOCKED_TOOL_NAMES],
  };
}

function dispatchable(names) {
  return names.filter((name) => CATALOG_NAMES.has(name) && !LOCKED.has(name));
}

/**
 * Run-body disabledTools for this assistant, or undefined when
 * nothing is off (absence is the framework's all-on state, never
 * an empty claim). A bookkeeping failure must never kill a run —
 * callers use the Safe wrapper, same as MCP assembly; the tool
 * centre remains where the owner sees and fixes switch state.
 */
export function assembleDisabledTools(db, userId, fwBotId) {
  const names = dispatchable(listDisabledTools(db, userId, fwBotId));
  return names.length ? names : undefined;
}

export function assembleDisabledToolsSafe(db, userId, fwBotId) {
  try { return assembleDisabledTools(db, userId, fwBotId); } catch { return undefined; }
}

/**
 * Run-body accountDisabledToolsByBot: every assistant of the
 * account that has anything switched off, keyed by fw_bot_id, so
 * delegation hops honour the TARGET assistant's switches.
 * Undefined when no assistant has any opt-out.
 */
export function disabledToolsByBot(db, userId) {
  /* loop126: 5000 rows silently truncated at ~32 fully-off
     assistants (catalog-bounded per bot, stale rows filtered in
     SQL as above); later bots' switches dropped from delegation. */
  const rows = db.prepare(
    `SELECT fw_bot_id, tool_name FROM user_tool_bot_disable WHERE user_id = ? AND tool_name IN (${CATALOG_PLACEHOLDERS}) ORDER BY fw_bot_id ASC, tool_name ASC LIMIT 50000`, /* loopnight31 */
  ).all(userId, ...CATALOG_NAMES);
  /* loopnight28: a bot id of '__proto__'/'constructor' made
     (byBot[id] ||= []) return the prototype — push threw, the Safe
     wrapper swallowed it, and EVERY tool switch silently dropped. */
  const byBot = new Map();
  for (const row of rows) {
    if (!CATALOG_NAMES.has(row.tool_name) || LOCKED.has(row.tool_name)) continue;
    if (!byBot.has(row.fw_bot_id)) byBot.set(row.fw_bot_id, []);
    byBot.get(row.fw_bot_id).push(row.tool_name);
  }
  return byBot.size ? Object.fromEntries(byBot) : undefined;
}

export function disabledToolsByBotSafe(db, userId) {
  try { return disabledToolsByBot(db, userId); } catch { return undefined; }
}
