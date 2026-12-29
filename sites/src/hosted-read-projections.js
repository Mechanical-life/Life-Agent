// decouple D5 (2026-12-23): first monolith slice out of hosted.js
// (8469 lines). Pure whitelist projections for the hosted gateway's
// read faces + workbench sidebar: no I/O, no state, no config — the
// only dependency is truncateChars from the zero-import name-clean
// leaf. Moved verbatim from hosted.js; hosted.js imports and
// re-exports every name below, so its export surface is unchanged.
import { truncateChars } from './name-clean.js';

// Shape projection for the framework's workbench-sidebar face
// (P-肢20): the framework has already applied its four gates and its
// full ordering — this projection NEVER re-filters a gate decision and
// NEVER re-sorts; it only drops rows whose shape cannot be rendered
// safely (missing ids/label, an icon token outside the manifest
// charset, a non-https url target, a plugin-page path that is not a
// clean namespace-relative path). Exported for tests.
export function projectWorkbenchSidebar(json) {
  const list = Array.isArray(json?.entries) ? json.entries : [];
  const out = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const pluginId = typeof e.pluginId === 'string' ? e.pluginId : '';
    const entryId = typeof e.entryId === 'string' ? e.entryId : '';
    const label = typeof e.label === 'string' ? e.label : '';
    if (!pluginId || !entryId || !label) continue;
    const t = e.target && typeof e.target === 'object' ? e.target : null;
    if (!t) continue;
    let target = null;
    if (t.kind === 'url' && typeof t.url === 'string' && /^https:\/\/[^\s]+$/.test(t.url)) {
      target = { kind: 'url', url: t.url };
    } else if (t.kind === 'plugin-page' && typeof t.path === 'string'
      && /^\/(?!\/)[^\s\\]*$/.test(t.path) && !t.path.includes('..')) {
      target = { kind: 'plugin-page', path: t.path };
    }
    if (!target) continue;
    out.push({
      pluginId,
      pluginName: typeof e.pluginName === 'string' ? e.pluginName : '',
      entryId,
      label,
      ...(typeof e.icon === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(e.icon) ? { icon: e.icon } : {}),
      target,
    });
  }
  return out;
}


// —— Phase 1A-1 hosted read-only proxy projections (2026-12-13) ——
// The framework's read faces (/api/runs, /api/pending-approvals,
// /api/approval-lists, /api/memory/*, run timeline, /api/cost-ledger)
// are loopback-trusted and unauthenticated without a ticket, so this
// gateway is the security boundary: every forwarded call rides a
// ticket locked to the signed-in uid (plus the caller's OWN bot,
// resolved from the hosted_bots book — a client-supplied botId is
// never read, let alone forwarded), list payloads are re-filtered
// against the hosted_sessions book, and every payload leaves through
// a whitelist projection below. Raw tool arguments, credentials and
// model/vendor identifiers never cross, following the
// sanitizeInterrupt precedent in tg-bridge.js. Fail closed: unknown
// bot/session/subpath answers the same 404 as a missing one, and a
// non-GET on these paths has no route at all.
const READ_SECRET_KEY_RE = /(args|secret|token|password|passwd|credential|api[_-]?key|authorization|cookie)/i;

export function scrubReadText(value, cap = 500) {
  if (typeof value !== 'string') return '';
  let s = value
    // URLs keep scheme+host+path only; query/fragment (where tokens
    // ride) never leaves the gateway.
    .replace(/https?:\/\/[^\s"'<>]+/gi, (u) => {
      try { const p = new URL(u); return `${p.origin}${p.pathname}`; } catch { return '[url]'; }
    })
    .replace(/\b(api[_-]?key|access[_-]?token|token|secret|password|passwd|authorization|bearer)\b\s*[:=]\s*\S+/gi, '$1=[redacted]')
    .replace(/\b(sk|pk)-[A-Za-z0-9_-]{8,}\b/g, '[redacted]');
  if (s.length > cap) s = `${s.slice(0, cap)}…`;
  return s;
}
/* loopcont49 P1: exported — hosted.js call sites (pending-approvals
   generatedAt, timeline, checkpoints, tasks, delegations) still use
   these after the D5 extraction; unimported they 500'd every face. */
export const readNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
export const readStr = (v, cap = 200) => (typeof v === 'string' && v ? scrubReadText(v, cap) : undefined);
export const readNumMap = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = {};
  for (const [k, n] of Object.entries(v)) { const num = readNum(n); if (num !== undefined) out[k] = num; }
  return out;
};

export function projectRunSnapshot(r) {
  if (!r || typeof r !== 'object') return null;
  const usage = r.usage && typeof r.usage === 'object' ? r.usage : {};
  const checklist = r.checklist && typeof r.checklist === 'object' ? r.checklist : null;
  const countOf = (seg) => readNum(seg?.count);
  return {
    sessionId: String(r.sessionId || ''),
    ...(readStr(r.runId, 80) ? { runId: readStr(r.runId, 80) } : {}),
    ...(readStr(r.turnRunId, 80) ? { turnRunId: readStr(r.turnRunId, 80) } : {}),
    status: readStr(r.status, 40) || 'unknown',
    ...(readStr(r.runStatus, 40) ? { runStatus: readStr(r.runStatus, 40) } : {}),
    ...(readStr(r.summary, 500) ? { summary: readStr(r.summary, 500) } : {}),
    ...(readStr(r.taskKind, 40) ? { taskKind: readStr(r.taskKind, 40) } : {}),
    step: readNum(r.step) ?? 0,
    ...(readNum(r.startedAt) !== undefined ? { startedAt: readNum(r.startedAt) } : {}),
    elapsedMs: readNum(r.elapsedMs) ?? 0,
    pausedMs: readNum(r.pausedMs) ?? 0,
    pendingInterrupts: readNum(r.pendingInterrupts) ?? 0,
    usage: {
      modelCalls: readNum(usage.modelCalls) ?? 0,
      inputTokens: readNum(usage.inputTokens) ?? 0,
      outputTokens: readNum(usage.outputTokens) ?? 0,
      cachedInputTokens: readNum(usage.cachedInputTokens) ?? 0,
      costUsd: readNum(usage.costUsd) ?? 0,
    },
    ...(r.lastEvent && typeof r.lastEvent === 'object'
      ? { lastEvent: { type: readStr(r.lastEvent.type, 80) || '', at: readNum(r.lastEvent.at) ?? 0 } }
      : {}),
    ...(checklist
      ? {
          checklist: {
            done: countOf(checklist.done) ?? 0,
            answered: countOf(checklist.answered) ?? 0,
            toSend: countOf(checklist.toSend) ?? 0,
            hanging: countOf(checklist.hanging) ?? 0,
          },
        }
      : {}),
    ...(Array.isArray(r.checkpointIds)
      ? { checkpointIds: r.checkpointIds.filter((x) => typeof x === 'string').slice(0, 20).map((x) => scrubReadText(x, 80)) }
      : {}),
  };
}

export function projectPendingItem(it) {
  if (!it || typeof it !== 'object') return null;
  const advice = it.preReviewAdvice && typeof it.preReviewAdvice === 'object' ? it.preReviewAdvice : null;
  const adviceOut = {};
  if (advice) {
    for (const [k, v] of Object.entries(advice)) {
      if (READ_SECRET_KEY_RE.test(k)) continue;
      if (typeof v === 'string') adviceOut[k] = scrubReadText(v, 300);
      else if (typeof v === 'number' || typeof v === 'boolean') adviceOut[k] = v;
    }
  }
  const decide = it.decide && typeof it.decide === 'object' ? it.decide : {};
  return {
    id: readStr(it.id, 120) || '',
    category: readStr(it.category, 40) || '',
    sessionId: String(it.sessionId || ''),
    openedAt: readNum(it.openedAt) ?? 0,
    ageMs: readNum(it.ageMs) ?? 0,
    ...(readNum(it.deadline) !== undefined ? { deadline: readNum(it.deadline) } : {}),
    ...(readNum(it.remainingMs) !== undefined ? { remainingMs: readNum(it.remainingMs) } : {}),
    ...(typeof it.overdue === 'boolean' ? { overdue: it.overdue } : {}),
    ...(readStr(it.kind, 40) ? { kind: readStr(it.kind, 40) } : {}),
    ...(readStr(it.interruptId, 120) ? { interruptId: readStr(it.interruptId, 120) } : {}),
    ...(readStr(it.planId, 120) ? { planId: readStr(it.planId, 120) } : {}),
    ...(readStr(it.tool, 120) ? { tool: readStr(it.tool, 120) } : {}),
    ...(readStr(it.summary, 500) ? { summary: readStr(it.summary, 500) } : {}),
    blastRadiusTier: readStr(it.blastRadiusTier, 20) || 'none',
    ...(it.estimate && typeof it.estimate === 'object'
      ? {
          estimate: {
            expectedUsd: readNum(it.estimate.expectedUsd) ?? 0,
            lowUsd: readNum(it.estimate.lowUsd) ?? 0,
            highUsd: readNum(it.estimate.highUsd) ?? 0,
          },
        }
      : {}),
    ...(advice && Object.keys(adviceOut).length ? { preReviewAdvice: adviceOut } : {}),
    ...(readStr(it.grantExcludedReason, 20) ? { grantExcludedReason: readStr(it.grantExcludedReason, 20) } : {}),
    decide: {
      kind: readStr(decide.kind, 40) || '',
      ...(readStr(decide.interruptId, 120) ? { interruptId: readStr(decide.interruptId, 120) } : {}),
      ...(readStr(decide.planId, 120) ? { planId: readStr(decide.planId, 120) } : {}),
    },
    /* loopcont36: choice detail (question/options/questions) so
       pending surfaces can rebuild the ask form after switch/reopen. */
    ...(((it.choice && typeof it.choice === 'object') || (it.detail && typeof it.detail === 'object'))
        && ((it.choice || it.detail).question || (it.choice || it.detail).questions || (it.detail && it.detail.device))
      ? { detail: {
          ...(typeof (it.choice || it.detail).question === 'string' ? { question: (it.choice || it.detail).question.slice(0, 2000) } : {}),
          ...(Array.isArray((it.choice || it.detail).options) ? { options: (it.choice || it.detail).options.slice(0, 8) } : {}),
          ...(Array.isArray((it.choice || it.detail).questions) ? { questions: (it.choice || it.detail).questions.slice(0, 4) } : {}),
          /* loopcont37 device confirm payload (own data, bounded) */
          /* loopcont41: choice items carry it.choice, not it.detail —
             unguarded it.detail.device threw and 500'd the whole
             pending-approvals face while an ask_user card was open. */
          ...(it.detail && it.detail.device && typeof it.detail.device === 'object'
            ? { device: { kind: String(it.detail.device.kind || '').slice(0, 40),
                summary: String(it.detail.device.summary || '').slice(0, 500),
                payload: (it.detail.device.payload && typeof it.detail.device.payload === 'object')
                  ? it.detail.device.payload : {} } }
            : {}),
        } }
      : {}),
    batchable: it.batchable === true,
    ...(Array.isArray(it.batchDecisions)
      ? { batchDecisions: it.batchDecisions.filter((d) => d === 'approve' || d === 'reject') }
      : {}),
  };
}

export function projectApprovalRule(rule) {
  if (!rule || typeof rule !== 'object') return null;
  return {
    id: readStr(rule.id, 120) || '',
    kind: readStr(rule.kind, 20) || '',
    ...(readStr(rule.tool, 120) ? { tool: readStr(rule.tool, 120) } : {}),
    ...(readStr(rule.site, 200) ? { site: readStr(rule.site, 200) } : {}),
    scope: readStr(rule.scope, 200) || '',
    ...(readStr(rule.reason, 300) ? { reason: readStr(rule.reason, 300) } : {}),
    createdAt: readNum(rule.createdAt) ?? 0,
  };
}

export function projectTimelineEntry(e) {
  if (!e || typeof e !== 'object') return null;
  return {
    at: readNum(e.at) ?? 0,
    sessionSeq: readNum(e.sessionSeq) ?? 0,
    kind: readStr(e.kind, 40) || '',
    ...(readNum(e.step) !== undefined ? { step: readNum(e.step) } : {}),
    ...(readStr(e.tool, 120) ? { tool: readStr(e.tool, 120) } : {}),
    ...(readStr(e.status, 40) ? { status: readStr(e.status, 40) } : {}),
    ...(readStr(e.summary, 500) ? { summary: readStr(e.summary, 500) } : {}),
  };
}

export function projectCostLedger(json) {
  const ledger = json?.ledger && typeof json.ledger === 'object' ? json.ledger : {};
  const budget = ledger.budget && typeof ledger.budget === 'object' ? ledger.budget : {};
  const truncated = ledger.truncated && typeof ledger.truncated === 'object' ? ledger.truncated : {};
  const cache = ledger.cache && typeof ledger.cache === 'object' ? ledger.cache : {};
  return {
    sessions: readNum(json?.sessions) ?? 0,
    ledger: {
      runs: readNum(ledger.runs) ?? 0,
      spentUsd: readNum(ledger.spentUsd) ?? 0,
      modelCalls: readNum(ledger.modelCalls) ?? 0,
      inputTokens: readNum(ledger.inputTokens) ?? 0,
      outputTokens: readNum(ledger.outputTokens) ?? 0,
      byStatus: readNumMap(ledger.byStatus) || {},
      byReason: readNumMap(ledger.byReason) || {},
      budget: { runs: readNum(budget.runs) ?? 0, expectedUsd: readNum(budget.expectedUsd) ?? 0 },
      cacheServedRuns: readNum(ledger.cacheServedRuns) ?? 0,
      truncated: {
        count: readNum(truncated.count) ?? 0,
        spentUsdLowerBound: readNum(truncated.spentUsdLowerBound) ?? 0,
        share: readNum(truncated.share) ?? 0,
      },
      cache: {
        served: readNum(cache.served) ?? 0,
        stored: readNum(cache.stored) ?? 0,
        failed: readNum(cache.failed) ?? 0,
      },
    },
  };
}

// Memory payloads are the caller's own content (blocks/facts/documents
// of their locked bot), so content passes — but secret-shaped keys
// never do, at any depth, and sizes are capped.
export function deepCleanRead(value, depth = 0) {
  if (depth > 8) return null;
  if (typeof value === 'string') return value.length > 50000 ? `${truncateChars(value, 50000)}…` : value; /* loopnight23 */
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => deepCleanRead(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; /* loopnight18 */
      if (READ_SECRET_KEY_RE.test(k)) continue;
      out[k] = deepCleanRead(v, depth + 1);
    }
    return out;
  }
  return null;
}

export function projectMemoryStatus(json, fwBotId) {
  const status = json?.status && typeof json.status === 'object' ? json.status : {};
  return {
    botId: fwBotId,
    status: {
      schemaVersion: readNum(status.schemaVersion) ?? 0,
      extraction: readStr(status.extraction, 20) || '',
      embedder: readStr(status.embedder, 20) || '',
      /* loop125: counts printed raw — negative/float pending/dropped
         and memoryCounts reached the overview as "-3 memories". */
      pendingExtractions: Math.max(0, Math.floor(readNum(status.pendingExtractions) ?? 0)),
      droppedExtractions: Math.max(0, Math.floor(readNum(status.droppedExtractions) ?? 0)),
      profileTemplate: readStr(status.profileTemplate, 40) || '',
    },
    counts: Object.fromEntries(Object.entries(readNumMap(json?.counts) || {})
      .map(([k, n]) => [k, Math.max(0, Math.floor(n))])), /* loop125 */
  };
}
