// today1 (2026-12-20): bounded JSON body read for upstream/payment
// APIs (queue items 10/27/30). res.json() buffered an unbounded body
// from a third-party endpoint into memory; a broken/hostile upstream
// could OOM the sites process with one catalog/payment response.
// Reads the stream with a hard byte cap and cancels past it; stubs
// without a stream fall back to text() with the same cap checked.
// Returns parsed JSON or null (non-JSON / over cap / read failure) —
// callers already treat null as an honest not-ok, never as success.
export async function readBoundedJson(res, maxBytes = 2 * 1024 * 1024) {
  const cap = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 2 * 1024 * 1024;
  try {
    const declared = Number(res?.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > cap) {
      try { await res.body?.cancel?.(); } catch { /* already gone */ }
      return null;
    }
    if (res?.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value?.byteLength || 0;
        if (total > cap) {
          try { await reader.cancel(); } catch { /* already gone */ }
          return null;
        }
        chunks.push(value);
      }
      const buf = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
      return JSON.parse(new TextDecoder().decode(buf));
    }
    if (typeof res?.text === 'function') {
      const text = await res.text();
      if (typeof text !== 'string' || text.length > cap) return null;
      return JSON.parse(text);
    }
    if (typeof res?.json === 'function') return await res.json();
    return null;
  } catch { return null; }
}
