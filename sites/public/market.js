// Plugin market list face (T-231 B3): client-side search filter over
// the server-rendered compact rows, plus bot-picker menu manners.
// The catalogue is small (tens of rows), so DOM filtering is the
// whole mechanism — no endpoint, no re-render, rows keep their real
// install forms. A row matches on its data-search text (localized +
// English name/description, publisher, category), sections with no
// visible row hide whole (no orphan headings), and the empty state
// shows only while a query matches nothing.
(function () {
  /* loopnight12: market search folds accents like chat search. */
  function foldSearch(s) {
    /* loopnight37: NFKD (fullwidth/ligature queries match), Hebrew/
       Arabic vowel marks fold like Latin accents, ı/ŋ/ħ/ŧ/ƒ/ə split. */
    return String(s || '').toLowerCase()
      .normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, '')
      .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th')
      .replace(/ı/g, 'i').replace(/ŋ/g, 'n').replace(/ħ/g, 'h').replace(/ŧ/g, 't')
      .replace(/ƒ/g, 'f').replace(/ə/g, 'e');
  }
  /* loopnight37: multi-word search is token-AND (competitor norm) —
     "gpt 4o mini" / "botname keyword" matched nothing unless the
     words sat adjacent in that order in one field. q is pre-folded. */
  function searchHit(hay, q) {
    if (!q) return true;
    var h = foldSearch(hay), toks = q.split(/\s+/);
    for (var i = 0; i < toks.length; i++) if (toks[i] && h.indexOf(toks[i]) < 0) return false;
    return true;
  }
  var input = document.getElementById('mkSearch');
  var noResult = document.getElementById('mkNoResult');
  var rows = Array.prototype.slice.call(document.querySelectorAll('[data-mk-prow]'));
  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-mk-section]'));
  var catsNav = document.querySelector('.mk-cats');
  if (input && rows.length) {
    /* loopnight53: filter held during IME composition (pinyin
       matched nothing and flashed the empty state); Safari's
       clear-x fires 'search', not 'input'. */
    var mkComposing = false;
    function mkApply() {
      var q = foldSearch(input.value.trim());
      var visible = 0;
      rows.forEach(function (row) {
        var hit = !q || searchHit(row.getAttribute('data-search') || '', q);
        row.hidden = !hit;
        if (hit) visible += 1;
      });
      sections.forEach(function (sec) {
        var any = sec.querySelector('[data-mk-prow]:not([hidden])');
        sec.hidden = !any;
      });
      if (catsNav) catsNav.hidden = Boolean(q);
      if (noResult) noResult.hidden = !(q && visible === 0);
    }
    /* loopnight96: installing a plugin submits a form and reloads
       the page — the search that found it was lost and the user
       landed back on the full catalogue. Session-scoped retention
       (same tab only, never persisted past it). */
    var mkSave96 = function () { try { sessionStorage.setItem('bw-mk-q96', input.value); } catch (e) {} };
    try {
      var mkPrev96 = sessionStorage.getItem('bw-mk-q96');
      if (mkPrev96 && !input.value) { input.value = mkPrev96; mkApply(); }
    } catch (e) {}
    input.addEventListener('compositionstart', function () { mkComposing = true; });
    input.addEventListener('compositionend', function () { mkComposing = false; mkSave96(); mkApply(); });
    input.addEventListener('input', function (e) { if (mkComposing || e.isComposing) return; mkSave96(); mkApply(); });
    input.addEventListener('search', function () { if (!mkComposing) { mkSave96(); mkApply(); } });
    /* loopcont12: the no-result line carried no way out but manual
       deletion (every other filtered surface has a clear). */
    var mkClear = document.getElementById('mkClearSearch');
    if (mkClear) mkClear.addEventListener('click', function () {
      input.value = '';
      try { sessionStorage.removeItem('bw-mk-q96'); } catch (e) {}
      mkApply();
      input.focus();
    });
  }
  // Bot-picker menus (<details class="mk-pick">): one open at a time,
  // Esc and outside clicks close — the same manners as every other
  // menu on the site. Choosing a bot submits its form, so no close
  // handling is needed on the items themselves.
  var picks = Array.prototype.slice.call(document.querySelectorAll('details.mk-pick'));
  if (picks.length) {
    picks.forEach(function (d) {
      d.addEventListener('toggle', function () {
        if (!d.open) return;
        picks.forEach(function (other) { if (other !== d) other.open = false; });
      });
    });
    document.addEventListener('click', function (e) {
      picks.forEach(function (d) { if (d.open && !d.contains(e.target)) d.open = false; });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.isComposing) return;
      /* loopnight75: Escape anywhere closed the picker (mk-dd
         mirror, loopnight62) — only the open picker holding
         focus answers, and focus returns to its summary. */
      picks.forEach(function (d) {
        if (!d.open || !d.contains(document.activeElement)) return;
        d.open = false;
        var sum = d.querySelector('summary');
        if (sum) sum.focus({ preventScroll: true });
      });
    });
  }
})();
