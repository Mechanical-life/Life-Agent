// Shared tier-card benefit rendering (T-231 B8): ONE component feeds
// the public /pricing cards, the in-place upgrade layer and the
// account subscription rows, so the three faces can never drift.
// Every number is read from billing.js (TIERS + TIER_BENEFITS) at
// render time; copy comes from the auth dictionary's upgFeat* rows.
// Progressive tiers render the "everything in {prev}, plus:" line
// with only the rows that CHANGE against the previous tier (credits,
// model bands, and any benefit that newly appears or grows); the
// free tier renders its full row set. A missing benefit field drops
// its row — never an empty check.
import { pick } from './i18n.js';
import { TIERS, TIER_ORDER, TIER_BENEFITS } from './billing.js';
import { BAND_RANK, displayNameForBand } from './brand.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const tierName = (t) => {
  const names = { free: 'Free', plus: 'Plus', pro: 'Pro', ultra: 'Ultra' };
  return Object.prototype.hasOwnProperty.call(names, t) ? names[t] : String(t ?? ''); /* loopnight32: 'constructor' tier */
};

// Monochrome line icons (24 viewBox, stroke currentColor — one icon
// family, no colour, no emoji). Benefit rows carry a check; the tier
// head carries its own mark.
const svg = (body) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICON_CHECK = svg('<path d="M4 12.5 9.5 18 20 6.5"/>');
export const TIER_ICONS = {
  free: svg('<circle cx="12" cy="12" r="8.5"/>'),
  plus: svg('<path d="M12 3v18M3 12h18"/>'),
  pro: svg('<path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/>'),
  ultra: svg('<path d="M12 2.5 14.8 8.6 21.5 9.3 16.5 13.8 18 20.4 12 16.9 6 20.4 7.5 13.8 2.5 9.3 9.2 8.6z"/>'),
};

const bandsFor = (maxBand) => (!Object.prototype.hasOwnProperty.call(BAND_RANK, maxBand) ? [] /* loopnight32 */
  : ['economy', 'mainstream', 'flagship']
    .filter((b) => BAND_RANK[b] <= BAND_RANK[maxBand])
    .map((b) => displayNameForBand(b)));

// The benefit rows for one tier as plain strings (auth-dictionary
// copy, TIERS/TIER_BENEFITS numbers). `delta` against the previous
// tier when one exists; the free tier (no previous) lists in full.
// Row identity is stable so delta detection compares facts, not copy.
function rowsFor(lang, tier) {
  const l = pick('auth', lang);
  const plan = Object.prototype.hasOwnProperty.call(TIERS, tier) ? TIERS[tier] : null; /* loopnight32 */
  const ben = Object.prototype.hasOwnProperty.call(TIER_BENEFITS, tier) ? TIER_BENEFITS[tier] : null;
  if (!plan || !ben) return [];
  const tpl = (v) => (typeof v === 'string' ? v : ''); /* loopnight32: missing dict row crashed .replace */
  const rows = [{ id: 'credits', text: tpl(l.upgFeatCreditsT).replace('{n}', plan.roundCredits) }];
  const bands = bandsFor(plan.maxBand);
  if (bands.length) {
    rows.push({ id: 'models', text: tpl(l.upgFeatModelsT).replace('{models}', bands.join(' · ')) });
  }
  // The daily-run cap lifting is itself a benefit change: paid tiers
  // state "no daily limit" explicitly so the Plus delta against Free
  // shows the cap disappearing instead of silently dropping the row
  // (dual-review fix, 2026-12-09).
  if (ben.dailyRuns !== null && ben.dailyRuns !== undefined) {
    rows.push({ id: 'dailyRuns', text: tpl(l.upgFeatDailyRunsT).replace('{n}', ben.dailyRuns) });
  } else if (tier !== 'free') {
    rows.push({ id: 'dailyRuns', text: tpl(l.upgFeatDailyRunsNone) });
  }
  if (ben.secretary) rows.push({ id: 'secretary', text: tpl(l.upgFeatSecretary) });
  if (ben.marathonParallel === null) {
    rows.push({ id: 'marathon', text: tpl(l.upgFeatMarathonUnlimited) });
  } else if (typeof ben.marathonParallel === 'number' && ben.marathonParallel > 1) {
    rows.push({ id: 'marathon', text: tpl(l.upgFeatMarathonT).replace('{n}', ben.marathonParallel) });
  }
  if (ben.deductionUnthrottled) rows.push({ id: 'deduction', text: tpl(l.upgFeatDeductionFull) });
  return rows.filter((r) => r.text); /* loopnight32: no empty check rows */
}

export function tierBenefitRowsFull(lang, tier) {
  return rowsFor(lang, tier);
}

// Delta rows against the previous tier (full set for the free tier).
export function tierBenefitRows(lang, tier) {
  const rows = rowsFor(lang, tier);
  const prev = TIER_ORDER[TIER_ORDER.indexOf(tier) - 1];
  if (!prev) return rows;
  const prevTexts = new Map(rowsFor(lang, prev).map((r) => [r.id, r.text]));
  return rows.filter((r) => prevTexts.get(r.id) !== r.text);
}

// Check-list HTML for a tier card / upgrade panel. `includes` renders
// the progressive "everything in {prev}, plus:" line above the delta
// rows. Callers pass includes:false for the viewer's CURRENT tier:
// that card renders the FULL row set with no includes line — the
// viewer already owns the whole tier, so a previous-tier delta
// would misstate what they have (dual-review fix, 2026-12-09).
export function tierBenefitsHtml(lang, tier, { includes = true } = {}) {
  const l = pick('auth', lang);
  const prev = TIER_ORDER[TIER_ORDER.indexOf(tier) - 1];
  const inc = includes && prev
    ? `<p class="bw-tier-inc">${esc((typeof l.upgIncludesT === 'string' ? l.upgIncludesT : '').replace('{tier}', tierName(prev)))}</p>` : '';
  const items = (includes ? tierBenefitRows(lang, tier) : tierBenefitRowsFull(lang, tier))
    .map((r) => `<li>${ICON_CHECK}<span>${esc(r.text)}</span></li>`).join('');
  return `${inc}<ul class="bw-tier-feats">${items}</ul>`;
}
