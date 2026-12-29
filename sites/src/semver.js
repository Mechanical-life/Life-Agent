// Shared strict-semver helpers (x.y.z only). Single source for the market
// catalogue picker, the order pricing picker and the submission screener —
// all three must agree on which row is "the latest version" of a plugin.
export function parseSemverParts(v) {
  /* loopnight25: unbounded digits parse to Infinity and cmpSemver
     returned NaN (Infinity-Infinity), making latest-version sorts
     arbitrary. Ten digits stay exact in a double. */
  const m = /^(\d{1,10})\.(\d{1,10})\.(\d{1,10})$/.exec(String(v || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export function cmpSemver(a, b) {
  const pa = parseSemverParts(a) || [0, 0, 0];
  const pb = parseSemverParts(b) || [0, 0, 0];
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}
