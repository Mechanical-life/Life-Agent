// loopnight14: identity-name hygiene. Display/bot/group/client names
// are shown to other people (community, group room, OAuth consent),
// so bidi override/isolate controls, zero-width and C0/C1 controls
// must never ride in them: U+202E can visually reverse a name into
// impersonating a trusted one on the consent/community surface, and
// a newline in a name forges lines wherever the name is logged.
// Truncation counts code points, so an emoji at the boundary is
// dropped whole instead of leaving a lone surrogate in the DB.
// ZWNJ/ZWJ are kept (Persian/Arabic orthography, emoji sequences).
/* loopnight37: Unicode tag chars (U+E0000-E007F, invisible payload
   carriers), Hangul/Khmer fillers and U+034F/U+180E also ride names
   invisibly — same impersonation class as the bidi controls. */
/* loop125: invisible operators (U+2061-2064), deprecated format
   (U+206A-206F), interlinear annotation (U+FFF9-FFFB), Mongolian vowel
   separators (U+180B-180D), shorthand/musical format (U+1BCA0-1BCA3,
   U+1D173-1D182) rode names invisibly — same impersonation class. */
const STRIP_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D182}]/gu;
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/* loopnight23: code-unit truncation of user text (message bodies,
   share snapshots, provider payloads) could split a surrogate pair
   at the cap, leaving a lone surrogate that renders as U+FFFD in the
   DB, throws in encodeURIComponent, and can make a provider reject
   the whole payload. Cap by code units (the budget callers sized),
   then drop a split pair / pre-existing lone surrogates. */
export function truncateChars(v, max) {
  const s = String(v ?? '');
  /* loop125: a NaN cap compared false and left user text unbounded —
     fail closed; Infinity stays an explicit no-cap. */
  const cap = Number.isNaN(max) ? 0 : max;
  const capped = s.length > cap ? s.slice(0, Math.max(0, cap)) : s;
  return capped.replace(LONE_SURROGATE_RE, '');
}
/* loopnight29: multiline display text (approval summaries) keeps its
   line breaks but must not carry bidi overrides / zero-width / C0-C1
   controls that visually forge the text a user approves. */
const STRIP_KEEP_NL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D182}]/gu;
export function stripBidiControls(v, max = 4000) {
  if (typeof v !== 'string') return '';
  /* loopnight35: STRIP_RE spans \u0000-\u001F, which includes \n —
     approval summaries had their lines glued together with no space
     ('line1line2') despite the keep-line-breaks contract above. */
  return truncateChars(v.replace(/\r\n?/g, '\n').replace(STRIP_KEEP_NL_RE, '').replace(/[^\S\n]+/g, ' '), max);
}
export function cleanDisplayName(v, max = 40) {
  if (typeof v !== 'string') return '';
  /* loop125: a name of only variation selectors / a leading combining
     mark renders invisible or on a dotted circle — strip leading marks
     and standalone VS (VS after a base char, e.g. heart+VS16, stays). */
  const cleaned = v.replace(/[\t\n\r\f\v]+/g, ' ').replace(STRIP_RE, '').replace(LONE_SURROGATE_RE, '').replace(/\s+/g, ' ').trim()
    .replace(/^[\p{M}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/u, '').replace(/(\s)[\p{M}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/gu, '$1').trim()
    .replace(/^[\p{M}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/u, '').replace(/\s+/g, ' ').trim();
  return Array.from(cleaned).slice(0, Math.max(0, max)).join('').replace(/[\s\u200C\u200D]+$/, '');
}
