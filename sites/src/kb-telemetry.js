// T-222 phase 1 (2026-12-04): keyboard-session geometry telemetry
// ingest for the /agent chat surface.
//
// Why this exists: four repair rounds for the phone keyboard dock
// (T-201/T-211/T-212/T-217) passed every headless box check and the
// user still sees the input jump on their iPhone — headless geometry
// cannot reproduce the real keyboard animation timing, so round five
// stops guessing. While a keyboard session runs, the client
// (wireAppHeight in public/agent-chat.js) buffers every geometry
// read it makes and flushes the batch here when the session ends;
// the next repair round works from the phone's real numbers.
//
// PRIVACY RED LINE: the payload is geometry ONLY — timestamps,
// viewport reads, the published --app-h/--app-ot values, and the
// focused field's element id. Input content, message text and page
// text are never collected: the sanitizer below re-projects every
// point onto a fixed field whitelist, so even a hostile or buggy
// client cannot smuggle content into the log. The route itself is
// sign-in + CSRF gated in src/hosted.js (POST /agent/hosted/
// telemetry/kb).
//
// Storage: one JSONL file per session batch under
// <data>/telemetry/, named kb-<stamp>-u<uid>-<rand>.jsonl. The
// first line is a meta record (uid, UA, receive time, session id);
// each following line is one point. Retention: files older than 7
// days are swept (throttled, at most one sweep per 10 minutes per
// process, riding on ingest writes).
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const KB_TEL_MAX_POINTS = 200;
export const KB_TEL_EVENTS = new Set(['init', 'focusin', 'focusout', 'resize', 'scroll', 'poll', 'flush']);
const RETENTION_MS = 7 * 24 * 3600 * 1000;
/* loopnight20: any signed-in account could POST batches in a loop
   and write one file per request forever (retention only swept
   >7d files) — same disk-fill shape as the Waffo capture, one
   login away. A keyboard session flushes once (plus hidden-page
   segments); 60/hour/user is far above real use, and the file
   cap keeps the directory bounded even across many accounts. */
export const KB_TEL_MAX_PER_USER_HOUR = 60;
export const KB_TEL_MAX_FILES = 1000;
const kbUserHits = new Map(); // uid -> [ts]

function num(v, lo, hi, digits = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const c = Math.min(hi, Math.max(lo, n));
  const f = 10 ** digits;
  return Math.round(c * f) / f;
}

function fieldId(v) {
  const s = typeof v === 'string' ? v : '';
  return /^[A-Za-z0-9_.:-]{0,64}$/.test(s) ? s : '';
}

// Re-project one raw point onto the whitelist. Returns null for
// anything that is not a plausible geometry read.
export function sanitizeKbPoint(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const t = num(raw.t, 0, 3600000);
  const vh = num(raw.vh, 0, 20000);
  if (t === null || vh === null) return null;
  return {
    t,
    ev: KB_TEL_EVENTS.has(raw.ev) ? raw.ev : 'poll',
    vh,
    ot: num(raw.ot, 0, 20000) ?? 0,
    sc: num(raw.sc, 0.1, 10, 3) ?? 1,
    ih: num(raw.ih, 0, 20000) ?? 0,
    ch: num(raw.ch, 0, 20000) ?? 0,
    ah: num(raw.ah, 0, 20000),
    ao: num(raw.ao, 0, 20000),
    fid: fieldId(raw.fid),
  };
}

// Validate + cap one session batch ({sid, wallStart, points}).
// Extra top-level fields are dropped by construction.
export function sanitizeKbBatch(body) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const sid = typeof b.sid === 'string' && /^[A-Za-z0-9-]{0,48}$/.test(b.sid) ? b.sid : '';
  const wallStart = num(b.wallStart, 0, 9999999999999) ?? 0;
  const rawPoints = Array.isArray(b.points) ? b.points : [];
  const points = [];
  /* loopnight31: invalid points never filled the 200 cap, so a
     huge junk array was scanned whole; bound the scan itself. */
  for (const raw of rawPoints.slice(0, KB_TEL_MAX_POINTS * 10)) {
    const p = sanitizeKbPoint(raw);
    if (p) points.push(p);
    if (points.length >= KB_TEL_MAX_POINTS) break;
  }
  return { sid, wallStart, points };
}

export function kbTelemetryDir(cfg) {
  return join(dirname(String(cfg.dbPath || '')), 'telemetry');
}

function sweepOld(dir, now) {
  // Unthrottled since loopnight20: the per-user rate bounds how
  // often this runs, and the file cap must hold continuously.
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  const live = [];
  for (const name of names) {
    if (!/^kb-.*\.jsonl$/.test(name)) continue;
    try {
      const st = statSync(join(dir, name));
      if (now - st.mtimeMs > RETENTION_MS) unlinkSync(join(dir, name));
      else live.push({ name, mtimeMs: st.mtimeMs });
    } catch { /* a file racing another sweep is not an error */ }
  }
  if (live.length > KB_TEL_MAX_FILES) {
    live.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const f of live.slice(0, live.length - KB_TEL_MAX_FILES)) {
      try { unlinkSync(join(dir, f.name)); } catch { /* raced */ }
    }
  }
}

// Persist one sanitized batch as its own JSONL file. Returns
// { file, stored } — the file NAME (not a path) for the report.
export function storeKbTelemetry(cfg, user, ua, batch) {
  const uid = Number(user.id) || 0;
  const nowMs = Date.now();
  const hits = (kbUserHits.get(uid) || []).filter((t) => nowMs - t < 3600 * 1000);
  if (hits.length >= KB_TEL_MAX_PER_USER_HOUR) {
    kbUserHits.set(uid, hits);
    return { file: null, stored: 0, skipped: true };
  }
  hits.push(nowMs);
  kbUserHits.delete(uid); kbUserHits.set(uid, hits);
  if (kbUserHits.size > 10000) kbUserHits.delete(kbUserHits.keys().next().value);
  const dir = kbTelemetryDir(cfg);
  mkdirSync(dir, { recursive: true });
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = `kb-${stamp}-u${Number(user.id) || 0}-${randomBytes(3).toString('hex')}.jsonl`;
  const meta = {
    kind: 'kb-telemetry', v: 1,
    uid: user.id,
    ua: String(ua || '').slice(0, 200),
    receivedAt: now.toISOString(),
    sid: batch.sid,
    wallStart: batch.wallStart,
    points: batch.points.length,
  };
  const lines = [JSON.stringify(meta), ...batch.points.map((p) => JSON.stringify(p))];
  writeFileSync(join(dir, file), lines.join('\n') + '\n', 'utf8');
  sweepOld(dir, now.getTime());
  return { file, stored: batch.points.length };
}
