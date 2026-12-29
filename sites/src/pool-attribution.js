import { sanitizeMarathonBlock } from './marathon.js';

// Key-pool attribution consumption (T-169 phase 1, design
// pool-priority-visibility-design-2026-12-01 §3.5/§4): the site-side home of
// per-entry health and per-entry usage for the platform key pool.
//
// Data flow: the framework reports, on the run-completion payload, WHICH
// chain entry served (servedEntryId: 'primary' | 'site-N' |
// 'platform-fallback'), the model it served (servedModel) and why the head
// failed (fallbackReason, a failure-class code). The site maps the chain
// position back to its own pool entry ids (the group IT dispatched — the
// framework never learns pool entry ids). This module is the ONLY writer of
// pool_entry_health (besides HQ recover/edit clears) and of the
// pool_entry_usage_* aggregates.
//
// CONTRACT NOTE (F1): framework 1.8.46's completion payload (RunUsage) does
// NOT yet carry servedEntryId/servedModel/fallbackReason — servedBy is an
// internal field there. Until the framework exposes them on the completion
// payload, recordPoolAttribution is a no-op in production (it applies only
// when the fields are present); group dispatch, health-aware filtering and
// the HQ surfaces are live regardless. The consumer is fully unit-tested
// with synthetic payloads so F1 lights it up with zero site changes.

export const POOL_HEALTH_STATES = ['ok', 'cooldown', 'impaired'];
const TRANSIENT_BASE_MIN = 10;
const TRANSIENT_CAP_MIN = 60;
export const POOL_FAILOVER_CONSEC_THRESHOLD = 3;

// Cooldown ladder (design §3.4): 10 -> 30 -> 60 minutes, capped.
export function poolCooldownMs(consecFailures) {
  /* loopnight33: NaN/Infinity consec poisoned cooldown_until (NaN never
     expires, Infinity parks the entry forever). */
  const n = Number.isFinite(Number(consecFailures)) ? Math.max(0, Math.floor(Number(consecFailures))) : 0;
  const steps = Math.max(0, n - POOL_FAILOVER_CONSEC_THRESHOLD);
  const minutes = Math.min(TRANSIENT_CAP_MIN, TRANSIENT_BASE_MIN * Math.pow(3, steps));
  return minutes * 60 * 1000;
}

export function loadPoolHealth(db) {
  const rows = db.prepare('SELECT * FROM pool_entry_health').all();
  return new Map(rows.map((r) => [r.entry_id, r]));
}

function upsertHealth(db, entryId, patch, now) {
  const cur = db.prepare('SELECT * FROM pool_entry_health WHERE entry_id = ?').get(entryId) || {
    entry_id: entryId, state: 'ok', reason_class: '', consec_failures: 0,
    cooldown_until: 0, last_error_at: 0, last_call_at: 0, updated_at: 0,
  };
  const next = { ...cur, ...patch, entry_id: entryId, updated_at: now };
  db.prepare(`INSERT INTO pool_entry_health (entry_id, state, reason_class, consec_failures, cooldown_until, last_error_at, last_call_at, updated_at)
    VALUES (@entry_id, @state, @reason_class, @consec_failures, @cooldown_until, @last_error_at, @last_call_at, @updated_at)
    ON CONFLICT(entry_id) DO UPDATE SET state = @state, reason_class = @reason_class,
      consec_failures = @consec_failures, cooldown_until = @cooldown_until,
      last_error_at = @last_error_at, last_call_at = @last_call_at, updated_at = @updated_at`)
    .run(next);
  return next;
}

// HQ recover button + any HQ edit-save of the entry (design §3.4: auth/quota
// impairments clear by hand or by saving the entry — e.g. after a key swap).
export function clearPoolEntryHealth(db, entryId, now = Date.now()) {
  db.prepare('DELETE FROM pool_entry_health WHERE entry_id = ?').run(entryId);
}

// Entry deleted in HQ: its health + usage rows die with it.
export function deletePoolEntryStats(db, entryId) {
  db.prepare('DELETE FROM pool_entry_health WHERE entry_id = ?').run(entryId);
  db.prepare('DELETE FROM pool_entry_usage_hourly WHERE entry_id = ?').run(entryId);
  db.prepare('DELETE FROM pool_entry_usage_daily WHERE entry_id = ?').run(entryId);
}

function hourBucketOf(now) { return Math.floor(now / 3600000); }
function dayBucketOf(now) { return new Date(now).toISOString().slice(0, 10); }

/* loopnight33: usage numbers came straight off the framework payload —
   negative/Infinity/NaN tokens or cost poisoned the hourly/daily
   aggregates permanently (HQ windows then lie forever). Clamp every
   booked number to a finite non-negative range. */
const bookNum = (v, cap) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(cap, n) : 0;
};
function bumpUsage(db, entryId, now, { calls = 0, failures = 0, inputTokens = 0, outputTokens = 0, totalTokens = 0, costUsd = 0 }) {
  calls = bookNum(calls, 1000); failures = bookNum(failures, 1000);
  inputTokens = bookNum(inputTokens, 1e9); outputTokens = bookNum(outputTokens, 1e9);
  totalTokens = bookNum(totalTokens, 2e9); costUsd = bookNum(costUsd, 1e6);
  db.prepare(`INSERT INTO pool_entry_usage_hourly (entry_id, hour_bucket, calls, input_tokens, output_tokens, total_tokens, cost_usd, failures)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(entry_id, hour_bucket) DO UPDATE SET
      calls = calls + excluded.calls, input_tokens = input_tokens + excluded.input_tokens,
      output_tokens = output_tokens + excluded.output_tokens, total_tokens = total_tokens + excluded.total_tokens,
      cost_usd = cost_usd + excluded.cost_usd, failures = failures + excluded.failures`)
    .run(entryId, hourBucketOf(now), calls, inputTokens, outputTokens, totalTokens, costUsd, failures);
  db.prepare(`INSERT INTO pool_entry_usage_daily (entry_id, day_bucket, calls, input_tokens, output_tokens, total_tokens, cost_usd, failures)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(entry_id, day_bucket) DO UPDATE SET
      calls = calls + excluded.calls, input_tokens = input_tokens + excluded.input_tokens,
      output_tokens = output_tokens + excluded.output_tokens, total_tokens = total_tokens + excluded.total_tokens,
      cost_usd = cost_usd + excluded.cost_usd, failures = failures + excluded.failures`)
    .run(entryId, dayBucketOf(now), calls, inputTokens, outputTokens, totalTokens, costUsd, failures);
}

// Map a chain position id to a group index: 'primary' -> 0, 'site-N' -> N,
// 'platform-fallback' -> -1 (the framework's own DeepSeek backstop served).
export function servedIndexOf(servedEntryId) {
  if (servedEntryId === 'platform-fallback') return -1;
  if (servedEntryId === 'primary') return 0;
  /* loopnight33: canonical spelling only — site-01 aliased site-1, and a
     30-digit index lost integer precision before the entryIds check. */
  const m = /^site-(0|[1-9]\d{0,5})$/.exec(String(servedEntryId || ''));
  if (m) return Number(m[1]);
  return null;
}

// The failure class that decides a skipped entry's fate (design §3.4):
// auth/quota impair (manual recovery), everything else is transient
// (cooldown ladder). The prior-error HTTP status, when the payload carries
// it, outranks the coarse failure class (402 is quota even when the class
// only says upstream-error).
export function failureClassOf(usage) {
  const status = Number(usage?.servedPriorStatus) || 0;
  if (status === 402) return 'quota';
  if (status === 401 || status === 403) return 'auth';
  const reason = String(usage?.fallbackReason || '');
  if (reason === 'auth') return 'auth';
  if (['overloaded', 'provider-unreachable', 'upstream-error', 'unknown'].includes(reason)) return reason;
  return '';
}

function noteEntryFailure(db, entryId, cls, now) {
  bumpUsage(db, entryId, now, { failures: 1 });
  const cur = db.prepare('SELECT * FROM pool_entry_health WHERE entry_id = ?').get(entryId);
  if (cls === 'auth' || cls === 'quota') {
    upsertHealth(db, entryId, {
      state: 'impaired', reason_class: cls, last_error_at: now,
      cooldown_until: 0, consec_failures: cur ? Number(cur.consec_failures) : 0,
    }, now);
    return 'impaired';
  }
  const consec = (cur ? Number(cur.consec_failures) : 0) + 1;
  const patch = { consec_failures: consec, reason_class: cls || (cur?.reason_class || ''), last_error_at: now };
  if (consec >= POOL_FAILOVER_CONSEC_THRESHOLD) {
    patch.state = 'cooldown';
    patch.cooldown_until = now + poolCooldownMs(consec);
  }
  upsertHealth(db, entryId, patch, now);
  return patch.state === 'cooldown' ? 'cooldown' : 'ticked';
}

function noteEntryServed(db, entryId, usage, now) {
  bumpUsage(db, entryId, now, {
    calls: 1,
    inputTokens: Number(usage?.inputTokens) || 0,
    outputTokens: Number(usage?.outputTokens) || 0,
    totalTokens: Number(usage?.totalTokens) || ((Number(usage?.inputTokens) || 0) + (Number(usage?.outputTokens) || 0)),
    costUsd: Number(usage?.costUsd) || 0,
  });
  upsertHealth(db, entryId, {
    state: 'ok', reason_class: '', consec_failures: 0, cooldown_until: 0, last_call_at: now,
  }, now);
}

// Consume one settled pool run's attribution. `entryIds` is the group the
// site dispatched for that run (position = chain position). Returns a small
// summary (used by tests and the settlement audit trail); { applied:false }
// when the payload carries no attribution (pre-F1 framework) — the books
// then stay exactly as the legacy single-pick path left them.
export function recordPoolAttribution(db, { entryIds, usage } = {}, now = Date.now()) {
  if (!Array.isArray(entryIds) || !entryIds.length || !usage || typeof usage !== 'object') {
    return { applied: false, reason: 'no_group' };
  }
  const servedIdx = servedIndexOf(usage.servedEntryId);
  const cls = failureClassOf(usage);
  if (servedIdx === null && !cls) return { applied: false, reason: 'no_attribution' };
  const out = { applied: true, servedEntryId: null, failed: [] };
  /* loopnight33: a group listing the same entry id twice booked it as
     both served AND failed (or double-ticked) in one run. Book each
     entry id at most once per attribution. */
  const bookedIds = new Set();
  if (servedIdx !== null && servedIdx >= 0 && entryIds[servedIdx]) {
    noteEntryServed(db, entryIds[servedIdx], usage, now);
    bookedIds.add(entryIds[servedIdx]);
    out.servedEntryId = entryIds[servedIdx];
    // Every group entry ahead of the served one was tried and failed first.
    for (let i = 0; i < servedIdx; i++) {
      if (!entryIds[i] || bookedIds.has(entryIds[i])) continue;
      bookedIds.add(entryIds[i]);
      out.failed.push({ entryId: entryIds[i], result: noteEntryFailure(db, entryIds[i], cls, now) });
    }
  } else {
    // Platform fallback served, or the run failed outright: the design
    // (§4.1/§3.5) books ONE failure tick against the chain head — the entry
    // whose failure started the fall — never the whole group.
    if (cls || servedIdx === -1) {
      out.failed.push({ entryId: entryIds[0], result: noteEntryFailure(db, entryIds[0], cls, now) });
    }
  }
  return out;
}

// —— Marathon attribution (T-169 phase 2, framework contract §6.4) ——
// A marathon run's racers each burned their own entry, so the phase-1
// "one served entry + ticks for the entries ahead of it" shape does
// not apply: every racer row books against ITS OWN entry, by outcome:
//   winner / cutoff — the selected answer's source: served treatment
//     (usage booked, health cleared to ok), exactly the phase-1
//     served bookkeeping.
//   failed — a real failure of that entry: one failure tick. The
//     failure CLASS, though, is only carried at run level (the first
//     switch's class), never per row — so an auth/quota class is NOT
//     applied to a racer row (impairing a healthy key on another
//     row's evidence would park it until manual recovery); transient
//     classes ride along, anything else books a classless tick.
//     Impairment stays a phase-1 served-path verdict.
//   superseded / aborted — burned real tokens but did nothing wrong:
//     usage books (calls/tokens/cost), health is neither cleared nor
//     ticked; only last_call_at moves.
//   fallback (entryId 'phase1-fallback') — the phase-1 chain re-ran
//     and its served entry is named by the payload's top-level
//     servedEntryId: that entry takes the fallback row's usage as a
//     served booking; 'platform-fallback' books nothing (the
//     platform backstop is not a pool entry), as in phase 1.
// Returns { applied:false } for a payload without a usable marathon
// block — the caller then falls back to recordPoolAttribution.
const MARATHON_TRANSIENT_CLASSES = new Set(['overloaded', 'provider-unreachable', 'upstream-error', 'unknown']);
export function recordMarathonAttribution(db, { entryIds, usage } = {}, now = Date.now()) {
  if (!Array.isArray(entryIds) || !entryIds.length || !usage || typeof usage !== 'object') {
    return { applied: false, reason: 'no_group' };
  }
  const block = sanitizeMarathonBlock(usage.marathon);
  if (!block) return { applied: false, reason: 'no_marathon_block' };
  const cls = failureClassOf(usage);
  const racerCls = MARATHON_TRANSIENT_CLASSES.has(cls) ? cls : '';
  const out = { applied: true, servedEntryId: null, failed: [], booked: [] };
  const bookedIds = new Set(); /* loopnight33: duplicate racer rows double-booked one entry */
  let fallbackRow = null;
  for (const row of block.racers) {
    if (!row || typeof row !== 'object') continue;
    if (row.entryId === 'phase1-fallback' || row.outcome === 'fallback') { fallbackRow = row; continue; }
    const idx = servedIndexOf(row.entryId);
    if (idx === null || idx < 0 || !entryIds[idx]) continue;
    const entryId = entryIds[idx];
    if (bookedIds.has(entryId)) continue;
    bookedIds.add(entryId);
    const rowUsage = {
      inputTokens: Number(row.inputTokens) || 0,
      outputTokens: Number(row.outputTokens) || 0,
      totalTokens: (Number(row.inputTokens) || 0) + (Number(row.outputTokens) || 0),
      costUsd: Number(row.costUsd) || 0,
    };
    if (row.outcome === 'winner' || row.outcome === 'cutoff') {
      noteEntryServed(db, entryId, rowUsage, now);
      out.servedEntryId = entryId;
      out.booked.push({ entryId, outcome: row.outcome });
    } else if (row.outcome === 'failed') {
      out.failed.push({ entryId, result: noteEntryFailure(db, entryId, racerCls, now) });
      out.booked.push({ entryId, outcome: 'failed' });
    } else if (row.outcome === 'superseded' || row.outcome === 'aborted' || row.outcome === 'verification') {
      bumpUsage(db, entryId, now, {
        calls: Number(row.modelCalls) > 0 ? 1 : 0,
        inputTokens: rowUsage.inputTokens,
        outputTokens: rowUsage.outputTokens,
        totalTokens: rowUsage.totalTokens,
        costUsd: rowUsage.costUsd,
      });
      upsertHealth(db, entryId, { last_call_at: now }, now);
      out.booked.push({ entryId, outcome: row.outcome });
    }
  }
  if (fallbackRow) {
    const servedIdx = servedIndexOf(usage.servedEntryId);
    if (servedIdx !== null && servedIdx >= 0 && entryIds[servedIdx]) {
      noteEntryServed(db, entryIds[servedIdx], {
        inputTokens: Number(fallbackRow.inputTokens) || 0,
        outputTokens: Number(fallbackRow.outputTokens) || 0,
        totalTokens: (Number(fallbackRow.inputTokens) || 0) + (Number(fallbackRow.outputTokens) || 0),
        costUsd: Number(fallbackRow.costUsd) || 0,
      }, now);
      out.servedEntryId = entryIds[servedIdx];
      out.booked.push({ entryId: entryIds[servedIdx], outcome: 'fallback' });
    }
  }
  return out;
}

// HQ card windows (design §4.2: aggregated at page open from the buckets).
export function poolUsageWindows(db, entryIds, now = Date.now()) {
  const out = new Map();
  /* loopnight33: dedupe/cap ids (the IN list was unbounded) and a NaN
     clock made dayBucketOf throw RangeError on the HQ page. */
  if (!Number.isFinite(Number(now))) now = Date.now();
  entryIds = Array.isArray(entryIds) ? [...new Set(entryIds.filter((x) => typeof x === 'string' && x))].slice(0, 256) : [];
  if (!entryIds.length) return out;
  const hourFrom = hourBucketOf(now) - 23;
  const dayFrom = dayBucketOf(now - 6 * 24 * 3600 * 1000);
  const marks = entryIds.map(() => '?').join(',');
  const h24 = db.prepare(`SELECT entry_id, SUM(calls) AS calls, SUM(total_tokens) AS tokens, SUM(failures) AS failures
    FROM pool_entry_usage_hourly WHERE hour_bucket >= ? AND entry_id IN (${marks}) GROUP BY entry_id`).all(hourFrom, ...entryIds);
  const d7 = db.prepare(`SELECT entry_id, SUM(calls) AS calls, SUM(total_tokens) AS tokens, SUM(failures) AS failures
    FROM pool_entry_usage_daily WHERE day_bucket >= ? AND entry_id IN (${marks}) GROUP BY entry_id`).all(dayFrom, ...entryIds);
  for (const id of entryIds) out.set(id, { calls24: 0, tokens24: 0, failures24: 0, calls7d: 0, tokens7d: 0, failures7d: 0 });
  for (const r of h24) { const w = out.get(r.entry_id); if (w) { w.calls24 = Number(r.calls) || 0; w.tokens24 = Number(r.tokens) || 0; w.failures24 = Number(r.failures) || 0; } }
  for (const r of d7) { const w = out.get(r.entry_id); if (w) { w.calls7d = Number(r.calls) || 0; w.tokens7d = Number(r.tokens) || 0; w.failures7d = Number(r.failures) || 0; } }
  return out;
}

// Retention (design §8 ruling 4): hourly buckets 8 days, daily buckets 90
// days. Driven by the server's hourly sweep; safe to call any time.
export function cleanupPoolUsage(db, now = Date.now()) {
  if (!Number.isFinite(Number(now))) return { hourlyDeleted: 0, dailyDeleted: 0 }; /* loopnight33 */
  const hourCut = hourBucketOf(now) - 8 * 24;
  const dayCut = dayBucketOf(now - 90 * 24 * 3600 * 1000);
  const a = db.prepare('DELETE FROM pool_entry_usage_hourly WHERE hour_bucket < ?').run(hourCut);
  const b = db.prepare('DELETE FROM pool_entry_usage_daily WHERE day_bucket < ?').run(dayCut);
  return { hourlyDeleted: a.changes, dailyDeleted: b.changes };
}

// The HQ five-state derivation (design §4.3): disabled > impaired > cooldown
// > active (band primary with calls in the last 24h) > standby.
export function derivePoolDisplayState({ entry, role, health, window, now = Date.now() }) {
  if (!entry.enabled) return 'disabled';
  if (health && health.state === 'impaired') return 'impaired';
  if (health && health.state === 'cooldown' && Number(health.cooldown_until) > now) return 'cooldown';
  if (role && role.bandPos === 1 && window && window.calls24 > 0) return 'active';
  return 'standby';
}
