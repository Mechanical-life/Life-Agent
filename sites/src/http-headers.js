// loopnight15: upstream header passthrough hygiene. Several download
// faces forwarded the framework/gateway Content-Disposition and
// Content-Type verbatim. A workspace file with a CJK name makes the
// framework emit filename="<CJK>.pdf", and Node's writeHead throws
// ERR_INVALID_CHAR on any header char above latin1 — the download
// 500s instead of downloading (verified locally). A quote in the
// name likewise breaks the quoted-string. So: parse the upstream
// disposition, keep only its type (inline/attachment) and filename,
// and re-emit RFC 6266 form — ASCII fallback plus filename*=UTF-8''.
// Bidi/zero-width/control chars are stripped from the name (a file
// called "report<U+202E>fdp.exe" must not visually become a PDF in
// the save dialog), path separators and Windows-hostile chars are
// folded, reserved device stems (CON/PRN/AUX/NUL/COM1..) are
// prefixed, and the name is capped by code points.
/* loopnight38: + tag chars (U+E0000-E007F) and Hangul/Khmer fillers,
   the loopnight37 name-clean family — invisible payload in a save
   dialog filename is the same spoof as in a display name. */
const STRIP_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}]/gu;
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const RESERVED_RE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i; /* loopnight38: COM0/LPT0 + superscript forms are reserved on Windows too */
export function cleanFileName(v, fallback = 'download') {
  let name = typeof v === 'string' ? v : '';
  name = name.split(/[\\/]/).pop() || '';
  name = name.replace(STRIP_RE, '').replace(LONE_SURROGATE_RE, '')
    .replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim()
    .replace(/^[. ]+/, '').replace(/[. ]+$/, '');
  /* loopnight38: extract the extension BEFORE any cap — the old
     160-char slice ate '.pdf' off long names entirely, and 160 CJK
     chars = ~480 UTF-8 bytes, past the 255-byte filename limit on
     Linux/Android, so the save simply failed. Cap stem by chars
     and bytes, keep the extension (what the OS/user identify by). */
  {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : '';
    let stem = (ext ? name.slice(0, dot) : name).replace(/[. ]+$/, '');
    stem = Array.from(stem).slice(0, 160 - Array.from(ext).length).join('').replace(/[. ]+$/, '');
    while (stem && Buffer.byteLength(stem + ext, 'utf8') > 200) stem = Array.from(stem).slice(0, -1).join('');
    name = (stem + ext).replace(/[. ]+$/, '');
  }
  if (!name) return fallback === 'download' ? fallback : cleanFileName(fallback); /* loopnight31: fallback rode headers uncleaned */
  if (RESERVED_RE.test(name)) name = '_' + name;
  return name;
}
export function attachmentDisposition(name, type = 'attachment') {
  const fn = cleanFileName(name);
  const t = type === 'inline' ? 'inline' : 'attachment';
  if (/^[\x20-\x7E]+$/.test(fn)) return `${t}; filename="${fn}"`;
  const ascii = fn.replace(/[^\x20-\x7E]/g, '_');
  const star = encodeURIComponent(fn).replace(/['()*!]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `${t}; filename="${ascii}"; filename*=UTF-8''${star}`;
}
export function safeContentDisposition(v) {
  if (typeof v !== 'string' || !v) return '';
  /* loop121: 'inline-x' is an unknown disposition token, not inline
     (\b matched the hyphen). Only the exact token counts. */
  const type = /^\s*inline\s*(?:;|$)/i.test(v) ? 'inline' : 'attachment';
  let name = '';
  const star = /filename\*\s*=\s*([^;]+)/i.exec(v);
  if (star) {
    const raw = star[1].trim().replace(/^"|"$/g, '');
    /* loopnight40: RFC 5987 is charset'language'value — the old
       split("''") only handled the empty-language form, so
       UTF-8'en'%E2%82%AC... rode through as the literal encoded
       string, and an ISO-8859-1 name (%E9) failed decodeURIComponent
       and also stayed literal. */
    const ext = /^([^']*)'[^']*'(.*)$/.exec(raw);
    if (ext) {
      const charset = ext[1].trim().toLowerCase();
      if (charset === 'iso-8859-1' || charset === 'latin1') {
        name = ext[2].replace(/%([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
      } else {
        /* loop121: an undecodable filename* (truncated UTF-8) stayed
           as the literal %XX name and shadowed a valid filename=
           beside it; drop it so the fallback below can run. */
        try { name = decodeURIComponent(ext[2]); } catch { name = ''; }
      }
    } else {
      try { name = decodeURIComponent(raw); } catch { name = ''; }
    }
  }
  if (!name) {
    const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(v);
    if (quoted) name = quoted[1].replace(/\\(.)/g, '$1');
    else {
      const token = /filename\s*=\s*([^;\s]+)/i.exec(v);
      if (token) name = token[1];
    }
  }
  return attachmentDisposition(name || 'download', type);
}
const TOKEN = "[!#$%&'*+\-.^_`|~0-9A-Za-z]+";
const CONTENT_TYPE_RE = new RegExp(`^${TOKEN}/${TOKEN}(?:\\s*;\\s*${TOKEN}=(?:${TOKEN}|"[^"\\\\\\r\\n]*"))*$`);
export function safeContentType(v, fallback = 'application/octet-stream') {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length <= 200 && CONTENT_TYPE_RE.test(s) ? s : fallback;
}
// Printable-ASCII only, for small upstream marker headers.
export function safeHeaderValue(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^[\x20-\x7E]{1,200}$/.test(s) ? s : '';
}

/* loopcont30: pure downloads. Cloudflare Web Analytics auto-injects
   its insights <script> into text/html responses — a downloaded
   .html came back 14B -> 381B with a beacon the file never had
   (test-account H29/K41). A download face is not a page: HTML/XHTML
   payloads ship as application/octet-stream + attachment +
   no-transform + nosniff, so no edge transform can rewrite the
   bytes. Preview faces fetch the body as text and are unaffected;
   the filename keeps its .html extension. */
export function isHtmlContentType(v) {
  return /^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(String(v || ''));
}
/* loop114: html was not the only active type riding inline —
   an upload named .txt but declared image/svg+xml (or text/xml
   carrying XHTML) passed pureDownloadHeaders as inline SVG/XML
   on the app origin: stored XSS by rename. Every script-bearing
   type ships octet-stream + attachment, like html already did. */
/* loop121: image/svg (no +xml), x-html spellings and MHTML
   (multipart/related, message/rfc822) are script-bearing in some
   engines and rode inline like html did before loop114. */
const ACTIVE_CONTENT_TYPE_RE = /^\s*(?:text\/html|text\/x-html|application\/x-html|application\/xhtml(?:\+xml)?|image\/svg(?:\+xml)?|text\/xml|application\/xml|text\/xsl|application\/xslt\+xml|text\/javascript|application\/javascript|text\/ecmascript|multipart\/related|message\/rfc822)\b/i;
export function isActiveContentType(v) {
  return ACTIVE_CONTENT_TYPE_RE.test(String(v || ''));
}
export function pureDownloadHeaders(contentType, disposition) {
  const html = isActiveContentType(contentType);
  const cd = safeContentDisposition(disposition);
  const headers = {
    'Content-Type': html ? 'application/octet-stream' : safeContentType(contentType),
    'Cache-Control': 'no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
  };
  if (html) {
    // Force attachment even if upstream said inline: an inline
    // octet-stream is a download anyway, say so honestly.
    const name = cd ? cd.replace(/^inline\b/i, 'attachment') : 'attachment; filename="download.html"';
    headers['Content-Disposition'] = name;
  } else if (cd) headers['Content-Disposition'] = cd;
  return headers;
}
