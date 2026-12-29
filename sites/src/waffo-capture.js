// T-224 (2026-12-05): forensic capture of REAL Waffo webhook deliveries.
//
// Why: T-221 repaired the flattened webhook public key and every
// synthetic test event verified — yet the first real payment after
// the repair (order BWMX96V9CRC4AD5AC2DA4B) was still 401'd twice by
// QStash delivery. Self-made events agree with the implementation by
// construction, so they can never prove what the real delivery looks
// like. The webhook face therefore persists every real delivery —
// raw headers exactly as received (req.rawHeaders preserves casing
// and order) and the raw body untouched — next to the verifier's
// verdict, so the fix is made against real bytes and the captured
// event can be replayed through the handler to prove it lands.
//
// Storage: one JSON file per delivery under <data>/telemetry/,
// mode 0600, named waffo-capture-<stamp>-<rand>.json. Retention:
// files older than 7 days are swept (throttled, riding on writes).
// The capture holds the delivery's own signature header (that is the
// evidence) but never any of OUR key material.
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

const RETENTION_MS = 7 * 24 * 3600 * 1000;
/* loopnight20: capture runs BEFORE signature verdicts on a public
   face, so an unauthenticated sender could write one ~256KB file
   per request forever (retention only swept >7d files) and fill
   the disk / inode table, each write synchronous on the event
   loop. Forensics is best-effort by design: bound it. Real volume
   is ~10 files/week; 120/hour global + 30/hour per remote is far
   above any retry storm (3 retries/event), and exhausting the
   budget only skips capture — the webhook itself still processes. */
export const WAFFO_CAPTURE_MAX_PER_HOUR = 120;
export const WAFFO_CAPTURE_MAX_PER_REMOTE_HOUR = 30;
export const WAFFO_CAPTURE_MAX_FILES = 300;
let captureWindowStart = 0;
let captureWindowCount = 0;
const captureRemoteCounts = new Map(); // remote -> count in window

export function waffoCaptureDir(cfg) {
  return join(dirname(String(cfg.dbPath || '')), 'telemetry');
}

function sweepOld(dir, now) {
  // Unthrottled since loopnight20: the capture budget bounds how
  // often this runs, and the file cap must hold continuously.
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  const live = [];
  for (const name of names) {
    if (!/^waffo-capture-.*\.json$/.test(name)) continue;
    try {
      const st = statSync(join(dir, name));
      if (now - st.mtimeMs > RETENTION_MS) unlinkSync(join(dir, name));
      else live.push({ name, mtimeMs: st.mtimeMs });
    } catch { /* a file racing another sweep is not an error */ }
  }
  if (live.length > WAFFO_CAPTURE_MAX_FILES) {
    live.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const f of live.slice(0, live.length - WAFFO_CAPTURE_MAX_FILES)) {
      try { unlinkSync(join(dir, f.name)); } catch { /* raced */ }
    }
  }
}

// Persist one delivery record verbatim. Returns { file } — the file
// NAME (not a path). Callers must treat failures as non-fatal: the
// capture serves the webhook face, never the other way round.
export function storeWaffoCapture(cfg, record, nowMs = Date.now()) {
  if (nowMs - captureWindowStart >= 3600 * 1000) {
    captureWindowStart = nowMs; captureWindowCount = 0; captureRemoteCounts.clear();
  }
  const remote = String(record?.remote || '');
  if (captureWindowCount >= WAFFO_CAPTURE_MAX_PER_HOUR
    || (captureRemoteCounts.get(remote) || 0) >= WAFFO_CAPTURE_MAX_PER_REMOTE_HOUR) {
    return { file: null, skipped: true };
  }
  captureWindowCount += 1;
  if (captureRemoteCounts.size < 10000 || captureRemoteCounts.has(remote)) {
    captureRemoteCounts.set(remote, (captureRemoteCounts.get(remote) || 0) + 1);
  }
  const dir = waffoCaptureDir(cfg);
  mkdirSync(dir, { recursive: true });
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = `waffo-capture-${stamp}-${randomBytes(3).toString('hex')}.json`;
  writeFileSync(join(dir, file), JSON.stringify(record, null, 1) + '\n', { encoding: 'utf8', mode: 0o600 });
  sweepOld(dir, now.getTime());
  return { file };
}
