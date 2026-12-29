// community group-chat user surface (T-35 phase 2): group list / official groups / private-group creation and invitations / chat room / members surface.
// The chat room runs in real time over /ws (src/ws.js); when WS is unavailable it degrades automatically to HTTP backfill polling (the same persistence surface).
// All copy goes through the dictionary at community.groups / groupNames / groupDesc; a non-member visiting a private group always goes through
// ctx.notFound(), the same shape as a nonexistent group's response (design section 11 E13).
import { page, rv, esc, ASSET_V } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { linkifyPlain } from './markdown.js'; /* loop173 */
import { pick } from './i18n.js';
import { getProfile, profileByHandle, authorOf, isActiveUser } from './community.js';
import { capMap } from './client-ip.js';
import { loginGateUrl } from './next-url.js'; /* loopnight101 */
import { notify } from './spaces.js'; /* loopnight116: persistent invite notifications, same ledger as space invites */
import {
  GROUP_NAME_MAX, getGroup, listOfficialGroups, groupCard, getMembership,
  listMembers, myGroups, myPendingInvites, joinGroup, leaveGroup, createPrivateGroup,
  inviteToGroup, respondInvite, listPendingGroupInvites, revokeGroupInvite, kickMember, muteMember, postGroupMessageIdempotent, peekGroupNonce, listGroupMessages,
  messageView, msgMaxLen, msgPerMin, REACTION_EMOJIS, toggleReaction,
} from './groups.js';

const C = (ctx) => pick('community', ctx.lang);
const G = (ctx) => C(ctx).groups;
const fmtD = (ts) => bwTs(ts, 'date'); /* loopnight88 */
const fmtT = (ts) => bwTs(ts, 'time'); /* loopnight88 */
const shell = (ctx, title, body, extra = {}) => page({ ...ctx, site: 'community', title, body, ...extra });
export const groupDisplayName = (ctx, g) => (g.kind === 'official' ? (C(ctx).groupNames[g.slug] || g.slug) : g.name);
const groupDesc = (ctx, g) => (g.kind === 'official' ? (C(ctx).groupDesc[g.slug] || '') : (g.description || ''));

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
  if (!getProfile(ctx.db, u.id)) { ctx.redirect('/handle'); return null; }
  return u;
}
const isMember = (ctx, g) => Boolean(ctx.user && getMembership(ctx.db, g.id, ctx.user.id));
// Private-group visibility gate: dissolved / nonexistent / private-and-not-a-member -> uniformly notFound (E13 same shape).
function visibleGroup(ctx, id) {
  const g = getGroup(ctx.db, id);
  if (!g || g.dissolved_at) return null;
  if (g.kind === 'private' && !isMember(ctx, g)) return null;
  return g;
}

// ================= Group home =================
function groupsIndexPage(ctx) {
  const c = C(ctx); const t = G(ctx);
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  const db = ctx.db;
  const invites = myPendingInvites(db, ctx.user.id);
  /* loopnight115: accept failing (full/blocked/gone) used to bounce
     back here silently with the invite still pending and no reason. */
  const invErrMap115 = { full: t.errFull, blocked: c.writeBlocked, gone: t.errGone, forbidden: t.errForbidden, notdone150: t.errNotDone150, badgroupleave207: t.errBadGroupLeave207, badgroupjoin208: t.errBadGroupJoin208, badgroupinviterespond209: t.errBadGroupInviteRespond209 }; /* loop150; loop207 badgroupleave207; loop208 badgroupjoin208; loop209 badgroupinviterespond209 */
  const inviteHtml = invites.map((inv, i) => {
    const inviter = inv.inviter_id ? authorOf(db, inv.inviter_id) : null;
    return rv(`<div class="card" style="margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <div class="grow" style="flex:1;min-width:min(200px,100%)"><strong>${esc(inv.group_name)}</strong>
      <p class="tiny mut" style="margin:2px 0 0">${esc(t.invitedBy)} ${inviter ? '@' + esc(inviter.handle) : esc(c.deletedUser)} · ${fmtD(inv.created_at)}</p></div>
      <form class="inline-form" method="post" action="/groups/invites/${inv.id}/accept"><button class="btn primary" type="submit">${esc(t.accept)}</button></form>
      <form class="inline-form" method="post" action="/groups/invites/${inv.id}/decline"><button class="btn" type="submit">${esc(t.decline)}</button></form>
    </div>`, i);
  }).join('');
  const official = listOfficialGroups(db).map(g => groupCard(db, g));
  const offHtml = official.map((g, i) => {
    const mine = isMember(ctx, g);
    const online116 = mine && ctx.hub ? ctx.hub.onlineIn(g.id).length : 0; /* loop116: was computed twice per card */
    return rv(`<div class="card"><h3 class="card-t">${esc(groupDisplayName(ctx, g))} <span class="pill warn">${esc(t.officialBadge)}</span></h3>
      <p class="mut small">${esc(groupDesc(ctx, g))}</p>
      <p class="tiny" style="margin:10px 0 0">${g.memberCount} ${esc(t.membersUnit)}${online116 ? ` · ${online116} ${esc(t.onlineUnit)}` : ''}${g.last ? ` · ${esc(c.latestLabel)}：${esc(String(g.last.body).slice(0, 40))}` : ''}</p>
      <div class="btnrow" style="margin-top:12px"><a class="btn ${mine ? '' : 'primary'}" href="/groups/${g.id}">${esc(mine ? t.enter : t.viewGroup)}</a></div></div>`, i);
  }).join('');
  const mine = myGroups(db, ctx.user.id).map(g => groupCard(db, g));
  const mineHtml = mine.map((g, i) => { const online116 = ctx.hub ? ctx.hub.onlineIn(g.id).length : 0; return rv(`<div class="bw-postrow">
      <div class="grow"><a class="title" href="/groups/${g.id}">${esc(groupDisplayName(ctx, g))}</a>
      ${g.kind === 'private' ? ` <span class="pill">${esc(t.privateBadge)}</span>` : ` <span class="pill warn">${esc(t.officialBadge)}</span>`}
      <p class="tiny mut" style="margin:3px 0 0">${g.memberCount} ${esc(t.membersUnit)}${online116 ? ` · ${online116} ${esc(t.onlineUnit)}` : ''}${g.last ? ` · ${fmtD(g.last.created_at)}` : ''}</p></div>
      <a class="btn" href="/groups/${g.id}">${esc(t.enter)}</a></div>`, i); }).join('');
  const body = `<div class="wrap" style="padding-top:48px">
    <p class="tiny"><a href="/">← ${esc(c.backHome)}</a></p>
    ${rv(`<h1 style="font-size:clamp(26px,4vw,36px);margin:6px 0 8px">${esc(t.title)}</h1><p class="lede">${esc(t.sub)}</p>`, 0)}
    ${ctx.query.error && invErrMap115[ctx.query.error] ? `<div class="alert err">${esc(invErrMap115[ctx.query.error])}</div>` : ''}
    ${invites.length ? `<section class="blk" style="padding-top:28px"><h2 class="sec">${esc(t.invitesT)}</h2>${inviteHtml}</section>` : ''}
    <section class="blk" style="padding-top:28px"><h2 class="sec">${esc(t.officialT)}</h2>
      <div class="grid c2" style="gap:14px;margin-top:18px">${offHtml}</div></section>
    <section class="blk"><h2 class="sec">${esc(t.mineT)}</h2>
      <div class="card" style="margin-top:16px">${mineHtml || `<p class="mut small">${esc(t.mineEmpty)}</p>`}</div>
      <div class="btnrow"><a class="btn primary" href="/groups/new">${esc(t.createBtn)}</a><a class="btn" href="/dm">${esc(C(ctx).dm.title)}</a></div>
      <p class="tiny mut" style="margin-top:14px">${esc(t.dmSoon)}</p></section>
  </div>`;
  return ctx.html(200, shell(ctx, `${t.title} · Bot Work`, body));
}

// ================= Create a private group =================
function newGroupPage(ctx) {
  const t = G(ctx);
  const u = gateWrite(ctx);
  if (!u) return;
  if (!getProfile(ctx.db, u.id)) return ctx.redirect('/handle');
  const errMap = { bad_name: t.errBadName, limit: t.errLimit, baddesc165: t.errBadDesc165, badgroupnew237: t.errBadGroupNew237 }; /* loop165; loop237 */
  const body = `<div class="narrow" style="padding-top:48px">
    <p class="tiny"><a href="/groups">← ${esc(t.title)}</a></p>
    <h1 style="font-size:30px;margin:6px 0 8px">${esc(t.createT)}</h1>
    <p class="lede">${esc(t.createSub)}</p>
    ${ctx.query.error ? `<div class="alert err">${esc(errMap[ctx.query.error] || t.errBadName)}</div>` : ''}
    <form method="post" action="/groups/new" class="card" style="margin-top:20px" data-bw-enter="next" data-bw-draft="group-new@u${u.id}">
      <div class="field" style="margin-top:0"><label for="f-gname">${esc(t.nameLabel)}</label>
        <input id="f-gname" name="name" autocomplete="off" required maxlength="${GROUP_NAME_MAX}" placeholder="${esc(t.namePh)}"></div>
      <div class="field"><label for="f-gdesc">${esc(t.descLabel)}</label>
        <textarea id="f-gdesc" name="description" rows="3" maxlength="300" placeholder="${esc(t.descPh)}"></textarea></div>
      <button class="submit" type="submit">${esc(t.createSubmit)}</button>
    </form></div>`;
  return ctx.html(200, shell(ctx, `${t.createT} · Bot Work`, body));
}
function newGroupSubmit(ctx) {
  const u = gateProfile(ctx);
  if (!u) return;
  /* loop165: a stated name[]/description[] key was ignored and the
     group created without it behind a success redirect. */
  const keys165 = Object.keys(ctx.form || {});
  if (keys165.some((k165) => k165.startsWith('name[')))
    return ctx.redirect('/groups/new?error=bad_name');
  if (keys165.some((k165) => k165.startsWith('description[')))
    return ctx.redirect('/groups/new?error=baddesc165');
  /* loop237: this face takes only name/description (the new-group
     form POSTs exactly those plus the injected _csrf; no other
     client in the tree sends it more; loop165 guarded stated
     non-string/bracket name|description and an over-cap
     description), but any other stated field was swallowed and
     the group was really created behind the success redirect --
     JSON confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     members=/kind=/owner_id= or bracket confirm[]=false /
     confirm[x]="0" beside a valid name+description inserted
     the groups row plus the owner membership (eating one of
     the per-user group slots) with the stated part dropped,
     form confirm=0 / confirm[]=0 likewise, and a lone stated
     field read as bad_name. Refuse whole (badgroupnew237 red
     line on the new-group page, no group, no membership) after
     the profile gate and the loop165 checks, so a signed-out/
     restricted/no-profile request leaks nothing; bracket keys
     of the known fields stay bad_name/baddesc165, bad name/
     description/limit stay theirs, and a valid create with a
     lone _csrf is unchanged. Non-object/malformed JSON bodies
     are folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. */
  const known237 = ['name', 'description'];
  if (Object.keys(ctx.form || {}).some((k237) => k237 !== '_csrf' && !known237.includes(k237)
      && !known237.some((fk237) => k237.startsWith(fk237 + '['))))
    return ctx.redirect('/groups/new?error=badgroupnew237');
  try {
    const g = createPrivateGroup(ctx.db, u.id, { name: ctx.form.name, description: ctx.form.description });
    ctx.clearDraftCookie(`group-new@u${u.id}`); /* loopnight102 */
    return ctx.redirect(`/groups/${g.id}`);
  } catch (e) {
    return ctx.redirect(`/groups/new?error=${encodeURIComponent(e.message === 'limit' ? 'limit' : e.message === 'bad_desc' ? 'baddesc165' : 'bad_name')}`); /* loop165 */
  }
}

// ================= Chat room =================
/* loopnight114: non-members (official-group preview) and muted
   members got live-looking pill/add buttons that did nothing (the
   room script early-returns for non-members) — read-only spans for
   anyone who cannot react, and the add label is the localised
   reactT, not hardcoded English. */
export const rxnsHtml = (m, canReact = true, reactLabel = 'React') => {
  const pills = (m.reactions || []).map(r => canReact
    ? `<button type="button" class="rxn ${r.mine ? 'mine' : ''}" data-rxn="${esc(r.emoji)}" aria-pressed="${r.mine ? 'true' : 'false'}" aria-label="${esc(reactLabel)} ${esc(r.emoji)} ${r.count}">${esc(r.emoji)} <span data-rxn-n>${r.count}</span></button>`
    : `<span class="rxn ${r.mine ? 'mine' : ''}">${esc(r.emoji)} <span data-rxn-n>${r.count}</span></span>`).join('');
  return `<div class="rxns" data-rxns>${pills}${canReact ? `<button type="button" class="rxn add" data-rxn-add aria-expanded="false" aria-label="${esc(reactLabel)}">＋</button>` : ''}</div>`;
};

function msgRowHtml(ctx, m, mine, canReact = true) {
  const c = C(ctx); const t = G(ctx);
  if (m.deleted) return `<div class="gm-sys" data-mid="${m.id}">${esc(t.msgDeleted)}</div>`;
  const author = m.handle
    ? `<a href="/u/${esc(m.handle)}" style="color:inherit;text-decoration:none">@${esc(m.handle)}</a>`
    : `<span>${esc(c.deletedUser)}</span>`;
  const report = ctx.user && !mine
    ? ` · <a href="/report?kind=gmsg&ref=${m.id}&back=${encodeURIComponent(`/groups/${m.groupId}`)}" style="color:inherit">${esc(c.report)}</a>` : '';
  return `<div class="gm-row ${mine ? 'mine' : ''}" data-mid="${m.id}">
    <div class="gm-bub">
      ${mine ? '' : `<div class="gm-who">${author}</div>`}
      <div class="gm-body" style="white-space:pre-wrap">${linkifyPlain(m.body)}</div>
      <div class="gm-tm">${fmtT(m.createdAt)}${report}</div>
      ${rxnsHtml(m, canReact, c.reactT)}
    </div></div>`;
}

function roomPage(ctx, m) {
  const c = C(ctx); const t = G(ctx);
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  const g = visibleGroup(ctx, m[1]);
  if (!g) return ctx.notFound();
  const db = ctx.db;
  const membership = getMembership(db, g.id, ctx.user.id);
  const member = Boolean(membership);
  const msgs = listGroupMessages(db, g.id, { limit: member ? 50 : 20, viewerId: ctx.user.id });
  const firstId = msgs.length ? msgs[0].id : 0;
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  const muted = membership?.muted_until && membership.muted_until > Date.now();
  const active115 = isActiveUser(db, ctx.user.id); /* loopnight115: a restricted account got a live composer/join button whose every submit 403'd */
  const clientDict = {
    msgDeleted: t.msgDeleted, deletedUser: c.deletedUser, report: c.report,
    rate_limited: t.errRate, muted: t.youMuted, blocked: c.writeBlocked,
    too_long: t.errTooLong, empty: t.errEmptyBody, not_member: t.errNotMember, gone: t.errGone,
    online: t.onlineUnit, you: t.you, reactT: c.reactT, reactFail: t.reactFail, olderFail: t.olderFail, /* loopnight77/92 */
    jumpLatest: t.jumpLatest, newBelow: t.newBelow, /* loopnight105 */
    /* loopnight107: outbox queue copy rides the chat dictionary (same
       words as the main queue bar, 15 languages already aligned) */
    queuedLbl: pick('chat', ctx.lang).queuedLbl, qOfflineQueued: pick('chat', ctx.lang).qOfflineQueued,
    qStateFailed: pick('chat', ctx.lang).qStateFailed, retryB: pick('chat', ctx.lang).retryB,
    p1MemDelete: pick('chat', ctx.lang).p1MemDelete, qOutboxFull: pick('chat', ctx.lang).qOutboxFull,
    qSaveFailed: pick('chat', ctx.lang).qSaveFailed, sfBusyQueued: pick('chat', ctx.lang).sfBusyQueued,
    qStateSending: pick('chat', ctx.lang).qStateSending, qStatePaused: pick('chat', ctx.lang).qStatePaused, /* loop154 */
    badgroupsend181: pick('chat', ctx.lang).errBadGroupSend181, /* loop181: showError(code) reads dict[code] */
    badgroupsend239: pick('chat', ctx.lang).errBadGroupSend239, /* loop239: showError(code) reads dict[code] */
    badreact185: t.errBadReact185, /* loop185: showError(code) reads dict[code] */
    badreact240: t.errBadReact240, /* loop240: showError(code) reads dict[code] */
  };
  const clientJson = JSON.stringify({ id: g.id, member, canReact: member && !muted && active115, me: ctx.user.id, firstId, lastId, dict: clientDict, reportBase: '/report?kind=gmsg&ref=', emojis: REACTION_EMOJIS }) /* loopnight114 */
    .replace(/</g, '\\u003c');
  const body = `<div class="narrow" style="padding-top:40px">
    <p class="tiny"><a href="/groups">← ${esc(t.title)}</a></p>
    <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">
      <h1 style="font-size:clamp(24px,3.6vw,32px);margin:6px 0 4px">${esc(groupDisplayName(ctx, g))}</h1>
      ${g.kind === 'private' ? `<span class="pill">${esc(t.privateBadge)}</span>` : `<span class="pill warn">${esc(t.officialBadge)}</span>`}
      ${membership?.role === 'owner' ? `<span class="pill warn">${esc(t.owner)}</span>` : ''}${membership?.role === 'admin' ? `<span class="pill">${esc(t.admin)}</span>` : ''}
    </div>
    <p class="mut small" style="margin:0">${esc(groupDesc(ctx, g))}</p>
    <p class="tiny" style="margin:8px 0 0"><a href="/groups/${g.id}/members">${esc(t.membersT)}（${listMembers(db, g.id).length}）</a><span data-online></span></p>
    ${ctx.query.flash === 'reported' ? `<div class="alert ok">${esc(c.reportDone)}</div>` : ''}
    ${ctx.query.error ? `<div class="alert err">${esc({ full: t.errFull, gone: t.errGone, rate: t.errRate, sendfail150: t.errSend150, badgroupsend181: pick('chat', ctx.lang).errBadGroupSend181, badgroupsend239: pick('chat', ctx.lang).errBadGroupSend239 }[ctx.query.error] || t.errGone)}</div>` : ''} /* loop150: send failure/rate read as "group gone"; loop181 badgroupsend181; loop239 badgroupsend239 */
    <div class="card bw-chat" style="margin-top:16px">
      ${member && msgs.length >= 50 ? `<p style="margin:0 0 10px"><button class="btn sm" type="button" data-older>${esc(t.loadOlder)}</button></p>` : ''}
      <div data-msgs class="gm-wrap">${msgs.map(x => msgRowHtml(ctx, x, x.userId === ctx.user.id, member && !muted && active115)).join('') || `<p class="mut small">${esc(t.emptyMsgs)}</p>`}</div>
    </div>
    ${member
      ? (!active115
        ? `<div class="alert err" style="margin-top:14px">${esc(c.writeBlocked)}</div>`
        : muted
        ? `<div class="alert err" style="margin-top:14px">${esc(t.youMuted)}${bwTs(membership.muted_until) ? ` · ${esc(t.mutedUntil)} ${bwTs(membership.muted_until)}` : ''}</div>`
        : `<form data-send class="card" style="margin-top:14px">
            <div class="field" style="margin-top:0"><label for="f-body">${esc(t.sendLabel)}</label>
            <textarea id="f-body" name="body" rows="3" required maxlength="${msgMaxLen(db)}" placeholder="${esc(t.chatPh)}"></textarea></div>
            <div class="alert err" data-senderr hidden role="alert"></div>
            <button class="submit" type="submit">${esc(t.send)}</button></form>`)
      : (!active115
        ? `<div class="alert err" style="margin-top:14px">${esc(c.writeBlocked)}</div>`
        : `<div class="card" style="margin-top:14px"><p class="mut small" style="margin:0 0 12px">${esc(t.joinHint)}</p>
          <form method="post" action="/groups/${g.id}/join"><button class="submit" type="submit" style="margin-top:0">${esc(t.join)}</button></form></div>`)}
    ${member ? `<div style="display:flex;gap:16px;margin-top:16px;flex-wrap:wrap">
        <a class="small" href="/groups/${g.id}/members">${esc(t.membersT)}</a>
        <form class="inline-form" method="post" action="/groups/${g.id}/leave" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.leaveConfirm)}" data-confirm-ok="${esc(t.leave)}"><button class="btn sm danger" type="submit">${esc(t.leave)}</button></form>
      </div>` : ''}
  </div>
  <script>window.__BW_GROUP=${clientJson};</script>
  <script src="/group-chat.js?v=${ASSET_V}" defer></script>`;
  return ctx.html(200, shell(ctx, `${groupDisplayName(ctx, g)} · Bot Work`, body));
}

// ================= Members surface =================
function membersPage(ctx, m) {
  const c = C(ctx); const t = G(ctx);
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
  const g = visibleGroup(ctx, m[1]);
  if (!g) return ctx.notFound();
  const db = ctx.db;
  const myRole = getMembership(db, g.id, ctx.user.id)?.role;
  /* loopnight115: a restricted admin/owner saw live manage buttons
     that gateWrite 403'd; canManage now matches the write gate. */
  const canManage = ['owner', 'admin'].includes(myRole) && isActiveUser(db, ctx.user.id);
  const members = listMembers(db, g.id);
  /* loopnight117: the room header counts online members but the
     member list itself never said who — presence existed only as a
     number. Members see the pill; non-member preview does not
     (presence is room-internal, same as the WS broadcast). */
  const online117 = myRole && ctx.hub ? new Set(ctx.hub.onlineIn(g.id).map((o) => o.userId)) : new Set();
  const rows = members.map((mem) => {
    const a = authorOf(db, mem.user_id);
    const isMe = mem.user_id === ctx.user.id;
    const muted = mem.muted_until && mem.muted_until > Date.now();
    /* loopnight115: admins saw mute/kick on peer admins that the
       server always forbids (owner-only) — dead buttons, silent
       bounce. Only render what the actor may actually do. */
    const actions = canManage && mem.role !== 'owner' && !isMe && (myRole === 'owner' || mem.role !== 'admin') ? `
      <form class="inline-form" method="post" action="/groups/${g.id}/members/${mem.user_id}/${muted ? 'unmute' : 'mute'}"><button class="btn sm" type="submit">${esc(muted ? t.unmute : t.mute)}</button></form>
      <form class="inline-form" method="post" action="/groups/${g.id}/members/${mem.user_id}/kick" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.kick)}" data-confirm-ok="${esc(t.kick)}"><button class="btn sm danger" type="submit">${esc(t.kick)}</button></form>` : '';
    return `<div class="bw-postrow"><div class="grow">
      ${a ? `<a class="title" href="/u/${esc(a.handle)}">@${esc(a.handle)}</a>` : `<span class="mut">${esc(c.deletedUser)}</span>`}
      ${mem.role === 'owner' ? ` <span class="pill warn">${esc(t.owner)}</span>` : ''}${mem.role === 'admin' ? ` <span class="pill">${esc(t.admin)}</span>` : ''}
      ${isMe ? ` <span class="pill">${esc(t.you)}</span>` : ''}${online117.has(mem.user_id) ? ` <span class="pill">${esc(t.onlineUnit)}</span>` : ''}${muted && (canManage || isMe) ? ` <span class="pill warn">${esc(t.mutedTag)}</span>` : ''}
      <p class="tiny mut" style="margin:3px 0 0">${esc(t.joinedAt)} ${fmtD(mem.joined_at)}</p></div>
      <span style="display:flex;gap:12px">${actions}</span></div>`;
  }).join('');
  const pendingInvites116 = g.kind === 'private' && canManage ? listPendingGroupInvites(db, g.id) : []; /* loopnight116 */
  const errMap = { already_member: t.errAlreadyMember, already_invited: t.errAlreadyInvited, no_such: t.errNoSuchHandle, badgroupinvite182: t.errBadGroupInvite182, badgroupinvite238: t.errBadGroupInvite238, badgroupinviterevoke210: t.errBadGroupInviteRevoke210, badgroupmember211: t.errBadGroupMember211, full: t.errFull, forbidden: t.errForbidden, blocked: c.writeBlocked, gone: t.errGone }; /* loopnight115: invite blocked/gone read as 'no permission or full'; loop182 badgroupinvite182; loop238 badgroupinvite238; loop210 badgroupinviterevoke210; loop211 badgroupmember211 */
  const body = `<div class="narrow" style="padding-top:44px">
    <p class="tiny"><a href="/groups/${g.id}">← ${esc(groupDisplayName(ctx, g))}</a></p>
    <h1 style="font-size:28px;margin:6px 0 14px">${esc(t.membersT)}</h1>
    ${ctx.query.flash === 'invited' ? `<div class="alert ok">${esc(t.inviteSent)}</div>` : ''}
    ${ctx.query.error ? `<div class="alert err">${esc(errMap[ctx.query.error] || t.errForbidden)}</div>` : ''}
    <div class="card">${rows || `<p class="mut small">${esc(t.mineEmpty)}</p>`}</div>
    ${g.kind === 'private' && canManage && pendingInvites116.length ? `<section class="blk" style="padding-top:20px"><h2 class="sec">${esc(t.invitesT)}</h2><div class="card">${pendingInvites116.map((inv) => {
      const who = authorOf(db, inv.invitee_id);
      const by = inv.inviter_id ? authorOf(db, inv.inviter_id) : null;
      return `<div class="bw-postrow"><div class="grow">${who ? `<a class="title" href="/u/${esc(who.handle)}">@${esc(who.handle)}</a>` : `<span class="mut">${esc(c.deletedUser)}</span>`}
      <p class="tiny mut" style="margin:3px 0 0">${esc(t.invitedBy)} ${by ? '@' + esc(by.handle) : esc(c.deletedUser)} · ${fmtD(inv.created_at)}</p></div>
      <form class="inline-form" method="post" action="/groups/${g.id}/invites/${inv.id}/revoke"><button class="btn sm" type="submit">${esc(c.dm.revoke)}</button></form></div>`;
    }).join('')}</div></section>` : ''}
    ${g.kind === 'private' && canManage ? `<form method="post" action="/groups/${g.id}/invite" class="card" style="margin-top:16px" data-bw-draft="group-invite:${g.id}@u${ctx.user.id}">
      <div class="field" style="margin-top:0"><label for="f-inv">${esc(t.inviteT)}</label>
      <input id="f-inv" name="handle" required autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="${esc(t.invitePh)}"></div>
      <button class="submit" type="submit">${esc(t.inviteBtn)}</button></form>` : ''}
    ${g.kind === 'official' ? `<p class="tiny mut" style="margin-top:14px">${esc(t.officialJoinNote)}</p>` : ''}
  </div>`;
  return ctx.html(200, shell(ctx, `${t.membersT} · Bot Work`, body));
}

// ================= Actions =================
function joinSubmit(ctx, m) {
  const u = gateWrite(ctx);
  if (!u) return;
  /* loop208: this face takes no fields (the join form POSTs
     only the injected _csrf), but any stated field was
     swallowed and the user really joined behind the success
     redirect -- JSON confirm:false/"0"/0/null/["yes"]/{}/true,
     join:false, bracket keys confirm[]=false / confirm[x]="0"
     and form confirm=0 / confirm[]=0 all inserted the
     membership row (epoch bumped) with the stated part
     dropped. Refuse whole (badgroupjoin208, no membership,
     epoch unchanged) after the write gate and before the
     group lookup, so a private/gone group leaks nothing; the
     empty body, JSON {}, an empty form, a lone _csrf
     transport field, a private/dissolved/gone group on a
     valid empty body (notFound), an already-member rejoin,
     and signed-out/restricted are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay indistinguishable
     from empty. */
  const form208 = ctx.form || {};
  if (Object.keys(form208).some((k208) => k208 !== '_csrf'))
    return ctx.redirect('/groups?error=badgroupjoin208');
  const g = getGroup(ctx.db, m[1]);
  if (!g || g.dissolved_at || g.kind !== 'official') return ctx.notFound();
  try { joinGroup(ctx.db, g.id, u.id); } catch (e) { return ctx.redirect(`/groups/${g.id}?error=${e.message === 'full' ? 'full' : 'gone'}`); } /* loopnight115: ?error=1 rendered nothing */
  return ctx.redirect(`/groups/${g.id}`);
}
function leaveSubmit(ctx, m) {
  /* loopnight115: leaving is an exit, not a write privilege — a
     restricted account was trapped in every group it had joined. */
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx));
  const u = ctx.user;
  /* loop207: this face takes no fields (the leave form POSTs
     only the injected _csrf after its confirm dialog), but any
     stated field was swallowed and the member really left
     behind the success redirect -- JSON confirm:false/"0"/0/
     null/["yes"]/{}/true, leave:false, bracket keys
     confirm[]=false / confirm[x]="0" and form confirm=0 /
     confirm[]=0 all deleted the membership row (epoch bumped;
     an owner leaving ran succession or dissolved the group)
     with the stated part dropped. Refuse whole
     (badgroupleave207, membership/owner/epoch unchanged)
     after the login gate and before the leave; the empty
     body, JSON {}, an empty form, a lone _csrf transport
     field, a non-member/gone group on a valid empty body
     (notdone150), and signed-out are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay indistinguishable
     from empty. */
  const form207 = ctx.form || {};
  if (Object.keys(form207).some((k207) => k207 !== '_csrf'))
    return ctx.redirect('/groups?error=badgroupleave207');
  const before115 = getGroup(ctx.db, m[1]);
  /* loop150: leaving a group you are not in (or a gone group)
     bounced exactly like a landed leave, and evicted anyway. */
  if (!leaveGroup(ctx.db, Number(m[1]), u.id)) return ctx.redirect('/groups?error=notdone150');
  /* loopnight117: self-leave never evicted the live socket (kick and
     dissolve did) — the departed member stayed in presence and kept
     receiving the private room's broadcasts until disconnect.
     'left' tells their other tabs to exit the room too. */
  ctx.hub?.evict(Number(m[1]), u.id, 'left');
  const after115 = getGroup(ctx.db, m[1]);
  if (before115 && after115 && after115.owner_user_id && after115.owner_user_id !== before115.owner_user_id) {
    ctx.hub?.notifyUser(after115.owner_user_id, { type: 'member', groupId: after115.id, event: 'role', userId: after115.owner_user_id }); /* loopnight115: successor learns live */
  }
  const g = getGroup(ctx.db, m[1]);
  return ctx.redirect(g && g.kind === 'official' && !g.dissolved_at ? `/groups/${g.id}` : '/groups');
}
function inviteSubmit(ctx, m) {
  const u = gateProfile(ctx);
  if (!u) return;
  const gid = Number(m[1]);
  /* loop182: a stated non-string handle was String()-coerced and
     really invited behind flash=invited (["alice"] -> "alice",
     12345 -> "12345", true -> "true" -- all claimable handles),
     stated null/false/0/{} fell into the generic no_such line,
     and a bracket key (handle[]=x) beside a valid handle was
     ignored and the invite sent anyway. Refuse whole
     (badgroupinvite182, nothing invited, nobody notified) after
     the profile gate and before the handle lookup; a missing or
     empty handle keeps the existing no_such line, and a valid
     string handle (incl. @/space-normalised) is unchanged. The
     client always sends a string handle. */
  const form182 = ctx.form || {};
  if (Object.keys(form182).some((k182) => k182.startsWith('handle['))
      || (form182.handle !== undefined && typeof form182.handle !== 'string'))
    return ctx.redirect(`/groups/${gid}/members?error=badgroupinvite182`);
  /* loop238: this face takes only handle (the members-page
     invite form POSTs exactly that plus the injected _csrf; no
     other client in the tree sends it more; loop182 guarded a
     stated non-string/bracket handle), but any other stated
     field was swallowed and the invite was really sent behind
     flash=invited -- JSON confirm:false/"0"/0/null/["yes"]/{}
     /true, a stated role=/expires= or bracket confirm[]=false
     / confirm[x]="0" beside a valid handle inserted the
     pending group_invites row and notified the invitee with
     the stated part dropped, form confirm=0 / confirm[]=0
     likewise, and a lone stated field read as no_such. Refuse
     whole (badgroupinvite238 red line on the members page,
     nothing invited, nobody notified) after the profile gate
     and the loop182 checks and before the handle lookup, so a
     signed-out/restricted/no-profile request and a gone/
     official/non-admin target leak nothing; bracket keys of
     the known field stay badgroupinvite182, missing/empty/
     unknown handle and already-member/already-invited/
     forbidden/gone stay theirs, and a valid invite with a
     lone _csrf is unchanged. Non-object/malformed JSON bodies
     are folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. */
  if (Object.keys(form182).some((k238) => k238 !== '_csrf' && k238 !== 'handle'
      && !k238.startsWith('handle[')))
    return ctx.redirect(`/groups/${gid}/members?error=badgroupinvite238`);
  const prof = profileByHandle(ctx.db, String(ctx.form.handle || '').replace(/^@/, ''));
  if (!prof) return ctx.redirect(`/groups/${gid}/members?error=no_such`);
  let inv116;
  try {
    inv116 = inviteToGroup(ctx.db, gid, u.id, prof.user_id);
  } catch (e) {
    return ctx.redirect(`/groups/${gid}/members?error=${encodeURIComponent(e.message)}`);
  }
  /* loopnight116: group invites told nobody — no notification, no
     live frame; the invitee learned only by visiting /groups.
     Space invites notify + email, DM invites push live. */
  try { notify(ctx.db, prof.user_id, 'group_invite', 'Group invitation', 'You were invited to a private group. Open Groups to accept or decline.', String(inv116.id)); } catch { /* notify never blocks the invite */ }
  ctx.hub?.notifyUser(prof.user_id, { type: 'group-invite', groupId: gid, inviteId: inv116.id });
  ctx.clearDraftCookie(`group-invite:${gid}@u${u.id}`); /* loopnight102 */
  return ctx.redirect(`/groups/${gid}/members?flash=invited`);
}
function inviteRespond(ctx, m) {
  /* loopnight115: declining is an exit like leaving — a restricted
     account could not even refuse an invite. Accept keeps the
     write gate inside respondInvite (blocked). */
  if (!ctx.user) return ctx.redirect(loginGateUrl(ctx));
  const u = ctx.user;
  /* loop209: this face takes no fields (the accept/decline forms
     POST only the injected _csrf), but any stated field was
     swallowed and the invite was really answered behind the
     success redirect -- JSON confirm:false/"0"/0/null/["yes"]/
     {}/true, accept:false on the accept face (and the mirror
     on decline), bracket keys confirm[]=false /
     confirm[x]="0" and form confirm=0 / confirm[]=0 all
     flipped the invite to accepted (membership row inserted,
     epoch bumped, inviter notified) or declined (decided_at
     set) with the stated part dropped. Refuse whole
     (badgroupinviterespond209, invite still pending, no
     membership, epoch unchanged, nobody notified) after the
     login gate and before the invite lookup, so a gone or
     someone else's invite leaks nothing; the empty body,
     JSON {}, an empty form, a lone _csrf transport field,
     a gone/not-yours invite on a valid empty body (existing
     error codes), restricted-account decline / blocked
     accept, and signed-out are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay indistinguishable
     from empty. */
  const form209 = ctx.form || {};
  if (Object.keys(form209).some((k209) => k209 !== '_csrf'))
    return ctx.redirect('/groups?error=badgroupinviterespond209');
  const before116 = ctx.db.prepare('SELECT inviter_id FROM group_invites WHERE id = ?').get(Number(m[1]));
  try {
    const r = respondInvite(ctx.db, Number(m[1]), u.id, m[2] === 'accept');
    /* loopnight116: the inviter was never told the answer. */
    if (before116?.inviter_id && before116.inviter_id !== u.id) {
      try { notify(ctx.db, before116.inviter_id, r.joined ? 'group_invite_accepted' : 'group_invite_declined',
        r.joined ? 'Invitation accepted' : 'Invitation declined',
        r.joined ? 'Your group invitation was accepted.' : 'Your group invitation was declined.', String(m[1])); } catch { /* best effort */ }
    }
    return ctx.redirect(r.joined ? `/groups/${r.group.id}` : '/groups');
  } catch (e) {
    const code = ['full', 'blocked', 'gone', 'forbidden'].includes(e.message) ? e.message : 'gone';
    return ctx.redirect(`/groups?error=${code}`); /* loopnight115: was a silent bounce, invite still pending, no reason */
  }
}
function inviteRevoke(ctx, m) {
  const u = gateWrite(ctx);
  if (!u) return;
  const gid = Number(m[1]);
  /* loop210: this face takes no fields (the members-page revoke
     form POSTs only the injected _csrf), but any stated field was
     swallowed and the invite was really revoked behind the success
     redirect -- JSON confirm:false/"0"/0/null/["yes"]/{}/true,
     revoke:false, bracket keys confirm[]=false / confirm[x]="0"
     and form confirm=0 / confirm[]=0 all flipped the invite to
     declined with decided_at set and the invitee notified, the
     stated part dropped. Refuse whole (badgroupinviterevoke210,
     invite still pending, decided_at unchanged, nobody notified)
     after the write gate and before the invite lookup, so a gone
     invite, a non-admin actor or a nonexistent group leaks
     nothing; the empty body, JSON {}, an empty form, a lone
     _csrf transport field, a gone/decided/non-admin revoke on a
     valid empty body (existing forbidden bounce), a restricted
     account (write gate 403) and signed-out are unchanged.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form210 = ctx.form || {};
  if (Object.keys(form210).some((k210) => k210 !== '_csrf'))
    return ctx.redirect(`/groups/${gid}/members?error=badgroupinviterevoke210`);
  try {
    const inv = revokeGroupInvite(ctx.db, gid, u.id, Number(m[2]));
    try { notify(ctx.db, inv.invitee_id, 'group_invite_revoked', 'Invitation revoked', 'A group invitation was withdrawn.', String(inv.id)); } catch { /* best effort */ }
    ctx.hub?.notifyUser(inv.invitee_id, { type: 'group-invite', groupId: gid, inviteId: inv.id });
  } catch {
    return ctx.redirect(`/groups/${gid}/members?error=forbidden`);
  }
  return ctx.redirect(`/groups/${gid}/members`);
}
function memberAction(ctx, m) {
  const u = gateWrite(ctx);
  if (!u) return;
  const gid = Number(m[1]); const target = Number(m[2]); const action = m[3];
  /* loop211: this face takes no fields (the members-page
     kick/mute/unmute forms POST only the injected _csrf), but
     any stated field was swallowed and the action really
     landed behind the success redirect -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, mute/kick/
     unmute:false, bracket keys confirm[]=false /
     confirm[x]="0" and form confirm=0 / confirm[]=0 all
     kicked the member (row deleted), set muted_until or
     cleared it (epoch bumped, hub event sent) with the stated
     part dropped. Refuse whole (badgroupmember211,
     membership/muted_until/epoch unchanged, no hub event)
     after the write gate and before the action, so a gone
     target, a non-admin actor, a self target or a
     nonexistent group leaks nothing; the empty body, JSON
     {}, an empty form, a lone _csrf transport field, a
     gone/non-admin/self action on a valid empty body
     (existing forbidden bounce), a restricted account
     (write gate 403) and signed-out are unchanged.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form211 = ctx.form || {};
  if (Object.keys(form211).some((k211) => k211 !== '_csrf'))
    return ctx.redirect(`/groups/${gid}/members?error=badgroupmember211`);
  try {
    if (action === 'kick') { kickMember(ctx.db, gid, u.id, target); ctx.hub?.evict(gid, target, 'kicked'); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'kicked', userId: target }); }
    /* loopnight115: mute/unmute never told the target — the client
       has handled a 'muted' member event since loopnight114 but
       nobody sent it, so a muted member kept a live composer and
       reaction pills until reload, and unmute restored nothing. */
    else if (action === 'mute') { muteMember(ctx.db, gid, u.id, target, Date.now() + 24 * 3600 * 1000); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'muted', userId: target }); }
    else if (action === 'unmute') { muteMember(ctx.db, gid, u.id, target, null); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'unmuted', userId: target }); }
  } catch {
    /* loopnight115: failure was indistinguishable from success
       (same silent bounce). Generic reason, no detail leak. */
    return ctx.redirect(`/groups/${gid}/members?error=forbidden`);
  }
  return ctx.redirect(`/groups/${gid}/members`);
}

// HTTP backfill (members surface): since/before/limit shared with WS reconnect backfill.
function messagesJson(ctx, m) {
  if (!ctx.user) return ctx.json(401, { ok: false, error: 'unauthorized' });
  const g = visibleGroup(ctx, m[1]);
  if (!g) return ctx.json(404, { ok: false, error: 'gone' });
  if (!isMember(ctx, g)) return ctx.json(403, { ok: false, error: 'not_member' });
  const q = ctx.query;
  /* loopcont47: limit=0/abc used to return everything; -5 returned
     1. Invalid is 400, over-max clamps to 200 and is echoed. */
  let limit47 = 50, clamped47 = false;
  if (q.limit !== undefined && q.limit !== '') {
    const raw47 = String(q.limit).trim();
    if (!/^\d+$/.test(raw47) || Number(raw47) < 1)
      return ctx.json(400, { ok: false, error: 'invalid_limit',
        message: 'limit must be a positive whole number (max 200)' });
    limit47 = Math.min(200, Number(raw47));
    clamped47 = Number(raw47) > 200;
  }
  for (const k48 of ['since', 'before']) { /* loopcont48 P2: NaN cursors reached SQL */
    if (q[k48] !== undefined && q[k48] !== '' && !/^\d+$/.test(String(q[k48])))
      return ctx.json(400, { ok: false, error: 'invalid_' + k48,
        message: k48 + ' must be a non-negative whole number' });
  }
  const messages = listGroupMessages(ctx.db, g.id, {
    since: q.since !== undefined && q.since !== '' ? Number(q.since) : null,
    before: q.before !== undefined && q.before !== '' ? Number(q.before) : null,
    limit: limit47,
    viewerId: ctx.user.id,
  });
  /* loopnight117: polling fallback never refreshed presence — the
     online count froze at whatever the dead socket last said, and
     the poller themselves never counted. Touch + return the list. */
  const online117 = ctx.hub ? ctx.hub.touchHttp(g.id, ctx.user.id) : [];
  return ctx.json(200, { ok: true, groupId: g.id, memberEpoch: g.member_epoch, messages, online: online117,
    effectiveLimit: limit47, ...(clamped47 ? { clamped: true } : {}) });
}

// HTTP send (the degradation path when WS is unavailable; shares the persistence write gate with WS; rate counted simply by the same parameter).
/* loopnight22: the fetch client read this endpoint as JSON, but it
   always answered 303 -> room HTML, so a landed message parsed as
   null and the client reported failure with the draft kept — the
   natural resend duplicated it. Accept: application/json now gets a
   JSON verdict (ok + message, or the real error code); the no-JS
   form keeps its redirect. A nonce makes the WS->HTTP fallback
   exactly-once: an already-landed nonce returns its row without
   consuming rate budget or broadcasting a second copy. */
const httpSendLog = new Map();
const reactLog114 = new Map(); /* loopnight114 */
function sendHttp(ctx, m) {
  const wantsJson = String(ctx.req?.headers?.accept || '').includes('application/json');
  const u = gateWrite(ctx);
  if (!u) return;
  const gid = Number(m[1]);
  /* loop181: stated non-string body was String()-coerced in
     postGroupMessage and really posted + broadcast behind
     success (["hello"] -> "hello", 12345 -> "12345", {} ->
     "[object Object]", true -> "true"), stated null/false/0
     body fell into the generic empty/sendfail line, a stated
     non-string or malformed nonce was silently swallowed to ''
     (posted with its exactly-once dedupe dropped, so a retry
     duplicates), bracket keys (body[]=x / nonce[]=x) beside
     valid values were ignored and the message posted anyway,
     and a landed nonce + garbage body answered duplicate:true.
     Refuse whole (badgroupsend181, nothing posted) after the
     write gate and before the dup/rate checks; missing/''
     nonce, a valid nonce, exactly-at-cap, empty, overlong,
     non-member and signed-out behaviour are unchanged. The
     client always sends string body + [A-Za-z0-9_-]{8,64}
     nonce. WS send face is a separate surface, untouched. */
  const form181 = ctx.form || {};
  if (['body', 'nonce'].some((fk181) =>
        Object.keys(form181).some((k181) => k181.startsWith(fk181 + '['))
        || (form181[fk181] !== undefined && typeof form181[fk181] !== 'string'))
      || (typeof form181.nonce === 'string' && form181.nonce !== ''
        && !/^[A-Za-z0-9_-]{8,64}$/.test(form181.nonce))) {
    if (wantsJson) return ctx.json(400, { ok: false, error: 'badgroupsend181' });
    return ctx.redirect(`/groups/${gid}?error=badgroupsend181`);
  }
  /* loop239: this face takes only body + nonce (the room form
     POSTs body plus the injected _csrf, the fetch fallback adds
     a string nonce; no other client in the tree sends it more;
     loop181 guarded stated non-string/bracket body/nonce), but
     any other stated field was swallowed and the message was
     really posted + broadcast behind success -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     replyTo=/pin=/silent= or bracket confirm[]=false /
     confirm[x]="0" beside a valid body inserted the
     group_messages row with the stated part dropped, form
     confirm=0 / confirm[]=0 likewise, a landed nonce plus a
     stated field answered duplicate:true, and a lone stated
     field read as the generic empty/sendfail line. Refuse
     whole (badgroupsend239 red line on the room page, nothing
     posted, no rate budget burned) after the write gate and
     the loop181 checks and before the dup/rate checks, so a
     signed-out/restricted request leaks nothing and a gone/
     non-member/muted target is refused before its own code;
     bracket keys of the known fields stay badgroupsend181,
     missing/empty/overlong body, a valid or missing nonce and
     a clean duplicate stay theirs, and a valid send with a
     lone _csrf is unchanged. Non-object/malformed JSON bodies
     are folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. WS send face
     is a separate surface, untouched. */
  if (Object.keys(form181).some((k239) => k239 !== '_csrf'
      && k239 !== 'body' && k239 !== 'nonce'
      && !k239.startsWith('body[') && !k239.startsWith('nonce['))) {
    if (wantsJson) return ctx.json(400, { ok: false, error: 'badgroupsend239' });
    return ctx.redirect(`/groups/${gid}?error=badgroupsend239`);
  }
  const nonce = typeof ctx.form.nonce === 'string' ? ctx.form.nonce : '';
  const dup = peekGroupNonce(ctx.db, gid, u.id, nonce);
  if (dup) {
    if (wantsJson) return ctx.json(200, { ok: true, duplicate: true, message: messageView(ctx.db, dup) });
    return ctx.redirect(`/groups/${gid}`);
  }
  const key = `${u.id}:${gid}`;
  const now = Date.now();
  const win = (httpSendLog.get(key) || []).filter(ts => now - ts < 60000);
  if (win.length >= msgPerMin(ctx.db)) {
    if (wantsJson) return ctx.json(429, { ok: false, error: 'rate_limited' });
    return ctx.redirect(`/groups/${gid}?error=rate`); /* loop150 */
  }
  try {
    const { row } = postGroupMessageIdempotent(ctx.db, gid, u.id, ctx.form.body, nonce);
    win.push(now); httpSendLog.delete(key); httpSendLog.set(key, win);
    capMap(httpSendLog, 10000); // loopnight14
    ctx.hub?.touchHttp(gid, u.id); /* loopnight117: HTTP sender counts as present like a WS sender */
    ctx.hub?.broadcast(gid, { type: 'msg', groupId: gid, message: messageView(ctx.db, row) });
    if (wantsJson) return ctx.json(200, { ok: true, message: messageView(ctx.db, row) });
  } catch (e) {
    if (wantsJson) return ctx.json(400, { ok: false, error: (e && e.message) || 'gone' });
    return ctx.redirect(`/groups/${gid}?error=sendfail150`); /* loop150 */
  }
  return ctx.redirect(`/groups/${gid}`);
}

export const groupRoutes = [
  ['GET', /^\/groups$/, (ctx) => groupsIndexPage(ctx)],
  ['GET', /^\/groups\/new$/, (ctx) => newGroupPage(ctx)],
  ['POST', /^\/groups\/new$/, (ctx) => newGroupSubmit(ctx)],
  ['GET', /^\/groups\/(\d+)\/messages\.json$/, (ctx, m) => messagesJson(ctx, m)],
  ['GET', /^\/groups\/(\d+)\/members$/, (ctx, m) => membersPage(ctx, m)],
  ['GET', /^\/groups\/(\d+)$/, (ctx, m) => roomPage(ctx, m)],
  ['POST', /^\/groups\/(\d+)\/join$/, (ctx, m) => joinSubmit(ctx, m)],
  ['POST', /^\/groups\/(\d+)\/leave$/, (ctx, m) => leaveSubmit(ctx, m)],
  ['POST', /^\/groups\/(\d+)\/invite$/, (ctx, m) => inviteSubmit(ctx, m)],
  ['POST', /^\/groups\/(\d+)\/send$/, (ctx, m) => sendHttp(ctx, m)],
  // F26 reaction toggle (members only; the emoji set is pinned server-side by toggleReaction; anything outside the whitelist gets a 400)
  ['POST', /^\/groups\/(\d+)\/messages\/(\d+)\/react$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'unauthorized' });
    const g = visibleGroup(ctx, m[1]);
    if (!g || !isMember(ctx, g)) return ctx.json(403, { ok: false, error: 'not_member' });
    /* loopnight114: reactions are writes — a muted member and a
       blocked account could still react while every other write
       re-reads status/mute. Same gate as sending. */
    if (!isActiveUser(ctx.db, ctx.user.id)) return ctx.json(403, { ok: false, error: 'blocked' });
    const mem114 = getMembership(ctx.db, g.id, ctx.user.id);
    if (mem114?.muted_until && mem114.muted_until > Date.now()) return ctx.json(403, { ok: false, error: 'muted' });
    const msg = ctx.db.prepare('SELECT group_id, deleted_at FROM group_messages WHERE id = ?').get(Number(m[2]));
    if (!msg || msg.group_id !== g.id || msg.deleted_at) return ctx.json(404, { ok: false, error: 'gone' }); /* loopnight114: deleted read as bad_emoji */
    /* loop185: loop152 refused a stated garbage want string,
       but a stated non-string emoji/want was still
       String()-coerced and really wrote -- emoji ["👍"] and
       want [1]/["1"]/1 switched the reaction on behind
       200 ok, want 0/[0] switched a seeded reaction off,
       stated null/true/false/{}/123 fell into generic
       bad_emoji/invalid_want, and bracket keys (emoji[]=x /
       want[]=x) beside valid values were ignored (want[]=1
       alone flipped on). Refuse whole (badreact185, reaction
       unchanged, no rate burn); missing want (flip), want
       "1"/"0", bare-codepoint emoji, garbage strings
       (invalid_want/bad_emoji), signed-out and non-member
       are unchanged. The client always sends form strings
       emoji + want '1'/'0'. */
    const form185 = ctx.form || {};
    if (['emoji', 'want'].some((fk185) =>
          Object.keys(form185).some((k185) => k185.startsWith(fk185 + '['))
          || (form185[fk185] !== undefined && typeof form185[fk185] !== 'string')))
      return ctx.json(400, { ok: false, error: 'badreact185', message: G(ctx).errBadReact185 });
    /* loop240: this face takes only emoji + want (the room
       client POSTs exactly those two form strings, CSRF in the
       header; no other client in the tree sends it more;
       loop185 guarded stated non-string/bracket emoji/want),
       but any other stated field was swallowed and the
       reaction was really written + broadcast behind 200 ok
       -- JSON confirm:false/"0"/0/null/["yes"]/{}/true, a
       stated silent=/pin=/notify= or bracket confirm[]=false /
       confirm[x]="0" beside a valid emoji+want inserted (or,
       want "0", deleted) the group_message_reactions row with
       the stated part dropped, form confirm=0 / confirm[]=0
       likewise, and a lone stated field read as the generic
       bad_emoji line. Refuse whole (badreact240, reaction
       unchanged, no rate budget burned) after the loop185
       checks and before the rate check, so the existing
       signed-out/non-member/blocked/muted/gone gates still
       answer first and leak nothing new; bracket keys of the
       known fields stay badreact185, missing want (flip),
       want "1"/"0", garbage want/emoji strings and a lone
       _csrf transport field are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody in
       server.js (outside this tree) and stay indistinguishable
       from empty. */
    if (Object.keys(form185).some((k240) => k240 !== '_csrf'
        && k240 !== 'emoji' && k240 !== 'want'
        && !k240.startsWith('emoji[') && !k240.startsWith('want[')))
      return ctx.json(400, { ok: false, error: 'badreact240', message: G(ctx).errBadReact240 });
    /* loopnight114: no rate cap — toggle spam hammered the DB (and
       would now spam the room broadcast). 60/min/user/group. */
    const rkey114 = `${ctx.user.id}:${g.id}`, rnow114 = Date.now();
    const rwin114 = (reactLog114.get(rkey114) || []).filter(ts => rnow114 - ts < 60000);
    if (rwin114.length >= 60) return ctx.json(429, { ok: false, error: 'rate_limited' });
    rwin114.push(rnow114); reactLog114.delete(rkey114); reactLog114.set(rkey114, rwin114);
    capMap(reactLog114, 10000);
    const wantRaw = String(ctx.form.want ?? '');
    /* loop152: a stated garbage want flipped the reaction like
       the bare old-shell form ("false" turned it ON). Missing
       keeps the flip; garbage is 400, no write. */
    if (ctx.form.want !== undefined && wantRaw !== '1' && wantRaw !== '0')
      return ctx.json(400, { ok: false, error: 'invalid_want' });
    const out = toggleReaction(ctx.db, Number(m[2]), ctx.user.id, String(ctx.form.emoji || ''),
      wantRaw === '1' ? true : wantRaw === '0' ? false : undefined); /* loopnight44 desired-state */
    if (out === null) return ctx.json(400, { ok: false, error: 'bad_emoji' });
    /* loopnight114: other members never saw a reaction until reload
       (backfill only carries new messages). Broadcast the counts;
       mine is per-viewer, so clients merge preserving their own
       flags (the actor's other tabs take want). */
    if (out.changed) ctx.hub?.broadcast(g.id, { type: 'reaction', groupId: g.id, messageId: Number(m[2]), seq: out.seq, actorId: ctx.user.id, emoji: out.emoji, on: out.on, reactions: out.reactions.map(r => ({ emoji: r.emoji, count: r.count })) });
    return ctx.json(200, { ok: true, reactions: out.reactions, seq: out.seq });
  }],
  ['POST', /^\/groups\/(\d+)\/members\/(\d+)\/(kick|mute|unmute)$/, (ctx, m) => memberAction(ctx, m)],
  ['POST', /^\/groups\/invites\/(\d+)\/(accept|decline)$/, (ctx, m) => inviteRespond(ctx, m)],
  ['POST', /^\/groups\/(\d+)\/invites\/(\d+)\/revoke$/, (ctx, m) => inviteRevoke(ctx, m)], /* loopnight116 */
];
