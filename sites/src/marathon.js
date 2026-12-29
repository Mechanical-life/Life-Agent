// Marathon mode (T-169 phase 2, site entry batch — sites -84):
// the user-facing half of the framework's parallel race (framework
// 1.8.53, contract in your_files/marathon-framework-report-2026-12-02.md
// §六). The framework owns the race itself; this module owns the
// site-side contract surface:
//
//   - the '#' picker pseudo-executor (kind 'marathon') — the race is
//     a dispatch gesture, not a summonable bot, so it exists only on
//     the '#' side of the picker (the '/' side is the slash command
//     in agent-chat.js). Like the wallet/store/market pseudo-
//     executors it is synthesized by the admission layer and the
//     framework never sees a segment bound to it.
//   - the run-body marker validation (same shapes the framework
//     accepts: `true` or `{ maxMs }` in [1000, 1800000]).
//   - the capability gate: the framework exposes NO runtime package-
//     version probe (its /api/health carries only the protocol
//     number — verified against the framework source), so the
//     deployed framework package version is an operator-recorded
//     site setting (hostedFrameworkRelease, written by the deploy
//     step that ships the framework). Unset/unparseable = NOT
//     capable: an old framework silently IGNORES an unknown
//     `marathon` field and runs the legacy chain, so dispatching
//     without a recorded >= 1.8.53 would fake a race that never
//     happens (contract §6.1). Fail-closed is the only honest read.
//   - the completion-payload accounting: per-racer sums that the
//     settlement prices (contract §6.3) and the conservation check
//     against the payload's top-level totals.
//
// Money discipline (contract §6.3): with a marathon block present the
// charge is the SUM of the per-racer rows — each row was priced by
// the framework's price book under ITS OWN model (the same book the
// phase-1 top-level costUsd comes from). Pricing the top-level total
// at the winner's model rate instead would mis-book every race.
import { cmpSemver, parseSemverParts } from './semver.js';
import { cleanDisplayName } from './name-clean.js'; /* loopnight29 */

export const MARATHON_TARGET_ID = 'marathon';
export const MARATHON_MIN_FRAMEWORK = '1.8.53';
export const MARATHON_MAX_RACERS = 8; // contract §6.2: racer rows cap (group cap 7 + fallback row)
const MARATHON_OUTCOMES = new Set(['winner', 'superseded', 'aborted', 'failed', 'cutoff', 'fallback', 'verification']);

/* ---------- '#' picker candidate (pseudo-executor) ---------- */

const CANDIDATE_NAMES = {
  zh: '马拉松', tw: '馬拉松', en: 'Marathon', ja: 'マラソン', ko: '마라톤',
  es: 'Maratón', fr: 'Marathon', de: 'Marathon', ru: 'Марафон', pt: 'Maratona',
  it: 'Maratona', ar: 'ماراثون', hi: 'मैराथन', id: 'Maraton', vi: 'Marathon',
};
const CANDIDATE_DESCS = {
  zh: '同档几家并行赛跑 · 验证后定胜 · 费用按全部参赛与验证消耗合计',
  tw: '同檔幾家並行賽跑 · 驗證後定勝 · 費用按全部參賽與驗證消耗合計',
  en: 'Same-tier keys race in parallel · winner verified · billed for all racers and verification combined',
  ja: '同ティアが並行レース · 検証して勝者を決定 · 全ランナーと検証の消費分を合算請求',
  ko: '같은 등급 병렬 경주 · 검증 후 승자 결정 · 전체 참가자와 검증 소비 합산 청구',
  es: 'Las claves del mismo nivel corren en paralelo · ganador verificado · se cobra la suma de todas y la verificación',
  fr: 'Les clés du même niveau courent en parallèle · gagnant vérifié · facturation cumulée avec vérification',
  de: 'Schlüssel derselben Stufe laufen parallel · Sieger wird verifiziert · Abrechnung aller Läufer und der Verifizierung',
  ru: 'Ключи одного уровня бегут параллельно · победитель проверяется · оплата за всех участников и проверку',
  pt: 'Chaves do mesmo nível correm em paralelo · vencedor verificado · cobrança somada de todas e da verificação',
  it: 'Le chiavi dello stesso livello corrono in parallelo · vincitore verificato · addebito complessivo con verifica',
  ar: 'مفاتيح نفس المستوى تتسابق بالتوازي · يتم التحقق من الفائز · الرسوم مجموع استهلاك الجميع والتحقق',
  hi: 'एक ही स्तर की कुंजियाँ समानांतर दौड़ती हैं · विजेता सत्यापित होता है · सभी और सत्यापन की खपत का योग बिल होता है',
  id: 'Kunci setingkat balapan paralel · pemenang diverifikasi · ditagih gabungan semua peserta dan verifikasi',
  vi: 'Các khóa cùng hạng chạy song song · người thắng được xác minh · tính phí tổng tất cả và xác minh',
};

export function marathonCandidateFor(lang) {
  return {
    id: MARATHON_TARGET_ID,
    name: (Object.hasOwn(CANDIDATE_NAMES, lang) ? CANDIDATE_NAMES[lang] : CANDIDATE_NAMES.en), /* loopnight31 */
    kind: 'marathon',
    status: 'active',
    description: (Object.hasOwn(CANDIDATE_DESCS, lang) ? CANDIDATE_DESCS[lang] : CANDIDATE_DESCS.en),
  };
}

/* ---------- run-body marker validation (framework §3.1 shapes) ---------- */

// Returns { present:false } when the field is absent, { present:true,
// ok:true, value } for a dispatchable marker (true | { maxMs }), and
// { present:true, ok:false } for a malformed one (the run is refused
// marathon-invalid, mirroring the framework's own admission refusal —
// a malformed explicit request must never silently degrade).
export function validateMarathonMarker(v) {
  if (v === undefined) return { present: false };
  if (v === true) return { present: true, ok: true, value: true };
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === 'maxMs') {
      const n = v.maxMs;
      if (Number.isInteger(n) && n >= 1000 && n <= 1800000) return { present: true, ok: true, value: { maxMs: n } };
    }
  }
  return { present: true, ok: false };
}

/* ---------- capability gate ---------- */

// The recorded framework package version (operator setting; see the
// header). Anything unparseable reads as no capability.
export function frameworkMarathonCapable(cfg) {
  const v = cfg && typeof cfg.frameworkRelease === 'string' ? cfg.frameworkRelease.trim() : '';
  if (!parseSemverParts(v)) return false;
  return cmpSemver(v, MARATHON_MIN_FRAMEWORK) >= 0;
}

// Decide what a web run's marathon request becomes. Pure: the caller
// supplies the facts (byok, capability, the pool dispatch decided for
// this run). Reasons are the honest user-facing causes, surfaced on
// the run response as marathonNotice — the run itself still goes out
// single-file, and the client tells the user it did NOT race (never
// a silent downgrade: contract §6.1).
export function planMarathonDispatch({ byok = false, capable = false, groupSize = 0, parallelism = null } = {}) {
  if (byok) return { dispatch: false, reason: 'byok' };
  if (!capable) return { dispatch: false, reason: 'version' };
  if (!(groupSize >= 2)) return { dispatch: false, reason: 'group' };
  // T-234 D4 hard gate: the deduction budget's parallelism caps
  // the field (free=1 cannot race). Pre-judged here so the run
  // falls back single-file with an honest notice; the framework
  // refuses the same shape with marathon-unavailable as the last
  // gate. null = unlimited (ultra/owner).
  if (parallelism !== null && !(parallelism >= 2)) return { dispatch: false, reason: 'budget' };
  return { dispatch: true };
}

// Effective racer count under the parallelism cap (receipt copy
// must not overstate the field the framework will actually run).
export function marathonRacerCount(groupSize, parallelism = null) {
  const cap = parallelism === null ? 7 : Math.min(7, Math.max(1, parallelism));
  const n = Number.isFinite(groupSize) ? Math.max(0, Math.floor(groupSize)) : 0; /* loopnight31 */
  return Math.min(n, cap);
}

/* ---------- completion-payload accounting (contract §6.2/§6.3) ---------- */

/* loopnight29: a racer row is a bounded accounting record, not an
   arbitrary float — 1e308 tokens/cost summed to Infinity and settled
   as a non-finite charge. Cap each field at a generous ceiling. */
const num = (v, cap = 1e12) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, cap) : 0);

// Whitelist-parse one racer row; null when the row is unusable (the
// framework's own derivation drops bad rows the same way).
export function sanitizeMarathonRacer(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  if (typeof r.entryId !== 'string' || !r.entryId || r.entryId.length > 64) return null;
  if (!MARATHON_OUTCOMES.has(r.outcome)) return null;
  const inputTokens = num(r.inputTokens);
  const outputTokens = num(r.outputTokens);
  return {
    entryId: r.entryId,
    model: cleanDisplayName(r.model, 200), /* loopnight29: bidi/surrogate-safe */
    outcome: r.outcome,
    modelCalls: Math.floor(num(r.modelCalls)),
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    cachedInputTokens: num(r.cachedInputTokens),
    cacheWriteInputTokens: num(r.cacheWriteInputTokens),
    costUsd: num(r.costUsd, 1e6),
  };
}

// Whitelist-parse the whole marathon block; null when absent or
// shapeless (a block with zero usable racer rows is no block at all —
// the caller then settles exactly as phase 1).
export function sanitizeMarathonBlock(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!Array.isArray(v.racers)) return null;
  const racers = [];
  const seen = new Set();
  /* loopnight31: junk rows never filled the 8 cap, so a huge
     racers array was scanned whole; bound the scan. */
  for (const r of v.racers.slice(0, 256)) {
    const row = sanitizeMarathonRacer(r);
    /* loopnight29: the same (entry, outcome) row twice double-charged
       the race; first row wins. */
    if (row && !seen.has(`${row.entryId}\0${row.outcome}`)) {
      seen.add(`${row.entryId}\0${row.outcome}`);
      racers.push(row);
    }
    if (racers.length >= MARATHON_MAX_RACERS) break;
  }
  if (!racers.length) return null;
  return {
    /* loopnight29: a winner that is not a racer is no winner. */
    winnerEntryId: typeof v.winnerEntryId === 'string' && racers.some((r) => r.entryId === v.winnerEntryId)
      ? v.winnerEntryId.slice(0, 64) : null,
    hardCutoff: v.hardCutoff === true,
    fellBack: v.fellBack === true,
    racers,
    ...(sanitizeMarathonVerification(v.verification)
      ? { verification: sanitizeMarathonVerification(v.verification) }
      : {}),
  };
}

const MARATHON_VERIFICATION_METHODS = new Set([
  'single-verified', 'consensus', 'judge', 'unsettled', 'cutoff-unverified', 'none',
]);
const MARATHON_VERIFICATION_DISPOSITIONS = new Set(['settled', 'unsettled', 'none']);

// Whitelist-parse the D4 verification sub-block; null when absent
// or shapeless (old payloads carry none — never invent one). The
// judge's burn rides the racers array as an outcome='verification'
// row, so charge sums already include it (conservation unchanged).
export function sanitizeMarathonVerification(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!MARATHON_VERIFICATION_METHODS.has(v.method)) return null;
  if (!MARATHON_VERIFICATION_DISPOSITIONS.has(v.disposition)) return null;
  return {
    tier: ['V1', 'V2', 'V3'].includes(v.tier) ? v.tier : 'V1',
    method: v.method,
    disposition: v.disposition,
    candidateEntryIds: Array.isArray(v.candidateEntryIds)
      ? [...new Set(v.candidateEntryIds.slice(0, 64).filter((x) => typeof x === 'string' && x && x.length <= 64))].slice(0, 8)
      : [], /* loopnight29 dedupe */
    rejected: Array.isArray(v.rejected)
      ? v.rejected.slice(0, 64)
          .filter((r) => r && typeof r === 'object' && typeof r.entryId === 'string' && r.entryId && r.reason === 'pseudo-tool-call')
          .map((r) => ({ entryId: r.entryId.slice(0, 64), reason: r.reason }))
          .slice(0, 8)
      : [],
    ...(typeof v.judgeEntryId === 'string' && v.judgeEntryId ? { judgeEntryId: v.judgeEntryId.slice(0, 64) } : {}),
    ...(Number.isInteger(v.parallelismCap) && v.parallelismCap >= 1 && v.parallelismCap <= 64
      ? { parallelismCap: v.parallelismCap }
      : {}),
  };
}

// The settlement view of a completion payload: when it carries a
// marathon block, the charge basis is the per-racer sums (each row
// priced under its own model by the framework book) and the top-level
// totals are the conservation check, not the price. Returns null for
// a non-marathon payload (phase-1 path, byte-for-byte).
export function marathonChargeOf(usage) {
  const block = sanitizeMarathonBlock(usage?.marathon);
  if (!block) return null;
  let costUsd = 0;
  let tokens = 0;
  for (const r of block.racers) { costUsd += r.costUsd; tokens += r.totalTokens; }
  costUsd = Math.round(costUsd * 1e8) / 1e8;
  const topCost = num(usage?.costUsd, 1e7); /* loopnight29 */
  const topTokens = num(usage?.totalTokens) || (num(usage?.inputTokens) + num(usage?.outputTokens));
  const mismatch = Math.abs(costUsd - topCost) > 0.000001 || tokens !== topTokens;
  return { block, costUsd, tokens, mismatch, topCostUsd: topCost, topTokens };
}
