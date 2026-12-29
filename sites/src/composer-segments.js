// 提及段解析规则（T-166 一期；设计稿 composer-mention-delegation-
// design-2026-11-30 §四定版）：网页 composer 的结构化段、TG 网关
// 的文本段、群面 # 调度段共用同一套切分规则——「一份代码多处
// 用、防语义漂移」的落点是本模块：站点 src、站点 public（浏览器
// 副本）、TG 网关 src 各持一份同内容副本，三处由同一份测试向量
// （test/fixtures/composer-segments-vectors.json）钉死不许漂移。
//
// 规则（§四逐条）：
//  1. 触发符只在行首或空白后成立；代码块（``` 包裹）内不解析；
//     正文中间的 @/#（邮箱、话题）不触发。
//  2. 触发符后必须紧跟候选名单内的执行者名（最长名优先、大小
//     写不敏感、名后须为空白/行末）才成段——名单外的名字只是
//     普通文字（网页端芯片绑定是另一条路：手打纯文本同样不触
//     发，段由选择器点选铸造；文本轨以名单命中为段的成立条件）。
//  3. 段任务＝名字之后到下一段起始（下一个成立的触发点）或文
//     末的文字，首尾空白裁掉；空任务段照样产出（empty=true），
//     由发送面拦截提示补任务，不许静默吞掉。
//  4. 一条消息 ≤5 段（单聊面定版）；超出的触发点按普通文字。
//  5. 段内再提别人只是任务内容，不递归解析（一段一符一人）。

export const COMPOSER_SEGMENT_MAX = 5;

const SEGMENT_TASK_MAX_CHARS = 2000;
const SEGMENT_RAW_MAX_CHARS = 2200;
/* loopnight31: bidi overrides/zero-width ride the same strip —
   a segment task/targetName is shown on approval surfaces, where
   U+202E visually forges who/what is being approved. */
const CONTROL_STRIP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/* loop141: mirror convergence with fw kernel (loop93) + public copy.
   NAME_STRIP also eats tab/CR/LF (a name must never forge a second
   segment line); ZWJ/ZWNJ stay so emoji sequences survive.
   ID_BAD rejects bidi/zero-width inside target ids (fail-closed:
   the segment falls back to name binding or drops). */
const NAME_STRIP = /[\u0000-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
const ID_BAD = /[\s\u0000-\u001f\u007f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;
const SEGMENT_SCAN_MAX = 256;

/**
 * 把一段文本按候选名单切成提及段＋普通文本。
 * candidates: [{ id?, name, kind? }]（id 缺省＝只有名字的候选，
 * TG 轨常态）。返回 { segments, plain }：segments 按出现顺序，
 * plain 是剔除段原文后的普通文字（段间空白折叠为单空格后裁边）。
 */
/* loop144: case fold beyond toLowerCase — word-final sigma (ς/σ),
   dotted capital I (İ folds to i + combining dot, typed plain i
   never matched) and sharp s (ß/ss) are the same name typed two
   ways; toLowerCase alone left all three unhittable. The fold is
   also the ambiguity key, so names that fold together card
   instead of dispatching to whichever sorted first. */
/* loop145: full CaseFolding remainder — ligatures (ﬀﬁﬂﬃﬄﬅﬆ),
   long s (ſ), micro sign (µ) and lunate sigma (ϲ) typed the plain
   way never matched, and fold-ambiguous ligature names dispatched
   to whichever sorted first instead of carding. */
/* loop146: CaseFolding remainder (86 entries, generated against
   Unicode CaseFolding and verified codepoint by codepoint):
   Greek symbol variants (ϐϑϕϖϰϱϵ), ypogegrammeni/prosgegrammeni
   family (ᾳ -> αι), dialytika/perispomeni decompositions,
   Armenian և + ligatures, Cyrillic ᲀ-ᲈ, ŉ/ǰ/ẖ-ẛ. Typed the
   plain way none of these matched. Deliberate divergences kept:
   İ -> i (typed plain i), ϲ -> σ; Cherokee needs no entry (JS
   toLowerCase already unifies Ꭰ/ꭰ both ways). */
const FOLD146 = {
  '\u0149': '\u02bc\u006e', '\u01f0': '\u006a\u030c', '\u0345': '\u03b9', '\u0390': '\u03b9\u0308\u0301', '\u03b0': '\u03c5\u0308\u0301', '\u03d0': '\u03b2',
  '\u03d1': '\u03b8', '\u03d5': '\u03c6', '\u03d6': '\u03c0', '\u03f0': '\u03ba', '\u03f1': '\u03c1', '\u03f5': '\u03b5',
  '\u0587': '\u0565\u0582', '\u1c80': '\u0432', '\u1c81': '\u0434', '\u1c82': '\u043e', '\u1c83': '\u0441', '\u1c84': '\u0442',
  '\u1c85': '\u0442', '\u1c86': '\u044a', '\u1c87': '\u0463', '\u1c88': '\ua64b', '\u1e96': '\u0068\u0331', '\u1e97': '\u0074\u0308',
  '\u1e98': '\u0077\u030a', '\u1e99': '\u0079\u030a', '\u1e9a': '\u0061\u02be', '\u1e9b': '\u1e61', '\u1f50': '\u03c5\u0313', '\u1f52': '\u03c5\u0313\u0300',
  '\u1f54': '\u03c5\u0313\u0301', '\u1f56': '\u03c5\u0313\u0342', '\u1f80': '\u1f00\u03b9', '\u1f81': '\u1f01\u03b9', '\u1f82': '\u1f02\u03b9', '\u1f83': '\u1f03\u03b9',
  '\u1f84': '\u1f04\u03b9', '\u1f85': '\u1f05\u03b9', '\u1f86': '\u1f06\u03b9', '\u1f87': '\u1f07\u03b9', '\u1f90': '\u1f20\u03b9', '\u1f91': '\u1f21\u03b9',
  '\u1f92': '\u1f22\u03b9', '\u1f93': '\u1f23\u03b9', '\u1f94': '\u1f24\u03b9', '\u1f95': '\u1f25\u03b9', '\u1f96': '\u1f26\u03b9', '\u1f97': '\u1f27\u03b9',
  '\u1fa0': '\u1f60\u03b9', '\u1fa1': '\u1f61\u03b9', '\u1fa2': '\u1f62\u03b9', '\u1fa3': '\u1f63\u03b9', '\u1fa4': '\u1f64\u03b9', '\u1fa5': '\u1f65\u03b9',
  '\u1fa6': '\u1f66\u03b9', '\u1fa7': '\u1f67\u03b9', '\u1fb2': '\u1f70\u03b9', '\u1fb3': '\u03b1\u03b9', '\u1fb4': '\u03ac\u03b9', '\u1fb6': '\u03b1\u0342',
  '\u1fb7': '\u03b1\u0342\u03b9', '\u1fbe': '\u03b9', '\u1fc2': '\u1f74\u03b9', '\u1fc3': '\u03b7\u03b9', '\u1fc4': '\u03ae\u03b9', '\u1fc6': '\u03b7\u0342',
  '\u1fc7': '\u03b7\u0342\u03b9', '\u1fd2': '\u03b9\u0308\u0300', '\u1fd3': '\u03b9\u0308\u0301', '\u1fd6': '\u03b9\u0342', '\u1fd7': '\u03b9\u0308\u0342', '\u1fe2': '\u03c5\u0308\u0300',
  '\u1fe3': '\u03c5\u0308\u0301', '\u1fe4': '\u03c1\u0313', '\u1fe6': '\u03c5\u0342', '\u1fe7': '\u03c5\u0308\u0342', '\u1ff2': '\u1f7c\u03b9', '\u1ff3': '\u03c9\u03b9',
  '\u1ff4': '\u03ce\u03b9', '\u1ff6': '\u03c9\u0342', '\u1ff7': '\u03c9\u0342\u03b9', '\ufb13': '\u0574\u0576', '\ufb14': '\u0574\u0565', '\ufb15': '\u0574\u056b',
  '\ufb16': '\u057e\u0576', '\ufb17': '\u0574\u056d',
};
const FOLD146_RE = /[\u0149\u01f0\u0345\u0390\u03b0\u03d0\u03d1\u03d5\u03d6\u03f0\u03f1\u03f5\u0587\u1c80\u1c81\u1c82\u1c83\u1c84\u1c85\u1c86\u1c87\u1c88\u1e96\u1e97\u1e98\u1e99\u1e9a\u1e9b\u1f50\u1f52\u1f54\u1f56\u1f80\u1f81\u1f82\u1f83\u1f84\u1f85\u1f86\u1f87\u1f90\u1f91\u1f92\u1f93\u1f94\u1f95\u1f96\u1f97\u1fa0\u1fa1\u1fa2\u1fa3\u1fa4\u1fa5\u1fa6\u1fa7\u1fb2\u1fb3\u1fb4\u1fb6\u1fb7\u1fbe\u1fc2\u1fc3\u1fc4\u1fc6\u1fc7\u1fd2\u1fd3\u1fd6\u1fd7\u1fe2\u1fe3\u1fe4\u1fe6\u1fe7\u1ff2\u1ff3\u1ff4\u1ff6\u1ff7\ufb13\ufb14\ufb15\ufb16\ufb17]/g;
const foldName144 = (s) => s.normalize('NFKC').toLowerCase() /* loop149: fullwidth-typed name (Ｂｏｔ) folds like sameDelegationName */
  .replace(/ς/g, 'σ').replace(/ß/g, 'ss')
  .replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl')
  .replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl')
  .replace(/ﬅ/g, 'st').replace(/ﬆ/g, 'st')
  .replace(/ſ/g, 's').replace(/µ/g, 'μ').replace(/ϲ/g, 'σ')
  .replace(/i\u0307/g, 'i').replace(/\u0307/g, '')
  .replace(/ı/g, 'i') /* loop147: Turkish dotless i — JS folds I->i, so a name typed the Turkish way (Işık -> ışık) or an ı-name typed with I never matched; folding ı->i joins the İ->i typed-plain rule, and I/ı names that collide card as ambiguous instead of dispatching wrong */
  .replace(FOLD146_RE, (c) => FOLD146[c]); /* loop146 */

export function parseComposerText(text, candidates) {
  const src = typeof text === 'string' ? text : '';
  const names = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && typeof c.name === 'string')
    .map((c) => {
      const name = c.name.replace(NAME_STRIP, '').trim(); /* loop141 */
      return { id: c.id, name, kind: c.kind, lower: foldName144(name) };
    })
    .filter((c) => c.name && c.name.length <= 512 && c.lower.length > 0) /* loop144: fold-empty name is not hittable */
    .sort((a, b) => b.lower.length - a.lower.length || b.name.length - a.name.length); /* loop144: longest folded match first */
  /* loop142: same folded name bound to two different ids/kinds is
     ambiguous in text — the segment keeps the name only (no id/kind),
     so the delegation gate's nameUnique check cards it instead of
     tier-1 dispatching to whichever candidate sorted first. Exact
     duplicate candidates (same id+kind) stay unambiguous. */
  const bindingsByLower = new Map();
  for (const c of names) {
    const key = `${c.id ? String(c.id) : ''}\u0000${c.kind || ''}`;
    if (!bindingsByLower.has(c.lower)) bindingsByLower.set(c.lower, new Set());
    bindingsByLower.get(c.lower).add(key);
  }
  for (const c of names) c.ambiguous = bindingsByLower.get(c.lower).size > 1;
  /* loopnight31: hit-testing sliced + lowercased the WHOLE
     remainder at every boundary trigger — a long message with
     many line-start @/# was quadratic (220k chars ~780ms).
     loop144: the fold can change length (ß typed ss, İ typed i),
     so match by folding the typed text char by char up to each
     candidate's folded length — still bounded per candidate, and
     the hit reports where the typed name actually ends. */
  /* loop144: bucket by first folded char — scanning every
     candidate per trigger was ~20x the old window test on a
     200-candidate roster. Bucket order keeps longest-first. */
  const byFirst144 = new Map();
  for (const c of names) {
    const k = c.lower[0];
    if (!byFirst144.has(k)) byFirst144.set(k, []);
    byFirst144.get(k).push(c);
  }
  const findHit = (pos) => {
    const first = foldName144(src[pos] || '');
    if (!first) return null;
    for (const c of byFirst144.get(first[0]) || []) {
      let acc = '';
      let j = pos;
      while (j < src.length && acc.length < c.lower.length) {
        acc += foldName144(src[j]);
        j += 1;
        if (!c.lower.startsWith(acc)) break;
      }
      if (acc !== c.lower) continue;
      while (j < src.length && src[j] === '\u0307') j += 1; /* loop144: decomposed dotted i */
      const after = src[j];
      if (after === undefined || /\s/.test(after)) return { c, end: j };
    }
    return null;
  };
  /* loop144: a fence is a backtick RUN — a 4-backtick fence
     containing a 3-backtick line toggled shut at the inner line
     and the @Bot inside the code block parsed as a segment.
     Opening run length L closes only on a run >= L.
     loop145: tilde fences (~~~) are the other markdown fence —
     @Bot inside one dispatched as a segment and swallowed the
     closing line into its task; a fence now closes only on the
     same char. Inline code spans (run 1-2) likewise: @Bot inside
     `code @Bot hi` dispatched. A span closes on the next run of
     exactly the same length; unclosed stays literal (no swallow).
     Closing ends are precomputed in one reverse pass so many
     unclosed ticks cannot make the scan quadratic. */
  /* loop146: a fence is a block, not any run anywhere. A mid-line
     run with prose after it on the line (look ``` here) opened a
     fence that never closed and swallowed every later segment —
     and, inside a task, the next segment cut. A run is a fence
     only at line start (<=3 spaces indent) or mid-line when the
     rest of the line is just an info token (the @Bot ``` / ```js
     same-line opener habit, closing likewise); a mid-line
     backtick run is then an inline span of that length (unclosed
     stays literal, no swallow), a mid-line tilde run plain text.
     Span pairing never crosses a fence line (block beats inline:
     a span opened before a fence paired with a tick after it and
     swallowed the segment between). */
  const fenceRun = (pos) => {
    const ch = src[pos];
    if (ch !== '`' && ch !== '~') return null;
    let n = 0;
    while (src[pos + n] === ch) n += 1;
    if (n < 3) return null;
    /* loop147: a >=4-column indent before the run is an indented
       code line, not a fence — the mid-line info arm below caught
       "    ```js" and swallowed every later segment. A backtick
       fence's info string may not contain a backtick ("```js`x"
       is a paragraph with a span, not a fence). The run reports
       whether an info string follows: a closing fence may not
       carry one, so "```js" inside a fence is code content and
       the @Bot after it stays code (it dispatched before). */
    let b = pos - 1;
    let ws = 0;
    while (b >= 0 && (src[b] === ' ' || src[b] === '\t') && ws < 16) { b -= 1; ws += 1; }
    if (b < 0 || src[b] === '\n' || src[b] === '\r') { /* loop150 CR line ending */
      let col = 0;
      for (let q = b + 1; q < pos; q++) col = src[q] === '\t' ? col + (4 - (col % 4)) : col + 1;
      let e = pos + n;
      let info = false;
      while (e < src.length && src[e] !== '\n' && src[e] !== '\r') { /* loop150 */
        if (ch === '`' && src[e] === '`') return null;
        if (!/\s/.test(src[e])) info = true;
        e += 1;
      }
      return { ch: ch, len: n, info: info, mid: false, col169: col, deep169: col >= 4 }; /* loop169 */ /* loop148 */
    }
    var col169 = 0; var ls169 = pos; /* loop169: visual column of the run */
    while (ls169 > 0 && src[ls169 - 1] !== '\n' && src[ls169 - 1] !== '\r' && pos - ls169 < 512) ls169 -= 1;
    if (ls169 > 0 && src[ls169 - 1] !== '\n' && src[ls169 - 1] !== '\r') col169 = 9999;
    else for (var q169 = ls169; q169 < pos; q169++) col169 = src[q169] === '\t' ? col169 + (4 - (col169 % 4)) : col169 + 1;
    /* loop171: a run after a pure block-marker prefix (list /
       quote / checkbox / ordered / heading markers only, incl.
       a quote marker abutting the run) is a container fence:
       its info string may contain spaces to EOL exactly like a
       line-start fence. The single-token arm below rejected
       '- ```js extra' / '> ``` js', so the content mention
       dispatched and the closer line opened an unclosed fence
       swallowing everything after it (top/deep forms were
       fine). A prose prefix keeps the loop146 single-token
       rule ('look ``` here now' is not a fence). */
    var prefix171 = col169 === 9999 ? '' : src.slice(ls169, pos);
    var container171 = prefix171.length > 0 && prefix171.length <= 256
      && /^[ \t]{0,3}(?:>[ \t]?|[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+|#{1,6}[ \t]+)+[ \t]{0,3}$/.test(prefix171); /* loop171 */
    if (pos === 0 || (!/\s/.test(src[pos - 1]) && !container171)) return null; /* loop171: >``` abuts */
    if (container171) { /* loop171 */
      let e171 = pos + n;
      let info171 = false;
      while (e171 < src.length && src[e171] !== '\n' && src[e171] !== '\r') {
        if (ch === '`' && src[e171] === '`') return null; /* loop171: backtick info */
        if (!/\s/.test(src[e171])) info171 = true;
        e171 += 1;
      }
      return { ch: ch, len: n, info: info171, mid: true, col169: col169, deep169: false }; /* loop171 */
    }
    let e = pos + n;
    while (e < src.length && src[e] !== '\n' && src[e] !== '\r' && !/\s/.test(src[e]) && e - pos - n <= 128) e += 1; /* loop150 */
    if (e - pos - n > 128) return null;
    if (ch === '`' && src.slice(pos + n, e).includes('`')) return null; /* loop147 */
    const info = e > pos + n; /* loop147 */
    while (e < src.length && (src[e] === ' ' || src[e] === '\t')) e += 1; /* loop150: CR ends the line */
    return e >= src.length || src[e] === '\n' || src[e] === '\r' ? { ch: ch, len: n, info: info, mid: true, col169: col169, deep169: false } : null; /* loop169 */ /* loop148 */
  };
  /* loop148: a mid-line fence opener ("look ```js" at line end)
     with no matching closer later is not a fence — it swallowed
     every later segment (the same-line opener habit only holds
     when the block actually closes; a line-start unclosed fence
     still swallows, that is a code block to EOF). Demotion is
     decided per opening: a mid-line run that closes an open
     fence still closes it. Suffix scan: a closer is a later
     no-info run of the same char at least as long. */
  /* loop149: one-pass line context. The bounded lazy walk missed
     quote-paragraph continuations past 16 lines / 4096 chars, a
     quote-list item's lazy line, any mention mid-quote-line or
     mid-indented-code-line, and every CRLF quote line (the walk's
     (.*)$ cannot cross \r). Classify each line once: quoted line,
     lazy quote-paragraph continuation (unbounded), indented-code
     line; the trigger's line decides in O(1). Also the paragraph
     block key for inline-span pairing: a span cannot cross a
     blank line or a leaf block (heading/HR/setext). */
  const lineStarts149 = [];
  const lineSuppress149 = [];
  const rawGtLines212 = []; /* loop212 test212 sib212: raw continuation '>' lines */
  const lineNonInt168 = []; /* loop168 */
  const lineBlock149 = [];
  const lineSpanBlock152 = []; /* loop152: span pairing key without html/table transitions */
  let spanBlock152 = 0;
  const htmlRegions150 = []; /* loop150: HTML-block char regions */
  /* loop152: fence events + mid-line demotion computed before the
     line loop — the region-validity sweep after it needs both to
     tell a <div> inside a mid-line fence (code, no region) from a
     fence run inside a <pre> region (raw text, no toggle). */
  const events148 = [];
  const fenceDemote148 = new Set();
  const fencePromote226 = new Set(); /* loop226 test226 fence226: deep fence openers with a matching closer later (see patch226 header) */
  {
    for (let p = 0; p < src.length;) {
      if (src[p] !== '`' && src[p] !== '~') { p += 1; continue; }
      let n = 0;
      while (src[p + n] === src[p]) n += 1;
      events148.push({ pos: p, len: n, ch: src[p], run: fenceRun(p) });
      p += n;
    }
    const maxClose148 = { '`': 0, '~': 0 };
    const maxClose226 = { '`': 0, '~': 0 }; /* loop226 test226 fence226: dedented closers by char */
    var deepBit169 = { '`': [], '~': [] }; /* loop169: deep closers by indent column */
    var deepQuery169 = function (ch169, limit169) { /* loop169 */
      var bit169 = deepBit169[ch169]; var res169 = 0;
      for (var x169 = Math.min(limit169, 4095) + 1; x169 > 0; x169 -= x169 & -x169)
        if ((bit169[x169] || 0) > res169) res169 = bit169[x169];
      return res169;
    };
    for (let k = events148.length - 1; k >= 0; k--) {
      const ev = events148[k];
      if (!ev.run) continue;
      if (ev.run.deep169) { /* loop169: deep run never opens, may close */
        if (maxClose226[ev.ch] >= ev.len) fencePromote226.add(ev.pos); /* loop226 test226 fence226: matching dedented closer later, promote to opener */
        if (!ev.run.info) {
          var bitU169 = deepBit169[ev.ch];
          for (var xU169 = Math.min(ev.run.col169, 4095) + 1; xU169 < 4100; xU169 += xU169 & -xU169)
            if (ev.len > (bitU169[xU169] || 0)) bitU169[xU169] = ev.len;
        }
        continue;
      }
      if (ev.run.mid && maxClose148[ev.ch] < ev.len && deepQuery169(ev.ch, ev.run.col169 + 3) < ev.len) fenceDemote148.add(ev.pos);
      if (!ev.run.info && ev.len > maxClose148[ev.ch]) maxClose148[ev.ch] = ev.len;
      if (!ev.run.mid && !ev.run.info && ev.len > maxClose226[ev.ch]) maxClose226[ev.ch] = ev.len; /* loop226 test226 fence226 */
    }
  }
  /* loop153: multi-line link syntax + image alt intervals. The
     loop152 guard was per-line, so a title/destination spanning
     lines ('[x](u "t <pre>\nmore") @Bot', dest or closing paren
     on the next line, a ref-def dest/title on following lines)
     opened an unclosed raw region and swallowed the mention
     after the link; an opener in image alt ('![a <pre>](u)
     @Bot') did the same, though alt is plain text, not markup.
     A mention inside a parsed link label/title/alt also
     dispatched and swallowed the rest of the message as its
     task. Collect bounded syntax intervals (dest/title, image
     alt, ref label) and label intervals (link text, trigger
     guard only — raw in link text keeps the loop152 pin) for
     constructs that actually parse: fake links, escaped
     brackets and undefined references guard nothing. Bare URLs
     end at '<' in the product renderer and a footnote
     definition's raw content is rendered blocks, so both keep
     suppressing (pinned in unit153). */
  var syntax153 = [];
  var label153 = [];
  var inIntervals153 = function (list, pos) {
    var lo = 0;
    var hi = list.length - 1;
    var cand = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (list[mid][0] <= pos) { cand = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return cand >= 0 && pos < list[cand][1];
  };
  var inSyntax153 = function (pos) { return inIntervals153(syntax153, pos); };
  var inLabel153 = function (pos) { return inIntervals153(label153, pos); };
  /* loop157: interval starting strictly before pos — a tag
     interval starting AT an opener pos is the opener itself
     (<div>/<pre>/<span> block or inline raw), not syntax
     hiding it; only an interval that started earlier (link
     title/alt, an outer tag's attribute) hides the opener. */
  var inIntervalsAfter157 = function (list, pos) {
    var lo157 = 0;
    var hi157 = list.length - 1;
    var cand157 = -1;
    while (lo157 <= hi157) {
      var mid157 = (lo157 + hi157) >> 1;
      if (list[mid157][0] <= pos) { cand157 = mid157; lo157 = mid157 + 1; }
      else hi157 = mid157 - 1;
    }
    return cand157 >= 0 && list[cand157][0] < pos && pos < list[cand157][1];
  };
  var inSyntaxAfter157 = function (pos) { return inIntervalsAfter157(syntax153, pos); };
  /* loop158: a list item whose content is paragraph text is a
     paragraph for the type-7 gate — prevKind 'list' hid it, so
     a <span> after '- prose' interrupted the paragraph and
     suppressed the mention / excluded a definition inside.
     Empty, heading, quote, fence, hr and indented-code items
     stay 'list' (type-7 block after them, pinned). */
  var listPara158 = function (line) {
    var rest158 = line;
    for (var k158 = 0; k158 < 32; k158++) {
      var m158 = /^[ \t]{0,3}(?:[-+*]|\d{1,9}[.)])([ \t]+|$)/.exec(rest158);
      if (!m158) break;
      if (!m158[1]) return false;
      if (m158[1].length > 4 && rest158.slice(m158[0].length).trim()) return false;
      rest158 = rest158.slice(m158[0].length);
      var cb158 = /^\[[ xX]\][ \t]+/.exec(rest158);
      if (cb158) rest158 = rest158.slice(cb158[0].length);
    }
    if (rest158 === line || !rest158.trim()) return false;
    if (/^\[[ xX]\][ \t]*$/.test(rest158)) return false;
    if (/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~|>)/.test(rest158)) return false;
    if (/^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(rest158)) return false;
    if (rest158.length <= 256 && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rest158)) return false;
    return true;
  };

  /* loop159: container paragraph + type-7 gate. A paragraph
     inside a blockquote (or quote+list / list+quote) is still
     a paragraph: a type-7 tag after it cannot interrupt it
     (prevKind 'quote'/'list' hid it, loop158 fixed list only),
     so a definition after the tag was excluded. Conversely a
     type-7 tag opening a NEW blockquote after a paragraph is
     a block (the gate only saw prevKind 'para'), so a
     definition inside it registered. container159 strips
     quote/list markers and reports the signature, quote depth
     and whether the rest is paragraph text; type7Gate159
     allows the block when the previous line is not a
     paragraph, a new list item or deeper blockquote opens,
     or an explicit container line leaves the paragraph's
     container (quote list ended, outer quote). A markerless
     line is lazy paragraph continuation; an aligned
     list-content indent continues the item paragraph.
     effPara159 carries the effective container across lazy
     and aligned continuation lines. */
  var container159 = function (line) {
    var rest159 = line;
    var sig159 = '';
    var off159 = 0;
    var code159 = false;
    var marks162 = []; /* loop162: [type, markerCol, contentCol] visual */
    var lists167 = []; /* loop167: [sigIndex, markerCol, startOrNull, checkbox, marker] */
    var vcol162 = 0; /* loop162: visual content column, checkbox-adjusted */
    var adv162 = function (col162v, str162) {
      for (var i162 = 0; i162 < str162.length; i162++) {
        var c162 = str162.charAt(i162);
        if (c162 === '\t') col162v += 4 - (col162v % 4);
        else col162v += 1;
      }
      return col162v;
    };
    for (var k159 = 0; k159 < 32; k159++) {
      var q159 = /^[ \t]{0,3}>[ \t]?/.exec(rest159);
      if (q159 && indent165(q159[0].slice(0, q159[0].indexOf('>')), vcol162) < 4) { /* loop166: marker indent is visual */
        sig159 += 'q'; off159 += q159[0].length;
        var qTrailTab166 = q159[0].charAt(q159[0].length - 1) === '\t'; /* loop166 */
        var qContent166 = qTrailTab166
          ? adv162(vcol162, q159[0].slice(0, -1)) + 1 /* loop166: tab trail = one virtual space + remainder */
          : adv162(vcol162, q159[0]);
        marks162.push(['q', adv162(vcol162, q159[0].slice(0, q159[0].indexOf('>'))), qContent166]); /* loop162 loop166 */
        var qRest166 = rest159.slice(q159[0].length);
        if (qTrailTab166) qRest166 = ' '.repeat(adv162(vcol162, q159[0]) - qContent166) + qRest166; /* loop166: partial-tab remainder */
        vcol162 = qContent166; /* loop162 loop166 */
        rest159 = qRest166; continue;
      }
      var l159 = /^[ \t]{0,3}(?:[-+*]|\d{1,9}[.)])([ \t]+|$)/.exec(rest159);
      if (l159 && indent165(/^[ \t]*/.exec(l159[0])[0], vcol162) < 4) { /* loop166: marker indent is visual */
        var trailCol165 = adv162(vcol162, l159[0].slice(0, l159[0].length - (l159[1] ? l159[1].length : 0))); /* loop165 */
        if (l159[1] && adv162(trailCol165, l159[1]) - trailCol165 > 4 && rest159.slice(l159[0].length).trim()) code159 = true; /* loop165: visual trail */
        var marker167 = /^[ \t]*([-+*]|\d{1,9}[.)])/.exec(l159[0])[1]; /* loop167 */
        var list167 = [sig159.length, adv162(vcol162, /^[ \t]*/.exec(l159[0])[0]), /\d/.test(marker167.charAt(0)) ? parseInt(marker167, 10) : null, false, marker167]; /* loop167 */
        lists167.push(list167); /* loop167 */
        sig159 += 'l'; off159 += l159[0].length;
        marks162.push(['l', adv162(vcol162, /^[ \t]*/.exec(l159[0])[0]), adv162(vcol162, l159[0])]); /* loop162 */
        vcol162 = adv162(vcol162, l159[0]); /* loop162 */
        rest159 = rest159.slice(l159[0].length);
        if (!l159[1]) break;
        var cb159 = /^\[[ xX]\][ \t]+/.exec(rest159);
        if (cb159) { list167[3] = true; /* loop167 */ off159 += cb159[0].length; rest159 = rest159.slice(cb159[0].length); } /* loop162: checkbox does not advance vcol162 */
        continue;
      }
      break;
    }
    var para159 = !code159 && !!rest159.trim()
      && !/^\[[ xX]\][ \t]*$/.test(rest159)
      && indent165(rest159, vcol162) < 4 /* loop165: visual rest indent */
      && !/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~)/.test(rest159)
      && !/^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(rest159)
      && !(rest159.length <= 256 && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rest159));
    return { sig: sig159, off: off159, rest: rest159, para: para159, code: code159,
      marks162: marks162, col162: vcol162, lists167: lists167, /* loop162 loop167 */
      qd: (sig159.match(/q/g) || []).length, hasList: sig159.indexOf('l') >= 0 };
  };
  var aligned159 = function (prev159, cur159) {
    return prev159.sig.charAt(prev159.sig.length - 1) === 'l'
      && cur159.sig === prev159.sig.replace(/l+$/, '') /* loop164: nested-item continuation drops every list level */
      && col160(cur159) >= prev159.col162; /* loop164: visual columns, a tab-aligned continuation is aligned */
  };
  /* loop172: relative indent of an aligned list-item
     continuation line, or -1. A construct aligned to the item
     content column (absolute indent >=4, relative <4) after
     item prose classified by absolute indent, so a type-6
     HTML block / definition / table never opened and the
     content mention dispatched; relative indent >=4 stays
     indented code / paragraph text. */
  var aligned172 = function (prev172, cur172) {
    if (!prev172 || !prev172.para || !aligned159(prev172, cur172)) return -1;
    var rel172 = col160(cur172) - prev172.col162;
    return rel172 < 4 ? rel172 : -1;
  };
  /* loop173: item context independent of paragraph state.
     loop172 aligned172 required prevPara, so an aligned type-6 /
     type-7 HTML block or table after an item heading, empty or
     checkbox-only item, setext/aligned heading, or an aligned
     paragraph following a heading never opened (LF dispatched,
     CRLF suppressed). ctx173 tracks the effective list item
     (signature to the last list marker, its content column, and
     whether the last leaf is paragraph-like for the type-7
     gate: item prose and definitions stay paragraph-like, a
     heading/empty/setext/fence/table/html/blank leaf does not).
     A dedented markerless line ends the context; a blank line
     keeps it (the next aligned line is still in the item); a
     non-interrupting list line (loop167) is paragraph text and
     does not replace it. Relative indent >=4 stays code/text. */
  var aligned173 = function (ctx173, cur173) {
    if (!ctx173 || !aligned159(ctx173, cur173)) return -1;
    var rel173 = col160(cur173) - ctx173.col162;
    return rel173 < 4 ? rel173 : -1;
  };
  var ctx173Of = function (cur173) {
    var i173 = cur173.sig.lastIndexOf('l');
    if (i173 < 0) return null;
    var sig173 = cur173.sig.slice(0, i173 + 1);
    return { sig: sig173, qd: (sig173.match(/q/g) || []).length,
      col162: cur173.marks162[i173][2], marks173: cur173.marks162.slice(0, i173 + 1), /* loop174 */
      para173: i173 === cur173.sig.length - 1 && !!cur173.para };
  };
  /* loop178: split-line nested item keeps ancestor marks
     (loop177 family). A nested item on its own line ('-' +
     '  - # h', '- - # h' + '  - # x', '- prose' + '  - # h')
     replaced ctx173 with only that line's marks, losing the
     ancestor mark: an ancestor-aligned HTML block ('  <div>')
     then recorded empty sig / column 0 (ancestor177 saw no
     ancestor), exit162 never fired and the outer sibling
     item/definition and dedented/lazy lines were swallowed,
     while the same-line form ('- - # h') dispatches.
     merge178 prepends live ancestor marks whose content
     column is at/before the first non-duplicate new marker
     (same container type at the divergence point, so an
     outside-quote line gains no quote ancestor). */
  var merge178 = function (ctx178, base178) {
    if (!ctx178 || !base178 || !ctx178.marks173) return base178;
    var i178 = 0;
    while (i178 < base178.marks173.length && i178 < ctx178.marks173.length
      && base178.sig.charAt(i178) === ctx178.sig.charAt(i178)
      && base178.marks173[i178][1] === ctx178.marks173[i178][1]
      && base178.marks173[i178][2] === ctx178.marks173[i178][2]) i178++;
    if (i178 >= base178.marks173.length) return base178;
    if (i178 >= ctx178.marks173.length
      || ctx178.sig.charAt(i178) !== base178.sig.charAt(i178)) return base178;
    var j178 = i178;
    while (j178 < ctx178.marks173.length
      && ctx178.marks173[j178][2] <= base178.marks173[i178][1]) j178++;
    if (j178 === i178) return base178;
    var marks178 = base178.marks173.slice(0, i178)
      .concat(ctx178.marks173.slice(i178, j178), base178.marks173.slice(i178));
    if (marks178.length > 32) return base178;
    var sig178 = base178.sig.slice(0, i178) + ctx178.sig.slice(i178, j178)
      + base178.sig.slice(i178);
    return { sig: sig178, qd: (sig178.match(/q/g) || []).length,
      col162: base178.col162, marks173: marks178, para173: base178.para173 };
  };
  /* loop225 test225 blk225: marker-column type-6 opener
     record on ctx173 (see patch225 header): blk225Deep
     is the loop224 deep-mark gate plus no quote;
     blk225CloseCtx matches a closing line against the
     recorded tag so both line loops can record the
     item ctx in that line's block state. */
  var blk225Deep = function (ctx225) { /* loop225 test225 blk225 */
    var last225 = ctx225 && ctx225.marks173 && ctx225.marks173[ctx225.marks173.length - 1]; /* loop225 test225 blk225 */
    return last225 && ctx225.marks173.length > 1 && last225[1] >= 4 && !ctx225.qd
      && ctx225.sig.charAt(ctx225.sig.length - 1) === 'l'
      && ctx225.sig.charAt(ctx225.sig.length - 2) === 'l' ? last225 : null; /* loop225 test225 blk225 */
  };
  var blk225CloseCtx = function (ctx225, line225) { /* loop225 test225 blk225 */
    if (!ctx225 || !ctx225.blk225 || !blk225Deep(ctx225)) return null; /* loop225 test225 blk225 */
    var m225 = /^[ \t]{0,3}<\/([A-Za-z][A-Za-z0-9-]*)(?:[\s>]|$)/.exec(line225); /* loop225 test225 blk225 */
    return m225 && m225[1].toLowerCase() === ctx225.blk225 ? ctx225 : null; /* loop225 test225 blk225 */
  };
  /* loop237 test237 qnest237: nested same-tag type-7 region
     depth on the qspan236 record ('span#2', plain = 1);
     net-count leading-run openers minus closes per line. */
  var qnest237 = function (blk237, rest237, strip237) { /* loop237 test237 qnest237 */
    var pend244In = !!blk237 && blk237.charAt(blk237.length - 1) === '@'; /* loop244 test244 qref244: dest-only refdef on the previous line, its title may be this line */
    var pend245In = !!blk237 && blk237.charAt(blk237.length - 1) === '%'; /* loop245 test245 qdest245: label-only refdef on the previous line, its destination may be this line */
    var pend246In = !!blk237 && blk237.charAt(blk237.length - 1) === '!'; /* loop246 test246 qinl246: dest-only inline link on the previous line, its title may be this line */
    var pend247In = !!blk237 && blk237.charAt(blk237.length - 1) === '?'; /* loop247 test247 qind247: opener-only inline link on the previous line, its destination may be this line */
    var pend250In = !!blk237 && blk237.charAt(blk237.length - 1) === '&'; /* loop250 test250 qcp250: destination+title complete on the previous line, its closing ')' may be this line */
    var pend251In = !!blk237 && (blk237.charAt(blk237.length - 1) === '~' || blk237.charAt(blk237.length - 1) === '+'); var pend255Ref = !!blk237 && blk237.charAt(blk237.length - 1) === '+'; /* loop251 test251 qtxt251 loop255 test255 qlab255 loop256 test256 qbal256: unclosed link text on the previous line, its '](destination)' may be this line; '+' is a reference-definition-eligible label (line/list-marker start, balanced plain inner brackets allowed, no inner image/link, not a footnote '^' label), its ']:' completion may be this line too */
    var last252 = blk237 ? blk237.charAt(blk237.length - 1) : ''; /* loop252 test252 qtit252: pending-title suffix, quote char inline, ^/$/* refdef dq/sq/paren */
    var pend252In = !!blk237 && ('"\'(^$*'.indexOf(last252) >= 0); /* loop252 test252 qtit252: unclosed link title on the previous line, its closing delimiter may be this line */
    var pend252Quote = last252 === '^' ? '"' : last252 === '$' ? "'" : last252 === '*' ? '(' : last252; /* loop252 test252 qtit252 */
    var pend252Ref = last252 === '^' || last252 === '$' || last252 === '*'; /* loop252 test252 qtit252: reference-definition title, end of line after it, not ')' */
    var pend253In = !!blk237 && (last252 === '>' || last252 === '<'); /* loop253 test253 qang253: unclosed angle destination on the previous line, its closing '>' may be this line, '>' inline / '<' reference definition */
    var pend253Ref = last252 === '<'; /* loop253 test253 qang253: reference-definition destination, end of line / title after it, not ')' */
    var pend257In = !!blk237 && (last252 === ';' || last252 === '-'); /* loop257 test257 qcom257 loop271 test271 qbcom271: unclosed HTML comment on the previous line (';' plain, '-' inside an unclosed bracket text), its '-->' may be this line */
    var pend258In = !!blk237 && (last252 === ':' || last252 === '/'); /* loop258 test258 qcd258 loop271 test271 qbcd271: unclosed CDATA section on the previous line (':' plain, '/' inside an unclosed bracket text), its ']]>' may be this line */
    var pend259In = !!blk237 && (last252 === '=' || last252 === '\\'); /* loop259 test259 qpi259 loop271 test271 qbpi271: unclosed processing instruction on the previous line ('=' plain, '\\' inside an unclosed bracket text), its '?>' may be this line */
    var pend260In = !!blk237 && (last252 === '`' || last252 === '|' || last252 === 'L' || last252 === 'J' || last252 === '[' || last252 === '{'); var pend260Run = last252 === '|' || last252 === 'J' || last252 === '{' ? 2 : 1; /* loop260 test260 qcs260 loop266 test266 qlcs266 loop270 test270 qpcs270: unclosed codespan (run 1 '`' / run 2 '|', inside a refdef-eligible label 'L' / 'J', inside a plain unclosed bracket text '[' / '{') on the previous line, its exact-run terminator may be this line */
    var pend261In = !!blk237 && (last252 === '}' || last252 === ']' || last252 === ')' || last252 === 'D' || last252 === 'Q' || last252 === 'A'); /* loop261 test261 qdecl261 loop267 test267 qldecl267: unclosed declaration on the previous line ('}' no quote / ']' inside double quote / ')' inside single quote, inside a refdef-eligible label 'D' / 'Q' / 'A'), its quote-aware '>' may be this line */
    var pend262In = !!blk237 && (last252 === '.' || last252 === ',' || last252 === '_' || last252 === 'G' || last252 === 'H' || last252 === 'K'); /* loop262 test262 qattr262 loop268 test268 qlattr268: unclosed HTML tag on the previous line ('.' no quote / ',' inside double quote / '_' inside single quote, inside a refdef-eligible label 'G' / 'H' / 'K'), its quote-aware '>' may be this line */
    var pend263In = !!blk237 && 'SYETXINFMBCOPRUVWZ'.indexOf(last252) >= 0; var pend263Name = { S: 'script', Y: 'style', E: 'textarea', T: 'title', X: 'xmp', I: 'iframe', N: 'noembed', F: 'noframes', M: 'template', B: 'script', C: 'style', O: 'textarea', P: 'title', R: 'xmp', U: 'iframe', V: 'noembed', W: 'noframes', Z: 'template' }[last252] || ''; /* loop263 test263 qraw263 loop269 test269 qlraw269: unclosed raw-text/RCDATA element on the previous line (uppercase name code, the recorded tag is always lowercase; inside a refdef-eligible label 'B'/'C'/'O'/'P'/'R'/'U'/'V'/'W'/'Z'), its matching close may be this line */
    var core244 = pend244In || pend245In || pend246In || pend247In || pend250In || pend251In || pend252In || pend253In || pend257In || pend258In || pend259In || pend260In || pend261In || pend262In || pend263In ? blk237.slice(0, -1) : blk237; /* loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259 */
    if ((pend244In || pend245In || pend246In || pend247In || pend250In || pend251In || pend252In || pend253In || pend257In || pend258In || pend259In || pend260In || pend261In || pend262In || pend263In) && /#1$/.test(core244)) core244 = core244.slice(0, -2); /* loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259: depth-1 plain form */
    if (!blk237 || !rest237) return core244; /* loop237 test237 qnest237 loop244 test244 qref244: empty line expires the pending title */
    var h237 = core244.indexOf('#'); /* loop237 test237 qnest237 loop244 test244 qref244 */
    var tag237 = h237 > 0 ? core244.slice(0, h237) : core244; /* loop237 test237 qnest237 loop244 test244 qref244 */
    if (/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(tag237)) return blk237; /* loop237 test237 qnest237: type-6 carrier record untouched */
    var depth237 = h237 > 0 ? parseInt(core244.slice(h237 + 1), 10) || 0 : 1; /* loop237 test237 qnest237 loop244 test244 qref244 */
    var low237 = rest237.toLowerCase(); /* loop237 test237 qnest237 */
    if (strip237) low237 = low237.replace(/^[ \t]*(?:>[ \t]?)+/, ''); /* loop237 test237 qnest237: replay full line */
    var pend244Out = false; /* loop244 test244 qref244: this line is a dest-only refdef, title may follow */
    var pend245Out = false; /* loop245 test245 qdest245: this line is a label-only refdef, destination may follow */
    var pend246Out = false; /* loop246 test246 qinl246: this line ends in a dest-only inline link, title may follow */
    var pend247Out = false; /* loop247 test247 qind247: this line ends in an opener-only inline link, destination may follow */
    var pend250Out = false; /* loop250 test250 qcp250: this line ends in a destination+title-complete inline link, closing ')' may follow */
    var pend251Out = false; /* loop251 test251 qtxt251 loop255 test255 qlab255: this line ends in unclosed link text, its '](destination)' may follow; true = '~' plain text, '+' = refdef-eligible label */
    var pend252Out = ''; /* loop252 test252 qtit252: this line ends inside a link title, suffix char, its closing delimiter may follow */
    var title252 = function (str252, from252, q252) { var p252 = from252; while (p252 < str252.length) { var c252 = str252.charAt(p252); if (c252 === '\\' && p252 + 1 < str252.length && /[!-\/:-@\[-`{-~]/.test(str252.charAt(p252 + 1))) { p252 += 2; continue; } if (q252 === '(' && c252 === '(') return -2; if (c252 === (q252 === '(' ? ')' : q252)) return p252; p252++; } return -1; }; /* loop252 test252 qtit252: closing-delimiter index, -1 unclosed, -2 unescaped '(' inside a paren title */
    var suffix252 = function (q252, ref252) { return ref252 ? (q252 === '"' ? '^' : q252 === "'" ? '$' : '*') : q252; }; /* loop252 test252 qtit252 */
    var pend253Out = ''; /* loop253 test253 qang253: this line ends inside an angle destination, suffix char, its closing '>' may follow */
    var pend257Out = false; /* loop257 test257 qcom257: this line ends inside an HTML comment, its '-->' may follow */
    var pend258Out = false; /* loop258 test258 qcd258: this line ends inside a CDATA section, its ']]>' may follow */
    var pend259Out = false; /* loop259 test259 qpi259: this line ends inside a processing instruction, its '?>' may follow */
    var pend260Out = ''; /* loop260 test260 qcs260: this line ends inside a codespan, suffix char, its exact-run terminator may follow */
    var pend261Out = ''; /* loop261 test261 qdecl261: this line ends inside a declaration, suffix char, its quote-aware '>' may follow */
    var pend262Out = ''; /* loop262 test262 qattr262: this line ends inside an HTML tag, suffix char, its quote-aware '>' may follow */
    var pend263Out = ''; /* loop263 test263 qraw263: this line ends inside a raw-text/RCDATA element, name-code suffix char, its matching close may follow */
    var angle253 = function (str253, from253) { var p253 = from253; while (p253 < str253.length) { var c253 = str253.charAt(p253); if (c253 === '\\' && p253 + 1 < str253.length && /[!-\/:-@\[-`{-~]/.test(str253.charAt(p253 + 1))) { p253 += 2; continue; } if (c253 === '<') return -2; if (c253 === '>') return p253; p253++; } return -1; }; /* loop253 test253 qang253: closing-'>' index, -1 unclosed, -2 unescaped '<' inside the destination */
    if (pend245In) { /* loop245 test245 qdest245: a destination (plus optional title) alone on the next line is inert, anything else expires the pending destination */
      var ds245 = /^[ \t]*/.exec(low237)[0].length, dp245 = ds245, dok245 = false, dt245 = false;
      if (low237.charAt(dp245) === '<') { /* loop245 test245 qdest245: angle destination */
        dp245++;
        while (dp245 < low237.length) { var ac245 = low237.charAt(dp245); if (ac245 === '\\' && dp245 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp245 + 1))) { dp245 += 2; continue; } if (ac245 === '>') break; if (ac245 === '<') { dp245 = -1; break; } dp245++; }
        if (dp245 > ds245 && dp245 < low237.length) { dp245++; dok245 = true; }
        else if (dp245 >= low237.length) { pend253Out = '<'; low237 = low237.slice(0, ds245) + ' '.repeat(low237.length - ds245); } /* loop253 test253 qang253: refdef angle destination started on the pending line, unclosed, blank it and carry the destination */
      } else { /* loop245 test245 qdest245: bare destination, balanced parens, no '<'/'>' */
        var dd245 = 0;
        while (dp245 < low237.length) { var bc245 = low237.charAt(dp245); if (bc245 === ' ' || bc245 === '\t') break; if (bc245 === '<' || bc245 === '>') { dp245 = -1; break; } if (bc245 === '\\' && dp245 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp245 + 1))) { dp245 += 2; continue; } if (bc245 === '(') dd245++; else if (bc245 === ')') { if (dd245 === 0) break; dd245--; } dp245++; }
        if (dp245 > ds245 && dd245 === 0) dok245 = true;
      }
      if (dok245) {
        var ws245 = dp245;
        while (ws245 < low237.length && (low237.charAt(ws245) === ' ' || low237.charAt(ws245) === '\t')) ws245++;
        if (ws245 >= low237.length) { pend244Out = true; dt245 = true; } /* loop245 test245 qdest245: dest-only, title may be on the next line (qref244) */
        else if (ws245 > dp245) { /* loop245 test245 qdest245: title after the destination, nothing after it */
          var tq245 = low237.charAt(ws245), te245 = ws245 + 1;
          if (tq245 === '"' || tq245 === "'" || tq245 === '(') {
            while (te245 < low237.length) { var tc245 = low237.charAt(te245); if (tc245 === '\\' && te245 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te245 + 1))) { te245 += 2; continue; } if (tq245 === '(' && tc245 === '(') { te245 = -1; break; } if (tc245 === (tq245 === '(' ? ')' : tq245)) break; te245++; }
            if (te245 > ws245 && te245 < low237.length && /^[ \t]*$/.test(low237.slice(te245 + 1))) { dp245 = te245 + 1; dt245 = true; }
            else if (te245 >= low237.length) { pend252Out = suffix252(tq245, true); low237 = low237.slice(0, ds245) + ' '.repeat(low237.length - ds245); } /* loop252 test252 qtit252: refdef title started after the destination on the pending line, unclosed, blank both and carry the title */
          }
        }
        if (dt245) low237 = low237.slice(0, ds245) + ' '.repeat(low237.length - ds245);
      }
    }
    if (pend244In) { /* loop244 test244 qref244: a title-only next line is inert, anything else expires the pending title */
      var ts244 = /^[ \t]*/.exec(low237)[0].length, tq244 = low237.charAt(ts244), te244 = ts244 + 1;
      if (tq244 === '"' || tq244 === "'" || tq244 === '(') {
        while (te244 < low237.length) { var tc244 = low237.charAt(te244); if (tc244 === '\\' && te244 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te244 + 1))) { te244 += 2; continue; } if (tq244 === '(' && tc244 === '(') { te244 = -1; break; } if (tc244 === (tq244 === '(' ? ')' : tq244)) break; te244++; }
        if (te244 > ts244 && te244 < low237.length && /^[ \t]*$/.test(low237.slice(te244 + 1)))
          low237 = low237.slice(0, ts244) + ' '.repeat(te244 + 1 - ts244) + low237.slice(te244 + 1);
        else if (te244 >= low237.length) { pend252Out = suffix252(tq244, true); low237 = low237.slice(0, ts244) + ' '.repeat(low237.length - ts244); } /* loop252 test252 qtit252: refdef title started on the pending line, unclosed, blank it and carry the title */
      }
    }
    if (pend246In) { /* loop246 test246 qinl246: a title plus the closing ')' at the start of the next line is inert, prose after it counts, anything else expires the pending inline title */
      var ts246 = /^[ \t]*/.exec(low237)[0].length, tq246 = low237.charAt(ts246), te246 = ts246 + 1;
      if (tq246 === '"' || tq246 === "'" || tq246 === '(') {
        while (te246 < low237.length) { var tc246 = low237.charAt(te246); if (tc246 === '\\' && te246 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te246 + 1))) { te246 += 2; continue; } if (tq246 === '(' && tc246 === '(') { te246 = -1; break; } if (tc246 === (tq246 === '(' ? ')' : tq246)) break; te246++; }
        if (te246 > ts246 && te246 < low237.length) {
          var ws246 = te246 + 1;
          while (ws246 < low237.length && (low237.charAt(ws246) === ' ' || low237.charAt(ws246) === '\t')) ws246++;
          if (low237.charAt(ws246) === ')')
            low237 = low237.slice(0, ts246) + ' '.repeat(ws246 + 1 - ts246) + low237.slice(ws246 + 1);
          else if (ws246 >= low237.length) { pend250Out = true; low237 = low237.slice(0, ts246) + ' '.repeat(ws246 - ts246) + low237.slice(ws246); } /* loop250 test250 qcp250: title alone complete at end of line, blank it and hand over to the pending closing ')', which may be on the next line */
        } else if (te246 >= low237.length) { pend252Out = tq246; low237 = low237.slice(0, ts246) + ' '.repeat(low237.length - ts246); } /* loop252 test252 qtit252: inline title started on the pending line, unclosed, blank it and carry the title */
      }
    }
    if (pend247In) { /* loop247 test247 qind247: a destination plus optional title and the closing ')' at the start of the next line is inert, prose after it counts, anything else expires the pending inline destination */
      var ds247 = /^[ \t]*/.exec(low237)[0].length, dp247 = ds247, dok247 = false;
      if (low237.charAt(dp247) === '<') { /* loop247 test247 qind247: angle destination */
        dp247++;
        while (dp247 < low237.length) { var ac247 = low237.charAt(dp247); if (ac247 === '\\' && dp247 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp247 + 1))) { dp247 += 2; continue; } if (ac247 === '>') break; if (ac247 === '<') { dp247 = -1; break; } dp247++; }
        if (dp247 > ds247 && dp247 < low237.length) { dp247++; dok247 = true; }
        else if (dp247 >= low237.length) { pend253Out = '>'; low237 = low237.slice(0, ds247) + ' '.repeat(low237.length - ds247); } /* loop253 test253 qang253: inline angle destination started on the pending line, unclosed, blank it and carry the destination */
      } else if (dp247 < low237.length && low237.charAt(dp247) !== '"' && low237.charAt(dp247) !== "'" && low237.charAt(dp247) !== '(') { /* loop247 test247 qind247: bare destination, balanced parens, no '<'/'>'; a quote/paren start is a title-only empty destination, not this class */
        var dd247 = 0;
        while (dp247 < low237.length) { var bc247 = low237.charAt(dp247); if (bc247 === ' ' || bc247 === '\t') break; if (bc247 === '<' || bc247 === '>') { dp247 = -1; break; } if (bc247 === '\\' && dp247 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp247 + 1))) { dp247 += 2; continue; } if (bc247 === '(') dd247++; else if (bc247 === ')') { if (dd247 === 0) break; dd247--; } dp247++; }
        if (dp247 > ds247 && dd247 === 0) dok247 = true;
      }
      if (dok247) {
        var ws247 = dp247;
        while (ws247 < low237.length && (low237.charAt(ws247) === ' ' || low237.charAt(ws247) === '\t')) ws247++;
        var de247 = -1; /* loop247 test247 qind247: end of the completed inline link, -1 = not completed on this line */
        if (low237.charAt(ws247) === ')') de247 = ws247 + 1;
        else if (ws247 > dp247) { /* loop247 test247 qind247: title after the destination, then the closing ')' */
          var tq247 = low237.charAt(ws247), te247 = ws247 + 1;
          if (tq247 === '"' || tq247 === "'" || tq247 === '(') {
            while (te247 < low237.length) { var tc247 = low237.charAt(te247); if (tc247 === '\\' && te247 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te247 + 1))) { te247 += 2; continue; } if (tq247 === '(' && tc247 === '(') { te247 = -1; break; } if (tc247 === (tq247 === '(' ? ')' : tq247)) break; te247++; }
            if (te247 > ws247 && te247 < low237.length) {
              var tw247 = te247 + 1;
              while (tw247 < low237.length && (low237.charAt(tw247) === ' ' || low237.charAt(tw247) === '\t')) tw247++;
              if (low237.charAt(tw247) === ')') de247 = tw247 + 1;
              else if (tw247 >= low237.length) { pend250Out = true; de247 = tw247; } /* loop250 test250 qcp250: destination+title complete at end of the pending line, blank both and hand over to the pending closing ')' */
            } else if (te247 >= low237.length) { pend252Out = tq247; low237 = low237.slice(0, ds247) + ' '.repeat(low237.length - ds247); } /* loop252 test252 qtit252: inline title started after the destination on the pending line, unclosed, blank both and carry the title */
          }
        }
        if (de247 > ds247) low237 = low237.slice(0, ds247) + ' '.repeat(de247 - ds247) + low237.slice(de247);
        else if (ws247 >= low237.length) { pend246Out = true; pend247Out = false; low237 = low237.slice(0, ds247) + ' '.repeat(ws247 - ds247) + low237.slice(ws247); } /* loop248 test248 qdit248: destination alone on the next line, blank it (an angle destination may itself hold the close/opener) and hand over to the qinl246 pending inline title, title may be on the third line */
      } else if (low237.charAt(ds247) === '"' || low237.charAt(ds247) === "'" || low237.charAt(ds247) === '(') { /* loop249 test249 qet249: title-only empty destination on the next line (the line ending after '(' is the whitespace qlink241 needs same-line), a title plus the closing ')' at the start of the line is inert, prose after it counts, anything else expires it */
        var tq249 = low237.charAt(ds247), te249 = ds247 + 1;
        while (te249 < low237.length) { var tc249 = low237.charAt(te249); if (tc249 === '\\' && te249 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te249 + 1))) { te249 += 2; continue; } if (tq249 === '(' && tc249 === '(') { te249 = -1; break; } if (tc249 === (tq249 === '(' ? ')' : tq249)) break; te249++; }
        if (te249 > ds247 && te249 < low237.length) {
          var tw249 = te249 + 1;
          while (tw249 < low237.length && (low237.charAt(tw249) === ' ' || low237.charAt(tw249) === '\t')) tw249++;
          if (low237.charAt(tw249) === ')') low237 = low237.slice(0, ds247) + ' '.repeat(tw249 + 1 - ds247) + low237.slice(tw249 + 1);
          else if (tw249 >= low237.length) { pend250Out = true; low237 = low237.slice(0, ds247) + ' '.repeat(tw249 - ds247) + low237.slice(tw249); } /* loop250 test250 qcp250: empty-destination title complete at end of the pending line, blank it and hand over to the pending closing ')' */
        } else if (te249 >= low237.length) { pend252Out = tq249; low237 = low237.slice(0, ds247) + ' '.repeat(low237.length - ds247); } /* loop252 test252 qtit252: empty-destination title started on the pending line, unclosed, blank it and carry the title */
      }
    }
    if (pend250In) { /* loop250 test250 qcp250: a closing ')' at the start of the next line is inert, prose after it counts, anything else expires the pending close */
      var cs250 = /^[ \t]*/.exec(low237)[0].length;
      if (low237.charAt(cs250) === ')') low237 = low237.slice(0, cs250) + ' ' + low237.slice(cs250 + 1);
    }
    if (pend251In) { /* loop251 test251 qtxt251: the matching ']' plus '(' at the completion of the wrapped link text blanks its destination/title (handing over to the qinl246/qind247/qcp250 chains), a still-unclosed text line carries on, anything else expires the pending text */
      var bp251 = 0, bd251 = 1, bstack251 = [], bnest251 = false, blab255 = false, bsteps251 = 0, bbudget251 = low237.length * 4 + 1024, bclose251 = -1; /* loop255 test255 qlab255 loop256 test256 qbal256: blab255 = an inner image bracket appeared in the wrapped label, no longer a reference-definition label; balanced plain inner brackets keep it */
      while (bp251 < low237.length) {
        if (++bsteps251 > bbudget251) { bnest251 = true; break; }
        var bc251 = low237.charAt(bp251);
        if (bc251 === '\\' && bp251 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(bp251 + 1))) { bp251 += 2; continue; }
        if (bc251 === '`') {
          var be251 = bp251; while (be251 < low237.length && low237.charAt(be251) === '`') be251++;
          var brun251 = be251 - bp251, bs251 = be251, bfound251 = -1;
          while (bs251 < low237.length) { if (++bsteps251 > bbudget251) { bnest251 = true; break; } if (low237.charAt(bs251) === '`') { var bt251 = bs251; while (bt251 < low237.length && low237.charAt(bt251) === '`') bt251++; if (bt251 - bs251 === brun251) { bfound251 = bs251; break; } bs251 = bt251; } else bs251++; }
          bp251 = bfound251 >= 0 ? bfound251 + brun251 : be251; continue;
        }
        if (bc251 === '<' && low237.startsWith('<!--', bp251)) { var bcm251 = low237.indexOf('-->', bp251 + 4); if (bcm251 >= 0) { bsteps251 += bcm251 - bp251; bp251 = bcm251 + 3; continue; } }
        if (bc251 === '<' && /[a-z\/!?]/.test(low237.charAt(bp251 + 1))) {
          var bte251 = bp251 + 1, btq251 = '';
          while (bte251 < low237.length) { if (++bsteps251 > bbudget251) { bnest251 = true; break; } var btc251 = low237.charAt(bte251); if (btq251) { if (btc251 === btq251) btq251 = ''; } else if (btc251 === '"' || btc251 === "'") btq251 = btc251; else if (btc251 === '>') break; bte251++; }
          if (bte251 < low237.length) { bp251 = bte251 + 1; continue; }
        }
        if (bc251 === '[') { var bimg256 = bp251 > 0 && low237.charAt(bp251 - 1) === '!' && !(bp251 > 1 && low237.charAt(bp251 - 2) === '\\'); if (bimg256) blab255 = true; bstack251.push(bimg256); bd251++; bp251++; continue; } /* loop255 test255 qlab255 loop256 test256 qbal256 */
        if (bc251 === ']') { var bfr251 = bstack251.pop(); bd251--; if (bd251 > 0 && !bfr251 && (low237.charAt(bp251 + 1) === '(' || low237.charAt(bp251 + 1) === '[')) bnest251 = true; if (bd251 === 0) { bclose251 = bp251; break; } bp251++; continue; }
        bp251++;
      }
      if (bclose251 >= 0 && !bnest251 && low237.charAt(bclose251 + 1) === '(') {
        var dp251 = bclose251 + 2, dw251 = 0;
        while (dp251 < low237.length && (low237.charAt(dp251) === ' ' || low237.charAt(dp251) === '\t')) { dp251++; dw251++; }
        var title251 = function (ts251) { var tq251 = low237.charAt(ts251), te251 = ts251 + 1; while (te251 < low237.length) { var tc251 = low237.charAt(te251); if (tc251 === '\\' && te251 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te251 + 1))) { te251 += 2; continue; } if (tq251 === '(' && tc251 === '(') return -2; if (tc251 === (tq251 === '(' ? ')' : tq251)) return te251; te251++; } return -1; }; /* loop252 test252 qtit252: -2 paren-inner invalid, -1 unclosed title */
        if (dp251 >= low237.length) pend247Out = true; /* loop251 test251 qtxt251: '(' alone after the wrapped text, destination may be on the next line (qind247) */
        else if (dw251 > 0 && (low237.charAt(dp251) === '"' || low237.charAt(dp251) === "'" || low237.charAt(dp251) === '(')) { /* loop251 test251 qtxt251: title-only empty destination after the wrapped text */
          var te251 = title251(dp251);
          if (te251 > dp251) {
            var tw251 = te251 + 1;
            while (tw251 < low237.length && (low237.charAt(tw251) === ' ' || low237.charAt(tw251) === '\t')) tw251++;
            if (low237.charAt(tw251) === ')') low237 = low237.slice(0, dp251) + ' '.repeat(tw251 + 1 - dp251) + low237.slice(tw251 + 1);
            else if (tw251 >= low237.length) { pend250Out = true; low237 = low237.slice(0, dp251) + ' '.repeat(tw251 - dp251) + low237.slice(tw251); }
          } else if (te251 === -1) { pend252Out = low237.charAt(dp251); low237 = low237.slice(0, dp251) + ' '.repeat(low237.length - dp251); } /* loop252 test252 qtit252: empty-destination title started after the wrapped text, unclosed, blank it and carry the title */
        } else if (low237.charAt(dp251) !== ')') { /* loop251 test251 qtxt251: destination after the wrapped text */
          var ds251 = dp251, dok251 = false;
          if (low237.charAt(dp251) === '<') {
            dp251++;
            while (dp251 < low237.length) { var ac251 = low237.charAt(dp251); if (ac251 === '\\' && dp251 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp251 + 1))) { dp251 += 2; continue; } if (ac251 === '>') break; if (ac251 === '<') { dp251 = -1; break; } dp251++; }
            if (dp251 > ds251 && dp251 < low237.length) { dp251++; dok251 = true; }
            else if (dp251 >= low237.length) { pend253Out = '>'; low237 = low237.slice(0, ds251) + ' '.repeat(low237.length - ds251); } /* loop253 test253 qang253: angle destination started after the wrapped text, unclosed, blank it and carry the destination */
          } else {
            var dd251 = 0;
            while (dp251 < low237.length) { var bcx251 = low237.charAt(dp251); if (bcx251 === ' ' || bcx251 === '\t') break; if (bcx251 === '<' || bcx251 === '>') { dp251 = -1; break; } if (bcx251 === '\\' && dp251 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp251 + 1))) { dp251 += 2; continue; } if (bcx251 === '(') dd251++; else if (bcx251 === ')') { if (dd251 === 0) break; dd251--; } dp251++; }
            if (dp251 > ds251 && dd251 === 0) dok251 = true;
          }
          if (dok251) {
            var de251 = dp251;
            while (dp251 < low237.length && (low237.charAt(dp251) === ' ' || low237.charAt(dp251) === '\t')) dp251++;
            if (low237.charAt(dp251) === ')') low237 = low237.slice(0, ds251) + ' '.repeat(dp251 + 1 - ds251) + low237.slice(dp251 + 1);
            else if (dp251 >= low237.length) { pend246Out = true; low237 = low237.slice(0, ds251) + ' '.repeat(dp251 - ds251) + low237.slice(dp251); } /* loop251 test251 qtxt251: destination alone after the wrapped text, title may be on the next line (qinl246) */
            else if (dp251 > de251 && (low237.charAt(dp251) === '"' || low237.charAt(dp251) === "'" || low237.charAt(dp251) === '(')) {
              var te251 = title251(dp251);
              if (te251 > dp251) {
                var tw251 = te251 + 1;
                while (tw251 < low237.length && (low237.charAt(tw251) === ' ' || low237.charAt(tw251) === '\t')) tw251++;
                if (low237.charAt(tw251) === ')') low237 = low237.slice(0, ds251) + ' '.repeat(tw251 + 1 - ds251) + low237.slice(tw251 + 1);
                else if (tw251 >= low237.length) { pend250Out = true; low237 = low237.slice(0, ds251) + ' '.repeat(tw251 - ds251) + low237.slice(tw251); } /* loop251 test251 qtxt251: destination+title complete after the wrapped text, closing ')' may be on the next line (qcp250) */
              } else if (te251 === -1) { pend252Out = low237.charAt(dp251); low237 = low237.slice(0, ds251) + ' '.repeat(low237.length - ds251); } /* loop252 test252 qtit252: title started after the destination after the wrapped text, unclosed, blank both and carry the title */
            }
          }
        }
      } else if (pend255Ref && bclose251 >= 0 && !bnest251 && !blab255 && low237.charAt(bclose251 + 1) === ':') { /* loop255 test255 qlab255: the wrapped label completes as a reference definition, its destination/title on this line is inert exactly as after a label-only definition (qdest245), handing over to the qref244/qdest245/qtit252/qang253 chains; junk after the destination/title expires it unblanked */
        var ds255 = bclose251 + 2;
        while (ds255 < low237.length && (low237.charAt(ds255) === ' ' || low237.charAt(ds255) === '\t')) ds255++;
        if (ds255 >= low237.length) pend245Out = true; /* loop255 test255 qlab255: label alone complete at end of line, destination may be on the next line (qdest245) */
        else {
          var dp255 = ds255, dok255 = false, dt255 = false;
          if (low237.charAt(dp255) === '<') { /* loop255 test255 qlab255: angle destination */
            dp255++;
            while (dp255 < low237.length) { var ac255 = low237.charAt(dp255); if (ac255 === '\\' && dp255 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp255 + 1))) { dp255 += 2; continue; } if (ac255 === '>') break; if (ac255 === '<') { dp255 = -1; break; } dp255++; }
            if (dp255 > ds255 && dp255 < low237.length) { dp255++; dok255 = true; }
            else if (dp255 >= low237.length) { pend253Out = '<'; low237 = low237.slice(0, ds255) + ' '.repeat(low237.length - ds255); } /* loop255 test255 qlab255: refdef angle destination started on the completion line, unclosed, blank it and carry the destination (qang253) */
          } else { /* loop255 test255 qlab255: bare destination, balanced parens, no '<'/'>' */
            var dd255 = 0;
            while (dp255 < low237.length) { var bc255 = low237.charAt(dp255); if (bc255 === ' ' || bc255 === '\t') break; if (bc255 === '<' || bc255 === '>') { dp255 = -1; break; } if (bc255 === '\\' && dp255 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(dp255 + 1))) { dp255 += 2; continue; } if (bc255 === '(') dd255++; else if (bc255 === ')') { if (dd255 === 0) break; dd255--; } dp255++; }
            if (dp255 > ds255 && dd255 === 0) dok255 = true;
          }
          if (dok255) {
            var ws255 = dp255;
            while (ws255 < low237.length && (low237.charAt(ws255) === ' ' || low237.charAt(ws255) === '\t')) ws255++;
            if (ws255 >= low237.length) { pend244Out = true; dt255 = true; } /* loop255 test255 qlab255: dest-only, title may be on the next line (qref244) */
            else if (ws255 > dp255) { /* loop255 test255 qlab255: title after the destination, nothing after it */
              var tq255 = low237.charAt(ws255), te255 = ws255 + 1;
              if (tq255 === '"' || tq255 === "'" || tq255 === '(') {
                while (te255 < low237.length) { var tc255 = low237.charAt(te255); if (tc255 === '\\' && te255 + 1 < low237.length && /[!-\/:-@\[-`{-~]/.test(low237.charAt(te255 + 1))) { te255 += 2; continue; } if (tq255 === '(' && tc255 === '(') { te255 = -1; break; } if (tc255 === (tq255 === '(' ? ')' : tq255)) break; te255++; }
                if (te255 > ws255 && te255 < low237.length && /^[ \t]*$/.test(low237.slice(te255 + 1))) dt255 = true;
                else if (te255 >= low237.length) { pend252Out = suffix252(tq255, true); low237 = low237.slice(0, ds255) + ' '.repeat(low237.length - ds255); } /* loop255 test255 qlab255: refdef title started after the destination on the completion line, unclosed, blank both and carry the title (qtit252) */
              }
            }
            if (dt255) low237 = low237.slice(0, ds255) + ' '.repeat(low237.length - ds255);
          }
        }
      } else if (bclose251 < 0 && !bnest251 && bd251 === 1) pend251Out = pend255Ref && !blab255 ? '+' : true; /* loop251 test251 qtxt251 loop255 test255 qlab255 loop256 test256 qbal256: link text still unclosed on this line, carry the pending text and its refdef eligibility unless an inner image bracket appeared in the label */
    }
    if (pend252In) { /* loop252 test252 qtit252: the closing delimiter of the wrapped title blanks the title tail (inline then ws*')' or end of line handing over to qcp250, refdef then end of line), prose after counts, a still-unclosed title line is blanked whole and carries on, junk / paren-inner '(' expires it */
      var te252 = title252(low237, 0, pend252Quote);
      if (te252 >= 0) {
        var tw252 = te252 + 1;
        while (tw252 < low237.length && (low237.charAt(tw252) === ' ' || low237.charAt(tw252) === '\t')) tw252++;
        if (pend252Ref) { if (tw252 >= low237.length) low237 = ' '.repeat(te252 + 1) + low237.slice(te252 + 1); }
        else if (low237.charAt(tw252) === ')') low237 = ' '.repeat(tw252 + 1) + low237.slice(tw252 + 1);
        else if (tw252 >= low237.length) { pend250Out = true; low237 = ' '.repeat(tw252) + low237.slice(tw252); }
      } else if (te252 === -1) { pend252Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend253In) { /* loop253 test253 qang253: the closing '>' of the wrapped angle destination blanks the destination tail (inline then ws*')' / end of line to qinl246 / ws+title, refdef then end of line to qref244 / ws+title, an unclosed title hands over to qtit252), prose after a completed link counts, a still-unclosed destination line is blanked whole and carries on, junk / unescaped '<' expires it */
      var gt253 = angle253(low237, 0);
      if (gt253 >= 0) {
        var pw253 = gt253 + 1;
        while (pw253 < low237.length && (low237.charAt(pw253) === ' ' || low237.charAt(pw253) === '\t')) pw253++;
        if (!pend253Ref && low237.charAt(pw253) === ')') low237 = ' '.repeat(pw253 + 1) + low237.slice(pw253 + 1);
        else if (pw253 >= low237.length) { if (pend253Ref) pend244Out = true; else pend246Out = true; low237 = ' '.repeat(pw253) + low237.slice(pw253); }
        else if (pw253 > gt253 + 1 && (low237.charAt(pw253) === '"' || low237.charAt(pw253) === "'" || low237.charAt(pw253) === '(')) {
          var te253 = title252(low237, pw253 + 1, low237.charAt(pw253));
          if (te253 > pw253) {
            var tw253 = te253 + 1;
            while (tw253 < low237.length && (low237.charAt(tw253) === ' ' || low237.charAt(tw253) === '\t')) tw253++;
            if (pend253Ref) { if (tw253 >= low237.length) low237 = ' '.repeat(te253 + 1) + low237.slice(te253 + 1); }
            else if (low237.charAt(tw253) === ')') low237 = ' '.repeat(tw253 + 1) + low237.slice(tw253 + 1);
            else if (tw253 >= low237.length) { pend250Out = true; low237 = ' '.repeat(tw253) + low237.slice(tw253); }
          } else if (te253 === -1) { pend252Out = suffix252(low237.charAt(pw253), pend253Ref); low237 = ' '.repeat(low237.length); }
        }
      } else if (gt253 === -1) { pend253Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend257In) { /* loop257 test257 qcom257: the comment terminator blanks the comment tail, prose after it counts, a still-unclosed comment line is blanked whole and carries on */
      var ce257 = low237.indexOf('-->'), cb257 = low237.indexOf('--!>');
      if (cb257 >= 0 && (ce257 < 0 || cb257 < ce257)) ce257 = cb257 + 1;
      if (ce257 >= 0) low237 = last252 === '-' ? ' '.repeat(ce257) + '[a' + low237.slice(ce257 + 3) : ' '.repeat(ce257 + 3) + low237.slice(ce257 + 3); /* loop271 test271 qbcom271: bracket comment terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend257Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend258In) { /* loop258 test258 qcd258: the CDATA terminator blanks the CDATA tail, prose after it counts, a still-unclosed CDATA line is blanked whole and carries on */
      var ce258 = low237.indexOf(']]>');
      if (ce258 >= 0) low237 = last252 === '/' ? ' '.repeat(ce258) + '[a' + low237.slice(ce258 + 3) : ' '.repeat(ce258 + 3) + low237.slice(ce258 + 3); /* loop271 test271 qbcd271: bracket CDATA terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend258Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend259In) { /* loop259 test259 qpi259: the PI terminator blanks the PI tail, prose after it counts, a still-unclosed PI line is blanked whole and carries on */
      var ce259 = low237.indexOf('?>');
      if (ce259 >= 0) low237 = last252 === '\\' ? ' '.repeat(ce259) + '[a' + low237.slice(ce259 + 2) : ' '.repeat(ce259 + 2) + low237.slice(ce259 + 2); /* loop271 test271 qbpi271: bracket PI terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend259Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend260In) { /* loop260 test260 qcs260: the exact-run codespan terminator blanks the codespan tail, prose after it counts, a still-unclosed codespan line is blanked whole and carries on */
      var cs260 = 0, ce260 = -1;
      while (cs260 < low237.length) { if (low237.charAt(cs260) === '`') { var ct260 = cs260; while (ct260 < low237.length && low237.charAt(ct260) === '`') ct260++; if (ct260 - cs260 === pend260Run) { ce260 = cs260; break; } cs260 = ct260; } else cs260++; }
      if (ce260 >= 0) low237 = last252 === 'L' || last252 === 'J' || last252 === '[' || last252 === '{' ? ' '.repeat(ce260) + '[a' + low237.slice(ce260 + pend260Run) : ' '.repeat(ce260 + pend260Run) + low237.slice(ce260 + pend260Run); /* loop266 test266 qlcs266 loop270 test270 qpcs270: label / plain-bracket codespan terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend260Out = last252; low237 = ' '.repeat(low237.length); }
    }
    if (pend261In) { /* loop261 test261 qdecl261: the quote-aware '>' blanks the declaration tail, prose after it counts, a still-unclosed declaration line is blanked whole and carries its quote state on */
      var dq261 = last252 === ']' || last252 === 'Q' ? '"' : last252 === ')' || last252 === 'A' ? "'" : '', di261 = 0, de261 = -1; /* loop267 test267 qldecl267 */
      while (di261 < low237.length) { var dc261 = low237.charAt(di261); if (dq261) { if (dc261 === dq261) dq261 = ''; } else if (dc261 === '"' || dc261 === "'") dq261 = dc261; else if (dc261 === '>') { de261 = di261; break; } di261++; }
      if (de261 >= 0) low237 = last252 === 'D' || last252 === 'Q' || last252 === 'A' ? ' '.repeat(de261) + '[a' + low237.slice(de261 + 1) : ' '.repeat(de261 + 1) + low237.slice(de261 + 1); /* loop267 test267 qldecl267: label declaration terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend261Out = last252 === 'D' || last252 === 'Q' || last252 === 'A' ? (dq261 === '"' ? 'Q' : dq261 === "'" ? 'A' : 'D') : (dq261 === '"' ? ']' : dq261 === "'" ? ')' : '}'); low237 = ' '.repeat(low237.length); }
    }
    if (pend262In) { /* loop262 test262 qattr262: the quote-aware '>' blanks the tag tail, prose after it counts, a still-unclosed tag line is blanked whole and carries its quote state on */
      var aq262 = last252 === ',' || last252 === 'H' ? '"' : last252 === '_' || last252 === 'K' ? "'" : '', ai262 = 0, ae262 = -1; /* loop268 test268 qlattr268 */
      while (ai262 < low237.length) { var ac262 = low237.charAt(ai262); if (aq262) { if (ac262 === aq262) aq262 = ''; } else if (ac262 === '"' || ac262 === "'") aq262 = ac262; else if (ac262 === '>') { ae262 = ai262; break; } ai262++; }
      if (ae262 >= 0) low237 = last252 === 'G' || last252 === 'H' || last252 === 'K' ? ' '.repeat(ae262) + '[a' + low237.slice(ae262 + 1) : ' '.repeat(ae262 + 1) + low237.slice(ae262 + 1); /* loop268 test268 qlattr268: label tag terminator, a synthetic '[a' lets link241 blank the completion destination/title and set its handovers */
      else { pend262Out = last252 === 'G' || last252 === 'H' || last252 === 'K' ? (aq262 === '"' ? 'H' : aq262 === "'" ? 'K' : 'G') : (aq262 === '"' ? ',' : aq262 === "'" ? '_' : '.'); low237 = ' '.repeat(low237.length); }
    }
    if (pend263In) { /* loop263 test263 qraw263: the matching close blanks the raw tail (a mismatched raw close or a name-prefix does not terminate), prose after the close tag counts, a still-unclosed raw line is blanked whole and carries its name code on; raw content never decrements the recorded depth, but a net recorded opener inside still counts (loop242 raw-replay A form) */
      var re263 = low237.indexOf('</' + pend263Name);
      while (re263 >= 0) { var ra263 = low237.charAt(re263 + 2 + pend263Name.length); if (!ra263 || ra263 === ' ' || ra263 === '\t' || ra263 === '/' || ra263 === '>') break; re263 = low237.indexOf('</' + pend263Name, re263 + 1); }
      var rg263 = re263 >= 0 ? low237.slice(0, re263) : low237;
      var op263 = [], reOp263 = new RegExp('<' + tag237 + '(?=[\s/>]|$)[^>]*>?', 'g'), mOp263;
      while ((mOp263 = reOp263.exec(rg263)) && mOp263[0]) if (!/\/>$/.test(mOp263[0])) op263.push([mOp263.index, mOp263[0]]);
      var cl263 = (rg263.match(new RegExp('</' + tag237 + '(?=[\s>]|$)', 'g')) || []).length;
      var keep263 = Math.max(0, op263.length - cl263), bl263 = ' '.repeat(rg263.length).split('');
      for (var k263 = 0; k263 < keep263; k263++) { var chunk263 = op263[k263][1]; if (chunk263.charAt(chunk263.length - 1) === '>' && (chunk263.split('"').length % 2 === 1) && (chunk263.split("'").length % 2 === 1)) for (var c263 = 0; c263 < chunk263.length; c263++) bl263[op263[k263][0] + c263] = chunk263.charAt(c263); }
      if (re263 >= 0 && 'BCOPRUVWZ'.indexOf(last252) >= 0) { var gt263 = low237.indexOf('>', re263); low237 = '[a' + bl263.join('') + (gt263 >= 0 ? low237.slice(gt263 + 1) : low237.slice(re263)); } /* loop269 test269 qlraw269: label raw terminator, a synthetic '[a' ahead of the blanked raw tail (kept net openers stay inside the synthetic label text) lets link241 blank the completion destination/title and set its handovers; a split close tag with no '>' stays as label text so link241 carries '+' */
      else low237 = bl263.join('') + low237.slice(rg263.length);
      if (re263 < 0) pend263Out = last252;
    }
    var opens237 = 0; /* loop237 test237 qnest237 */
    var re237 = new RegExp('<\\/?' + tag237 + '(?=[\\s/>]|$)[^>]*>?', 'y'); /* loop237 test237 qnest237 */
    var pos237 = /^[ \t]*/.exec(low237)[0].length; /* loop237 test237 qnest237 */
    for (;;) { /* loop237 test237 qnest237 loop242 test242 qopen242: leading same-tag token run, baseline for a truncated inert scan; the qopen242 whole-line count below supersedes it when the scan completes */
      re237.lastIndex = pos237; /* loop237 test237 qnest237 */
      var m237 = re237.exec(low237); /* loop237 test237 qnest237 */
      if (!m237 || !m237[0]) break; /* loop237 test237 qnest237 */
      if (m237[0].charAt(1) !== '/' && !/\/>$/.test(m237[0])) opens237++; /* loop237 test237 qnest237: self-closing opens nothing; closes counted below */
      pos237 = re237.lastIndex; /* loop237 test237 qnest237 */
      while (pos237 < low237.length && (low237.charAt(pos237) === ' ' || low237.charAt(pos237) === '\t')) pos237++; /* loop237 test237 qnest237 */
    }
    var inert240 = low237; /* loop240 test240 qinert240: closes in inert contexts (escape/codespan/comment/CDATA/PI/declaration/quoted attr/raw-text) never count, like inert openers; one left-to-right scan so a backtick/comment-open inside an attr value or comment cannot blank a real close */
    var cut242 = -1; /* loop242 test242 qopen242: inert scan truncation point (unclosed construct), -1 = scanned the whole line */
    if (inert240.indexOf('</' + tag237) >= 0 || inert240.indexOf('<' + tag237) >= 0 || inert240.indexOf('](') >= 0 || inert240.indexOf('[') >= 0 || inert240.indexOf('<!--') >= 0 || inert240.indexOf('<?') >= 0 || inert240.indexOf('`') >= 0 || inert240.indexOf('<!') >= 0 || /<[a-z/]/.test(inert240) || /* loop257 test257 qcom257 loop259 test259 qpi259 loop260 test260 qcs260 loop261 test261 qdecl261 loop262 test262 qattr262: a comment/PI/codespan/declaration/tag-only line scans so an unclosed comment/PI/codespan/declaration/tag can mark its pending continuation */ (/^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?\[/.test(inert240) && inert240.indexOf(']:') > 0)) { /* loop240 test240 qinert240 loop242 test242 qopen242 loop244 test244 qref244 loop246 test246 qinl246 loop251 test251 qtxt251: scan for openers too, not only closes; a refdef-like, inline-link or unclosed-bracket line scans even with no tag token so a dest-only refdef/inline link or unclosed link text can mark its pending continuation */
      var chars240 = inert240.split(''); /* loop240 test240 qinert240 */
      var blank240 = function (a240, b240) { for (var k240 = a240; k240 < b240; k240++) chars240[k240] = ' '; }; /* loop240 test240 qinert240 */
      var skip241 = []; /* loop241 test241 qlink241: link destination/title spans, blanked and stepped over */
      var steps241 = 0, linkOff241 = false, budget241 = inert240.length * 4 + 1024; /* loop241 test241 qlink241: bracket-parse step budget bounds the scan */
      var blankSkip241 = function (a241, b241) { blank240(a241, b241); for (var k241 = a241; k241 < b241; k241++) skip241[k241] = 1; }; /* loop241 test241 qlink241 */
      var destTitle241 = function (p241, ref241) { /* loop241 test241 qlink241: destination/title after '(' or ']:', spans or null */
        var len241 = inert240.length, spans241 = [], ws241 = 0; /* loop241 test241 qlink241 */
        while (p241 < len241 && (inert240.charAt(p241) === ' ' || inert240.charAt(p241) === '\t')) { p241++; ws241++; } /* loop241 test241 qlink241 */
        if (p241 >= len241) return null; /* loop241 test241 qlink241 */
        var dStart241 = p241; /* loop241 test241 qlink241 */
        if (!ref241 && ws241 > 0 && (inert240.charAt(p241) === '"' || inert240.charAt(p241) === "'" || inert240.charAt(p241) === '(')) { /* loop241 test241 qlink241: title-only, empty destination */
          spans241.push([p241, p241]); /* loop241 test241 qlink241 */
        } else if (inert240.charAt(p241) === '<') { /* loop241 test241 qlink241: angle destination */
          p241++; /* loop241 test241 qlink241 */
          while (p241 < len241) { /* loop241 test241 qlink241 */
            if (++steps241 > budget241) { linkOff241 = true; return null; } /* loop241 test241 qlink241 */
            var ac241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
            if (ac241 === '\\' && p241 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(p241 + 1))) { p241 += 2; continue; } /* loop241 test241 qlink241 */
            if (ac241 === '>') break; /* loop241 test241 qlink241 */
            if (ac241 === '<' || ac241 === ' ' || ac241 === '\t') { /* loop241 test241 qlink241: spaces allowed in angle destination, '<' is not */
              if (ac241 === '<') return null; /* loop241 test241 qlink241 */
            }
            p241++; /* loop241 test241 qlink241 */
          }
          if (p241 >= len241) return null; /* loop241 test241 qlink241 */
          p241++; spans241.push([dStart241, p241]); ws241 = 0; /* loop241 test241 qlink241 */
          while (p241 < len241 && (inert240.charAt(p241) === ' ' || inert240.charAt(p241) === '\t')) { p241++; ws241++; } /* loop241 test241 qlink241 */
        } else { /* loop241 test241 qlink241: bare destination, balanced parens, no '<'/'>' */
          var depth241 = 0; /* loop241 test241 qlink241 */
          while (p241 < len241) { /* loop241 test241 qlink241 */
            if (++steps241 > budget241) { linkOff241 = true; return null; } /* loop241 test241 qlink241 */
            var bc241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
            if (bc241 === ' ' || bc241 === '\t') break; /* loop241 test241 qlink241 */
            if (bc241 === '<' || bc241 === '>') return null; /* loop241 test241 qlink241 */
            if (bc241 === '\\' && p241 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(p241 + 1))) { p241 += 2; continue; } /* loop241 test241 qlink241 */
            if (bc241 === '(') depth241++; /* loop241 test241 qlink241 */
            else if (bc241 === ')') { if (depth241 === 0) break; depth241--; } /* loop241 test241 qlink241 */
            p241++; /* loop241 test241 qlink241 */
          }
          if (depth241 !== 0 || (ref241 && p241 === dStart241)) return null; /* loop241 test241 qlink241 */
          spans241.push([dStart241, p241]); ws241 = 0; /* loop241 test241 qlink241 */
          while (p241 < len241 && (inert240.charAt(p241) === ' ' || inert240.charAt(p241) === '\t')) { p241++; ws241++; } /* loop241 test241 qlink241 */
        }
        if (!ref241 && inert240.charAt(p241) === ')') return spans241; /* loop241 test241 qlink241: no title */
        if (ref241 && p241 >= len241) return spans241; /* loop241 test241 qlink241: no title */
        if (ws241 === 0) return null; /* loop241 test241 qlink241: title needs whitespace separation */
        var tStart241 = p241, tq241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
        if (tq241 === '"' || tq241 === "'") { /* loop241 test241 qlink241: quoted title */
          p241++; /* loop241 test241 qlink241 */
          while (p241 < len241) { /* loop241 test241 qlink241 */
            if (++steps241 > budget241) { linkOff241 = true; return null; } /* loop241 test241 qlink241 */
            var tc241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
            if (tc241 === '\\' && p241 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(p241 + 1))) { p241 += 2; continue; } /* loop241 test241 qlink241 */
            if (tc241 === tq241) break; /* loop241 test241 qlink241 */
            p241++; /* loop241 test241 qlink241 */
          }
          if (p241 >= len241) return null; /* loop241 test241 qlink241: unclosed title keeps baseline */
          p241++; /* loop241 test241 qlink241 */
        } else if (tq241 === '(') { /* loop241 test241 qlink241: paren title, no unescaped '(' inside */
          p241++; /* loop241 test241 qlink241 */
          while (p241 < len241) { /* loop241 test241 qlink241 */
            if (++steps241 > budget241) { linkOff241 = true; return null; } /* loop241 test241 qlink241 */
            var pc241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
            if (pc241 === '\\' && p241 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(p241 + 1))) { p241 += 2; continue; } /* loop241 test241 qlink241 */
            if (pc241 === '(') return null; /* loop241 test241 qlink241 */
            if (pc241 === ')') break; /* loop241 test241 qlink241 */
            p241++; /* loop241 test241 qlink241 */
          }
          if (p241 >= len241) return null; /* loop241 test241 qlink241 */
          p241++; /* loop241 test241 qlink241 */
        } else return null; /* loop241 test241 qlink241 */
        spans241.push([tStart241, p241]); /* loop241 test241 qlink241 */
        while (p241 < len241 && (inert240.charAt(p241) === ' ' || inert240.charAt(p241) === '\t')) p241++; /* loop241 test241 qlink241 */
        if (ref241 ? p241 < len241 : inert240.charAt(p241) !== ')') return null; /* loop241 test241 qlink241: junk after title keeps baseline */
        return spans241; /* loop241 test241 qlink241 */
      };
      var link241 = function (start241) { /* loop241 test241 qlink241: inline link/image or reference definition at start241 */
        var len241 = inert240.length, img241 = inert240.charAt(start241) === '!'; /* loop241 test241 qlink241 */
        var b241 = img241 ? start241 + 1 : start241, p241 = b241, depth241 = 0, nested241 = false; /* loop241 test241 qlink241 */
        var stack243 = [], innerImg256 = false, escBang243 = -1; /* loop243 test243 qbal243 loop256 test256 qbal256: bracket stack (image or not), inner image bracket (refdef label; balanced plain inner brackets are a label), escaped-'!' position */
        while (p241 < len241) { /* loop241 test241 qlink241: matching ']', escape/codespan/comment/tag aware */
          if (++steps241 > budget241) { linkOff241 = true; return; } /* loop241 test241 qlink241 */
          var c241 = inert240.charAt(p241); /* loop241 test241 qlink241 */
          if (c241 === '\\' && p241 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(p241 + 1))) { if (inert240.charAt(p241 + 1) === '!' && inert240.charAt(p241 + 2) === '[') escBang243 = p241 + 2; p241 += 2; continue; } /* loop241 test241 qlink241 loop243 test243 qbal243: escaped '!' is no image, the '[' after it is a plain bracket */
          if (c241 === '`') { /* loop241 test241 qlink241: codespan inside text */
            var e241 = p241; while (e241 < len241 && inert240.charAt(e241) === '`') e241++; /* loop241 test241 qlink241 */
            var run241 = e241 - p241, s241 = e241, found241 = -1; /* loop241 test241 qlink241 */
            while (s241 < len241) { if (++steps241 > budget241) { linkOff241 = true; return; } if (inert240.charAt(s241) === '`') { var t241 = s241; while (t241 < len241 && inert240.charAt(t241) === '`') t241++; if (t241 - s241 === run241) { found241 = s241; break; } s241 = t241; } else s241++; } /* loop241 test241 qlink241 */
            p241 = found241 >= 0 ? found241 + run241 : e241; continue; /* loop241 test241 qlink241 */
          }
          if (c241 === '<' && inert240.startsWith('<!--', p241)) { var cm241 = inert240.indexOf('-->', p241 + 4); if (cm241 >= 0) { steps241 += cm241 - p241; p241 = cm241 + 3; continue; } } /* loop241 test241 qlink241: comment inside text */
          if (c241 === '<' && inert240.startsWith('<![cdata[', p241)) { var cd241 = inert240.indexOf(']]>', p241 + 9); steps241 += (cd241 >= 0 ? cd241 + 3 : len241) - p241; p241 = cd241 >= 0 ? cd241 + 3 : len241; continue; } /* loop271 test271 qbcd271: CDATA inside text, its opener '[' and terminator ']'s are inert, an unclosed one runs to end of line */
          if (c241 === '<' && /[a-z\/!?]/.test(inert240.charAt(p241 + 1))) { /* loop241 test241 qlink241: tag/autolink inside text, quote-aware */
            var te241 = p241 + 1, tq241 = ''; /* loop241 test241 qlink241 */
            while (te241 < len241) { if (++steps241 > budget241) { linkOff241 = true; return; } var tc241 = inert240.charAt(te241); if (tq241) { if (tc241 === tq241) tq241 = ''; } else if (tc241 === '"' || tc241 === "'") tq241 = tc241; else if (tc241 === '>') break; te241++; } /* loop241 test241 qlink241 */
            if (te241 < len241) { p241 = te241 + 1; continue; } /* loop241 test241 qlink241 */
          }
          if (c241 === '[') { var img256 = depth241 === 0 ? img241 : inert240.charAt(p241 - 1) === '!' && escBang243 !== p241; if (depth241 > 0 && img256) innerImg256 = true; stack243.push(img256); depth241++; p241++; continue; } /* loop241 test241 qlink241 loop243 test243 qbal243 loop256 test256 qbal256: balanced brackets may nest in link text / image description / refdef label; only a nested link rejects (below), an inner image rejects a refdef label */
          if (c241 === ']') { var fr243 = stack243.pop(); depth241--; if (depth241 > 0 && !img241 && !fr243 && (inert240.charAt(p241 + 1) === '(' || inert240.charAt(p241 + 1) === '[')) nested241 = true; if (depth241 === 0) break; p241++; continue; } /* loop241 test241 qlink241 loop243 test243 qbal243: inner non-image bracket followed by '(' or '[' is a nested link and deactivates the outer link (an image description may contain links, an inner image is no link) */
          p241++; /* loop241 test241 qlink241 */
        }
        if (p241 >= len241 || depth241 !== 0 || nested241) { if (p241 >= len241 && depth241 === 1 && !nested241 && !linkOff241) { steps241 += b241; pend251Out = steps241 <= budget241 && !img241 && !innerImg256 && inert240.charAt(b241 + 1) !== '^' /* loop256 test256 qbal256 */ && /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/.test(inert240.slice(0, b241)) ? '+' : true; if (steps241 > budget241) linkOff241 = true; pend246Out = false; pend247Out = false; pend250Out = false; pend252Out = ''; pend253Out = ''; } return; } /* loop241 test241 qlink241 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 loop255 test255 qlab255: unclosed depth-1 link text at end of line, its completion may be on the next line, '+' when the bracket is a reference-definition-eligible label (line/list-marker start only, balanced plain inner brackets allowed, no inner image/link, not a footnote '^' label, as the same-line form); last incomplete link on the line wins */
        var spans241 = null; /* loop241 test241 qlink241 */
        if (inert240.charAt(p241 + 1) === '(') { /* loop241 test241 qlink241 loop246 test246 qinl246: inline link/image */
          spans241 = destTitle241(p241 + 2, false);
          if (!spans241 && !linkOff241) { /* loop246 test246 qinl246: destination alone at end of line, title may be on the next line */
            var dp246 = p241 + 2, dw246 = 0, dok246 = false;
            while (dp246 < len241 && (inert240.charAt(dp246) === ' ' || inert240.charAt(dp246) === '\t')) { dp246++; dw246++; }
            if (dp246 >= len241) { pend247Out = true; pend246Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; } /* loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253: '(' alone at end of line, destination may be on the next line; last incomplete link on the line wins */
            else if (dw246 > 0 && (inert240.charAt(dp246) === '"' || inert240.charAt(dp246) === "'" || inert240.charAt(dp246) === '(')) { /* loop250 test250 qcp250: title-only empty destination complete at end of line, closing ')' may be on the next line */
              var tq250 = inert240.charAt(dp246), te250 = dp246 + 1;
              while (te250 < len241) { if (++steps241 > budget241) { linkOff241 = true; te250 = -1; break; } var tc250 = inert240.charAt(te250); if (tc250 === '\\' && te250 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(te250 + 1))) { te250 += 2; continue; } if (tq250 === '(' && tc250 === '(') { te250 = -1; break; } if (tc250 === (tq250 === '(' ? ')' : tq250)) break; te250++; }
              if (te250 > dp246 && te250 < len241 && /^[ \t]*$/.test(inert240.slice(te250 + 1))) { blankSkip241(dp246, te250 + 1); pend250Out = true; pend246Out = false; pend247Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; } /* loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 */
              else if (te250 >= len241 && !linkOff241) { blankSkip241(dp246, len241); pend252Out = tq250; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend253Out = ''; } /* loop252 test252 qtit252 loop253 test253 qang253: empty-destination title unclosed at end of line, blank it and carry the title; last incomplete link on the line wins */
            } else { /* loop246 test246 qinl246: a title already started on this line is not a destination */
              var ds246 = dp246;
              if (inert240.charAt(dp246) === '<') { /* loop246 test246 qinl246: angle destination */
                dp246++;
                while (dp246 < len241) { if (++steps241 > budget241) { linkOff241 = true; dp246 = -1; break; } var ac246 = inert240.charAt(dp246); if (ac246 === '\\' && dp246 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(dp246 + 1))) { dp246 += 2; continue; } if (ac246 === '>') break; if (ac246 === '<') { dp246 = -1; break; } dp246++; }
                if (dp246 > ds246 && dp246 < len241) { dp246++; dok246 = true; }
                else if (dp246 >= len241 && !linkOff241) { blankSkip241(ds246, len241); pend253Out = '>'; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; } /* loop253 test253 qang253: angle destination unclosed at end of line, blank it and carry the destination; last incomplete link on the line wins */
              } else { /* loop246 test246 qinl246: bare destination, balanced parens, no '<'/'>' */
                var dd246 = 0;
                while (dp246 < len241) { if (++steps241 > budget241) { linkOff241 = true; dp246 = -1; break; } var bc246 = inert240.charAt(dp246); if (bc246 === ' ' || bc246 === '\t') break; if (bc246 === '<' || bc246 === '>') { dp246 = -1; break; } if (bc246 === '\\' && dp246 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(dp246 + 1))) { dp246 += 2; continue; } if (bc246 === '(') dd246++; else if (bc246 === ')') { if (dd246 === 0) break; dd246--; } dp246++; }
                if (dp246 > ds246 && dd246 === 0) dok246 = true;
              }
              if (dok246) { var de246 = dp246; while (dp246 < len241 && (inert240.charAt(dp246) === ' ' || inert240.charAt(dp246) === '\t')) dp246++; if (dp246 >= len241) { blankSkip241(ds246, de246); pend246Out = true; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; } /* loop252 test252 qtit252 loop253 test253 qang253 loop254 test254 qdang254: destination alone at end of line, blank it (an angle destination may itself hold the close/opener) and hand over to the qinl246 pending inline title, title may be on the next line */ else if (dp246 > de246 && (inert240.charAt(dp246) === '"' || inert240.charAt(dp246) === "'" || inert240.charAt(dp246) === '(')) { /* loop250 test250 qcp250: destination+title complete at end of line, closing ')' may be on the next line */
                var tq250 = inert240.charAt(dp246), te250 = dp246 + 1;
                while (te250 < len241) { if (++steps241 > budget241) { linkOff241 = true; te250 = -1; break; } var tc250 = inert240.charAt(te250); if (tc250 === '\\' && te250 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(te250 + 1))) { te250 += 2; continue; } if (tq250 === '(' && tc250 === '(') { te250 = -1; break; } if (tc250 === (tq250 === '(' ? ')' : tq250)) break; te250++; }
                if (te250 > dp246 && te250 < len241 && /^[ \t]*$/.test(inert240.slice(te250 + 1))) { blankSkip241(ds246, te250 + 1); pend250Out = true; pend246Out = false; pend247Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; } /* loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 */
                else if (te250 >= len241 && !linkOff241) { blankSkip241(ds246, len241); pend252Out = tq250; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend253Out = ''; } /* loop252 test252 qtit252 loop253 test253 qang253: destination+title unclosed at end of line, blank both and carry the title; last incomplete link on the line wins */
              } } /* loop247 test247 qind247 loop250 test250 qcp250: last incomplete link on the line wins */
            }
          }
        }
        else if (!img241 && !innerImg256 && inert240.charAt(p241 + 1) === ':' && p241 > b241 + 1 && inert240.charAt(b241 + 1) !== '^') { /* loop241 test241 qlink241 loop243 test243 qbal243 loop256 test256 qbal256: reference definition, not footnote; its label may contain balanced plain inner brackets, not an inner image/link */
          steps241 += b241; if (steps241 > budget241) { linkOff241 = true; return; } /* loop241 test241 qlink241 */
          if (/^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/.test(inert240.slice(0, b241))) { if (/^[ \t]*$/.test(inert240.slice(p241 + 2))) { pend245Out = true; pend251Out = false; pend252Out = ''; pend253Out = ''; } else { spans241 = destTitle241(p241 + 2, true); if (!spans241 && !linkOff241) { var rp252 = p241 + 2; while (rp252 < len241 && (inert240.charAt(rp252) === ' ' || inert240.charAt(rp252) === '\t')) rp252++; var rds252 = rp252, rdok252 = false; if (inert240.charAt(rp252) === '<') { rp252++; while (rp252 < len241) { var rac252 = inert240.charAt(rp252); if (rac252 === '\\' && rp252 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(rp252 + 1))) { rp252 += 2; continue; } if (rac252 === '>') break; if (rac252 === '<') { rp252 = -1; break; } rp252++; } if (rp252 > rds252 && rp252 < len241) { rp252++; rdok252 = true; } else if (rp252 >= len241) { blankSkip241(rds252, len241); pend253Out = '<'; pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; } /* loop253 test253 qang253: refdef angle destination unclosed at end of line, blank it and carry the destination */ } else { var rdd252 = 0; while (rp252 < len241) { var rbc252 = inert240.charAt(rp252); if (rbc252 === ' ' || rbc252 === '\t') break; if (rbc252 === '<' || rbc252 === '>') { rp252 = -1; break; } if (rbc252 === '\\' && rp252 + 1 < len241 && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(rp252 + 1))) { rp252 += 2; continue; } if (rbc252 === '(') rdd252++; else if (rbc252 === ')') { if (rdd252 === 0) break; rdd252--; } rp252++; } if (rp252 > rds252 && rdd252 === 0) rdok252 = true; } if (rdok252) { var rde252 = rp252; while (rp252 < len241 && (inert240.charAt(rp252) === ' ' || inert240.charAt(rp252) === '\t')) rp252++; if (rp252 > rde252 && (inert240.charAt(rp252) === '"' || inert240.charAt(rp252) === "'" || inert240.charAt(rp252) === '(') && title252(inert240, rp252 + 1, inert240.charAt(rp252)) === -1) { blankSkip241(rds252, len241); pend252Out = suffix252(inert240.charAt(rp252), true); pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend253Out = ''; } } } } } /* loop241 test241 qlink241 loop245 test245 qdest245 loop251 test251 qtxt251 loop252 test252 qtit252: line/list-marker start only; label-only line, destination may be on the next line; destination+title unclosed at end of line, blank both and carry the refdef title */
        }
        if (spans241 && spans241.length === 1 && inert240.charAt(p241 + 1) === ':') { pend244Out = true; pend251Out = false; pend252Out = ''; pend253Out = ''; } /* loop244 test244 qref244 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253: dest-only reference definition, title may be on the next line */
        if (spans241) for (var v241 = 0; v241 < spans241.length; v241++) blankSkip241(spans241[v241][0], spans241[v241][1]); /* loop241 test241 qlink241 */
      };
      var tagRe240 = /<\/?([a-z][a-z0-9-]*)/y; /* loop240 test240 qinert240 */
      var i240 = 0; /* loop240 test240 qinert240 */
      while (i240 < inert240.length) { /* loop240 test240 qinert240 */
        var ch240 = inert240.charAt(i240); /* loop240 test240 qinert240 */
        if (skip241[i240]) { i240++; continue; } /* loop241 test241 qlink241: link destination/title content never scanned */
        if (!linkOff241 && (ch240 === '[' || (ch240 === '!' && inert240.charAt(i240 + 1) === '['))) { link241(i240); i240++; continue; } /* loop241 test241 qlink241: blank link destination/title, keep scanning the text */
        if (ch240 === '\\' && i240 + 1 < inert240.length && /[!-\/:-@\[-`{-~]/.test(inert240.charAt(i240 + 1))) { blank240(i240, i240 + 2); i240 += 2; continue; } /* loop240 test240 qinert240: escaped punctuation is literal */
        if (ch240 === '`') { /* loop240 test240 qinert240: matched codespan, exact run length */
          var e240 = i240; while (e240 < inert240.length && inert240.charAt(e240) === '`') e240++; /* loop240 test240 qinert240 */
          var run240 = e240 - i240, found240 = -1, s240 = e240, skip260 = false; /* loop240 test240 qinert240 loop260 test260 qcs260 */
          while (s240 < inert240.length) { /* loop240 test240 qinert240 */
            if (skip241[s240]) { skip260 = true; break; } /* loop241 test241 qlink241 loop260 test260 qcs260: codespan never pairs across a link destination/title */
            if (inert240.charAt(s240) === '`') { var t240 = s240; while (t240 < inert240.length && inert240.charAt(t240) === '`') t240++; if (t240 - s240 === run240) { found240 = s240; break; } s240 = t240; } else s240++; /* loop240 test240 qinert240 */
          }
          if (found240 >= 0) { blank240(i240, found240 + run240); i240 = found240 + run240; } else if (run240 <= 2 && !skip260 && !pend251In && (/[^ 	]/.test(inert240.slice(e240)) || /[^ 	]/.test(inert240.slice(0, i240))) && inert240.slice(e240).indexOf('<' + tag237) < 0) { blank240(i240, inert240.length); pend260Out = pend251Out === '+' ? (run240 === 2 ? 'J' : 'L') : pend251Out === true ? (run240 === 2 ? '{' : '[') : (run240 === 2 ? '|' : '`'); /* loop266 test266 qlcs266 loop270 test270 qpcs270 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend258Out = false; pend259Out = false; pend261Out = ''; pend262Out = ''; pend263Out = ''; i240 = inert240.length; } else i240 = e240; /* loop240 test240 qinert240 loop260 test260 qcs260 loop264 test264 qlone264 loop265 test265 qbcs265 loop266 test266 qlcs266 loop270 test270 qpcs270: unclosed run-1/2 codespan blanks the rest of the line and carries '`'/'|' (winning over a same-line link pending), a lone run with only whitespace after it but content before it included (its content starts on the next line), and one inside an unclosed bracket text or refdef-eligible label (prose/heading/table/image/footnote/line/list label) included, carrying '['/'{' inside a plain bracket text and 'L'/'J' inside a label so the terminator line knows a completion may follow; run >= 3 / pairing across a link destination/title / on a bracket continuation/completion line / recorded-tag opener after it on the opener line / a lone run with only whitespace before it (only-line opener, or directly after a pending terminator) keeps baseline */
          continue; /* loop240 test240 qinert240 */
        }
        if (ch240 !== '<') { i240++; continue; } /* loop240 test240 qinert240 */
        if (inert240.startsWith('<!--', i240)) { /* loop240 test240 qinert240 loop257 test257 qcom257: comment, abrupt '<!-->' / '<!--->' complete, '--!>' terminates, unclosed blanks the rest of the line and carries ';' (winning over a same-line link pending) */
          if (inert240.startsWith('<!-->', i240)) { blank240(i240, i240 + 5); i240 += 5; continue; }
          if (inert240.startsWith('<!--->', i240)) { blank240(i240, i240 + 6); i240 += 6; continue; }
          var c240 = inert240.indexOf('-->', i240 + 4), b240 = inert240.indexOf('--!>', i240 + 4);
          if (b240 >= 0 && (c240 < 0 || b240 < c240)) c240 = b240 + 1;
          if (c240 >= 0) { blank240(i240, c240 + 3); i240 = c240 + 3; }
          else { blank240(i240, inert240.length); pend257Out = pend251Out ? '-' : ';'; /* loop271 test271 qbcom271 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend258Out = false; pend259Out = false; pend260Out = ''; pend261Out = ''; pend262Out = ''; pend263Out = ''; i240 = inert240.length; } /* loop259 test259 qpi259 loop260 test260 qcs260 loop261 test261 qdecl261 loop262 test262 qattr262 loop263 test263 qraw263 */
          continue;
        }
        if (inert240.startsWith('<![cdata[', i240)) { var d240 = inert240.indexOf(']]>', i240 + 9); if (d240 < 0) { blank240(i240, inert240.length); pend258Out = pend251Out ? '/' : ':'; /* loop271 test271 qbcd271 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend259Out = false; pend260Out = ''; pend261Out = ''; pend262Out = ''; pend263Out = ''; i240 = inert240.length; } else { blank240(i240, d240 + 3); i240 = d240 + 3; } continue; } /* loop240 test240 qinert240 loop258 test258 qcd258 loop259 test259 qpi259: CDATA, unclosed blanks the rest of the line and carries ':' (winning over a same-line link/comment pending) */
        if (inert240.startsWith('<?', i240)) { var p240 = inert240.indexOf('?>', i240 + 2); if (p240 < 0) { blank240(i240, inert240.length); pend259Out = pend251Out ? '\\' : '='; /* loop271 test271 qbpi271 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend258Out = false; pend260Out = ''; pend261Out = ''; pend262Out = ''; pend263Out = ''; i240 = inert240.length; } else { blank240(i240, p240 + 2); i240 = p240 + 2; } continue; } /* loop240 test240 qinert240 loop259 test259 qpi259: processing instruction, unclosed blanks the rest of the line and carries '=' (winning over a same-line link/comment/CDATA pending) */
        if (inert240.startsWith('<!', i240)) { /* loop240 test240 qinert240: declaration, quote-aware to > */
          var j240 = i240 + 2, quote240 = ''; /* loop240 test240 qinert240 */
          while (j240 < inert240.length) { var dc240 = inert240.charAt(j240); if (quote240) { if (dc240 === quote240) quote240 = ''; } else if (dc240 === '"' || dc240 === "'") quote240 = dc240; else if (dc240 === '>') break; j240++; } /* loop240 test240 qinert240 */
          if (j240 >= inert240.length) { blank240(i240, inert240.length); pend261Out = pend251Out === '+' ? (quote240 === '"' ? 'Q' : quote240 === "'" ? 'A' : 'D') : (quote240 === '"' ? ']' : quote240 === "'" ? ')' : '}'); /* loop267 test267 qldecl267 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend258Out = false; pend259Out = false; pend260Out = ''; pend262Out = ''; pend263Out = ''; i240 = inert240.length; } /* loop240 test240 qinert240 loop261 test261 qdecl261 loop262 test262 qattr262 loop263 test263 qraw263 loop267 test267 qldecl267: unclosed declaration blanks the rest of the line and carries '}'/']'/')' by quote state (winning over a same-line link/codespan pending), one inside a refdef-eligible label included, carrying 'D'/'Q'/'A' */
          else { blank240(i240, j240 + 1); i240 = j240 + 1; } continue; /* loop240 test240 qinert240 */
        }
        tagRe240.lastIndex = i240; /* loop240 test240 qinert240 */
        var m240 = tagRe240.exec(inert240); /* loop240 test240 qinert240 */
        if (!m240) { i240++; continue; } /* loop240 test240 qinert240: not a tag, prose < */
        var end240 = i240 + m240[0].length, q240 = '', qStart240 = -1, spans240 = []; /* loop240 test240 qinert240 */
        while (end240 < inert240.length) { /* loop240 test240 qinert240: tag scan, quoted attr values recorded */
          var tc240 = inert240.charAt(end240); /* loop240 test240 qinert240 */
          if (q240) { if (tc240 === q240) { spans240.push([qStart240, end240 + 1]); q240 = ''; } } /* loop240 test240 qinert240 */
          else if (tc240 === '"' || tc240 === "'") { q240 = tc240; qStart240 = end240; } /* loop240 test240 qinert240 */
          else if (tc240 === '>') break; /* loop240 test240 qinert240 */
          end240++; /* loop240 test240 qinert240 */
        }
        if (end240 >= inert240.length && m240[1] !== tag237 && inert240.slice(i240).indexOf('<' + tag237) < 0 && (inert240.charAt(i240 + m240[0].length) === '' || /[ 	/]/.test(inert240.charAt(i240 + m240[0].length))) && !/^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|template)$/.test(m240[1])) { blank240(i240, inert240.length); pend262Out = pend251Out === '+' ? (q240 === '"' ? 'H' : q240 === "'" ? 'K' : 'G') : (q240 === '"' ? ',' : q240 === "'" ? '_' : '.'); /* loop268 test268 qlattr268 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend258Out = false; pend259Out = false; pend260Out = ''; pend261Out = ''; pend263Out = ''; i240 = inert240.length; continue; } /* loop240 test240 qinert240 loop262 test262 qattr262 loop263 test263 qraw263 loop268 test268 qlattr268: unclosed tag blanks the rest of the line and carries '.'/','/'_' by quote state (winning over a same-line link/codespan pending), one inside a refdef-eligible label included, carrying 'G'/'H'/'K'; except the recorded tag itself or a recorded opener inside it on the opener line (loop242 unclosed attr-quote opener form), a non-tag '<name:' angle-destination shape (loop245 form), and raw-text/RCDATA names */
        if (end240 >= inert240.length) { cut242 = i240; break; } /* loop240 test240 qinert240 loop242 test242 qopen242 loop262 test262 qattr262: guarded unclosed tag/quote keeps baseline, stop bounds the scan */
        for (var v240 = 0; v240 < spans240.length; v240++) blank240(spans240[v240][0], spans240[v240][1]); /* loop240 test240 qinert240: quoted attr values inert */
        if (inert240.charAt(i240 + 1) !== '/' && inert240.charAt(end240 - 1) !== '/' && /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|template)$/.test(m240[1])) { /* loop240 test240 qinert240: raw-text/RCDATA content inert */
          var close240 = inert240.indexOf('</' + m240[1], end240 + 1); /* loop240 test240 qinert240 */
          while (close240 >= 0) { var after240 = inert240.charAt(close240 + 2 + m240[1].length); if (!after240 || after240 === ' ' || after240 === '\t' || after240 === '/' || after240 === '>') break; close240 = inert240.indexOf('</' + m240[1], close240 + 1); } /* loop240 test240 qinert240 */
          if (close240 < 0 && m240[1] !== tag237 && inert240.slice(i240).indexOf('<' + tag237) < 0) { blank240(end240 + 1, inert240.length); pend263Out = pend251Out === '+' ? { script: 'B', style: 'C', textarea: 'O', title: 'P', xmp: 'R', iframe: 'U', noembed: 'V', noframes: 'W', template: 'Z' }[m240[1]] : { script: 'S', style: 'Y', textarea: 'E', title: 'T', xmp: 'X', iframe: 'I', noembed: 'N', noframes: 'F', template: 'M' }[m240[1]]; /* loop269 test269 qlraw269 */ pend244Out = false; pend245Out = false; pend246Out = false; pend247Out = false; pend250Out = false; pend251Out = false; pend252Out = ''; pend253Out = ''; pend257Out = false; pend258Out = false; pend259Out = false; pend260Out = ''; pend261Out = ''; pend262Out = ''; i240 = inert240.length; continue; } /* loop240 test240 qinert240 loop263 test263 qraw263 loop269 test269 qlraw269: raw opener with no same-line matching close blanks the rest of the line and carries its uppercase name code (winning over a same-line link/codespan pending), one inside a refdef-eligible label included, carrying its label name code; except the recorded tag itself and a recorded opener after it on the opener line */
          if (close240 < 0) { cut242 = i240; break; } /* loop240 test240 qinert240 loop242 test242 qopen242 loop263 test263 qraw263: guarded unclosed raw element keeps baseline */
          blank240(end240 + 1, close240); i240 = close240; continue; /* loop240 test240 qinert240 */
        }
        i240 = end240 + 1; /* loop240 test240 qinert240 */
      }
      inert240 = chars240.join(''); /* loop240 test240 qinert240 */
    }
    if (low237.indexOf('<' + tag237) >= 0) { /* loop242 test242 qopen242: whole-line inert-aware opener count, symmetric to closes; the leading run alone missed close-reopen/prose inner openers */
      var scan242 = cut242 >= 0 ? inert240.slice(0, cut242) : inert240; /* loop242 test242 qopen242: an unclosed construct truncates opener counting to the scanned prefix */
      var whole242 = 0; /* loop242 test242 qopen242 */
      var re242 = new RegExp('<' + tag237 + '(?=[\\s/>]|$)[^>]*>?', 'g'); /* loop242 test242 qopen242 */
      var m242; /* loop242 test242 qopen242 */
      while ((m242 = re242.exec(scan242)) && m242[0]) if (!/\/>$/.test(m242[0])) whole242++; /* loop242 test242 qopen242: self-closing opens nothing */
      opens237 = cut242 >= 0 ? Math.max(opens237, whole242) : whole242; /* loop242 test242 qopen242: a truncated scan keeps the leading-run baseline opener (unclosed attr on the seed line) */
    }
    var closes237 = (inert240.match(new RegExp('</' + tag237 + '(?=[\\s>]|$)', 'g')) || []).length; /* loop237 test237 qnest237 loop239 test239 qinert239 loop240 test240 qinert240 loop241 test241 qlink241 loop242 test242 qopen242 */
    var next237 = depth237 + opens237 - closes237; /* loop237 test237 qnest237 */
    if (next237 === depth237 && !pend244In && !pend244Out && !pend245In && !pend245Out && !pend246In && !pend246Out && !pend247In && !pend247Out && !pend250In && !pend250Out && !pend251In && !pend251Out && !pend252In && !pend252Out && !pend253In && !pend253Out && !pend257In && !pend257Out && !pend258In && !pend258Out && !pend259In && !pend259Out && !pend260In && !pend260Out && !pend261In && !pend261Out && !pend262In && !pend262Out && !pend263In && !pend263Out) return blk237; /* loop260 test260 qcs260 loop261 test261 qdecl261 loop262 test262 qattr262 loop263 test263 qraw263 */ /* loop237 test237 qnest237 loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259 */
    if (next237 <= 0) return null; /* loop237 test237 qnest237 loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253: record cleared, pending title/destination/close/text lost with it */
    return pend263Out ? tag237 + '#' + next237 + pend263Out : pend262Out ? tag237 + '#' + next237 + pend262Out : /* loop263 test263 qraw263 */ pend261Out ? tag237 + '#' + next237 + pend261Out : /* loop262 test262 qattr262 */ pend260Out ? tag237 + '#' + next237 + pend260Out : /* loop261 test261 qdecl261 */ pend259Out ? tag237 + '#' + next237 + pend259Out : /* loop260 test260 qcs260 loop271 test271 qbcom271/qbcd271/qbpi271 */ pend258Out ? tag237 + '#' + next237 + pend258Out : pend257Out ? tag237 + '#' + next237 + pend257Out : pend253Out ? tag237 + '#' + next237 + pend253Out : /* loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259 */ pend252Out ? tag237 + '#' + next237 + pend252Out : pend251Out ? tag237 + '#' + next237 + (pend251Out === '+' ? '+' : '~') : /* loop255 test255 qlab255 */ pend250Out ? tag237 + '#' + next237 + '&' : pend246Out ? tag237 + '#' + next237 + '!' : pend247Out ? tag237 + '#' + next237 + '?' : pend245Out ? tag237 + '#' + next237 + '%' : pend244Out ? tag237 + '#' + next237 + '@' : next237 === 1 ? tag237 : tag237 + '#' + next237; /* loop237 test237 qnest237 loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253 */
  };
  var nextCtx173 = function (ctx173, cur173, blank173, leaf173, prevPara173, line180, raw222, fence223) { /* loop180 loop222 test222 sib222 loop223 test223 sib223 */
    var last225 = blk225Deep(ctx173); /* loop225 test225 blk225 */
    var anc228 = null; /* loop228 test228 nest228 loop229 test229 nest229: shallowest ancestor deep mark (nested carrier '- - x' marks [0,2],[4,6],[6,8]; deep4 0/4/8/12): a block at any ancestor marker column killed ctx173 / never recorded blk225, sibling swallowed; nest228 honoured only the deepest ancestor, so a shallower-ancestor block still swallowed it */
    if (last225) for (var i228 = ctx173.marks173.length - 2; i228 >= 1; i228--) { var m228 = ctx173.marks173[i228]; if (ctx173.sig.charAt(i228) === 'l' && ctx173.sig.charAt(i228 - 1) === 'l' && m228[1] >= 4) anc228 = m228; } /* loop228 test228 nest228 loop229 test229 nest229: no break, shallowest qualifying ancestor wins */
    var minCol228 = anc228 ? anc228[1] : (ctx173 && ctx173.marks173 && ctx173.marks173.length ? ctx173.marks173[ctx173.marks173.length - 1][1] : Infinity); /* loop228 test228 nest228 */
    var rest225 = ''; /* loop225 test225 blk225 */
    if (last225 && cur173 && !cur173.sig && (ctx173.blk225
      || (col160(cur173) >= minCol228 && col160(cur173) < ctx173.col162))) /* loop228 test228 nest228 */
      rest225 = cur173.rest.replace(/^[ \t]+/, ''); /* loop225 test225 blk225 */
    var open225 = null; /* loop225 test225 blk225 */
    if (rest225 && col160(cur173) >= minCol228 && col160(cur173) < ctx173.col162) { /* loop225 test225 blk225 loop228 test228 nest228 */
      var m225 = /^<(address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?:[\s\/>]|$)/i.exec(rest225); /* loop225 test225 blk225 */
      var gt225 = rest225.indexOf('>'); /* loop225 test225 blk225 */
      if (m225 && rest225.indexOf('</') < 0 && !(gt225 > 0 && rest225.charAt(gt225 - 1) === '/'))
        open225 = m225[1].toLowerCase(); /* loop225 test225 blk225 */
    }
    var close225 = !!(rest225 && blk225CloseCtx(ctx173, rest225)); /* loop225 test225 blk225 */
    var flag225 = open225 || (close225 ? null : ctx173 && ctx173.blk225 && ctx173.blk225.replace(/#1[@%!?&~+"'(\^$*<>;:=`|}\]).,_SYETXINFMLJDQAGHKBCOPRUVWZ\[{\-\/\\]$/, '').replace(/[@%!?&~+"'(\^$*<>;:=`|}\]).,_SYETXINFMLJDQAGHKBCOPRUVWZ\[{\-\/\\]$/, '') /* loop260 test260 qcs260 loop261 test261 qdecl261 loop262 test262 qattr262 loop263 test263 qraw263 */ /* loop255 test255 qlab255 loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259 */); /* loop225 test225 blk225 loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253: non-qnest paths expire a pending refdef/inline title/destination/close/text */
    if ((raw222 === 1 || fence223 === 1) && ctx173) /* loop222 test222 sib222 loop223 test223 sib223: raw/fence content is inert, it neither creates nor destroys the container context; a dedented continuation/close line short of the deep item content column killed ctx173 and the sibling item after the close was swallowed as indented code */
      return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: qnest237(ctx173.blk225, line180, true) }; /* loop222 test222 sib222 loop225 test225 blk225 loop236 test236 qspan236 loop237 test237 qnest237: replay region line is raw-inert, net-count the type-7 record there too or it leaks past the close / clears at the inner close */
    if (blank173) {
      if (!ctx173) return null;
      return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: null }; /* loop174 loop225 test225 blk225: blank ends the block, record cleared */
    }
    if (cur173.hasList) {
      if (nonInterrupt167(prevPara173, cur173)) return ctx173 && ctx173.blk225 && (ctx173.blk225.charAt(ctx173.blk225.length - 1) === '@' || ctx173.blk225.charAt(ctx173.blk225.length - 1) === '%' || ctx173.blk225.charAt(ctx173.blk225.length - 1) === '!' || ctx173.blk225.charAt(ctx173.blk225.length - 1) === '?' || ctx173.blk225.charAt(ctx173.blk225.length - 1) === '&' || ctx173.blk225.charAt(ctx173.blk225.length - 1) === '~' || '"\'(^$*<>+;:=`|}]).,_SYETXINFMLJDQAGHKBCOPRUVWZ\[{-/\\'.indexOf /* loop260 test260 qcs260 loop261 test261 qdecl261 loop262 test262 qattr262 loop263 test263 qraw263 */(ctx173.blk225.charAt(ctx173.blk225.length - 1)) >= 0) /* loop257 test257 qcom257 loop258 test258 qcd258 loop259 test259 qpi259 */ ? { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: ctx173.para173, blk225: flag225 } : ctx173; /* loop244 test244 qref244 loop245 test245 qdest245 loop246 test246 qinl246 loop247 test247 qind247 loop250 test250 qcp250 loop251 test251 qtxt251 loop252 test252 qtit252 loop253 test253 qang253: paragraph-text list line expires a pending refdef/inline title/destination/close/text */
      var merged244 = merge178(ctx173, ctx173Of(cur173)); /* loop178 */
      if (merged244 && ctx173 && ctx173.qd && cur173.qd === ctx173.qd && ctx173.blk225 && ctx173.marks173 && ctx173.marks173.length > 1 && col160(cur173) >= ctx173.marks173[1][1] && !/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(ctx173.blk225.split('#')[0]))
        merged244.blk225 = qnest237(ctx173.blk225, line180, true); /* loop244 test244 qref244: a list-carried line inside the recorded region net-counts and can mark a pending refdef title, else merge178 drops the record */
      return merged244;
    }
    var deep180 = ctx173 && line180 ? merge180(ctx173, line180, true) : null; /* loop180 loop183 */
    /* loop181: a deep sibling/child item carrying a fence or
       raw construct ('    - ```' / '    - <script>' /
       '    - <!--') is a leaf line (inFence/htmlLine), so the
       !leaf173 gate kept it out of ctx173: the context was
       killed (sibling) or the child mark never recorded
       (split), the next deep sibling mention was swallowed
       and a sibling definition after a raw tag never
       registered, while shallow/two-level/same-line/child
       forms dispatch. Record the item when its rest carries
       such a construct even on a leaf line (para173 false);
       table/heading carriers and marker lines inside an open
       construct keep baseline. loop182: a generic tag carrier
       ('    - <div>' / '    - </div>' / '    - <http://e>')
       is the same leaf shape -- the next sibling mention
       dispatched by another path, but a sibling definition
       after it never registered, while shallow/two-level/
       same-line/child/split/nested forms register; record
       '<' + letter and '</' rests too (tag180 shape), but
       only for a sibling item: a child item carrying a
       generic tag already registers (split form) and
       recording it unsuppressed reopen content mentions
       (loop175 B17/B18 pin). loop183: a deep item whose
       marker trail is wider than 4 columns
       ('    -     code' / tab trails, sibling, child or
       nested marker) was rejected by merge180 outright, so
       it never entered ctx173 either: the next sibling
       mention was swallowed and a sibling definition after
       it never registered, while shallow/two-level/
       same-line/split forms and sp<=4 trails dispatch.
       merge180 records it only for nextCtx173 (code183,
       content column trail+1, para173 false); the line
       loops keep rejecting it, so the carrier line itself
       and its content/child lines stay suppressed. */
    var carry183 = deep180 && (raw222 === 2 || fence223 === 2 /* loop222 test222 sib222 loop223 test223 sib223: deep item line opening an unclosed raw region or a fence records its item, inline/heading carrier included */
      || deep180.code183 /* loop183 merge183 carry183 */
      || /^(?:```|~~~|<(?:pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)(?:[\s\/>]|$)|<!--|<!\[CDATA\[|<\?|<![A-Za-z]|<!|<\/[^A-Za-z>])/i.test(deep180.rest180) /* loop216 test216 sib216 loop218 test218 sib218: bogus comment opens too */
      || /^<(?:[A-Za-z]|\/)/.test(deep180.rest180)); /* loop182 loop183 loop230 test230 carrier230: child generic-tag carrier records its item too, else blank/fence exit left the sibling as indented code */
    if (deep180 && (!leaf173 || carry183)) { /* loop180 loop183 */
      var rest180 = deep180.rest180;
      var para180 = !leaf173 && !deep180.code183 && !!rest180.trim() /* loop181 loop183 */
        && !/^(?:#{1,6}(?:\s|$)|```|~~~|>)/.test(rest180)
        && !/^(?:=+|-+)[ \t]*$/.test(rest180)
        && !(rest180.length <= 256 && /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rest180))
        && !/^<(?:[A-Za-z][A-Za-z0-9-]*|\/)/.test(rest180);
      var marks180 = deep180.sib180 >= 0
        ? ctx173.marks173.slice(0, deep180.sib180).concat(deep180.marks180)
        : ctx173.marks173.concat(deep180.marks180);
      if (marks180.length <= 32) {
        var sig180 = (deep180.sib180 >= 0 ? ctx173.sig.slice(0, deep180.sib180) : ctx173.sig)
          + 'l'.repeat(deep180.marks180.length);
        var blk227 = /^(?:<(address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?:[\s\/>]|$))/i.exec(rest180); /* loop227 test227 empty227: marker-carried type-6 opener after a recorded empty item keeps its blk225 close record */
        return { sig: sig180, qd: ctx173.qd, col162: marks180[marks180.length - 1][2],
          marks173: marks180, para173: para180, blk225: blk227 && rest180.indexOf('</') < 0 ? blk227[1].toLowerCase() : ctx173.qd && cur173.qd === ctx173.qd && ctx173.blk225 && !/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(ctx173.blk225.split('#')[0]) ? qnest237(ctx173.blk225, line180, true) : flag225 }; /* loop244 test244 qref244: a deep list-carried line inside the recorded region net-counts and can mark a pending refdef title */
      }
    }
    if (cur173.sig) { /* quote-only line */
      var flag236 = flag225; /* loop236 test236 qspan236: type-7 region record (see patch236 header) */
      var tag236 = null; /* loop236 test236 qspan236 */
      if (ctx173 && ctx173.qd && cur173.qd === ctx173.qd && ctx173.marks173) { /* loop236 test236 qspan236 */
        if (ctx173.blk225 && !/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(ctx173.blk225.split('#')[0])) /* loop236 test236 qspan236 loop237 test237 qnest237: recorded type-7 tag, not a type-6 carrier record */
          flag236 = qnest237(ctx173.blk225, cur173.rest); /* loop236 test236 qspan236 loop237 test237 qnest237: net-count nested same-tag openers/closes, clear at depth 0 */
        else if (!ctx173.blk225) {
          var m236 = /^[ \t]*<([A-Za-z][A-Za-z0-9-]*)(?:[\s\/>]|$)/.exec(cur173.rest); /* loop236 test236 qspan236 */
          if (m236 /* loop239 test239 qinert239: no seed pre-rejection for a same-line close/self-closing tail; the qnest237 net-depth seed below decides (net <= 0 seeds nothing) */
            && !/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul|pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template|area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(m236[1])) { /* loop236 test236 qspan236: type-7 only; raw regions are inert already, void/self-closing/same-line open no region */
            for (var i236 = 1; i236 < ctx173.marks173.length; i236++)
              if (ctx173.sig.charAt(i236) === 'l' && ctx173.sig.charAt(i236 - 1) === 'l'
                && col160(cur173) >= ctx173.marks173[i236][1])
                tag236 = qnest237(m236[1].toLowerCase() + '#0', cur173.rest); if (tag236 && tag236.slice(-2) === '#0') tag236 = null; /* loop236 test236 qspan236 loop237 test237 qnest237 loop239 test239 qinert239: seed depth from the recording line's own net, net <= 0 seeds nothing (qnest237 returns the #0 seed unchanged at net 0) */
          }
        }
      }
      if (ctx173 && !cur173.rest.trim() && cur173.qd <= ctx173.qd) /* loop180: quote blank keeps ctx173 */
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: flag236 }; /* loop225 test225 blk225 loop236 test236 qspan236 */
      if (ctx173 && ((cur173.marks162.length && cur173.marks162[0][1] >= ctx173.col162) || aligned173(ctx173, cur173) >= 0 || (anc228 && cur173.marks162.length && cur173.marks162[0][1] >= anc228[1] && cur173.marks162[0][1] < ctx173.col162))) /* loop175 loop228 test228 nest228 */
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: tag236 || flag236 }; /* loop174 loop225 test225 blk225 loop236 test236 qspan236 */
      if (ctx173 && ctx173.qd && cur173.qd === ctx173.qd && ctx173.marks173 /* loop235 test235 qctx235: marker-column quote line keeps ctx173 (sib224 analogue), else an intervening prose/fence line killed it and qblk234 never saw the opener ctx */
        && col160(cur173) < ctx173.col162) {
        for (var i235 = 1; i235 < ctx173.marks173.length; i235++)
          if (ctx173.sig.charAt(i235) === 'l' && ctx173.sig.charAt(i235 - 1) === 'l'
            && col160(cur173) >= ctx173.marks173[i235][1])
            return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: tag236 || flag236 }; /* loop235 test235 qctx235 loop236 test236 qspan236 */
      }
      if (ctx173 && ctx173.qd && cur173.qd === ctx173.qd && ctx173.blk225 /* loop236 test236 qspan236: dedented content/close of the recorded type-7 region keeps ctx173, else it died before the type-6 opener and qblk234 never fired */
        && !/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(ctx173.blk225))
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: flag236 }; /* loop236 test236 qspan236 */
      return null;
    }
    if (!ctx173) return null;
    var rest173 = cur173.rest.replace(/^[ \t]+/, '');
    var mark173 = /^(?:[-+*]|\d{1,9}[.)])[ \t]+/.exec(rest173);
    if (mark173) rest173 = rest173.slice(mark173[0].length).replace(/^\[[ xX]\][ \t]+/, '');
    var para173 = !leaf173 && !!rest173
      && !/^(?:#{1,6}(?:\s|$)|```|~~~|>)/.test(rest173)
      && !/^(?:=+|-+)[ \t]*$/.test(rest173)
      && !(rest173.length <= 256 && /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rest173))
      && !(col160(cur173) - ctx173.col162 >= 4 && !ctx173.para173);
    /* loop173: a dedented paragraph line is lazy continuation of
       the item paragraph and keeps the context; any other
       dedented line ends the item. */
    if (col160(cur173) < ctx173.col162 && !(ctx173.para173 && para173)) { /* loop224 test224 sib224: a marker-column block (at/after the innermost marker column, short of its content column) after a deep item raw/fence close, blank or indented code killed the whole ctx173 and the sibling item was swallowed as indented code; it ends only the innermost item paragraph, so keep the sibling-recognition context with para173 false */
      var last224 = ctx173.marks173 && ctx173.marks173[ctx173.marks173.length - 1]; /* loop224 test224 sib224 */
      if (last224 && ctx173.marks173.length > 1 && last224[1] >= 4 && col160(cur173) >= minCol228 /* loop228 test228 nest228 */
        && ctx173.sig.charAt(ctx173.sig.length - 1) === 'l'
        && ctx173.sig.charAt(ctx173.sig.length - 2) === 'l') /* loop224 test224 sib224 */
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: flag225 }; /* loop224 test224 sib224 loop225 test225 blk225 */
      if (close225) /* loop225 test225 blk225: matching dedented close of a marker-column opener ends only the block, not the sibling-recognition context */
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: null }; /* loop225 test225 blk225 */
      if (ctx173.blk225 && last225 && para173) /* loop225 test225 blk225: dedented content of the recorded block is inert like raw content (non-paragraph carriers left para173 false, so the content line killed ctx173 before the close) */
        return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: false, blk225: flag225 }; /* loop225 test225 blk225 */
      return null;
    }
    return { sig: ctx173.sig, qd: ctx173.qd, col162: ctx173.col162, marks173: ctx173.marks173, para173: para173, blk225: flag225 }; /* loop174 loop225 test225 blk225 */
  };
  /* loop174: aligned nested-marker construct (loop173 residual).
     A construct aligned to the item content column opened, but
     the same construct carried by a nested marker at that
     column ('- - # h' + '    - <div>' / '    - <span>' /
     '    - [x]:') never opened/registered: the eff prefix kept
     the marker and the definition regex allowed marker indent
     <=3 only. nestMarker174 strips aligned marker(s) (checkbox
     incl.) when the rest is a tag; a non-interrupting ordered
     marker after item prose is paragraph text and strips
     nothing (pin). deepDef174 validates a deep-marker
     definition prefix by replaying ctx173 over a bounded
     backscan to the nearest list line: the marker must sit at
     relative indent <4 from the live item content column. */
  var nestMarker174 = function (effLine174, ctx174) {
    var rest174 = effLine174;
    var off174 = 0;
    var first174 = true;
    for (var k174 = 0; k174 < 8; k174++) {
      var m174 = /^[ \t]{0,3}([-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(rest174);
      if (!m174) return 0;
      if (first174 && ctx174 && ctx174.para173 && /\d/.test(m174[1].charAt(0))
        && parseInt(m174[1], 10) !== 1) return 0; /* loop174 non-interrupting */
      first174 = false;
      off174 += m174[0].length;
      rest174 = rest174.slice(m174[0].length);
      if (/^<(?:[A-Za-z\/!?])/.test(rest174)) return off174;
      if (!/^[ \t]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]/.test(rest174)) return 0;
    }
    return 0;
  };
  /* loop175: sibling-marker exit from a marker-opened HTML
     block (loop174 residual). A block opened by an aligned
     nested marker ('- - # h' + '    - <div>') never ended at
     the next sibling item at the same marker column
     ('    - @Bot hi'): exit162 only sees markers container159
     parses (indent <=3), so the sibling mention was swallowed
     and a sibling definition never registered, while the
     top-level form ('- <div>' + '- @Bot hi') dispatches.
     nestMax175 records the deepest opener marker column; a
     later line with matching quote depth whose marker column
     lies in [ctxCol, maxCol] is a sibling item and exits.
     Markerless aligned blocks (loop174 B26 pin), raw kinds
     (pre/comment, no nest175 recorded) and nested markers
     inside the item content column keep baseline. */
  var nestMax175 = function (effLine175, baseCol175) {
    var rest175 = effLine175;
    var col175 = baseCol175;
    var max175 = -1;
    for (var k175 = 0; k175 < 8; k175++) {
      var m175 = /^([ \t]{0,3})([-+*]|\d{1,9}[.)])([ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest175);
      if (!m175) break;
      max175 = vis164(m175[1], col175);
      col175 = vis164(m175[0], col175);
      rest175 = rest175.slice(m175[0].length);
      if (/^<(?:[A-Za-z\/?!])/.test(rest175)) break;
    }
    return max175;
  };
  var nestLine175 = function (line175, ctx175) {
    /* loop175: tab-indent opener ('	- <div>') is stripped by
       the eff prefix loop before nestMarker174 sees it, so
       recover the marker column from the raw line. */
    var rest175 = line175;
    var col175 = 0;
    var qd175 = 0;
    var k175;
    for (k175 = 0; k175 < 32; k175++) {
      var q175 = /^[ 	]{0,3}>[ 	]?/.exec(rest175);
      if (!q175) break;
      qd175 += 1;
      col175 = vis164(q175[0], col175);
      rest175 = rest175.slice(q175[0].length);
    }
    if (!ctx175 || qd175 !== ctx175.qd) return -1;
    var max175 = -1;
    for (k175 = 0; k175 < 8; k175++) {
      var m175 = /^([ 	]*)(?:[-+*]|\d{1,9}[.)])[ 	]+(?:\[[ xX]\][ 	]+)?/.exec(rest175);
      if (!m175) return -1;
      var markerCol175 = vis164(m175[1], col175);
      if (max175 < 0 && (markerCol175 < ctx175.col162
        || markerCol175 > ctx175.col162 + 3)) return -1;
      max175 = markerCol175;
      col175 = vis164(m175[0], col175);
      rest175 = rest175.slice(m175[0].length);
      if (/^<(?:[A-Za-z\/?!])/.test(rest175)) return max175;
    }
    return -1;
  };
  /* loop179: deep sibling exit from a markerless aligned
     HTML block (loop175/176/177 family). A block aligned to
     a deep item content column ('- - - # h' + '      <div>')
     never ended at the inner sibling item ('    - @Bot hi'):
     exit162 only sees markers container159 parses (indent
     <=3) and sibling175 only covered marker-opened blocks,
     so the inner sibling mention was swallowed and an inner
     sibling definition never registered, while the two-level
     form ('- - # h' + '    <div>' + '  - @Bot hi'), the
     marker form ('      - <div>') and mid/outer siblings
     dispatch. merge179 records a deep179 nest175 for a
     markerless block carrying list marks (aligned/shallow/
     ancestor ctx, or the opener line's own markers); such a
     block also exits at a later marker (same quote depth)
     whose column lies in a recorded list mark's
     [markerCol, contentCol) range. Child markers at the
     content column, content mentions, raw kinds (no block
     state), quote mentions and no-ctx blocks keep baseline. */
  var merge179 = function (ctx179, cur179, nestMax179, prevCtx179, line179) {
    if (nestMax179 >= 0)
      return { ctxCol: prevCtx179.col162, maxCol: nestMax179, qd: prevCtx179.qd };
    if (prevCtx179 && prevCtx179.marks173 && line179) {
      /* reopen on a deep sibling item ('    - <div>'): the new
         block records only the ancestor ctx, so carry the
         live marks for the next sibling exit */
      var rest179 = line179;
      var col179 = 0;
      var qd179 = 0;
      for (var k179 = 0; k179 < 32; k179++) {
        var q179 = /^[ \t]{0,3}>[ \t]?/.exec(rest179);
        if (!q179) break;
        qd179 += 1;
        col179 = vis164(q179[0], col179);
        rest179 = rest179.slice(q179[0].length);
      }
      var m179 = /^([ \t]*)(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?<(?:[A-Za-z\/?!])/.exec(rest179);
      if (m179 && qd179 === prevCtx179.qd) {
        var markerCol179 = vis164(m179[1], col179);
        for (var i179 = 0; i179 < prevCtx179.marks173.length; i179++) {
          if (prevCtx179.sig.charAt(i179) === 'l'
            && markerCol179 >= prevCtx179.marks173[i179][1]
            && markerCol179 < prevCtx179.marks173[i179][2])
            return { ctxCol: 0, maxCol: -1, qd: prevCtx179.qd,
              deep179: true, marks179: prevCtx179.marks173 };
        }
      }
    }
    if (ctx179) return { ctxCol: 0, maxCol: -1, qd: ctx179.qd, deep179: true };
    if (cur179.sig.indexOf('l') >= 0)
      return { ctxCol: 0, maxCol: -1, qd: cur179.qd, deep179: true };
    return null;
  };
  var sibling175 = function (st175, line175) {
    if (!st175 || !st175.nest175) return false;
    var rest175 = line175;
    var col175 = 0;
    var qd175 = 0;
    for (var k175 = 0; k175 < 32; k175++) {
      var q175 = /^[ \t]{0,3}>[ \t]?/.exec(rest175);
      if (!q175) break;
      qd175 += 1;
      col175 = vis164(q175[0], col175);
      rest175 = rest175.slice(q175[0].length);
    }
    if (qd175 !== st175.nest175.qd) return false;
    var m175 = /^([ \t]*)(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)(.*)$/.exec(rest175); /* loop179 */
    if (!m175) return false;
    var markerCol175 = vis164(m175[1], col175);
    if (st175.nest175.deep179) { /* loop179 merge179 */
      /* a sibling item reopening a tag keeps the block open:
         its content stays suppressed (reopen pin), the next
         sibling mention still exits below */
      if (/^(?:\[[ xX]\][ \t]+)?<(?:[A-Za-z\/?!])/.test(m175[2])) return false;
      var marks179 = st175.nest175.marks179 || st175.marks162 || [];
      for (var i179 = 0; i179 < marks179.length; i179++) {
        if (marks179[i179][0] === 'l' && markerCol175 >= marks179[i179][1]
          && markerCol175 < marks179[i179][2]) return true;
      }
      return false;
    }
    return markerCol175 >= st175.nest175.ctxCol
      && markerCol175 <= st175.nest175.maxCol;
  };
  var fenceExit230 = function (st230, line230, fence230) { /* loop230 test230 carrier230: marker-column fence exits a deep marker-opened HTML block like a sibling item */
    if (!st230 || st230.kind !== 'block' || fence230 !== 2 || !st230.nest175
      || st230.nest175.deep179 || st230.nest175.qd || st230.nest175.maxCol < 4) return false; /* loop230 test230 carrier230 */
    var m230 = /^([ \t]*)(?:```|~~~)/.exec(line230); /* loop230 test230 carrier230 */
    if (!m230) return false; /* loop230 test230 carrier230 */
    var col230 = vis164(m230[1], 0); /* loop230 test230 carrier230 */
    return col230 >= 4 && col230 >= st230.nest175.ctxCol; /* loop230 test230 carrier230 */
  };
  /* loop180: deep sibling/child marker line recognition
     outside an open HTML block (loop179 residual B25/B35/B36).
     A deep sibling item ('    - @Bot hi', marker column >=4 in
     a live list mark's [markerCol, contentCol) range) was
     still swallowed when no HTML block state was open to
     exit: after a blank line ended the block, after a deep
     table, after an aligned quote line (lazy), or when the
     deep item was opened split-line ('-' / '  -' / '    - # h')
     so ctx173 never recorded its mark. merge180 recognises
     the deep marker against the live ctx173 marks (same quote
     depth): nextCtx173 records split child/sibling items,
     both line loops exempt a recognised sibling (not a tag
     reopen) from indented-code/lazy suppression, a split
     child item after empty parents is not indented code, and
     a quote blank line keeps ctx173 like a blank line. Child
     markers at the content column, content mentions, tag
     reopens, raw kinds, quote mentions and no-ctx deep
     markers keep baseline. */
  /* loop227 test227 empty227: record a deep bare empty
     child item for nextCtx173 only (see patch227 header);
     the line loops keep rejecting the empty line itself. */
  var merge180 = function (ctx180, line180, code183) { /* loop183 */
    if (!ctx180 || !ctx180.marks173 || !line180) return null;
    var rest180 = line180;
    var col180 = 0;
    var qd180 = 0;
    for (var k180 = 0; k180 < 32; k180++) {
      var q180 = /^[ \t]{0,3}>[ \t]?/.exec(rest180);
      if (!q180) break;
      qd180 += 1;
      col180 = vis164(q180[0], col180);
      rest180 = rest180.slice(q180[0].length);
    }
    if (qd180 !== ctx180.qd) return null;
    var marks180 = [];
    var sib180 = -1;
    var child180 = false;
    var wide183 = false; /* loop183 */
    for (var n180 = 0; n180 < 8; n180++) {
      var m180 = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+|$)([\s\S]*)$/.exec(rest180);
      if (!m180) break;
      var markerCol180 = vis164(m180[1], col180);
      var trailCol180 = vis164(m180[1] + m180[2], col180);
      var contentCol180 = vis164(m180[1] + m180[2] + m180[3], col180);
      var body180 = m180[4];
      var cb180 = /^\[[ xX]\][ \t]+/.exec(body180);
      if (cb180) body180 = body180.slice(cb180[0].length);
      if (m180[3] && contentCol180 - trailCol180 > 4 && body180.trim()) { /* loop183 merge183 */
        if (!code183) return null; /* loop183: line loops keep baseline */
        wide183 = true; /* loop183 carry183 */
        contentCol180 = trailCol180 + 1; /* loop183 */
      }
      if (n180 === 0) {
        for (var i180 = 0; i180 < ctx180.marks173.length; i180++) {
          if (ctx180.sig.charAt(i180) === 'l' && markerCol180 >= ctx180.marks173[i180][1]
            && markerCol180 < ctx180.marks173[i180][2]) sib180 = i180;
        }
        child180 = sib180 < 0 && markerCol180 >= ctx180.col162
          && markerCol180 < ctx180.col162 + 4;
        if (sib180 < 0 && !child180) return null;
        if (child180 && ctx180.para173 && ((/\d/.test(m180[2].charAt(0))
          && parseInt(m180[2], 10) !== 1) || (!body180.trim() && !cb180))
          && !(code183 && markerCol180 >= 4 && !body180.trim() && !cb180)) return null; /* loop227 test227 empty227: deep bare empty child records its mark for sibling exit */
      } else if (markerCol180 < marks180[n180 - 1][2]
        || markerCol180 >= marks180[n180 - 1][2] + 4) break;
      marks180.push(['l', markerCol180, m180[3] ? contentCol180 : trailCol180]);
      col180 = contentCol180;
      rest180 = body180;
      if (!/^[ \t]{0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(rest180)) break;
    }
    if (!marks180.length) return null;
    return { sib180: sib180, child180: child180, marks180: marks180,
      markerCol180: marks180[0][1], code183: wide183, /* loop183 */
      tag180: /^<(?:[A-Za-z\/?!])/.test(rest180), rest180: rest180 };
  };
  /* loop176: shallow aligned HTML block keeps its item
     context (loop175 B26 family). A markerless block aligned
     to a shallow item content column ('- # h' + '  <div>' /
     '  <span>', indent <4) recorded the opener line's empty
     signature and column 0, because the aligned172 path only
     runs at indent >=4: exit162 never fired, so the sibling
     item ('- @Bot hi'), a sibling definition and even a
     dedented/lazy line after the block were swallowed, while
     the marker form ('- <div>') and the nested aligned form
     ('- - # h' + '    <div>' + '  - @Bot hi') dispatch. When
     the opener is aligned to the live ctx173 (relative indent
     <4) the block state now records that ctx (sig/marks/col/
     qd) in both line loops. Child markers at the content
     column (loop174 B26 pin), content mentions, raw kinds
     (pre/comment, no sig recorded), dedented openers and
     no-ctx blocks keep baseline. */
  /* loop177: shallow ancestor-aligned HTML block keeps the
     ancestor item context (loop176 family). A markerless block
     aligned to an ancestor item content column at shallow
     indent ('- - # h' + '  <div>' / '  <span>', indent <4)
     recorded the opener line's empty signature and column 0:
     aligned173 only matches the innermost ctx173 (content
     column 4) and the aligned172 path only runs at indent
     >=4, so exit162 never fired and the outer sibling item
     ('- @Bot hi'), an outer sibling definition and even
     dedented/lazy lines after the block were swallowed, while
     the marker form ('- - <div>') and the deep ancestor form
     ('- - - # h' + '    <div>') dispatch. When the opener is
     aligned (relative indent <4) to an ancestor list mark of
     the live ctx173, the block state now records that
     ancestor ctx (sig/marks/col/qd) in both line loops.
     Inner/content/child markers, raw kinds (pre/comment, no
     sig recorded), dedented openers and no-ctx blocks keep
     baseline. */
  var ancestor177 = function (ctx177, cur177) {
    if (!ctx177 || !ctx177.marks173) return null;
    for (var i177 = ctx177.marks173.length - 2; i177 >= 0; i177--) {
      if (ctx177.sig.charAt(i177) !== 'l') continue;
      if (cur177.sig !== ctx177.sig.slice(0, i177)) continue;
      var rel177 = col160(cur177) - ctx177.marks173[i177][2];
      if (rel177 < 0 || rel177 >= 4) continue;
      var sig177 = ctx177.sig.slice(0, i177 + 1);
      return { sig: sig177, qd: (sig177.match(/q/g) || []).length,
        col162: ctx177.marks173[i177][2],
        marks173: ctx177.marks173.slice(0, i177 + 1) };
    }
    return null;
  };
  var qblk234 = function (ctx234, cur234, eff234) { /* loop234 test234 qblk234: quote marker-column type-6 opener records the item ctx (see patch234 header) */
    if (!ctx234 || !ctx234.qd || !ctx234.marks173 || cur234.qd !== ctx234.qd
      || cur234.hasList) return null;
    if (!/^[ \t]*<(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)(?:[\s\/>]|$)/i.test(eff234)
      || eff234.indexOf('</') >= 0 || /\/>[ \t]*$/.test(eff234)) return null;
    var col234 = col160(cur234);
    if (col234 >= ctx234.col162) return null;
    for (var i234 = 1; i234 < ctx234.marks173.length; i234++)
      if (ctx234.sig.charAt(i234) === 'l' && ctx234.sig.charAt(i234 - 1) === 'l'
        && col234 >= ctx234.marks173[i234][1]) return ctx234;
    return null;
  };
  /* loop238 test238 qclose238: dedented close line of the
     recorded quote type-7 region opens no plain block. */
  var qclose238 = function (ctx238, cur238) { /* loop238 test238 qclose238 */
    if (!ctx238 || !ctx238.qd || !ctx238.blk225 || !ctx238.marks173 /* loop238 test238 qclose238 */
      || cur238.qd !== ctx238.qd || cur238.hasList) return false; /* loop238 test238 qclose238 */
    var tag238 = ctx238.blk225.split('#')[0]; /* loop238 test238 qclose238 */
    if (/^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(tag238)) return false; /* loop238 test238 qclose238: type-6 carrier record untouched */
    var m238 = /^[ \t]*<\/([A-Za-z][A-Za-z0-9-]*)(?:[\s>]|$)/.exec(cur238.rest); /* loop238 test238 qclose238 */
    if (!m238 || m238[1].toLowerCase() !== tag238) return false; /* loop238 test238 qclose238 */
    var col238 = col160(cur238); /* loop238 test238 qclose238 */
    var deep238 = false; /* loop238 test238 qclose238 */
    for (var i238 = 1; i238 < ctx238.marks173.length; i238++) /* loop238 test238 qclose238 */
      if (ctx238.sig.charAt(i238) === 'l' && ctx238.sig.charAt(i238 - 1) === 'l' /* loop238 test238 qclose238 */
        && col238 < ctx238.marks173[i238][1]) deep238 = true; /* loop238 test238 qclose238: below the nested marker column */
    return deep238 && qnest237(ctx238.blk225, cur238.rest) !== ctx238.blk225; /* loop238 test238 qclose238: net-decrementing close (nested inner close too), close-reopen net 0 keeps baseline */
  };
  var quoteCol233 = function (line233, maxQd233) { /* loop233 test233 qdef233: effective column/rest/quote depth after quote prefixes */
    var rest233 = line233;
    var col233 = 0;
    var qd233 = 0;
    for (var k233 = 0; k233 < 32 && (maxQd233 === undefined || qd233 < maxQd233); k233++) {
      var q233 = /^[ \t]{0,3}>[ \t]?/.exec(rest233);
      if (!q233) break;
      qd233 += 1;
      col233 = vis164(q233[0], col233);
      rest233 = rest233.slice(q233[0].length);
    }
    var sp233 = /^[ \t]*/.exec(rest233)[0];
    return { col233: vis164(sp233, col233), qd233: qd233,
      rest233: rest233.slice(sp233.length) };
  };
  var deepDef174 = function (prefix174, src174, defIndex174) {
    var col174 = 0;
    var pos174 = 0;
    var deep174 = null;
    var prevContent174 = -1;
    while (pos174 < prefix174.length) {
      var rest174 = prefix174.slice(pos174);
      var q174 = /^[ \t]{0,3}>[ \t]?/.exec(rest174);
      if (q174) { col174 = vis164(q174[0], col174); pos174 += q174[0].length; continue; }
      var m174 = /^([ \t]*)((?:[-+*]|\d{1,9}[.)]))([ \t]+)(\[[ xX]\][ \t]+)?/.exec(rest174);
      if (!m174) break;
      var indent174 = vis164(m174[1], col174) - col174;
      var markerCol174 = col174 + indent174;
      if (indent174 > 3) {
        if (!deep174) {
          deep174 = { markerCol: markerCol174,
            start: /\d/.test(m174[2].charAt(0)) ? parseInt(m174[2], 10) : null };
        } else if (prevContent174 < 0 || markerCol174 - prevContent174 < 0
          || markerCol174 - prevContent174 >= 4) return { ok: false };
      }
      prevContent174 = vis164(m174[1] + m174[2] + m174[3], col174);
      col174 = vis164(m174[0], col174);
      pos174 += m174[0].length;
    }
    if (!deep174) return null;
    var lines174 = [];
    var end174 = defIndex174;
    for (var back174 = 0; back174 < 32 && end174 > 0; back174++) {
      var lineEnd174 = end174;
      if (src174.charAt(lineEnd174 - 1) === '\n' || src174.charAt(lineEnd174 - 1) === '\r') {
        lineEnd174 -= 1;
        if (src174.charAt(lineEnd174) === '\n' && src174.charAt(lineEnd174 - 1) === '\r') lineEnd174 -= 1;
      }
      var ls174 = lineEnd174;
      while (ls174 > 0 && src174.charAt(ls174 - 1) !== '\n' && src174.charAt(ls174 - 1) !== '\r') ls174 -= 1;
      var prevLine174 = src174.slice(ls174, lineEnd174);
      end174 = ls174;
      lines174.push(prevLine174);
      if (container159(prevLine174).sig.indexOf('l') >= 0) break;
    }
    if (!lines174.length
      || container159(lines174[lines174.length - 1]).sig.indexOf('l') < 0) return { ok: false };
    lines174.reverse();
    var ctx174 = null;
    var prevPara174 = null;
    var inert232 = null; /* loop232 test232 def232: region inert in replay */
    for (var i174 = 0; i174 < lines174.length; i174++) {
      var cur174 = container159(lines174[i174]);
      var stripped174 = cur174.rest.replace(/^[ \t]+/, '')
        .replace(/^(?:[-+*]|\d{1,9}[.)])[ \t]+/, '')
        .replace(/^\[[ xX]\][ \t]+/, '');
      var leaf174 = /^<(?:[A-Za-z][A-Za-z0-9-]*|\/)/.test(stripped174)
        || (/---/.test(cur174.rest) && cur174.rest.indexOf('|') >= 0);
      var raw232 = 0; /* loop232 test232 def232 */
      var fence232 = 0; /* loop232 test232 def232 */
      if (inert232) { /* loop232 test232 def232: region content/close is inert like the line loops (loop222/223) */
        if (inert232.fence232) fence232 = 1; else raw232 = 1;
        var eff233 = quoteCol233(lines174[i174]); /* loop233 test233 qdef233 */
        if (inert232.qd233 > 0 /* loop233 test233 qdef233: quote region dedent by effective column, blank quote line is blank */
          ? (eff233.rest233 && eff233.col233 < inert232.mark232)
          : (lines174[i174].trim()
            && vis164(/^[ \t]*/.exec(lines174[i174])[0]) < inert232.mark232))
          inert232.dedent232 = true; /* loop232 test232 def232: dedented region line */
        var effClose233 = quoteCol233(lines174[i174], inert232.qd233 || 0); /* loop233 test233 qdef233: strip exactly the opener quote depth (decl close '> >', lazy/extra-quote close keeps baseline) */
        var close232 = effClose233.qd233 !== (inert232.qd233 || 0) /* loop233 test233 qdef233: extra-quote raw close keeps baseline (decl '>' close excepted) */
          || (inert232.close232 !== '>' && effClose233.rest233.charAt(0) === '>') ? false
          : inert232.fence232
          ? new RegExp('^' + (inert232.ch232 === '`' ? '`' : '~')
            + '{' + inert232.len232 + ',}[ \\t]*$').test(effClose233.rest233)
          : effClose233.rest233.toLowerCase().indexOf(inert232.close232) >= 0;
        if (inert232.tag232 && effClose233.qd233 === (inert232.qd233 || 0) && effClose233.rest233.charAt(0) !== '>') { /* loop232 test232 def232 loop233 test233 qdef233: nested template/type-6 depth at opener quote depth */
          var scan232 = effClose233.rest233.toLowerCase();
          var at232 = 0;
          while (at232 < scan232.length && inert232) {
            var openAt232 = scan232.indexOf('<' + inert232.tag232, at232);
            var closeAt232 = scan232.indexOf(inert232.close232, at232);
            if (closeAt232 < 0 && openAt232 < 0) break;
            if (openAt232 >= 0 && (closeAt232 < 0 || openAt232 < closeAt232)
              && /[\s\/>]/.test(scan232.charAt(openAt232 + inert232.tag232.length + 1) || ' ')) {
              inert232.depth232 += 1;
              at232 = openAt232 + inert232.tag232.length + 1;
            } else {
              inert232.depth232 -= 1;
              at232 = closeAt232 + inert232.close232.length;
              if (inert232.depth232 <= 0) inert232 = null;
            }
          }
        } else if (close232) inert232 = null;
      } else if (ctx174 && cur174.qd >= ctx174.qd /* loop233 test233 qdef233: quote context or one inner quote level */
        && cur174.qd <= ctx174.qd + 1
        && ctx174.marks173) { /* loop232 test232 def232: line-start opener inside the deep item */
        var effOpen233 = quoteCol233(lines174[i174]); /* loop233 test233 qdef233 */
        var quote233 = ctx174.qd > 0 || cur174.qd > ctx174.qd; /* loop233 test233 qdef233 */
        var openCol232 = effOpen233.col233; /* loop233 test233 qdef233: quote-aware opener column */
        var deepCol232 = Infinity;
        for (var di232 = 0; di232 < ctx174.marks173.length; di232++)
          if (ctx174.sig.charAt(di232) === 'l'
            && ctx174.marks173[di232][1] >= 4
            && ctx174.marks173[di232][1] < deepCol232)
            deepCol232 = ctx174.marks173[di232][1];
        if (ctx174.qd > 0) { /* loop233 test233 qdef233: first nested list marker under quote shift (absolute >=4 picks the outer marker in double quote) */
          deepCol232 = Infinity;
          for (var dq233 = 1; dq233 < ctx174.marks173.length; dq233++)
            if (ctx174.sig.charAt(dq233) === 'l'
              && ctx174.sig.charAt(dq233 - 1) === 'l'
              && ctx174.marks173[dq233][1] >= ctx174.marks173[dq233 - 1][2] + 2) {
              deepCol232 = ctx174.marks173[dq233][1];
              break;
            }
        }
        var rest232 = stripped174;
        var innerQuote233 = false; /* loop233 test233 qdef233: quote region inside the item ('    > ```') */
        for (var dk232 = 0; dk232 < 8; dk232++) {
          var qm233 = /^>[ \t]?/.exec(rest232); /* loop233 test233 qdef233 */
          if (qm233 && !innerQuote233) {
            innerQuote233 = true;
            quote233 = true;
            rest232 = rest232.slice(qm233[0].length).replace(/^[ \t]+/, '');
            continue;
          }
          var dm232 = /^(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(rest232);
          if (!dm232) break;
          rest232 = rest232.slice(dm232[0].length);
        }
        var child232 = openCol232 >= 4 && openCol232 >= ctx174.col162
          && openCol232 < ctx174.col162 + 4
          && /^(?:[-+*]|\d{1,9}[.)])[ \t]/.test(effOpen233.rest233); /* loop233 test233 qdef233 */
        if ((openCol232 >= deepCol232 || child232)
          && openCol232 < ctx174.col162 + 4) {
          var fm232 = /^(`{3,}|~{3,})(.*)$/.exec(rest232);
          var tm232 = /^<([A-Za-z][A-Za-z0-9-]*)(?:[\s\/>]|$)/.exec(rest232);
          if (fm232 && !(fm232[1].charAt(0) === '`'
            && fm232[2].indexOf('`') >= 0)) {
            inert232 = { fence232: true, ch232: fm232[1].charAt(0),
              len232: fm232[1].length };
            fence232 = 2;
          } else if (rest232.indexOf('<!--') === 0
            && rest232.indexOf('-->', 2) < 0) {
            inert232 = { close232: '-->' }; raw232 = 2;
          } else if (rest232.indexOf('<![CDATA[') === 0
            && rest232.indexOf(']]>', 4) < 0) {
            inert232 = { close232: ']]>' }; raw232 = 2;
          } else if (rest232.indexOf('<?') === 0
            && rest232.indexOf('?>', 1) < 0) {
            inert232 = { close232: '?>' }; raw232 = 2;
          } else if (/^<!/.test(rest232) && rest232.indexOf('>', 2) < 0) {
            inert232 = { close232: '>' }; raw232 = 2;
          } else if (rest232.indexOf('$$') === 0
            && rest232.indexOf('$$', 2) < 0) {
            inert232 = { close232: '$$' }; raw232 = 2;
          } else if (tm232 && !/\/>[ \t]*$/.test(rest232)) {
            var tag232 = tm232[1].toLowerCase();
            var rawTag232 = /^(?:script|style|pre|textarea|title|xmp|iframe|noembed|noframes|template)$/.test(tag232);
            var type6_232 = /^(?:address|article|aside|blockquote|body|caption|center|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frameset|h1|h2|h3|h4|h5|h6|head|header|html|legend|li|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|search|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/.test(tag232);
            var void232 = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag232);
            if ((rawTag232 || (!void232 && (!type6_232 || quote233))) /* loop233 test233 qdef233: type-6 region inert in quote (blk225 record is non-quote only) */
              && rest232.toLowerCase().indexOf('</' + tag232, tag232.length + 1) < 0) {
              inert232 = { close232: '</' + tag232,
                tag232: (tag232 === 'template' || (type6_232 && quote233)) ? tag232 : null, depth232: 1 }; /* loop233 test233 qdef233 */
              raw232 = 2;
            }
          }
          if (inert232 && (raw232 === 2 || fence232 === 2)) {
            /* loop232 test232 def232: unclosed-region veto only
               for a marker-column intervening opener (not a
               marker-carried or content-column opener, whose
               immediate sibling definition registers in
               unit175-185); mark232 is the dedent threshold */
            inert232.veto232 = !quote233 && openCol232 < ctx174.col162 /* loop233 test233 qdef233: quote unclosed immediate definition registers in baseline; dedent flag alone vetoes */
              && !/^(?:[-+*]|\d{1,9}[.)])[ \t]/.test(effOpen233.rest233);
            inert232.mark232 = isFinite(deepCol232) ? deepCol232 : ctx174.col162;
            inert232.qd233 = cur174.qd + (innerQuote233 ? 1 : 0); /* loop233 test233 qdef233: opener quote depth */
            inert232.quote233 = quote233; /* loop233 test233 qdef233 */
          }
        }
      }
      var prevCtx185 = ctx174; /* loop185 test185 sib185 */
      ctx174 = nextCtx173(ctx174, cur174, !lines174[i174].trim(), leaf174, prevPara174, lines174[i174], raw232, fence232); /* loop180 loop232 test232 def232 */
      if (!ctx174 && prevCtx185 && inert232 && inert232.quote233 /* loop233 test233 qdef233: quote region opener line ends only the item paragraph in replay (nested carrier), region content is inert */
        && (raw232 === 2 || fence232 === 2))
        ctx174 = { sig: prevCtx185.sig, qd: prevCtx185.qd, col162: prevCtx185.col162,
          marks173: prevCtx185.marks173, para173: false };
      /* loop185 test185 sib185: a markerless/quote content line
         dedented below the item content column but still at/after
         the innermost marker column ([markerCol, contentCol),
         the sibling range) does not end the list for definition
         validation: an ordered sibling item is one column wider
         than a bullet, so its tag/fence block content written at
         the bullet alignment ('    2. <div>' + '      x' +
         '      </div>') killed ctx173 in this replay and the
         next sibling definition never registered (loop184
         B29-B31), while the sibling mention dispatches and the
         aligned-content form registers. Replay-only: the line
         loops keep baseline (dedent prose/fence sibling pins).
         Dedent below the marker column still ends it (pin). */
      if (!ctx174 && prevCtx185 && prevCtx185.marks173 && !cur174.hasList) {
        var mark185 = prevCtx185.marks173[prevCtx185.marks173.length - 1];
        if (mark185 && mark185[0] === 'l' && cur174.qd === prevCtx185.qd
          && col160(cur174) >= mark185[1] && col160(cur174) < prevCtx185.col162)
          ctx174 = { sig: prevCtx185.sig, qd: prevCtx185.qd, col162: prevCtx185.col162,
            marks173: prevCtx185.marks173, para173: false }; /* loop185 sib185 */
      }
      prevPara174 = ctx174 && ctx174.para173
        ? { para: true, sig: ctx174.sig, col162: ctx174.col162, qd: ctx174.qd } : null;
    }
    if (inert232 && (inert232.veto232 || inert232.dedent232)) return { ok: false }; /* loop232 test232 def232: definition inside an unclosed marker-column/dedented region is region text */
    if (!ctx174) return { ok: false };
    var rel174 = deep174.markerCol - ctx174.col162;
    var sib184 = false; /* loop184 merge184 */
    if (rel174 < 0 || rel174 >= 4) { /* loop179 merge179: deep sibling definition */
      var sib179 = false;
      var marks179 = ctx174.marks173 || [];
      for (var i179 = 0; i179 < marks179.length; i179++) {
        if (marks179[i179][0] === 'l' && deep174.markerCol >= marks179[i179][1]
          && deep174.markerCol < marks179[i179][2]) sib179 = true;
      }
      if (!sib179) return { ok: false };
      sib184 = true; /* loop184 */
    }
    /* loop184: a sibling item interrupts the previous item
       paragraph whatever its start number (loop167 sibling
       pin, loop183 B34 residual): the non-interrupting gate
       below is for a child ordered marker after item prose
       only, so a deep sibling definition ('    - prose' +
       '    2. [x]:') registers like the bullet/ord1 sibling
       and the shallow ord2 sibling definition. */
    if (!sib184 && ctx174.para173 && deep174.start !== null && deep174.start !== 1) return { ok: false }; /* loop184 */
    return { ok: true, ctxLists: (ctx174.sig.match(/l/g) || []).length };
  };
  /* loop167: a list whose start number is not 1, and an empty
     list item, cannot interrupt a paragraph (CommonMark) —
     the line is paragraph continuation (lazy inside a
     quote), so a type-7 tag on/after it cannot interrupt
     either, the paragraph container carries across it, and
     a code span pairs across it. Relevant marker: the one
     opening at the paragraph's container level, the first
     marker on a lazy line after a quote paragraph, or an
     aligned nested marker at/after the item content
     column. Sibling items, start-1/bullet items and
     checkbox-only items still interrupt (baseline pins). */
  var nonInterrupt167 = function (prev167, cur167) {
    if (!prev167 || !prev167.para || !cur167.lists167 || !cur167.lists167.length) return false;
    var rel167 = null;
    var i167;
    if (cur167.sig.length > prev167.sig.length
      && cur167.sig.slice(0, prev167.sig.length) === prev167.sig
      && cur167.sig.charAt(prev167.sig.length) === 'l') {
      for (i167 = 0; i167 < cur167.lists167.length; i167++)
        if (cur167.lists167[i167][0] === prev167.sig.length) rel167 = cur167.lists167[i167];
    } else if (prev167.sig.indexOf('q') >= 0 && cur167.sig.charAt(0) === 'l') {
      rel167 = cur167.lists167[0]; /* loop167: lazy line after a quote paragraph */
    } else if (prev167.sig.charAt(prev167.sig.length - 1) === 'l'
      && cur167.sig.slice(0, prev167.sig.length) === prev167.sig) {
      for (i167 = 0; i167 < cur167.lists167.length; i167++)
        if (cur167.lists167[i167][0] === prev167.sig.length - 1) rel167 = cur167.lists167[i167];
      if (rel167 && rel167[1] < prev167.col162) rel167 = null; /* loop167: sibling item */
    }
    if (!rel167) return false;
    if (rel167[2] !== null && rel167[2] !== 1) return true;
    return !cur167.rest.trim() && cur167.sig.length === rel167[0] + 1 && !rel167[3];
  };
  var lazyList167 = function (cur167) { /* loop167: first marker on a lazy line */
    if (!cur167.lists167 || !cur167.lists167.length || cur167.sig.charAt(0) !== 'l') return false;
    var first167 = cur167.lists167[0];
    if (first167[2] !== null && first167[2] !== 1) return true;
    return !cur167.rest.trim() && cur167.sig.length === 1 && !first167[3];
  };
  var type7Gate159 = function (prev159, cur159) {
    if (!prev159 || !prev159.para) return true;
    if (nonInterrupt167(prev159, cur159)) return false; /* loop167 */
    if (cur159.hasList) return true; /* new list item */
    if (cur159.qd > prev159.qd) return true; /* new blockquote */
    if (!cur159.sig) return false; /* lazy paragraph continuation */
    if (cur159.sig === prev159.sig) return false;
    if (aligned159(prev159, cur159)) return false;
    return true;
  };
  var effPara159 = function (prev159, cur159, para159) {
    if (!para159) return null;
    if (prev159 && prev159.para && (!cur159.sig || aligned159(prev159, cur159))) return prev159;
    return { para: true, sig: cur159.sig, qd: cur159.qd, off: cur159.off, col162: cur159.col162 }; /* loop164 */
  };
  /* loop160: container blank + list-table rows. An HTML block
     (type 6/7) opened inside a blockquote ends at the quote's
     blank line ('>'), not only at a raw blank line; a deeper
     quote blank or a quote blank after a plain block is raw
     HTML content and keeps the block (blank160 compares quote
     depth). A table inside a list item only continues on rows
     that stay in the item: same container signature minus the
     list markers and content column at/after the item content
     offset; a dedented delimiter row forms no table either
     (tableRow160; plain/quote tables keep loop159 rules). */
  var col160 = function (cur160) {
    var col160v = cur160.col162; /* loop163: visual column, a tab after '>' is not one char wide */
    for (var i160 = 0; i160 < cur160.rest.length; i160++) {
      var c160 = cur160.rest.charAt(i160);
      if (c160 === ' ') col160v += 1;
      else if (c160 === '\t') col160v += 4 - (col160v % 4);
      else break;
    }
    return col160v;
  };
  var vis164 = function (str164, col164) { /* loop164: visual width with tab stops */
    var v164 = col164 || 0;
    for (var i164 = 0; i164 < str164.length; i164++)
      v164 += str164.charAt(i164) === '\t' ? 4 - (v164 % 4) : 1;
    return v164;
  };
  var indent165 = function (str165, col165) { /* loop165: visual leading-indent width relative to a container column */
    var base165 = col165 || 0;
    return vis164(/^[ \t]*/.exec(str165)[0], base165) - base165;
  };
  var expand165 = function (str165) { /* loop165: tabs to their visual spaces, tab stops from column 0 */
    var out165 = '';
    var col165 = 0;
    for (var i165 = 0; i165 < str165.length; i165++) {
      var c165 = str165.charAt(i165);
      if (c165 === '\t') {
        var n165 = 4 - (col165 % 4);
        for (var k165 = 0; k165 < n165; k165++) out165 += ' ';
        col165 += n165;
      } else { out165 += c165; col165 += 1; }
    }
    return out165;
  };
  var refPre165 = /^((?: {0,3}> ?| {0,3}(?:[-+*]|\d{1,9}[.)]) +(?:\[[ xX]\] +)?){0,8})( {0,3})$/; /* loop165: space-form ref-def prefix */
  var expand166 = function (str166, col166) { /* loop166: tabs to visual spaces, tab stops from a starting column */
    var out166 = '';
    var c166 = col166 || 0;
    for (var i166 = 0; i166 < str166.length; i166++) {
      var ch166 = str166.charAt(i166);
      if (ch166 === '\t') {
        var n166 = 4 - (c166 % 4);
        for (var k166 = 0; k166 < n166; k166++) out166 += ' ';
        c166 += n166;
      } else { out166 += ch166; c166 += 1; }
    }
    return out166;
  };
  var effIndent166 = function (line166) { /* loop166: HTML-opener rest indent of the visual-space expansion */
    var exp166 = expand165(line166);
    var off166 = 0;
    for (var k166 = 0; k166 < 32; k166++) {
      var rest166 = exp166.slice(off166);
      var q166 = /^ {0,3}> ?/.exec(rest166);
      if (q166) { off166 += q166[0].length; continue; }
      var l166 = /^ {0,3}(?:[-+*] +(?:\[[ xX]\] +)?|\d{1,9}[.)] +)/.exec(rest166);
      if (l166) { off166 += l166[0].length; continue; }
      break;
    }
    return /^ */.exec(exp166.slice(off166))[0].length;
  };
  var blank160 = function (cur160, qd160) {
    return cur160.qd > 0 && cur160.qd <= qd160 && !cur160.rest.trim();
  };
  var tableRow160 = function (sig160, off160, cur160) {
    if (sig160.indexOf('l') < 0) return true;
    return cur160.sig === sig160.replace(/l/g, '') && col160(cur160) >= off160;
  };
  /* loop161: container exit ends an HTML block. A block
     (type 6/7) opened inside a quote/list only ended at a
     blank line or a container blank (loop160), so leaving the
     container (dedent, outer quote, quote/list level) or a
     new list item left it open: a definition after the exit
     was excluded and a mention after it was swallowed (raw
     Raw kinds (type 1-5) keep lazy continuation across
     the exit until their close marker (unit151 C5/C6 pin),
     so only block states record a signature. exit161 compares the opening
     container signature/offset with the current line: a
     shallower quote base, a list marker before the content
     column (new item; a nested marker starts at/after it),
     re-entering the opening path with an extra container
     (new item plus quote/list), a continuation form short of
     the list content column, or a deeper container starting
     at/before the opening offset all leave the block. Blank
     lines never exit (raw kinds keep pin, 6/7 blank160),
     plain blocks (empty signature) and inline raw regions
     (no signature recorded) keep baseline behaviour. */
  /* loop162: exit by marker column, not signature extension.
     loop161 exited whenever the signature grew with a list
     (deeper nested list inside the opening item ended the
     block), never exited on an empty new item (blank rest),
     missed a container path switch (list -> quote-list,
     quote -> list-quote), and used the char offset as the
     content column (a tab after the marker is column 4, not
     2). A list marker before the opening content column is
     a new item at/above the opening level (empty items
     included); a quote marker before the content column
     that matches no opening quote (allowing the usual
     0-3 space quote indent) is a path switch outside the
     item. Deeper containers at/after the content column,
     same-container continuation, shifted quote markers and
     raw kinds (no signature recorded) keep baseline. */
  var exit162 = function (st162, cur162) {
    if (!st162 || !st162.sig161) return false;
    var marks162 = st162.marks162 || [];
    if (st162.nest175 && st162.nest175.deep179
      && cur162.qd === st162.nest175.qd) { /* loop179 merge179 reopen keeps block */
      var m179 = /^([ \t]*)(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?<(?:[A-Za-z\/?!])/.exec(cur162.rest);
      if (m179) {
        var markerCol179 = vis164(m179[1], cur162.col162);
        var marks179 = st162.nest175.marks179 || marks162;
        for (var i179 = 0; i179 < marks179.length; i179++) {
          if (marks179[i179][0] === 'l' && markerCol179 >= marks179[i179][1]
            && markerCol179 < marks179[i179][2]) return false;
        }
      }
    }
    var curMarks162 = cur162.marks162 || [];
    for (var i162 = 0; i162 < curMarks162.length; i162++) {
      if (curMarks162[i162][0] === 'l' && curMarks162[i162][1] < st162.col162) return true; /* loop162 new item */
      if (curMarks162[i162][0] === 'q' && curMarks162[i162][1] < st162.col162) {
        var matched162 = false;
        for (var j162 = 0; j162 < marks162.length; j162++) {
          if (marks162[j162][0] === 'q' && curMarks162[i162][1] >= marks162[j162][1]
            && curMarks162[i162][1] <= marks162[j162][1] + 3) matched162 = true;
        }
        if (!matched162) return true; /* loop162 path switch */
      }
    }
    if (!cur162.rest.trim()) return false;
    var base162 = st162.sig161.replace(/l/g, '');
    if (cur162.sig.replace(/l/g, '').indexOf(base162) !== 0) return true;
    if (cur162.sig === base162) {
      return st162.sig161.indexOf('l') >= 0 && col160(cur162) < st162.col162; /* loop162 visual column */
    }
    return cur162.col162 <= st162.col162; /* loop163: visual columns, not char offsets */
  };
  /* loop161: a checkbox is item content, not marker width:
     '- [ ] <span>' continues at column 2, not 6 (container159
     offset includes the checkbox for table rows, loop160). */
  var cbOff161 = function (line161, effOff161, off161) {
    var pre161 = line161.slice(0, effOff161);
    var m161 = pre161.match(/\[[ xX]\][ \t]+/g) || [];
    for (var i161 = 0; i161 < m161.length; i161++) off161 -= m161[i161].length;
    return off161;
  };
  /* loop193 test193 sib193: a same-line closed block tag
     ('  <div></div>'), a void block tag ('  <hr>') or a
     self-closing block tag ('  <div/>') between the exit line
     and the dedented/aligned close is an intervening closed
     construct like the same-line closed raw / closed fence /
     span / custom forms, which register/dispatch; it alone
     consumed carry186 and opened a PLAIN block (empty sig,
     col 0) that only a blank line ends, swallowing the
     sibling definition/mention (loop192 B4/B9 pin). With a
     carry present the line is a one-line region only: no
     plain block, carry kept, so the dedented/aligned close
     after it still reopens carrying ctx. No-carry
     standalone/plain same-line closed blocks, unclosed open
     tags, multi-line div/table and blank-line clear keep
     baseline. Balance is quote-aware and all-tag: nested
     balanced forms close, unbalanced / mismatched / partial
     forms keep baseline. */
  /* loop196 test196 sib196: markup declarations inside an
     intervening closed construct -- comment '<!-- </div> -->',
     PI '<?pi </div> ?>', CDATA '<![CDATA[</div>]]>', decl
     '<!DOCTYPE html>', same-line and multi-line, markers in
     quoted attribute values included -- are not markup; the
     construct is closed like the plain forms (loop193/194/
     195) which register/dispatch, while alone it consumed
     carry186 and opened a PLAIN block swallowing the sibling
     definition/mention (loop195 B12 pin). End markers align
     with the raw kinds (loop192). closed193 keeps its legacy
     scan and only adds a declaration-aware scan; multi194
     skips declarations across lines (fence line inside one
     is content, balance requires it ended). Unterminated
     declaration, blank inside, raw tag inside, mismatched/
     partial and no-carry standalone forms keep baseline. */
  /* loop208 test208 sib208: quoted literals and the
     internal subset inside a markup declaration in an
     intervening closed construct -- entry
     '<select> <!DOCTYPE x "a>b" </select>>' /
     '<option>a' / '</select>', ENTITY/ATTLIST/NOTATION
     and PUBLIC/SYSTEM quoted identifiers, the same
     literal on the inner type6 line, own-line and
     multi-line forms, and '<!DOCTYPE x [ <!ENTITY
     e "v"> </select> ]>'. A declaration's quoted
     literal is one unit and a DOCTYPE internal subset
     runs to its ']', so the '>' inside either does
     not end the declaration and the marker after it
     is declaration content, not a real close; decl196
     ended every '<!'+letter declaration at the first
     '>', so that marker counted as a real close, the
     construct was rejected / read explicit, the inner
     type6 line opened a PLAIN block, consumed
     carry186 and swallowed the sibling definition/
     mention, and a mention inside dispatched (loop207
     DOCTYPE quoted-'>' pin). decl196 now returns a
     scan state for '<!'+letter declarations and
     declFind208 walks it (quote, subset, prev-space,
     doctype, after-subset) in closed193/multi194/
     mid203, carrying the state across lines. A quote
     only opens a literal after whitespace (or an
     adjacent literal), so an apostrophe/quote inside
     a name, after '='/'(' or glued to the keyword
     keeps baseline; the subset only opens for
     DOCTYPE after whitespace and, once closed, only
     '>' ends the declaration (a ']' inside a subset
     literal or a conditional section ends it, HTML
     subset reading). Bogus-comment/PI quoted-'>',
     split keyword, unterminated construct, blank/
     fence inside and no-carry standalone/plain forms
     keep baseline; an unterminated literal/subset
     now swallows like an unterminated comment. */
  /* loop217 test217 sib217: a comment opener-overlapping
     '--!>' inside an intervening closed construct --
     entry '  <select> <!--!> </select> -->' /
     '  <option>a' / '  </select>' (div/span/unknown/
     custom/datalist/svg entries, inner type6 line,
     own-line and multi-line forms alike) -- ended the
     comment at the opener in this scan: loop215 fixed
     the region scans (the overlapping '--!>' is comment
     content, not a close), but decl196/declFind208
     searched the alternate end '--!>' from opener+2,
     where the overlapping '--!>' sits, so the marker
     inside the real comment counted as a real close,
     the construct was rejected / read explicit, the
     inner type6 line opened a PLAIN block, consumed
     carry186 and swallowed the sibling definition/
     mention, and a mention inside dispatched. decl196
     now flags the alternate end (d[4]) to start one
     char later on the opener line only (opener+3, like
     commentEnd215); declFind208 clears the flag after
     the first search, so continuation lines still
     search from 0 and a real '--!>' close on its own
     line, abrupt '<!-->' / '<!--->' and '<!---!>'
     (content '-') keep baseline. */
  var decl196 = function (text196, i196) { /* loop207 test207 sib207 loop208 test208 sib208 */
    if (text196.substr(i196, 4) === '<!--') return ['-->', 2, '--!>', null, 1]; /* loop207 test207 sib207 loop217 test217 sib217: '--!>' ends it too, but not overlapping the opener */
    if (text196.substr(i196, 9) === '<![CDATA[') return [']]>', 4];
    if (text196.substr(i196, 2) === '<?') return ['?>', 1];
    if (/^<![A-Za-z]/.test(text196.substr(i196, 3))) return ['>', 2, null, ['', 0, 0, /^<!DOCTYPE/i.test(text196.substr(i196, 9)) ? 1 : 0, 0]]; /* loop208 test208 sib208: declaration scan state [quote, subset, prev-space, doctype, after-subset] */
    if (text196.substr(i196, 2) === '<!') return ['>', 2]; /* loop207 test207 sib207: bogus comment, ends at first '>' */
    if (/^<\/[^A-Za-z>]/.test(text196.substr(i196, 3))) return ['>', 2]; /* loop207 test207 sib207: bogus comment ('</>' dropped, '</' at EOL is a split end tag) */
    return null;
  };
  var declFind208 = function (text208, from208, d208) { /* loop208 test208 sib208: earliest declaration end, quoted-literal/subset aware */
    if (d208[3]) {
      var st208 = d208[3];
      for (var i208 = from208; i208 < text208.length; i208++) {
        var c208 = text208.charAt(i208);
        if (st208[0]) { if (c208 === st208[0]) { st208[0] = ''; st208[2] = 1; } continue; }
        if (st208[1]) { if (c208 === ']') { st208[1] = 0; st208[4] = 1; st208[2] = 0; } continue; }
        if (c208 === '>') return [i208, 1];
        if (!st208[4] && st208[2] && (c208 === '"' || c208 === "'")) { st208[0] = c208; st208[2] = 0; continue; }
        if (!st208[4] && st208[3] && st208[2] && c208 === '[') { st208[1] = 1; st208[2] = 0; continue; }
        st208[2] = (c208 === ' ' || c208 === '\t') ? 1 : 0;
      }
      st208[2] = 1; /* loop208 test208 sib208: the line break is whitespace before a literal/subset on the next line */
      return null;
    }
    var at208 = text208.indexOf(d208[0], from208);
    var len208 = d208[0].length;
    if (d208[2]) {
      var at2_208 = text208.indexOf(d208[2], from208 + (d208[4] ? 1 : 0)); d208[4] = 0; /* loop217 test217 sib217: opener-line '--!>' search starts at opener+3, continuation lines from 0 */
      if (at2_208 >= 0 && (at208 < 0 || at2_208 < at208)) { at208 = at2_208; len208 = d208[2].length; }
    }
    return at208 < 0 ? null : [at208, len208];
  };
  /* loop197 test197 sib197: raw-text / RCDATA elements
     inside an intervening closed construct -- script/style/
     xmp/iframe/noembed/noframes, textarea/title, and pre
     (a raw kind in this codebase, loop192) -- hold text,
     not markup: '<div>' / '<script>var s="</div>";</script>'
     / '</div>', same-line and multi-line, plain raw content
     included. The construct is closed like the plain and
     declaration forms (loop193/194/195/196) which register/
     dispatch, while alone it consumed carry186 and opened
     a PLAIN block swallowing the sibling definition/mention
     (loop194 B8 / loop195 B13 / loop196 B2-B5 pin).
     closed193 keeps its legacy and declaration scans and
     only adds a raw-aware scan; multi194 skips raw content
     across lines (fence line inside one is content, balance
     requires the raw element ended). Unterminated raw,
     blank inside, split end tag, mismatched/partial and
     no-carry standalone forms keep baseline. */
  /* loop198 test198 sib198: non-optional elements an
     ancestor end tag implicitly closes inside an
     intervening closed construct -- '<div>' / '<span>x' /
     '</div>', same-line '<div><span>x</div>',
     '<details><summary>x</details>',
     '<figure><figcaption>x</figure>', b/a/section/custom
     likewise. HTML closes the inner element at the
     ancestor end tag, but the stack check only popped
     optional-end-tag elements (opt195: li/p/td/...), so
     the construct was rejected, consumed carry186 and
     opened a PLAIN block swallowing the sibling
     definition/mention (loop195 B1-B7 / loop196 B1 /
     loop197 B1 pin). Explicit-close and optional forms
     (loop193/194/195) register/dispatch. imp198 is the
     phrasing/flow set an ancestor end tag implicitly
     closes in body content (custom hyphenated names
     included); table/select/template/svg/math/noscript/
     unknown intermediates (special insertion modes /
     scripting-dependent / unrecognized), unterminated,
     blank inside, split tags, mismatched/partial and
     no-carry standalone/plain forms keep baseline. */
  /* loop200 test200 sib200: the remaining elements an
     ancestor end tag implicitly closes inside an
     intervening closed construct -- table family
     '<table>' / '<caption>x' / '</table>', special
     insertion '<div>' / '<table>x' / '</div>',
     select/svg/math/template, del/ins/datalist/
     object/marquee/applet/frameset, obsolete
     menuitem/keygen/bgsound/isindex/nextid/
     multicol/spacer/blink and unknown non-hyphen
     names. HTML pops every open descendant at an
     ancestor end tag, but imp198 only listed the
     phrasing/flow set, so the construct was
     rejected, consumed carry186 and opened a PLAIN
     block swallowing the sibling definition/mention
     (loop198 deferred special-insertion/unknown
     intermediates; loop199 B17-B21 pin). imp198 now
     completes to any element name except the
     tokenization-changing ones: raw kinds (pre/
     script/style/textarea/title/xmp/iframe/
     noembed/noframes -- raw197, never pushed by
     multi194 but pushed by the closed193 legacy
     scan), plaintext (rest is text) and noscript
     (scripting-dependent). Crossed/stray/mismatched,
     blank/fence inside, select-opener implicit
     option (type7 entry gate) and no-carry
     standalone/plain forms keep baseline. */
  /* loop201 test201 sib201: stray/crossed end tags
     inside an intervening closed construct --
     '<div>' / '</del>' / '</div>', crossed
     '<div>' / '<del><span>x</del></span>' /
     '</div>', duplicate inner close, extra outer
     close '<div></div></div>', void end tags
     '</br>'/'</hr>', listing crossed
     '<listing></div></listing>'. HTML ignores an
     end tag whose element is not open (never
     opened, void, or already implicitly closed by
     an ancestor end tag, loop198/200), and the
     explicit/bogus forms ('</>'/'</123>', crossed
     same-line, extra close multi-line) already
     register/dispatch, but the stack check
     rejected any end tag not in the stack, so the
     construct consumed carry186 and opened a PLAIN
     block swallowing the sibling definition/
     mention (loop200 B4/B15/B16 pin). A stray end
     tag is now ignored (not counted) in closed193
     and multi194 (split end tag included), gated
     to a type6 block entry tag (entry201, the
     HTML_TAGS list): phrasing/special entries
     (span/select/svg/unknown) already register at
     baseline and a trailing mention dispatches, so
     ignoring there could let a late balance
     consume a sibling. An ancestor end tag with a
     non-imp198 intermediate (noscript/plaintext/
     raw unterminated), mismatched (stack never
     empties), blank/fence inside, select-opener
     implicit option and no-carry standalone/plain
     forms keep baseline. */
  var entry201 = /^(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)$/; /* loop201 test201 sib201 */
  /* loop202 test202 sib202: noscript inside an
     intervening closed construct -- '<div>' /
     '<noscript>x' / '</div>', same-line
     '<div><noscript>x</div>', content marker
     '<noscript></div></noscript>' and crossed
     '<div><noscript>x</div></noscript></div>'.
     The explicit form ('<noscript>x</noscript>')
     and every other element an ancestor end tag
     implicitly closes (loop198/200) register/
     dispatch, but imp198 excluded noscript as
     scripting-dependent, so the construct was
     rejected, consumed carry186 and opened a
     PLAIN block swallowing the sibling
     definition/mention (loop201 B2-B4 pin).
     In body content an ancestor end tag pops
     noscript like any other open descendant;
     under the raw-text reading the content
     marker/crossed forms are balanced too
     (the inner close is text, the noscript
     close ends it, the outer close ends the
     construct), so no reading leaves the
     construct open. imp198 now excludes only
     the tokenization-changing names: raw kinds
     (raw197) and plaintext (rest is text).
     Unterminated raw/plaintext, blank/fence
     inside, select-opener implicit option and
     no-carry standalone/plain forms keep
     baseline. */
  /* loop209 test209 sib209: script-data double escape
     inside an intervening closed construct -- entry
     '<select> <script><!--<script></script> </select>
     </script>' / '<option>a' / '</select>', own-line,
     inner-line, multi-line and split-tag forms alike.
     In script data, '<!--' enters the escaped state and
     a nested '<script>' the double-escaped state, where
     '</script>' only returns to escaped: the marker
     after it is still script text and the final
     '</script>' is the real close. rawClose197 took the
     first '</script>' as the close, so the marker
     counted as a real close (or the inner line read
     explicit), the inner type6 line opened a PLAIN
     block, consumed carry186 and swallowed the sibling
     definition/mention, and a mention inside
     dispatched. rawClose197 now walks the script-data
     escape states for script only (data / escaped /
     double-escaped, dash and less-than substates, the
     double-escape start/end name buffer, appropriate
     end tag only from data/escaped), carrying the
     state across lines in multi194/mid203 with the
     line break fed as a character, so a split
     '<!--' / '<scr' / '--' does not escape and a split
     fake/real end tag keeps its meaning; a real close
     split at end of line still completes via tag199
     (quote carried in the state, '<' before '>' still
     rejects). '-->' leaves double escape to script
     data, a nested '<!-->' leaves escaped likewise,
     '<scriptx>'/'<script-foo>' never double-escape and
     '</scriptx>' never leaves it (so a construct whose
     only final close exits double escape is
     unterminated and swallows, like an unterminated
     comment). Other raw elements have no escape states
     and keep the legacy scan; no-escape nested script,
     explicit/no inner lines, blank/fence inside,
     unclosed/mismatched and no-carry standalone/plain
     forms keep baseline. */
  var imp198 = /^(?!(?:iframe|noembed|noframes|plaintext|pre|script|style|textarea|title|xmp)$)[a-z][a-z0-9-]*$/; /* loop202 test202 sib202 */
  var raw197 = /^(?:pre|script|style|textarea|title|xmp|iframe|noembed|noframes)$/;
  var rawClose197 = function (text197, from197, name197, st209) { /* loop209 test209 sib209: script escape state [state, name buffer, end-tag return state, split quote] */
    if (name197 !== 'script') {
      var re197 = new RegExp('</' + name197 + '(?=[\\s/>]|$)', 'gi');
      re197.lastIndex = from197;
      var m197 = re197.exec(text197);
      if (!m197) return -1;
      var quote197 = '';
      for (var j197 = m197.index + m197[0].length; j197 < text197.length; j197++) {
        var c197 = text197.charAt(j197);
        if (quote197) { if (c197 === quote197) quote197 = ''; }
        else if (c197 === '"' || c197 === "'") quote197 = c197;
        else if (c197 === '>') return j197 + 1;
        else if (c197 === '<') break;
      }
      return -2;
    }
    var st209s = st209 || [0, '', 0, '']; /* loop209 test209 sib209 */
    for (var i209 = from197; i209 <= text197.length; i209++) {
      var c209 = i209 < text197.length ? text197.charAt(i209) : '\n'; /* loop209 test209 sib209: the line break is a character */
      var again209 = true;
      while (again209) {
        again209 = false;
        var alpha209 = /[A-Za-z]/.test(c209);
        var delim209 = c209 === ' ' || c209 === '\t' || c209 === '\n' || c209 === '\f' || c209 === '\r' || c209 === '/' || c209 === '>';
        if (st209s[0] === 14) { /* loop209 test209 sib209: end-tag name from data/escaped */
          if (alpha209) { if (st209s[1].length < 7) st209s[1] += c209.toLowerCase(); }
          else if (delim209 && st209s[1] === 'script') {
            if (c209 === '>') return i209 + 1;
            var q209 = '';
            for (var j209 = i209 + 1; j209 < text197.length; j209++) {
              var d209 = text197.charAt(j209);
              if (q209) { if (d209 === q209) q209 = ''; }
              else if (d209 === '"' || d209 === "'") q209 = d209;
              else if (d209 === '>') return j209 + 1;
              else if (d209 === '<') return -3; /* loop209 test209 sib209: '<' before '>' in the real close */
            }
            st209s[3] = q209;
            return -2; /* loop209 test209 sib209: real close split at end of line */
          } else { st209s[0] = st209s[2]; again209 = true; }
        } else if (st209s[0] === 8 || st209s[0] === 13) { /* loop209 test209 sib209: double-escape start/end name */
          if (alpha209) { if (st209s[1].length < 7) st209s[1] += c209.toLowerCase(); }
          else if (delim209) st209s[0] = st209s[0] === 8 ? (st209s[1] === 'script' ? 9 : 4) : (st209s[1] === 'script' ? 4 : 9);
          else { st209s[0] = st209s[0] === 8 ? 4 : 9; again209 = true; }
        } else if (st209s[0] === 0) { if (c209 === '<') st209s[0] = 1; }
        else if (st209s[0] === 1) {
          if (c209 === '/') { st209s[0] = 14; st209s[1] = ''; st209s[2] = 0; }
          else if (c209 === '!') st209s[0] = 2;
          else { st209s[0] = 0; again209 = true; }
        } else if (st209s[0] === 2) { if (c209 === '-') st209s[0] = 3; else { st209s[0] = 0; again209 = true; } }
        else if (st209s[0] === 3) { if (c209 === '-') st209s[0] = 4; else { st209s[0] = 0; again209 = true; } }
        else if (st209s[0] === 4) { if (c209 === '-') st209s[0] = 5; else if (c209 === '<') st209s[0] = 7; }
        else if (st209s[0] === 5) { if (c209 === '-') st209s[0] = 6; else if (c209 === '<') st209s[0] = 7; else st209s[0] = 4; }
        else if (st209s[0] === 6) { if (c209 === '>') st209s[0] = 0; else if (c209 === '<') st209s[0] = 7; else if (c209 !== '-') st209s[0] = 4; }
        else if (st209s[0] === 7) {
          if (c209 === '/') { st209s[0] = 14; st209s[1] = ''; st209s[2] = 4; }
          else if (alpha209) { st209s[0] = 8; st209s[1] = ''; again209 = true; }
          else { st209s[0] = 4; again209 = true; }
        } else if (st209s[0] === 9) { if (c209 === '-') st209s[0] = 10; else if (c209 === '<') st209s[0] = 12; }
        else if (st209s[0] === 10) { if (c209 === '-') st209s[0] = 11; else if (c209 === '<') st209s[0] = 12; else st209s[0] = 9; }
        else if (st209s[0] === 11) { if (c209 === '>') st209s[0] = 0; else if (c209 === '<') st209s[0] = 12; else if (c209 !== '-') st209s[0] = 9; }
        else if (st209s[0] === 12) {
          if (c209 === '/') { st209s[0] = 13; st209s[1] = ''; }
          else { st209s[0] = 9; again209 = true; }
        }
      }
    }
    return -1;
  };
  /* loop210 test210 sib210: script-data double escape
     in the collector/main raw regions -- inline
     'x <script><!--<script></script> @Bot inner
     </script> @Other real' and the block form alike.
     loop209 fixed the intervening-construct proof
     surface only; the region scans (htmlRegions156
     collector, htmlRegions150 main; block and inline
     openers plus continuation lines) still took the
     first '</script>' as the close, so a mention in
     double-escaped script text dispatched and swallowed
     the real segment after the true close. The script
     region scanner walks the script-data escape states
     (data / escaped / double-escaped, dash and
     less-than substates, name buffer capped at 7),
     carrying the state across lines in the region
     state with the line break fed as a character, so a
     split '<!--' / '<scr' / '--' does not escape and a
     split fake/real end tag keeps its meaning. Before
     double escape is entered the legacy close is
     returned unchanged ('</script' substring, first
     '>' or end of line: scriptx/script-foo closes,
     quoted-'>' closes and opener-attribute fake closes
     keep baseline, the opener scan starting after the
     opener tag's '>' so attribute text never enters
     double escape); after it, only an appropriate end
     tag from data/escaped closes (quote-aware '>', a
     split close ends the region at end of line like
     legacy). '-->' leaves double escape to script
     data; '</scriptx>'/'</script-foo>' never leave it,
     so a region whose only final close exits double
     escape is unterminated and swallows. Other raw
     elements have no escape states and keep the legacy
     scan; no-escape nested script, comment/code-span/
     link-text forms and table-row/quote pins keep
     baseline. */
  var scriptRegion210 = function (text210, from210, st210) { /* loop210 test210 sib210: [state, name buffer, end-tag return state, unused, double-entered] */
    var tagStart210 = -1;
    for (var i210 = from210; i210 <= text210.length; i210++) {
      var c210 = i210 < text210.length ? text210.charAt(i210) : '\n'; /* loop210 test210 sib210: the line break is a character */
      var again210 = true;
      while (again210) {
        again210 = false;
        var delim210 = c210 === ' ' || c210 === '\t' || c210 === '\n' || c210 === '\f' || c210 === '\r' || c210 === '/' || c210 === '>';
        if (st210[0] === 14) { /* loop210 test210 sib210: end-tag name from data/escaped */
          if (/[A-Za-z]/.test(c210)) { if (st210[1].length < 7) st210[1] += c210.toLowerCase(); }
          else if (delim210 && st210[1] === 'script') {
            if (!st210[4]) { /* loop210 test210 sib210: legacy close before double escape */
              var gt210 = text210.indexOf('>', tagStart210 >= 0 ? tagStart210 : i210);
              return gt210 >= 0 ? gt210 + 1 : text210.length;
            }
            if (c210 === '>') return i210 + 1;
            var q210 = '';
            for (var j210 = i210 + 1; j210 < text210.length; j210++) {
              var d210 = text210.charAt(j210);
              if (q210) { if (d210 === q210) q210 = ''; }
              else if (d210 === '"' || d210 === "'") q210 = d210;
              else if (d210 === '>') return j210 + 1;
            }
            return text210.length; /* loop210 test210 sib210: split real close ends at end of line, legacy */
          } else {
            if (!st210[4] && tagStart210 >= 0
              && text210.slice(tagStart210, tagStart210 + 8).toLowerCase() === '</script') {
              var gt2_210 = text210.indexOf('>', tagStart210); /* loop210 test210 sib210: legacy scriptx/script-foo close */
              return gt2_210 >= 0 ? gt2_210 + 1 : text210.length;
            }
            st210[0] = st210[2]; again210 = true;
          }
        } else if (st210[0] === 8 || st210[0] === 13) { /* loop210 test210 sib210: double-escape start/end name */
          if (/[A-Za-z]/.test(c210)) { if (st210[1].length < 7) st210[1] += c210.toLowerCase(); }
          else if (delim210) {
            st210[0] = st210[0] === 8 ? (st210[1] === 'script' ? 9 : 4) : (st210[1] === 'script' ? 4 : 9);
            if (st210[0] === 9) st210[4] = 1; /* loop210 test210 sib210: double escape entered */
          } else { st210[0] = st210[0] === 8 ? 4 : 9; again210 = true; }
        } else if (st210[0] === 0) { if (c210 === '<') { st210[0] = 1; tagStart210 = i210; } }
        else if (st210[0] === 1) {
          if (c210 === '/') { st210[0] = 14; st210[1] = ''; st210[2] = 0; }
          else if (c210 === '!') st210[0] = 2;
          else { st210[0] = 0; again210 = true; }
        } else if (st210[0] === 2) { if (c210 === '-') st210[0] = 3; else { st210[0] = 0; again210 = true; } }
        else if (st210[0] === 3) { if (c210 === '-') st210[0] = 4; else { st210[0] = 0; again210 = true; } }
        else if (st210[0] === 4) { if (c210 === '-') st210[0] = 5; else if (c210 === '<') { st210[0] = 7; tagStart210 = i210; } }
        else if (st210[0] === 5) { if (c210 === '-') st210[0] = 6; else if (c210 === '<') { st210[0] = 7; tagStart210 = i210; } else st210[0] = 4; }
        else if (st210[0] === 6) { if (c210 === '>') st210[0] = 0; else if (c210 === '<') { st210[0] = 7; tagStart210 = i210; } else if (c210 !== '-') st210[0] = 4; }
        else if (st210[0] === 7) {
          if (c210 === '/') { st210[0] = 14; st210[1] = ''; st210[2] = 4; }
          else if (/[A-Za-z]/.test(c210)) { st210[0] = 8; st210[1] = ''; again210 = true; }
          else { st210[0] = 4; again210 = true; }
        } else if (st210[0] === 9) { if (c210 === '-') st210[0] = 10; else if (c210 === '<') st210[0] = 12; }
        else if (st210[0] === 10) { if (c210 === '-') st210[0] = 11; else if (c210 === '<') st210[0] = 12; else st210[0] = 9; }
        else if (st210[0] === 11) { if (c210 === '>') st210[0] = 0; else if (c210 === '<') st210[0] = 12; else if (c210 !== '-') st210[0] = 9; }
        else if (st210[0] === 12) {
          if (c210 === '/') { st210[0] = 13; st210[1] = ''; }
          else { st210[0] = 9; again210 = true; }
        }
      }
    }
    return -1;
  };
  var scriptOpen210 = function (text210, searchFrom210, opener210, st210) { /* loop210 test210 sib210: content starts after the opener tag */
    var quote210 = '';
    var content210 = -1; /* loop211 test211 sib211 */
    for (var i210 = opener210; i210 < text210.length; i210++) {
      var c210 = text210.charAt(i210);
      if (quote210) { if (c210 === quote210) quote210 = ''; }
      else if (c210 === '"' || c210 === "'") quote210 = c210;
      else if (c210 === '>') { content210 = i210 + 1; break; }
    }
    if (content210 < 0) { /* loop211 test211 sib211: no opener '>' on the line keeps legacy */
      if (!quote210) return -1; /* loop213 test213 sib213: split opener, quotes closed -- a quoted fake close is attribute text, region carries; only an unterminated quote keeps legacy */
      var legacy210 = text210.toLowerCase().indexOf('</script', searchFrom210);
      if (legacy210 >= 0) {
        var gt210 = text210.indexOf('>', legacy210);
        return gt210 >= 0 ? gt210 + 1 : text210.length;
      }
      return -1;
    }
    return scriptRegion210(text210, content210, st210);
  };
  /* loop211 test211 sib211: a fake close inside the
     raw opener tag -- '<script title="</script>">
     @Bot inner </script> @Other real', style/textarea/
     pre alike, block and inline, collector and main --
     is attribute text, not the element close: the
     region scans searched '</tag' from just after the
     tag name, so the quoted fake close ended the
     region, the mention in the real raw content
     dispatched and swallowed the real segment after
     the true close (loop210 B pin, registered). The
     close search now starts after the opener tag's
     quote-aware '>' (script via scriptOpen210 above),
     so quoted/unquoted fake closes and fake double
     escapes in attributes never close or escape. An
     opener with no '>' on the line (split opener,
     unterminated quote, no-gt form) keeps the legacy
     search, as do comment/CDATA/decl/PI closes and
     title/xmp/iframe inline (no raw region). */
  /* loop214 test214 sib214: a markup declaration whose
     quoted literal or DOCTYPE internal subset holds a
     '>' -- '<!DOCTYPE html "a>b"' / '> @Bot hi', the
     subset form '<!DOCTYPE html [ <!ENTITY x "v"> ]' /
     '> @Other real', ENTITY/ELEMENT alike, block and
     inline -- ended the region at that inner '>' (the
     close='>' search below took the first '>'), so a
     mention inside the literal/subset dispatched and
     the split '>' line read as blockquote and swallowed
     the sibling, while the same-line and no-quoted-'>'
     split forms dispatched. The opener now uses the
     loop208 declaration scan (decl196/declFind208: a
     quote opens a literal only after whitespace, the
     subset only for DOCTYPE after whitespace, so an
     apostrophe, a quote after '=' or glued to the
     keyword keeps baseline); no real end on the line
     carries the region, and the continuation lines
     below walk the same scan state. Comment/CDATA/PI
     closes, bogus non-letter forms and quote-opened
     declarations keep baseline. */
  /* loop215 test215 sib215: an incorrectly-closed
     comment -- 'x <!-- @Bot inner --!> @Other real',
     block/list/heading/footnote/link-text and multi-line
     forms alike -- never ended the region: HTML ends a
     comment at '--!>' and loop207 adopted that end in
     the intervening-construct scan (decl196 returns it
     as the alternate end), but the region scans below
     only searched '-->', so the region ran to a later
     '-->' or EOF, swallowing the sibling after '--!>'
     and suppressing a mention between '--!>' and a
     later '-->', while every '-->' analogue dispatched.
     The comment close search now takes the earliest of
     '-->' and '--!>' (opener here, continuation lines
     below); a '--!>' overlapping the opener ('<!--!>')
     is not a close, split '--!' / '-' + newline forms
     never close, and quote/table/indented/code-span
     carriers, script/style/CDATA/PI content and abrupt
     '<!-->' / '<!--->' keep baseline. */
  /* loop216 test216 sib216: a raw self-closing opener
     -- 'x <script/> @Bot inner </script> @Other real',
     style/textarea/pre, block/list/heading/footnote and
     split forms alike -- opened no raw region: HTML
     ignores the self-closing flag on non-void raw
     elements, so '<script/>' ('<script/ >', '<script/foo>',
     '<script/ class=x>' too) still runs raw text to
     '</script>', like '<script />' / '<script a=b/>'
     which already suppressed, but every raw-opener
     recognition below required whitespace, '>' or
     end-of-line after the tag name. The mention in the
     raw content dispatched and swallowed the real
     segment after the true close; the block form fell
     to the self-closing one-line branch and the split
     '<script/' + '>' form swallowed everything. '/'
     now joins the delimiter set at all six recognition
     sites (deep-list carry, collector/main block and
     inline, link-destination scan gate); the construct
     scans and HTML block/type7 regexes already admitted
     it. title/xmp/iframe inline, generic '<div/>' and
     scriptx/script-foo keep baseline. */
  /* loop218 test218 sib218: a bogus comment in the
     region scans -- 'x <! @Bot inner > @Other real',
     'x </ @Bot inner > @Other real', block/list/
     heading/footnote and multi-line forms alike --
     opened no region, so the mention inside
     dispatched and swallowed the real segment after
     the '>', while the comment/decl/PI/CDATA
     analogues suppressed and the intervening-
     construct scan has read both forms as bogus
     comments ending at the first '>' since loop207
     (decl196). HTML tokenizes '<!' not followed by
     '--', a declaration letter or '[CDATA[' and
     '</' followed by a non-letter as a bogus comment
     to the first '>' (quoted '>' included); '</>'
     is dropped outright and '</' at end of line is
     a split end tag, so neither opens. The six
     region recognition sites (deep-list carry,
     collector/main block and inline, link-destination
     scan gate) now admit both forms after the
     comment/CDATA/decl alternatives, close='>' with
     the search starting at opener+2 (a decl-letter
     scan in rawOpen211 derives its own state from
     there; CDATA keeps opener+4), and the existing
     close='>' continuation ends a multi-line bogus
     comment at the first '>' (decl196 returns no
     scan state for it). PI '?>' close, lowercase
     CDATA reading, quote/table/code-span/link-text
     carriers and title/xmp/iframe inline keep
     baseline. */
  /* loop219 test219 sib219: a raw/RCDATA element
     outside the CommonMark type-1 four -- 'x <title>
     @Bot inner </title> @Other real', xmp/iframe/
     noembed/noframes, block/list/heading/footnote
     and multi-line forms alike -- opened no region
     (or, for the type-6 three title/iframe/
     noframes, a block that ran to the blank line),
     so the mention inside dispatched and swallowed
     the real segment after the close, the block form
     swallowed that segment outright, and a sibling
     definition after any of the five never
     registered, while the script/style/textarea/pre
     analogues suppressed and dispatched. HTML
     tokenizes title as RCDATA like textarea and
     xmp/iframe/noembed/noframes as raw text like
     script/style, and the intervening-construct
     scan has carried exactly that set since loop197
     (raw197). The five names now join the six
     region recognition sites (deep-list carry,
     collector/main block and inline, link-
     destination scan gate), so the region list
     equals raw197; close='</name' rides the
     existing rawOpen211 quote-aware opener scan and
     continuation machinery (quoted fake close in
     the opener tag, split opener/close and the
     loop216 slash forms included). template/svg/
     math/noscript/plaintext/listing inline,
     titlex/title-foo, quote/table/code-span/
     link-text carriers and the construct-scan
     forms keep baseline. */
  /* loop220 test220 sib220: a template element --
     'x <template> @Bot inner </template> @Other
     real', block/list/heading/footnote/deep and
     multi-line forms alike -- opened no region, so
     the mention inside dispatched and swallowed the
     real segment after the close, and a sibling
     definition after it never registered, while the
     title/xmp/script analogues suppressed and
     dispatched (loop219 registered candidate).
     HTML template contents are inert: they live in
     a separate document fragment, are never
     rendered, and the self-closing slash is ignored
     like the raw names. template now joins the six
     region recognition sites (deep-list carry,
     collector/main block and inline, link-
     destination scan gate), close='</template'
     riding the existing rawOpen211 quote-aware
     opener scan and continuation machinery (quoted
     fake close in the opener tag, split opener/
     close and the loop216 slash forms included).
     Template content is parsed, not raw, so the
     same-line close scan in rawOpen211 is
     structure-aware: nested template depth, and a
     fake close inside a comment/decl/raw element
     or a quoted attribute within the template does
     not end the region (the construct entry form
     with a comment marker keeps registering its
     sibling definition). A nested template or
     comment/raw fake close spanning lines,
     svg/math/noscript/plaintext/listing inline,
     templatex/template-foo, quote/table/code-span/
     link-text carriers and the other construct-
     scan forms keep baseline. */
  var commentEnd215 = function (text215, from215, opener215) { /* loop215 test215 sib215: earliest comment end, '-->' or '--!>' */
    var at215 = text215.indexOf('-->', from215); /* loop215 test215 sib215 */
    var bang215 = text215.indexOf('--!>', Math.max(from215, opener215 + 3)); /* loop215 test215 sib215: opener-overlapping '--!>' is content */
    if (bang215 >= 0 && (at215 < 0 || bang215 < at215)) return bang215 + 4; /* loop215 test215 sib215 */
    return at215 >= 0 ? at215 + 3 : -1; /* loop215 test215 sib215 */
  };
  /* loop221 test221 sib221: a template region whose
     structure spans lines -- nested template
     'x <template> <template> a' / '</template> @Bot
     inner' / '</template> @Other real', a comment/
     decl/raw/attribute fake close on its own line,
     '</templatex>' on a continuation line, block/
     list/heading/footnote forms alike -- ended at
     the first '</template' on a continuation line:
     loop220 made the same-line close scan structure-
     aware, but the region state carried only the
     close string, so both continuation loops took
     the inner/fake close as the outer close, the
     mention still inside the inert template
     dispatched and swallowed the real segment after
     the true close, and a sibling definition after
     it never registered (loop220 registered
     candidate). templateScan221 now carries the
     structure state across lines in the region
     state (template depth, an open comment/decl/
     CDATA/PI/bogus scan, an open raw element incl.
     script escape state, a split tag with its open
     quote), the opener line included: a split
     opener tag completes on the next line, and a
     quoted fake close in it stays attribute text.
     A pending tag aborted by an unquoted
     '</template' before its '>', a malformed tag
     ('<' before '>': opener line keeps the loop220
     swallow, continuation lines the naive close),
     a split tag name / '<' at end of line,
     svg/math/noscript/plaintext/listing inline and
     quote/table/code-span/link-text carriers keep
     baseline. */
  var templateScan221 = function (text221, from221, st221) { /* loop221 test221 sib221 */
    var fresh221 = !!st221.fresh;
    st221.fresh = 0;
    var naive221 = function () {
      var at221 = text221.toLowerCase().indexOf('</template', from221);
      if (at221 < 0) return -1;
      var gt221 = text221.indexOf('>', at221 + 10);
      return gt221 >= 0 ? gt221 + 1 : text221.length;
    };
    var malformed221 = function () { st221.legacy = 1; return fresh221 ? -1 : naive221(); };
    if (st221.legacy) return naive221();
    var i221 = from221;
    var apply221 = function (tag221) { /* loop221 test221 sib221: region end, or -2 to keep scanning */
      if (tag221.rawClose) { st221.raw = null; st221.rawSt = null; return -2; }
      if (tag221.opener) return -2;
      if (tag221.isEnd) {
        if (tag221.name === 'template') { st221.depth -= 1; if (!st221.depth) return i221; }
        return -2;
      }
      if (tag221.name === 'template') { st221.depth += 1; return -2; }
      if (raw197.test(tag221.name)) {
        st221.raw = tag221.name;
        st221.rawSt = tag221.name === 'script' ? [0, '', 0, ''] : null;
      }
      return -2;
    };
    while (true) {
      if (st221.decl) {
        var f221 = declFind208(text221, i221, st221.decl);
        if (!f221) return -1;
        i221 = f221[0] + f221[1]; st221.decl = null; continue;
      }
      if (st221.tag) {
        var tag221 = st221.tag;
        var q221 = tag221.quote;
        var end221 = -1;
        var abort221 = -1;
        for (var j221 = i221; j221 < text221.length; j221++) {
          var c221 = text221.charAt(j221);
          if (q221) { if (c221 === q221) q221 = ''; continue; }
          if (c221 === '"' || c221 === "'") { q221 = c221; continue; }
          if (c221 === '>') { end221 = j221; break; }
          if (c221 === '<') {
            if (/^<\/template(?=[\s\/>]|$)/i.test(text221.slice(j221, j221 + 16))) abort221 = j221;
            break;
          }
        }
        if (abort221 >= 0) { st221.tag = null; st221.raw = null; st221.rawSt = null; i221 = abort221; continue; }
        if (end221 < 0) {
          if (j221 < text221.length) return malformed221();
          tag221.quote = q221; return -1;
        }
        st221.tag = null; i221 = end221 + 1;
        var done221 = apply221(tag221);
        if (done221 >= 0) return done221;
        continue;
      }
      if (st221.raw) {
        if (st221.raw === 'script') {
          var rc221 = rawClose197(text221, i221, 'script', st221.rawSt);
          if (rc221 >= 0) { i221 = rc221; st221.raw = null; st221.rawSt = null; continue; }
          if (rc221 === -2) { st221.tag = { name: 'script', isEnd: true, quote: st221.rawSt[3] || '', rawClose: 1 }; return -1; }
          if (rc221 === -1) return -1; /* loop221 test221 sib221: script content carries to the next line */
          return malformed221();
        }
        var re221 = new RegExp('</' + st221.raw + '(?=[\\s/>]|$)', 'gi');
        re221.lastIndex = i221;
        var m221 = re221.exec(text221);
        if (!m221) return -1;
        var rq221 = ''; var rend221 = -1; var rbad221 = false;
        for (var rj221 = m221.index + m221[0].length; rj221 < text221.length; rj221++) {
          var rc2_221 = text221.charAt(rj221);
          if (rq221) { if (rc2_221 === rq221) rq221 = ''; }
          else if (rc2_221 === '"' || rc2_221 === "'") rq221 = rc2_221;
          else if (rc2_221 === '>') { rend221 = rj221; break; }
          else if (rc2_221 === '<') { rbad221 = true; break; }
        }
        if (rbad221) return malformed221();
        if (rend221 < 0) { st221.tag = { name: st221.raw, isEnd: true, quote: rq221, rawClose: 1 }; return -1; }
        i221 = rend221 + 1; st221.raw = null; continue;
      }
      var lt221 = text221.indexOf('<', i221);
      if (lt221 < 0) return -1;
      var d221 = decl196(text221, lt221);
      if (d221) {
        var df221 = declFind208(text221, lt221 + d221[1], d221);
        if (!df221) { st221.decl = d221; return -1; }
        i221 = df221[0] + df221[1]; continue;
      }
      var tm221 = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(text221.slice(lt221, lt221 + 64));
      if (!tm221) { i221 = lt221 + 1; continue; }
      var name221 = tm221[2].toLowerCase();
      var tq221 = ''; var tend221 = -1; var tbad221 = false;
      for (var tj221 = lt221 + tm221[0].length; tj221 < text221.length; tj221++) {
        var tc221 = text221.charAt(tj221);
        if (tq221) { if (tc221 === tq221) tq221 = ''; }
        else if (tc221 === '"' || tc221 === "'") tq221 = tc221;
        else if (tc221 === '>') { tend221 = tj221; break; }
        else if (tc221 === '<') { tbad221 = true; break; }
      }
      if (tbad221) {
        if (tm221[1] && name221 === 'template') {
          st221.depth -= 1;
          if (!st221.depth) return text221.length;
          st221.legacy = 1; return -1;
        }
        return malformed221();
      }
      if (tend221 < 0) { st221.tag = { name: name221, isEnd: !!tm221[1], quote: tq221 }; return -1; }
      i221 = tend221 + 1;
      var tdone221 = apply221({ name: name221, isEnd: !!tm221[1] });
      if (tdone221 >= 0) return tdone221;
    }
  };
  var rawOpen211 = function (text211, searchFrom211, opener211, close211, tpl221) { /* loop211 test211 sib211 loop221 test221 sib221 */
    var from211 = searchFrom211;
    if (close211 === '-->') return commentEnd215(text211, searchFrom211, opener211); /* loop215 test215 sib215: comment opener, '--!>' ends it too */
    if (close211 === '>') { /* loop214 test214 sib214: declaration opener, quoted/subset '>' is content */
      var d214 = decl196(text211, opener211);
      if (d214 && d214[3]) {
        var f214 = declFind208(text211, opener211 + 2, d214);
        return f214 ? f214[0] + f214[1] : -1; /* loop214 test214 sib214: split declaration carries */
      }
    }
    if (close211.indexOf('</') === 0) {
      var quote211 = '';
      var gt211 = false; /* loop213 test213 sib213 */
      for (var i211 = opener211; i211 < text211.length; i211++) {
        var c211 = text211.charAt(i211);
        if (quote211) { if (c211 === quote211) quote211 = ''; }
        else if (c211 === '"' || c211 === "'") quote211 = c211;
        else if (c211 === '>') { from211 = i211 + 1; gt211 = true; break; } /* loop213 test213 sib213 */
      }
      if (!gt211 && !quote211 && close211 !== '</template') return -1; /* loop213 test213 sib213 loop221 test221 sib221: split template opener completes in templateScan221 state */
    }
    if (close211 === '</template') { /* loop221 test221 sib221: structure state carried across lines */
      var st221 = tpl221 || { depth: 1, fresh: 1 };
      if (gt211) return templateScan221(text211, from211, st221);
      if (!quote211) { st221.tag = { name: 'template', isEnd: false, quote: '', opener: 1 }; st221.fresh = 0; return -1; }
      var naiveAt221 = text211.toLowerCase().indexOf(close211, from211);
      if (naiveAt221 >= 0) { var naiveGt221 = text211.indexOf('>', naiveAt221); return naiveGt221 >= 0 ? naiveGt221 + 1 : text211.length; }
      st221.tag = { name: 'template', isEnd: false, quote: quote211, opener: 1 }; st221.fresh = 0; return -1;
    }
    var closeAt211 = text211.toLowerCase().indexOf(close211, from211);
    if (closeAt211 < 0) return -1;
    var end211 = closeAt211 + close211.length;
    if (close211.indexOf('</') === 0) {
      var gt211 = text211.indexOf('>', end211);
      end211 = gt211 >= 0 ? gt211 + 1 : text211.length;
    }
    return end211;
  };
  /* loop212 test212 sib212: a raw region whose opener or
     close tag splits across lines -- 'x <script' /
     '> @Bot inner </script> @Other real', the split-close
     form 'x <script> @Bot inner </script' / '> @Other
     real', style/pre/textarea/comment/CDATA/PI/decl
     alike -- put the tag's '>' (or raw content) at the
     start of the continuation line, and both line loops
     classified that line as a blockquote: lineSuppress
     swallowed the real mention after the close while the
     attr-before-'>' form dispatched (loop210/211 split
     pins, registered). A leading '>' on a raw continuation
     line whose opener was not itself in a quote, or the
     split close tag's '>' on the next line, is raw text,
     not a quote marker. Quote-opened raw, block (div)
     content, split comment/CDATA/PI closes ('--' / ']]' /
     '?' + newline + '>' never close), a blank line before
     the '>' and a quoted-'>' close attribute keep baseline. */
  /* loop213 test213 sib213: the quoted-'>' close attribute
     above, split -- '</script class="a>b"' / '> @Other
     real', a fake close inside the close tag's own
     attribute included, style/pre/textarea alike -- never
     carried, because any '>' after the close start counted
     even inside attribute quotes, so the '>' line read as
     blockquote and swallowed the sibling while the
     same-line form dispatched (loop212 B pin, registered;
     the split-opener quoted fake close in scriptOpen210 /
     rawOpen211 above is the same class). The carry scan is
     quote-aware over every close occurrence; a quote opens
     only as an attribute value after '=', so an apostrophe
     in an unquoted value keeps baseline. */
  var rawSplitClose212 = function (text212, end212, close212) { /* loop212 test212 sib212 loop213 test213 sib213 */
    if (!close212 || close212.indexOf('</') !== 0 || !(end212 > 0)) return false; /* loop213 test213 sib213: region end stops at the quoted '>', so end-of-line no longer proves the split */
    var low213 = text212.toLowerCase(); /* loop213 test213 sib213 */
    for (var at213 = low213.indexOf(close212); at213 >= 0 && at213 < end212; at213 = low213.indexOf(close212, at213 + 1)) { /* loop213 test213 sib213: only the occurrence that closed the region counts */
      var quote213 = ''; /* loop213 test213 sib213 */
      var prev213 = ''; /* loop213 test213 sib213: last non-space char, quote opens after '=' only */
      var gt213 = false; /* loop213 test213 sib213 */
      for (var i213 = at213 + close212.length; i213 < text212.length; i213++) { /* loop213 test213 sib213 */
        var c213 = text212.charAt(i213); /* loop213 test213 sib213 */
        if (quote213) { if (c213 === quote213) quote213 = ''; } /* loop213 test213 sib213 */
        else if ((c213 === '"' || c213 === "'") && prev213 === '=') quote213 = c213; /* loop213 test213 sib213 */
        else if (c213 === '>') { gt213 = true; break; } /* loop213 test213 sib213 */
        if (c213 !== ' ' && c213 !== '\t') prev213 = c213; /* loop213 test213 sib213 */
      }
      if (!gt213 && !quote213) return true; /* loop213 test213 sib213: an unterminated attribute quote keeps baseline */
    }
    return false; /* loop213 test213 sib213 */
  };
  var closed193 = function (eff193, strict206) { /* loop206 test206 sib206 */
    var m193 = /^[ \t]{0,3}<([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(eff193);
    if (!m193 || eff193.length > 8192) return false;
    var tag193 = m193[1].toLowerCase();
    var void193 = /^(?:area|base|basefont|br|col|embed|frame|hr|img|input|link|meta|param|source|track|wbr)$/;
    var opt195 = /^(?:html|head|body|p|li|dt|dd|rt|rp|optgroup|option|thead|tbody|tfoot|tr|td|th|colgroup)$/; /* loop195 test195 sib195 */
    var scan193 = function (mode193) { /* loop196 test196 sib196 loop197 test197 sib197 */
      var depth193 = 0;
      var opens193 = 0;
      var closes193 = 0;
      var stack195 = [];
      var bad195 = false;
      for (var i193 = eff193.indexOf('<'); i193 >= 0; i193 = eff193.indexOf('<', i193 + 1)) {
        if (mode193) { /* loop197 test197 sib197 */
          var d196 = decl196(eff193, i193);
          if (d196) {
            var f207 = declFind208(eff193, i193 + d196[1], d196); /* loop207 test207 sib207 loop208 test208 sib208 */
            if (!f207) return false;
            i193 = f207[0] + f207[1] - 1;
            continue;
          }
        }
        var tm193 = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(eff193.slice(i193, i193 + 64));
        if (!tm193) continue;
        var quote193 = '';
        var end193 = -1;
        for (var j193 = i193 + tm193[0].length; j193 < eff193.length; j193++) {
          var c193 = eff193.charAt(j193);
          if (quote193) { if (c193 === quote193) quote193 = ''; }
          else if (c193 === '"' || c193 === "'") quote193 = c193;
          else if (c193 === '>') { end193 = j193; break; }
          else if (c193 === '<') break;
        }
        if (end193 < 0) return false;
        var name193 = tm193[2].toLowerCase();
        if (mode193 > 1 && !tm193[1] && raw197.test(name193)) { /* loop197 test197 sib197 */
          var rc197 = rawClose197(eff193, end193 + 1, name193, name193 === 'script' ? [0, '', 0, ''] : null); /* loop209 test209 sib209 */
          if (rc197 < 0) return false;
          opens193 += 1; closes193 += 1;
          i193 = rc197 - 1;
          continue;
        }
        if (tm193[1]) {
          var at195 = stack195.lastIndexOf(name193); /* loop195 test195 sib195 */
          if (at195 < 0 && entry201.test(tag193)) { /* loop201 test201 sib201: stray/crossed end tag ignored, not counted */ }
          else {
            closes193 += 1;
            if (name193 === tag193) depth193 -= 1;
            if (at195 < 0 || !stack195.slice(at195 + 1).every(function (t195) { return opt195.test(t195) || imp198.test(t195); }) /* loop198 test198 sib198 */)
              bad195 = true;
            else stack195.length = at195;
          }
        } else if (!void193.test(name193) && eff193.charAt(end193 - 1) !== '/') {
          opens193 += 1;
          if (name193 === tag193) depth193 += 1;
          stack195.push(name193); /* loop195 test195 sib195 */
          if (stack195.length > 64) bad195 = true;
        }
        if (depth193 < 0) return false;
        i193 = end193;
      }
      return (depth193 === 0 && opens193 === closes193)
        || (!bad195 && opens193 > closes193 && stack195.length === 0); /* loop195 test195 sib195 */
    };
    return strict206 ? scan193(2) : scan193(0) || scan193(1) || scan193(2); /* loop196 test196 sib196 loop197 test197 sib197 loop206 test206 sib206: legacy + declaration scans kept, raw scan added; strict206 is declaration+raw only */
  };
  /* loop194 test194 sib194: a multi-line balanced block
     construct between the exit line and the dedented/aligned
     close ('  <div>' / '  </div>' / '  </div>', p/table/
     section/blockquote likewise, nested balanced and the
     open-line-plus-close-line form included) is an
     intervening closed construct like the same-line closed
     block (loop193), multi-line raw (loop192), closed fence
     and span/custom multi-line forms, which register/
     dispatch; it alone consumed carry186 and opened a PLAIN
     block (empty sig, col 0) that only a blank line ends,
     swallowing the sibling definition/mention (loop193
     B4-B10/B13 pin). With a carry present and a quote-aware
     tag-stack balance reached on a later line (no blank /
     fence / raw / comment line inside, bounded scan), the
     construct is one region ending after its balancing
     line and the carry is kept, so the dedented/aligned
     close after it still reopens carrying ctx. No-carry
     standalone/plain multi-line blocks, mismatched/partial
     forms, blank-line clear and never-balancing open tags
     keep baseline. */
  /* loop199 test199 sib199: tags split across lines
     inside an intervening closed construct -- open tag
     '<div' / 'class="y">' / '</div>', end tag '</div' /
     '>', inner '<span' continuation, quoted attribute
     value spanning lines, raw open/end tag split
     ('<script' / '>...</script' / '>'). The same
     construct on one line (loop193/194/195/196/197/198)
     registers/dispatches, but the stack scan rejected
     any tag with no '>' before end of line, consumed
     carry186 and opened a PLAIN block swallowing the
     sibling definition/mention (loop196 B6 / loop197
     B11 / loop198 B14/B15 pin). multi194 now carries an
     incomplete tag across lines (name, end-tag flag,
     open quote; raw end tag likewise), completing it
     quote-aware on a later line under the usual void/
     self-closing/raw/stack rules, and a fence line
     inside the split tag is tag content. A '<' outside
     quotes before the closing '>', blank line inside,
     unterminated tag/quote, mismatched/partial and
     no-carry standalone/plain forms keep baseline. */
  var multi194 = function (eff194, lines194, li194, stray205) { /* loop205 test205 sib205 */
    var entry194_201 = /^[ \t]{0,3}<([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(eff194); /* loop201 test201 sib201 */
    if (!entry194_201 || eff194.length > 8192) return -1;
    var stray201_194 = !!stray205 || entry201.test(entry194_201[1].toLowerCase()); /* loop201 test201 sib201 loop205 test205 sib205 */
    var void194 = /^(?:area|base|basefont|br|col|embed|frame|hr|img|input|link|meta|param|source|track|wbr)$/;
    var rawEnd194 = null; /* loop197 test197 sib197: open raw element name */
    var opt195 = /^(?:html|head|body|p|li|dt|dd|rt|rp|optgroup|option|thead|tbody|tfoot|tr|td|th|colgroup)$/; /* loop195 test195 sib195: see closed193 */
    var stack194 = [];
    var declEnd194 = null; /* loop196 test196 sib196: open declaration end marker */
    var tag199 = null; /* loop199 test199 sib199: split tag [name, isEnd, quote, rawClose] */
    var rawSplit199 = function (text199, from199, name199) { /* loop199 test199 sib199: open quote if the raw end tag is split at end of line, else null */
      var re199 = new RegExp('</' + name199 + '(?=[\\s/>]|$)', 'gi');
      re199.lastIndex = from199;
      var m199 = re199.exec(text199);
      if (!m199) return null;
      var q199 = '';
      for (var j199 = m199.index + m199[0].length; j199 < text199.length; j199++) {
        var c199 = text199.charAt(j199);
        if (q199) { if (c199 === q199) q199 = ''; }
        else if (c199 === '"' || c199 === "'") q199 = c199;
        else if (c199 === '>' || c199 === '<') return null;
      }
      return q199;
    };
    var scan194 = function (text194) {
      if (text194.length > 8192) return false;
      var i194 = 0;
      if (declEnd194) { /* loop196 test196 sib196 loop207 test207 sib207 */
        var f207 = declFind208(text194, 0, declEnd194); /* loop208 test208 sib208 */
        if (!f207) return true;
        i194 = f207[0] + f207[1];
        declEnd194 = null;
      }
      if (tag199) { /* loop199 test199 sib199: complete a split tag */
        var q199 = tag199[2];
        var e199 = -1;
        for (var j199 = i194; j199 < text194.length; j199++) {
          var c199 = text194.charAt(j199);
          if (q199) { if (c199 === q199) q199 = ''; }
          else if (c199 === '"' || c199 === "'") q199 = c199;
          else if (c199 === '>') { e199 = j199; break; }
          else if (c199 === '<') break;
        }
        if (e199 < 0) {
          if (j199 < text194.length) return false;
          tag199[2] = q199;
          return true;
        }
        var nm199 = tag199[0];
        var en199 = tag199[1];
        var rw199 = tag199[3];
        tag199 = null;
        i194 = e199 + 1;
        if (rw199) { /* raw end tag completed; scan the rest */ }
        else if (en199) {
          var at199 = stack194.lastIndexOf(nm199);
          if (at199 < 0 && stray201_194) { /* loop201 test201 sib201: stray/crossed split end tag ignored */ }
          else if (at199 < 0 || !stack194.slice(at199 + 1).every(function (t195) { return opt195.test(t195) || imp198.test(t195); }))
            return false;
          else stack194.length = at199;
        } else if (!void194.test(nm199) && text194.charAt(e199 - 1) !== '/') {
          if (raw197.test(nm199)) {
            var st199_209 = nm199 === 'script' ? [0, '', 0, ''] : null; /* loop209 test209 sib209 */
            var rc199 = rawClose197(text194, i194, nm199, st199_209); /* loop209 test209 sib209 */
            if (rc199 === -1) { rawEnd194 = [nm199, st199_209]; return true; } /* loop209 test209 sib209 */
            if (rc199 < 0) {
              if (rc199 === -3) return false; /* loop209 test209 sib209 */
              var rq199 = nm199 === 'script' ? st199_209[3] : rawSplit199(text194, i194, nm199); /* loop209 test209 sib209 */
              if (rq199 === null) return false;
              tag199 = [nm199, true, rq199, true];
              return true;
            }
            i194 = rc199;
          } else {
            stack194.push(nm199);
            if (stack194.length > 64) return false;
          }
        }
      }
      if (rawEnd194) { /* loop197 test197 sib197 loop209 test209 sib209: [name, script escape state] */
        var rc194 = rawClose197(text194, i194, rawEnd194[0], rawEnd194[1]); /* loop209 test209 sib209 */
        if (rc194 === -1) return true;
        if (rc194 < 0) { /* loop199 test199 sib199: raw end tag split at end of line */
          if (rc194 === -3) return false; /* loop209 test209 sib209 */
          var rq194_199 = rawEnd194[0] === 'script' ? rawEnd194[1][3] : rawSplit199(text194, i194, rawEnd194[0]); /* loop209 test209 sib209 */
          if (rq194_199 === null) return false;
          tag199 = [rawEnd194[0], true, rq194_199, true]; /* loop209 test209 sib209 */
          rawEnd194 = null;
          return true;
        }
        i194 = rc194;
        rawEnd194 = null;
      }
      for (i194 = text194.indexOf('<', i194); i194 >= 0; i194 = text194.indexOf('<', i194 + 1)) {
        var d196 = decl196(text194, i194); /* loop196 test196 sib196 */
        if (d196) {
          var f207 = declFind208(text194, i194 + d196[1], d196); /* loop207 test207 sib207 loop208 test208 sib208 */
          if (!f207) { declEnd194 = d196; return true; }
          i194 = f207[0] + f207[1] - 1;
          continue;
        }
        var tm194 = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(text194.slice(i194, i194 + 64));
        if (!tm194) continue;
        var quote194 = '';
        var end194 = -1;
        for (var j194 = i194 + tm194[0].length; j194 < text194.length; j194++) {
          var c194 = text194.charAt(j194);
          if (quote194) { if (c194 === quote194) quote194 = ''; }
          else if (c194 === '"' || c194 === "'") quote194 = c194;
          else if (c194 === '>') { end194 = j194; break; }
          else if (c194 === '<') break;
        }
        if (end194 < 0) { /* loop199 test199 sib199: tag split at end of line */
          if (j194 < text194.length) return false;
          tag199 = [tm194[2].toLowerCase(), !!tm194[1], quote194, false];
          return true;
        }
        var name194 = tm194[2].toLowerCase();
        if (!tm194[1] && raw197.test(name194)) { /* loop197 test197 sib197 */
          var st194_209 = name194 === 'script' ? [0, '', 0, ''] : null; /* loop209 test209 sib209 */
          var rc2_194 = rawClose197(text194, end194 + 1, name194, st194_209); /* loop209 test209 sib209 */
          if (rc2_194 === -1) { rawEnd194 = [name194, st194_209]; return true; } /* loop209 test209 sib209 */
          if (rc2_194 < 0) { /* loop199 test199 sib199: raw end tag split at end of line */
            if (rc2_194 === -3) return false; /* loop209 test209 sib209 */
            var rq2_199 = name194 === 'script' ? st194_209[3] : rawSplit199(text194, end194 + 1, name194); /* loop209 test209 sib209 */
            if (rq2_199 === null) return false;
            tag199 = [name194, true, rq2_199, true];
            return true;
          }
          i194 = rc2_194 - 1;
          continue;
        }
        if (tm194[1]) {
          var at195 = stack194.lastIndexOf(name194); /* loop195 test195 sib195 */
          if (at195 < 0 && stray201_194) { /* loop201 test201 sib201: stray/crossed end tag ignored */ }
          else if (at195 < 0 || !stack194.slice(at195 + 1).every(function (t195) { return opt195.test(t195) || imp198.test(t195); }) /* loop198 test198 sib198 */)
            return false;
          else stack194.length = at195;
        } else if (!void194.test(name194) && text194.charAt(end194 - 1) !== '/') {
          stack194.push(name194);
          if (stack194.length > 64) return false;
        }
        i194 = end194;
      }
      return true;
    };
    if (!scan194(eff194) || (!stack194.length && !rawEnd194 && !tag199)) return -1; /* loop197 test197 sib197 loop199 test199 sib199 */
    var chars194 = eff194.length;
    for (var k194 = li194 + 1; k194 < lines194.length && k194 <= li194 + 256; k194++) {
      var text194 = lines194[k194].text;
      chars194 += text194.length;
      if (chars194 > 65536) return -1;
      if (/^[ \t]*(?:>[ \t]*)*$/.test(text194) && !(tag199 && text194.indexOf('>') >= 0)) return -1; /* loop199 test199 sib199: a '>' continuation line completes the split tag, not a blank */
      var rest194 = text194;
      for (var p194 = 0; p194 < 32; p194++) {
        if (tag199 && /^[ \t]{0,3}>/.test(rest194) && !/^[ \t]{0,3}>[ \t]+[^<\s]/.test(rest194)) break; /* loop199 test199 sib199: leading '>' completes the split tag unless it is a quote marker before attribute continuation */
        var q194 = /^[ \t]{0,3}>[ \t]?/.exec(rest194);
        if (q194) { rest194 = rest194.slice(q194[0].length); continue; }
        var l194 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest194);
        if (l194) { rest194 = rest194.slice(l194[0].length); continue; }
        break;
      }
      if (!declEnd194 && !rawEnd194 && !tag199 && /^[ \t]{0,3}(?:```|~~~)/.test(rest194)) return -1; /* loop196 test196 sib196 loop197 test197 sib197 loop199 test199 sib199: fence line inside a declaration/raw/split tag is content */
      if (!scan194(rest194)) return -1;
      if (!stack194.length && !declEnd194 && !rawEnd194 && !tag199) return k194; /* loop196 test196 sib196 loop197 test197 sib197 loop199 test199 sib199 */
    }
    return -1;
  };
  /* loop203 test203 sib203: a type7-entry intervening
     closed construct -- '<select>' / '<option>a' /
     '</select>', datalist likewise, span/svg/unknown/
     custom/template/object/del entries and section/
     table/li/p/optgroup/... type6 inner lines alike --
     between the exit line and the dedented/aligned
     carrier close. The same construct on one line
     ('<select><option>a</select>'), with an explicit
     inner close ('<option>a</option>'), under a type6
     entry ('<div>' / '<option>a' / '</div>') or with a
     phrasing inner ('<select>' / '<span>x' /
     '</select>') registers/dispatches, but the type7
     paragraph-interruption gate (type7Gate159) kept
     the entry line paragraph text after the exit
     line, so the inner type6 line opened a PLAIN
     block, consumed carry186 and swallowed the
     sibling definition/mention (loop195 B20 / loop201
     B11-B12 / loop202 select+datalist pin). With a
     carry present, a tag-only type7 entry line whose
     construct multi194 proves closed and which
     carries an inner type6 open line that would
     itself consume the carry (not closed193, not
     multi194-balanced from that line, not void/
     self-closing, not inside an inner raw/declaration
     span) now opens the construct region like a type6
     entry, carry kept. No inner type6 line (mention
     inside '<span>' still dispatches), explicit/
     balanced/void inner lines, plaintext entry (rest
     is text), entry text / split entry, blank/fence
     inside, unclosed/mismatched and no-carry
     standalone/plain forms keep baseline. */
  /* loop204 test204 sib204: the loop203 construct with
     a non-tag-only type7 entry line -- entry text
     ('<select> x' / '<option>a' / '</select>') or a
     split entry tag ('<select' / 'class="y">' /
     '<option>a' / '</select>'), span/unknown/custom/
     noscript/xmp/noembed entries and section/li/p/...
     type6 inner lines alike. The tag-only form
     (loop203), the same construct on one line, with an
     explicit inner close, under a type6 entry
     ('<div> x' / '<div' split) or with a phrasing
     inner registers/dispatches, and mid203 already
     proves this construct closed with a
     carry-consuming type6 inner line, but the
     tag-alone HTML_TYPE7_RE test in front of the
     loop203 waiver kept the entry line paragraph
     text, so the inner type6 line opened a PLAIN
     block, consumed carry186 and swallowed the
     sibling definition/mention (loop203 entry-text /
     split-entry pin). The carry+mid203 proof now
     waives the tag-alone test as well as the
     paragraph-interruption gate, opening the
     construct region like a type6 entry, carry kept
     (collector + main, both copies). No inner type6
     line (mention inside still dispatches),
     explicit/balanced/void inner lines, plaintext/
     raw entry, stray inner, blank/fence inside,
     unclosed/mismatched and no-carry standalone/
     plain forms keep baseline. */
  /* loop205 test205 sib205: stray/crossed end tags
     inside the loop203/204 type7-entry construct --
     '<select>' / '</del>' / '<option>a' / '</select>',
     entry-text and split-entry forms, crossed
     '<del><span>x</del></span>', duplicate inner
     close, void end tags and split stray end tags
     alike. The explicit-inner and phrasing-inner
     forms, the same construct under a type6 entry
     (loop201) and the no-stray type7 form
     (loop203/204) register/dispatch, but multi194
     gated stray ignoring to a type6 entry tag
     (entry201), so the construct was rejected,
     the entry line stayed paragraph text, the
     inner type6 line opened a PLAIN block, consumed
     carry186 and swallowed the sibling definition/
     mention (loop203/204 stray pin). HTML ignores
     an end tag whose element is not open whatever
     the entry tag is; the loop201 gate only guarded
     the no-proof phrasing-entry forms, where a late
     balance could consume a sibling. multi194 now
     takes a stray205 flag set only on the mid203
     proof path (carry present, construct proved
     closed, inner type6 line would itself consume
     the carry): mid203 proves with it and the
     collector/main block branch re-derives the
     region end with it, carry kept. No inner type6
     line (mention inside still dispatches),
     explicit/balanced/void inner lines, plaintext/
     raw entry, blank/fence inside, unclosed/
     mismatched and no-carry standalone/plain forms
     keep baseline. */
  /* loop206 test206 sib206: declaration/raw content on
     the entry line holding the entry close marker --
     '<select> <!-- </select> -->' / '<?pi </select> ?>' /
     '<![CDATA[</select>]]>' / '<script>var s="</select>";</script>'
     then '<option>a' / '</select>' (div/span/unknown
     entries, style/title/textarea/pre/xmp/iframe/
     noembed/noframes raw, ancestor marker
     '<div> <span> <!-- </div> -->' alike), and the same
     marker on the inner type6 line ('<option> <!--
     </option> -->'). The plain-comment entry, the
     comment-marker inner line and the split-entry form
     register/dispatch, but closed193's legacy scan
     counted the marker inside declaration/raw content
     as a real close: on the entry line it beat the
     multi194-proved construct end and took the one-line
     region branch, so the inner type6 line opened a
     PLAIN block, consumed carry186 and swallowed the
     sibling definition (loop205 entry-marker pin); on
     the inner line it made mid203 read the implicit
     inner as explicit, so the construct never opened
     and a mention inside dispatched. A multi194-proved
     construct now wins over the same-line closed193
     branch (collector + main; the legacy scan still
     covers the no-balance forms), and mid203 reads the
     inner line with the strict declaration+raw scan
     only. No inner type6 line under a type7 entry
     (mention inside still dispatches), explicit/
     balanced inner lines, unterminated declaration/raw,
     blank/fence inside, unclosed/mismatched and
     no-carry standalone/plain forms keep baseline. */
  var mid203 = function (eff203, lines203, li203) {
    var em203 = /^[ \t]{0,3}<([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(eff203);
    if (!em203) return false;
    var entry203 = em203[1].toLowerCase();
    if (entry203 === 'plaintext' || entry201.test(entry203)) return false;
    var end203 = multi194(eff203, lines203, li203, true); /* loop205 test205 sib205 */
    if (end203 < 0) return false;
    var void203 = /^(?:area|base|basefont|br|col|embed|frame|hr|img|input|link|meta|param|source|track|wbr)$/;
    var declEnd203 = null;
    var rawEnd203 = null;
    for (var i209 = eff203.indexOf('<'); i209 >= 0; i209 = eff203.indexOf('<', i209 + 1)) { /* loop209 test209 sib209: entry-line raw/decl span state */
      var d209 = decl196(eff203, i209);
      if (d209) {
        var f209 = declFind208(eff203, i209 + d209[1], d209);
        if (!f209) break; /* loop209 test209 sib209: spanning decl keeps baseline inner reading */
        i209 = f209[0] + f209[1] - 1;
        continue;
      }
      var tm209 = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(eff203.slice(i209, i209 + 64));
      if (!tm209) continue;
      var q209 = '';
      var e209 = -1;
      for (var j209 = i209 + tm209[0].length; j209 < eff203.length; j209++) {
        var c209 = eff203.charAt(j209);
        if (q209) { if (c209 === q209) q209 = ''; }
        else if (c209 === '"' || c209 === "'") q209 = c209;
        else if (c209 === '>') { e209 = j209; break; }
        else if (c209 === '<') break;
      }
      var nm209 = tm209[2].toLowerCase();
      if (e209 < 0) {
        if (!tm209[1] && raw197.test(nm209)) rawEnd203 = [nm209, nm209 === 'script' ? [0, '', 0, ''] : null]; /* loop209 test209 sib209: split raw open tag on the entry line */
        break;
      }
      if (!tm209[1] && raw197.test(nm209)) {
        var st209 = nm209 === 'script' ? [0, '', 0, ''] : null;
        var rc209 = rawClose197(eff203, e209 + 1, nm209, st209);
        if (rc209 < 0) break; /* loop209 test209 sib209: spanning raw keeps baseline inner reading */
        i209 = rc209 - 1;
        continue;
      }
      i209 = e209;
    }
    for (var k203 = li203 + 1; k203 <= end203; k203++) {
      var rest203 = lines203[k203].text;
      for (var p203 = 0; p203 < 32; p203++) {
        var q203 = /^[ \t]{0,3}>[ \t]?/.exec(rest203);
        if (q203) { rest203 = rest203.slice(q203[0].length); continue; }
        var l203 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest203);
        if (l203) { rest203 = rest203.slice(l203[0].length); continue; }
        break;
      }
      if (declEnd203) {
        if (declFind208(rest203, 0, declEnd203)) declEnd203 = null; /* loop207 test207 sib207 loop208 test208 sib208 */
        continue;
      }
      if (rawEnd203) { /* loop209 test209 sib209: [name, script escape state] */
        if (rawClose197(rest203, 0, rawEnd203[0], rawEnd203[1]) >= 0) rawEnd203 = null; /* loop209 test209 sib209 */
        continue;
      }
      var d203 = decl196(rest203, rest203.search(/\S/));
      if (d203) {
        if (!declFind208(rest203, rest203.search(/\S/) + d203[1], d203)) declEnd203 = d203; /* loop207 test207 sib207 loop208 test208 sib208 */
        continue;
      }
      var rm203 = /^[ \t]{0,3}<(pre|script|style|textarea|title|xmp|iframe|noembed|noframes)(?=[\s\/>]|$)/i.exec(rest203);
      if (rm203 && rest203.charAt(rest203.length - 1) !== '/') {
        var gt203 = rest203.indexOf('>');
        var st203_209 = rm203[1].toLowerCase() === 'script' ? [0, '', 0, ''] : null; /* loop209 test209 sib209 */
        if (gt203 < 0 || rawClose197(rest203, gt203 + 1, rm203[1].toLowerCase(), st203_209) < 0) /* loop209 test209 sib209 */
          rawEnd203 = [rm203[1].toLowerCase(), st203_209]; /* loop209 test209 sib209 */
        continue;
      }
      var im203 = /^[ \t]{0,3}<([A-Za-z][A-Za-z0-9-]*)(?=[\s\/>]|$)/.exec(rest203);
      if (!im203) continue;
      var name203 = im203[1].toLowerCase();
      if (!entry201.test(name203) || void203.test(name203)) continue;
      var quote203 = '';
      var self203 = false;
      for (var j203 = im203[0].length; j203 < rest203.length; j203++) {
        var c203 = rest203.charAt(j203);
        if (quote203) { if (c203 === quote203) quote203 = ''; }
        else if (c203 === '"' || c203 === "'") quote203 = c203;
        else if (c203 === '>') { self203 = rest203.charAt(j203 - 1) === '/'; break; }
        else if (c203 === '<') break;
      }
      if (self203) continue;
      if (!closed193(rest203, true) && multi194(rest203, lines203, k203) < 0) return true; /* loop206 test206 sib206 */
    }
    return false;
  };
  if (/[@#＠＃<]/.test(src)) {
    var CAP153 = 4096;
    var escAt153 = function (pos) {
      var n = 0;
      while (pos - n - 1 >= 0 && src.charAt(pos - n - 1) === '\\') n += 1;
      return n % 2 === 1;
    };
    var skipWs153 = function (i, limit, qd) { /* loop154 qd: quote depth */
      var nl = 0;
      while (i < limit) {
        var c = src.charAt(i);
        if (c === ' ' || c === '\t') i += 1;
        else if (c === '\n' || c === '\r') {
          if (nl) return -1; /* blank line ends the construct */
          nl += 1;
          i += (c === '\r' && src.charAt(i + 1) === '\n') ? 2 : 1;
          /* loop154: a definition inside a blockquote continues
             on lines carrying the quote markers; consume up to
             qd of them so dest/title on following lines parse.
             A blank quote line still ends the construct: the
             next newline hits the nl guard above. */
          var qleft154 = qd || 0;
          while (qleft154 > 0) {
            var save154 = i;
            var sp154 = 0;
            while (src.charAt(i) === ' ' && sp154 < 4) { i += 1; sp154 += 1; }
            if (sp154 <= 3 && src.charAt(i) === '>') {
              i += 1;
              if (src.charAt(i) === ' ' || src.charAt(i) === '\t') i += 1;
              qleft154 -= 1;
            } else { i = save154; break; }
          }
        } else break;
      }
      return i;
    };
    var title153 = function (i, limit, qd) { /* loop154 */
      var q = src.charAt(i);
      var close = q === '(' ? ')' : q;
      i += 1;
      while (i < limit) {
        var c = src.charAt(i);
        if (c === '\\') { i += 2; continue; }
        if (q === '(' && c === '(') return -1;
        if (c === close) return i + 1;
        if (c === '\n' || c === '\r') {
          var j = skipWs153(i, limit, qd); /* loop154 */
          if (j < 0) return -1;
          i = j;
          continue;
        }
        i += 1;
      }
      return -1;
    };
    /* Destination + optional title. Inline mode starts after '('
       and must end at ')'; ref mode starts after the definition
       colon, requires a destination, and must end at EOL (the
       title may sit on the next line and span lines). */
    var destTitle153 = function (i, mode, qd, markers) { /* loop154 */
      var limit = Math.min(src.length, i + CAP153);
      i = skipWs153(i, limit, qd); /* loop154 */
      if (i < 0) return -1;
      var start = i;
      var hasDest = false;
      var hasTitle = false;
      var c = src.charAt(i);
      if (c === '"' || c === "'") {
        if (mode === 'ref') return -1;
        var te = title153(i, limit);
        if (te < 0) return -1;
        i = te;
        hasTitle = true;
      } else if (c === '<') {
        i += 1;
        var ok = false;
        while (i < limit) {
          var d = src.charAt(i);
          if (d === '\\') { i += 2; continue; }
          if (d === '\n' || d === '\r' || d === '<') return -1;
          if (d === '>') { ok = true; i += 1; break; }
          i += 1;
        }
        if (!ok) return -1;
        hasDest = true;
      } else {
        var depth = 0;
        while (i < limit) {
          var d2 = src.charAt(i);
          if (d2 === ' ' || d2 === '\t' || d2 === '\n' || d2 === '\r') break;
          if (d2 === '\\') { i += 2; continue; }
          if (d2 === '(') depth += 1;
          else if (d2 === ')') { if (depth === 0) break; depth -= 1; }
          i += 1;
        }
        if (depth !== 0) return -1;
        hasDest = i > start;
      }
      if (mode === 'ref') {
        if (!hasDest) return -1;
        var eol = i;
        var j = i;
        while (j < limit && (src.charAt(j) === ' ' || src.charAt(j) === '\t')) j += 1;
        if (j >= src.length) return eol;
        if (j === i && src.charAt(j) !== '\n' && src.charAt(j) !== '\r') return -1; /* title needs separating whitespace */
        var q = src.charAt(j);
        if (q === '"' || q === "'" || q === '(') {
          var te2 = title153(j, limit, qd); /* loop154 */
          if (te2 < 0) return -1;
          var k = te2;
          while (k < limit && (src.charAt(k) === ' ' || src.charAt(k) === '\t')) k += 1;
          return (k >= src.length || src.charAt(k) === '\n' || src.charAt(k) === '\r') ? k : -1;
        }
        /* Title alone on the next line, else the definition ends
           at the destination and the next line is prose. */
        if (src.charAt(j) === '\n' || src.charAt(j) === '\r') {
          /* loop154: next line may carry container markers
             (quote depth qd) or list content indent; indent
             past the container allowance is a code block,
             not a title (plain def keeps the <=3 rule). */
          var n = skipWs153(j, limit, qd);
          var seg154 = n >= 0 ? src.slice(j, n) : '';
          var tail154 = seg154.slice(seg154.lastIndexOf('>') + 1);
          var indentOk154 = seg154.indexOf('>') >= 0
            ? vis164(seg154.replace(/[\r\n]/g, '')) - vis164(seg154.slice(0, seg154.lastIndexOf('>') + 1).replace(/[\r\n]/g, '')) <= 3 /* loop164 */
            : vis164(seg154.replace(/[\r\n]/g, '')) <= 3 + 2 * (markers || 0); /* loop164 */
          var q2 = n >= 0 ? src.charAt(n) : '';
          if (n >= 0 && indentOk154 && (q2 === '"' || q2 === "'" || q2 === '(')) {
            var te3 = title153(n, limit, qd);
            if (te3 < 0) return -1;
            var k2 = te3;
            while (k2 < limit && (src.charAt(k2) === ' ' || src.charAt(k2) === '\t')) k2 += 1;
            return (k2 >= src.length || src.charAt(k2) === '\n' || src.charAt(k2) === '\r') ? k2 : -1;
          }
          return eol;
        }
        return -1;
      }
      var wsEnd = skipWs153(i, limit);
      if (wsEnd < 0) return -1;
      var hadWs = wsEnd > i;
      i = wsEnd;
      if (!hasTitle && hadWs && (src.charAt(i) === '"' || src.charAt(i) === "'" || src.charAt(i) === '(')) {
        var te4 = title153(i, limit);
        if (te4 < 0) return -1;
        var after = skipWs153(te4, limit);
        if (after < 0) return -1;
        i = after;
        hasTitle = true;
      }
      return src.charAt(i) === ')' ? i + 1 : -1;
    };
    var labelEnd153 = function (open) {
      var limit = Math.min(src.length, open + CAP153);
      var depth = 0;
      var i = open;
      while (i < limit) {
        var c = src.charAt(i);
        if (c === '\\') { i += 2; continue; }
        if (c === '`') {
          var n = 0;
          while (src.charAt(i + n) === '`') n += 1;
          var j = i + n;
          var jLimit = Math.min(limit, i + 1024);
          var found = -1;
          while (j < jLimit) {
            if (src.charAt(j) === '`') {
              var m = 0;
              while (src.charAt(j + m) === '`') m += 1;
              if (m === n) { found = j + m; break; }
              j += m;
            } else j += 1;
          }
          if (found > 0) {
            if (skipWs153(i, found) < 0 && /(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/.test(src.slice(i, found))) return -1;
            i = found;
          } else i += n;
          continue;
        }
        if (c === '\n' || c === '\r') {
          var k = skipWs153(i, limit);
          if (k < 0) return -1;
          i = k;
          continue;
        }
        if (c === '[') depth += 1;
        else if (c === ']') { depth -= 1; if (depth === 0) return i; }
        i += 1;
      }
      return -1;
    };
    var norm153 = function (s) { return foldName144(s.replace(/\s+/g, ' ').trim()); };
    var defs153 = Object.create(null);
    /* loop155: definition position awareness. A definition
       inside a fenced code block (or nested in an independent
       construct's title/label/alt) is code/inline text, not a
       definition — but it still registered, so a reference use
       outside the fence guarded its label/alt mention (over-
       suppression) and its alt <pre> never opened a raw region.
       Records carry their position; intervals carry the key
       they depend on (null = independent). Validity iterates
       to a fixpoint: dropping an invalid definition's
       intervals can expose a fence it was hiding, which can
       invalidate (or, when a hidden closer reappears,
       revalidate) later definitions. A definition nested only
       in intervals depending on its own key is self-supporting
       and keeps the baseline behaviour (pin); a mutual-support
       cycle resolves to the smallest key set. */
    var defRecords155 = [];
    var footLabels155 = [];
    /* loop154: a link reference definition inside a blockquote
       or list item is still a definition (CommonMark): the
       collector only matched it at column <=3, so its
       dest/title raw opener swallowed later mentions and
       uses of the reference guarded nothing. Container
       prefix = up to 8 quote/list markers (checkbox incl.). */
    /* loop158: label units allow escaped, balanced and
       code-span brackets — such a definition never
       registered and a use of it dispatched. loop159:
       the label may span lines (3+, balanced/code-span
       brackets across lines, two nesting levels); a blank
       line still ends it. */
    var refRe153 = /^((?:[ \t]{0,3}>[ \t]?|[ 	]{0,12}(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?){0,8})([ \t]{0,12})\[((?:(?:\\[^\n\r]|\[(?:\\[^\n\r]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|\[(?:(?:\\[^\n\r]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|[^\[\]\\`\n\r]|`|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n)))){0,999}\]|[^\[\]\\`\n\r]|`|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}\]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|[^\[\]\\`\n\r]|`)){1,999}(?:(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))(?:(?:\\[^\n\r]|\[(?:\\[^\n\r]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|\[(?:(?:\\[^\n\r]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|[^\[\]\\`\n\r]|`|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n)))){0,999}\]|[^\[\]\\`\n\r]|`|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}\]|(?:``(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}``|`(?:[^`\n\r]|(?:\r\n|\r|\n)(?![ \t]*(?:>[ \t]?)*[ \t]*(?:\r\n|\r|\n))){0,999}`)|[^\[\]\\`\n\r]|`)){0,999}){0,15})\]:/gm;
    var rm153;
    var refTries153 = 0;
    while ((rm153 = refRe153.exec(src)) !== null && refTries153 < 256) {
      refTries153 += 1;
      if (rm153[3].length > 1999) continue; /* loop158: label cap */
      var labelStart154 = rm153.index + rm153[1].length + rm153[2].length;
      /* loop154: >4 spaces before the label is an indented code
         block inside the container, not a definition. */
      var deep174 = deepDef174(rm153[1], src, rm153.index); /* loop174 */
      var pre154 = rm153[0].slice(0, rm153[1].length + rm153[2].length); /* loop164 */
      var trail154 = pre154.match(/[ \t]*$/)[0].length;
      if (pre154.indexOf('\t') >= 0) { /* loop165: a tab prefix registers exactly when its visual-space expansion would */
        var exp154 = expand165(pre154);
        var em154 = refPre165.exec(exp154);
        if (!em154 && rm153[1] && !deep174) continue; /* loop174: deep marker validated below */ /* loop172: markerless tab indent validated below */
        if (em154 && em154[1] && exp154.match(/ *$/)[0].length > 4) continue; /* loop172 */
      } else if (rm153[1] && /(?:[-+*]|\d{1,9}[.)])[ \t]/.test(rm153[1]) && vis164(pre154) - vis164(pre154.slice(0, pre154.length - trail154)) > 4) continue; /* loop164 loop173: quote-only prefix validated by aligned backscan */
      var align172def = 0; /* loop172: aligned item-continuation definition */
      var defCol173 = vis164(rm153[1] + rm153[2]); /* loop173: visual label column incl. quote prefix */
      if (!/(?:[-+*]|\d{1,9}[.)])[ \t]/.test(rm153[1]) && defCol173 - vis164(rm153[1]) > 3) { /* loop172 loop173: quote-only prefix too, visual indent */
        var end172 = rm153.index;
        var found172 = 0;
        for (var back172 = 0; back172 < 16 && end172 > 0 && !found172; back172++) {
          var lineEnd172 = end172;
          if (src.charAt(lineEnd172 - 1) === '\n' || src.charAt(lineEnd172 - 1) === '\r') {
            lineEnd172 -= 1;
            if (src.charAt(lineEnd172) === '\n' && src.charAt(lineEnd172 - 1) === '\r') lineEnd172 -= 1;
          }
          var ls172 = lineEnd172;
          while (ls172 > 0 && src.charAt(ls172 - 1) !== '\n' && src.charAt(ls172 - 1) !== '\r') ls172 -= 1;
          var prevLine172 = src.slice(ls172, lineEnd172);
          end172 = ls172;
          if (!prevLine172.trim()) continue;
          var pc172 = container159(prevLine172);
          if (pc172.sig.indexOf('l') >= 0) {
            /* loop173: compare against each list item's content
               column, not the deepest container column — a quote
               inside the item (llq) or before it (qll) hid the
               aligned definition. */
            for (var li173 = pc172.sig.length - 1; li173 >= 0; li173--) {
              if (pc172.sig.charAt(li173) !== 'l') continue;
              var rel173 = defCol173 - pc172.marks162[li173][2];
              if (rel173 >= 0 && rel173 < 4) { found172 = li173 + 1; break; }
            }
            if (!found172) { /* loop173: deepest-container form kept (lazy quote definition pin) */
              var relDeep173 = defCol173 - pc172.col162;
              if (relDeep173 >= 0 && relDeep173 < 4) found172 = pc172.sig.length;
            }
            break;
          }
          if (col160(pc172) < defCol173 - 3) break; /* dedent ends the item */
        }
        if (!found172) continue;
        align172def = found172;
      }
      if (deep174 && !deep174.ok) continue; /* loop174 */
      if (deep174) align172def += deep174.ctxLists; /* loop174 title allowance */
      if (rm153[3].charAt(0) === '^') { /* footnote, not a link definition */
        footLabels155.push([labelStart154 + 1, labelStart154 + 1 + rm153[3].length, null]); /* loop154: mention in footnote label */
        continue;
      }
      var qd154 = (rm153[1].match(/>/g) || []).length;
      var markers154 = qd154 + (rm153[1].match(/(?:[-+*]|\d{1,9}[.)])[ \t]/g) || []).length; markers154 += align172def; /* loop172: title indent allowance */
      var colonEnd153 = rm153.index + rm153[0].length;
      var defEnd153 = destTitle153(colonEnd153, 'ref', qd154, markers154);
      if (defEnd153 < 0) continue;
      var defLabel154 = qd154 > 0
        ? rm153[3].replace(/(?:\r\n|\r|\n)(?:[ \t]{0,3}>[ \t]?)+/g, '\n')
        : rm153[3];
      var defKey153 = norm153(defLabel154);
      defRecords155.push({
        key: defKey153, pos: labelStart154,
        syn: [colonEnd153, defEnd153, defKey153],
        /* loop154: a mention inside the definition label itself
           dispatched and swallowed the rest as its task. */
        lab: [labelStart154 + 1, labelStart154 + 1 + rm153[3].length, defKey153],
      });
      if (defKey153) defs153[defKey153] = true;
    }
    var merge153 = function (list) {
      list.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var last = out[out.length - 1];
        if (last && list[i][0] < last[1]) { if (list[i][1] > last[1]) last[1] = list[i][1]; } /* loop157: touching intervals stay separate so a tag starting where link syntax ends is its own interval */
        else out.push([list[i][0], list[i][1]]);
      }
      return out;
    };
    /* loop157: valid inline HTML tag intervals (CommonMark
       open/closing tag shape, no blank line inside, bounded
       4096 chars). A mention inside an attribute value is
       markup, not a dispatch — it dispatched and swallowed
       the real segment after the tag; a definition or fence
       run inside an attribute likewise registered/toggled.
       Escaped, invalid or unclosed tag text stays literal
       (pinned). Tags starting inside a fence/HTML region/
       code span/link syntax or label are dropped in the
       fixpoint below, so a tag spanning such a close guards
       nothing after it. */
    var rawTags157 = [];
    {
      var tagWs157 = function (i, limit) {
        var breaks157 = 0;
        while (i < limit) {
          var c157 = src.charAt(i);
          if (c157 === ' ' || c157 === '\t' || c157 === '\f' || c157 === '\v') i += 1; /* loop158: CM whitespace */
          else if (c157 === '\n' || c157 === '\r') {
            breaks157 += 1;
            if (breaks157 > 1) return -1; /* blank line ends the tag */
            i += (c157 === '\r' && src.charAt(i + 1) === '\n') ? 2 : 1;
          } else break;
        }
        return i;
      };
      var tagEnd157 = function (pos) {
        var limit = Math.min(src.length, pos + CAP153);
        var i = pos + 1;
        var closing157 = src.charAt(i) === '/';
        if (closing157) i += 1;
        if (!/[A-Za-z]/.test(src.charAt(i))) return -1;
        i += 1;
        while (i < limit && /[A-Za-z0-9-]/.test(src.charAt(i))) i += 1;
        if (closing157) {
          i = tagWs157(i, limit);
          return i >= 0 && src.charAt(i) === '>' ? i + 1 : -1;
        }
        for (;;) {
          var wsFrom157 = i;
          i = tagWs157(i, limit);
          if (i < 0 || i >= limit) return -1;
          if (src.charAt(i) === '>') return i + 1;
          if (src.charAt(i) === '/' && src.charAt(i + 1) === '>') return i + 2;
          if (i === wsFrom157) return -1; /* attributes need separating whitespace */
          if (!/[A-Za-z_:]/.test(src.charAt(i))) return -1;
          i += 1;
          while (i < limit && /[A-Za-z0-9_.:-]/.test(src.charAt(i))) i += 1;
          var save157 = i;
          i = tagWs157(i, limit);
          if (i < 0) return -1;
          if (src.charAt(i) !== '=') { i = save157; continue; }
          i = tagWs157(i + 1, limit);
          if (i < 0 || i >= limit) return -1;
          var q157 = src.charAt(i);
          if (q157 === '"' || q157 === "'") {
            i += 1;
            var breaks157 = 0;
            while (i < limit && src.charAt(i) !== q157) {
              var vc157 = src.charAt(i);
              if (vc157 === '\n' || vc157 === '\r') {
                breaks157 += 1;
                if (breaks157 > 1) return -1;
                i += (vc157 === '\r' && src.charAt(i + 1) === '\n') ? 2 : 1;
                var j157 = i;
                while (src.charAt(j157) === ' ' || src.charAt(j157) === '\t' || src.charAt(j157) === '\f' || src.charAt(j157) === '\v') j157 += 1; /* loop158 */
                if (src.charAt(j157) === '\n' || src.charAt(j157) === '\r') return -1;
              } else {
                if (vc157 !== ' ' && vc157 !== '\t' && vc157 !== '\f' && vc157 !== '\v') breaks157 = 0; /* loop157: only consecutive breaks are a blank line */
                i += 1;
              }
            }
            if (i >= limit) return -1;
            i += 1;
          } else {
            var vFrom157 = i;
            while (i < limit && !/[ \t\f\v\r\n"'=<>`]/.test(src.charAt(i))) i += 1; /* loop158 */
            if (i === vFrom157) return -1;
          }
        }
      };
      var tagTries157 = 0;
      for (var tp157 = src.indexOf('<'); tp157 >= 0 && tagTries157 < 2048;
        tp157 = src.indexOf('<', tp157 + 1)) {
        tagTries157 += 1;
        if (escAt153(tp157)) continue;
        var te157 = tagEnd157(tp157);
        if (te157 > 0) {
          rawTags157.push([tp157, te157]);
          tp157 = te157 - 1;
        }
      }
    }
    var collect155 = function (defSet155, excluded155, tags157) {
      var syn155 = [];
      var lab155 = footLabels155.slice();
      for (var ri155 = 0; ri155 < defRecords155.length; ri155++) {
        var rec155 = defRecords155[ri155];
        if (excluded155[ri155]) continue;
        if (rec155.key && !defSet155[rec155.key]) continue;
        syn155.push(rec155.syn);
        lab155.push(rec155.lab);
      }
      for (var ti157 = 0; ti157 < (tags157 || []).length; ti157++) {
        syn155.push([tags157[ti157][0], tags157[ti157][1], '\u0000tag157']); /* loop157 */
      }
      var tries153 = 0;
      for (var p153 = src.indexOf('['); p153 >= 0 && tries153 < 1024; p153 = src.indexOf('[', p153 + 1)) {
        tries153 += 1;
        if (escAt153(p153)) continue;
        var close153 = labelEnd153(p153);
        if (close153 < 0) continue;
        var isImage153 = p153 > 0 && src.charAt(p153 - 1) === '!' && !escAt153(p153 - 1);
        var after153 = close153 + 1;
        var ac153 = src.charAt(after153);
        if (ac153 === '(') {
          var end153 = destTitle153(after153 + 1, 'inline');
          if (end153 < 0) continue;
          syn155.push([after153, end153, null]);
          lab155.push([p153 + 1, close153, null]);
          if (isImage153) syn155.push([p153 + 1, close153, null]);
        } else if (ac153 === '[') {
          var close2_153 = labelEnd153(after153);
          if (close2_153 < 0) continue;
          var refKey153 = norm153(src.slice(after153 + 1, close2_153) || src.slice(p153 + 1, close153));
          if (!refKey153 || !defSet155[refKey153]) continue;
          syn155.push([after153, close2_153 + 1, refKey153]);
          lab155.push([p153 + 1, close153, refKey153]);
          if (isImage153) syn155.push([p153 + 1, close153, refKey153]);
        } else {
          if (ac153 === ':') continue; /* a definition label itself */
          var shortKey153 = norm153(src.slice(p153 + 1, close153));
          if (!shortKey153 || !defSet155[shortKey153]) continue;
          lab155.push([p153 + 1, close153, shortKey153]);
          if (isImage153) syn155.push([p153 + 1, close153, shortKey153]);
        }
      }
      return { rawSyn: syn155, rawLab: lab155,
        syn: merge153(syn155.slice()), lab: merge153(lab155.slice()) };
    };
    var fenceIvs155 = function (syn155, lab155, extra155) { /* loop156 extra: html/span regions */
      var ivs155 = [];
      var open155 = null;
      for (var ei155 = 0; ei155 < events148.length; ei155++) {
        var ev155 = events148[ei155];
        if (!ev155.run) continue;
        var dem155 = fenceDemote148.has ? fenceDemote148.has(ev155.pos) : !!fenceDemote148[ev155.pos];
        if (!open155 && dem155) continue;
        if (inIntervals153(syn155, ev155.pos) || inIntervals153(lab155, ev155.pos)) continue;
        if (extra155 && inIntervals153(extra155, ev155.pos)) continue; /* loop156: fence run inside html/span is raw text */
        if (!open155 && ev155.run.deep169 && !fencePromote226.has(ev155.pos)) continue; /* loop169 loop226 test226 fence226: promoted deep opener opens */
        if (!open155) open155 = { ch: ev155.ch, len: ev155.len, start: ev155.pos, col169: ev155.run.col169 }; /* loop169 */
        else if (ev155.ch === open155.ch && ev155.len >= open155.len && !ev155.run.info && (!ev155.run.deep169 || ev155.run.col169 <= open155.col169 + 3)) { /* loop169 */
          ivs155.push([open155.start, ev155.pos + ev155.len]);
          open155 = null;
        }
      }
      if (open155) ivs155.push([open155.start, src.length]);
      return ivs155;
    };
    /* loop156: HTML/comment/code-span position awareness
       (REPORT155 registered residual). The collector ran
       before the line loop, so a definition inside a <pre>/
       comment/HTML block or a multi-line code span still
       registered and guarded uses outside (over-suppression,
       alt <pre> never opened), and a fence run inside such a
       region toggled the collector fence state and excluded
       a real definition after the close (under-suppression).
       Regions are recomputed inside the fixpoint from the
       current syntax/label intervals: openers inside link
       syntax (dest/title/alt), a fence, or (inline raw only)
       a code span open nothing, mirroring the line loop and
       its region-validity sweep; a block-start raw/block
       region still interrupts a paragraph span. Two rounds
       settle fence<->region hiding (fence inside <pre> vs
       <pre> inside a fence). Conservative divergences keep
       the baseline pin: inline raw in a table row (type-7
       after indented code joined in loop157). */
    var htmlIvs156 = [];
    var tableIvs158 = []; /* loop158: table-row intervals */
    var nonIntIvs168 = []; /* loop168: non-interrupting list lines */
    var spanIvs156 = [];
    var lines156 = [];
    var lineKey156 = [];
    {
      var ls156 = 0;
      for (;;) {
        var le156 = ls156;
        while (le156 < src.length && src[le156] !== '\n' && src[le156] !== '\r') le156 += 1;
        lines156.push({ start: ls156, text: src.slice(ls156, le156) });
        if (le156 >= src.length) break;
        ls156 = le156 + ((src[le156] === '\r' && src[le156 + 1] === '\n') ? 2 : 1);
      }
      var key156 = 0;
      var prevQ156 = 0;
    var prevParaKey167 = null; /* loop167 */
      for (var li156 = 0; li156 < lines156.length; li156++) {
        var lt156 = lines156[li156].text;
        var ltExp166 = expand165(lt156); /* loop166: leaf/marker classification is visual */
        var blank156 = !lt156.trim();
        var leaf156 = /^[ \t]{0,3}#{1,6}(?:\s|$)/.test(ltExp166)
          || (ltExp166.length <= 256 && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(ltExp166))
          || /^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(ltExp166);
        var qd156 = 0;
        var inner156 = false;
        var rest156 = ltExp166; /* loop166 */
        for (var k156 = 0; k156 < 32; k156++) {
          var q156 = /^[ \t]{0,3}>[ \t]?/.exec(rest156);
          if (q156) { qd156 += 1; rest156 = rest156.slice(q156[0].length); continue; }
          var l156 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest156); /* loop186 sib186 ordered checkbox */
          if (l156 && qd156 > 0) { inner156 = true; rest156 = rest156.slice(l156[0].length); continue; }
          break;
        }
        var list156 = /^[ \t]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t])/.test(ltExp166); /* loop166 */
        var curKey167 = container159(lt156); /* loop167 */
        var nonIntKey167 = nonInterrupt167(prevParaKey167, curKey167); /* loop167 */
        if (blank156 || leaf156) key156 += 1;
        else {
          if ((list156 || inner156) && !nonIntKey167) key156 += 1; /* loop167 */
          if (qd156 !== prevQ156 && !nonIntKey167) key156 += 1; /* loop167: lazy line keeps the quote paragraph key */
        }
        lineKey156.push(!blank156 && leaf156 ? 'leaf' + lines156[li156].start : 's' + key156);
        prevQ156 = qd156;
        if (blank156 || leaf156 || /^[ \t]{0,3}(?:```|~~~)/.test(ltExp166)) prevParaKey167 = null; /* loop167 */
        else if (!nonIntKey167) prevParaKey167 = curKey167.para /* loop167 */
          ? { para: true, sig: curKey167.sig, qd: curKey167.qd, off: curKey167.off, col162: curKey167.col162 }
          : null;
      }
    }
    var lineIndex156 = function (pos) {
      var lo156 = 0;
      var hi156 = lines156.length - 1;
      while (lo156 < hi156) {
        var mid156 = (lo156 + hi156 + 1) >> 1;
        if (lines156[mid156].start <= pos) lo156 = mid156; else hi156 = mid156 - 1;
      }
      return lo156;
    };
    var firstAfter156 = function (list, pos) {
      var lo156 = 0;
      var hi156 = list.length - 1;
      var cand156 = -1;
      while (lo156 <= hi156) {
        var mid156 = (lo156 + hi156) >> 1;
        if (list[mid156][0] > pos) { cand156 = mid156; hi156 = mid156 - 1; }
        else lo156 = mid156 + 1;
      }
      return cand156 >= 0 ? list[cand156] : null;
    };
    var spanRegions156 = function (syn155, lab155, fence156, html156, tags157) { /* loop157 tags */
      var pairs156 = [];
      var lastEnd156 = {};
      for (var ei156 = events148.length - 1; ei156 >= 0; ei156--) {
        var ev156 = events148[ei156];
        if (ev156.ch !== '`' || (ev156.run && (!ev156.run.deep169 || fencePromote226.has(ev156.pos)))) continue; /* loop169 loop226 test226 fence226: promoted opener is a fence, not a span candidate */
        /* loop157: a tick inside a tag attribute can close a
           span opened before the tag (code span precedence:
           the tag start is span text, so the tag then drops
           in the fixpoint), but never opens one itself. */
        if (tags157 && inIntervals153(tags157, ev156.pos)) {
          lastEnd156[ev156.len + ':' + lineKey156[lineIndex156(ev156.pos)]] = ev156.pos + ev156.len;
          continue;
        }
        if (inIntervals153(syn155, ev156.pos) || inIntervals153(lab155, ev156.pos)
          || inIntervals153(fence156, ev156.pos) || inIntervals153(html156, ev156.pos)) continue;
        var key156 = ev156.len + ':' + lineKey156[lineIndex156(ev156.pos)];
        var closeEnd156 = lastEnd156[key156];
        if (closeEnd156 !== undefined) {
          var fenceHit156 = firstAfter156(fence156, ev156.pos);
          var htmlHit156 = firstAfter156(html156, ev156.pos);
          if (!(fenceHit156 && fenceHit156[0] < closeEnd156)
            && !(htmlHit156 && htmlHit156[0] < closeEnd156 && htmlHit156[2] !== 'raw-inline')) {
            pairs156.push([ev156.pos, closeEnd156]);
          }
        }
        lastEnd156[key156] = ev156.pos + ev156.len;
      }
      return merge153(pairs156);
    };
    var HTML_TAGS156 = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
    var HTML_BLOCK_RE156 = new RegExp('^[ \t]{0,3}</?(?:' + HTML_TAGS156 + ')(?:[\\s/>]|$)', 'i');
    var HTML_TYPE7_RE156 = /^[ \t]{0,3}(?:<(?!(?:pre|script|style|textarea)(?:[ \t\f\v\/>]|$))[A-Za-z][A-Za-z0-9-]*(?:[ \t\f\v]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t\f\v]*=[ \t\f\v]*(?:[^ \t\f\v"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t\f\v]*\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t\f\v]*>)[ \t\f\v]*$/;
    var cellCount156 = function (line) {
      var s156 = line.trim();
      if (s156.charAt(0) === '|') s156 = s156.slice(1);
      if (s156.charAt(s156.length - 1) === '|' && s156.slice(-2) !== '\\|') s156 = s156.slice(0, -1);
      var cells156 = 1;
      for (var q156 = 0; q156 < s156.length; q156++) {
        if (s156.charAt(q156) === '\\') q156 += 1;
        else if (s156.charAt(q156) === '|') cells156 += 1;
      }
      return cells156;
    };
    var htmlRegions156 = function (syn155, lab155, fence156, span156) {
      var regions156 = [];
      var tableList158 = []; /* loop158 */
      var nonIntList168 = []; /* loop168 */
      var state156 = null; /* {kind:'raw',close,start,tag} | {kind:'block',start} */
      var rawGtCarry212_156 = false; /* loop212 test212 sib212: split close tag '>' on next line */
      var table156 = false;
        var tableDepth156 = -1; /* loop159: quote depth of the open table */
        var tableSig156 = ''; /* loop160 */
        var tableOff156 = 0; /* loop160 */
        var prevPara156 = null; /* loop159 */
        var prevCtx173_156 = null; /* loop173 */
        var carry186_156 = null; /* loop186 test186 sib186 */
      var prevKind156 = 'start';
      var fenceIdx170 = 0; /* loop170 */
      for (var li156 = 0; li156 < lines156.length; li156++) {
        var ls156 = lines156[li156].start;
        var line156 = lines156[li156].text;
        var blank156 = !line156.trim();
        while (fenceIdx170 < fence156.length && fence156[fenceIdx170][1] <= ls156) fenceIdx170 += 1; /* loop170 */
        var inFence170_156 = fenceIdx170 < fence156.length && fence156[fenceIdx170][0] < ls156 + line156.length; /* loop170: opener/content/closer line */
        if (inFence170_156) table156 = false; /* loop170: a fence interrupts a table, its content starts none */
        var lineExp166 = expand165(line156); /* loop166: leaf/marker classification is visual */
        var heading156 = /^[ \t]{0,3}#{1,6}(?:\s|$)/.test(lineExp166);
        var hr156 = lineExp166.length <= 256
          && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(lineExp166);
        var setext156 = /^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(lineExp166);
        var quote156 = /^[ \t]*>/.test(lineExp166)
          || /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+)+>/
            .test(lineExp166.slice(0, 256));
        var fenceLine156 = /^[ \t]{0,3}(?:```|~~~)/.test(lineExp166);
        var list156 = /^[ \t]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t])/.test(lineExp166);
        var col156 = 0;
        for (var ci156 = 0; ci156 < line156.length; ci156++) {
          var cc156 = line156.charAt(ci156);
          if (cc156 === ' ') col156 += 1;
          else if (cc156 === '\t') col156 += 4 - (col156 % 4);
          else break;
        }
        /* loop157: an indented code line is not a paragraph —
           the collector classified it 'para', so a type-7 tag
           after it never opened a block here while the main
           line loop already suppressed mentions inside it,
           and a definition in the block still registered.
           Mirror the main loop's indented-code prevKind set;
           indented paragraph continuation (prev 'para') and
           list content stay 'para' (pinned). */
        var rawGt156 = (rawGtCarry212_156 || (state156 && state156.kind === 'raw' && !state156.q212)) && /^[ \t]*>/.test(line156); /* loop212 test212 sib212 */
        rawGtCarry212_156 = false; /* loop212 test212 sib212 */
        var sib175_156 = sibling175(state156, line156); /* loop175: sibling item is not indented code */
        var raw222_156 = state156 && state156.kind === 'raw' ? 1 : 0; /* loop222 test222 sib222 */
        var fence223_156 = inFence170_156 ? (fence156[fenceIdx170][0] >= ls156 ? 2 : 1) : 0; /* loop223 test223 sib223: 2 opener line, 1 continuation/close line */
        var deep180_156 = merge180(prevCtx173_156, line156); /* loop180 */
        var indented156 = col156 >= 4 && !blank156 && !rawGt156 && !sib175_156 /* loop175 loop212 test212 sib212 */
          && !(deep180_156 && !deep180_156.tag180 && !state156 && (deep180_156.sib180 >= 0
            || (deep180_156.child180 && deep180_156.markerCol180 > prevCtx173_156.col162
              && (prevKind156 === 'hr' || prevKind156 === 'quote')))) /* loop180 */
          && (prevKind156 === 'start' || prevKind156 === 'blank'
            || prevKind156 === 'heading' || prevKind156 === 'hr'
            || prevKind156 === 'fence' || prevKind156 === 'quote'
            || prevKind156 === 'indented' || prevKind156 === 'html'
            || prevKind156 === 'table');
        var htmlLine156 = false;
        var tableLine156 = false;
        var cur159_156 = container159(line156); /* loop159 */
        /* loop187 test187 sib187: the exited-block carry
           survives intervening non-blank lines (heading /
           HR / marker item / closed raw / closed fence);
           only a blank line clears it (loop186 B23 pin),
           an open-tag line consumes it (B3/B4 pin). */
        if (carry186_156 && blank156)
          carry186_156 = null; /* loop187 sib187 */
        var inlineFrom156 = -1;
        if (state156 && state156.mid194 !== undefined && li156 > state156.mid194) {
          regions156.push([state156.start, ls156, 'block']); /* loop194 test194 sib194: balanced mid ends, carry kept */
          state156 = null;
        }
        if (state156 && state156.mid194 === undefined && (exit162(state156, cur159_156) || sib175_156 || fenceExit230(state156, line156, fence223_156))) /* loop175 loop230 test230 carrier230 */ { /* loop161 loop162 */
          regions156.push([state156.start, ls156, state156.kind === 'block' ? 'block' : state156.tag]);
          /* loop186 test186 sib186: a shallow item block
             ('2. <div>') exited by dedented content ('  x',
             col 2 < content col 3) left the following dedented
             closing line ('  </div>') to reopen a PLAIN block
             (empty sig, col 0) that only a blank line ends, so
             the sibling definition/mention was swallowed while
             the aligned close, blank-after-close and deep forms
             register/dispatch (loop185 B13). Remember the
             exited container ctx; a dedented closing-tag line
             reopens carrying it, so the sibling item exits.
             Standalone/plain close blocks (no carry) and
             dedented open-tag lines keep baseline. */
          /* loop188 test188 sib188: a marker/quote first exit
             line ('  - y' / '  > y', no dedented content line
             first) also carries: its content column is past
             the block's, so the loop186 !hasList/col160 gate
             never set the carry and the dedented close
             reopened plain (loop187 B7). The first container
             marker before the block content column is the
             exit witness; blank/open-tag/raw pins unchanged. */
          carry186_156 = state156.kind === 'block' && state156.sig161
            && state156.sig161.indexOf('l') >= 0
            && ((!cur159_156.hasList && col160(cur159_156) < state156.col162)
              || (cur159_156.marks162.length
                && cur159_156.marks162[0][1] < state156.col162))
            ? state156 : carry186_156; /* loop191 test191 sib191: a plain block opened by a gate-failing closing line must not overwrite the preserved carry */
          state156 = null;
        }
        if (state156 && state156.mid194 === undefined && state156.kind === 'block' && (blank156 || blank160(cur159_156, state156.qd160 || 0))) { /* loop160 */
          regions156.push([state156.start, ls156, 'block']);
          state156 = null;
        } else if (state156) {
          htmlLine156 = true;
          if (state156.kind === 'raw') {
            var end156 = -1; /* loop210 test210 sib210 */
            if (state156.close === '</script') { /* loop210 test210 sib210 */
              if (!state156.st210) state156.st210 = [0, '', 0, '', 0];
              end156 = scriptRegion210(line156, 0, state156.st210);
            } else if (state156.close === '</template') { /* loop221 test221 sib221: structure-aware continuation */
              if (!state156.tpl221) state156.tpl221 = { depth: 1 };
              end156 = templateScan221(line156, 0, state156.tpl221);
            } else if (state156.close === '-->') { /* loop215 test215 sib215: comment continuation, '--!>' ends it too */
              end156 = commentEnd215(line156, 0, -3); /* loop215 test215 sib215 */
            } else if (state156.close === '>') { /* loop214 test214 sib214: declaration continuation, quoted/subset '>' is content */
              if (!state156.decl214) { state156.decl214 = decl196(src, state156.start); if (state156.decl214) declFind208(src.slice(state156.start, ls156), 2, state156.decl214); } /* loop214 test214 sib214: opener-line scan state, derived once */
              var f214_156 = state156.decl214 && state156.decl214[3] ? declFind208(line156, 0, state156.decl214) : null; /* loop214 test214 sib214 */
              if (f214_156) end156 = f214_156[0] + f214_156[1]; /* loop214 test214 sib214 */
              else if (!state156.decl214 || !state156.decl214[3]) { var closeAt214_156 = line156.indexOf('>'); if (closeAt214_156 >= 0) end156 = closeAt214_156 + 1; } /* loop214 test214 sib214: non-declaration fallback keeps legacy */
            } else {
              var closeAt156 = line156.toLowerCase().indexOf(state156.close);
              if (closeAt156 >= 0) {
                end156 = closeAt156 + state156.close.length;
                if (state156.close.indexOf('</') === 0) {
                  var gt156 = line156.indexOf('>', end156);
                  end156 = gt156 >= 0 ? gt156 + 1 : line156.length;
                }
              }
            }
            if (end156 >= 0) {
              regions156.push([state156.start, ls156 + end156, state156.tag]);
              rawGtCarry212_156 = !state156.q212 && rawSplitClose212(line156, end156, state156.close); /* loop212 test212 sib212 */
              state156 = null;
              inlineFrom156 = end156;
            }
          }
        } else if (!blank156) {
          var effOff156 = 0;
          var hasList156 = false;
          for (var k156 = 0; k156 < 32; k156++) {
            var rest156 = line156.slice(effOff156);
            var q156 = /^[ \t]{0,3}>[ \t]?/.exec(rest156);
            if (q156) { effOff156 += q156[0].length; continue; }
            var l156 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest156); /* loop186 sib186 ordered checkbox */
            if (l156) { hasList156 = true; effOff156 += l156[0].length; continue; }
            break;
          }
          var effLine156 = line156.slice(effOff156);
          var effCol156 = vis164(line156.slice(0, effOff156)); /* loop164: tab stops continue from the prefix */
          var effBase156 = effCol156; /* loop164 */
          for (var cj156 = 0; cj156 < effLine156.length; cj156++) {
            var ec156 = effLine156.charAt(cj156);
            if (ec156 === ' ') effCol156 += 1;
            else if (ec156 === '\t') effCol156 += 4 - (effCol156 % 4);
            else break;
          }
          var indent156 = effLine156.length - effLine156.replace(/^[ \t]+/, '').length; /* loop164 */
          var opener156 = ls156 + effOff156 + indent156;
          var align172_156 = effIndent166(line156) >= 4 ? aligned173(prevCtx173_156, cur159_156) : -1; /* loop172 loop173 loop174: quote prefix too */
          var shallow176_156 = align172_156 < 0 && aligned173(prevCtx173_156, cur159_156) >= 0; /* loop176: shallow aligned block keeps item ctx */
          var anc177_156 = align172_156 < 0 && !shallow176_156 ? ancestor177(prevCtx173_156, cur159_156) : null; /* loop177: shallow ancestor-aligned block keeps ancestor ctx */
          var qblk234_156 = qblk234(prevCtx173_156, cur159_156, effLine156); /* loop234 test234 qblk234 */
          var qclose238_156 = qclose238(prevCtx173_156, cur159_156); /* loop238 test238 qclose238 */
          var ctx177_156 = align172_156 >= 0 || shallow176_156 ? prevCtx173_156 : blk225CloseCtx(prevCtx173_156, effLine156) || qblk234_156 || anc177_156; /* loop177 loop225 test225 blk225: dedented close of a marker-column opener records the item ctx, sibling exits */
          var nest174_156 = 0; /* loop174 */
          var nestMax175_156 = -1; /* loop175 */
          if (align172_156 >= 0) { effOff156 += indent156 - align172_156; effLine156 = line156.slice(effOff156); nest174_156 = nestMarker174(effLine156, prevCtx173_156); if (nest174_156) { nestMax175_156 = nestMax175(effLine156, prevCtx173_156.col162); /* loop175 */ if (!prevCtx173_156.qd) nestMax175_156 = Math.max(nestMax175_156, nestLine175(line156, prevCtx173_156)); /* loop231 test231 tab231: tab carrier marker column from the raw line, eff rebuild lost the tab width */ effOff156 += nest174_156; effLine156 = line156.slice(effOff156); } else if (/^[ \t]{0,3}<(?:[A-Za-z\/?!])/.test(effLine156)) nestMax175_156 = nestLine175(line156, prevCtx173_156); /* loop175 tab opener */ indent156 = effLine156.length - effLine156.replace(/^[ \t]+/, '').length; opener156 = ls156 + effOff156 + indent156; } /* loop172 loop174 */
          if (qblk234_156 && align172_156 < 0) { effOff156 += indent156; effLine156 = line156.slice(effOff156); indent156 = 0; opener156 = ls156 + effOff156; } /* loop234 test234 qblk234: marker-column opener eff line starts at the tag */
          if ((effCol156 - effBase156 < 4 || align172_156 >= 0 || qblk234_156) && (effIndent166(line156) < 4 || align172_156 >= 0 || qblk234_156) /* loop234 test234 qblk234 */ /* loop166 loop172 */ && !inIntervalsAfter157(syn155, opener156) /* loop164: relative indent */ /* loop157 */
            && !inIntervals153(fence156, opener156)) {
            var rawM156 = /^[ \t]{0,3}<(pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)(?:[\s\/>]|$)/i.exec(effLine156); /* loop216 test216 sib216: '/' after the raw name still opens */
            var commentM156 = !rawM156 && /^[ \t]{0,3}<!--/.test(effLine156);
            var cdataM156 = !rawM156 && !commentM156 && /^[ \t]{0,3}<!\[CDATA\[/.test(effLine156);
            var declM156 = !rawM156 && !commentM156 && !cdataM156 && /^[ \t]{0,3}(?:<!|<\/(?=[^A-Za-z>]))/.test(effLine156); /* loop218 test218 sib218: decl or bogus comment (comment/CDATA already excluded) */
            var piM156 = !rawM156 && !commentM156 && !cdataM156 && !declM156 && /^[ \t]{0,3}<\?/.test(effLine156);
            var blockM156 = !rawM156 && !commentM156 && !cdataM156 && !declM156 && !piM156 && !qclose238_156 /* loop238 test238 qclose238 */
              && HTML_BLOCK_RE156.test(effLine156);
            var type7M156 = !rawM156 && !commentM156 && !cdataM156 && !declM156 && !piM156 && !blockM156 && !qclose238_156 /* loop238 test238 qclose238 */
              && ((HTML_TYPE7_RE156.test(effLine156) && (nest174_156 ? true : align172_156 >= 0 ? (prevCtx173_156 && !prevCtx173_156.para173) /* loop174 new item */ : type7Gate159(prevPara156, cur159_156))) || (carry186_156 && mid203(effLine156, lines156, li156))); /* loop159 loop173 loop203 test203 sib203 loop204 test204 sib204 */
            if (rawM156 || commentM156 || cdataM156 || declM156 || piM156) {
              htmlLine156 = true;
              var close156 = rawM156 ? '</' + rawM156[1].toLowerCase()
                : commentM156 ? '-->' : cdataM156 ? ']]>' : declM156 ? '>' : '?>';
              var searchFrom156 = rawM156 ? rawM156[0].length
                : commentM156 ? indent156 + 2 : piM156 ? indent156 + 1 : declM156 ? indent156 + 2 : indent156 + 4; /* loop218 test218 sib218: bogus '>' may sit at opener+2 */
              var st210_156 = close156 === '</script' ? [0, '', 0, '', 0] : null; /* loop210 test210 sib210 */
              var tpl221_156 = close156 === '</template' ? { depth: 1, fresh: 1 } : null; /* loop221 test221 sib221 */
              var end156 = st210_156 ? scriptOpen210(effLine156, searchFrom156, indent156, st210_156) : -1; /* loop210 test210 sib210 */
              if (!st210_156) end156 = rawOpen211(effLine156, searchFrom156, indent156, close156, tpl221_156); /* loop211 test211 sib211 loop221 test221 sib221 */
              if (end156 >= 0) {
                regions156.push([opener156, ls156 + effOff156 + end156, 'raw-block']);
                rawGtCarry212_156 = !(quote156 && !rawGt156) && rawSplitClose212(effLine156, end156, close156); /* loop212 test212 sib212 */
                inlineFrom156 = effOff156 + end156;
              } else {
                /* loop192 test192 sib192: a multi-line raw
                   block that later closes ('  <!-- c' /
                   '  -->') is an intervening closed construct
                   like the same-line closed raw / closed
                   fence -- its opener must not clear the
                   carry, so the dedented/aligned close after
                   it still reopens carrying ctx. Blank-line
                   clear (incl. blank inside the raw) and
                   open-tag consume unchanged; a raw that
                   never closes still swallows the rest. */
                rawGtCarry212_156 = false; /* loop212 test212 sib212 */
                state156 = { kind: 'raw', tag: 'raw-block', close: close156, start: opener156, st210: st210_156, tpl221: tpl221_156, q212: quote156 && !rawGt156 }; /* loop210 test210 sib210 loop212 test212 sib212 loop221 test221 sib221 */
              }
            } else if (blockM156 || type7M156) {
              htmlLine156 = true;
              /* loop189 test189 sib189: the dedented closing
                 line may also drop quote depth (carrier inside
                 '> 2. <div>', close '  </div>' outside): the
                 qd equality gate left it to reopen plain and
                 swallow the sibling def/mention, while the
                 in-quote close and no-close forms register.
                 Shallower-or-equal qd reopens carrying ctx;
                 blank/open-tag/plain-close pins unchanged. */
              /* loop190 test190 sib190: the closing line may
                 sit exactly at the carrier content column
                 ('2. <div>' + '  - y' + '   </div>'): the
                 effCol < col162 gate left it to reopen plain
                 and swallow the sibling def/mention, while
                 the content-exit, no-exit and ind2/ind4 close
                 forms register. Aligned-or-shallower effCol
                 reopens carrying ctx; blank/open-tag/plain-
                 close/quote-sibling pins unchanged. */
              var close186_156 = carry186_156 && /^[ \t]{0,3}<\//.test(effLine156)
                && cur159_156.qd <= (carry186_156.qd160 || 0)
                && effCol156 <= carry186_156.col162 ? carry186_156 : null; /* loop190 sib190 */
              /* loop191 test191 sib191: a closing line that
                 fails the qd/effCol gate ('>   </div>' after a
                 non-quote carrier) does not consume the carry;
                 the dedented/aligned close after it still
                 reopens carrying ctx, as the reverse order and
                 same-qd pair already do. Open-tag consume,
                 blank clear and raw clear unchanged. */
              var mid194_156 = carry186_156 && !close186_156 ? multi194(effLine156, lines156, li156) : -1; /* loop194 test194 sib194 */
              if (mid194_156 < 0 && carry186_156 && !close186_156 && mid203(effLine156, lines156, li156))
                mid194_156 = multi194(effLine156, lines156, li156, true); /* loop205 test205 sib205 */
              if (carry186_156 && !close186_156 && mid194_156 < 0 && closed193(effLine156)) { /* loop206 test206 sib206 */
                /* loop193 test193 sib193: same-line closed /
                   void / self-closing block mid line is a
                   one-line region; carry kept (mirror). */
                regions156.push([ls156 + effOff156, ls156 + line156.length, 'block']);
              } else {
              if (mid194_156 < 0 && (close186_156 || !/^[ \t]{0,3}<\//.test(effLine156)))
                carry186_156 = null; /* loop191 sib191 loop194: balanced multi-line mid keeps carry */
              state156 = { kind: 'block', start: ls156 + effOff156, qd160: close186_156 ? close186_156.qd160 : ctx177_156 ? ctx177_156.qd : cur159_156.qd, sig161: close186_156 ? close186_156.sig161 : ctx177_156 ? ctx177_156.sig : cur159_156.sig, /* loop176 loop177 loop186 */ off161: cbOff161(line156, effOff156, cur159_156.off), marks162: close186_156 ? close186_156.marks162 : ctx177_156 ? (ctx177_156.marks173 || []) : cur159_156.marks162 /* loop174 */, col162: close186_156 ? close186_156.col162 : ctx177_156 ? ctx177_156.col162 : cur159_156.col162, /* loop176 loop177 loop186 */ nest175: close186_156 ? close186_156.nest175 : merge179(ctx177_156, cur159_156, nestMax175_156, prevCtx173_156, line156) /* loop179 */ }; /* loop160 loop161 loop162 loop172 */
              if (mid194_156 >= 0) state156.mid194 = mid194_156; /* loop194 test194 sib194 */
              }
            }
          }
        }
        if (htmlLine156) table156 = false;
        if (!htmlLine156 && !state156 && !inFence170_156) { /* loop170 */
          if (table156) { /* loop159: rows carry the table's quote depth */
            var rowRest166 = expand166(cur159_156.rest, cur159_156.col162); /* loop166: row leaf checks are visual */
            if (!blank156 && !cur159_156.hasList && cur159_156.qd === tableDepth156 && tableRow160(tableSig156, tableOff156, cur159_156) && cur159_156.rest.indexOf('|') >= 0 /* loop160 */
              && !/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~|>)/.test(rowRest166)
              && !/^[ \t]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t])/.test(rowRest166)
              && !(rowRest166.length <= 256 && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rowRest166))
              && !/^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(rowRest166)) tableLine156 = true;
            else table156 = false;
          }
          if (!table156 && !blank156 && line156.indexOf('|') >= 0
            && li156 + 1 < lines156.length) { /* loop159: header/delimiter inside quote/list containers */
            var hdr156 = cur159_156.rest;
            var delimC156 = container159(lines156[li156 + 1].text);
            var delim156 = delimC156.rest;
            var delimM156 = /^([ \t]*)\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/.exec(delim156);
            if (!cur159_156.code && (indent165(hdr156, cur159_156.col162) < 4 || aligned173(prevCtx173_156, cur159_156) >= 0) /* loop165 loop172 */
              && !/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~)/.test(hdr156)
              && delimC156.qd === cur159_156.qd && !delimC156.hasList && tableRow160(cur159_156.sig, cur159_156.col162, delimC156) /* loop163 */ /* loop160 */
              && hdr156.indexOf('|') >= 0 && delim156.indexOf('|') >= 0 && delimM156
              && indent165(delim156, delimC156.col162) <= Math.max(3, cur159_156.off + 3, aligned173(prevCtx173_156, cur159_156) >= 0 ? prevCtx173_156.col162 + 3 : 0) /* loop165 loop172 */
              && cellCount156(delim156) === cellCount156(hdr156)) {
              tableLine156 = true;
              table156 = true;
              var align172_t156 = indent165(hdr156, cur159_156.col162) >= 4 ? aligned173(prevCtx173_156, cur159_156) : -1; /* loop172 */
              tableDepth156 = align172_t156 >= 0 ? prevCtx173_156.qd : cur159_156.qd; /* loop159 loop172 */
              tableSig156 = align172_t156 >= 0 ? prevCtx173_156.sig : cur159_156.sig; /* loop160 loop172 */
              tableOff156 = align172_t156 >= 0 ? prevCtx173_156.col162 : cur159_156.col162; /* loop160 loop163 loop172 */
            }
          }
          if (!tableLine156 && !blank156 && inlineFrom156 < 0) inlineFrom156 = 0;
        }
        if (inlineFrom156 >= 0 && !blank156) {
          var tickPairs156 = [];
          var tickOpen156 = {};
          for (var ti156 = 0; ti156 < line156.length;) {
            if (line156.charAt(ti156) !== '`') { ti156 += 1; continue; }
            var tn156 = 0;
            while (line156.charAt(ti156 + tn156) === '`') tn156 += 1;
            if (tickOpen156[tn156] !== undefined) {
              tickPairs156.push([tickOpen156[tn156], ti156 + tn156]);
              delete tickOpen156[tn156];
            } else tickOpen156[tn156] = ti156;
            ti156 += tn156;
          }
          var inlineRe156 = /<(pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)(?:[\s\/>]|$)|<!--|<!\[CDATA\[|<\?|<![A-Za-z]|<!|<\/[^A-Za-z>]/gi; /* loop216 test216 sib216 loop218 test218 sib218: bogus comment opens too */
          var tickIdx156 = 0;
          var tagPos156 = inlineFrom156;
          var inTag156 = false;
          var tagQuote156 = '';
          var lineLower156 = null;
          inlineRe156.lastIndex = inlineFrom156;
          var im156;
          while ((im156 = inlineRe156.exec(line156)) !== null) {
            var at156 = im156.index;
            if (escAt153(ls156 + at156)) continue;
            while (tickIdx156 < tickPairs156.length && tickPairs156[tickIdx156][1] <= at156) tickIdx156 += 1;
            if (tickIdx156 < tickPairs156.length && at156 > tickPairs156[tickIdx156][0]
              && at156 < tickPairs156[tickIdx156][1]) continue;
            if (inIntervalsAfter157(syn155, ls156 + at156) /* loop157 */
              || inIntervals153(fence156, ls156 + at156)
              || inIntervals153(span156, ls156 + at156)) continue;
            for (var tg156 = tagPos156; tg156 < at156; tg156++) {
              var tc156 = line156.charAt(tg156);
              if (!inTag156 && tc156 === '<' && /[A-Za-z!/?]/.test(line156.charAt(tg156 + 1))) inTag156 = true;
              else if (inTag156 && tagQuote156 && tc156 === tagQuote156) tagQuote156 = '';
              else if (inTag156 && !tagQuote156 && (tc156 === '"' || tc156 === "'")) tagQuote156 = tc156;
              else if (inTag156 && !tagQuote156 && tc156 === '>') inTag156 = false;
            }
            tagPos156 = at156;
            if (inTag156) continue;
            var iClose156 = im156[1] ? '</' + im156[1].toLowerCase()
              : im156[0].indexOf('<!--') === 0 ? '-->'
              : im156[0].indexOf('<![CDATA[') === 0 ? ']]>'
              : im156[0].indexOf('<?') === 0 ? '?>' : '>';
            var iSearch156 = im156[1] ? at156 + im156[0].length
              : iClose156 === '-->' ? at156 + 2
              : iClose156 === '?>' ? at156 + 1 : iClose156 === '>' ? at156 + 2 : at156 + 4; /* loop218 test218 sib218 */
            var iSt210_156 = iClose156 === '</script' ? [0, '', 0, '', 0] : null; /* loop210 test210 sib210 */
            var tpl221i_156 = iClose156 === '</template' ? { depth: 1, fresh: 1 } : null; /* loop221 test221 sib221 */
            var iEnd156 = iSt210_156 ? scriptOpen210(line156, iSearch156, at156, iSt210_156) : -1; /* loop210 test210 sib210 */
            if (!iSt210_156) iEnd156 = rawOpen211(line156, iSearch156, at156, iClose156, tpl221i_156); /* loop211 test211 sib211 loop221 test221 sib221 */
            if (iEnd156 >= 0) {
              regions156.push([ls156 + at156, ls156 + iEnd156, 'raw-inline']);
              rawGtCarry212_156 = !(quote156 && !rawGt156) && rawSplitClose212(line156, iEnd156, iClose156); /* loop212 test212 sib212 */
              inlineRe156.lastIndex = iEnd156;
              tagPos156 = iEnd156; inTag156 = false; tagQuote156 = '';
            } else {
              rawGtCarry212_156 = false; /* loop212 test212 sib212 */
              state156 = { kind: 'raw', tag: 'raw-inline', close: iClose156, start: ls156 + at156, st210: iSt210_156, tpl221: tpl221i_156, q212: quote156 && !rawGt156 }; /* loop210 test210 sib210 loop212 test212 sib212 loop221 test221 sib221 */
              htmlLine156 = true;
              table156 = false;
              break;
            }
          }
        }
        if (tableLine156) tableList158.push([ls156, ls156 + line156.length]); /* loop158 */
        if (!inFence170_156 && nonInterrupt167(prevPara156, cur159_156) && !blank156 /* loop170 */ && !heading156 && !hr156 && !setext156 && !fenceLine156 && !indented156 && !htmlLine156 && !tableLine156) nonIntList168.push([ls156, ls156 + line156.length]); /* loop168: a definition on a non-interrupting list line is paragraph text */
        var para159_156 = (cur159_156.para || (prevPara156 && prevPara156.para && cur159_156.rest.trim() && (!cur159_156.sig || cur159_156.sig === prevPara156.sig || aligned159(prevPara156, cur159_156)))) && !blank156 && !heading156 && !hr156
          && !setext156 && !fenceLine156 && !indented156 && !htmlLine156 && !tableLine156 && !inFence170_156; /* loop159 loop170 */
        prevCtx173_156 = nextCtx173(prevCtx173_156, cur159_156, blank156, htmlLine156 || tableLine156 || inFence170_156, prevPara156, line156, raw222_156 || (state156 && state156.kind === 'raw' ? 2 : 0), fence223_156); /* loop180 loop222 test222 sib222 loop223 test223 sib223 */ /* loop173 */
        prevPara156 = !inFence170_156 && nonInterrupt167(prevPara156, cur159_156) && !blank156 /* loop170 */ && !heading156 && !hr156 && !setext156 && !fenceLine156 && !indented156 && !htmlLine156 && !tableLine156 /* loop167: paragraph carries across a non-interrupting list line */
          ? prevPara156
          : effPara159(prevPara156, cur159_156, para159_156); /* loop159 */
        prevKind156 = inFence170_156 ? 'fence' /* loop170 */ : blank156 ? 'blank' : heading156 ? 'heading'
          : (hr156 || setext156) ? 'hr' : fenceLine156 ? 'fence'
          : indented156 ? 'indented' /* loop157 */
          : htmlLine156 ? 'html' : tableLine156 ? 'table'
          : para159_156 ? 'para' /* loop159: container paragraph */
          : (quote156 && !rawGt156) ? 'quote' : list156 ? 'list' : 'para'; /* loop212 test212 sib212 */
      }
      if (state156) {
        regions156.push([state156.start, src.length,
          state156.kind === 'block' ? 'block' : state156.tag]);
      }
      regions156.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      tableIvs158 = tableList158; /* loop158 */
      nonIntIvs168 = nonIntList168; /* loop168 */
      return regions156;
    };
    var regions156 = function (syn155, lab155, tags157) { /* loop157 tags */
      var f0_156 = fenceIvs155(syn155, lab155, null);
      var s0_156 = spanRegions156(syn155, lab155, f0_156, [], tags157); /* loop157 */
      var h0_156 = htmlRegions156(syn155, lab155, f0_156, s0_156);
      var f1_156 = fenceIvs155(syn155, lab155, merge153(h0_156.concat(s0_156)));
      var s1_156 = spanRegions156(syn155, lab155, f1_156, h0_156, tags157); /* loop157 */
      var h1_156 = htmlRegions156(syn155, lab155, f1_156, s1_156);
      var f2_156 = fenceIvs155(syn155, lab155, merge153(h1_156.concat(s1_156)));
      htmlIvs156 = merge153(h1_156.slice());
      spanIvs156 = s1_156;
      return f2_156;
    };
    var stateSig155 = function (defSet155, excluded155, tags157) {
      var keys155 = Object.keys(defSet155).sort().join('\u0000');
      var ex155 = [];
      for (var xi155 = 0; xi155 < defRecords155.length; xi155++) {
        if (excluded155[xi155]) ex155.push(xi155);
      }
      var tg157 = (tags157 || []).map(function (t157) { return t157[0]; }).join(','); /* loop157 */
      return keys155 + '\u0001' + ex155.join(',') + '\u0002' + tg157;
    };
    var defSet155 = defs153;
    var excluded155 = {};
    var tags157 = rawTags157; /* loop157 */
    var seen155 = {};
    for (var iter155 = 0; iter155 < 8; iter155++) {
      seen155[stateSig155(defSet155, excluded155, tags157)] = { defSet: defSet155, excluded: excluded155, tags: tags157 }; /* loop157 */
      var got155 = collect155(defSet155, excluded155, tags157); /* loop157 */
      syntax153 = got155.syn;
      label153 = got155.lab;
      var fIvs155 = regions156(got155.syn, got155.lab, tags157); /* loop156; loop157 tags */
      var nextExcluded155 = {};
      var nextDefSet155 = Object.create(null);
      var allIvs155 = got155.rawSyn.concat(got155.rawLab);
      for (var rj155 = 0; rj155 < defRecords155.length; rj155++) {
        var recJ155 = defRecords155[rj155];
        var bad155 = inIntervals153(fIvs155, recJ155.pos)
          || inIntervals153(htmlIvs156, recJ155.pos) /* loop156 */
          || inIntervals153(tableIvs158, recJ155.pos) /* loop158: table-row definition */
          || inIntervals153(nonIntIvs168, recJ155.pos) /* loop168: definition on a non-interrupting list line */
          || inIntervals153(spanIvs156, recJ155.pos);
        if (!bad155) {
          for (var ii155 = 0; ii155 < allIvs155.length; ii155++) {
            var iv155 = allIvs155[ii155];
            if (iv155[2] !== recJ155.key && iv155[0] <= recJ155.pos && recJ155.pos < iv155[1]) {
              bad155 = true;
              break;
            }
          }
        }
        if (bad155) nextExcluded155[rj155] = true;
        else if (recJ155.key) nextDefSet155[recJ155.key] = true;
      }
      /* loop157: drop tags starting inside a fence/HTML
         region/code span or non-tag link syntax/label — the
         tag is code/alt/title text there and must not guard
         a mention after that construct closes. */
      var nonTagSyn157 = merge153(got155.rawSyn.filter(function (iv157) {
        return iv157[2] !== '\u0000tag157';
      }));
      var validTags157 = rawTags157.filter(function (tg157) {
        return !inIntervals153(fIvs155, tg157[0])
          && !inIntervals153(htmlIvs156, tg157[0])
          && !inIntervals153(spanIvs156, tg157[0])
          && !inIntervals153(nonTagSyn157, tg157[0])
          && !inIntervals153(got155.lab, tg157[0]);
      });
      var nextSig155 = stateSig155(nextDefSet155, nextExcluded155, validTags157);
      if (nextSig155 === stateSig155(defSet155, excluded155, tags157)) break;
      if (seen155[nextSig155]) {
        /* mutual-support cycle: smallest key set wins */
        var cyc155 = [seen155[nextSig155], { defSet: nextDefSet155, excluded: nextExcluded155, tags: validTags157 }]; /* loop157 */
        for (var sig155 in seen155) cyc155.push(seen155[sig155]);
        cyc155.sort(function (a, b) {
          return Object.keys(a.defSet).length - Object.keys(b.defSet).length;
        });
        var win155 = collect155(cyc155[0].defSet, cyc155[0].excluded, cyc155[0].tags); /* loop157 */
        syntax153 = win155.syn;
        label153 = win155.lab;
        regions156(win155.syn, win155.lab, cyc155[0].tags); /* loop156; loop157 tags */
        break;
      }
      defSet155 = nextDefSet155;
      excluded155 = nextExcluded155;
      tags157 = validTags157; /* loop157 */
      if (iter155 === 7) {
        var last155 = collect155(defSet155, excluded155, tags157); /* loop157 */
        syntax153 = last155.syn;
        label153 = last155.lab;
        regions156(last155.syn, last155.lab, tags157); /* loop156; loop157 tags */
      }
    }
    /* loop153: a construct that starts inside a fenced code block
       is code text, not a link — its interval must not guard a
       real opener or mention after the fence closes. Fence events
       inside a collected interval are title/label text, not
       toggles. Iterate: dropping an interval can expose a fence
       event it was hiding. */
    for (var pass153 = 0; pass153 < 3; pass153++) {
      var fenceIvs153 = [];
      var fenceOpen153 = null;
      for (var ei153 = 0; ei153 < events148.length; ei153++) {
        var ev153 = events148[ei153];
        if (!ev153.run) continue;
        var demoted153 = fenceDemote148.has ? fenceDemote148.has(ev153.pos) : !!fenceDemote148[ev153.pos];
        if (!fenceOpen153 && demoted153) continue;
        if (inSyntax153(ev153.pos) || inLabel153(ev153.pos)) continue;
        if (inIntervals153(htmlIvs156, ev153.pos) || inIntervals153(spanIvs156, ev153.pos)) continue; /* loop156 */
        if (!fenceOpen153 && ev153.run.deep169 && !fencePromote226.has(ev153.pos)) continue; /* loop169 loop226 test226 fence226: promoted deep opener opens */
        if (!fenceOpen153) fenceOpen153 = { ch: ev153.ch, len: ev153.len, start: ev153.pos, col169: ev153.run.col169 }; /* loop169 */
        else if (ev153.ch === fenceOpen153.ch && ev153.len >= fenceOpen153.len && !ev153.run.info && (!ev153.run.deep169 || ev153.run.col169 <= fenceOpen153.col169 + 3)) { /* loop169 */
          fenceIvs153.push([fenceOpen153.start, ev153.pos + ev153.len]);
          fenceOpen153 = null;
        }
      }
      if (fenceOpen153) fenceIvs153.push([fenceOpen153.start, src.length]);
      if (!fenceIvs153.length) break;
      var inFenceIv153 = function (pos) { return inIntervals153(fenceIvs153, pos); };
      var before153 = syntax153.length + label153.length;
      syntax153 = syntax153.filter(function (iv) { return !inFenceIv153(iv[0]); });
      label153 = label153.filter(function (iv) { return !inFenceIv153(iv[0]); });
      if (syntax153.length + label153.length === before153) break;
    }
  }
  let prevRefDef152 = false; /* loop152: ref-def title may sit on the next line */
  {
    /* loop150: line context v2. (a) CR-only is a line ending too
       (CommonMark normalizes \r\n and \r): a CR-only message cut
       no task at the next segment and a CR quote never ended.
       (b) HTML blocks (CommonMark types 1-6) and GFM tables are
       quoted content like blockquotes: a mention inside a pasted
       <pre>/<script>/comment/<div> block or a table row
       dispatched and swallowed the closing markup into its task.
       Type 7 (any other tag) joins in loop151 (complete tag
       alone, cannot interrupt a paragraph). A raw/comment region ends at its close
       token, so a mention after '</pre>'/'-->' on the same line
       still dispatches; a type-6 block ends at the blank line
       (dispatch after it needs the blank line, same discipline
       as quotes). A table needs a header row with pipes plus a
       delimiter row of the same cell count — a lone pipe line
       still dispatches. (c) Inline-span pairing gets a container
       barrier: the block key changes at a new list item, a quote
       depth change, and entering/leaving an HTML block or table,
       so a span opened in one container no longer pairs with a
       tick in the next and swallows its mention. Same-item
       continuation and same-depth quote lines keep pairing. */
    const lines150 = [];
    let ls150 = 0;
    for (;;) {
      let le150 = ls150;
      while (le150 < src.length && src[le150] !== '\n' && src[le150] !== '\r') le150 += 1;
      lines150.push({ start: ls150, text: src.slice(ls150, le150) });
      if (le150 >= src.length) break;
      ls150 = le150 + ((src[le150] === '\r' && src[le150 + 1] === '\n') ? 2 : 1);
    }
    const cellCount150 = (line) => {
      let s = line.trim();
      if (s.startsWith('|')) s = s.slice(1);
      if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
      let cells = 1;
      for (let q = 0; q < s.length; q++) {
        if (s[q] === '\\') q += 1;
        else if (s[q] === '|') cells += 1;
      }
      return cells;
    };
    const HTML_BLOCK_TAGS150 = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
    const HTML_BLOCK_RE150 = new RegExp('^[ \t]{0,3}</?(?:' + HTML_BLOCK_TAGS150 + ')(?:[\\s/>]|$)', 'i'); /* loop150 compiled once */
    const HTML_TYPE7_RE151 = /^[ \t]{0,3}(?:<(?!(?:pre|script|style|textarea)(?:[ \t\f\v\/>]|$))[A-Za-z][A-Za-z0-9-]*(?:[ \t\f\v]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t\f\v]*=[ \t\f\v]*(?:[^ \t\f\v"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t\f\v]*\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t\f\v]*>)[ \t\f\v]*$/; /* loop151: complete tag alone on the line */
    let quotePara149 = false;
    let prevKind149 = 'start';
    let block149 = 0;
    let prevQuoteDepth150 = 0;
    let prevHtml150 = false;
    let prevTable150 = false;
    let htmlState150 = null; /* {kind:'raw',close,regionStart} | {kind:'block',regionStart} */
    var carry186_150 = null; /* loop186 test186 sib186: exited-block ctx carry, loop-external */
    var rawGtCarry212_150 = false; /* loop212 test212 sib212: split close tag '>' on next line */
    let tableState150 = false;
    let tableDepth150 = -1; /* loop159 */
    let tableSig150 = ''; /* loop160 */
    let tableOff150 = 0; /* loop160 */
    let prevPara149 = null; /* loop159 */
    let prevCtx173_149 = null; /* loop173 */
    let fenceState150 = null; /* loop170: fence interval state, for html/table gating */
    var fenceIvs170 = []; /* loop170: fence intervals mirroring dispatch */
    {
      var open170 = null;
      for (var ei170 = 0; ei170 < events148.length; ei170++) {
        var ev170 = events148[ei170];
        if (!ev170.run) continue;
        if (!open170 && (fenceDemote148.has ? fenceDemote148.has(ev170.pos) : !!fenceDemote148[ev170.pos])) continue; /* loop170 */
        if (inSyntax153(ev170.pos) || inLabel153(ev170.pos)) continue; /* loop170 */
        if (typeof htmlIvs156 !== 'undefined' && inIntervals153(htmlIvs156, ev170.pos)) continue; /* loop170: fence run inside HTML is raw text */
        if (typeof spanIvs156 !== 'undefined' && inIntervals153(spanIvs156, ev170.pos)) continue; /* loop170 */
        if (!open170 && ev170.run.deep169 && !fencePromote226.has(ev170.pos)) continue; /* loop170 loop226 test226 fence226: promoted deep opener opens */
        if (!open170) open170 = { ch: ev170.ch, len: ev170.len, start: ev170.pos, col169: ev170.run.col169 }; /* loop170 */
        else if (ev170.ch === open170.ch && ev170.len >= open170.len && !ev170.run.info && (!ev170.run.deep169 || ev170.run.col169 <= open170.col169 + 3)) { /* loop170 */
          fenceIvs170.push([open170.start, ev170.pos + ev170.len]); open170 = null;
        }
      }
      if (open170) fenceIvs170.push([open170.start, src.length]); /* loop170 */
    }
    var fenceIdx170m = 0; /* loop170 */
    for (let li150 = 0; li150 < lines150.length; li150++) {
      const ls149 = lines150[li150].start;
      const line149 = lines150[li150].text;
      lineStarts149.push(ls149);
      const blank149 = !line149.trim();
      const expLine166 = expand165(line149); /* loop166: leaf/marker classification is visual */
      const heading149 = /^[ \t]{0,3}#{1,6}(?:\s|$)/.test(expLine166);
      const hr149 = expLine166.length <= 256
        && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(expLine166);
      const setext149 = /^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(expLine166);
      const quoteLine149 = /^[ \t]*>/.test(expLine166)
        || /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+)+>/
          .test(expLine166.slice(0, 256));
      const fenceLine149 = /^[ \t]{0,3}(?:```|~~~)/.test(expLine166);
      const listLine149 = /^[ \t]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t])/.test(expLine166);
      let col149 = 0;
      for (const c149 of line149) {
        if (c149 === ' ') col149 += 1;
        else if (c149 === '\t') col149 += 4 - (col149 % 4);
        else break;
      }
      /* container prefix: quote depth + inner list item */
      let quoteDepth150 = 0;
      let innerList150 = false;
      {
        let rest150 = expLine166; /* loop166 */
        for (let k150 = 0; k150 < 32; k150++) {
          const q150 = /^[ \t]{0,3}>[ \t]?/.exec(rest150);
          if (q150) { quoteDepth150 += 1; rest150 = rest150.slice(q150[0].length); continue; }
          const l150 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+)/.exec(rest150);
          if (l150 && quoteDepth150 > 0) {
            innerList150 = true;
            rest150 = rest150.slice(l150[0].length);
            continue;
          }
          break;
        }
      }
      /* loop170: fence state from the dispatch-mirroring interval — container/mid-line openers and deep/container/mid-line closers gate html/table starts like line-start fences */
      while (fenceIdx170m < fenceIvs170.length && fenceIvs170[fenceIdx170m][1] <= ls149) fenceIdx170m += 1; /* loop170 */
      var fenceIv170 = fenceIdx170m < fenceIvs170.length && fenceIvs170[fenceIdx170m][0] < ls149 + line149.length ? fenceIvs170[fenceIdx170m] : null; /* loop170 */
      let fenceOpen150 = fenceIv170 && fenceIv170[0] >= ls149 ? { ch: src[fenceIv170[0]], len: 3 } : null; /* loop170 */
      let fenceClose150 = !!(fenceIv170 && fenceIv170[1] <= ls149 + line149.length && fenceIv170[1] > ls149); /* loop170 */
      const inFence150 = !!fenceIv170; /* loop170 */
      var htmlLine150 = false;
      var tableLine150 = false;
      var cur159_149 = container159(line149); /* loop159 */
      /* loop187 test187 sib187: mirror -- carry survives
         intervening non-blank lines, blank clears. */
      if (carry186_150 && blank149)
        carry186_150 = null; /* loop187 sib187 */
      var deep180_149 = merge180(prevCtx173_149, line149); /* loop180 */
      var raw222_149 = htmlState150 && htmlState150.kind === 'raw' ? 1 : 0; /* loop222 test222 sib222 */
      var fence223_149 = fenceIv170 ? (fenceOpen150 ? 2 : 1) : 0; /* loop223 test223 sib223: 2 opener line, 1 continuation/close line */
      var rawGt150 = (rawGtCarry212_150 || (htmlState150 && htmlState150.kind === 'raw' && !htmlState150.q212)) && /^[ \t]*>/.test(line149); /* loop212 test212 sib212 */
      rawGtCarry212_150 = false; /* loop212 test212 sib212 */
      var htmlClosed151 = false;
      var sib175_149 = false; /* loop175 */ /* loop151: raw region closed, nothing after it on the line */
      var inlineFrom151 = -1; /* loop151: inline raw/comment scan start */
      if (fenceOpen150) tableState150 = false; /* loop151: a fence interrupts a table (state used to resume after it) */
      /* loop152: an open HTML region still closes inside a fence
         state — a ``` line inside <pre> opened the line-loop fence
         and the </pre> line was gated, so the region ran to EOF
         and swallowed the mention after the close. Fence gating
         now only stops NEW html/table/inline starts. */
      if (!inFence150 || htmlState150) {
        var sib175_149 = sibling175(htmlState150, line149); /* loop175 */
          if (htmlState150 && htmlState150.mid194 !== undefined && li150 > htmlState150.mid194) {
            htmlRegions150.push([htmlState150.regionStart, ls149, 'block']); /* loop194 test194 sib194: balanced mid ends, carry kept */
            htmlState150 = null;
          }
          if (htmlState150 && htmlState150.mid194 === undefined && (exit162(htmlState150, cur159_149) || sib175_149 || fenceExit230(htmlState150, line149, fence223_149))) /* loop230 test230 carrier230 */ { /* loop161 loop162 */
          htmlRegions150.push([htmlState150.regionStart, ls149, htmlState150.kind === 'block' ? 'block' : (htmlState150.kind152 || 'raw-block')]);
          /* loop186 test186 sib186: mirror of the def-collector
             carry -- dedented closing line reopens with the
             exited item ctx so the sibling mention dispatches. */
          /* loop188 test188 sib188: a marker/quote first exit
             line ('  - y' / '  > y', no dedented content line
             first) also carries: its content column is past
             the block's, so the loop186 !hasList/col160 gate
             never set the carry and the dedented close
             reopened plain (loop187 B7). The first container
             marker before the block content column is the
             exit witness; blank/open-tag/raw pins unchanged. */
          carry186_150 = htmlState150.kind === 'block' && htmlState150.sig161
            && htmlState150.sig161.indexOf('l') >= 0
            && ((!cur159_149.hasList && col160(cur159_149) < htmlState150.col162)
              || (cur159_149.marks162.length
                && cur159_149.marks162[0][1] < htmlState150.col162))
            ? htmlState150 : carry186_150; /* loop191 test191 sib191 */
          htmlState150 = null;
        }
        if (htmlState150 && htmlState150.mid194 === undefined && htmlState150.kind === 'block' && (blank149 || blank160(cur159_149, htmlState150.qd160 || 0))) { /* loop160 */
          htmlRegions150.push([htmlState150.regionStart, ls149, 'block']); /* loop152 kind tag */
          htmlState150 = null;
        } else if (htmlState150) {
          htmlLine150 = true;
          if (htmlState150.kind === 'raw') {
            var end150 = -1; /* loop210 test210 sib210 */
            if (htmlState150.close === '</script') { /* loop210 test210 sib210 */
              if (!htmlState150.st210) htmlState150.st210 = [0, '', 0, '', 0];
              end150 = scriptRegion210(line149, 0, htmlState150.st210);
            } else if (htmlState150.close === '</template') { /* loop221 test221 sib221: structure-aware continuation */
              if (!htmlState150.tpl221) htmlState150.tpl221 = { depth: 1 };
              end150 = templateScan221(line149, 0, htmlState150.tpl221);
            } else if (htmlState150.close === '-->') { /* loop215 test215 sib215: comment continuation, '--!>' ends it too */
              end150 = commentEnd215(line149, 0, -3); /* loop215 test215 sib215 */
            } else if (htmlState150.close === '>') { /* loop214 test214 sib214: declaration continuation, quoted/subset '>' is content */
              if (!htmlState150.decl214) { htmlState150.decl214 = decl196(src, htmlState150.regionStart); if (htmlState150.decl214) declFind208(src.slice(htmlState150.regionStart, ls149), 2, htmlState150.decl214); } /* loop214 test214 sib214: opener-line scan state, derived once */
              var f214_150 = htmlState150.decl214 && htmlState150.decl214[3] ? declFind208(line149, 0, htmlState150.decl214) : null; /* loop214 test214 sib214 */
              if (f214_150) end150 = f214_150[0] + f214_150[1]; /* loop214 test214 sib214 */
              else if (!htmlState150.decl214 || !htmlState150.decl214[3]) { var closeAt214_150 = line149.indexOf('>'); if (closeAt214_150 >= 0) end150 = closeAt214_150 + 1; } /* loop214 test214 sib214: non-declaration fallback keeps legacy */
            } else {
              var closeAt150 = line149.toLowerCase().indexOf(htmlState150.close);
              if (closeAt150 >= 0) {
                end150 = closeAt150 + htmlState150.close.length;
                if (htmlState150.close.indexOf('</') === 0) {
                  var gt150 = line149.indexOf('>', end150);
                  end150 = gt150 >= 0 ? gt150 + 1 : line149.length;
                }
              }
            }
            if (end150 >= 0) {
              htmlRegions150.push([htmlState150.regionStart, ls149 + end150, htmlState150.kind152 || 'raw-block']); /* loop152 */
              rawGtCarry212_150 = !htmlState150.q212 && rawSplitClose212(line149, end150, htmlState150.close); /* loop212 test212 sib212 */
              htmlState150 = null;
              inlineFrom151 = end150; /* loop151: a second raw region may open after the close */
              if (!line149.slice(end150).trim()) htmlClosed151 = true;
            }
          }
        } else if (!blank149 && !inFence150) { /* loop170 */
          /* loop151: container prefix — '- <pre>' / '- <div>' /
             '- <span>' / '> <div>' open the same HTML block the
             bare tag opens; the list-item mention dispatched and
             swallowed the closing markup. Type 7 (complete tag
             alone on the line) is a block too, but cannot
             interrupt a paragraph (CommonMark): '<span>' after
             prose keeps dispatching, after a blank/heading/list
             item it suppresses until the blank line. */
          var effOff151 = 0;
          var hasList151 = false;
          for (var ci151 = 0; ci151 < 32; ci151++) {
            var rest151 = line149.slice(effOff151);
            var q151 = /^[ \t]{0,3}>[ \t]?/.exec(rest151);
            if (q151) { effOff151 += q151[0].length; continue; }
            var l151 = /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+(?:\[[ xX]\][ \t]+)?)/.exec(rest151); /* loop186 sib186 ordered checkbox */
            if (l151) { hasList151 = true; effOff151 += l151[0].length; continue; }
            break;
          }
          var effLine151 = line149.slice(effOff151);
          var effCol151 = vis164(line149.slice(0, effOff151)); /* loop164: tab stops continue from the prefix */
          var effBase151 = effCol151; /* loop164 */
          for (var cj151 = 0; cj151 < effLine151.length; cj151++) {
            var cc151 = effLine151.charAt(cj151);
            if (cc151 === ' ') effCol151 += 1;
            else if (cc151 === '\t') effCol151 += 4 - (effCol151 % 4);
            else break;
          }
          var indent151_172 = effLine151.length - effLine151.replace(/^[ \t]+/, '').length; /* loop172 */
          var align172_151 = effIndent166(line149) >= 4 ? aligned173(prevCtx173_149, cur159_149) : -1; /* loop172 loop173 loop174: quote prefix too */
          var shallow176_151 = align172_151 < 0 && aligned173(prevCtx173_149, cur159_149) >= 0; /* loop176: shallow aligned block keeps item ctx */
          var anc177_151 = align172_151 < 0 && !shallow176_151 ? ancestor177(prevCtx173_149, cur159_149) : null; /* loop177: shallow ancestor-aligned block keeps ancestor ctx */
          var qblk234_151 = qblk234(prevCtx173_149, cur159_149, effLine151); /* loop234 test234 qblk234 */
          var qclose238_151 = qclose238(prevCtx173_149, cur159_149); /* loop238 test238 qclose238: mirror */
          var ctx177_151 = align172_151 >= 0 || shallow176_151 ? prevCtx173_149 : blk225CloseCtx(prevCtx173_149, effLine151) || qblk234_151 || anc177_151; /* loop177 loop225 test225 blk225: mirror */
          var nest174_151 = 0; /* loop174 */
          var nestMax175_151 = -1; /* loop175 */
          if (align172_151 >= 0) { effOff151 += indent151_172 - align172_151; effLine151 = line149.slice(effOff151); nest174_151 = nestMarker174(effLine151, prevCtx173_149); if (nest174_151) { nestMax175_151 = nestMax175(effLine151, prevCtx173_149.col162); /* loop175 */ if (!prevCtx173_149.qd) nestMax175_151 = Math.max(nestMax175_151, nestLine175(line149, prevCtx173_149)); /* loop231 test231 tab231: mirror */ effOff151 += nest174_151; effLine151 = line149.slice(effOff151); } else if (/^[ \t]{0,3}<(?:[A-Za-z\/?!])/.test(effLine151)) nestMax175_151 = nestLine175(line149, prevCtx173_149); /* loop175 tab opener */ } /* loop172 loop174 */
          if (qblk234_151 && align172_151 < 0) { effOff151 += indent151_172; effLine151 = line149.slice(effOff151); } /* loop234 test234 qblk234: mirror */
          if ((effCol151 - effBase151 < 4 || align172_151 >= 0 || qblk234_151) && (effIndent166(line149) < 4 || align172_151 >= 0 || qblk234_151) /* loop234 test234 qblk234 */ /* loop166 loop172 */ && !inSyntaxAfter157( /* loop164: relative indent */ls149 + effOff151 + Math.max(0, effLine151.search(/\S/)))) { /* loop153: tag inside link syntax/alt opens nothing; loop157: the tag interval at the opener is the opener */
            var rawM150 = /^[ \t]{0,3}<(pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)(?:[\s\/>]|$)/i.exec(effLine151); /* loop216 test216 sib216: '/' after the raw name still opens */
            var commentM150 = !rawM150 && /^[ \t]{0,3}<!--/.test(effLine151);
            var cdataM150 = !rawM150 && !commentM150 && /^[ \t]{0,3}<!\[CDATA\[/.test(effLine151);
            var declM150 = !rawM150 && !commentM150 && !cdataM150 && /^[ \t]{0,3}(?:<!|<\/(?=[^A-Za-z>]))/.test(effLine151); /* loop218 test218 sib218: decl or bogus comment (comment/CDATA already excluded) */
            var piM150 = !rawM150 && !commentM150 && !cdataM150 && !declM150 && /^[ \t]{0,3}<\?/.test(effLine151);
            var blockM150 = !rawM150 && !commentM150 && !cdataM150 && !declM150 && !piM150 && !qclose238_151 /* loop238 test238 qclose238: mirror */
              && HTML_BLOCK_RE150.test(effLine151);
            var type7M151 = !rawM150 && !commentM150 && !cdataM150 && !declM150 && !piM150 && !blockM150 && !qclose238_151 /* loop238 test238 qclose238: mirror */
              && ((HTML_TYPE7_RE151.test(effLine151) && (nest174_151 ? true : align172_151 >= 0 ? (prevCtx173_149 && !prevCtx173_149.para173) /* loop174 new item */ : type7Gate159(prevPara149, cur159_149))) || (carry186_150 && mid203(effLine151, lines150, li150))); /* loop159 loop173 loop203 test203 sib203 loop204 test204 sib204 */
            if (rawM150 || commentM150 || cdataM150 || declM150 || piM150) {
              htmlLine150 = true;
              var indent150 = effLine151.length - effLine151.replace(/^[ \t]+/, '').length; /* loop164 */
              var close150 = rawM150 ? '</' + rawM150[1].toLowerCase()
                : commentM150 ? '-->' : cdataM150 ? ']]>' : declM150 ? '>' : '?>';
              /* loop151: close search must overlap the opener —
                 '<!-->' / '<!--->' / '<?>' are complete, and an
                 indented '<pre>x</pre>' close starts before
                 indent+match-length (the old searchFrom missed
                 all of these and swallowed the rest). */
              var searchFrom150 = rawM150 ? rawM150[0].length
                : commentM150 ? indent150 + 2 : piM150 ? indent150 + 1 : declM150 ? indent150 + 2 : indent150 + 4; /* loop218 test218 sib218: bogus '>' may sit at opener+2 */
              var st210_150 = close150 === '</script' ? [0, '', 0, '', 0] : null; /* loop210 test210 sib210 */
              var tpl221_150 = close150 === '</template' ? { depth: 1, fresh: 1 } : null; /* loop221 test221 sib221 */
              var end150 = st210_150 ? scriptOpen210(effLine151, searchFrom150, indent150, st210_150) : -1; /* loop210 test210 sib210 */
              if (!st210_150) end150 = rawOpen211(effLine151, searchFrom150, indent150, close150, tpl221_150); /* loop211 test211 sib211 loop221 test221 sib221 */
              if (end150 >= 0) {
                htmlRegions150.push([ls149 + effOff151 + indent150, ls149 + effOff151 + end150, 'raw-block']); /* loop152 */
                rawGtCarry212_150 = !(quoteLine149 && !rawGt150) && rawSplitClose212(effLine151, end150, close150); /* loop212 test212 sib212 */
                inlineFrom151 = effOff151 + end150;
              } else {
                /* loop192 test192 sib192: multi-line raw
                   opener does not clear the carry (mirror). */
                rawGtCarry212_150 = false; /* loop212 test212 sib212 */
                htmlState150 = { kind: 'raw', kind152: 'raw-block', close: close150, regionStart: ls149 + effOff151 + indent150, st210: st210_150, tpl221: tpl221_150, q212: quoteLine149 && !rawGt150 }; /* loop152 loop210 test210 sib210 loop212 test212 sib212 loop221 test221 sib221 */
              }
            } else if (blockM150 || type7M151) {
              htmlLine150 = true;
              /* loop189 test189 sib189: the dedented closing
                 line may also drop quote depth (carrier inside
                 '> 2. <div>', close '  </div>' outside): the
                 qd equality gate left it to reopen plain and
                 swallow the sibling def/mention, while the
                 in-quote close and no-close forms register.
                 Shallower-or-equal qd reopens carrying ctx;
                 blank/open-tag/plain-close pins unchanged. */
              /* loop190 test190 sib190: the closing line may
                 sit exactly at the carrier content column
                 ('2. <div>' + '  - y' + '   </div>'): the
                 effCol < col162 gate left it to reopen plain
                 and swallow the sibling def/mention, while
                 the content-exit, no-exit and ind2/ind4 close
                 forms register. Aligned-or-shallower effCol
                 reopens carrying ctx; blank/open-tag/plain-
                 close/quote-sibling pins unchanged. */
              var close186_150 = carry186_150 && /^[ \t]{0,3}<\//.test(effLine151)
                && cur159_149.qd <= (carry186_150.qd160 || 0)
                && effCol151 <= carry186_150.col162 ? carry186_150 : null; /* loop190 sib190 */
              /* loop191 test191 sib191: gate-failing closing
                 line does not consume the carry (mirror). */
              var mid194_150 = carry186_150 && !close186_150 ? multi194(effLine151, lines150, li150) : -1; /* loop194 test194 sib194 */
              if (mid194_150 < 0 && carry186_150 && !close186_150 && mid203(effLine151, lines150, li150))
                mid194_150 = multi194(effLine151, lines150, li150, true); /* loop205 test205 sib205 */
              if (carry186_150 && !close186_150 && mid194_150 < 0 && closed193(effLine151)) { /* loop206 test206 sib206 */
                /* loop193 test193 sib193: same-line closed /
                   void / self-closing block mid line is a
                   one-line region; carry kept (mirror). */
                htmlRegions150.push([ls149 + effOff151, ls149 + line149.length, 'block']);
              } else {
              if (mid194_150 < 0 && (close186_150 || !/^[ \t]{0,3}<\//.test(effLine151)))
                carry186_150 = null; /* loop191 sib191 loop194: balanced multi-line mid keeps carry */
              htmlState150 = { kind: 'block', regionStart: ls149 + effOff151, qd160: close186_150 ? close186_150.qd160 : ctx177_151 ? ctx177_151.qd : cur159_149.qd, sig161: close186_150 ? close186_150.sig161 : ctx177_151 ? ctx177_151.sig : cur159_149.sig, /* loop176 loop177 loop186 */ off161: cbOff161(line149, effOff151, cur159_149.off), marks162: close186_150 ? close186_150.marks162 : ctx177_151 ? (ctx177_151.marks173 || []) : cur159_149.marks162 /* loop174 */, col162: close186_150 ? close186_150.col162 : ctx177_151 ? ctx177_151.col162 : cur159_149.col162, /* loop176 loop177 loop186 */ nest175: close186_150 ? close186_150.nest175 : merge179(ctx177_151, cur159_149, nestMax175_151, prevCtx173_149, line149) /* loop179 */ }; /* loop160 loop161 loop162 loop172 */
              if (mid194_150 >= 0) htmlState150.mid194 = mid194_150; /* loop194 test194 sib194 */
              }
            }
          }
        }
        if (htmlLine150) tableState150 = false; /* loop151: HTML interrupts a table */
        if (!htmlLine150 && !htmlState150 && !inFence150) { /* loop170 */
          if (tableState150) { /* loop159: rows carry the table's quote depth */
            /* loop151: a heading/list/quote/HR line with a pipe is
               that block, not a table row — the mention on it was
               suppressed and the table resumed after a quote. */
            var rowRest149_166 = expand166(cur159_149.rest, cur159_149.col162); /* loop166: row leaf checks are visual */
            if (!blank149 && !cur159_149.hasList && cur159_149.qd === tableDepth150 && tableRow160(tableSig150, tableOff150, cur159_149) && cur159_149.rest.indexOf('|') >= 0 /* loop160 */
              && !/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~|>)/.test(rowRest149_166)
              && !/^[ \t]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)][ \t])/.test(rowRest149_166)
              && !(rowRest149_166.length <= 256 && /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rowRest149_166))
              && !/^[ \t]{0,3}(?:=+|-+)[ \t]*$/.test(rowRest149_166)) tableLine150 = true;
            else tableState150 = false;
          }
          if (!tableState150 && !blank149 && line149.indexOf('|') >= 0
            && li150 + 1 < lines150.length) {
            /* loop151: a table inside a list item — header after
               the marker, delimiter at the content indent.
               loop159: same inside a blockquote (quote depth of
               header and delimiter must match). */
            var hdr151 = cur159_149.rest;
            var delimC151 = container159(lines150[li150 + 1].text);
            var delim150 = delimC151.rest;
            var delimM151 = /^([ \t]*)\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/.exec(delim150);
            if (!cur159_149.code && (indent165(hdr151, cur159_149.col162) < 4 || aligned173(prevCtx173_149, cur159_149) >= 0) /* loop165 loop172 */
              && !/^[ \t]{0,3}(?:#{1,6}(?:\s|$)|```|~~~)/.test(hdr151)
              && delimC151.qd === cur159_149.qd && !delimC151.hasList && tableRow160(cur159_149.sig, cur159_149.col162, delimC151) /* loop163 */ /* loop160 */
              && hdr151.indexOf('|') >= 0 && delim150.indexOf('|') >= 0 && delimM151
              && indent165(delim150, delimC151.col162) <= Math.max(3, cur159_149.off + 3, aligned173(prevCtx173_149, cur159_149) >= 0 ? prevCtx173_149.col162 + 3 : 0) /* loop165 loop172 */
              && cellCount150(delim150) === cellCount150(hdr151)) {
              tableLine150 = true;
              tableState150 = true;
              var align172_t151 = indent165(hdr151, cur159_149.col162) >= 4 ? aligned173(prevCtx173_149, cur159_149) : -1; /* loop172 */
              tableDepth150 = align172_t151 >= 0 ? prevCtx173_149.qd : cur159_149.qd; /* loop159 loop172 */
              tableSig150 = align172_t151 >= 0 ? prevCtx173_149.sig : cur159_149.sig; /* loop160 loop172 */
              tableOff150 = align172_t151 >= 0 ? prevCtx173_149.col162 : cur159_149.col162; /* loop160 loop163 loop172 */
            }
          }
          if (!tableLine150 && !blank149 && inlineFrom151 < 0) inlineFrom151 = 0;
        }
        /* loop151: inline raw/comment regions — 'x <pre> @Bot
           </pre> @Bot real' and the multi-line form dispatched
           the raw content and swallowed the real mention.
           Openers inside a same-line code span, escaped, or
           inside a tag/attribute quote are not openers. A
           region closed on the line only suppresses its span;
           an unclosed one carries htmlState to its close. */
        if (inlineFrom151 >= 0 && !blank149 && !inFence150) { /* loop152: no new inline region inside a fence */
          /* loop152: a raw opener inside a link destination/title
             or a reference definition is link syntax, not HTML —
             '[x](http://e/<pre>) @Bot' and '[x]: http://e "<pre>"'
             opened an unclosed raw region and swallowed every
             later mention. Intervals cover only destinations that
             parse to a closing ')' (or a ref-def tail to EOL), so
             a fake '[x](not a link <pre>)' keeps suppressing. A
             ref-def title on the next line is guarded by shape. */
          var linkDest152 = [];
          var destParse152 = function (i152, tail152) {
            var s152 = line149;
            var n152 = Math.min(s152.length, i152 + 4096); /* loop152: bounded dest scan, longer is not a link for guard purposes */
            while (i152 < n152 && (s152.charAt(i152) === ' ' || s152.charAt(i152) === '\t')) i152 += 1;
            if (s152.charAt(i152) === '<') {
              i152 += 1;
              while (i152 < n152 && s152.charAt(i152) !== '>') {
                if (s152.charAt(i152) === '\\') i152 += 1;
                i152 += 1;
              }
              if (i152 >= n152) return -1;
              i152 += 1;
            } else {
              var depth152 = 0;
              var start152 = i152;
              while (i152 < n152 && s152.charAt(i152) !== ' ' && s152.charAt(i152) !== '\t') {
                var c152 = s152.charAt(i152);
                if (c152 === '\\') { i152 += 2; continue; }
                if (c152 === '(') depth152 += 1;
                else if (c152 === ')') { if (depth152 === 0) break; depth152 -= 1; }
                i152 += 1;
              }
              if (i152 === start152 && (tail152 || s152.charAt(i152) !== ')')) return -1;
            }
            var ws152 = i152;
            while (i152 < n152 && (s152.charAt(i152) === ' ' || s152.charAt(i152) === '\t')) i152 += 1;
            var q152 = s152.charAt(i152);
            if (i152 > ws152 && (q152 === '"' || q152 === "'" || q152 === '(')) {
              var close152 = q152 === '(' ? ')' : q152;
              i152 += 1;
              while (i152 < n152 && s152.charAt(i152) !== close152) {
                if (s152.charAt(i152) === '\\') i152 += 1;
                else if (q152 === '(' && s152.charAt(i152) === '(') return -1;
                i152 += 1;
              }
              if (i152 >= n152) return -1;
              i152 += 1;
              while (i152 < n152 && (s152.charAt(i152) === ' ' || s152.charAt(i152) === '\t')) i152 += 1;
            }
            if (tail152) return i152 >= n152 ? i152 : -1;
            return s152.charAt(i152) === ')' ? i152 + 1 : -1;
          };
          /* loop152: intervals only matter when a raw opener is on
             the line, and attempts are capped — '](' junk repeated
             made the scan quadratic. Past the caps the opener
             keeps suppressing (fail-closed). */
          var linkScan152 = /<(?:pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)[\s\/>]|<!--|<!\[CDATA\[|<\?|<![A-Za-z]|<!|<\/[^A-Za-z>]/i.test(line149); /* loop216 test216 sib216 loop218 test218 sib218: bogus comment opens too */
          var linkTries152 = 0;
          for (var li152 = linkScan152 ? line149.indexOf('](') : -1;
            li152 >= 0 && linkTries152 < 256;
            li152 = line149.indexOf('](', li152 + 2)) {
            linkTries152 += 1;
            var lbs152 = 0;
            while (li152 - lbs152 - 1 >= 0 && line149.charAt(li152 - lbs152 - 1) === '\\') lbs152 += 1;
            if (lbs152 % 2 === 1) continue;
            /* loop152: '\[x](...)' is literal text, not a link —
               the nearest '[' before '](' must be unescaped. */
            var lb152 = line149.lastIndexOf('[', li152);
            if (lb152 < 0) continue;
            var lbs2_152 = 0;
            while (lb152 - lbs2_152 - 1 >= 0 && line149.charAt(lb152 - lbs2_152 - 1) === '\\') lbs2_152 += 1;
            if (lbs2_152 % 2 === 1) continue;
            var de152 = destParse152(li152 + 2, false);
            if (de152 > 0) linkDest152.push([li152 + 1, de152]);
          }
          var refM152 = /^ {0,3}\[([^\]]+)\]:[ \t]*/.exec(line149);
          if (refM152 && refM152[1].charAt(0) !== '^'
            && destParse152(refM152[0].length, true) >= 0) {
            linkDest152.push([refM152[0].length, line149.length]);
          } else if (prevRefDef152
            && /^ {0,3}(?:"[^"]*"|'[^']*'|\([^()]*\))[ \t]*$/.test(line149)) {
            linkDest152.push([0, line149.length]);
          }
          linkDest152.sort(function (a152, b152) { return a152[0] - b152[0]; });
          var linkIdx152 = 0;
          var tickPairs151 = [];
          var tickOpen151 = {};
          for (var ti151 = 0; ti151 < line149.length;) {
            if (line149.charAt(ti151) !== '`') { ti151 += 1; continue; }
            var tn151 = 0;
            while (line149.charAt(ti151 + tn151) === '`') tn151 += 1;
            if (tickOpen151[tn151] !== undefined) {
              tickPairs151.push([tickOpen151[tn151], ti151 + tn151]);
              delete tickOpen151[tn151];
            } else tickOpen151[tn151] = ti151;
            ti151 += tn151;
          }
          var inlineRe151 = /<(pre|script|style|textarea|title|xmp|iframe|noembed|noframes|template)(?:[\s\/>]|$)|<!--|<!\[CDATA\[|<\?|<![A-Za-z]|<!|<\/[^A-Za-z>]/gi; /* loop216 test216 sib216 loop218 test218 sib218: bogus comment opens too */
          var tickIdx151 = 0;
          var tagPos151 = 0;
          var inTag151 = false;
          var tagQuote151 = '';
          var lineLower151 = null; /* loop151: lower once per line, not per opener */
          inlineRe151.lastIndex = inlineFrom151;
          var im151;
          while ((im151 = inlineRe151.exec(line149)) !== null) {
            var at151 = im151.index;
            var bs151 = 0;
            while (at151 - bs151 - 1 >= 0 && line149.charAt(at151 - bs151 - 1) === '\\') bs151 += 1;
            if (bs151 % 2 === 1) continue;
            while (tickIdx151 < tickPairs151.length && tickPairs151[tickIdx151][1] <= at151) tickIdx151 += 1;
            if (tickIdx151 < tickPairs151.length && at151 > tickPairs151[tickIdx151][0]
              && at151 < tickPairs151[tickIdx151][1]) continue;
            while (linkIdx152 < linkDest152.length && linkDest152[linkIdx152][1] <= at151) linkIdx152 += 1; /* loop152 */
            if (linkIdx152 < linkDest152.length && at151 >= linkDest152[linkIdx152][0]
              && at151 < linkDest152[linkIdx152][1]) continue; /* loop152: link destination/title */
            if (inSyntaxAfter157(ls149 + at151)) continue; /* loop153: multi-line syntax / image alt; loop157: raw tag itself opens */
            for (var tg151 = tagPos151; tg151 < at151; tg151++) {
              var tc151 = line149.charAt(tg151);
              if (!inTag151 && tc151 === '<' && /[A-Za-z!/?]/.test(line149.charAt(tg151 + 1))) inTag151 = true;
              else if (inTag151 && tagQuote151 && tc151 === tagQuote151) tagQuote151 = '';
              else if (inTag151 && !tagQuote151 && (tc151 === '"' || tc151 === "'")) tagQuote151 = tc151;
              else if (inTag151 && !tagQuote151 && tc151 === '>') inTag151 = false;
            }
            tagPos151 = at151;
            if (inTag151) continue;
            var iClose151 = im151[1] ? '</' + im151[1].toLowerCase()
              : im151[0].indexOf('<!--') === 0 ? '-->'
              : im151[0].indexOf('<![CDATA[') === 0 ? ']]>'
              : im151[0].indexOf('<?') === 0 ? '?>' : '>';
            var iSearch151 = im151[1] ? at151 + im151[0].length
              : iClose151 === '-->' ? at151 + 2
              : iClose151 === '?>' ? at151 + 1 : iClose151 === '>' ? at151 + 2 : at151 + 4; /* loop218 test218 sib218 */
            var iSt210_151 = iClose151 === '</script' ? [0, '', 0, '', 0] : null; /* loop210 test210 sib210 */
            var tpl221i_151 = iClose151 === '</template' ? { depth: 1, fresh: 1 } : null; /* loop221 test221 sib221 */
            var iEnd151 = iSt210_151 ? scriptOpen210(line149, iSearch151, at151, iSt210_151) : -1; /* loop210 test210 sib210 */
            if (!iSt210_151) iEnd151 = rawOpen211(line149, iSearch151, at151, iClose151, tpl221i_151); /* loop211 test211 sib211 loop221 test221 sib221 */
            if (iEnd151 >= 0) {
              htmlRegions150.push([ls149 + at151, ls149 + iEnd151, 'raw-inline']); /* loop152 */
              rawGtCarry212_150 = !(quoteLine149 && !rawGt150) && rawSplitClose212(line149, iEnd151, iClose151); /* loop212 test212 sib212 */
              inlineRe151.lastIndex = iEnd151;
              tagPos151 = iEnd151; inTag151 = false; tagQuote151 = '';
            } else {
              rawGtCarry212_150 = false; /* loop212 test212 sib212 */
              htmlState150 = { kind: 'raw', kind152: 'raw-inline', close: iClose151, regionStart: ls149 + at151, st210: iSt210_151, tpl221: tpl221i_151, q212: quoteLine149 && !rawGt150 }; /* loop152 loop210 test210 sib210 loop212 test212 sib212 loop221 test221 sib221 */
              htmlLine150 = true;
              tableState150 = false;
              break;
            }
          }
        }
      }
      if (blank149 || heading149 || hr149 || setext149) block149 += 1;
      else {
        if ((listLine149 || innerList150) && !nonInterrupt167(prevPara149, cur159_149)) block149 += 1; /* loop150 container barrier; loop167 */
        if (quoteDepth150 !== prevQuoteDepth150 && !nonInterrupt167(prevPara149, cur159_149)) block149 += 1; /* loop167 */
        if (htmlLine150 !== prevHtml150) block149 += 1;
        if (tableLine150 !== prevTable150) block149 += 1;
      }
      lineBlock149.push(!blank149 && (heading149 || hr149 || setext149)
        ? 'leaf' + ls149 : 'b' + block149);
      /* loop152: span-validity block key — blank/leaf/list/quote
         barriers only. The html/table transitions in block149 are
         caused by the very region under judgement (an inline
         <pre> inside a multi-line span flipped the key and the
         span never paired), so they must not partition spans. */
      if (blank149 || heading149 || hr149 || setext149) spanBlock152 += 1;
      else {
        if ((listLine149 || innerList150) && !nonInterrupt167(prevPara149, cur159_149)) spanBlock152 += 1; /* loop167 */
        if (quoteDepth150 !== prevQuoteDepth150 && !nonInterrupt167(prevPara149, cur159_149)) spanBlock152 += 1; /* loop167 */
      }
      lineSpanBlock152.push(!blank149 && (heading149 || hr149 || setext149)
        ? 'leaf' + ls149 : 's' + spanBlock152);
      const blockStart149 = heading149 || listLine149 || fenceLine149 || hr149 || setext149
        || htmlLine150 || tableLine150; /* loop150 */
      var quoteLine168 = quoteLine149 && !rawGt150 && !nonInterrupt167(prevPara149, cur159_149); /* loop168: a blockquote carried by a non-interrupting list marker is paragraph text */
      const lazy149 = quotePara149 && !blank149 && !quoteLine168 && (!blockStart149 || lazyList167(cur159_149)) && !(deep180_149 && deep180_149.sib180 >= 0 && !deep180_149.tag180); /* loop167 loop168 loop180 */
      const indentedCode149 = col149 >= 4 && !blank149 && !rawGt150 && !lazy149 && !sib175_149 /* loop175: sibling item is not indented code */
        && !(deep180_149 && !deep180_149.tag180 && !htmlLine150 && !htmlState150 && (deep180_149.sib180 >= 0
          || (deep180_149.child180 && deep180_149.markerCol180 > prevCtx173_149.col162
            && (prevKind149 === 'hr' || prevKind149 === 'quote')))) /* loop180 */
        && (prevKind149 === 'start' || prevKind149 === 'blank' || prevKind149 === 'heading'
          || prevKind149 === 'hr' || prevKind149 === 'fence' || prevKind149 === 'quote'
          || prevKind149 === 'indented' || prevKind149 === 'html' || prevKind149 === 'table'); /* loop150 */
      lineNonInt168.push(nonInterrupt167(prevPara149, cur159_149)); /* loop168 */
      rawGtLines212.push(rawGt150); /* loop212 test212 sib212 */ lineSuppress149.push(lazy149 || ((quoteLine168 || indentedCode149 || tableLine150) && !inSyntaxAfter157(ls149 + Math.max(0, line149.search(/\S/))))); /* loop150; loop153: marker inside link syntax suppresses nothing after the construct; loop157: an indented tag line is still indented code */
      if (blank149) quotePara149 = false;
      else if (quoteLine168) { /* loop168 */
        let off149 = 0;
        for (let k149 = 0; k149 < 32; k149++) {
          const q149 = /[ \t]*>[ \t]?/y;
          q149.lastIndex = off149;
          const l149 = /[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+)/y;
          l149.lastIndex = off149;
          const m149 = q149.exec(expLine166) || l149.exec(expLine166); /* loop166 */
          if (!m149 || !m149[0]) break;
          off149 += m149[0].length;
        }
        const c149 = expLine166.slice(off149); /* loop166 */
        quotePara149 = (quotePara149 && nonInterrupt167(prevPara149, cur159_149) && !cur159_149.rest.trim() && cur159_149.lists167[cur159_149.lists167.length - 1][4] !== '-') /* loop167: empty item cannot interrupt the quote paragraph ('-' stays setext) */
          || (!!c149.trim()
          && !/^(?:#{1,6}(?:\s|$)|```|~~~)/.test(c149)
          && !/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(c149)
          && !/^(?:=+|-+)[ \t]*$/.test(c149)
          && indent165(c149, vis164(expLine166.slice(0, off149))) < 4 /* loop165: visual rest indent; loop166 expansion */
          && !/^[-+*][ \t]*$/.test(c149)
          && !/^\d{1,9}[.)][ \t]*$/.test(c149));
      } else if (!lazy149) quotePara149 = false;
      if (htmlClosed151) quotePara149 = false; /* loop151: closed raw block ends quote lazy */
      if (htmlLine150 && htmlState150 && htmlState150.sig161 !== undefined) quotePara149 = false; /* loop161: an HTML block in a quote is not a quote paragraph, so a dedented line is no lazy continuation */
      var para159_149 = (cur159_149.para || (prevPara149 && prevPara149.para && cur159_149.rest.trim() && (!cur159_149.sig || cur159_149.sig === prevPara149.sig || aligned159(prevPara149, cur159_149)))) && !blank149 && !heading149 && !hr149
        && !setext149 && !fenceLine149 && !indentedCode149 && !htmlLine150 && !tableLine150; /* loop159 */
      prevCtx173_149 = nextCtx173(prevCtx173_149, cur159_149, blank149, htmlLine150 || tableLine150 || inFence150, prevPara149, line149, raw222_149 || (htmlState150 && htmlState150.kind === 'raw' ? 2 : 0), fence223_149); /* loop180 loop222 test222 sib222 loop223 test223 sib223 */ /* loop173 */
      prevPara149 = nonInterrupt167(prevPara149, cur159_149) && !blank149 && !heading149 && !hr149 && !setext149 && !fenceLine149 && !indentedCode149 && !htmlLine150 && !tableLine150 /* loop167: paragraph carries across a non-interrupting list line */
        ? prevPara149
        : effPara159(prevPara149, cur159_149, para159_149); /* loop159 */
      prevKind149 = blank149 ? 'blank' : heading149 ? 'heading'
        : (hr149 || setext149) ? 'hr' : fenceLine149 ? 'fence'
        : indentedCode149 ? 'indented'
        : htmlLine150 ? 'html' : tableLine150 ? 'table' /* loop150 */
        : para159_149 ? 'para' /* loop159: container paragraph */
        : quoteLine168 ? 'quote' : listLine149 ? 'list' : 'para'; /* loop168 */
      if (inFence150) { quotePara149 = false; prevPara149 = null; prevKind149 = 'fence'; tableState150 = false; } /* loop170 */
      prevQuoteDepth150 = quoteDepth150;
      prevHtml150 = htmlLine150;
      prevTable150 = tableLine150;
      fenceState150 = fenceIv170 && fenceIv170[1] > ls149 + line149.length ? (fenceOpen150 || fenceState150) : null; /* loop170 */
      /* loop152: a reference definition's title may sit alone on
         the next line; remember the shape for the inline guard. */
      prevRefDef152 = !inFence150 && !htmlState150
        && /^ {0,3}\[[^\]^][^\]]*\]:/.test(line149);
    }
    if (htmlState150) htmlRegions150.push([htmlState150.regionStart, src.length, htmlState150.kind === 'block' ? 'block' : (htmlState150.kind152 || 'raw-block')]); /* loop152 */
  }
  const lineIndex149 = (pos) => {
    let lo149 = 0;
    let hi149 = lineStarts149.length - 1;
    while (lo149 < hi149) {
      const mid149 = (lo149 + hi149 + 1) >> 1;
      if (lineStarts149[mid149] <= pos) lo149 = mid149; else hi149 = mid149 - 1;
    }
    return lo149;
  };
  const inHtmlRegion150 = (pos) => { /* loop150: regions sorted, disjoint */
    let lo150 = 0;
    let hi150 = htmlRegions150.length - 1;
    let cand150 = -1;
    while (lo150 <= hi150) {
      const mid150 = (lo150 + hi150) >> 1;
      if (htmlRegions150[mid150][0] <= pos) { cand150 = mid150; lo150 = mid150 + 1; }
      else hi150 = mid150 - 1;
    }
    return cand150 >= 0 && pos < htmlRegions150[cand150][1];
  };
  const tickClose145 = new Map();
  let spans152 = []; /* loop152: coarser span intervals for region validity */
  {
    const runs = [];
    let region146 = 0; /* loop146: fence lines partition span pairing */
    let simLen148 = 0;
    let simCh148 = '';
    var simCol169 = 0; /* loop169 */
    for (const ev of events148) {
      if (ev.run && (!ev.run.deep169 || (!simLen148 && fencePromote226.has(ev.pos))) && /* loop169 loop226 test226 fence226 */ (simLen148 || !fenceDemote148.has(ev.pos))) {
        region146 += 1;
        if (!simLen148) { simLen148 = ev.len; simCh148 = ev.ch; simCol169 = ev.run.col169; } /* loop169 */
        else if (ev.ch === simCh148 && ev.len >= simLen148 && !ev.run.info) simLen148 = 0;
      } else if (ev.run && ev.run.deep169 && simLen148 && ev.ch === simCh148 && ev.len >= simLen148 && !ev.run.info && ev.run.col169 <= simCol169 + 3) { /* loop169: deep closer */
        region146 += 1; simLen148 = 0;
      } else if ((!ev.run || ev.run.deep169) && ev.ch === '`') { /* loop169 */
        runs.push({ pos: ev.pos, len: ev.len, region: region146 });
      } /* loop148: demoted opener is plain text, never a span */
    }
    const lastEnd = {};
    for (let k = runs.length - 1; k >= 0; k--) {
      const r = runs[k];
      const key = r.len + ':' + r.region + ':' + lineBlock149[lineIndex149(r.pos)]; /* loop146; loop149 paragraph block */
      if (lastEnd[key] !== undefined) tickClose145.set(r.pos, lastEnd[key]);
      lastEnd[key] = r.pos + r.len;
    }
    /* loop152: same pairing on the span-validity key (no
       html/table transitions) — an inline raw opener inside a
       multi-line span is span text, but a block-start raw/block
       region interrupts the paragraph, so only raw-inline
       regions are dropped on this evidence (sweep below). */
    const lastEnd152 = {};
    for (let k = runs.length - 1; k >= 0; k--) {
      const r = runs[k];
      const key152 = r.len + ':' + r.region + ':' + lineSpanBlock152[lineIndex149(r.pos)];
      if (lastEnd152[key152] !== undefined) spans152.push([r.pos, lastEnd152[key152]]);
      lastEnd152[key152] = r.pos + r.len;
    }
    spans152.sort((a, b) => a[0] - b[0]);
  }
  /* loop152: region validity sweep. The line loop cannot see
     multi-line code spans or mid-line fences, so it minted HTML
     regions for a <pre> inside a span ('`code\n<pre>\nmore`
     @Bot' swallowed the mention after the span) and for a <div>
     inside a mid-line fence ('look ```\n<div>\n```\n@Bot'
     likewise). A region starting inside a span or an open fence
     is code text, not HTML — drop it. Conversely a fence run
     inside a valid region is raw text and must not toggle the
     sweep's fence state (a ``` inside <pre> otherwise fences
     off everything after </pre>). */
  {
    const regions152 = [...htmlRegions150].sort((a, b) => a[0] - b[0]);
    const valid152 = [];
    let si152 = 0;
    let ri152 = 0;
    let ei152 = 0;
    let spanMaxEnd152 = -1;
    let validMaxEnd152 = -1;
    let fence152 = null;
    const advanceSpans152 = (pos) => {
      while (si152 < spans152.length && spans152[si152][0] <= pos) {
        if (spans152[si152][1] > spanMaxEnd152) spanMaxEnd152 = spans152[si152][1];
        si152 += 1;
      }
    };
    while (ri152 < regions152.length || ei152 < events148.length) {
      const rPos152 = ri152 < regions152.length ? regions152[ri152][0] : Infinity;
      const ePos152 = ei152 < events148.length ? events148[ei152].pos : Infinity;
      if (rPos152 <= ePos152) {
        advanceSpans152(rPos152);
        const reg152 = regions152[ri152];
        ri152 += 1;
        if (!fence152 && (spanMaxEnd152 <= rPos152 || reg152[2] !== 'raw-inline')) { /* loop152: block regions interrupt the paragraph */
          valid152.push(reg152);
          if (reg152[1] > validMaxEnd152) validMaxEnd152 = reg152[1];
        }
      } else {
        const ev152 = events148[ei152];
        ei152 += 1;
        if (!ev152.run) continue;
        advanceSpans152(ePos152);
        if (validMaxEnd152 > ePos152) continue; /* raw text inside a valid region */
        if (inSyntax153(ePos152) || inLabel153(ePos152)) continue; /* loop153: fence run inside link syntax/label */
        if (spanMaxEnd152 > ePos152) continue; /* inside a code span */
        if (!fence152) {
          if ((!ev152.run.deep169 || fencePromote226.has(ePos152)) && !fenceDemote148 /* loop169 loop226 test226 fence226 */.has(ePos152)) fence152 = { ch: ev152.ch, len: ev152.len, col169: ev152.run.col169 } /* loop169 */;
        } else if (ev152.ch === fence152.ch && ev152.len >= fence152.len && !ev152.run.info && (!ev152.run.deep169 || ev152.run.col169 <= fence152.col169 + 3)) { /* loop169 */
          fence152 = null;
        }
      }
    }
    htmlRegions150.length = 0;
    for (const reg152 of valid152) htmlRegions150.push(reg152);
  }
  /* loop146: quoted / indented-code dispatch. "> @Bot hi" parsed
     ("> @Bot" with the space dispatched, ">@Bot" did not — the
     tell it was unintended): pasted quoted instructions are not
     the owner's. A >=4-column indent at block start (text start,
     after a blank line, after a fence/quote/indented line) is an
     indented code block; indented paragraph continuation (prev
     line is plain text, e.g. list continuation) still parses.
     Prefix scan bounded at 128 chars. */
  const quotedCache148 = new Map(); /* loop148: inner task scans revisit trigger positions */
  const quotedOrIndented146 = (pos) => {
    if (lineSuppress149[lineIndex149(pos)]) return true; /* loop149 */
    if (inHtmlRegion150(pos)) return true; /* loop150 HTML block */
    if (inSyntax153(pos) || inLabel153(pos)) return true; /* loop153: mention inside link syntax/label/alt is not a dispatch */
    const cached = quotedCache148.get(pos);
    if (cached !== undefined) return cached;
    const result = quotedOrIndentedInner148(pos);
    quotedCache148.set(pos, result);
    return result;
  };
  const quotedOrIndentedInner148 = (pos) => {
    let b = pos - 1;
    let scanned = 0;
    /* loop148: marker charset so "- > @Bot" / "> - @Bot" /
       "1. > @Bot" / "> # @Bot" reach the line-start check —
       a mention inside a quoted list/heading dispatched. */
    while (b >= 0 && scanned < 128 && /[ \t>\-+*0-9.)#\[\]xX]/.test(src[b])) {
      b -= 1; scanned += 1;
    }
    if (scanned === 128 && b >= 0 && /[ \t>]/.test(src[b])
      && /^[ \t>]*$/.test(src.slice(b + 1, pos))) return true;
    if (b >= 0 && src[b] !== '\n' && src[b] !== '\r') return false; /* loop149; loop150 CR */
    const prefix = src.slice(b + 1, pos);
    if (/^[ 	]*>[ 	]*$/.test(prefix) && rawGtLines212[lineIndex149(pos)]) return false; /* loop212 test212 sib212: the '>' is the split tag's, not a quote marker */
    /* loop148: block-marker prefix with at least one quote
       marker is quoted; plain list/heading mentions dispatch. */
    /* loop171: the quote marker must sit in the container part,
       before any heading marker — '# > @Bot' / '- # > @Bot' is
       heading text mentioning the bot (like '# @Bot'), while
       '> # > @Bot' stays quoted. */
    if (prefix.indexOf('>') >= 0 && !lineNonInt168[lineIndex149(pos)] /* loop168 */
      && /^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+)*>[ \t]?(?:>[ \t]?|[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+|#{1,6}[ \t]+)*$/.test(prefix)) return true; /* loop171 */
    /* loop149: a plain list/heading marker prefix is not indent —
       "-     @Bot" / "#     @Bot" at text start or after a blank
       line read the marker+spaces as a >=4-column indented code
       line and never dispatched, while "- @Bot" did. */
    if (/^[ \t]{0,3}(?:[-+*][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+|#{1,6}[ \t]+)+$/.test(prefix)) return false;
    /* loop147: tab before the quote marker ("\t> @Bot", " \t> @Bot"
       after a paragraph line) dispatched — the prefix is only
       whitespace + quote markers either way, quote or indented
       code, never the owner's dispatch. */
    if (/^[ \t]*(>[ \t]?)+$/.test(prefix)) return true;
    /* loop152: marker-shaped garbage that matched no quote/list
       pattern ('--> @Bot', the comment close) is paragraph text,
       not an indented code line — counting its characters as
       indent columns suppressed the mention. Only a whitespace
       prefix can be indent. */
    if (/[^ \t]/.test(prefix)) return false;
    let col = 0;
    for (const c of prefix) col = c === '\t' ? col + (4 - (col % 4)) : col + 1;
    if (col < 4) return false; /* loop149: line context decides lazy */
    if (b < 0) return true;
    let p = b - 1 - (src[b] === '\n' && src[b - 1] === '\r' ? 1 : 0); /* loop180 CRLF prev line */
    let back = 0;
    while (p >= 0 && src[p] !== '\n' && src[p] !== '\r' && back < 256) { p -= 1; back += 1; } /* loop150 CR */
    if (back === 256 && p >= 0 && src[p] !== '\n' && src[p] !== '\r') return false;
    const prev = src.slice(p + 1, b).replace(/\r$/, ''); /* loop150 CRLF */
    if (!prev.trim()) return true;
    /* loop147: an indented line after a heading / thematic break
       is an indented code block (it dispatched); paragraph/list
       continuation indent still parses, pinned. */
    return /^[ \t]*>/.test(prev) /* loop149: prev indented continuation is not code */
      || /^ {0,3}(```|~~~)/.test(prev)
      || /^ {0,3}#{1,6}(?:\s|$)/.test(prev)
      || /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(prev)
      ; /* loop149: line context decides lazy */
  };
  const inlineSpanEnd145 = (pos) => (src[pos] === '`' ? tickClose145.get(pos) : undefined);
  const segments = [];
  let plain = '';
  let i = 0;
  let fenceLen = 0; /* loop144: 0 = outside, else opening run length */
  let fenceCh = ''; /* loop145: fence char must match to close */
  var fenceCol169 = 0; /* loop169 */
  const isBoundary = (pos) => pos === 0 || /\s/.test(src[pos - 1]);
  while (i < src.length) {
    const run = fenceRun(i); /* loop144 */
    if (run && (fenceLen || !fenceDemote148.has(i)) && (!run.deep169 || (!fenceLen && fencePromote226.has(i)) || (fenceLen && run.ch === fenceCh && run.len >= fenceLen && !run.info && run.col169 <= fenceCol169 + 3)) /* loop169 loop226 test226 fence226 */ && !inHtmlRegion150(i) && !inSyntax153(i) && !inLabel153(i)) { /* loop148; loop152 raw region; loop153 link syntax/label */
      if (!fenceLen) { fenceLen = run.len; fenceCh = run.ch; fenceCol169 = run.col169; } /* loop169 */ /* loop145 */
      else if (run.ch === fenceCh && run.len >= fenceLen && !run.info) fenceLen = 0; /* loop145; loop147 closing fence carries no info */
      plain += src.slice(i, i + run.len);
      i += run.len;
      continue;
    }
    if (!fenceLen) { /* loop145: inline code span content is code */
      const spanEnd = inlineSpanEnd145(i);
      if (spanEnd !== undefined && !inHtmlRegion150(i) && !inSyntax153(i)) { /* loop152 raw region; loop153 link syntax */
        plain += src.slice(i, spanEnd);
        i = spanEnd;
        continue;
      }
    }
    const ch = src[i];
    if (
      !fenceLen &&
      (ch === '@' || ch === '#' || ch === '＠' || ch === '＃') && /* loop149: fullwidth sigil from a CJK IME counts (bw-group precedent) */
      isBoundary(i) &&
      segments.length < COMPOSER_SEGMENT_MAX && /* loop148: cap before quote walk */
      !quotedOrIndented146(i) /* loop146 */
    ) {
      const found = findHit(i + 1);
      if (found) {
        const hit = found.c;
        // 段任务到下一段起始为止：§四.3 定版——下一段只从行首
        // 触发符起（段内行中再提别人只是任务内容，不递归切段）。
        const taskStart = found.end; /* loop144: typed name may fold longer/shorter */
        let end = src.length;
        let j = taskStart;
        let fenceLen2 = 0; /* loop144 */
        let fenceCh2 = ''; /* loop145 */
        var fenceCol2_169 = 0; /* loop169 */
        while (j < src.length) {
          const run2 = fenceRun(j);
          if (run2 && (fenceLen2 || !fenceDemote148.has(j)) && (!run2.deep169 || (!fenceLen2 && fencePromote226.has(j)) || (fenceLen2 && run2.ch === fenceCh2 && run2.len >= fenceLen2 && !run2.info && run2.col169 <= fenceCol2_169 + 3)) /* loop169 loop226 test226 fence226 */ && !inHtmlRegion150(j) && !inSyntax153(j) && !inLabel153(j)) { /* loop148; loop152; loop153 link syntax/label */
            if (!fenceLen2) { fenceLen2 = run2.len; fenceCh2 = run2.ch; fenceCol2_169 = run2.col169; } /* loop169 */ /* loop145 */
            else if (run2.ch === fenceCh2 && run2.len >= fenceLen2 && !run2.info) fenceLen2 = 0; /* loop145; loop147 */
            j += run2.len;
            continue;
          }
          if (!fenceLen2) { /* loop145: inline span inside task */
            const spanEnd2 = inlineSpanEnd145(j);
            if (spanEnd2 !== undefined && !inHtmlRegion150(j) && !inSyntax153(j)) { j = spanEnd2; continue; } /* loop152; loop153 */
          }
          const cj = src[j];
          if (!fenceLen2 && (cj === '@' || cj === '#' || cj === '＠' || cj === '＃') && (j === 0 || src[j - 1] === '\n' || src[j - 1] === '\r') && !quotedOrIndented146(j) /* loop150 CR cut */) { /* loop148: lazy-quoted line does not cut the task; loop149 fullwidth */
            if (findHit(j + 1)) { end = j; break; }
          }
          j += 1;
        }
        const task = src.slice(taskStart, end).trim();
        const raw = src.slice(i, end).trim();
        segments.push({
          sigil: ch === '＠' ? '@' : ch === '＃' ? '#' : ch, /* loop149: raw keeps the typed sigil */
          ...(hit.id && !hit.ambiguous ? { targetId: String(hit.id) } : {}), /* loop142 */
          targetName: hit.name,
          ...(hit.kind && !hit.ambiguous ? { kind: hit.kind } : {}), /* loop142 */
          task,
          raw,
          empty: task.length === 0,
        });
        i = end;
        continue;
      }
    }
    plain += ch;
    i += 1;
  }
  return { segments, plain: plain.replace(/\s+/g, ' ').trim() };
}

/**
 * run 载荷段卫生（与框架 kernel/composer-segments 同口径的 JS
 * 镜像）：逐条校验、坏条目丢弃、总数截 5；全丢/非数组回
 * undefined（与未传同义）。发送面（站点 run 受理）先过本关，
 * 框架受理点再过它自己的一份——两道同口径、不互相替代。
 */
/* loop142: strict raw shape check (see sanitize). Name compare is
   case-insensitive (TG typed case); id-only segments may carry a
   single-token name or the resynthesized '# task' form. */
function rawMatchesSegment(sigil, cleanName, task, rawClean) {
  const rawSigil149 = rawClean[0] === '＠' ? '@' : rawClean[0] === '＃' ? '#' : rawClean[0];
  if (!rawClean || rawSigil149 !== sigil) return false; /* loop149: fullwidth-typed raw */
  if (cleanName) {
    /* loop145: the typed name in raw may be a fold form of the
       canonical name (@STRASSE for Straße, @σσ for ΣΣ) — that is
       the parse producer shape, but the plain lowercase prefix
       compare rejected it and sanitize rewrote the owner's typed
       raw. Consume typed chars by fold like findHit does. */
    const want = foldName144(cleanName);
    if (!want) return false;
    let acc = '';
    let j = 1;
    while (j < rawClean.length && acc.length < want.length) {
      acc += foldName144(rawClean[j]);
      j += 1;
      if (!want.startsWith(acc)) break;
    }
    if (acc !== want) return false;
    while (j < rawClean.length && rawClean[j] === '\u0307') j += 1;
    const rest = rawClean.slice(j);
    return /^\s/.test(rest) && rest.replace(/^\s+/, '') === task;
  }
  const rest = rawClean.slice(1);
  if (/^\s/.test(rest)) return rest.replace(/^\s+/, '') === task;
  const m = /^\S+\s+/.exec(rest);
  return !!m && rest.slice(m[0].length) === task;
}

export function sanitizeComposerSegments(raw, opts152) {
  if (!Array.isArray(raw)) return undefined;
  const out = [];
  /* loop152: opts.max raises the pool cap for the hosted budget
     allocator (shape-valid but roster-invalid segments used to
     crowd a later valid segment out of the 5-pool before the
     roster filter ever saw it); opts.indexSink receives each
     kept segment's source-array index so @/# and $ entries can
     be allocated in array (text) order. Default unchanged: 5. */
  const max152 = opts152 && Number.isFinite(opts152.max)
    ? Math.min(SEGMENT_SCAN_MAX, Math.max(0, Math.floor(opts152.max)))
    : COMPOSER_SEGMENT_MAX;
  const indexSink152 = opts152 && Array.isArray(opts152.indexSink) ? opts152.indexSink : null;
  /* loop141: scan until 5 good segments (bounded) — slicing the
     first 5 first let bad entries crowd out a good 6th segment,
     silently dropping wallet/store/market segments at this layer
     (fw loop93 fixed its copy; the sites mirror had drifted). */
  for (let idx152 = 0; idx152 < Math.min(raw.length, SEGMENT_SCAN_MAX); idx152++) {
    const item = raw[idx152];
    if (out.length >= max152) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    /* loop152: fullwidth sigil field from a CJK IME — parse
       (loop149) and the $ extract (loop150) already accept
       ＠/＃/＄, but sanitize dropped the whole segment silently.
       Normalize to ASCII; raw keeps its typed form when it
       matches, resynthesis uses the ASCII sigil. All three
       copies (sites src/public + fw kernel) move together. */
    const sigil152 = item.sigil === '＠' ? '@' : item.sigil === '＃' ? '#' : item.sigil;
    if (sigil152 !== '@' && sigil152 !== '#') continue;
    if (typeof item.task !== 'string' || item.task.length > SEGMENT_TASK_MAX_CHARS * 4) continue; /* loop143: pre-bound leaves room for astral task text */
    const task = item.task.replace(CONTROL_STRIP, '').trim();
    /* loop143: task cap counts codepoints like name/raw/extract —
       UTF-16 length dropped a 1500-emoji task at 1001 emoji. */
    if (!task || [...task].length > SEGMENT_TASK_MAX_CHARS) continue;
    /* loop141: raw is the audit/orderQuote base text — it must
       contain the task verbatim or it is resynthesized from the
       cleaned name (fw loop93 rule); caps count codepoints so an
       emoji name/raw is not halved or split mid-surrogate. */
    /* loop143: cap the name at 120 codepoints BEFORE raw matching /
       resynthesis — an uncapped name rode into the resynthesized
       raw unbounded (5000-char name -> 5007-char raw, over the
       2200 raw cap) and sanitize was not idempotent (the second
       pass resynthesized again from the truncated name). */
    const cleanName = [
      ...(typeof item.targetName === 'string' ? item.targetName.replace(NAME_STRIP, '').trim() : ''),
    ].slice(0, 120).join('');
    const rawClean =
      typeof item.raw === 'string' && item.raw.trim()
        ? [...item.raw.slice(0, SEGMENT_RAW_MAX_CHARS * 2).replace(CONTROL_STRIP, '').trim()]
            .slice(0, SEGMENT_RAW_MAX_CHARS)
            .join('')
        : '';
    const segment = {
      sigil: sigil152, /* loop152: normalized */
      task,
      /* loop142: raw must be exactly sigil+name+whitespace+task (the
         only producer shapes: picker marker, TG parse slice, prior
         resynthesis). Merely containing the task kept forged extra
         text / wrong sigil / another name in the audit+orderQuote
         base; anything else resynthesizes from the cleaned name. */
      raw: rawMatchesSegment(sigil152, cleanName, task, rawClean)
        ? rawClean
        : `${sigil152}${cleanName} ${task}`,
    };
    if (
      typeof item.targetId === 'string' &&
      item.targetId &&
      item.targetId.length <= 128 &&
      !ID_BAD.test(item.targetId) /* loop141 */
    ) {
      segment.targetId = item.targetId;
    }
    if (cleanName) {
      segment.targetName = [...cleanName].slice(0, 120).join(''); /* loop141 */
    }
    if (segment.targetId === undefined && segment.targetName === undefined) continue;
    out.push(segment);
    if (indexSink152) indexSink152.push(idx152); /* loop152 */
  }
  return out.length ? out : undefined;
}

/* loop152: shared segment-budget allocation in source-array
   (text) order. The client trims mention+product bindings to
   one 5-budget in text order and sends them merged in that
   order (loop150), but the server spent the budget family-first
   (@/# all, $ the remainder), so a $ reference written before
   the mentions was starved by mentions written after it — and a
   forged array order allocated differently from the order the
   sender declared. Entries carry their source index and whether
   they take effect (roster-bound/intercepted mention, on-shelf
   product); only effective entries spend (loop143/149), the
   first `max` effective by index win. Returns the set of kept
   entry positions. */
export function allocateSegmentBudget152(entries, max = COMPOSER_SEGMENT_MAX) {
  const kept = new Set();
  /* loop181: a null/undefined entry threw TypeError in the
     sort comparator (a.entry.index); such entries are
     ineffective (the loop below already skips them) and
     order by position like a missing/non-finite index. */
  const order = (Array.isArray(entries) ? entries : [])
    .map((entry, pos) => ({ entry, pos, key181: entry && Number.isFinite(entry.index) ? entry.index : pos }))
    .sort((a, b) => (a.key181 - b.key181) || (a.pos - b.pos));
  for (const { entry, pos } of order) {
    if (kept.size >= max) break;
    if (entry && entry.effective) kept.add(pos);
  }
  return kept;
}

/**
 * 发送前确认行的预估档（设计 §二：只给档位话术、不许编造精确
 * 金额）：按任务文本长度的粗启发——短问＝轻问、中段＝常规、
 * 长段＝重活。只是呈现口径，不参与任何计费/受理判定。
 */
export function estimateSegmentTier(task) {
  const len = typeof task === 'string' ? task.trim().length : 0;
  if (len <= 40) return 'light';
  if (len <= 240) return 'regular';
  return 'heavy';
}
