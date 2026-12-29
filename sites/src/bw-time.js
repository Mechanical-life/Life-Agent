// Shared server-rendered timestamp (loopnight88).
//
// Every server page used to print raw UTC (toISOString().slice) or the
// server's own timezone (toLocaleString('zh-CN') on a US host) with no
// label — a Shanghai user read account sessions, wallet ledger, forum
// dates, HQ audit rows 8 hours off, and dates flipped a day near
// midnight. Round 9 fixed this for group chat only (data-bw-ts +
// client rewrite); this is that pattern for every chrome page:
// bwTs() emits a <time> whose text is the old UTC shape (no-JS /
// pre-rewrite fallback, unchanged layout) and app.js rewrites it to
// the reader's local wall time on load. Kinds: 'datetime' (default),
// 'date', 'time'. Invalid / empty input renders '' exactly like the
// fmt helpers it replaces (loopnight12 guard preserved).
const toDate = (ts) => {
  if (ts == null || ts === '' || ts === 0) return null;
  // loopcont15: a bare YYYY-MM-DD is a calendar date, not UTC midnight —
  // anchor at UTC noon so the client rewrite keeps the same local date
  // in every timezone from UTC-12 to UTC+12.
  if (typeof ts === 'string') {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ts.trim());
    if (dm) {
      const d = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3], 12));
      /* loop125: Date.UTC rolls 2026-02-31 to Mar 3 / month 13 to next
         year — a stored calendar date must round-trip or render ''. */
      if (!Number.isFinite(d.getTime())) return null;
      return d.getUTCFullYear() === +dm[1] && d.getUTCMonth() === +dm[2] - 1
        && d.getUTCDate() === +dm[3] ? d : null;
    }
  }
  // new Date('1766123400000') is Invalid — numeric strings are epoch.
  // loopcont15: second-scale epochs (1e9..2e10, e.g. Telegram/upstream
  // dates) are seconds, not 1970 ms; real ms stamps are ~1.7e12.
  let v = typeof ts === 'string' && /^-?\d+$/.test(ts.trim()) ? Number(ts) : ts;
  if (typeof v === 'number' && Math.abs(v) >= 1e9 && Math.abs(v) < 2e10) v *= 1000;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) && d.getTime() !== 0 ? d : null;
};

export function bwTs(ts, kind = 'datetime') {
  const d = toDate(ts);
  if (!d) return '';
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return '';
  const iso = d.toISOString();
  /* loop125: kind was interpolated into the attribute unescaped (callers
     pass literals today; the leaf must not trust that), and toISOString
     slice garbles years outside 0000-9999 ('+010000-01-0'). Whitelist
     the kind, format the fallback text from UTC components. */
  const fmt = kind === 'date' || kind === 'time' ? kind : 'datetime';
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const ymd = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const text = fmt === 'date' ? ymd : fmt === 'time' ? hm : `${ymd} ${hm}`;
  return `<time data-bw-ts="${ms}" data-bw-ts-fmt="${fmt}" datetime="${iso}">${text}</time>`;
}

// For the no-JS component shell (CSP forbids scripts): an explicit
// UTC label instead of a bare ISO string with a trailing Z.
export function bwUtcText(ts) {
  const d = toDate(ts);
  if (!d) return '';
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
