// Tool-centre availability read model (probe1 + switch slice 2,
// 2026-12-17 candidate, NOT deployed by this file alone).
//
// ONE join for all three entrances (tool centre rows, assistant
// detail summary, settings 功能 subtitle): catalog structure +
// per-assistant disabled set + locked set + per-user overlay
// booleans + framework probe results. Nothing else may invent a
// second count or a second state word.
//
// Two orthogonal axes, never impersonating each other:
//   availability: ready | configured | needs_config |
//                 not_connected | needs_probe | unknown |
//                 experimental   (probe/overlay decides)
//   switch:       on (default) | off (stored opt-out) | locked
//                 (the owner decides; tool_task only)
// Counts reconcile by construction:
//   onReadyConfigured (N) + onNeedsAttention (M) + off (K)
//     + locked = catalog total (91 since loop135 regen; the
//     number lives in tool-catalog.js, never restated here).
// N counts only ON x (ready|configured); M counts ON x everything
// else except locked; K counts OFF except locked; locked is its
// own bucket and never inflates N.
//
// Framework probe contract (aligned 2026-12-17 to the landed
// framework producer, REPORT-framework.md):
//   GET {fwBase}/api/tools/probe   (hosted ticket header
//   x-bw-hosted-ticket, botId bound in the ticket; 404 when the
//   producer is not injected, 503 on producer error)
//   -> { checkedAt:<ISO string>, ttlMs:300000,
//        tools:{ <name>:{ state, checkedAt:<ISO string>, basis,
//                         cap?:'configured'|'experimental',
//                         scope:'platform'|'user' } } }
//   No overlay object rides this payload: per-user facts the
//   framework cannot prove arrive as scope:'user' rows (often
//   needs_probe/user_overlay_required) and sites refine them
//   DOWNWARD only, never above cap — except the two named
//   exceptions in the framework report: a device-verified image
//   config may read ready (config_verified), and delegation rows
//   are computed here from roster + model route (cap configured).
//   basis is a machine code (binary_present / store_ping /
//   endpoint_health / recent_success / config_verified / …) and
//   is never rendered as copy.
// Any failure — transport, non-200, malformed, stale checkedAt —
// degrades that row to needs_probe/unknown. A previous ready is
// NEVER carried over, and failure never renders as 0/empty/ON.
//
// Join precedence:
//   locked / experimental (registry-declared ceilings)
//   > image overlay / delegation overlay (named exceptions above)
//   > fresh framework probe row (ready requires checkedAt+basis;
//     a known overlay boolean may only refine a needs_probe row
//     or downgrade a positive row, never lift a negative one)
//   > known overlay boolean when no fresh probe row exists
//   > catalog declared state (needs_config for the image pair)
//   > needs_probe.
// Secrets discipline: this module only ever sees booleans and
// timestamps. The device-local image endpoint/key/model never
// leave the device; the client sends only an enum
// (none|configured|verified) + verified-at + feature-switch
// boolean as query params, validated here.
import { TOOL_CATALOG, canonicalToolBuckets } from './tool-catalog.js';
import { LOCKED_TOOL_NAMES } from './tool-prefs.js';

export const AVAILABILITY_STATES = [
  'ready', 'configured', 'needs_config', 'not_connected',
  'needs_probe', 'unknown', 'experimental',
];
const STATE_SET = new Set(AVAILABILITY_STATES);
// Probe results older than this are stale: rows fall back to
// needs_probe instead of presenting an old ready as current.
export const PROBE_TTL_MS = 5 * 60 * 1000;

const EYE_TOOLS = new Set([
  'eye_sources', 'eye_grants', 'eye_look', 'eye_look_region',
  'eye_zoom', 'eye_rewind', 'eye_release', 'eye_enable_source',
  'eye_watch_feature',
]);
const DEVICE_ACTION_TOOLS = new Set(['phone_act', 'ext_app_action', 'ext_app_catalog']);
const TEAM_TOOLS = new Set(['delegate_to_agent', 'ask_teammate', 'delegation_result', 'peer_fetch']);
const IMAGE_TOOLS = new Set(['generate_image', 'edit_image']);

function isBool(v) { return v === true || v === false; }
function boolOrNull(v) { return isBool(v) ? v : null; }

/**
 * Validate the device-local image overlay from query params.
 * img=none|configured|verified, imgAt=<ms epoch>, imgOn=0|1.
 * Anything malformed is unknown (null), never a guessed state.
 */
export function parseImageOverlay(query) {
  const q = query || {};
  const img = String(q.img || '');
  if (img !== 'none' && img !== 'configured' && img !== 'verified') return null;
  const at = Number(q.imgAt);
  /* loopnight26: a verified-at in the future (clock skew or a
     hand-set value) read as freshly verified forever. Beyond a
     small skew allowance it is not evidence — configured only. */
  const futureAt = Number.isFinite(at) && at > Date.now() + 60000;
  /* loop126: a verification from long ago is not current evidence —
     the key/endpoint may have been revoked since; past 90 days the
     row reads configured (still positive), never ready-forever. */
  const staleAt = Number.isFinite(at) && at > 0 && Date.now() - at > 90 * 864e5;
  const verifiedAt = img === 'verified' && Number.isFinite(at) && at > 0 && !futureAt && !staleAt ? at : null;
  return {
    configured: img !== 'none',
    /* loop134: verified with no timestamp read ready forever —
       no checked-at, no verified claim (configured only). */
    verified: verifiedAt != null,
    verifiedAt,
    featureOn: q.imgOn === '0' ? false : q.imgOn === '1' ? true : null,
  };
}

/**
 * Overlay facts the sites DB itself can answer, booleans only.
 * Absence of evidence stays null (unknown): a missing account API
 * row does not prove the assistant has no device-local BYOK line,
 * and a missing GitHub MCP row does not prove no GitHub link.
 * Any read failure degrades the affected fact to null.
 */
export function sitesOverlay(db, userId, fwBotId) {
  const out = { modelRoute: null, otherAssistants: null, githubConnected: null };
  try {
    /* loop126: a chat-slot row alone is not a route — an explicitly
       off / follow / same-conn sentinel row, or one with an empty
       model/key, made goal/team tools read configured with nothing
       to run on (userApiCred refuses all of these). */
    const row = db.prepare("SELECT provider, model, api_key FROM user_api_configs WHERE user_id = ? AND slot = 'chat'").get(userId);
    if (row && !['__off__', '__follow_chat__', '__same_conn__'].includes(String(row.provider || ''))
      && String(row.model || '').trim() && String(row.api_key || '').trim()) out.modelRoute = true;
  } catch { /* unknown */ }
  try {
    const row = db.prepare(
      /* loop126: soft-deleted assistants are not teammates — counting
         them read delegation configured with nobody to delegate to. */
      'SELECT COUNT(*) AS n FROM hosted_bots WHERE user_id = ? AND fw_bot_id != ? AND deleted_at IS NULL',
    ).get(userId, fwBotId);
    if (row && Number.isFinite(row.n)) out.otherAssistants = row.n;
  } catch { /* unknown */ }
  try {
    /* loop126: the LIKE form never matched by URL — single
       backslashes in the template literal collapsed to
       ESCAPE '' and SQLite threw at row evaluation, swallowed by
       the catch below, so only name-shaped rows ever counted and
       one unrelated MCP row poisoned the whole verdict. Judge in
       JS: name rules as before, URL by parsed host (an embedded
       '://github.com/' in a path or userinfo is not GitHub). */
    const rows = db.prepare(
      'SELECT name, url FROM user_mcp_connections WHERE user_id = ? AND enabled = 1 LIMIT 500',
    ).all(userId);
    for (const r of rows) {
      const nm = String(r.name || '').trim().toLowerCase();
      if (nm === 'github' || nm.startsWith('github ') || nm.startsWith('github-') || nm.startsWith('github_')) {
        out.githubConnected = true; break;
      }
      try {
        const host = new URL(String(r.url || '')).hostname.toLowerCase();
        if (host === 'github.com' || host === 'api.github.com') { out.githubConnected = true; break; }
      } catch { /* unparseable url is not evidence */ }
    }
  } catch { /* unknown */ }
  return out;
}

/**
 * Merge overlay sources into one shape. Framework overlay is
 * authoritative for device/ssh/cookies; GitHub is true if either
 * side positively knows a connection; image comes only from the
 * device enum. Unknown stays null end to end.
 */
export function mergeOverlay({ sites, framework, image } = {}) {
  const s = sites || {};
  const f = (framework && typeof framework === 'object') ? framework : {};
  return {
    image: image || null,
    githubConnected: f.githubConnected === true || s.githubConnected === true
      ? true : boolOrNull(f.githubConnected),
    cookiesConfigured: boolOrNull(f.cookiesConfigured),
    deviceSource: boolOrNull(f.deviceSource),
    deviceGranted: boolOrNull(f.deviceGranted),
    deviceConnected: boolOrNull(f.deviceConnected),
    sshConfigured: boolOrNull(f.sshConfigured),
    modelRoute: boolOrNull(s.modelRoute),
    /* loop126: a count is a non-negative integer or unknown. */
    otherAssistants: Number.isInteger(s.otherAssistants) && s.otherAssistants >= 0 ? s.otherAssistants : null,
  };
}

// Known-overlay verdict for one tool, or null when the overlay
// does not know (fall through to probe/catalog). Returns
// {state, checkedAt, basis, note?}.
function overlayVerdict(name, ov) {
  if (IMAGE_TOOLS.has(name)) {
    const img = ov.image;
    if (!img) return null;
    if (img.featureOn === false) {
      // The 功能-group image switch is off: the endpoint/key do
      // not ride runs, so the row must not read ready/configured.
      // It is not the per-assistant tool switch either — the note
      // lets the UI say which switch is off.
      return { state: 'needs_config', checkedAt: null, basis: 'feature_off', note: 'feature_off' };
    }
    if (img.verified) {
      return { state: 'ready', checkedAt: img.verifiedAt, basis: 'config_verified' };
    }
    if (img.configured) return { state: 'configured', checkedAt: null, basis: 'config_present' };
    return { state: 'needs_config', checkedAt: null, basis: 'config_absent' };
  }
  if (name === 'github_create_pr') {
    if (ov.githubConnected === true) return { state: 'configured', checkedAt: null, basis: 'connection_present' };
    if (ov.githubConnected === false) return { state: 'not_connected', checkedAt: null, basis: 'connection_absent' };
    return null;
  }
  if (name === 'video_info_with_cookies') {
    if (ov.cookiesConfigured === true) return { state: 'configured', checkedAt: null, basis: 'config_present' };
    if (ov.cookiesConfigured === false) return { state: 'needs_config', checkedAt: null, basis: 'config_absent' };
    return null;
  }
  if (EYE_TOOLS.has(name)) {
    if (ov.deviceSource === true && ov.deviceGranted === true) {
      return { state: 'configured', checkedAt: null, basis: 'source_granted' };
    }
    if (ov.deviceSource === false || ov.deviceGranted === false) {
      return { state: 'not_connected', checkedAt: null, basis: 'source_absent' };
    }
    return null;
  }
  if (DEVICE_ACTION_TOOLS.has(name)) {
    if (ov.deviceConnected === true) return { state: 'configured', checkedAt: null, basis: 'device_connected' };
    if (ov.deviceConnected === false) return { state: 'not_connected', checkedAt: null, basis: 'device_absent' };
    return null;
  }
  if (name === 'ssh_exec') {
    if (ov.sshConfigured === true) return { state: 'configured', checkedAt: null, basis: 'config_present' };
    if (ov.sshConfigured === false) return { state: 'needs_config', checkedAt: null, basis: 'config_absent' };
    return null;
  }
  if (name === 'goal_dispatch_step') {
    if (ov.modelRoute === true) return { state: 'configured', checkedAt: null, basis: 'route_present' };
    return null; // no account row proves nothing (device BYOK)
  }
  if (TEAM_TOOLS.has(name)) {
    if (ov.otherAssistants === 0) {
      return { state: 'needs_config', checkedAt: null, basis: 'no_other_assistant', note: 'no_other_assistant' };
    }
    if (ov.otherAssistants > 0 && ov.modelRoute === true) {
      return { state: 'configured', checkedAt: null, basis: 'route_present' };
    }
    return null;
  }
  return null;
}

// Probe timestamps arrive as ISO strings; accept ms epoch too so
// older stubs/fixtures keep working. Output stays ms epoch.
function parseCheckedAt(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
  if (typeof v === 'string' && v) {
    const t = Date.parse(v);
    if (Number.isFinite(t) && t > 0) return t;
  }
  return null;
}
function probeTtlMs(probe) {
  const ttl = Number(probe && probe.ttlMs);
  /* loopnight26: an unbounded ttlMs from the payload made a probe
     snapshot effectively immortal — cap at 6x the contract TTL. */
  return Number.isFinite(ttl) && ttl > 0 ? Math.min(ttl, PROBE_TTL_MS * 6) : PROBE_TTL_MS;
}

// Fresh probe verdict for one tool, or null. A ready claim
// without checkedAt+basis, an unknown state word, or a timestamp
// older than the snapshot ttlMs is not evidence and falls
// through to needs_probe. Cap is enforced here too: a capped row
// may read ready only on a real recent success (telemetry), and
// an experimental cap clamps everything to experimental.
function probeVerdict(name, probe, now) {
  if (!probe || typeof probe !== 'object') return null;
  const row = probe.tools && typeof probe.tools === 'object' ? probe.tools[name] : null;
  if (!row || typeof row !== 'object' || !STATE_SET.has(row.state)) return null;
  const checkedAt = parseCheckedAt(row.checkedAt);
  if (row.state === 'ready' && (!checkedAt || typeof row.basis !== 'string' || !row.basis)) return null; /* loop134: basis:{} passed as evidence */
  if (checkedAt && checkedAt > now + 60000) return null; /* loopnight26: future stamp is not fresh evidence */
  /* loopcont50 exp P1-2: past the contract TTL but within 15min the
     last verdict still stands, marked stale — flipping the whole
     table to needs_probe on one slow probe fetch made counts jump
     105 -> 6 between opens. Beyond 15min it is not evidence. */
  const stale50 = !!(checkedAt && now - checkedAt > probeTtlMs(probe));
  if (checkedAt && now - checkedAt > Math.max(probeTtlMs(probe), 15 * 60 * 1000)) return null;
  if (!checkedAt && row.state !== 'unknown') return null;
  let state = row.state;
  if (row.cap === 'experimental') state = 'experimental';
  else if (row.cap === 'configured' && state === 'ready' && row.basis !== 'recent_success') {
    state = 'configured';
  }
  return {
    state,
    ...(stale50 ? { stale: true } : {}),
    checkedAt,
    basis: typeof row.basis === 'string' ? row.basis.slice(0, 64) : null,
    cap: row.cap === 'configured' || row.cap === 'experimental' ? row.cap : null,
    scope: row.scope === 'user' ? 'user' : 'platform',
  };
}

export function probeStatus(probe, now) {
  if (!probe || typeof probe !== 'object' || !probe.tools || typeof probe.tools !== 'object') {
    return { status: 'unavailable', stale: true, checkedAt: null, voice: null }; /* loopcont51 explicit stale */
  }
  /* loopcont38 user-visible voice capability report: forward only
     the two honest enums from the framework probe snapshot. */
  const voice38 = probe.voice && typeof probe.voice === 'object' ? {
    tts: probe.voice.tts === 'ready' ? 'ready' : 'not_configured',
    stt: probe.voice.stt === 'ready' ? 'ready' : 'not_configured',
  } : null;
  const checkedAt = parseCheckedAt(probe.checkedAt);
  /* loop126: no snapshot timestamp is not a fresh snapshot. */
  if (!checkedAt) return { status: 'stale', stale: true, checkedAt, voice: voice38 };
  if (checkedAt && checkedAt > now + 60000) return { status: 'stale', stale: true, checkedAt, voice: voice38 }; /* loopnight26 */
  if (checkedAt && now - checkedAt > probeTtlMs(probe)) return { status: 'stale', stale: true, checkedAt, voice: voice38 };
  return { status: 'ok', stale: false, checkedAt, voice: voice38 }; /* loopcont51 */
}

const POSITIVE = new Set(['ready', 'configured']);
const NEGATIVE = new Set(['needs_config', 'not_connected']);

// Merge one overlay verdict with one probe verdict under the
// framework contract: scope:'user' rows may be refined downward,
// never lifted above cap. Image and delegation are the named
// exceptions (device-verified image -> ready; delegation computed
// from roster+route, capped configured). Any other overlay may
// only fill a needs_probe row (capped) or downgrade a positive
// probe row with an explicit negative; it never lifts a
// needs_config/not_connected/unknown probe row.
function joinVerdict(name, ovv, pv) {
  if (IMAGE_TOOLS.has(name)) return ovv || pv;
  if (TEAM_TOOLS.has(name) || name === 'goal_dispatch_step') {
    if (ovv && (!pv || pv.state === 'needs_probe')) {
      return ovv.state === 'ready' ? { ...ovv, state: 'configured' } : ovv;
    }
    return pv || ovv;
  }
  if (!pv) return ovv;
  if (!ovv) return pv;
  if (pv.state === 'needs_probe') {
    // Refinement of an unproven row, clamped to the row cap.
    if (pv.cap === 'experimental') return pv;
    if (ovv.state === 'ready') return { ...ovv, state: 'configured' };
    return ovv;
  }
  if (NEGATIVE.has(ovv.state) && POSITIVE.has(pv.state)) return ovv; // downgrade only
  return pv;
}

/**
 * Build the single read model. `disabled` is the stored opt-out
 * list (stale/unknown names are ignored for counts and rows);
 * `probe` is the raw framework payload or null; `overlay` is the
 * merged overlay from mergeOverlay().
 */
export function buildToolCentreModel({ disabled, probe, overlay, now } = {}) {
  const at = Number.isFinite(now) ? now : Date.now();
  const locked = new Set(LOCKED_TOOL_NAMES);
  const off = new Set((Array.isArray(disabled) ? disabled : [])
    .filter((n) => typeof n === 'string' && !locked.has(n)));
  const ov = overlay || mergeOverlay({});
  const tools = TOOL_CATALOG.map((t) => {
    const isLocked = locked.has(t.name);
    let verdict;
    if (isLocked) {
      // System task channel: registered by construction, switch
      // locked. This is the one registry-presence ready, and the
      // spec names it explicitly.
      verdict = { state: 'ready', checkedAt: null, basis: 'locked_channel' };
    } else if (t.availability === 'experimental') {
      // eye_watch ceiling: probe/overlay may annotate, never lift.
      const note = ov.deviceSource === true ? 'source_present'
        : ov.deviceSource === false ? 'source_absent' : null;
      verdict = { state: 'experimental', checkedAt: null, basis: 'declared_experimental', note };
    } else {
      verdict = joinVerdict(t.name, overlayVerdict(t.name, ov), probeVerdict(t.name, probe, at))
        || (t.availability === 'needs_config'
          ? { state: 'needs_config', checkedAt: null, basis: 'declared_needs_config' }
          : { state: 'needs_probe', checkedAt: null, basis: 'no_probe' });
    }
    return {
      ...t,
      availability: verdict.state,
      ...(verdict.stale ? { stale: true } : {}), /* loopcont50 */
      checkedAt: verdict.checkedAt ?? null,
      basis: verdict.basis ?? null,
      ...(verdict.note ? { note: verdict.note } : {}),
      enabled: isLocked ? true : !off.has(t.name),
      locked: isLocked,
    };
  });
  // simfix2: the four availability buckets are THE count vocabulary
  // (canonicalToolBuckets, shared with /tool-catalog); they sum to
  // total by construction. onReady/onAttention/off/locked are the
  // switch axis, kept for old shells — no face may mix the two axes
  // in one line (the p0 onReady-as-ready fallback was that bug).
  const buckets = canonicalToolBuckets(tools.map((t) => t.availability));
  const { total: _bucketTotal, ...four } = buckets;
  /* loopcont51: stale is a first-class count so every face can say
     "N rows are last-checked, rechecking" without recounting rows
     (and old shells simply ignore the extra field). */
  /* loopcont51 P2: one count vocabulary with its raw distribution
     attached — byState sums to total and folds into the four buckets
     exactly as canonicalToolBuckets does (ready+configured=ready;
     unknown/needs_probe/experimental=unconfirmed), so a reader can
     reconcile row states and headline counts without guessing. */
  const byState = {};
  for (const t of tools) byState[t.availability] = (byState[t.availability] || 0) + 1;
  const counts = { total: tools.length, onReady: 0, onAttention: 0, off: 0, locked: 0, stale: 0, ...four, buckets, byState };
  for (const t of tools) {
    if (t.stale) counts.stale += 1;
    if (t.locked) counts.locked += 1;
    else if (!t.enabled) counts.off += 1;
    else if (t.availability === 'ready' || t.availability === 'configured') counts.onReady += 1;
    else counts.onAttention += 1;
  }
  return {
    tools,
    counts,
    disabled: tools.filter((t) => !t.enabled).map((t) => t.name).sort(),
    locked: [...LOCKED_TOOL_NAMES],
    probe: probeStatus(probe, at),
    voice: probeStatus(probe, at).voice, /* loopcont38 */
  };
}
