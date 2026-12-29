// Markdown subset renderer (shared by community announcements and the forum): escape everything first, raw HTML is forbidden, only a safe subset is recognized.
// Supported: #..###### headings (rendered as h2..h4 — every host page leads with its own h1, IP-17), - / 1. lists incl. task items,
// blockquotes, --- breaks, GFM tables, **bold**, __bold__, *italic*, _italic_, ~~strike~~, `code`, [text](http/https links),
// paragraphs and line breaks. All other syntax renders as plain text. Links only allow http(s); javascript: and similar schemes never become links.
import { esc } from './chrome.js';
import { truncateChars } from './name-clean.js'; /* loopnight23 */

/* loop137: trailing-closer trim was quadratic — every trimmed closer
   recounted the whole URL via split() (20k closers = ~3.8s in both
   renderMarkdown and linkifyPlain; a 20k-char share message is legal,
   so one public share/community render froze sites for seconds).
   Count brackets once, walk an end pointer: same trim decisions,
   linear time. entities=true for the esc()'d inline pass (a trailing
   &quot; etc. is punctuation outside the URL); linkifyPlain sees raw
   text and keeps its old behaviour. Returns [url, trail]. */
function trimBareUrl(url, entities) {
  const counts = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 };
  for (const ch of url) if (ch in counts) counts[ch]++;
  const openOf = { ')': '(', ']': '[', '}': '{' };
  let end = url.length;
  for (;;) {
    if (entities && end > 0) {
      const ent = /&(quot|#39|lt|gt);$/.exec(url.slice(Math.max(0, end - 6), end));
      if (ent) { end -= ent[0].length; continue; }
    }
    if (end <= 0) break;
    const last = url[end - 1];
    if (/[.,;:!?，。；：！？、）】》」』'"’”»…]/.test(last)) { end--; continue; }
    if (last in openOf) {
      if (counts[last] > counts[openOf[last]]) { counts[last]--; end--; continue; }
    }
    break;
  }
  return [url.slice(0, end), url.slice(end)];
}

function inline(escapedText) {
  let s = escapedText;
  /* loopnight35: code spans are literal — the link/bold/italic passes
     used to run inside them, so `**x** [y](url)` in backticks rendered
     as bold + a live link inside <code>. Hold code spans aside (with a
     placeholder prefix absent from the text) and restore after. */
  const held = [];
  let mark = '\u0001';
  while (s.includes(mark)) mark += '\u0001';
  s = s.replace(/`([^`]+)`/g, (m, code) => { held.push(`<code>${code}</code>`); return `${mark}${held.length - 1}\u0002`; });
  /* loop172: ~~strike~~ / __bold__ / _italic_ with the client's
     word-boundary guards, so snake_case identifiers and file_names
     stay literal exactly as in chat. */
  const emph = (t) => t
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w])__([^_\n]+)__(?![\w])/g, '$1<strong>$2</strong>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, '$1<em>$2</em>');
  const hold = (html) => { held.push(html); return `${mark}${held.length - 1}\u0002`; };
  /* loop113: ordinary links carry data-bw-exit="browser" (Life
     internal browser via SURFACE_HEAD; web keeps target=_blank);
     .apk download and t.me keep native exceptions, as in chat. */
  const exitAttr = (url) => (/\.apk($|[?#])/i.test(url) || /^https?:\/\/(t\.me|telegram\.me)\//i.test(url)) ? '' : ' data-bw-exit="browser"';
  /* loop137: a held code span / autolink inside a link label (or image
     alt) leaked its raw placeholder (\u0001<idx>\u0002) into the page
     and the code text vanished — the final restore only scans the
     outer string, never inside held anchors. Restore placeholders in
     the label before holding the anchor; a held autolink degrades to
     its text so anchors never nest (outer link wins). */
  const restoreHeld = (t, forLabel) => t.split(mark).map((part, idx) => {
    if (idx === 0) return part;
    const mm = /^(\d+)\u0002([\s\S]*)$/.exec(part);
    if (!mm || held[Number(mm[1])] === undefined) return part;
    let html = held[Number(mm[1])];
    if (forLabel) { const a = /^<a [^>]*>([\s\S]*)<\/a>$/.exec(html); if (a) html = a[1]; }
    return html + mm[2];
  }).join('');
  const anchor = (url, label) => `<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer"${exitAttr(url)}>${restoreHeld(label, true)}</a>`;
  /* loop171: <https://…> autolinks and bare URLs were dead text on
     the share page / community / bio while the same message is
     clickable in chat (client inlineMd). Same boundary rules:
     CJK/fullwidth/Arabic/guillemet punctuation ends the URL,
     trailing closers trim while unmatched, host must contain a
     dot, code spans (held above) stay literal. Angle brackets
     arrive esc()'d. */
  s = s.replace(/&lt;(https?:[^\s\u0001\u0002]+?)&gt;/g, (m, url) => hold(anchor(url, url)));
  /* loopnight38: one level of balanced parens in the URL (Wikipedia
     'Foo_(bar)' links used to truncate at the first ')').
     loopnight40: hold the href aside like code spans — the bold/
     italic passes below ran inside it, so a URL containing *...*
     or **...** (legal in a path) came out with <em>/<strong> tags
     spliced into the attribute and the link broken.
     loop171: hold the whole anchor (label emphasis pre-rendered,
     like the client) so the bare-URL pass cannot nest an <a>
     inside a label that itself reads as a URL. */
  /* loop172: ![alt](url) used to render a stray "!" plus a link.
     External images still never render here (visitor tracking on
     bio/post/share, loop171); the alt text becomes the link label,
     like the client's broken-image fallback. */
  s = s.replace(/!\[([^\]]{0,200})\]\((https?:(?:[^\s()\u0001\u0002]|\([^\s()\u0001\u0002]*\))+)\)/g, (m, alt, url) =>
    hold(anchor(url, alt ? emph(alt) : url)));
  s = s.replace(/\[([^\]]{1,200})\]\((https?:(?:[^\s()\u0001\u0002]|\([^\s()\u0001\u0002]*\))+)\)/g, (m, text, url) =>
    hold(anchor(url, emph(text))));
  s = s.replace(/https?:\/\/[^\s<\u0001\u0002*`，。、；：！？【】《》「」『』（）〈〉〔〕｛｝［］…·～—｜«»‘’“”‹›،؛؟]+/g, (raw) => {
    const [url, trail] = trimBareUrl(raw, true); /* loop137 linear */
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+/.test(url)) return url + trail;
    return hold(anchor(url, url)) + trail;
  });
  s = emph(s);
  return restoreHeld(s, false);
}

/* loop172: block parity with the client renderer (renderMd).
   Headings #..###### (mapped h2..h4, host page owns the h1),
   ordered lists (a list starting at 3. keeps its number), nested
   indent, - [ ] / - [x] task items, blockquotes, thematic breaks
   and GFM tables all rendered as literal marks on the share page /
   community / bio while the same text is structured in chat. */
const splitRow = (line) => {
  /* loop137: fixed \ue000 placeholder rewrote a literal \ue000 in a
     cell to '|'; pick a run absent from the line, like inline(). */
  let s = String(line || '').trim();
  let ph = '\ue000';
  while (s.includes(ph)) ph += '\ue000';
  s = s.replace(/\\\|/g, ph);
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((x) => x.trim().split(ph).join('|'));
};
const isTableSep = (line) => {
  const s = String(line || '').trim();
  return s.includes('|') && s.includes('-') && /^\|?[\s:|-]+$/.test(s);
};

export function renderMarkdown(src) {
  const text = String(src || '').replace(/\r\n?/g, '\n'); /* loopnight38: lone CR line endings */
  const lines = text.split('\n');
  const blocks = [];
  let para = [];
  let list = null; /* { type: 'ul'|'ol', start, items: [html] } */
  let quote = null;
  const flushPara = () => { if (para.length) { blocks.push(`<p>${inline(esc(para.join('\n'))).replace(/\n/g, '<br>')}</p>`); para = []; } };
  const flushList = () => {
    if (!list) return;
    const start = list.type === 'ol' && list.start !== 1 ? ` start="${list.start}"` : '';
    blocks.push(`<${list.type}${start}>${list.items.join('')}</${list.type}>`);
    list = null;
  };
  const flushQuote = () => {
    if (!quote) return;
    blocks.push(`<blockquote>${quote.map((q) => inline(esc(q))).join('<br>')}</blockquote>`);
    quote = null;
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };
  let fence = null; /* loopnight38: ``` code fences (shared chats are full of code; the subset rendered them as mangled prose) */
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (fence !== null) {
      if (/^```/.test(t)) { blocks.push(`<pre><code>${esc(fence.join('\n'))}</code></pre>`); fence = null; }
      else fence.push(line);
      continue;
    }
    if (/^```/.test(t)) { flushAll(); fence = []; continue; }
    if (!t) { flushAll(); continue; }
    const h = t.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      flushAll();
      const lvl = h[1].length <= 2 ? 2 : h[1].length === 3 ? 3 : 4;
      blocks.push(`<h${lvl}>${inline(esc(h[2]))}</h${lvl}>`);
      continue;
    }
    if (/^(---+|\*\*\*+|___+)$/.test(t)) { flushAll(); blocks.push('<hr class="md-hr">'); continue; }
    if (/^\s*\|/.test(line) && line.indexOf('|', 1) >= 0 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushAll();
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((c) => /^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'end' : '');
      const cell = (tag, txt, ci) => `<${tag}${aligns[ci] ? ` style="text-align:${aligns[ci]}"` : ''}>${inline(esc(txt))}</${tag}>`;
      const rows = [];
      let j = i + 2;
      while (j < lines.length && /^\s*\|/.test(lines[j]) && lines[j].indexOf('|', 1) >= 0) {
        const r = splitRow(lines[j]);
        rows.push(`<tr>${head.map((_, ci) => cell('td', r[ci] || '', ci)).join('')}</tr>`);
        j++;
      }
      blocks.push(`<div class="md-tbls"><table class="md-tbl"><thead><tr>${head.map((c, ci) => cell('th', c, ci)).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
      i = j - 1;
      continue;
    }
    const li = line.match(/^(\s*)[-*]\s+(.+)$/) || line.match(/^(\s*)(\d{1,9})[.)]\s+(.+)$/);
    if (li) {
      flushPara(); flushQuote();
      const ordered = li.length === 4;
      const type = ordered ? 'ol' : 'ul';
      if (!list || list.type !== type) { flushList(); list = { type, start: ordered ? Number(li[2]) : 1, items: [] }; }
      const ind = Math.min(3, Math.floor((li[1] || '').length / 2));
      const body = ordered ? li[3] : li[2];
      const task = body.match(/^\[([ xX])\]\s+(.*)$/);
      const inner = task
        ? `<label class="md-task"><input type="checkbox" disabled${/[xX]/.test(task[1]) ? ' checked' : ''}><span${/[xX]/.test(task[1]) ? ' class="md-task-done"' : ''}>${inline(esc(task[2]))}</span></label>`
        : inline(esc(body));
      list.items.push(`<li${ind ? ` style="margin-inline-start:${ind * 18}px"` : ''}>${inner}</li>`);
      continue;
    }
    const q = t.match(/^>\s?(.*)$/);
    if (q) { flushPara(); flushList(); (quote ||= []).push(q[1]); continue; }
    flushList(); flushQuote();
    para.push(t);
  }
  if (fence !== null) blocks.push(`<pre><code>${esc(fence.join('\n'))}</code></pre>`); /* unclosed fence still renders as code */
  flushAll();
  return blocks.join('\n');
}

/* loop173: plain-text bubbles (community group room SSR) linkify
   bare URLs with the same boundary rules as inline() above -
   CJK/fullwidth/Arabic punctuation ends the URL, trailing closers
   trim while unmatched, host must contain a dot, www./bare domains
   stay unlinked (loop171 ruling). Everything outside the anchor
   is esc()'d exactly as before. */
export function linkifyPlain(src) {
  const text = String(src ?? '');
  const re = /https?:\/\/[^\s<>*`"，。、；：！？【】《》「」『』（）〈〉〔〕｛｝［］…·～—｜«»‘’“”‹›،؛؟]+/gi;
  let out = '', last = 0, m;
  while ((m = re.exec(text))) {
    const [url] = trimBareUrl(m[0], false); /* loop137 linear */
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) continue;
    const exit113 = (/\.apk($|[?#])/i.test(url) || /^https?:\/\/(t\.me|telegram\.me)\//i.test(url)) ? '' : ' data-bw-exit="browser"'; /* loop113 */
    out += esc(text.slice(last, m.index))
      + `<a class="bw-plain-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer"${exit113}>${esc(url)}</a>`;
    last = m.index + url.length;
  }
  return out + esc(text.slice(last));
}

// Plain-text excerpt (for list pages / report snapshots): strip markup syntax characters, truncate to n characters.
export function plainExcerpt(src, n = 140) {
  /* loopnight41: the old blanket strip of [*`#>-] rewrote the words
     themselves — well-known -> wellknown, -5 -> 5, a -> b lost its
     arrow, C# -> C, 2*3 -> 23. Strip markdown SYNTAX in syntax
     positions only (paired emphasis, heading/quote/list markers,
     link targets incl. balanced parens), keep the text truthful. */
  /* loop135: a NaN/Infinity/object cap compared false below and
     returned the whole body as the "excerpt" (list pages and report
     snapshots render it). Non-finite cap = the 140 default. */
  if (typeof n !== 'number' || !Number.isFinite(n)) n = 140;
  n = Math.max(0, Math.floor(n));
  const s = String(src || '')
    .replace(/!\[([^\]]{0,300})\]\((?:[^()]|\([^()]*\)){0,2048}\)/g, '$1')
    .replace(/\[([^\]]{0,300})\]\((?:[^()]|\([^()]*\)){0,2048}\)/g, '$1') /* loopnight24: '['*10000 body rescanned quadratically (331ms @20k) */
    .replace(/\[([^\]]{0,300})\]\[[^\]]{0,100}\]/g, '$1')
    .replace(/^\s{0,3}\[[^\]]{1,100}\]:\s*\S+.*$/gm, ' ')
    .replace(/``([^`]{0,2000})``/g, '$1')
    .replace(/`([^`\n]{0,2000})`/g, '$1')
    .replace(/\*\*([^*]{1,2000})\*\*/g, '$1')
    .replace(/__([^_]{1,2000})__/g, '$1')
    .replace(/~~([^~]{1,2000})~~/g, '$1')
    .replace(/\*([^\*\n]{1,2000})\*/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>+\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/<\/?[a-zA-Z][^>]{0,500}>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > n ? `${truncateChars(s, n)}…` : s; /* loopnight23 */
}
