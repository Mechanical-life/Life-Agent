// Shared search folding (loopnight37): the server-side searches
// (file library, skill catalogue) were plain lowercase-includes —
// "cafe" missed "café", fullwidth queries missed everything, and a
// multi-word query only matched adjacent words in one order, while
// every client search already folded accents. One fold + token-AND
// hit test, mirroring the client foldSearch/searchHit copies.
export function foldSearch(s) {
  return String(s || '').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, '')
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
    .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th')
    .replace(/ı/g, 'i').replace(/ŋ/g, 'n').replace(/ħ/g, 'h').replace(/ŧ/g, 't')
    .replace(/ƒ/g, 'f').replace(/ə/g, 'e');
}
// q must already be folded; every whitespace token must appear.
export function searchHit(hay, q) {
  if (!q) return true;
  const h = foldSearch(hay);
  return q.split(/\s+/).every((tok) => !tok || h.includes(tok));
}
