// community. developer community real site, phase 1 (T-35): official announcement news posts + four forum boards + governance reports.
// Design source of truth: goals/bot-work-site-group/hidden_files/t35-community-design.md.
// Phase-2 group chat and phase-3 DM E2EE are not in this file; entry cards honestly say "opening soon" and never pretend to be live.
// All copy goes through the dictionary layer's community namespace; channel links are read only from HQ settings (T-28 policy unchanged).
import { page, rv, esc } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick } from './i18n.js';
import { getSetting } from './settings.js';
import { renderMarkdown, plainExcerpt } from './markdown.js';
import {
  HANDLE_RE, TITLE_MAX, BODY_MAX, getProfile, profileByHandle, authorOf, claimHandle, isActiveUser,
  getBoard, listBoards, listPosts, getPost, listReplies, countReplies, createPost, createReply,
  visibleAnnouncements, unreadAnnCount, markAnnRead, annRows, createReport, isAnnouncementVisible, /* loop135 */
} from './community.js';
import { listOfficialGroups, groupCard } from './groups.js';
import { groupDisplayName } from './pages-groups.js';
import { loginGateUrl } from './next-url.js';
import { notify } from './spaces.js'; /* loopcont20: mention notifications */ /* loopnight101 */
import { truncateChars } from './name-clean.js'; /* loop137 */

const C = (ctx) => pick('community', ctx.lang);
const fmtD = (ts) => bwTs(ts, 'date'); /* loopnight88 */
const httpUrl = (v) => {
  const s = String(v || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
};

function shell(ctx, title, body, extra = {}) {
  return page({ ...ctx, site: 'community', title, body, ...extra });
}

// Author slot: handle link (stable for life, E3) + display_name subtitle; anonymized after account deletion -> placeholder copy.
function authorHtml(ctx, userId) {
  const c = C(ctx);
  if (!userId) return `<span class="mut">${esc(c.deletedUser)}</span>`;
  const a = authorOf(ctx.db, userId);
  if (!a) return `<span class="mut">${esc(c.deletedUser)}</span>`;
  const dn = a.display_name && a.display_name !== a.handle ? ` <span class="mut small">${esc(a.display_name)}</span>` : '';
  return `<a href="/u/${esc(a.handle)}">@${esc(a.handle)}</a>${dn}`;
}

// Body @handle linking: the content is already escaped and the handle charset is safe; link only to profiles that really exist.
function linkifyMentions(ctx, html) {
  /* loopnight40: this ran over the rendered HTML, so an @handle
     inside a link href (https://example.com/@alice), link text,
     code span or fence got an <a> spliced into the attribute /
     nested inside the anchor / inside <code> — broken markup and
     broken links. It also linkified the domain half of an email
     (bob@alice.com). Only plain text outside a/code/pre is a
     mention, and not when glued to a word, dot or slash. */
  let depth = 0;
  return String(html).split(/(<[^>]+>)/g).map((part) => {
    if (part.startsWith('<')) {
      const m = /^<\/?(a|code|pre)\b/i.exec(part);
      if (m) depth = Math.max(0, depth + (part[1] === '/' ? -1 : 1));
      return part;
    }
    if (depth > 0) return part;
    return part.replace(/(^|[^\w@＠.\/])[@＠]([a-z0-9_]{3,20})(?![\w-])/gi, (m, pre, h) => /* loopnight110: same grammar as extractMentions */
      profileByHandle(ctx.db, h) ? `${pre}<a href="/u/${esc(h.toLowerCase())}">@${esc(h)}</a>` : m);
  }).join('');
}
const bodyHtml = (ctx, raw) => linkifyMentions(ctx, renderMarkdown(raw));

// —— Write-surface gate (E2 phase-1 surface): re-read account status at sign-in + write actions; posting without a handle goes to claim one first ——
function gateWrite(ctx) {
  if (!ctx.user) { ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */; return null; }
  if (!isActiveUser(ctx.db, ctx.user.id)) {
    ctx.html(403, shell(ctx, '403', `<div class="narrow" style="padding-top:56px"><div class="card"><p>${esc(C(ctx).writeBlocked)}</p></div></div>`));
    return null;
  }
  return ctx.user;
}
function gateProfile(ctx) {
  const u = gateWrite(ctx);
  if (!u) return null;
  const prof = getProfile(ctx.db, u.id);
  if (!prof) { ctx.redirect('/handle'); return null; }
  return prof;
}

// ================= Home =================
function homePage(ctx) {
  const c = C(ctx);
  const db = ctx.db;
  const prof = ctx.user ? getProfile(db, ctx.user.id) : null;
  const anns = visibleAnnouncements(db, ctx.region, ctx.lang);
  const readSet = new Set(ctx.user
    ? db.prepare('SELECT announcement_id FROM announcement_reads WHERE user_id = ?').all(ctx.user.id).map(r => r.announcement_id)
    : []);
  const annCards = anns.slice(0, 5).map((a, i) => rv(`<div class="card" style="margin-top:12px" data-morph="ann:${a.id}">
      <p class="tiny" style="margin:0 0 6px">${a.pinned ? `<span class="pill warn">${esc(c.pinned)}</span> ` : ''}${!readSet.has(a.id) && ctx.user ? `<span class="bw-ann-dot" role="img" aria-label="${esc(c.annUnread || 'Unread')}" style="position:static;display:inline-block;vertical-align:middle"></span> ` : ''}<span class="mut">${fmtD(a.published_at)}</span></p>
      <h3 class="card-t" style="margin:0 0 6px"><a href="/announcements/${a.id}" style="color:var(--ink);text-decoration:none">${esc(a.title)}</a></h3>
      <p class="mut small" style="margin:0">${esc(plainExcerpt(a.body, 130))}</p></div>`, i)).join('');
  const boards = listBoards(db);
  const boardCards = boards.map((b, i) => rv(`<div class="card"><h3 class="card-t">${esc(c.boards[b.slug])}</h3>
    <p class="mut small">${esc(c.boardDesc[b.slug])}</p>
    <p class="tiny" style="margin:10px 0 0">${b.postCount} ${esc(c.postsUnit)}${b.latest ? ` · ${esc(c.latestLabel)}：<a href="/forum/post/${b.latest.id}">${esc(b.latest.title)}</a>` : ''}</p>
    <div class="btnrow" style="margin-top:12px"><a class="btn" href="/forum/${b.slug}">${esc(c.enterBoard)}</a></div></div>`, i)).join('');
  const tg = httpUrl(getSetting(db, 'communityTelegramUrl'));
  const forumUrl = httpUrl(getSetting(db, 'communityForumUrl'));
  const chanCard = (title, bodyText, url, i) => rv(`<div class="card"><h3 class="card-t">${esc(title)}</h3><p class="mut small">${esc(bodyText)}</p>
    <div class="btnrow" style="margin-top:12px">${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(c.openBtn)}</a>` : `<span class="pill">${esc(c.soon)}</span>`}</div></div>`, i);
  const forms = c.forms.map((f, i) => rv(`<div class="card"><h3 class="card-t">${esc(f[0])}</h3><p class="mut small">${esc(f[1])}</p></div>`, i)).join('');
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">COMMUNITY</p><h1 style="font-size:clamp(30px,5vw,44px);line-height:1.2;margin:0 0 12px">${esc(c.h)}</h1><p class="lede">${esc(c.sub)}</p>`, 0)}
    ${ctx.user && !prof ? rv(`<div class="card" style="margin-top:22px"><h2 class="card-t">${esc(c.handleT)}</h2><p class="mut small">${esc(c.handleSub)}</p><div class="btnrow" style="margin-top:12px"><a class="btn primary" href="/handle">${esc(c.handleClaim)}</a></div></div>`, 1) : ''}
    <section class="blk"><h2 class="sec">${esc(c.annT)}</h2>
      ${annCards || `<p class="mut small" style="margin-top:14px">${esc(c.annEmpty)}</p>`}
      <p style="margin-top:14px"><a href="/announcements">${esc(c.annAll)} →</a></p></section>
    <section class="blk"><h2 class="sec">${esc(c.forumT)}</h2><div class="grid c2" style="gap:14px;margin-top:18px">${boardCards}</div></section>
    <section class="blk"><h2 class="sec">${esc(c.groups.title)}</h2><p class="lede">${esc(c.groups.sub)}</p>
      <div class="grid c2" style="gap:14px;margin-top:18px">${listOfficialGroups(db).map(g => groupCard(db, g)).map((g, i) => rv(`<div class="card"><h3 class="card-t">${esc(groupDisplayName(ctx, g))}</h3><p class="mut small">${esc(c.groupDesc[g.slug] || '')}</p><p class="tiny" style="margin:10px 0 0">${g.memberCount} ${esc(c.groups.membersUnit)}</p></div>`, i)).join('')}</div>
      <div class="btnrow"><a class="btn primary" href="/groups">${esc(c.groups.enter)}</a><a class="btn" href="/dm">${esc(c.dm.title)}</a></div></section>
    <section class="blk"><h2 class="sec">${esc(c.formsT)}</h2><div class="grid c3" style="gap:14px;margin-top:18px">${forms}</div></section>
    ${rv(`<section class="blk"><h2 class="sec">${esc(c.rulesT)}</h2><div class="card" style="margin-top:16px"><ul style="margin:0;padding-left:18px;display:grid;gap:9px">${c.rules.map(x => `<li class="small" style="line-height:1.65">${esc(x)}</li>`).join('')}</ul></div></section>`, 3)}
    <section class="blk"><h2 class="sec">${esc(c.chanT)}</h2><div class="grid c2" style="gap:14px;margin-top:18px">
      ${chanCard(c.tgT, c.tgB, tg, 1)}
      ${chanCard(c.forumT, c.forumB, forumUrl, 2)}
    </div></section>
    ${rv(`<section class="blk"><div class="card"><h3 class="card-t">${esc(c.backT)}</h3><p class="mut small">${esc(c.backB)}</p><div class="btnrow" style="margin-top:12px"><a class="btn primary" href="${ctx.links.bute}">${esc(c.dlBtn)}</a><a class="btn" href="${ctx.links.chat}">${esc(c.chatBtn)}</a></div></div></section>`, 4)}
  </div>`;
  return ctx.html(200, shell(ctx, c.t, body));
}

// ================= Announcements =================
function annListPage(ctx) {
  const c = C(ctx);
  const anns = visibleAnnouncements(ctx.db, ctx.region, ctx.lang);
  if (ctx.user) markAnnRead(ctx.db, ctx.user.id, anns.map(a => a.id));
  const items = anns.map((a, i) => rv(`<div class="card" style="margin-top:14px" data-morph="ann:${a.id}">
    <p class="tiny" style="margin:0 0 6px">${a.pinned ? `<span class="pill warn">${esc(c.pinned)}</span> ` : ''}<span class="mut">${fmtD(a.published_at)}</span></p>
    <h2 class="card-t" style="margin:0 0 6px"><a href="/announcements/${a.id}" style="color:var(--ink);text-decoration:none">${esc(a.title)}</a></h2>
    <p class="mut small" style="margin:0">${esc(plainExcerpt(a.body, 160))}</p></div>`, i)).join('');
  const body = `<div class="wrap" style="padding-top:48px"><p class="kicker">ANNOUNCEMENTS</p>
    <h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 8px">${esc(c.annT)}</h1>
    <p class="lede">${esc(c.annSub)}</p>
    ${items || `<p class="mut" style="margin-top:20px">${esc(c.annEmpty)}</p>`}
    <p style="margin-top:22px"><a href="/">← ${esc(c.backHome)}</a></p></div>`;
  return ctx.html(200, shell(ctx, `${c.annT} · Bot Work`, body, { annDot: false }));
}

function annDetailPage(ctx, m) {
  const c = C(ctx);
  const id = Number(m[1]);
  /* loop135: detail used truthiness on the picked language row, so a
     future/garbage published_at served 200 and a drifted row
     disagreed with the list. Same predicate as the list, applied
     to the row actually shown. */
  const rows = annRows(ctx.db, id).filter(r => isAnnouncementVisible(r, ctx.region));
  const row = rows.find(r => r.lang === ctx.lang) || rows.find(r => r.lang === 'en') || rows[0];
  if (!row) return ctx.notFound();
  if (ctx.user) markAnnRead(ctx.db, ctx.user.id, [id]);
  const body = `<div class="narrow" style="padding-top:48px">
    <div data-morph-head="ann:${id}">
    <p class="tiny">${row.pinned ? `<span class="pill warn">${esc(c.pinned)}</span> ` : ''}<span class="mut">${fmtD(row.published_at)}</span></p>
    <h1 style="font-size:clamp(26px,4vw,36px);line-height:1.25;margin:8px 0 18px">${esc(row.title)}</h1>
    </div>
    <div class="bw-md">${renderMarkdown(row.body)}</div>
    <p style="margin-top:30px"><a href="/announcements" data-morph-back>← ${esc(c.annAll)}</a></p></div>`;
  return ctx.html(200, shell(ctx, `${row.title} · Bot Work`, body, { annDot: false }));
}

// ================= handle =================
function handlePage(ctx) {
  const c = C(ctx);
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  const prof = getProfile(ctx.db, ctx.user.id);
  const err = { invalid: c.handleInvalid, taken: c.handleTaken, retired: c.handleRetired, has_profile: c.handleInvalid, toolong159: c.profileTooLong159, badprofile170: c.profileBad170 /* loop170 */, badhandle236: pick('chat', ctx.lang).errBadHandle236 /* loop236 */ }[ctx.query.error] || ''; /* loop150: has_profile rendered nothing */
  const body = `<div class="narrow" style="padding-top:48px">
    <h1 style="font-size:30px;margin:0 0 8px">${esc(c.handleT)}</h1>
    <p class="lede">${esc(c.handleSub)}</p>
    ${ctx.query.saved ? `<div class="alert ok">${esc(c.saved)}</div>` : ''}
    ${err ? `<div class="alert err">${esc(err)}</div>` : ''}
    <form method="post" action="/handle" class="card" style="margin-top:22px" data-bw-enter="next" data-bw-draft="handle@u${ctx.user.id}">
      ${prof
        ? `<div class="field"><label>${esc(c.handleLabel)}</label><p class="mono" style="margin:0">@${esc(prof.handle)}</p><p class="tiny mut" style="margin-top:6px">${esc(c.handleNote)}</p></div>`
        : `<div class="field"><label for="f-handle">${esc(c.handleLabel)}</label><input id="f-handle" name="handle" required pattern="\\s*[@＠]*[A-Za-z0-9_Ａ-Ｚａ-ｚ０-９_]{3,20}\\s*" autocapitalize="off" spellcheck="false" autocomplete="off" dir="ltr" enterkeyhint="go" placeholder="${esc(c.handlePh)}"><p class="tiny mut" style="margin-top:6px">${esc(c.handleNote)}</p></div>`}
      <div class="field"><label for="f-bio">${esc(c.bio)}</label><textarea id="f-bio" name="bio" rows="3" maxlength="500" data-bw-rich-paste placeholder="${esc(c.bioPh)}">${esc(prof?.bio || '')}</textarea></div>
      <div class="field"><label for="f-links">${esc(c.links)}</label><textarea id="f-links" name="links" rows="2" maxlength="500" placeholder="${esc(c.linksPh)}">${esc(prof?.links || '')}</textarea></div>
      <button class="submit" type="submit">${esc(prof ? c.save : c.handleClaim)}</button>
    </form></div>`;
  return ctx.html(200, shell(ctx, `${c.handleT} · Bot Work`, body));
}

function handlePost(ctx) {
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  if (!isActiveUser(ctx.db, ctx.user.id)) return ctx.redirect('/handle?error=invalid');
  /* loop170: loop159 refused stated over-cap bio/links, but stated
     garbage was still silently rewritten behind saved=1 — JSON
     bio:123/true/["x"]/{} String()-coerced into the stored bio,
     bio:null/false/0 (or an absent bio/links on the edit face, or
     a lone bio[]=x key) wiped the stored value, a stated handle
     on the edit face was swallowed (the form renders no handle
     input and handles never change), and claim-face
     handle:12345/["abc"]/true was coerced into a permanently
     claimed handle. Stated non-string/bracket handle|bio|links,
     a stated handle on the edit face, or an absent bio/links on
     the edit face are refused whole (badprofile170, nothing
     written or claimed); absent bio/links on the claim face,
     empty-string clear, exact-500 and the toolong159/invalid/
     taken paths are unchanged. The normal form always sends
     string bio/links (plus handle only when claiming). */
  const prof = getProfile(ctx.db, ctx.user.id);
  const badProfile170 = ['handle', 'bio', 'links'].some((fk) =>
    Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
    || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string'))
    || (prof && (ctx.form.handle !== undefined
      || ctx.form.bio === undefined || ctx.form.links === undefined));
  if (badProfile170) return ctx.redirect('/handle?error=badprofile170');
  /* loop236: this face takes only handle/bio/links (the handle
     form POSTs exactly those plus the injected _csrf, handle
     only when claiming; no other client in the tree sends it
     more; loop170 guarded stated non-string/bracket
     handle|bio|links, a stated handle on the edit face and an
     absent bio/links there, loop159 over-cap bio/links), but
     any other stated field was swallowed and the save really
     landed behind saved=1 -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated user_id=/display_name= or
     bracket confirm[]=false / confirm[x]="0" beside a valid
     claim permanently claimed the handle (and wrote bio/links),
     the same beside a valid edit rewrote bio/links, form
     confirm=0 / confirm[]=0 likewise, and a lone stated field
     on the claim face read as invalid. Refuse whole
     (badhandle236 red line on the handle page, nothing claimed
     or saved) after the login/active gates and the loop170
     check, so a signed-out/inactive request leaks nothing;
     bracket keys of the known fields stay badprofile170,
     over-cap stays toolong159, invalid/taken/retired stay
     theirs, and a valid claim/edit with a lone _csrf is
     unchanged. Non-object/malformed JSON bodies are folded to
     {} by readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form236 = ctx.form || {};
  const known236 = ['handle', 'bio', 'links'];
  if (Object.keys(form236).some((k236) => k236 !== '_csrf' && !known236.includes(k236)
      && !known236.some((fk236) => k236.startsWith(fk236 + '['))))
    return ctx.redirect('/handle?error=badhandle236');
  /* loop159: the form states maxlength=500 for bio/links, but a
     longer stated value was silently truncated and reported saved
     (and on the claim path the handle was claimed first). Reject
     before any write; exactly 500 still saves whole. */
  if (String(ctx.form.bio || '').length > 500 || String(ctx.form.links || '').length > 500) {
    return ctx.redirect('/handle?error=toolong159');
  }
  const bio = truncateChars(String(ctx.form.bio || ''), 500); /* loop137 */
  const links = truncateChars(String(ctx.form.links || ''), 500);
  if (prof) { /* loop170: prof read once, above the guard */
    ctx.db.prepare('UPDATE community_profiles SET bio = ?, links = ? WHERE user_id = ?').run(bio, links, ctx.user.id);
    ctx.clearDraftCookie(`handle@u${ctx.user.id}`); /* loopnight102 */
  return ctx.redirect('/handle?saved=1');
  }
  try {
    claimHandle(ctx.db, ctx.user.id, ctx.form.handle);
  } catch (e) {
    return ctx.redirect(`/handle?error=${encodeURIComponent(e.message)}`);
  }
  ctx.db.prepare('UPDATE community_profiles SET bio = ?, links = ? WHERE user_id = ?').run(bio, links, ctx.user.id);
  ctx.clearDraftCookie(`handle@u${ctx.user.id}`); /* loopnight102 */
  return ctx.redirect('/handle?saved=1');
}

// ================= Forum =================
function authorText(ctx, userId) {
  const c = C(ctx);
  if (!userId) return c.deletedUser;
  const a = authorOf(ctx.db, userId);
  if (!a) return c.deletedUser;
  return '@' + a.handle + (a.display_name && a.display_name !== a.handle ? ` · ${a.display_name}` : '');
}
function boardNameOf(ctx, boardId) {
  /* loop137: postRow called listBoards() (1 + 2-per-board queries)
     for every row — a 20-row board page ran ~180 queries to print
     four board names. Cache the slug map on the request ctx. */
  if (!ctx._boardSlugs137) ctx._boardSlugs137 = new Map(listBoards(ctx.db).map(b => [b.id, b.slug]));
  const slug = ctx._boardSlugs137.get(boardId);
  return slug ? (C(ctx).boards[slug] || slug) : '';
}
const readMins = (body) => Math.max(1, Math.round(String(body || '').length / 400));
function postRow(ctx, p, i = 0) {
  const c = C(ctx);
  const excerpt = String(p.body || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  return rv(`<a class="post-card" href="/forum/post/${p.id}" data-morph="post:${p.id}">
    <span class="pc-tag">${esc(boardNameOf(ctx, p.board_id))}</span>${p.pinned ? ` <span class="pill warn">${esc(c.pinned)}</span>` : ''}${p.solved ? ` <span class="pill">${esc(c.solved)}</span>` : ''}
    <div class="pc-t">${esc(p.title)}</div>
    ${excerpt ? `<div class="pc-x">${esc(excerpt)}</div>` : ''}
    <div class="pc-m"><span>${esc(authorText(ctx, p.user_id))}</span><span>${fmtD(p.created_at)}</span><span>${p.reply_count ?? 0} ${esc(c.repliesUnit)}</span><span>${readMins(p.body)} ${esc(c.groups.readUnit)}</span></div>
  </a>`, i);
}
const fabPost = (ctx, boardSlug) => ctx.user
  ? `<a class="fab-post" href="/forum/new${boardSlug ? `?board=${boardSlug}` : ''}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg><span class="fb-tx">${esc(C(ctx).newPost)}</span></a>` : '';

function forumIndexPage(ctx) {
  const c = C(ctx);
  const boards = listBoards(ctx.db);
  const cards = boards.map((b, i) => rv(`<div class="card"><h3 class="card-t">${esc(c.boards[b.slug])}</h3>
    <p class="mut small">${esc(c.boardDesc[b.slug])}</p>
    <p class="tiny" style="margin:10px 0 0">${b.postCount} ${esc(c.postsUnit)}</p>
    <div class="btnrow" style="margin-top:12px"><a class="btn" href="/forum/${b.slug}">${esc(c.enterBoard)}</a>
    <a class="btn" href="/forum/new?board=${b.slug}">${esc(c.newPost)}</a></div></div>`, i)).join('');
  const latest = ctx.db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM forum_replies r WHERE r.post_id = p.id AND r.deleted_at IS NULL) AS reply_count
    FROM forum_posts p WHERE p.deleted_at IS NULL ORDER BY p.id DESC LIMIT 10`).all();
  const body = `<div class="wrap" style="padding-top:48px"><p class="kicker">FORUM</p>
    <h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 8px">${esc(c.forumT)}</h1>
    <p class="lede">${esc(c.forumSub)}</p>
    <div class="grid c2" style="gap:14px;margin-top:22px">${cards}</div>
    <section class="blk"><h2 class="sec">${esc(c.latestPosts)}</h2><div style="margin-top:4px">
    ${latest.map((p, i) => postRow(ctx, p, i)).join('') || `<p class="mut small">${esc(c.noPosts)}</p>`}</div></section></div>
    ${fabPost(ctx, '')}`;
  return ctx.html(200, shell(ctx, `${c.forumT} · Bot Work`, body, { bodyClass: ctx.user ? 'bw-has-fab' : '' }));
}

function boardPage(ctx, m) {
  const c = C(ctx);
  const board = getBoard(ctx.db, m[1]);
  if (!board) return ctx.notFound();
  const pageNo = Math.min(1000000, Math.max(1, Math.floor(Number(ctx.query.page)) || 1)); /* loopnight40: |0 wrapped page>=2^31 back to 1 and disagreed with listPosts' clamp */
  const { rows, total, pages, pageNo: pageNo92 } = listPosts(ctx.db, board.id, pageNo); /* loopnight92 clamped */
  /* loopnight16: pager rendered one link per page — a board with
     100k posts emitted 5000 links. Window around the current page. */
  const pagerNums = [...new Set([1, 2, pageNo92 - 1, pageNo92, pageNo92 + 1, pages - 1, pages].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  const pager = pages > 1 ? `<p class="small" style="margin-top:14px">${pagerNums.map((n, i) =>
    `${i && n > pagerNums[i - 1] + 1 ? '… ' : ''}<a class="pill ${pageNo92 === n ? 'warn' : ''}" style="text-decoration:none" href="/forum/${board.slug}?page=${n}"${pageNo92 === n ? ' aria-current="page"' : ''}>${n}</a>`).join(' ')}</p>` : '';
  const body = `<div class="wrap" style="padding-top:48px">
    <p class="tiny"><a href="/forum">← ${esc(c.forumT)}</a></p>
    <h1 style="font-size:clamp(26px,4vw,36px);margin:6px 0 8px">${esc(c.boards[board.slug])}</h1>
    <p class="lede">${esc(c.boardDesc[board.slug])}</p>
    <div class="btnrow" style="margin-top:16px"><a class="btn primary" href="/forum/new?board=${board.slug}">${esc(c.newPost)}</a></div>
    <div style="margin-top:8px">${rows.map((p, i) => postRow(ctx, p, i)).join('') || `<p class="mut small">${esc(c.noPosts)}</p>`}</div>
    ${fabPost(ctx, board.slug)}
    ${pager}
    <p class="tiny mut" style="margin-top:14px">${total} ${esc(c.postsUnit)}</p></div>`;
  return ctx.html(200, shell(ctx, `${c.boards[board.slug]} · Bot Work`, body, { bodyClass: ctx.user ? 'bw-has-fab' : '' }));
}

function shareMetaHtml(ctx, post) {
  const c = C(ctx);
  let meta = {};
  try { meta = JSON.parse(post.meta || '{}'); } catch { meta = {}; }
  const rows = [];
  const f = c.shareFields;
  if (meta.name) rows.push(`<tr><th>${esc(f.name)}</th><td>${esc(meta.name)}</td></tr>`);
  if (meta.version) rows.push(`<tr><th>${esc(f.version)}</th><td>${esc(meta.version)}</td></tr>`);
  if (meta.link && httpUrl(meta.link)) rows.push(`<tr><th>${esc(f.link)}</th><td><a href="${esc(meta.link)}" target="_blank" rel="noopener noreferrer">${esc(meta.link)}</a></td></tr>`);
  if (meta.slot) rows.push(`<tr><th>${esc(f.slot)}</th><td>${esc(meta.slot)}</td></tr>`);
  if (meta.fingerprint) rows.push(`<tr><th>${esc(f.fingerprint)}</th><td class="mono">${esc(meta.fingerprint)}</td></tr>`);
  return rows.length ? `<div class="card" style="margin-top:16px"><table class="tbl"><tbody>${rows.join('')}</tbody></table></div>` : '';
}

function threadPage(ctx, m) {
  const c = C(ctx);
  const post = getPost(ctx.db, m[1]);
  if (!post) return ctx.notFound();
  const board = ctx.db.prepare('SELECT * FROM forum_boards WHERE id = ?').get(post.board_id);
  if (!board) return ctx.notFound(); /* loop137: orphan board_id crashed the thread (and deleted-post) page on board.slug */
  if (post.deleted_at) {
    const body = `<div class="narrow" style="padding-top:56px"><div class="card"><p>${esc(c.deletedPost)}</p>
      <p style="margin-top:14px"><a href="/forum/${board.slug}">← ${esc(c.boards[board.slug])}</a></p></div></div>`;
    return ctx.html(200, shell(ctx, `${c.deletedPost} · Bot Work`, body));
  }
  const replies = listReplies(ctx.db, post.id);
  const mine = ctx.user && post.user_id === ctx.user.id;
  const isHelp = board.slug === 'help';
  const replyHtml = replies.map((r, i) => r.deleted_at
    ? rv(`<div class="card" style="margin-top:12px"><p class="mut small" style="margin:0">${esc(c.deletedReply)}</p></div>`, i)
    : rv(`<div class="card" style="margin-top:12px">
        <p class="tiny" style="margin:0 0 8px">${authorHtml(ctx, r.user_id)} · ${fmtD(r.created_at)}</p>
        <div class="bw-md">${bodyHtml(ctx, r.body)}</div>
        ${ctx.user && r.user_id !== ctx.user.id ? `<p style="margin:10px 0 0"><a class="small" href="/report?kind=reply&ref=${r.id}&back=${encodeURIComponent(`/forum/post/${post.id}`)}">${esc(c.report)}</a></p>` : ''}
      </div>`, i)).join('');
  const body = `<div class="narrow" style="padding-top:44px">
    <div data-morph-head="post:${post.id}">
    <p class="tiny"><a href="/forum/${board.slug}" data-morph-back>← ${esc(c.boards[board.slug])}</a></p>
    <h1 style="font-size:clamp(24px,3.6vw,32px);line-height:1.3;margin:8px 0 10px">${esc(post.title)}</h1>
    <p class="tiny">${authorHtml(ctx, post.user_id)} · ${fmtD(post.created_at)}${post.solved ? ` · <span class="pill">${esc(c.solved)}</span>` : ''}${post.pinned ? ` · <span class="pill warn">${esc(c.pinned)}</span>` : ''}</p>
    </div>
    ${shareMetaHtml(ctx, post)}
    <div class="card" style="margin-top:16px"><div class="bw-md">${bodyHtml(ctx, post.body)}</div>
      <div style="display:flex;gap:16px;margin-top:14px;flex-wrap:wrap">
      ${ctx.user && !mine ? `<a class="small" href="/report?kind=post&ref=${post.id}&back=${encodeURIComponent(`/forum/post/${post.id}`)}">${esc(c.report)}</a>` : ''}
      ${mine && isHelp ? `<form class="inline-form" method="post" action="/forum/post/${post.id}/solved"><input type="hidden" name="want" value="${post.solved ? '0' : '1'}"><button class="btn sm" type="submit">${esc(post.solved ? c.unsolve : c.markSolved)}</button></form>` : ''}
      </div></div>
    ${ctx.query.flash === 'reported' ? `<div class="alert ok">${esc(c.reportDone)}</div>` : ''}
    ${ctx.query.error === 'solvednotdone150' ? `<div class="alert err">${esc(c.solvedNotDone150)}</div>` : ''}
    ${ctx.query.error === 'badsolved183' ? `<div class="alert err">${esc(c.errBadSolved183)}</div>` : ''}
    ${ctx.query.error === 'badsolved230' ? `<div class="alert err">${esc(pick('chat', ctx.lang).errBadSolved230)}</div>` : ''} /* loop230 */
    <h2 class="sec" style="margin-top:30px">${esc(c.repliesT)}（${countReplies(ctx.db, post.id)}）</h2>
    ${replyHtml || `<p class="mut small">${esc(c.noReplies)}</p>`}
    ${ctx.user
      ? `<form method="post" action="/forum/post/${post.id}/reply" class="card" style="margin-top:18px" data-bw-draft="reply:${post.id}@u${ctx.user.id}">
          <div class="field" style="margin-top:0"><label for="f-reply">${esc(c.replyT)}</label>
          <textarea id="f-reply" name="body" rows="4" required maxlength="${BODY_MAX}" data-bw-rich-paste placeholder="${esc(c.replyPh)}"></textarea></div>
          ${ctx.query.error === 'empty' ? `<div class="alert err">${esc(c.errEmpty)}</div>` : ''}
          ${ctx.query.error === 'long' ? `<div class="alert err">${esc(c.errLong)}</div>` : ''}
          ${ctx.query.error === 'badpost171' ? `<div class="alert err">${esc(c.postBad171)}</div>` : ''}
          ${ctx.query.error === 'badreply234' ? `<div class="alert err">${esc(pick('chat', ctx.lang).errBadReply234)}</div>` : ''} /* loop234 */
          ${ctx.query.error === 'rate' ? `<div class="alert err">${esc(c.groups.errRate)}</div>` : '' /* loop135: was literal text in the page */}
          <button class="submit" type="submit">${esc(c.replyBtn)}</button></form>`
      : `<div class="card" style="margin-top:18px"><p class="mut small" style="margin:0"><a href="${ctx.links.auth}/">${esc(c.loginToPost)}</a></p></div>`}
  </div>`;
  return ctx.html(200, shell(ctx, `${post.title} · Bot Work`, body));
}

function newPostPage(ctx) {
  const c = C(ctx);
  const u = gateWrite(ctx);
  if (!u) return;
  if (!getProfile(ctx.db, u.id)) return ctx.redirect('/handle');
  const board = getBoard(ctx.db, ctx.query.board) || (ctx.query.board ? null : getBoard(ctx.db, 'discussion'));
  if (!board) return ctx.notFound(); /* loop137: ?board=<typo> silently composed into discussion */
  const isShare = board.slug === 'share';
  const f = c.shareFields;
  const body = `<div class="narrow" style="padding-top:48px">
    <p class="tiny"><a href="/forum/${board.slug}">← ${esc(c.boards[board.slug])}</a></p>
    <h1 style="font-size:30px;margin:6px 0 14px">${esc(c.newPost)} · ${esc(c.boards[board.slug])}</h1>
    ${ctx.query.error === 'empty' ? `<div class="alert err">${esc(c.errEmpty)}</div>` : ''}
    ${ctx.query.error === 'long' ? `<div class="alert err">${esc(c.errLong)}</div>` : ''}
    ${ctx.query.error === 'badmeta167' ? `<div class="alert err">${esc(c.shareBadMeta167)}</div>` : ''}
    ${ctx.query.error === 'badpost171' ? `<div class="alert err">${esc(c.postBad171)}</div>` : ''}
    ${ctx.query.error === 'badnew235' ? `<div class="alert err">${esc(pick('chat', ctx.lang).errBadNewPost235)}</div>` : ''} /* loop235 */
          ${ctx.query.error === 'rate' ? `<div class="alert err">${esc(c.groups.errRate)}</div>` : '' /* loop135: was literal text in the page */}
    <form method="post" action="/forum/new" class="card" data-bw-enter="next" data-bw-draft="post:${board.slug}@u${u.id}" data-bw-draft-legacy="bw-draft-post-${board.slug}@u${u.id}" data-bw-draft-note="${esc(c.groups.draftSaved)}" data-bw-draft-full="${esc(c.storageFull)}">
      <input type="hidden" name="board" value="${esc(board.slug)}">
      <div class="field" style="margin-top:0"><label for="f-title">${esc(c.postTitle)}</label>
        <input id="f-title" name="title" autocomplete="off" required maxlength="${TITLE_MAX}" placeholder="${esc(c.titlePh)}"></div>
      ${isShare ? `
      <div class="field"><label for="f-mname">${esc(f.name)}</label><input id="f-mname" name="m_name" maxlength="120" autocomplete="off"></div>
      <div class="field"><label for="f-mver">${esc(f.version)}</label><input id="f-mver" name="m_version" maxlength="60" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
      <div class="field"><label for="f-mlink">${esc(f.link)}</label><input id="f-mlink" name="m_link" maxlength="500" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="https://"></div>
      <div class="field"><label for="f-mslot">${esc(f.slot)}</label><input id="f-mslot" name="m_slot" maxlength="120" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
      <div class="field"><label for="f-mfp">${esc(f.fingerprint)}</label><input id="f-mfp" name="m_fingerprint" maxlength="200" autocapitalize="off" spellcheck="false" autocomplete="off"></div>` : ''}
      <div class="field"><label for="f-body">${esc(c.postBody)}</label>
        <div class="md-tools" data-mdtools role="toolbar">
          <button type="button" data-md="bold" title="${esc(c.mdBold148)} (**…**)" aria-label="${esc(c.mdBold148)}"><b>B</b></button>
          <button type="button" data-md="italic" title="${esc(c.mdItalic148)} (*…*)" aria-label="${esc(c.mdItalic148)}"><i>I</i></button>
          <button type="button" data-md="code" title="${esc(c.mdCode148)} (\`…\`)" aria-label="${esc(c.mdCode148)}">&lt;/&gt;</button>
          <button type="button" data-md="link" title="${esc(c.mdLink148)} ([…](url))" aria-label="${esc(c.mdLink148)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.5 5.4"/><path d="M14 10a5 5 0 0 0-7.1 0L4.1 12.8a5 5 0 0 0 7.1 7.1l1.3-1.3"/></svg></button>
          <button type="button" data-md="quote" title="${esc(c.mdQuote148)} (&gt; …)" aria-label="${esc(c.mdQuote148)}">”</button>
        </div>
        <textarea id="f-body" name="body" rows="10" required maxlength="${BODY_MAX}" data-bw-rich-paste placeholder="${esc(c.bodyPh)}"></textarea>
        <div class="ed-meta"><span data-draft-note></span><span><span data-charcount>0</span> ${esc(c.groups.charsUnit)} / ${BODY_MAX}</span></div></div>
      <button class="submit" type="submit">${esc(c.publish)}</button>
    </form></div>
  <script>
  (function () {
    var ta = document.getElementById('f-body'), title = document.getElementById('f-title');
    var cc = document.querySelector('[data-charcount]');
    /* loopnight102: draft save/restore moved to the shared app.js
       engine (data-bw-draft on the form) — the old inline copy only
       covered title+body (share fields were lost), and it deleted
       the draft on submit, so a validation bounce (empty/too long)
       returned to an empty editor. Success now clears via the
       bw_draft_clear cookie; the char count follows the restore
       input event the engine dispatches. */
    function sync() { cc.textContent = ta.value.length; }
    ta.addEventListener('input', sync); sync();
    document.querySelectorAll('[data-md]').forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-md');
        var s = ta.selectionStart || 0, e = ta.selectionEnd || 0, sel = ta.value.slice(s, e) || 'text';
        var rep = sel, off = 0;
        if (kind === 'bold') { rep = '**' + sel + '**'; off = 2; }
        else if (kind === 'italic') { rep = '*' + sel + '*'; off = 1; }
        else if (kind === 'code') { rep = '\`' + sel + '\`'; off = 1; }
        else if (kind === 'link') { rep = '[' + sel + '](https://)'; off = rep.length - 1; }
        else if (kind === 'quote') { rep = '> ' + sel; off = 2; }
        ta.setRangeText(rep, s, e, 'end');
        ta.focus();
        try { ta.setSelectionRange(s + off, s + off + sel.length); } catch (err) {}
        sync();
      });
    });
  })();
  </script>`;
  return ctx.html(200, shell(ctx, `${c.newPost} · Bot Work`, body));
}

function newPostSubmit(ctx) {
  const prof = gateProfile(ctx);
  if (!prof) return;
  /* loop171: loop167 refused stated garbage share meta (m_*),
     but title/body/board were still String()-coerced behind a
     published post — JSON title:123/true/["x"]/{} stored
     "123"/"true"/"x"/"[object Object]" (body likewise),
     board:["share"] coerced into the share board, stated
     board:null/false/0/"" silently defaulted to discussion,
     and stated board[]/title[]/body[] bracket keys beside
     valid values were ignored. Stated non-string/bracket
     board|title|body (incl. stated empty board) is refused
     whole (badpost171, nothing published); absent board
     (discussion default), absent/empty title/body (empty),
     over-cap (long), unknown board string (404) and
     badmeta167 are unchanged. The normal form always sends
     string board (hidden slug)/title/body. */
  const badPost171 = ['board', 'title', 'body'].some((fk) =>
    Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
    || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string'))
    || ctx.form.board === '';
  if (badPost171) {
    const b171 = typeof ctx.form.board === 'string' && ctx.form.board
      ? getBoard(ctx.db, ctx.form.board) : null;
    return ctx.redirect(`/forum/new?board=${b171 ? b171.slug : 'discussion'}&error=badpost171`);
  }
  const board = getBoard(ctx.db, ctx.form.board) || (ctx.form.board ? null : getBoard(ctx.db, 'discussion'));
  if (!board) return ctx.notFound(); /* loop137: stale/typo board silently posted to discussion, share meta dropped */
  /* loop235: this face takes only board/title/body plus the
     share m_* fields (the new-post form POSTs exactly those
     plus the injected _csrf; no other client in the tree sends
     it more; loop171 guarded stated non-string/bracket
     board|title|body and loop167 stated garbage m_*), but any
     other stated field was swallowed and the post was really
     published behind the plain post redirect -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     user_id=/pinned=/solved= or bracket confirm[]=false /
     confirm[x]="0" beside a valid title/body and form
     confirm=0 / confirm[]=0 published with the stated
     negation/garbage dropped, and a lone stated field with
     no title/body read as empty. Refuse whole (badnew235 red
     line on the new-post page, nothing published) after the
     profile gate, the loop171 check and the board check, so
     a signed-out/profile-less/unknown-board request leaks
     nothing; bracket keys of the known fields stay
     badpost171/badmeta167, absent/empty title/body stays
     empty, over-cap stays long, and a valid post (incl.
     empty m_* on a non-share board, share meta on share)
     with a lone _csrf is unchanged. Non-object/malformed
     JSON bodies are folded to {} by readBody in server.js
     (outside this tree) and stay indistinguishable from
     empty. */
  const form235 = ctx.form || {};
  const known235 = ['board', 'title', 'body', 'm_name', 'm_version', 'm_link', 'm_slot', 'm_fingerprint'];
  if (Object.keys(form235).some((k235) => k235 !== '_csrf' && !known235.includes(k235)
      && !known235.some((fk235) => k235.startsWith(fk235 + '['))))
    return ctx.redirect(`/forum/new?board=${board.slug}&error=badnew235`);
  const title = String(ctx.form.title || '').trim();
  const text = String(ctx.form.body || '').trim();
  if (!title || !text) return ctx.redirect(`/forum/new?board=${board.slug}&error=empty`);
  if (title.length > TITLE_MAX || text.length > BODY_MAX) return ctx.redirect(`/forum/new?board=${board.slug}&error=long`);
  /* loop167: the share form states per-field maxlengths
     (name 120 / version 60 / link 500 / slot 120 / fingerprint
     200), but every field was String()-coerced and truncated to
     a uniform 500 behind a published post: an over-cap name was
     stored whole up to 500, longer values were cut, JSON
     123/true/["x"]/{}/null became stored text or vanished, a
     stated m_name[]=x key was ignored, and stated share fields
     on a non-share board were silently dropped. Stated garbage
     is now refused whole (badmeta167, nothing published);
     absent/empty/exact-cap fields and the empty/long/rate
     paths are unchanged. Raw length is judged, as maxlength
     counts it; the stored value keeps the existing trim. */
  const SHARE_META167 = [['m_name', 'name', 120], ['m_version', 'version', 60], ['m_link', 'link', 500], ['m_slot', 'slot', 120], ['m_fingerprint', 'fingerprint', 200]];
  const badMeta167 = Object.keys(ctx.form).some((k) => SHARE_META167.some(([fk]) => k.startsWith(fk + '[')))
    || SHARE_META167.some(([fk, , cap]) => {
      const v = ctx.form[fk];
      return v !== undefined && (typeof v !== 'string' || v.length > cap || (board.slug !== 'share' && v.trim() !== ''));
    });
  if (badMeta167) return ctx.redirect(`/forum/new?board=${board.slug}&error=badmeta167`);
  const meta = {};
  if (board.slug === 'share') {
    for (const [formKey, metaKey] of SHARE_META167) {
      const v = (ctx.form[formKey] || '').trim();
      if (v) meta[metaKey] = v;
    }
  }
  let post;
  try {
    post = createPost(ctx.db, { boardId: board.id, userId: ctx.user.id, title, body: text, meta });
  } catch (e) {
    if (e.message === 'rate_limited') return ctx.redirect(`/forum/new?board=${board.slug}&error=rate`); /* loopcont20 */
    throw e;
  }
  /* loopcont20: @mentions finally notify (stored-but-unread since
     phase 1). Best effort, same ledger as group invites. */
  for (const uid20 of post._mentions20 || []) {
    try { notify(ctx.db, uid20, 'forum_mention', 'You were mentioned', 'Someone mentioned you in a forum post. Open the forum to read it.', String(post.id)); } catch { /* best effort */ }
  }
  ctx.clearDraftCookie(`post:${board.slug}@u${ctx.user.id}`); /* loopnight102 */
  return ctx.redirect(`/forum/post/${post.id}`);
}

function replySubmit(ctx, m) {
  const prof = gateProfile(ctx);
  if (!prof) return;
  const post = getPost(ctx.db, m[1]);
  if (!post || post.deleted_at) return ctx.notFound();
  /* loop234: this face takes only body (the thread reply form
     POSTs exactly that plus the injected _csrf; no other client
     in the tree sends it more; loop171 guarded stated
     non-string/bracket body), but any other stated field was
     swallowed and the reply was really published behind the
     plain post redirect -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated user_id=/post_id= or bracket
     confirm[]=false / confirm[x]="0" beside a valid body and
     form confirm=0 / confirm[]=0 published with the stated
     negation/garbage dropped, and a lone stated field with no
     body read as empty. Refuse whole (badreply234 red line on
     the post, nothing replied) after the profile gate and the
     post check and before the loop171 check, so a signed-out/
     profile-less/missing-post request leaks nothing; body[
     bracket keys and stated non-string body stay badpost171,
     absent/empty body stays empty, over-cap stays long, and a
     valid body with a lone _csrf is unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay indistinguishable
     from empty. */
  const form234 = ctx.form || {};
  if (Object.keys(form234).some((k234) => k234 !== 'body' && k234 !== '_csrf'
      && !k234.startsWith('body[')))
    return ctx.redirect(`/forum/post/${post.id}?error=badreply234`);
  /* loop171: stated non-string/bracket reply body was
     String()-coerced and published ("[object Object]" etc.)
     or ignored beside a valid body; refuse whole
     (badpost171, nothing replied). Absent/empty (empty) and
     over-cap (long) are unchanged. */
  if (Object.keys(ctx.form).some((k) => k.startsWith('body['))
      || (ctx.form.body !== undefined && typeof ctx.form.body !== 'string'))
    return ctx.redirect(`/forum/post/${post.id}?error=badpost171`);
  const text = String(ctx.form.body || '').trim();
  if (!text) return ctx.redirect(`/forum/post/${post.id}?error=empty`);
  if (text.length > BODY_MAX) return ctx.redirect(`/forum/post/${post.id}?error=long`); /* loop137: said 'empty' for an over-long reply */
  let reply20;
  try {
    reply20 = createReply(ctx.db, { postId: post.id, userId: ctx.user.id, body: text });
  } catch (e) {
    if (e.message === 'rate_limited') return ctx.redirect(`/forum/post/${post.id}?error=rate`); /* loopcont20 */
    if (e.message === 'gone') return ctx.notFound(); /* loop135: post deleted between check and insert */
    throw e;
  }
  for (const uid20 of reply20._mentions20 || []) { /* loopcont20 */
    try { notify(ctx.db, uid20, 'forum_mention', 'You were mentioned', 'Someone mentioned you in a forum reply. Open the forum to read it.', String(post.id)); } catch { /* best effort */ }
  }
  ctx.clearDraftCookie(`reply:${post.id}@u${ctx.user.id}`); /* loopnight102 */
  return ctx.redirect(`/forum/post/${post.id}`);
}

function solvedSubmit(ctx, m) {
  const u = gateWrite(ctx);
  if (!u) return;
  const post = getPost(ctx.db, m[1]);
  if (!post || post.deleted_at) return ctx.notFound();
  const board = ctx.db.prepare('SELECT slug FROM forum_boards WHERE id = ?').get(post.board_id);
  /* loop150: non-author / non-help solved POST bounced to the post
     exactly like a landed toggle. */
  if (!(post.user_id === u.id && board?.slug === 'help')) return ctx.redirect(`/forum/post/${post.id}?error=solvednotdone150`);
  /* loop230: this face takes only the hidden want="1"/"0"
     field (the help-post solved form POSTs exactly that plus
     the injected _csrf; no other client in the tree sends it
     more; loop183 guarded stated non-string/bracket want and
     loop152 garbage want strings), but any other stated field
     was swallowed and solved was really rewritten behind the
     plain post redirect -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true or solved:false beside want="1" marked
     the post solved with the stated negation/garbage
     dropped, confirm=true beside want="0" unmarked it the
     same way, bracket keys confirm[]=false / confirm[x]="0"
     and form confirm=0 / confirm[]=0 did the same, and a
     lone stated field with no want at all flipped solved
     like the old cached shell. Refuse whole (badsolved230
     red line on the post, solved and updated_at unchanged)
     after the author/help gate and before the loop183 check,
     so signed-out/non-author/non-help requests leak nothing;
     want[] bracket keys and stated non-string want stay
     badsolved183, garbage want strings stay
     solvednotdone150, and want="1"/"0" (or a clean missing
     want keeping the old flip) with a lone _csrf are
     unchanged. Non-object/malformed JSON bodies are folded
     to {} by readBody in server.js (outside this tree) and
     stay indistinguishable from empty (missing want flip). */
  const form230 = ctx.form || {};
  if (Object.keys(form230).some((k230) => k230 !== 'want' && k230 !== '_csrf'
      && !k230.startsWith('want[')))
    return ctx.redirect(`/forum/post/${post.id}?error=badsolved230`);
  { /* loop137: direct POST marked discussion/share posts solved; UI only offers it on help */
    /* loopnight44: desired-state from the form — a resubmitted
       (back-button / weak-net retry) form flipped solved back.
       Bare flip stays for old cached pages without the field. */
    /* loop183: loop152 refused a stated garbage want string,
       but a stated non-string want was still String()-coerced
       and really wrote (["1"]/1 -> solved=1, ["0"]/0 ->
       solved=0), stated null/true/false/{} fell into the
       generic solvednotdone150 line, and a bracket key
       (want[]=0 beside want=1, or want[]=1 alone flipping)
       was ignored and the write landed anyway. Refuse whole
       (badsolved183, nothing written) after the author/help
       gate and before the want logic; a missing want keeps
       the old flip, "1"/"0" keep desired-state, garbage
       strings keep solvednotdone150, and non-author/non-help/
       signed-out behaviour is unchanged. The client always
       sends a string want. */
    const form183 = ctx.form || {};
    if (Object.keys(form183).some((k183) => k183.startsWith('want['))
        || (form183.want !== undefined && typeof form183.want !== 'string'))
      return ctx.redirect(`/forum/post/${post.id}?error=badsolved183`);
    const want = String(ctx.form.want ?? '');
    /* loop152: a stated garbage want flipped solved like the
       bare old-shell form. Missing keeps the flip; garbage is
       the existing not-done line, no write. */
    if (ctx.form.want !== undefined && want !== '1' && want !== '0')
      return ctx.redirect(`/forum/post/${post.id}?error=solvednotdone150`);
    ctx.db.prepare('UPDATE forum_posts SET solved = ?, updated_at = ? WHERE id = ?')
      .run(want === '1' ? 1 : want === '0' ? 0 : (post.solved ? 0 : 1), Date.now(), post.id);
  }
  return ctx.redirect(`/forum/post/${post.id}`);
}

// ================= Reports =================
const REPORT_KINDS = ['post', 'reply', 'gmsg'];
const reportBack = (v) => (/^\/forum\/post\/\d+$/.test(String(v || '')) || /^\/groups\/\d+$/.test(String(v || ''))) ? String(v) : '/forum';
function reportPage(ctx) {
  const c = C(ctx);
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  const kind = REPORT_KINDS.includes(ctx.query.kind) ? ctx.query.kind : 'post';
  const ref = Number(ctx.query.ref || 0);
  const back = reportBack(ctx.query.back);
  const body = `<div class="narrow" style="padding-top:48px">
    <h1 style="font-size:28px;margin:0 0 8px">${esc(c.reportT)}</h1>
    <p class="lede">${esc(c.reportSub)}</p>
    ${ctx.query.error === 'gone' ? `<div class="alert err">${esc(c.reportGone)}</div>` : ''}
    ${ctx.query.error === 'badreason166' ? `<div class="alert err">${esc(c.reportBadReason166)}</div>` : ''}
    ${ctx.query.error === 'badreport188' ? `<div class="alert err">${esc(c.errBadReport188)}</div>` : ''} /* loop188 */
    ${ctx.query.error === 'badreport233' ? `<div class="alert err">${esc(pick('chat', ctx.lang).errBadReport233)}</div>` : ''} /* loop233 */
    ${ctx.query.error === 'rate' ? `<div class="alert err">${esc(c.groups.errRate)}</div>` : ''}
    <form method="post" action="/report" class="card" style="margin-top:20px" data-bw-draft="report:${kind}:${ref}@u${ctx.user.id}">
      <input type="hidden" name="kind" value="${kind}">
      <input type="hidden" name="ref" value="${ref}">
      <input type="hidden" name="back" value="${esc(back)}">
      <div class="field" style="margin-top:0"><label for="f-reason">${esc(c.reportReason)}</label>
        <textarea id="f-reason" name="reason" rows="4" maxlength="500" placeholder="${esc(c.reportPh)}"></textarea></div>
      <button class="submit" type="submit">${esc(c.reportSend)}</button>
    </form></div>`;
  return ctx.html(200, shell(ctx, `${c.reportT} · Bot Work`, body));
}

function reportSubmit(ctx) {
  const u = gateWrite(ctx);
  if (!u) return;
  /* loop233: this face takes only kind/ref/back/reason (the
     /report form POSTs exactly those plus the injected _csrf;
     no other client in the tree sends it more; loop188 guarded
     stated non-string/bracket kind/ref/back, loop166 reason,
     loop156 garbage kind/ref), but any other stated field was
     swallowed and the report row was really filed behind
     flash=reported -- JSON confirm:false/"0"/0/null/["yes"]/
     {}/true, a stated reporter_id= or bracket
     confirm[]=false / confirm[x]="0" beside a valid
     kind/ref/reason and form confirm=0 / confirm[]=0 filed
     with the stated negation/garbage dropped, and a lone
     stated field with no kind/ref read as gone. Refuse whole
     (badreport233 red line on /report, nothing filed) after
     the write gate and before the loop188 check, so a
     signed-out/blocked request leaks nothing;
     kind[/ref[/back[/reason[ bracket keys and stated
     non-string values stay badreport188/badreason166,
     garbage kind/ref stays gone, a garbage back string keeps
     the /forum fallback, and valid kind/ref/back/reason,
     absent back/reason and exact-500 reason with a lone
     _csrf are unchanged. Non-object/malformed JSON bodies
     are folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. */
  const form233 = ctx.form || {};
  if (Object.keys(form233).some((k233) => k233 !== 'kind' && k233 !== 'ref'
      && k233 !== 'back' && k233 !== 'reason' && k233 !== '_csrf'
      && !k233.startsWith('kind[') && !k233.startsWith('ref[')
      && !k233.startsWith('back[') && !k233.startsWith('reason['))) {
    const kind233 = REPORT_KINDS.includes(form233.kind) ? form233.kind : 'post';
    const ref233 = typeof form233.ref === 'string' && /^[1-9]\d*$/.test(form233.ref.trim())
      ? Number(form233.ref) : 0;
    const back233 = typeof form233.back === 'string' ? reportBack(form233.back) : '/forum';
    return ctx.redirect(`/report?kind=${kind233}&ref=${ref233}&back=${encodeURIComponent(back233)}&error=badreport233`);
  }
  /* loop188: loop166 guarded reason, but stated non-string
     kind/ref/back were still coerced/swallowed -- ref:["<id>"]/
     [["<id>"]]/<id> folded through Number()+String() and really
     filed a report behind flash=reported, back:["/forum/post/<id>"]
     String()-coerced into the success redirect, back:123/null/{}
     silently fell back to /forum behind the same flash, stated
     kind:123/null/true/{} and ref:null/true/{} fell into the
     generic gone line, and a bracket key (kind[]/ref[]/back[]
     beside valid values) was ignored and the report landed
     anyway. Refuse whole (badreport188, no report row) after the
     write gate and before the kind/ref/back logic; valid form/
     JSON strings, absent back/reason, garbage strings (gone),
     garbage back string (/forum fallback), bad reason
     (badreason166) and signed-out behaviour are unchanged. The
     form always sends string kind/ref/back. */
  const form188 = ctx.form || {};
  if (['kind', 'ref', 'back'].some((fk188) =>
        Object.keys(form188).some((k188) => k188.startsWith(fk188 + '['))
        || (form188[fk188] !== undefined && typeof form188[fk188] !== 'string'))) {
    const kind188 = REPORT_KINDS.includes(form188.kind) ? form188.kind : 'post';
    const ref188 = typeof form188.ref === 'string' && /^[1-9]\d*$/.test(form188.ref.trim())
      ? Number(form188.ref) : 0;
    const back188 = typeof form188.back === 'string' ? reportBack(form188.back) : '/forum';
    return ctx.redirect(`/report?kind=${kind188}&ref=${ref188}&back=${encodeURIComponent(back188)}&error=badreport188`);
  }
  const back = reportBack(ctx.form.back);
  /* loop156: kind/ref render as post/reply/gmsg + a positive id;
     a garbage kind silently filed against a post with that ref
     (wrong target behind flash=reported) and a garbage ref
     bounced ref=NaN. Both are the existing gone line, no row. */
  const kind = REPORT_KINDS.includes(ctx.form.kind) ? ctx.form.kind : null;
  const ref156 = Number(ctx.form.ref);
  const refOk156 = Number.isInteger(ref156) && ref156 > 0 && String(ref156) === String(ctx.form.ref).trim();
  if (!kind || !refOk156)
    return ctx.redirect(`/report?kind=post&ref=${refOk156 ? ref156 : 0}&back=${encodeURIComponent(back)}&error=gone`);
  /* loop166: stated garbage reason refuses, files nothing. */
  const form166 = ctx.form || {};
  if (Object.keys(form166).some((k166) => k166.startsWith('reason['))
      || ('reason' in form166 && (typeof form166.reason !== 'string' || form166.reason.length > 500)))
    return ctx.redirect(`/report?kind=${kind}&ref=${ref156}&back=${encodeURIComponent(back)}&error=badreason166`);
  try {
    createReport(ctx.db, {
      reporterId: u.id,
      targetKind: kind,
      targetRef: ref156,
      reason: typeof form166.reason === 'string' ? form166.reason : '',
    });
  } catch (e) {
    const code20 = e.message === 'rate_limited' ? 'rate' : 'gone'; /* loopcont20: rate read as "target gone" */
    return ctx.redirect(`/report?kind=${kind}&ref=${ref156}&back=${encodeURIComponent(back)}&error=${code20}`); /* loopnight102: error bounce also dropped the return target */
  }
  ctx.clearDraftCookie(`report:${kind}:${ref156}@u${u.id}`); /* loopnight102 */
  return ctx.redirect(`${back}?flash=reported`);
}

// ================= Public profile page =================
function profilePage(ctx, m) {
  const c = C(ctx);
  const prof = profileByHandle(ctx.db, m[1]);
  if (!prof) return ctx.notFound();
  const user = ctx.db.prepare('SELECT display_name, created_at FROM users WHERE id = ?').get(prof.user_id);
  if (!user) return ctx.notFound();
  const posts = ctx.db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM forum_replies r WHERE r.post_id = p.id AND r.deleted_at IS NULL) AS reply_count
    FROM forum_posts p WHERE p.user_id = ? AND p.deleted_at IS NULL ORDER BY p.id DESC LIMIT 10`).all(prof.user_id);
  const links = String(prof.links || '').split('\n').map(s => s.trim()).filter(Boolean).map(l =>
    httpUrl(l) ? `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>` : esc(l)).join('<br>');
  const body = `<div class="narrow" style="padding-top:48px">
    <p class="kicker">PROFILE</p>
    <h1 style="font-size:32px;margin:0 0 6px">@${esc(prof.handle)}</h1>
    <p class="mut">${esc(user.display_name || '')} · ${esc(c.joined)} ${fmtD(prof.created_at)}</p>
    ${prof.bio ? `<div class="card" style="margin-top:18px"><div class="bw-md">${renderMarkdown(prof.bio)}</div></div>` : ''}
    ${links ? `<div class="card" style="margin-top:14px"><p class="small" style="margin:0;line-height:1.9">${links}</p></div>` : ''}
    ${ctx.user && ctx.user.id === prof.user_id ? `<p style="margin-top:16px"><a class="btn" href="/handle">${esc(c.editProfile)}</a></p>` : ''}
    ${ctx.user && ctx.user.id !== prof.user_id ? `<p style="margin-top:16px"><a class="btn primary" href="/dm/chat/${esc(prof.handle)}">${esc(c.dm.dmBtn)}</a></p>` : ''}
    <h2 class="sec" style="margin-top:30px">${esc(c.profilePosts)}</h2>
    <div style="margin-top:2px">${posts.map((p, i) => postRow(ctx, p, i)).join('') || `<p class="mut small">${esc(c.noPosts)}</p>`}</div>
  </div>`;
  return ctx.html(200, shell(ctx, `@${prof.handle} · Bot Work`, body));
}

export const communityRoutes = [
  ['GET', /^\/$/, (ctx) => homePage(ctx)],
  ['GET', /^\/announcements$/, (ctx) => annListPage(ctx)],
  ['GET', /^\/announcements\/(\d+)$/, (ctx, m) => annDetailPage(ctx, m)],
  ['GET', /^\/handle$/, (ctx) => handlePage(ctx)],
  ['POST', /^\/handle$/, (ctx) => handlePost(ctx)],
  ['GET', /^\/forum$/, (ctx) => forumIndexPage(ctx)],
  ['GET', /^\/forum\/new$/, (ctx) => newPostPage(ctx)],
  ['POST', /^\/forum\/new$/, (ctx) => newPostSubmit(ctx)],
  ['GET', /^\/forum\/post\/(\d+)$/, (ctx, m) => threadPage(ctx, m)],
  ['POST', /^\/forum\/post\/(\d+)\/reply$/, (ctx, m) => replySubmit(ctx, m)],
  ['POST', /^\/forum\/post\/(\d+)\/solved$/, (ctx, m) => solvedSubmit(ctx, m)],
  ['GET', /^\/forum\/([a-z]+)$/, (ctx, m) => boardPage(ctx, m)],
  ['GET', /^\/report$/, (ctx) => reportPage(ctx)],
  ['POST', /^\/report$/, (ctx) => reportSubmit(ctx)],
  ['GET', /^\/u\/([a-z0-9_]{3,20})$/, (ctx, m) => profilePage(ctx, m)],
];
