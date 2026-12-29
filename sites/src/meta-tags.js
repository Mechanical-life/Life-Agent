// Linear <meta> tag scanner (loopnight24, loop136 rewrite).
//
// The old extraction was a pair of regexes shaped like
//   <meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']KEY["']
// over up to 512KB of fetched, attacker-controlled HTML. A page with
// no closing '>' and thousands of content="x" fragments made the
// engine backtrack quadratically (measured: 100KB -> ~2.4s of blocked
// event loop, 384KB extrapolates to tens of seconds — one signed-in
// /agent/four/detail or media-preview request froze the whole sites
// process).
//
// loop136: the indexOf-based scanner that replaced the regexes only
// looked for '<meta' and a few span openers, so a fake meta spelled
// anywhere the tokenizer never reaches still won over the live one:
// inside <template>/<noscript>/<xmp>/<iframe>/<noembed>/<noframes>/
// <plaintext>/<svg>/<math>, inside another tag's quoted attribute
// value, inside a bogus comment (<?...>, <![CDATA[...]]> in HTML
// content), after a fake raw-text close (</scriptx>), or inside an
// oversized tag past the old 8192-char cap (the cap resumed scanning
// mid-attribute). Span openers spelled inside a script string or an
// attribute value also swallowed the live meta after them, an
// apostrophe in an unquoted value (content=don't) opened a quote
// span that ate the next tag, and repeated false raw openers
// (<scriptx> x20000, 200KB) rescanned to end-of-input per opener —
// 8.5s measured, quadratic again. This version is a single-pass
// tokenizer-lite: every '<' is classified once (comment / bogus
// comment / end tag / start tag), each tag is skipped quote-aware
// (a quote only opens as an attribute value after '='), raw-text
// and RCDATA spans are skipped to their real close tag (delimiter
// required), inert template/svg/math content is stack-tracked, and
// only a live <meta> start tag is attribute-parsed. Work is linear
// in the input size; the scan position never moves backwards.
//
// Returns a Map of lower-cased property/name value -> first non-empty
// content value (raw, entities untouched; callers decode as before).
// documentTitleOf returns the first non-empty live <title> text
// (raw, entities untouched) under the same span rules, for the
// media-link title fallback that used to regex the first <title>
// anywhere, including inside scripts/comments/templates/svg.
const CONTENT_MAX = 8192; // stored content/title cap; callers truncate far below this
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
const INERT = new Set(['template', 'svg', 'math']); // content is not live HTML meta/title

function isWs(c) { return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r'; }
function isLetter(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }

// Scan a tag from just after its name to the closing '>', honouring
// quoted attribute values (a quote opens only as a value after '=',
// so content=don't does not start a quote span). Returns the index
// of '>' (-1 if unterminated) and whether the tag was self-closing
// ('/>' in before-attribute position; a '/' ending an unquoted
// value is part of the value, per spec).
function tagEnd(s, from) {
  let j = from;
  while (j < s.length) {
    while (j < s.length && isWs(s[j])) j++;
    if (j >= s.length) break;
    const c = s[j];
    if (c === '>') return { gt: j, selfClosing: false };
    if (c === '/') {
      if (s[j + 1] === '>') return { gt: j + 1, selfClosing: true };
      j++; continue; // stray slash: parse error, reconsume as attributes
    }
    while (j < s.length && !isWs(s[j]) && s[j] !== '=' && s[j] !== '>' && s[j] !== '/') j++; // attr name
    while (j < s.length && isWs(s[j])) j++;
    if (s[j] === '=') {
      j++;
      while (j < s.length && isWs(s[j])) j++;
      const q = s[j];
      if (q === '"' || q === "'") {
        const close = s.indexOf(q, j + 1);
        if (close < 0) return { gt: -1, selfClosing: false };
        j = close + 1;
      } else {
        while (j < s.length && !isWs(s[j]) && s[j] !== '>') j++; // unquoted value
      }
    }
  }
  return { gt: -1, selfClosing: false };
}

// Parse the attribute span of one tag (between name and '>').
// First occurrence of a name wins (HTML duplicate-attribute rule).
function parseAttrs(tag) {
  const attrs = new Map();
  let j = 0;
  while (j < tag.length) {
    while (j < tag.length && (isWs(tag[j]) || tag[j] === '/')) j++;
    if (j >= tag.length) break;
    const nameStart = j;
    while (j < tag.length && !isWs(tag[j]) && tag[j] !== '=' && tag[j] !== '>' && tag[j] !== '/') j++;
    if (j === nameStart) { j++; continue; }
    const name = tag.slice(nameStart, j).toLowerCase();
    while (j < tag.length && isWs(tag[j])) j++;
    let value = '';
    if (tag[j] === '=') {
      j++;
      while (j < tag.length && isWs(tag[j])) j++;
      const q = tag[j];
      if (q === '"' || q === "'") {
        const close = tag.indexOf(q, j + 1);
        value = close < 0 ? tag.slice(j + 1) : tag.slice(j + 1, close);
        j = close < 0 ? tag.length : close + 1;
      } else {
        const vStart = j;
        while (j < tag.length && !isWs(tag[j]) && tag[j] !== '>') j++;
        value = tag.slice(vStart, j);
      }
    }
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return attrs;
}

// Browsers entity-decode attribute values, so property="og&#58;title"
// is og:title. Decode the key only (content stays raw for callers).
function decodeKey(v) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':' };
  return v.replace(/&(amp|lt|gt|quot|apos|colon);|&#(\d+);?|&#x([0-9a-fA-F]+);?/gi, (m, name, dec, hex) => {
    if (name) return named[name.toLowerCase()];
    const c = dec !== undefined ? +dec : parseInt(hex, 16);
    return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : m;
  }).trim().toLowerCase();
}

// Find the real close tag for a raw-text/RCDATA element: '</name'
// must be followed by whitespace, '/', '>' or EOF (</scriptx> is
// script text, not a close). Returns {start, after} or null.
function findClose(s, lower, name, from) {
  const needle = '</' + name;
  let i = from;
  for (;;) {
    const at = lower.indexOf(needle, i);
    if (at < 0) return null;
    const after = s[at + needle.length];
    if (after === undefined) return { start: at, after: s.length };
    if (isWs(after) || after === '/' || after === '>') {
      const { gt } = tagEnd(s, at + needle.length);
      return { start: at, after: gt < 0 ? s.length : gt + 1 };
    }
    i = at + needle.length;
  }
}

function scanMeta(html) {
  const out = new Map();
  let title = '';
  if (typeof html !== 'string' || !html) return { map: out, title };
  const s = html;
  const lower = s.toLowerCase();
  const inert = []; // open template/svg/math stack; inside = not live
  let i = 0;
  while (i < s.length) {
    const at = s.indexOf('<', i);
    if (at < 0) break;
    const c1 = s[at + 1];
    if (c1 === '!') {
      if (lower.startsWith('<!--', at)) {
        if (lower.startsWith('<!-->', at)) { i = at + 5; continue; }
        if (lower.startsWith('<!--->', at)) { i = at + 6; continue; }
        // Comment ends at '-->' or '--!>'; scan '--' occurrences so
        // the search stays linear (a second indexOf for '--!>' would
        // rescan to EOF per comment when none exists).
        let j = at + 4;
        let end = -1;
        for (;;) {
          const d = s.indexOf('--', j);
          if (d < 0) break;
          if (s[d + 2] === '>') { end = d + 3; break; }
          if (s[d + 2] === '!' && s[d + 3] === '>') { end = d + 4; break; }
          j = d + 1;
        }
        if (end < 0) break; // unterminated comment swallows the rest
        i = end;
        continue;
      }
      // Doctype / bogus comment (incl. <![CDATA[ in HTML content):
      // ends at the first '>'.
      const gt = s.indexOf('>', at + 2);
      if (gt < 0) break;
      i = gt + 1;
      continue;
    }
    if (c1 === '?') { // bogus comment
      const gt = s.indexOf('>', at + 2);
      if (gt < 0) break;
      i = gt + 1;
      continue;
    }
    if (c1 === '/') {
      if (!isLetter(s[at + 2] || '')) { // bogus comment
        const gt = s.indexOf('>', at + 2);
        if (gt < 0) break;
        i = gt + 1;
        continue;
      }
      let j = at + 2;
      while (j < s.length && (isLetter(s[j]) || (s[j] >= '0' && s[j] <= '9') || s[j] === '-')) j++;
      const name = lower.slice(at + 2, j);
      const { gt } = tagEnd(s, j);
      if (gt < 0) break;
      if (inert.length && inert.includes(name)) {
        while (inert.length && inert[inert.length - 1] !== name) inert.pop();
        inert.pop();
      }
      i = gt + 1;
      continue;
    }
    if (!isLetter(c1 || '')) { i = at + 1; continue; } // literal '<' text
    let j = at + 1;
    while (j < s.length && (isLetter(s[j]) || (s[j] >= '0' && s[j] <= '9') || s[j] === '-')) j++;
    const name = lower.slice(at + 1, j);
    const { gt, selfClosing } = tagEnd(s, j);
    if (gt < 0) break; // unterminated tag swallows the rest
    if (name === 'plaintext') break; // rest of the document is text
    if (RAW_TEXT.has(name) || name === 'title') {
      // Self-closing flag is ignored on raw-text/RCDATA elements.
      const close = findClose(s, lower, name, gt + 1);
      if (name === 'title' && !inert.length && !title) {
        const text = s.slice(gt + 1, close ? close.start : Math.min(s.length, gt + 1 + CONTENT_MAX));
        if (text.trim()) title = text.slice(0, CONTENT_MAX);
      }
      if (!close) break; // unterminated raw span swallows the rest
      i = close.after;
      continue;
    }
    if (INERT.has(name)) {
      // <svg/>/<math/> self-close for real (foreign content);
      // <template/> does not (HTML element, flag ignored).
      if (!(selfClosing && name !== 'template')) inert.push(name);
      i = gt + 1;
      continue;
    }
    if (name === 'meta' && !inert.length) {
      const attrs = parseAttrs(s.slice(j, gt));
      // property (og:) wins over name regardless of attribute order;
      // an empty property falls back to name.
      const key = decodeKey(attrs.get('property') || '') || decodeKey(attrs.get('name') || '');
      const content = attrs.get('content');
      if (key && content !== undefined && content.trim() && !out.has(key)) {
        out.set(key, content.slice(0, CONTENT_MAX));
      }
    }
    i = gt + 1;
  }
  return { map: out, title };
}

export function metaTagMap(html) {
  return scanMeta(html).map;
}

// First non-empty live <title> text (raw; caller decodes entities),
// or ''. Titles inside script/comment/template/svg/noscript spans
// or attribute values are not the document title.
export function documentTitleOf(html) {
  return scanMeta(html).title;
}

// First value among keys (in the caller's priority order), or ''.
export function metaContentOf(html, keys) {
  if (!Array.isArray(keys)) return '';
  const map = metaTagMap(html);
  for (const k of keys) {
    if (typeof k !== 'string') continue;
    const v = map.get(k.trim().toLowerCase());
    if (v !== undefined) return v;
  }
  return '';
}
