// Deduction-protocol budget dispatch (T-234 D1, owner ruling
// 2026-12-05): the framework's run body carries `deductionBudget` —
// the per-tier throttling parameters for multi-candidate deduction
// (intent candidates, shape-one candidates, shape-three generation,
// trigger gate, verification ceiling, parallelism, rounds). The site
// is the only side that knows the caller's subscription tier, so the
// hosted admission assembles this object at run start and the
// framework only consumes it. Wire shape is a contract with the
// framework half — field names and value domains must not drift.
//
// Throttling rule: hosted tiers were throttled by the table; Ultra
// is unthrottled (every cap null). Hosted models are retired
// (2026-12-19) and Liam's rule is no hard reply limits without
// hosting — a BYOK run burns the user's own key, so the byok row is
// all-null (unthrottled, same shape as owner/ultra). The tier rows
// remain only for legacy explicit dispatch compatibility.
//
// Tier identity comes from billing.js (TIERS / checkRun verdicts) —
// the same source the model-band gate reads, never a second table
// of who is on which plan. This module only maps a known tier (or
// the owner/byok modes) to its budget row.

const row = (tier, intentCandidates, shapeOneCandidates, shapeThreePerRound, shapeThreeRounds, triggerGate, verificationCeiling, parallelism, rounds) =>
  Object.freeze({
    tier,
    intentCandidates,
    shapeOneCandidates,
    shapeThreePerRound,
    shapeThreeRounds,
    triggerGate,
    verificationCeiling,
    parallelism,
    rounds,
  });

// Owner ruling 2026-12-05, verbatim. null = unbounded.
export const DEDUCTION_BUDGETS = Object.freeze({
  free: row('free', 2, 3, 3, 1, 'highest', 'V1', 1, 1),
  plus: row('plus', 3, 4, 4, 2, 'high', 'V2', 2, 2),
  pro: row('pro', 4, 6, 5, 2, 'standard', 'V3', 3, 2),
  ultra: row('ultra', null, null, null, null, 'standard', null, null, null),
  owner: row('owner', null, null, null, null, 'standard', null, null, null),
  // BYOK = unthrottled (all null = unbounded, framework semantics).
  byok: row('byok', null, null, null, null, 'standard', null, null, null),
});

// Resolve the budget for one run admission.
//   tier  — billing tier key ('free'|'plus'|'pro'|'ultra'); anything
//           else (missing, unknown, future) falls back to the free
//           row: conservative, never silently unthrottled.
//   mode  — billing verdict mode ('credits'|'payg'|'byok'|'owner'|
//           'blocked'); 'owner' wins over everything, 'byok' wins
//           over the tier row.
//   byok  — the caller's own key is burning (hosted cred source).
//           checkRun's BYOK verdict carries no tier and masks the
//           owner mode, so callers pass this flag (and `owner`)
//           explicitly instead of trusting the verdict alone.
//   owner — 机主豁免 resolved by the caller (isOwnerSubject /
//           billingState.owner); wins over byok, so an owner on
//           their own key stays unbounded.
// Always returns a fresh object: the caller puts it on a run body,
// and no caller may mutate the shared table through it.
const KNOWN_MODES = new Set(['credits', 'payg', 'byok', 'owner']);
export function deductionBudgetFor({ tier, mode, byok = false, owner = false } = {}) {
  /* loop140: a present-but-blocked/unknown mode is a refused or
     unrecognised admission — fail closed to the free row even when
     owner/byok flags or an ultra tier ride along (the internal
     check face returns this budget as a sibling on blocked
     verdicts too, owner subjects included). Absent mode keeps the
     legacy explicit-tier dispatch exactly. */
  if (mode !== undefined && mode !== null && mode !== '' && !KNOWN_MODES.has(mode)) {
    return { ...DEDUCTION_BUDGETS.free };
  }
  if (owner === true || mode === 'owner') return { ...DEDUCTION_BUDGETS.owner };
  if (byok === true || mode === 'byok') return { ...DEDUCTION_BUDGETS.byok };
  const key = typeof tier === 'string' ? tier : '';
  /* loopnight33: DEDUCTION_BUDGETS['constructor'] is the inherited
     Object constructor (truthy) — spreading it yielded an EMPTY budget
     object on the run body instead of the conservative free row. */
  const rowFor = Object.prototype.hasOwnProperty.call(DEDUCTION_BUDGETS, key) && key !== 'owner' && key !== 'byok'
    ? DEDUCTION_BUDGETS[key] : DEDUCTION_BUDGETS.free;
  return { ...rowFor };
}
