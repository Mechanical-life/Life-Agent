// public/paste-md.js — shared rich-paste intake (loopnight87).
// One converter for every Markdown-facing textarea: the chat composer
// (agent-chat), forum post/reply/bio, HQ announcements, bot persona,
// MiniApp task box and automation/project prompts. Before this file
// only the chat composer converted rich HTML; the mirrors pasted the
// browser's plain text, silently dropping every link URL, heading,
// list structure and table shape. External HTML never enters the DOM:
// the converter walks an inert DOMParser document read-only and emits
// a Markdown string, so stored text stays text end to end.
(function () {
  'use strict';
  var HTML_MAX = 512 * 1024;
  var MAX_DEPTH = 160;

  function isHttpUrl(u) { return typeof u === 'string' && u.length <= 2048 && /^https?:\/\/[^\s]+$/i.test(u); }
  function isLinkUrl(u) {
    return isHttpUrl(u) || /^mailto:[^\s@]+@[^\s@]+$/i.test(u || '') || /^tel:\+?[0-9][0-9\-().]*$/i.test(u || '');
  }
  // Bidi embedding/override controls in pasted text can visually
  // reorder what the user (and the model) reads vs what is stored —
  // Telegram strips them on paste; mirror that. ZWJ/ZWNJ stay (emoji
  // sequences and Persian/Arabic orthography need them).
  function cleanBidi(s) { return String(s || '').replace(/[\u202a-\u202e\u2066-\u2069]/g, ''); }
  function escLinkText(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]'); }
  function escHref(u) { return String(u || '').replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E'); }

  function isHidden(node) {
    if (node.hidden) return true;
    var ah = node.getAttribute && node.getAttribute('aria-hidden');
    if (ah === 'true') return true;
    var st = String((node.getAttribute && node.getAttribute('style')) || '').toLowerCase().replace(/\s+/g, '');
    // Copied web pages carry SEO/prompt-injection spans and
    // screen-reader-only text the copier never saw; the plain-text
    // clipboard flavour excludes them, so the Markdown must too.
    return st.indexOf('display:none') >= 0 || st.indexOf('visibility:hidden') >= 0
      || st.indexOf('opacity:0;') >= 0 || /opacity:0$/.test(st)
      || st.indexOf('font-size:0') >= 0;
  }

  function childrenMd(node, depth) {
    var out = '';
    var kids = node.childNodes || [];
    for (var i = 0; i < kids.length; i++) out += nodeMd(kids[i], depth);
    return out;
  }
  function inlineText(node, depth) { return childrenMd(node, depth).replace(/\s*\n\s*/g, ' ').trim(); }
  // Inline wrappers keep one space where the source had whitespace:
  // "a <b>b</b> c" must not glue into "a**b**c".
  function inlineWrap(node, depth, marker) {
    var raw = childrenMd(node, depth).replace(/\s*\n\s*/g, ' ');
    var core = raw.trim();
    if (!core) return raw ? ' ' : '';
    return (/^\s/.test(raw) ? ' ' : '') + marker + core + marker + (/\s$/.test(raw) ? ' ' : '');
  }

  function tableMd(table, depth) {
    var trs = [];
    (function walk(n) {
      var kids = n.childNodes || [];
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.nodeType !== 1) continue;
        var tag = String(k.tagName || '').toUpperCase();
        if (tag === 'TR') trs.push(k);
        else if (tag !== 'TABLE' && !isHidden(k)) walk(k);
      }
    })(table);
    if (!trs.length) return '';
    // Grid with colspan/rowspan occupancy so merged cells do not
    // shift every following column left.
    var grid = [], spans = {};
    trs.forEach(function (tr, r) {
      var row = grid[r] || (grid[r] = []);
      var c = 0;
      var kids = tr.childNodes || [];
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.nodeType !== 1 || !/^(TH|TD)$/.test(String(k.tagName || '').toUpperCase())) continue;
        while (spans[r + ':' + c]) { row[c] = ''; c++; }
        var cs = Math.max(1, Math.min(32, parseInt(k.getAttribute('colspan'), 10) || 1));
        var rs = Math.max(1, Math.min(64, parseInt(k.getAttribute('rowspan'), 10) || 1));
        row[c] = inlineText(k, depth + 1).replace(/\|/g, '\\|');
        for (var dc = 1; dc < cs; dc++) row[c + dc] = '';
        for (var dr = 1; dr < rs; dr++) for (var dc2 = 0; dc2 < cs; dc2++) spans[(r + dr) + ':' + (c + dc2)] = 1;
        c += cs;
      }
      while (spans[r + ':' + c]) { row[c] = ''; c++; }
    });
    var cols = 0;
    grid.forEach(function (row) { cols = Math.max(cols, row.length); });
    if (!cols) return '';
    grid.forEach(function (row) { while (row.length < cols) row.push(''); });
    var out = ['| ' + grid[0].join(' | ') + ' |', '| ' + grid[0].map(function () { return '---'; }).join(' | ') + ' |'];
    for (var r = 1; r < grid.length; r++) out.push('| ' + grid[r].join(' | ') + ' |');
    var cap = '';
    var kids2 = table.childNodes || [];
    for (var i = 0; i < kids2.length; i++) {
      if (kids2[i].nodeType === 1 && String(kids2[i].tagName || '').toUpperCase() === 'CAPTION') cap = inlineText(kids2[i], depth + 1);
    }
    return '\n\n' + (cap ? cap + '\n\n' : '') + out.join('\n') + '\n\n';
  }

  function listMd(list, depth, level) {
    var ordered = String(list.tagName || '').toUpperCase() === 'OL';
    var start = parseInt(list.getAttribute && list.getAttribute('start'), 10);
    var items = [];
    var kids = list.childNodes || [];
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.nodeType === 1 && String(k.tagName || '').toUpperCase() === 'LI' && !isHidden(k)) items.push(k);
    }
    if (!items.length) return '';
    var num = isNaN(start) ? 1 : start;
    var reversed = list.hasAttribute && list.hasAttribute('reversed');
    if (reversed && isNaN(start)) num = items.length;
    var pad = '';
    for (var p = 0; p < level; p++) pad += '  ';
    var lines = [];
    items.forEach(function (li) {
      var v = parseInt(li.getAttribute && li.getAttribute('value'), 10);
      if (!isNaN(v)) num = v;
      var marker = ordered ? (num + '. ') : '- ';
      num += reversed ? -1 : 1;
      var body = '', nested = '', task = '';
      var lk = li.childNodes || [];
      for (var j = 0; j < lk.length; j++) {
        var n = lk[j];
        var tag = n.nodeType === 1 ? String(n.tagName || '').toUpperCase() : '';
        if (tag === 'UL' || tag === 'OL') nested += listMd(n, depth + 1, level + 1);
        else if (tag === 'INPUT' && String(n.getAttribute('type') || '').toLowerCase() === 'checkbox') {
          task = n.hasAttribute('checked') ? '[x] ' : '[ ] ';
        } else body += nodeMd(n, depth + 1);
      }
      body = body.replace(/\n{2,}/g, '\n').trim();
      var first = body.split('\n')[0] || '';
      var rest = body.split('\n').slice(1).map(function (l) { return l ? pad + '  ' + l : l; }).join('\n');
      lines.push(pad + marker + task + first + (rest ? '\n' + rest : '') + (nested ? '\n' + nested.replace(/\n+$/, '') : ''));
    });
    var joined = lines.join('\n');
    return level ? joined + '\n' : '\n\n' + joined + '\n\n';
  }

  function nodeMd(node, depth) {
    if (!node) return '';
    if (node.nodeType === 3) return cleanBidi(String(node.textContent || '').replace(/\u00a0/g, ' '));
    if (node.nodeType !== 1) return depth > MAX_DEPTH ? '' : childrenMd(node, depth + 1);
    if (depth > MAX_DEPTH) return cleanBidi(String(node.textContent || '')).trim();
    if (isHidden(node)) return '';
    var tag = String(node.tagName || '').toUpperCase();
    if (/^(SCRIPT|STYLE|IFRAME|NOSCRIPT|HEAD|TITLE|TEMPLATE|SVG|CANVAS|VIDEO|AUDIO|EMBED|OBJECT|BUTTON|SELECT|TEXTAREA|OPTION|INPUT|LINK|META|BASE)$/.test(tag)) return '';
    if (tag === 'BR') return '\n';
    if (tag === 'HR') return '\n\n---\n\n';
    if (/^H[1-6]$/.test(tag)) { var t = inlineText(node, depth + 1); return t ? '\n\n' + new Array(Number(tag.charAt(1)) + 1).join('#') + ' ' + t + '\n\n' : ''; }
    if (/^(P|DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|FIGURE|FIGCAPTION|ADDRESS|ASIDE|NAV|FIELDSET|FORM)$/.test(tag)) {
      var inner = childrenMd(node, depth + 1).trim();
      return inner ? '\n\n' + inner + '\n\n' : '';
    }
    if (tag === 'STRONG' || tag === 'B') return inlineWrap(node, depth + 1, '**');
    if (tag === 'EM' || tag === 'I') return inlineWrap(node, depth + 1, '*');
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return inlineWrap(node, depth + 1, '~~');
    if (tag === 'PRE') {
      var pre = cleanBidi(String(node.textContent || '')).replace(/\n+$/, '');
      if (!pre.trim()) return '';
      var runs = pre.match(/`+/g) || [];
      var fence = '```';
      runs.forEach(function (r) { if (r.length >= fence.length) fence = r + '`'; });
      var lang = '';
      var cls = String(node.getAttribute('class') || '');
      var codeEl = node.querySelector ? node.querySelector('code') : null;
      if (codeEl) cls += ' ' + String(codeEl.getAttribute('class') || '');
      var lm = /(?:language|lang)-([A-Za-z0-9+#-]+)/.exec(cls);
      if (lm) lang = lm[1].toLowerCase();
      return '\n\n' + fence + lang + '\n' + pre + '\n' + fence + '\n\n';
    }
    if (tag === 'CODE') {
      var cd = cleanBidi(String(node.textContent || ''));
      if (!cd) return '';
      var cruns = cd.match(/`+/g) || [];
      var tick = '`';
      cruns.forEach(function (r) { if (r.length >= tick.length) tick = r + '`'; });
      var pad = /^`|`$/.test(cd) ? ' ' : '';
      return tick + pad + cd + pad + tick;
    }
    if (tag === 'A') {
      var href = node.getAttribute ? String(node.getAttribute('href') || '').trim() : '';
      var at = inlineText(node, depth + 1);
      if (!isLinkUrl(href)) return at;
      if (!at || at === href) return href;
      return '[' + escLinkText(at) + '](' + escHref(href) + ')';
    }
    if (tag === 'BLOCKQUOTE') {
      var bq = childrenMd(node, depth + 1).trim();
      return bq ? '\n\n' + bq.split('\n').map(function (l) { return l ? '> ' + l : '>'; }).join('\n') + '\n\n' : '';
    }
    if (tag === 'UL' || tag === 'OL') return listMd(node, depth + 1, 0);
    if (tag === 'LI') return childrenMd(node, depth + 1) + '\n';
    if (tag === 'TABLE') return tableMd(node, depth + 1);
    if (tag === 'IMG') {
      var src = node.getAttribute ? String(node.getAttribute('src') || '').trim() : '';
      var alt = cleanBidi(String((node.getAttribute && node.getAttribute('alt')) || '')).trim();
      return isHttpUrl(src) ? '![' + escLinkText(alt) + '](' + escHref(src) + ')' : alt;
    }
    if (tag === 'DETAILS') {
      // A closed details block shows only its summary; pasting the
      // hidden remainder would insert text the copier never saw.
      if (node.hasAttribute && node.hasAttribute('open')) return '\n\n' + childrenMd(node, depth + 1).trim() + '\n\n';
      var sum = node.querySelector ? node.querySelector('summary') : null;
      var st2 = sum ? inlineText(sum, depth + 1) : '';
      return st2 ? '\n\n' + st2 + '\n\n' : '';
    }
    if (tag === 'DT') { var dt = inlineText(node, depth + 1); return dt ? '\n\n**' + dt + '**\n' : ''; }
    if (tag === 'DD') { var dd = childrenMd(node, depth + 1).trim(); return dd ? dd + '\n' : ''; }
    return childrenMd(node, depth + 1);
  }

  function htmlToMarkdown(html) {
    if (typeof DOMParser === 'undefined') return '';
    var doc;
    try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html'); } catch (e) { return ''; }
    if (!doc || !doc.body) return '';
    try {
      return nodeMd(doc.body, 0).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    } catch (e) { return ''; }
  }
  // Plain-text TSV intake: only a REGULAR grid converts (>=2 rows,
  // every row the same >=2 column count); anything else pastes as-is.
  function tsvToTableMd(text) {
    var t = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (t.indexOf('\t') < 0) return '';
    var lines = t.split('\n').filter(function (l) { return l.length; });
    if (lines.length < 2) return '';
    var rows = lines.map(function (l) { return l.split('\t'); });
    var cols = rows[0].length;
    if (cols < 2) return '';
    for (var i = 0; i < rows.length; i++) if (rows[i].length !== cols) return '';
    function cell(c) { return cleanBidi(String(c)).replace(/\|/g, '\\|').trim(); }
    var out = ['| ' + rows[0].map(cell).join(' | ') + ' |', '| ' + rows[0].map(function () { return '---'; }).join(' | ') + ' |'];
    for (var r = 1; r < rows.length; r++) out.push('| ' + rows[r].map(cell).join(' | ') + ' |');
    return out.join('\n');
  }

  // Insert at the caret keeping the native undo stack: setRangeText /
  // value writes bypass it, so Ctrl+Z after a converted paste used to
  // undo an older edit instead of the paste (GitHub/Telegram parity).
  function insertText(ta, text) {
    ta.focus();
    var ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok) {
      var start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
      var end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
      if (typeof ta.setRangeText === 'function') ta.setRangeText(text, start, end, 'end');
      else ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    }
  }

  function fits(ta, text) {
    if (!ta.maxLength || ta.maxLength < 0) return true;
    var sel = (ta.selectionEnd || 0) - (ta.selectionStart || 0);
    return ta.value.length - sel + text.length <= ta.maxLength;
  }

  // attach(ta, opts): opts.onFiles(files) takes pasted files,
  // opts.onLong(text)->bool takes over a long candidate (chat turns
  // it into an attachment), opts.onTooBig() reports oversize HTML.
  function attach(ta, opts) {
    opts = opts || {};
    if (!ta || ta._bwRichPaste) return;
    ta._bwRichPaste = true;
    ta.addEventListener('paste', function (ev) {
      var cd = ev.clipboardData;
      if (!cd) return;
      var files = [];
      if (cd.files && cd.files.length) files = Array.prototype.slice.call(cd.files);
      else if (cd.items) {
        for (var i = 0; i < cd.items.length; i++) {
          var it = cd.items[i];
          if (it && it.kind === 'file') { var f = it.getAsFile && it.getAsFile(); if (f) files.push(f); }
        }
      }
      var html = '', text = '';
      try { html = cd.getData('text/html') || ''; } catch (e) {}
      try { text = cd.getData('text/plain') || ''; } catch (e) {}
      if (files.length) {
        // Files + caption: attach the files AND keep the text. The
        // HTML flavour is ignored here — copying an image carries an
        // <img> tag whose Markdown would duplicate the attachment.
        ev.preventDefault();
        if (opts.onFiles) opts.onFiles(files);
        if (!text) return;
        html = '';
      }
      var candidate = null;
      if (html) {
        if (html.length > HTML_MAX) {
          if (opts.onTooBig) opts.onTooBig();
        } else {
          var md = htmlToMarkdown(html);
          if (md && md !== String(text || '').trim()) candidate = md;
        }
      }
      if (candidate == null && text) {
        var tsv = tsvToTableMd(text);
        if (tsv) candidate = tsv;
      }
      if (candidate == null && text) {
        // Pasting a bare URL over selected text links the selection
        // (GitHub/Telegram/ChatGPT behaviour), it does not erase it.
        var url = String(text).trim();
        var selStart = ta.selectionStart, selEnd = ta.selectionEnd;
        if (isHttpUrl(url) && typeof selStart === 'number' && selEnd > selStart) {
          var sel = ta.value.slice(selStart, selEnd);
          if (sel.trim() && sel.indexOf('\n') < 0 && !isHttpUrl(sel.trim())) {
            candidate = '[' + escLinkText(sel) + '](' + escHref(url) + ')';
          }
        }
      }
      if (candidate == null) {
        // Plain paste: native, except a long paste the host takes
        // over, or bidi controls that must not land silently.
        if (!text) return;
        var clean = cleanBidi(text);
        if (opts.onLong && clean.length >= (opts.longMin || 4000)) {
          ev.preventDefault();
          if (!opts.onLong(clean)) insertText(ta, clean);
        } else if (clean !== text) {
          ev.preventDefault();
          insertText(ta, clean);
        } else if (files.length) {
          insertText(ta, text);
        }
        return;
      }
      ev.preventDefault();
      // A converted paste that would be silently truncated by
      // maxlength loses its tail; the plain flavour usually fits —
      // content preservation beats formatting.
      if (!fits(ta, candidate) && text && fits(ta, cleanBidi(text))) candidate = cleanBidi(text);
      if (opts.onLong && candidate.length >= (opts.longMin || 4000) && opts.onLong(candidate)) return;
      insertText(ta, candidate);
    });
  }

  window.BwPaste = {
    htmlToMarkdown: htmlToMarkdown, htmlNodeToMd: function (n) { return nodeMd(n, 0); },
    tsvToTableMd: tsvToTableMd, HTML_MAX: HTML_MAX,
    attach: attach, insertText: insertText, cleanBidi: cleanBidi, isHttpUrl: isHttpUrl,
  };
  function autoAttach() {
    var els = document.querySelectorAll('textarea[data-bw-rich-paste]');
    for (var i = 0; i < els.length; i++) attach(els[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoAttach);
  else autoAttach();
})();
