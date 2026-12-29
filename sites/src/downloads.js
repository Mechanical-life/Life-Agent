// Bundled release downloads (T-85): the Bot Work framework package ships
// inside the site package under downloads/ and is served by an explicit
// route on the bute host — it is NOT part of public/, so no static path
// can reach it and the download always carries the right headers.
//
// Honesty rules:
// - size and SHA-256 shown on the bute page are computed from the actual
//   file bytes (first read, then cached), never hand-copied values, so
//   the published checksum can never drift from the served bytes.
// - Fail-closed: if the manifest or the package file is missing/corrupt,
//   the release simply does not exist — the bute page falls back to its
//   "coming soon" card and the download route 404s. No dead buttons.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, createReadStream, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path'; /* loopnight31 */
import { fileURLToPath } from 'node:url';
import { attachmentDisposition } from './http-headers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Test/ops override: point at another directory to exercise the
// fail-closed states without touching the shipped files.
export function downloadsDir() {
  return process.env.BW_DOWNLOADS_DIR || join(ROOT, 'downloads');
}

let cache = null; // { at, dir, entries: [...], byRoute: Map }

function load() {
  const dir = downloadsDir();
  try {
    const meta = JSON.parse(readFileSync(join(dir, 'releases.json'), 'utf8'));
    const entries = [];
    const byRoute = new Map();
    for (const r of (Array.isArray(meta.releases) ? meta.releases : []).slice(0, 100)) { /* loopnight31: bounded manifest */
      if (!r || typeof r.file !== 'string' || typeof r.route !== 'string') continue;
      if (!r.route.startsWith('/') || r.route.length > 300 || byRoute.has(r.route)) continue;
      /* loopnight31: a manifest file entry must stay inside the
         downloads dir — '../' entries served arbitrary files on
         the public download route. */
      const filePath = resolve(dir, r.file);
      if (!filePath.startsWith(resolve(dir) + sep)) continue;
      if (!existsSync(filePath)) continue; // fail-closed: no file, no release
      /* loopnight14: state() re-checks once a minute; re-reading and
         re-hashing the whole package synchronously on every check
         blocked the event loop for the full read+sha256 of an
         11MB file whenever the bute/manifest surface was polled.
         Size+mtime key the cached digest; bytes are only read when
         the file actually changed. */
      const st = statSync(filePath);
      const prev = cache?.byRoute?.get(r.route);
      const sha256 = prev && prev.filePath === filePath && prev.size === st.size && prev.mtimeMs === st.mtimeMs
        ? prev.sha256
        : createHash('sha256').update(readFileSync(filePath)).digest('hex');
      const entry = {
        name: String(r.name || 'Bot Work Framework').slice(0, 120), /* loopnight31: manifest fields are strings or defaults */
        version: String(r.version || '').slice(0, 40),
        platform: String(r.platform || '').slice(0, 40),
        releasedAt: String(r.releasedAt || '').slice(0, 40),
        route: r.route,
        file: r.file,
        filePath,
        size: st.size,
        mtimeMs: st.mtimeMs,
        sha256,
      };
      entries.push(entry);
      byRoute.set(r.route, entry);
    }
    return { at: Date.now(), entries, byRoute };
  } catch {
    return { at: Date.now(), entries: [], byRoute: new Map() };
  }
}

function state() {
  // The shipped files only change with a redeploy (process restart), but
  // re-check cheaply once a minute so a hot-fixed file is picked up. The
  // cache is keyed by directory so the BW_DOWNLOADS_DIR override (tests /
  // ops drills of the fail-closed states) takes effect immediately.
  const dir = downloadsDir();
  if (!cache || cache.dir !== dir || Date.now() - cache.at > 60000) { cache = load(); cache.dir = dir; }
  return cache;
}

// Release entries in the buildManifest() shape (pages-sites.js), one per
// line: the same framework package is listed on the user line ('client')
// and on the volunteer node line ('node') — one artifact, two audiences.
export function bundledManifestReleases() {
  const out = [];
  for (const e of state().entries) {
    for (const line of ['client', 'node']) {
      out.push({
        name: e.name, version: e.version, platform: e.platform,
        url: e.route, sha256: e.sha256, size: e.size,
        releasedAt: e.releasedAt, notes: '', line, security: false,
        bundled: true,
      });
    }
  }
  return out;
}

// Update feed surface (B1-L5, first published 2026-12-01): the framework
// update checker polls {feedBase}/feed-{ring}.json with feedBase defaulting
// to https://botswork.me/download/updates, and then downloads the signed
// update package JSON the feed points at. Both live under downloads/
// updates/ and are served here — fail-closed and name-locked: only a
// plain *.json file name that actually exists in the updates dir is
// served (no traversal, no listing, no other extensions). The bytes are
// produced by tools/build-update-feed.mjs from the shipped framework
// release; the feed's version is the framework RUNTIME version line
// (BOTWORK_VERSION), not the product version — see that script's header.
/* loopnight14: update packages are ~28MB JSON. The old path
   readFileSync + sha256 of the whole file on EVERY request, on a
   public unauthenticated route — one poll loop could pin the event
   loop and multiply memory per concurrent download. Stream the
   bytes, cache the digest by size+mtime, and give the read stream
   an error handler (an unhandled stream 'error' crashes the
   process). */
const updateShaCache = new Map(); // file -> {size, mtimeMs, sha256}
function sha256OfFile(filePath, st) {
  const hit = updateShaCache.get(filePath);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.sha256;
  const sha256 = createHash('sha256').update(readFileSync(filePath)).digest('hex');
  if (updateShaCache.size > 32) updateShaCache.clear();
  updateShaCache.set(filePath, { size: st.size, mtimeMs: st.mtimeMs, sha256 });
  return sha256;
}
/* loopnight15: these faces had no Range at all — an interrupted
   28MB update-package download restarted from byte zero, and no
   validator was issued for revalidation. The sha256 we already
   publish is the strong ETag; If-Range accepts it (or the mtime
   date), anything else gets the full body rather than a slice of a
   replaced file spliced onto old bytes (loopnight14 package rule). */
function etagMatches(header, etag) {
  if (!header || !etag) return false;
  return String(header).split(',').some((t) => {
    const v = t.trim().replace(/^W\//, '');
    return v === '*' || v === etag;
  });
}
function streamFile(ctx, filePath, headers, st, etag) {
  const lastModified = new Date(st.mtimeMs).toUTCString();
  const base = { ...headers, 'Accept-Ranges': 'bytes', ETag: etag, 'Last-Modified': lastModified };
  if (etagMatches(ctx.req?.headers?.['if-none-match'], etag)) {
    ctx.res.writeHead(304, base); ctx.res.end(); return;
  }
  /* loopcont24: date-only revalidators (no ETag) re-downloaded the
     whole update package every poll. If-Modified-Since at/after
     the mtime second is a 304, future dates never bless (the
     static package face's loopnight40 rule); Range requests keep
     the If-Range path below. */
  if (!ctx.req?.headers?.['if-none-match'] && !ctx.req?.headers?.range) {
    const ims24 = Date.parse(ctx.req?.headers?.['if-modified-since'] || '');
    if (Number.isFinite(ims24) && ims24 <= Date.now() + 60000
      && Math.floor(st.mtimeMs / 1000) <= Math.floor(ims24 / 1000)) {
      ctx.res.writeHead(304, base); ctx.res.end(); return;
    }
  }
  let start = 0, end = st.size - 1, status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(ctx.req?.headers?.range || '');
  const ifRange = ctx.req?.headers?.['if-range'];
  /* loopnight38: If-Range uses STRONG comparison — a weak validator
     (W/"...") must not match, or a range slice can splice onto
     bytes the client never validated. */
  const ifRangeOk = !ifRange || ifRange.trim() === etag || (() => {
    const t = Date.parse(ifRange);
    /* loopnight40: date form is strong comparison too — exact
       Last-Modified second, not any later date. */
    return Number.isFinite(t) && Math.floor(st.mtimeMs / 1000) === Math.floor(t / 1000);
  })();
  if (range && (range[1] || range[2]) && ifRangeOk && st.size > 0) {
    if ((range[1] && parseInt(range[1], 10) >= st.size)
      || (!range[1] && range[2] && parseInt(range[2], 10) === 0)) {
      ctx.res.writeHead(416, { ...base, 'Content-Range': `bytes */${st.size}` });
      ctx.res.end(); return;
    }
    if (range[1]) start = Math.min(parseInt(range[1], 10), st.size - 1);
    if (range[2]) end = Math.min(parseInt(range[2], 10), st.size - 1);
    if (!range[1] && range[2]) { start = Math.max(0, st.size - parseInt(range[2], 10)); end = st.size - 1; }
    if (start > end) {
      ctx.res.writeHead(416, { ...base, 'Content-Range': `bytes */${st.size}` });
      ctx.res.end(); return;
    }
    status = 206;
  }
  const out = { ...base, 'Content-Length': Math.max(0, end - start + 1),
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${st.size}` } : {}) };
  /* loopnight17: a zero-byte artifact made createReadStream({end:-1})
     throw ERR_OUT_OF_RANGE synchronously — a 500 (or worse) instead
     of an empty download. */
  if (ctx.req?.method === 'HEAD' || st.size === 0) { ctx.res.writeHead(status, out); ctx.res.end(); return; }
  const rs = createReadStream(filePath, { start, end });
  rs.on('error', () => { try { ctx.res.destroy(); } catch { /* already gone */ } });
  /* loopnight31: a client that disconnects mid-package left the
     read stream (and fd) running to EOF; destroy it on close. */
  ctx.res.on('close', () => { try { rs.destroy(); } catch { /* gone */ } });
  ctx.res.writeHead(status, out);
  rs.pipe(ctx.res);
}
export function serveUpdateFile(ctx, path) {
  const m = /^\/download\/updates\/([A-Za-z0-9][A-Za-z0-9._-]*\.json)$/.exec(path);
  if (!m) return false;
  const filePath = join(downloadsDir(), 'updates', m[1]);
  let st;
  try { st = statSync(filePath); if (!st.isFile()) return false; } catch { return false; }
  const sha = sha256OfFile(filePath, st);
  streamFile(ctx, filePath, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-SHA256': sha,
  }, st, `"${sha}"`);
  return true;
}

// Serve a bundled download route. Returns true when the route matched a
// live release (response fully written); false when it is not a download
// route or the artifact is gone (caller renders its normal 404).
export function serveDownload(ctx, path) {
  const e = state().byRoute.get(path);
  if (!e) return false;
  let st;
  try { st = statSync(e.filePath); if (!st.isFile()) return false; } catch { return false; }
  /* loopnight14: stream instead of buffering the whole package
     synchronously per download (see serveUpdateFile). The digest
     still comes from state()'s size+mtime-keyed cache. */
  /* Digest of the bytes actually on disk now (the state() cache can
     be a minute stale after a hot-fix); the ETag must name them. */
  const sha = sha256OfFile(e.filePath, st);
  /* loopcont24: Content-Type was zip for every artifact shape. */
  const ext24 = String(e.file || '').toLowerCase().match(/\.(zip|apk|json|tar\.gz|tgz|gz)$/)?.[1] || '';
  const type24 = ext24 === 'apk' ? 'application/vnd.android.package-archive'
    : ext24 === 'json' ? 'application/json'
    : ext24 === 'gz' || ext24 === 'tgz' || ext24 === 'tar.gz' ? 'application/gzip'
    : 'application/zip';
  streamFile(ctx, e.filePath, {
    'Content-Type': type24,
    'Content-Disposition': attachmentDisposition(e.file),
    'Cache-Control': 'no-store',
    'X-Content-SHA256': sha,
  }, st, `"${sha}"`);
  return true;
}
