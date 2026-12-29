// auth.: sign-up / sign-in / account center for the BotWork line's single account system.
// Sign-up / recovery / email change use the email verification-code flow (6-digit codes, stored as HMAC hashes; see codes.js); passwords remain for everyday sign-in.
// Quick login: a config-switch framework for GitHub / Google / Telegram.
// pwfix1 (2026-12-28, Liam ruling): the CN region/prefix gate is REMOVED —
// quick login renders and its endpoints answer in CN exactly like intl,
// superseding the old "CN sites do no quick login (final)" rule. The only
// remaining gate is credential completeness: an unconfigured channel is
// not rendered and its endpoint 404s. Callback paths are the values
// pinned by the user on 2026-11-11 (/auth/github/callback,
// /auth/google/callback, /auth/telegram/callback — do not rename).
import { createHash } from 'node:crypto';
import {
  hashPasswordAsync, verifyPasswordAsync, maybeUpgradePasswordHash, DUMMY_PASSWORD_HASH, createSession, destroySession, destroyOtherSessions, revokeAppTokens, /* pwfix1 */
  destroySessionById, listSessions, listIdentities, findOrCreateIdentityUser, revokeLoginTickets,
  githubAuthorizeUrl, googleAuthorizeUrl, newState, deviceLabel, deviceDisplayName,
  telegramOidcAuthorizeUrl, pkceChallenge, newPkceVerifier, exchangeTelegramCode, verifyTelegramIdToken,
  noteLoginSighting,
} from './auth.js';
import { issueCode, verifyCode, voidIssuedCode, createPending, getPending, dropPending, normalizeCodeInput } from './codes.js'; /* loopnight43 tg code fold */
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */
import { issueChallenge, verifyChallenge, challengeFromForm } from './human.js';
import { turnstileWidget, verifyTurnstileToken } from './turnstile.js';
import { sendCodeMail, sendLoginAlertMail } from './mailer.js';
import { CALLBACK_PATHS } from './config.js';
import { hostFor } from './region.js';
import { page, rv, esc, ASSET_V, initialOf } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { cleanDisplayName } from './name-clean.js';
import { pick } from './i18n.js';
import { getBindingStatus, issueBindLink, redeemBindCode, unbindByUid } from './tg-gateway.js';
import { linkIdentityRow, unbindTelegram } from './tg-bridge.js';
import {
  USER_API_PROVIDERS, USER_API_SLOTS, AUX_SLOTS, FOLLOW_CHAT, isUserApiSlot, getUserApiConfig, saveUserApiConfig, deleteUserApiConfig,
  saveFollowChatSlot, saveOffSlot, saveSameConnSlot, userApiCred, listUserApiModels145, /* loop145 */ autoFillAccountSlots50, classifyModelCaps50, userApiView, userApiSlotViews, userApiProviderOptions, verifyUserApi, assertPublicBaseUrl, storedUserApiKey, normalizeApiKey75, normalizeModel76,
} from './user-api.js';
import { subscriptionCardParts } from './pages-subscription.js';
import { accountWalletFold } from './pages-wallet.js';
import { listGrantsForSubject, revokeAllForSubject } from './oauth-as.js';
import { siteSubject } from './billing.js';
import { seedHostedBot, probeRateOk22 } from './hosted.js'; /* loop146 */
import { safeNextUrl, selfGateUrl, nextQuery } from './next-url.js'; /* loopnight101 */
/* loop50-api-auto: known-capability slot guard. Unknown capability
   is allowed (user's explicit pick); a model KNOWN to lack the
   slot's capability is refused before saving, never after a dead
   send. ocr accepts vision or chat; other slots need chat. */
export function slotCapsBad50(models, model, slot) { /* loop66-cap: exported for unit */
  const listed = (Array.isArray(models) ? models : []).find((x) => x.id === model);
  /* loop66-cap: effective caps minus probe-denied — a model
     measured unable to chat/image/vision must not save into that
     slot just because stale caps still list it. Unknown (no caps
     at all) stays the user's pick, as before. */
  const denied66 = listed && Array.isArray(listed.denied) ? listed.denied : [];
  const caps = (listed ? (listed.caps || []) : classifyModelCaps50(model, {}).caps)
    .filter((c) => !denied66.includes(c));
  if (!caps.length) {
    /* No effective caps: bad only when the slot's own need is
       measured-denied (ocr needs vision or chat, so both). A
       chat-denied model with unknown vision may still be the
       user's ocr pick. */
    if (slot === 'image') return denied66.includes('image_gen');
    if (slot === 'ocr') return denied66.includes('vision') && denied66.includes('chat');
    return denied66.includes('chat');
  }
  /* loop65-cap G3-A: the image slot needs image_gen (a chat+image
     model qualifies; a chat-only model saved here would die at
     generation time). Unknown capability stays the user's pick. */
  if (slot === 'image') return !caps.includes('image_gen');
  return slot === 'ocr' ? !(caps.includes('vision') || caps.includes('chat')) : !caps.includes('chat');
}

/* loop164: a STATED slot on the My-API POST faces must be one of
   the 7 real slot strings. The loop113 guard
   (`ctx.form.slot && !isUserApiSlot(...)`) let a stated empty slot
   (slot=, JSON null/false/0) fall through to 'chat' — remove
   deleted the chat credential and flashed saved, save targeted
   chat, models dialed the chat connection; a stated slot[]=image
   key was ignored the same way, and JSON slot:["image"]
   stringified into a real slot and acted on it. Absent slot keeps
   the legacy chat default; anything stated that is not a real
   slot string refuses and writes nothing. */
function statedSlotBad164(form) {
  if (!form || typeof form !== 'object') return false;
  if (Object.keys(form).some((k164) => k164.startsWith('slot['))) return true;
  return form.slot !== undefined
    && (typeof form.slot !== 'string' || !isUserApiSlot(form.slot));
}

/* loop146: account picker list view. loop145 returned bare ids —
   the classification verifyUserApi already computed was thrown
   away, so an embedding/image model sat in the chat-slot list
   indistinguishable from a chat model and only failed at save
   (notchat). The chat surface shows capability chips for the
   same list; the account surface was blind. Return ids (shape
   unchanged for old shells) plus effective caps per id (denied
   removed, label-whitelisted) and the ids KNOWN not to fit this
   slot (slotCapsBad50, the save guard itself). Unknown
   capability stays pickable — shown as unknown, never blocked. */
const CAP_LABELS146 = ['chat', 'vision', 'tools', 'image_gen', 'audio_in', 'audio_out', 'embedding', 'reasoning', 'rerank', 'video_gen', 'moderation', 'longctx'];
export function modelListView146(models, slot) {
  const ids = [], caps146 = {}, bad146 = [], seen = new Set();
  for (const m of (Array.isArray(models) ? models : [])) {
    const id = m && m.id;
    if (typeof id !== 'string' || !id || id.length > 200 || seen.has(id)) continue;
    seen.add(id); ids.push(id);
    const denied = Array.isArray(m.denied) ? m.denied : [];
    caps146[id] = (Array.isArray(m.caps) ? m.caps : [])
      .filter((c) => CAP_LABELS146.includes(c) && !denied.includes(c));
    if (slotCapsBad50(models, id, slot)) bad146.push(id);
    if (ids.length >= 500) break;
  }
  return { models: ids, caps146, bad146 };
}

// Fire-and-forget first-bot seeding (2026-12-13 audit): a fresh account
// gets its hosted 'default' bot at sign-up so skills etc. are usable
// immediately; failure never blocks sign-in (skills routes lazy-ensure).
function seedBotSoon(ctx, userId) {
  try {
    if (ctx.db.prepare('SELECT 1 FROM hosted_bots WHERE user_id = ? LIMIT 1').get(userId)) return;
    seedHostedBot(ctx.db, ctx.cfg, userId).catch(() => {});
  } catch { /* hosted book may not exist in unit contexts */ }
}


const errMsg = (l, code) => ({
  bad: l.errBad, exists: l.errExists, email: l.errEmail, pw: l.errPw, state: l.errState, disabled: l.errDisabled,
  tos: l.errTos, cooldown: l.errCooldown, limit: l.errLimit, daily_email: l.errLimit, daily_ip: l.errLimit,
  // Verification-code errors use "how to fix it" copy (T-72, form style 13, item 11): copy the 6 digits exactly,
  // valid for 10 minutes, repeated mistakes void the code and require a fresh one — the old errBadcode only said incorrect and users did not know the next step.
  mailcfg: l.errMailcfg, mailfail: l.errMailfail, badcode: l.errBadcodeFix, nocode: l.errBadcodeFix, attempts: l.errBadcodeFix, expired: l.errExpired,
  blocked: l.errBlocked, human: l.errHuman, notdone150: l.errNotDone150, /* loop150 */
  nametoolong160: l.errNameTooLong160, /* loop160 */
  badacct172: l.errBadAcct172, /* loop172 */
  badmail173: l.errBadMail173, /* loop173 */
  badreg174: l.errBadReg174, /* loop174 */
  badforgot175: l.errBadForgot175, /* loop175 */
  badforgotverifypage275: l.errBadForgotVerifyPage275, /* loop275 */
  badregcode176: l.errBadRegCode176, /* loop176 */
  badregisterverifypage276: l.errBadRegisterVerifyPage276, /* loop276 */
  badacctemailverifypage277: l.errBadAcctEmailVerifyPage277, /* loop277 */
  badacctemailcodepage285: l.errBadAcctEmailCodePage285, /* loop285 */
  badlogin179: l.errBadLogin179, /* loop179 */
  badloginpage279: l.errBadLoginPage279, /* loop279 */
  badregisterpage280: l.errBadRegisterPage280, /* loop280 */
  badforgotpage281: l.errBadForgotPage281, /* loop281 */
  baddelete189: l.errBadDelete189, /* loop189 */
  badlogoutothers212: l.errBadLogoutOthers212, /* loop212 */
  baddelcancel213: l.errBadDelCancel213, /* loop213 */
  badsessionrevoke214: l.errBadSessionRevoke214, /* loop214 */
  badlogout224: l.errBadLogout224, /* loop224 */
  badacctconsent228: l.errBadAcctConsent228, /* loop228 */
}[code] || l.errGeneric);
const flashMsg = (l, f) => ({ saved: l.saved, others: l.othersOut, sent: l.mailSent, reset: l.resetDone, delreq: l.delPending }[f] || '');

// Quick-login brand marks (user ruling 2026-11-22): official logos as
// inline SVG (no external CDN), each on its provider's brand colour,
// rendered as one row of compact pills by .oauth-row/.oa-* in app.css.
const OA_ICON = {
  github: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
  google: '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303C33.654 32.657 30.223 36 24 36c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/><path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/><path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/><path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/></svg>',
  telegram: '<svg viewBox="0.9 6.9 17.2 12.3" fill="currentColor" aria-hidden="true"><path d="M16.906 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
};

/* pwfix1: no region/prefix gate (see header). In CN the Google leg
   may be unreachable on a non-free network, so the zone carries an
   honest hint line there instead of a silently dead button. */
function oauthZone(ctx, l, next = '') { /* loopnight101: OAuth legs keep the return target */
  const en = ctx.cfg.oauthEnabled;
  if (!en.github && !en.google && !en.telegram) return '';
  const bits = [];
  const nq = nextQuery(next, true);
  if (en.github) bits.push(`<a class="oauth-btn oa-github" href="/auth/github${nq}">${OA_ICON.github}<span>GitHub</span></a>`);
  if (en.google) bits.push(`<a class="oauth-btn oa-google" href="/auth/google${nq}">${OA_ICON.google}<span>Google</span></a>`);
  // F-2 (T-72): Telegram moved to the OIDC authorization-code flow — an in-house button jumps to /auth/telegram to start,
  // and the official widget iframe is no longer embedded (fixed width ignoring its container, black blocks on both ends at 390px — pointed out by the user's real-device test).
  if (en.telegram) bits.push(`<a class="oauth-btn oa-telegram" href="/auth/telegram${nq}">${OA_ICON.telegram}<span>Telegram</span></a>`);
  const cnHint = (ctx.region === 'cn' || ctx.prefix) && en.google
    ? `<p class="tiny" style="text-align:center;margin:8px 0 0">${l.oauthCnHint}</p>` : ''; /* pwfix1 */
  return `<div class="oauth-zone"><p class="tiny" style="text-align:center;margin:0 0 10px">${l.orFast}</p><div class="oauth-row">${bits.join('')}</div>${cnHint}</div>`;
}

// In-house human-verification field (T-45): server-issued challenge, plain-text arithmetic (screen-reader accessible), one-time token submitted with the form;
// the honeypot field is invisible to humans and never filled by them; bots that fill it are rejected. When the gate is off (HQ humanCheckEnabled=0) it is not rendered.
// (T-45 note, superseded in part by T-120, user order 2026-11-17: the sign-in form once again embeds a
// Turnstile widget — src/turnstile.js, login key set from HQ settings; T-120b, user order 2026-11-18,
// extended the same widget to the register form. This in-house field is a separate gate and stays.)
function humanField(ctx, l) {
  const ch = issueChallenge(ctx.db, ctx.cfg, ctx.ip);
  if (!ch) return '';
  return `<div class="field"><label for="ha">${esc(l.humanTitle)}</label>
      <p class="small" style="margin:0 0 6px">${esc(l.humanCalc)} <strong class="mono human-q" data-a="${ch.a}" data-op="${ch.op}" data-b="${ch.b}">${esc(ch.text)} = ?</strong></p>
      <input id="ha" name="human_answer" inputmode="numeric" autocomplete="off" required data-err-required="${esc(l.errHuman)}">
      <input type="hidden" name="human_token" value="${ch.token}">
      <input type="text" name="human_hp" value="" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0"></div>`;
}
// Form human verification (the unified entry for the sign-in / code-issuing same gate): inputs come from form fields, ip from the request IP.
const humanOk = (ctx) => verifyChallenge(ctx.db, ctx.cfg, { ...challengeFromForm(ctx.form), ip: ctx.ip });

function authShell(ctx, { title, sub, inner }) {
  const l = pick('auth', ctx.lang);
  const valScript = `<script>window.BW_VAL=${JSON.stringify({ pwWeak: l.pwWeak, pwFair: l.pwFair, pwGood: l.pwGood, pwStrong: l.pwStrong, pwTipLen: l.pwTipLen, pwTipKinds: l.pwTipKinds })};</script>`;
  return page({ ...ctx, site: 'auth', title, body: `<div class="narrow"><div class="form-card">${rv(`<h1>${esc(title)}</h1><p class="mut small">${esc(sub)}</p>${valScript}${inner}`, 0)}</div></div>` });
}

// sso1 QR sign-in panel (login page): entry button opens the panel,
// a ticket is created, the code is drawn locally by /qr.js (vendored
// MIT encoder, no third-party QR service), status polls every 2s,
// scanned shows who is confirming, expiry/denial quietly rotates to
// a fresh code in place, approval redeems and lands on the original
// target. Poll failures retry with a human line, never a dead panel.
const QR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01M17 17h.01"/></svg>';
function qrZone(ctx, l, next) {
  const cfg = JSON.stringify({
    next: next || '',
    fallback: `${ctx.links.chat}/agent`,
    t: { hint: l.qrHint, waiting: l.qrWaiting, scanned: l.qrScanned, scannedAs: l.qrScannedAs, expired: l.qrExpired, denied: l.qrDenied, error: l.qrError, success: l.qrSuccess },
  });
  return `<div class="qr-zone">
    <button type="button" class="qr-entry" id="bwQrBtn" aria-expanded="false">${QR_ICON}<span>${esc(l.qrBtn)}</span></button>
    <div class="qr-panel" id="bwQrPanel" hidden>
      <div class="qr-code" id="bwQrCode" role="img" aria-label="${esc(l.qrBtn)}"></div>
      <p class="qr-status" id="bwQrStatus" aria-live="polite"></p>
      <p class="qr-hint">${esc(l.qrHint)}</p>
    </div>
  </div>
  <script src="/qr.js?v=${ASSET_V}" defer></script>
  <script>(function(){
  var C=${cfg};
  var btn=document.getElementById('bwQrBtn'),panel=document.getElementById('bwQrPanel'),codeEl=document.getElementById('bwQrCode'),st=document.getElementById('bwQrStatus');
  if(!btn||!panel)return;
  var ticket='',timer=null,countTimer=null,left=0,deadline=0,open=false,fails=0,gen=0;
  function tSig(ms){if(typeof AbortController==='undefined')return undefined;var c=new AbortController();setTimeout(function(){try{c.abort();}catch(e){}},ms);return c.signal;} /* loopnight45: hung QR fetch killed the poll/retry chain forever */
  function say(t){st.textContent=t;}
  function stop(){if(timer)clearTimeout(timer);if(countTimer)clearInterval(countTimer);timer=countTimer=null;}
  function draw(url){
    /* loopcont1: the encoder-load retry was unbounded — if /qr.js
       was blocked or 404'd, this spun a 120ms timer forever (and
       every ticket rotation stacked another). Cap at ~6s, then say
       so; a stale draw (panel closed / ticket rotated) never paints
       over the current code. */
    var g=gen,tries=0;
    function go(){
      if(g!==gen||!open)return;
      if(typeof qrcode!=='function'){
        if(++tries>50){say(C.t.error);return;}
        setTimeout(go,120);return;
      }
      try{var q=qrcode(0,'M');q.addData(String(url||'').slice(0,1024));q.make();if(g===gen&&open)codeEl.innerHTML=q.createSvgTag({scalable:true,margin:0});}
      catch(e){say(C.t.error);}
    }
    go();
  }
  function tick(){
    left=Math.max(0,Math.ceil((deadline-Date.now())/1000));if(left>0&&ticket){say(C.t.waiting.replace('{s}',String(left)));} /* loopnight49: decrement-per-tick drifted from real expiry under background timer throttling */
  }
  function create(notice){
    var g=++gen;stop();
    if(notice)say(notice);
    fetch('/api/auth/qr/create',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({next:C.next}),signal:tSig(15000)})
    .then(function(r){return r.json();})
    .then(function(d){
      if(g!==gen||!open)return;
      if(!d||!d.ok||!d.ticket){say(C.t.error);timer=setTimeout(function(){create();},4000);return;}
      fails=0;ticket=d.ticket;left=Math.min(600,Math.max(1,Number(d.expiresIn)||120));deadline=Date.now()+left*1000; /* loopnight49 clamp */
      draw(d.qrUrl);tick();
      countTimer=setInterval(tick,1000);
      timer=setTimeout(poll,1500);
    })
    .catch(function(){if(g!==gen||!open)return;say(C.t.error);timer=setTimeout(function(){create();},4000);});
  }
  function poll(){
    var g=gen;
    fetch('/api/auth/qr/status?ticket='+encodeURIComponent(ticket),{credentials:'same-origin',signal:tSig(10000)})
    .then(function(r){return r.json();})
    .then(function(d){
      if(g!==gen||!open)return;
      if(!d||!d.ok){throw new Error('bad');}
      fails=0;
      if(d.state==='pending'){timer=setTimeout(poll,2000);return;}
      if(d.state==='scanned'){
        if(countTimer)clearInterval(countTimer);
        var name=d.userHint&&(d.userHint.displayName||d.userHint.emailMasked);
        say(name?C.t.scannedAs.replace('{name}',function(){return name;}):C.t.scanned);
        timer=setTimeout(poll,1500);return;
      }
      if(d.state==='approved'){redeem();return;}
      if(d.state==='redeemed'){say(C.t.success);location.href=C.next||C.fallback;return;}
      create(d.denied?C.t.denied:C.t.expired);
    })
    .catch(function(){
      if(g!==gen||!open)return;
      fails++;if(fails>=2)say(C.t.error);
      timer=setTimeout(poll,Math.min(8000,2000*fails));
    });
  }
  function redeem(){
    var g=gen;stop();say(C.t.success);
    fetch('/api/auth/qr/redeem',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:ticket}),signal:tSig(15000)})
    .then(function(r){return r.json();})
    .then(function(d){
      if(g!==gen)return;
      if(d&&d.ok){location.href=d.next||C.next||C.fallback;return;}
      create(C.t.expired);
    })
    .catch(function(){if(g!==gen)return;say(C.t.error);timer=setTimeout(redeem,3000);});
  }
  btn.addEventListener('click',function(){
    open=!open;panel.hidden=!open;btn.setAttribute('aria-expanded',String(open));
    if(open){create();panel.scrollIntoView({block:'nearest',behavior:'smooth'});}
    else{gen++;stop();}
  });
  })();</script>`;
}

// sso1 landing for a scanned QR opened outside the app: explain, and
// when this browser is already signed in, offer the same confirm the
// app would show (one-tap authorization without re-login).
function qrLoginPage(ctx) {
  const l = pick('auth', ctx.lang);
  const t = String(ctx.query.t || '');
  const valid = /^[A-Za-z0-9_-]{16,64}$/.test(t);
  let inner;
  if (ctx.user && valid) {
    const cfg = JSON.stringify({ t, done: l.qrDone, invalid: l.qrInvalid, error: l.qrError });
    inner = `<p class="mut small">${esc(l.qrConfirmHint)}</p>
    <p class="qr-status" id="bwQrSt" aria-live="polite"></p>
    <div class="qr-actions">
      <button type="button" class="btn primary" id="bwQrOk">${esc(l.qrApprove)}</button>
      <button type="button" class="btn" id="bwQrNo">${esc(l.qrDeny)}</button>
    </div>
    <script>(function(){
    var C=${cfg};var st=document.getElementById('bwQrSt');
    function post(path,body){var sig;if(typeof AbortController!=='undefined'){var c=new AbortController();setTimeout(function(){try{c.abort();}catch(e){}},15000);sig=c.signal;}return fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:sig}).then(function(r){return r.json();});} /* loopnight45 deadline */
    post('/api/auth/qr/scan',{ticket:C.t}).then(function(d){
      if(!d||!d.ok){st.textContent=C.invalid;document.getElementById('bwQrOk').disabled=true;}
    }).catch(function(){st.textContent=C.error;});
    function decide(approve){
      var okB=document.getElementById('bwQrOk'),noB=document.getElementById('bwQrNo');
      if(okB.disabled&&noB.disabled)return;
      okB.disabled=true;noB.disabled=true; /* loopnight45: double-tap sent confirm twice */
      post('/api/auth/qr/confirm',{ticket:C.t,approve:approve}).then(function(d){
        st.textContent=d&&d.ok?C.done:C.invalid;
      }).catch(function(){st.textContent=C.error;okB.disabled=false;noB.disabled=false;});
    }
    document.getElementById('bwQrOk').addEventListener('click',function(){decide(true);});
    document.getElementById('bwQrNo').addEventListener('click',function(){decide(false);});
    })();</script>`;
  } else {
    inner = `<p class="mut small">${esc(valid ? l.qrUseAppHint : l.qrInvalid)}</p>`;
  }
  return authShell(ctx, { title: ctx.user && valid ? l.qrConfirmT : l.qrUseApp, sub: '', inner });
}


function loginPage(ctx, error = '') {
  const l = pick('auth', ctx.lang);
  const flash = flashMsg(l, ctx.query.flash || '');
  // A validated post-login return target rides the form as a hidden
  // field (see safeNextUrl); an invalid or absent one renders nothing.
  const next = safeNextUrl(ctx, ctx.query.next);
  const inner = `
    ${error ? `<div class="alert err">${esc(errMsg(l, error))}</div>` : ''}
    ${flash ? `<div class="alert ok">${esc(flash)}</div>` : ''}
    <form method="post" action="/login" data-bw-validate>
      <div class="field float"><input autocapitalize="off" spellcheck="false" id="em" name="email" type="email" required autocomplete="username" placeholder=" " data-val="email" data-err-email="${esc(l.errEmail)}" data-err-required="${esc(l.errEmail)}"><label for="em">${l.email}</label></div>
      <div class="field float"><input id="pw" name="password" type="password" required autocomplete="current-password" placeholder=" " data-err-required="${esc(l.password)}"><label for="pw">${l.password}</label></div>
      ${humanField(ctx, l)}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      ${turnstileWidget(ctx.db)}
      <button class="submit" type="submit">${l.loginBtn}</button>
    </form>
    <script>(function(){try{var em=document.getElementById('em');if(!em)return;var saved=window.localStorage.getItem('bw_last_email');if(saved&&!em.value)em.value=saved;if(em.form)em.form.addEventListener('submit',function(){try{window.localStorage.setItem('bw_last_email',(em.value||'').trim());}catch(e){}});}catch(e){}})();</script>
    <p class="switch-line"><a href="/forgot${nextQuery(next, true)}">${l.forgot}</a></p>
    <p class="tiny" style="margin-top:12px">${l.regionNote}</p>
    <p class="switch-line slim"><a href="/terms">${l.termsT}</a> · <a href="/privacy">${l.privacyT}</a></p>
    ${qrZone(ctx, l, next)}
    ${oauthZone(ctx, l, next)}
    <p class="switch-line">${l.noAcct} <a href="/register${nextQuery(next, true)}">${l.goReg}</a></p>`;
  return authShell(ctx, { title: l.loginT, sub: l.loginSub, inner });
}

function registerPage(ctx, error = '') {
  const l = pick('auth', ctx.lang);
  const next = safeNextUrl(ctx, ctx.query.next); /* loopnight101 */
  const inner = `
    ${error ? `<div class="alert err">${esc(errMsg(l, error))}</div>` : ''}
    <form method="post" action="/register/code" data-bw-validate>
      <div class="field float"><input id="nm" name="display_name" type="text" maxlength="40" autocomplete="nickname" placeholder=" "><label for="nm">${l.name}</label></div>
      <div class="field float"><input autocapitalize="off" spellcheck="false" id="em" name="email" type="email" required autocomplete="username" placeholder=" " data-val="email" data-err-email="${esc(l.errEmail)}" data-err-required="${esc(l.errEmail)}"><label for="em">${l.email}</label></div>
      <div class="field float"><input id="pw" name="password" type="password" required autocomplete="new-password" placeholder=" " data-val="pw" data-val-min="10" data-err-short="${esc(l.errPw)}" data-err-required="${esc(l.errPw)}" data-pw-strength><label for="pw">${l.password}</label><p class="tiny">${l.pwHint}</p></div>
      <div class="field"><label style="display:flex;gap:8px;align-items:flex-start;font-weight:400"><input type="checkbox" name="tos" required data-err-required="${esc(l.errTos)}" style="width:auto;margin-top:3px"><span>${l.tos}</span></label></div>
      ${humanField(ctx, l)}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      ${turnstileWidget(ctx.db)}
      <button class="submit" type="submit">${l.regBtn}</button>
    </form>
    <p class="tiny" style="margin-top:12px">${l.regionNote}</p>
    ${oauthZone(ctx, l, next)}
    <p class="switch-line">${l.haveAcct} <a href="/${nextQuery(next, true)}">${l.goLogin}</a></p>`;
  return authShell(ctx, { title: l.regT, sub: l.regSub, inner });
}

function verifyPage(ctx, { kind, error = '' }) {
  const l = pick('auth', ctx.lang);
  const next = safeNextUrl(ctx, ctx.query.next); /* loopnight101 */
  const pending = getPending(ctx.db, ctx.cookies.bw_pending, kind);
  const isReg = kind === 'register';
  const devCode = ctx.cfg.mode !== 'production' && pending?.payloadObj?.devCode ? pending.payloadObj.devCode : '';
  const inner = `
    ${error ? `<div class="alert err">${esc(errMsg(l, error))}</div>` : ''}
    <p class="mut small">${l.codeHint}</p>
    ${devCode ? `<div class="alert ok">${l.devCode} <strong class="mono">${esc(devCode)}</strong></div>` : ''}
    <form method="post" action="${isReg ? '/register/verify' : '/forgot/verify'}" data-bw-validate>
      <div class="field" ${['badcode', 'nocode', 'attempts', 'expired'].includes(error) ? 'data-code-error="1"' : ''}><label for="cd">${l.code}</label><input autocapitalize="off" spellcheck="false" id="cd" name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="12" data-code-len="6" data-code-input data-val="code" data-err-code="${esc(l.errBadcodeFix)}" data-err-required="${esc(l.errBadcodeFix)}"></div>
      ${isReg ? '' : `<div class="field float"><input id="pw" name="password" type="password" required autocomplete="new-password" placeholder=" " data-pw-strength data-val="pw" data-val-min="10" data-err-short="${esc(l.errPw)}" data-err-required="${esc(l.errPw)}"><label for="pw">${l.newPw}</label><p class="tiny">${l.pwHint}</p></div>`}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      <button class="submit" type="submit">${isReg ? l.verifyBtn : l.resetBtn}</button>
    </form>
    <p class="switch-line"><a href="${isReg ? '/register' : '/forgot'}${nextQuery(next, true)}">${l.back}</a></p>`;
  return authShell(ctx, { title: isReg ? l.regT : l.forgotT, sub: pending ? pending.email : '', inner });
}

function forgotPage(ctx, error = '') {
  const l = pick('auth', ctx.lang);
  const next = safeNextUrl(ctx, ctx.query.next); /* loopnight101 */
  const inner = `
    ${error ? `<div class="alert err">${esc(errMsg(l, error))}</div>` : ''}
    <form method="post" action="/forgot" data-bw-validate>
      <div class="field float"><input autocapitalize="off" spellcheck="false" id="em" name="email" type="email" required autocomplete="email" placeholder=" " data-val="email" data-err-email="${esc(l.errEmail)}" data-err-required="${esc(l.errEmail)}"><label for="em">${l.email}</label></div>
      ${humanField(ctx, l)}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      <button class="submit" type="submit">${l.sendCode}</button>
    </form>
    <p class="switch-line"><a href="/${nextQuery(next, true)}">${l.goLogin}</a></p>`;
  return authShell(ctx, { title: l.forgotT, sub: l.forgotSub, inner });
}

// —— My API (upgrade batch 2): the account-level standing API config ——
// Provider picker = the in-house dropdown (hidden input + button + listbox,
// the HQ key-pool pattern; no native select anywhere on user surfaces). The
// base-URL row exists only for the custom (openai-compatible) provider; the
// inline script keeps it in sync, mirroring the HQ pool form's behavior.
function apiProviderDd(ctx, l, current) {
  const opts = userApiProviderOptions(ctx.lang, l.apiCustom);
  const cur = opts.find((p) => p.id === current) || opts[0];
  return `<div class="hq-dd" data-dd><input type="hidden" name="provider" value="${esc(cur.id)}">
    <button type="button" class="hq-dd-btn" data-dd-btn aria-haspopup="listbox" aria-expanded="false"><span>${esc(cur.label)}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="hq-dd-list" data-dd-list hidden role="listbox">${opts.map((p) => `<button type="button" class="hq-dd-it${p.id === cur.id ? ' is-cur' : ''}" data-v="${esc(p.id)}" role="option" aria-selected="${p.id === cur.id ? 'true' : 'false'}" tabindex="-1">${esc(p.label)}</button>`).join('')}</div></div>`;
}
const API_DD_JS = `<script>
(function(){
  document.querySelectorAll('[data-dd]').forEach(function(dd){
    var btn=dd.querySelector('[data-dd-btn]'), list=dd.querySelector('[data-dd-list]'), input=dd.querySelector('input[type=hidden]');
    var form=dd.closest('form'); var urlRow=form ? form.querySelector('[data-baseurl-row]') : null;
    function syncUrl(){ if(urlRow) urlRow.hidden = input.value !== 'openai-compatible'; }
    /* loopnight62: keyboard parity with BwUi.pickField + truthful
       aria-expanded/aria-selected (outside click and opening a
       sibling used to hide the list while expanded stayed true,
       options had no selected state for AT, Escape did nothing and
       picking dropped focus to <body>). */
    function ddClose(refocus){ var was=!list.hidden; list.hidden=true; btn.setAttribute('aria-expanded','false'); if(was&&refocus) btn.focus({preventScroll:true}); }
    function ddOpen(){ document.querySelectorAll('[data-dd]').forEach(function(o){ if(o!==dd){ var l=o.querySelector('[data-dd-list]'); if(l) l.hidden=true; var b=o.querySelector('[data-dd-btn]'); if(b) b.setAttribute('aria-expanded','false'); } });
      list.hidden=false; btn.setAttribute('aria-expanded','true');
      var sel=list.querySelector('[aria-selected="true"]')||list.querySelector('.hq-dd-it');
      if(sel){ try{ sel.focus({preventScroll:true}); }catch(e){ sel.focus(); } if(sel.scrollIntoView) sel.scrollIntoView({block:'nearest'}); } }
    btn.addEventListener('click',function(){ if(list.hidden) ddOpen(); else ddClose(true); });
    btn.addEventListener('keydown',function(e){ if((e.key==='ArrowDown'||e.key==='ArrowUp')&&list.hidden){ e.preventDefault(); ddOpen(); } });
    list.addEventListener('keydown',function(e){
      if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); ddClose(true); return; }
      if(['ArrowDown','ArrowUp','Home','End'].indexOf(e.key)<0) return;
      var items=Array.prototype.slice.call(list.querySelectorAll('.hq-dd-it'));
      var i=items.indexOf(document.activeElement); if(!items.length) return;
      e.preventDefault();
      var next=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i-1);
      items[next].focus({preventScroll:true}); if(items[next].scrollIntoView) items[next].scrollIntoView({block:'nearest'});
    });
    list.querySelectorAll('.hq-dd-it').forEach(function(it){
      it.addEventListener('click',function(){
        input.value=it.getAttribute('data-v');
        btn.querySelector('span').textContent=it.textContent;
        list.querySelectorAll('.hq-dd-it').forEach(function(x){ x.classList.toggle('is-cur', x===it); x.setAttribute('aria-selected', x===it?'true':'false'); });
        ddClose(true); syncUrl();
      });
    });
    syncUrl();
  });
  /* loop78: connection already filled -> model-only by default;
     provider/key/base live behind the separate toggle. */
  document.querySelectorAll('[data-api-separate78]').forEach(function(btn){
    var form=btn.closest('form'); var box=form?form.querySelector('[data-api-conn78]'):null;
    var note=form?form.querySelector('[data-api-pickonly78]'):null;
    if(!box) return;
    btn.addEventListener('click',function(){
      box.hidden=!box.hidden;
      btn.setAttribute('aria-expanded',box.hidden?'false':'true');
      btn.textContent=box.hidden?btn.getAttribute('data-label-show'):btn.getAttribute('data-label-hide');
      if(note) note.hidden=!box.hidden;
      if(!box.hidden){ var k=box.querySelector('#apik'); if(k) k.focus({preventScroll:true}); }
    });
  });
  /* loop145: account model picker — fetch the list from the
     stored (or just-typed) connection and tap to fill; the
     hand-typed input stays as the no-list fallback. Pick-only
     (connection already filled) auto-fetches once, like the
     chat slot panel opening. */
  document.querySelectorAll('[data-api-fetch145]').forEach(function(btn){
    var form=btn.closest('form'); if(!form) return;
    var inp=form.querySelector('#apim'), list=form.querySelector('[data-api-models145]'), note=form.querySelector('[data-api-models-note145]');
    if(!inp||!list) return;
    var busy145=false;
    /* loop146: capability labels + slot-fit. Rows say what the
       model can do (chat-picker labels); a model known not to
       fit this slot is disabled in the list instead of failing
       only at save. Unknown capability stays pickable. */
    var capLab146={}; try{ capLab146=JSON.parse(btn.getAttribute('data-caplabels146')||'{}'); }catch(e146){}
    function field145(name){ var el=form.querySelector('[name="'+name+'"]'); return el?el.value:''; }
    function show145(){ if(list.children.length) list.hidden=false; }
    function fetch145(){
      if(busy145) return; busy145=true; btn.disabled=true; if(note) note.textContent='';
      fetch((window.BW_BASE||'')+'/account/api/models',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':field145('_csrf')},body:JSON.stringify({slot:field145('slot'),provider:field145('provider'),api_key:field145('api_key'),base_url:field145('base_url')})})
        .then(function(r){ return r.json(); })
        .then(function(j){
          busy145=false; btn.disabled=false;
          if(j&&j.ok&&j.models&&j.models.length){
            list.textContent='';
            var bad146={}; (j.bad146||[]).forEach(function(id){ bad146[id]=1; });
            j.models.forEach(function(m){
              var o=document.createElement('button'); o.type='button'; o.className='mdl-item'+(m===inp.value?' is-cur':''); o.setAttribute('role','option'); o.setAttribute('aria-selected',m===inp.value?'true':'false'); o.setAttribute('data-v',m);
              var caps146=((j.caps146||{})[m]||[]).map(function(c){ return capLab146[c]||c; });
              o.textContent=m+' \u00b7 '+(caps146.length?caps146.join(' \u00b7 '):(capLab146.unknown||'Capability unknown'))+(bad146[m]?' \u00b7 '+(btn.getAttribute('data-nofit146')||'Not suited to this slot'):'');
              if(bad146[m]){ o.disabled=true; o.setAttribute('aria-disabled','true'); }
              o.addEventListener('click',function(){ inp.value=m; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); list.hidden=true; if(note) note.textContent=''; });
              list.appendChild(o);
            });
            list.hidden=false;
          } else {
            list.hidden=true;
            if(note) note.textContent=(j&&j.ok)?btn.getAttribute('data-empty145'):(j&&j.code==='rate')?btn.getAttribute('data-rate146'):btn.getAttribute('data-fail145');
          }
        })
        .catch(function(){ busy145=false; btn.disabled=false; list.hidden=true; if(note) note.textContent=btn.getAttribute('data-fail145'); });
    }
    btn.addEventListener('click',fetch145);
    inp.addEventListener('focus',show145);
    var composing146=false;
    inp.addEventListener('compositionstart',function(){ composing146=true; });
    inp.addEventListener('compositionend',function(){ composing146=false; });
    inp.addEventListener('input',function(){
      var q=inp.value.trim().toLowerCase(); if(!list.children.length) return;
      var any145=false;
      Array.prototype.forEach.call(list.children,function(o){ var hit=!q||(o.getAttribute('data-v')||'').toLowerCase().indexOf(q)>=0; o.style.display=hit?'':'none'; if(hit) any145=true; });
      list.hidden=!any145;
    });
    /* loop146: HQ mdl mirror (loopnight89) — arrows move, Enter
       picks; before, Enter submitted the whole save form (a
       verify dial) with the list open and arrows did nothing. */
    inp.addEventListener('keydown',function(e){
      if(composing146||e.isComposing||list.hidden) return;
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp'&&e.key!=='Enter') return;
      var items=Array.prototype.filter.call(list.children,function(it){ return it.style.display!=='none'&&!it.disabled; });
      if(!items.length) return;
      var cur=list.querySelector('.mdl-item.is-cur:not([disabled])'), i=items.indexOf(cur);
      if(e.key==='Enter'){ if(cur&&cur.style.display!=='none'){ e.preventDefault(); cur.click(); } return; }
      e.preventDefault();
      var next=e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i<0?0:i-1);
      Array.prototype.forEach.call(list.children,function(it,j){ var on=it===items[next]; it.classList.toggle('is-cur',on); it.setAttribute('aria-selected',on?'true':'false'); });
      if(items[next].scrollIntoView) items[next].scrollIntoView({block:'nearest'});
    });
    document.addEventListener('click',function(e){ if(!e.target.closest('[data-api-models145]')&&e.target!==inp&&e.target!==btn) list.hidden=true; });
    document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229) list.hidden=true; });
    if(btn.getAttribute('data-auto145')==='1') fetch145();
  });
  document.addEventListener('click',function(e){ if(!e.target.closest('[data-dd]')) document.querySelectorAll('[data-dd]').forEach(function(o){ var l=o.querySelector('[data-dd-list]'); var b=o.querySelector('[data-dd-btn]'); var hadFocus=l&&l.contains(document.activeElement); if(l) l.hidden=true; if(b){ b.setAttribute('aria-expanded','false'); if(hadFocus) b.focus({preventScroll:true}); } }); }); /* loopnight62 expanded truth + focus return */
})();
</script>`;

// Account folds (2026-11-23 compaction, user report: the account page
// was one long waterfall): every card collapses to a one-line summary
// head — card title + current-state line + chevron — in the house fold
// form (details/summary with fully self-styled summary, the .bw2-fold
// discipline: no native marker, custom chevron, four states in
// app.css; no JS involved, so a script failure can never hide a form).
// Card titles keep their h3.card-t inside the summary (outline
// discipline unchanged). Only the profile card renders open by
// default, plus any card carrying a state the user must see right
// away: a pending email change / page error, an API save error, a
// Telegram bind flash, a subscription flash, or a live deletion
// request. All forms, buttons, links, ids and submit paths inside the
// fold bodies are byte-identical to the pre-fold cards.
// title/status arrive pre-escaped from the call sites.
const acctFold = ({ title, status = '', open = false, cls = '', plainTitle = false }, inner) => `
      <details class="card acct-fold${cls ? ` ${cls}` : ''}"${open ? ' open' : ''}>
        <summary class="acct-fold-hd">${plainTitle ? `<span class="card-t">${title}</span>` : `<h3 class="card-t">${title}</h3>`}${status ? `<span class="acct-fold-sum">${status}</span>` : ''}</summary>
        <div class="acct-fold-bd">${inner}</div>
      </details>`;

async function accountPage(ctx) {
  const l = pick('auth', ctx.lang);
  const oauthL = pick('oauth', ctx.lang);
  const u = ctx.user;
  const full = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
  // My API section state: the masked view only — the stored key never renders.
  const apiSlot = isUserApiSlot(ctx.query.slot) ? String(ctx.query.slot) : 'chat';
  const apiView = userApiView(ctx.db, u.id, apiSlot);
  const apiSlotViews = userApiSlotViews(ctx.db, u.id);
  const apiSlotName = (slot) => l['apiSlot' + slot.charAt(0).toUpperCase() + slot.slice(1)] || slot;
  const apiSlotLinks = USER_API_SLOTS.map((slot) => {
    const v = apiSlotViews[slot];
    const st = !v ? l.apiSlotUnset : v.off ? (l.apiOffSlot50 || 'Off') : v.sameConn ? `${l.apiSameConn50 || 'Same connection'} · ${v.model}` : v.followChat ? `${l.apiSameConn50 || 'Same connection'} · ${v.model || ''}` : v.model;
    return `<a class="btn sm${slot === apiSlot ? ' primary' : ''}" href="/account?slot=${slot}#myapi" style="min-height:48px;display:inline-flex;align-items:center">${esc(apiSlotName(slot))} · ${esc(st)}</a>`;
  }).join(' ');
  const apiOpts = userApiProviderOptions(ctx.lang, l.apiCustom);
  const apiProvName = apiView ? (apiOpts.find((p) => p.id === apiView.provider)?.label || apiView.provider) : '';
  /* loop78: same rule as the loop77 image panel, every account
     slot (chat included): a filled connection (this slot's own,
     same-conn/follow/implicit reference, or the chat connection
     an unset aux/image slot would reference) means pick-model-
     only — provider/key/base hidden behind the separate toggle
     instead of inviting a refill. Off slots keep the form (the
     way back is filling or restoring). No connection: form as
     before. Hidden fields still submit their current values, so
     a model-only save keeps provider/base and the blank key
     keeps/references the stored one (handler below). */
  const apiPickOnly78 = !!(apiView ? !apiView.off : (apiSlot !== 'chat' && apiSlotViews.chat));
  const apiOnText = apiView && apiView.off ? (l.apiOffSlot50 || 'Off')
    : apiView && (apiView.followChat || apiView.sameConn)
      ? `${l.apiSameConn50 || 'Same connection'} · ${apiProvName} · ${apiView.model} · ${apiView.masked}`
      : apiView ? l.apiOn.replace('{provider}', () => apiProvName).replace('{model}', () => apiView.model).replace('{mask}', () => apiView.masked) : '';
  const apiErrText = ctx.query.apierror
    ? ({ fields: l.apiErrFields, auth: l.apiErrAuth, model: l.apiErrModel, reach: l.apiErrReach, url: l.apiErrUrl, notchat: l.apiErrNotchat, rate: l.apiErrRate146, notdone150: l.errNotDone150, slot163: l.apiErrSlot163, slot164: l.apiErrSlot164, badapimode184: l.errBadApiMode184, badapiremove226: l.errBadApiRemove226, badapifollow227: l.errBadApiFollow227, badapipage278: l.errBadApiPage278 }[ctx.query.apierror] /* loop278 */ /* loop227 */ /* loop226 */ /* loop184 */ /* loop164 */ /* loop163 */ /* loop150 */ /* loop146 */ || '')
    : '';
  const sessions = listSessions(ctx.db, u.id, ctx.token);
  const identities = listIdentities(ctx.db, u.id);
  const fmt = (ts) => bwTs(ts); /* loopnight88 */
  const flash = ctx.query.flash || '';
  const flashText = flash === 'delreq' ? '' : flashMsg(l, flash);
  const flashHtml = flash === 'delreq'
    ? esc(l.delPending) + fmt((full.deletion_requested_at || Date.now()) + 7 * 24 * 3600 * 1000)
    : esc(flashText); /* loopnight88: fmt is HTML, cannot ride esc(flashText) */
  const errText = ctx.query.error === 'badprofile231' /* loop231: chat-namespace red line */
    ? pick('chat', ctx.lang).errBadProfile231
    : ctx.query.error === 'badpasswordpage273' /* loop273: chat-namespace red line */
    ? pick('chat', ctx.lang).errBadPasswordPage273
    : ctx.query.error === 'baddeletepage274' /* loop274: chat-namespace red line */
    ? pick('chat', ctx.lang).errBadDeletePage274
    : ctx.query.error ? errMsg(l, ctx.query.error) : '';
  /* loopcont12: the historical-order claim redirect lands here as
     ?subflash=claimed, but nothing rendered it — a successful claim
     read as silence (the B6 order-failure class, success side). */
  const subFlashText = ctx.query.subflash === 'claimed' ? (l.subFlashClaimed || '') : '';
  const sessHtml = sessions.map(s => `
    <div class="sess"><div><strong>${esc(deviceDisplayName(s.device, { ios: l.deviceIos, android: l.deviceAndroid, mac: l.deviceMac, windows: l.deviceWindows, linux: l.deviceLinux, unknown: l.deviceUnknown }))}</strong> ${s.current ? `<span class="pill warn">${l.cur}</span>` : ''}<br>
    <span class="tiny">${esc(s.ip || '')} · ${l.lastSeen} <span style="white-space:nowrap">${fmt(s.lastSeen)}</span></span></div>
    ${s.current ? '' : `<form class="inline-form" method="post" action="/account/sessions/${s.id}/revoke" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(l.revoke)}" data-confirm-ok="${esc(l.revoke)}"><button class="btn sm danger" type="submit">${l.revoke}</button></form>`}
    </div>`).join('');
  // Linked sign-ins (T-100): bound identities render as full rows (brand name, handle, linked date, status pill);
  // channels the deployment offers but this account has not linked render as rows too — Telegram carries its real
  // bind entry (the Mini App links to the signed-in account, see pages-app.js linkIdentity), the OAuth channels have
  // no bind-to-existing-account endpoint, so they carry the "not linked" pill plus the how-it-works note below
  // instead of a button that would silently switch accounts. No channels at all (unconfigured) falls
  // back to the plain none + not-offered lines.
  const PROV_NAME = { github: 'GitHub', google: 'Google', telegram: 'Telegram' };
  const provName = (p) => PROV_NAME[p] || p;
  const fmtD = (ts) => bwTs(ts, 'date'); /* loopnight88 */
  const boundProv = new Set(identities.map(i => i.provider));
  const idHtml = identities.map(i => `
    <div class="sess"><div><strong>${esc(provName(i.provider))}</strong><br>
    <span class="tiny">${i.username ? `${esc(i.username)} · ` : ''}${l.linkedOn} ${fmtD(i.created_at)}</span></div>
    <span class="pill warn">${l.provBound}</span></div>`).join('');
  const en2 = ctx.cfg.oauthEnabled;
  const chans = ['github', 'google', 'telegram'].filter(p => en2[p]); /* pwfix1: CN gate removed */
  const unbound = chans.filter(p => !boundProv.has(p));
  const chanHtml = unbound.map(p => `
    <div class="sess"><div><strong>${provName(p)}</strong></div>
    ${p === 'telegram' ? `<a class="btn sm" href="${ctx.links.app}">${l.linkedTgCta}</a>` : `<span class="pill">${l.provFree}</span>`}
    </div>`).join('');
  const linkedGuide = chans.length
    ? (unbound.length ? `<p class="mut small" style="margin-top:10px">${l.linkedHow}</p>` : '')
    : (identities.length ? '' : `<p class="mut small">${l.linkedNone}</p><p class="tiny" style="margin-top:8px">${l.linkedOff}</p>`);
  const chPending = getPending(ctx.db, ctx.cookies.bw_pending, 'change_email');
  // Telegram 双机器人绑定（T4）：绑定状态经网关桥现查（绑定行在两网关
  // 共享的绑定库里，一处绑定两机器人通用）。桥未配/网关不可达时诚实
  // 呈现对应状态，不假装已绑定或未绑定。
  const tgBridgeOn = Boolean(ctx.cfg.tgGatewaySecret);
  const tgBinding = tgBridgeOn ? await getBindingStatus(ctx.cfg, u.id) : null;
  const tgFlash = ctx.query.tgflash || '';
  const tgFlashText = tgFlash === 'linked' ? l.tgLinked
    : tgFlash === 'unlinked' ? l.tgUnlinked
    : tgFlash === 'codebad' ? l.tgCodeBad
    : tgFlash === 'badtgunbindpage282' ? l.errBadTgUnbindPage282 /* loop282 */
    : tgFlash === 'badtgcodepage283' ? l.errBadTgCodePage283 /* loop283 */
    : tgFlash === 'badtglinkpage284' ? l.errBadTgLinkPage284 /* loop284 */
    : tgFlash === 'down' ? l.tgDown : '';
  const tgBotRow = (botKey, name) => {
    if (!tgBridgeOn) return `<div class="sess"><div><strong>${esc(name)}</strong></div><span class="pill">${esc(l.tgUnknown)}</span></div>`;
    if (tgBinding && tgBinding.bound) return `<div class="sess"><div><strong>${esc(name)}</strong></div><span class="pill warn">${esc(l.tgBound)}</span></div>`;
    if (!tgBinding) return `<div class="sess"><div><strong>${esc(name)}</strong></div><span class="pill">${esc(l.tgDown)}</span></div>`;
    return `<div class="sess" style="align-items:flex-start"><div><strong>${esc(name)}</strong><br>
      <form class="inline-form" method="post" action="/account/tg/link"><input type="hidden" name="bot" value="${botKey}"><button class="btn sm" type="submit">${esc(l.tgLinkBtn)}</button></form>
      <form method="post" action="/account/tg/code" style="margin-top:8px"><input type="hidden" name="bot" value="${botKey}">
        <div class="field"><label>${esc(l.tgCodeLabel)}</label><input autocapitalize="off" spellcheck="false" name="code" inputmode="numeric" required maxlength="12" autocomplete="one-time-code" placeholder="${esc(l.tgCodePh)}"></div>
        <div class="acct-actions"><button class="btn sm" type="submit">${esc(l.tgCodeBtn)}</button></div></form>
      </div><span class="pill">${esc(l.tgNotBound)}</span></div>`;
  };
  const tgStatus = !tgBridgeOn ? esc(l.tgUnknown)
    : !tgBinding ? esc(l.tgDown)
    : tgBinding.bound ? esc(l.tgBound) : esc(l.tgNotBound);
  const tgHtml = acctFold({ title: esc(l.tgBotsT), status: tgStatus, open: Boolean(tgFlashText) }, `
        <p class="mut small" style="margin:0 0 10px">${esc(l.tgBotsIntro)}</p>
        ${tgFlashText ? `<div class="alert ${tgFlash === 'linked' || tgFlash === 'unlinked' ? 'ok' : 'err'}">${esc(tgFlashText)}</div>` : ''}
        ${tgBotRow('ai', l.tgAiName)}
        ${ctx.cfg?.reviewHide ? `<p class="tiny" style="margin-top:10px">${esc(l.tgStoreBindHint)}</p>` : tgBotRow('store', l.tgStoreName)}
        ${tgBridgeOn && tgBinding && tgBinding.bound ? `<form method="post" action="/account/tg/unbind" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(l.tgUnbindBtn)}" data-confirm-ok="${esc(l.tgUnbindBtn)}"><div class="acct-actions"><button class="btn sm danger" type="submit">${esc(l.tgUnbindBtn)}</button></div></form>` : ''}
        ${tgBridgeOn && tgBinding && !tgBinding.bound ? `<p class="tiny" style="margin-top:10px">${esc(l.tgCodeHint)}</p>` : ''}`);
  // Fold summary lines (2026-11-23 compaction): one current-state line
  // per card, built from existing strings and live data only — the one
  // new string is foldSessN (device count, all 15 languages).
  const profileStatus = [u.display_name ? esc(u.display_name) : '', esc(u.email || l.noEmail)].filter(Boolean).join(' · ');
  const chEmailStatus = chPending ? `${esc(l.chEmailNew)}: ${esc(chPending.email)}` : `${esc(l.curEmail)}: ${esc(u.email || '—')}`;
  const sessStatus = esc(l.foldSessN.replace('{n}', String(sessions.length)));
  const linkedStatus = identities.length ? identities.map(i => esc(provName(i.provider))).join(' · ') : esc(l.linkedNone);
  const consentStatus = esc(full.train_consent ? l.consentOn : l.consentOff);
  // T-161: the grants fold was the only account fold with an empty status
  // line — and the missing .acct-fold-sum is what holds the summary
  // chevron at the right edge, so its chevron floated mid-row. Give it
  // the same one-line state as every sibling: the connected-app count
  // (the same ledger /oauth/grants reads), or the empty-state line.
  const grantRows = listGrantsForSubject(ctx.db, siteSubject(u.id));
  const grantsCount = new Set(grantRows.map((g) => g.clientId)).size;
  const grantsStatus = esc(grantsCount ? oauthL.grantsN.replace('{n}', String(grantsCount)) : oauthL.grantsEmpty);
  const apiStatus = apiView ? esc(apiOnText) : esc(l.apiOff);
  /* loop146: capability labels reuse the chat dictionary (the
     same labels the chat model picker chips use). */
  const capL146 = pick('chat', ctx.lang);
  const capLabels146 = esc(JSON.stringify({
    chat: capL146.modelCapChat, vision: capL146.modelCapVision, tools: capL146.modelCapTools,
    image_gen: capL146.capImageGen50, audio_in: capL146.capAudioIn50, audio_out: capL146.capAudioOut50,
    embedding: capL146.capEmbed50, reasoning: capL146.modelCapReasoning, rerank: capL146.capRerank66,
    video_gen: capL146.capVideoGen66, moderation: capL146.capModeration66, longctx: capL146.modelCapLongCtx,
    unknown: capL146.capUnknown50,
  }));
  const subParts = subscriptionCardParts(ctx);
  const walParts = accountWalletFold(ctx);
  const dangerStatus = full.deletion_requested_at ? `${esc(l.delPending)}${fmt(full.deletion_requested_at + 7 * 24 * 3600 * 1000)}` : esc(l.delP); /* loopnight88 */
  const initial = esc(initialOf(u.display_name || u.email));
  const body = `<div class="narrow acct" data-bw2="A2">
    ${rv(`<div class="acct-head" data-bw2="A1"><span class="bw2-avatar" aria-hidden="true">${initial}</span><div><h1 class="acct-h1">${esc(l.acctT)}</h1><p class="mut small" style="margin:0">${esc(u.display_name || '')} · ${esc(u.email || l.noEmail)}</p><p class="tiny bw2-acct-joined">${esc(l.fSince)} ${fmt(u.created_at)}</p></div><form method="post" action="/logout"><button class="btn ghost sm" type="submit">${l.logout}</button></form></div>${flashHtml ? `<div class="alert ok">${flashHtml}</div>` : ''}${subFlashText ? `<div class="alert ok">${esc(subFlashText)}</div>` : ''}${errText ? `<div class="alert err">${esc(errText)}</div>` : ''}`, 0)}
    ${rv(`<section class="acct-sec"><h2 class="acct-sec-t">${esc(l.foSetT)}</h2><a class="card acct-linkrow" href="${ctx.links.chat}/agent?settings=overview"><span class="acct-linkrow-tx"><b>${esc(l.foSetT)}</b><small>${esc(l.foSetSub)}</small></span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></a></section>`, 1)}
    ${rv(`<section class="acct-sec" id="myapi"><h2 class="acct-sec-t">${l.grpApi}</h2>
      ${acctFold({ title: l.apiT, status: apiStatus, open: true /* loopcont30: API is the hunted entry, never folded away */ }, `
        <p class="mut small" style="margin:0 0 10px">${l.apiIntro}</p>
        <p class="mut small" style="margin:0 0 10px">${esc(l.apiSlotIntro)}</p>
        <p class="mut small" style="margin:0 0 10px">${esc(l.apiSyncNote50 || '')}</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px">${apiSlotLinks}</div>
        ${apiSlot === 'image' ? `<p class="mut small" style="margin:0 0 10px">${esc(l.apiImageSlotNote65 || '')}</p>` : ''}
        ${apiErrText ? `<div class="alert err">${esc(apiErrText)}</div>` : ''}
        <form method="post" action="/account/api">
          <input type="hidden" name="slot" value="${esc(apiSlot)}">
          ${apiPickOnly78 ? `<p class="mut small" data-api-pickonly78 style="margin:0 0 10px">${esc(l.apiPickOnly78 || 'Connection already filled in — just pick a model, no endpoint or key needed')}</p>` : ''}
          <div class="field float" style="position:relative"><input id="apim" name="model" value="${esc(apiView ? apiView.model : '')}" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder=" "><label for="apim">${l.apiModel}</label><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><button class="btn sm" type="button" data-api-fetch145${apiPickOnly78 ? ' data-auto145="1"' : ''} data-fail145="${esc(l.apiModelsFail145 || 'Could not fetch the model list — check the endpoint and key, or type the model name')}" data-empty145="${esc(l.apiModelsEmpty145 || 'This endpoint returned no model list — you can type the model name')}" data-rate146="${esc(l.apiModelsRate146 || 'Too many fetches — wait a minute and try again')}" data-nofit146="${esc(l.apiModelNoFit146 || 'Not suited to this slot')}" data-caplabels146="${capLabels146}" style="min-height:48px">${esc(l.apiFetchModels145 || 'Fetch model list')}</button><span class="mut small" data-api-models-note145></span></div><span class="mdl-list" data-api-models145 role="listbox" hidden></span></div>
          ${apiPickOnly78 ? `<div class="acct-actions"><button class="btn sm" type="button" data-api-separate78 aria-expanded="false" data-label-show="${esc(l.apiSeparate78 || 'Use a separate endpoint and key')}" data-label-hide="${esc(l.apiPickBack78 || 'Back to pick-model only')}" style="min-height:48px">${esc(l.apiSeparate78 || 'Use a separate endpoint and key')}</button></div>` : ''}
          <div data-api-conn78${apiPickOnly78 ? ' hidden' : ''}>
          <div class="field"><label>${l.apiProvider}</label>${apiProviderDd(ctx, l, apiView ? apiView.provider : (apiSlot !== 'chat' && apiSlotViews.chat ? apiSlotViews.chat.provider : 'deepseek'))}</div>
          <div class="field"><label for="apik">${l.apiKey}</label><input id="apik" type="password" name="api_key" maxlength="4096" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(apiView ? (apiSlot !== 'chat' && (apiView.implicit || apiView.sameConn || apiView.followChat) ? (l.apiSameConnKey52 || l.apiKeyKeep) : `${apiView.masked} · ${l.apiKeyKeep}`) : (apiSlot !== 'chat' && apiSlotViews.chat ? (l.apiSameConnKey52 || '') : ''))}"></div>
          <div class="field" data-baseurl-row${(apiView ? apiView.provider : (apiSlot !== 'chat' && apiSlotViews.chat ? apiSlotViews.chat.provider : '')) === 'openai-compatible' ? '' : ' hidden'}><label for="apib">${l.apiBaseUrl}</label><input id="apib" name="base_url" value="${esc(apiView ? apiView.baseUrl : (apiSlot !== 'chat' && apiSlotViews.chat ? apiSlotViews.chat.baseUrl || '' : ''))}" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" placeholder="https://…/v1"></div>
          </div>
          <div class="acct-actions"><button class="btn primary" type="submit">${l.apiSaveB}</button></div>
        </form>
        ${apiSlot !== 'chat' && apiSlot !== 'image' && !(apiView && (apiView.followChat || apiView.sameConn)) ? `<form method="post" action="/account/api/follow"><input type="hidden" name="slot" value="${esc(apiSlot)}"><div class="acct-actions"><button class="btn sm" type="submit" style="min-height:48px">${esc(l.apiFollowChat)}</button></div></form>` : ''}
        ${apiSlot !== 'chat' && !(apiView && apiView.off) ? `<form method="post" action="/account/api/follow"><input type="hidden" name="slot" value="${esc(apiSlot)}"><input type="hidden" name="mode" value="off"><div class="acct-actions"><button class="btn sm" type="submit" style="min-height:48px">${esc(l.apiOffSlot50 || 'Turn this slot off')}</button></div></form>` : ''}
        ${apiSlot !== 'chat' && apiView && (apiView.off || apiView.sameConn || (apiView.followChat && !apiView.implicit)) ? `<form method="post" action="/account/api/remove"><input type="hidden" name="slot" value="${esc(apiSlot)}"><div class="acct-actions"><button class="btn sm" type="submit" style="min-height:48px">${esc(l.apiRestoreRef50 || 'Restore auto reference')}</button></div></form>` : ''}
        ${apiView && !apiView.implicit && !apiView.off && !apiView.sameConn && !(apiView.followChat && apiSlot !== 'chat') ? `<form method="post" action="/account/api/remove" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(l.apiRemoveB)}" data-confirm-ok="${esc(l.apiRemoveB)}"><input type="hidden" name="slot" value="${esc(apiSlot)}"><div class="acct-actions"><button class="btn sm danger" type="submit">${l.apiRemoveB}</button></div></form>` : ''}`)}
      </section>${API_DD_JS}`, 1)}
    ${rv(`<section class="acct-sec"><h2 class="acct-sec-t">${l.grpProfile}</h2><div class="acct-grid">
      ${acctFold({ title: l.profile, status: profileStatus, open: true }, `
        <form method="post" action="/account/profile" data-bw-draft="acct-profile@u${u.id}">
          <div class="field"><label>${l.fEmail}</label><input value="${esc(u.email || l.noEmail)}" disabled></div>
          <div class="field float"><input id="dn" name="display_name" value="${esc(u.display_name || '')}" maxlength="40" autocomplete="nickname" placeholder=" "><label for="dn">${l.fName}</label></div>
          <div class="acct-actions"><button class="btn primary" type="submit">${l.save}</button></div>
        </form>`)}
      ${acctFold({ title: l.chEmailT, status: chEmailStatus, open: Boolean(chPending || ctx.query.error) }, `
        ${chPending ? `<form method="post" action="/account/email/verify" data-bw-validate>
          <div class="field" ${ctx.query.error ? 'data-code-error="1"' : ''}><label for="ec">${l.code}</label><input autocapitalize="off" spellcheck="false" id="ec" name="code" inputmode="numeric" required maxlength="12" autocomplete="one-time-code" data-code-len="6" data-code-input data-val="code" data-err-code="${esc(l.errBadcodeFix)}" data-err-required="${esc(l.errBadcodeFix)}"></div>
          ${ctx.cfg.mode !== 'production' && chPending.payloadObj?.devCode ? `<div class="alert ok">${l.devCode} <strong class="mono">${esc(chPending.payloadObj.devCode)}</strong></div>` : ''}
          <div class="acct-actions"><button class="btn primary" type="submit">${l.chEmailVerify}</button></div></form>`
        : `<form method="post" action="/account/email/code" data-bw-validate>
          <div class="field float"><input autocapitalize="off" spellcheck="false" id="ne" name="new_email" type="email" required autocomplete="email" placeholder=" " data-val="email" data-err-email="${esc(l.errEmail)}" data-err-required="${esc(l.errEmail)}"><label for="ne">${l.chEmailNew}</label></div>
          ${full.password_hash ? `<div class="field float"><input id="epw" name="current_password" type="password" required autocomplete="current-password" placeholder=" " data-err-required="${esc(l.stepUpPw)}"><label for="epw">${esc(l.stepUpPw)}</label></div>` : ''}
          ${humanField(ctx, l)}
          <div class="acct-actions"><button class="btn primary" type="submit">${l.chEmailSend}</button></div></form>`}`)}
    </div></section>`, 1)}
    ${rv(`<section class="acct-sec"><h2 class="acct-sec-t">${l.grpSecurity}</h2><div class="acct-grid">
      ${acctFold({ title: l.sessions, status: sessStatus }, `${sessHtml}
        <form method="post" action="/account/logout-others" data-bw-confirm data-confirm-title="${esc(l.logoutOthers)}" data-confirm-ok="${esc(l.logoutOthers)}"><div class="acct-actions"><button class="btn sm" type="submit">${l.logoutOthers}</button></div></form>`)}
      ${acctFold({ title: esc(full.password_hash ? l.chPwT : l.setPwT), status: esc(full.password_hash ? l.chPwT : l.setPwT) }, `
        <p class="mut small" style="margin:0 0 10px">${esc(l.chPwHint)}</p>
        <form method="post" action="/account/password" data-bw-validate>
          ${full.password_hash ? `<div class="field float"><input id="cpw" name="current_password" type="password" required autocomplete="current-password" placeholder=" " data-err-required="${esc(l.curPw)}"><label for="cpw">${esc(l.curPw)}</label></div>` : ''}
          <div class="field float"><input id="npw" name="new_password" type="password" required minlength="10" maxlength="512" autocomplete="new-password" placeholder=" " data-val="pw" data-val-min="10" data-err-short="${esc(l.errPw)}" data-err-required="${esc(l.errPw)}"><label for="npw">${esc(l.newPw)}</label></div>
          <p class="tiny" style="margin:6px 0">${esc(l.pwHint)}</p>
          <div class="acct-actions"><button class="btn primary" type="submit">${esc(l.chPwBtn)}</button></div>
        </form>`)}
      ${acctFold({ title: l.linked, status: linkedStatus }, `${idHtml}${chanHtml}${linkedGuide}<p class="tiny" style="margin-top:12px">${l.ssoNote}</p>`)}
    </div></section>`, 2)}
    ${rv(`<section class="acct-sec"><h2 class="acct-sec-t">${l.grpPrivacy}</h2>
      ${acctFold({ title: l.consentT, status: consentStatus }, `
        <div class="acct-rowflex">
        <form method="post" action="/account/consent"><label class="bw-switch"><input type="checkbox" name="agree" value="1" ${full.train_consent ? 'checked' : ''} onchange="if(this.form.requestSubmit)this.form.requestSubmit();else this.form.submit()"><span class="tr"><span class="kn"></span></span></label></form></div>`)}
      ${acctFold({ title: oauthL.grantsTitle, status: grantsStatus }, `
        <p class="mut small" style="margin:0 0 10px">${esc(oauthL.grantsIntro)}</p>
        <div class="acct-actions"><a class="btn sm" href="/oauth/grants">${esc(oauthL.grantsTitle)}</a></div>`)}
      </section>`, 3)}
    ${rv(`<section class="acct-sec"><h2 class="acct-sec-t">${l.tgBotsT}</h2>${tgHtml}</section>`, 5)}
    ${rv(`<section class="acct-sec" id="subscription"><h2 class="acct-sec-t">${l.walTitle}</h2>${walParts ? acctFold({ title: l.walTitle, status: walParts.status }, walParts.inner) : ''}</section>`, 6)}
    ${rv(`<section class="acct-sec" data-bw2="A6"><h2 class="acct-sec-t">${l.grpDanger}</h2>${acctFold({ title: l.delT, status: dangerStatus, open: Boolean(full.deletion_requested_at), cls: 'danger-zone' }, `
        ${full.deletion_requested_at
          ? `<p class="mut small">${l.delPending}<strong>${fmt(full.deletion_requested_at + 7 * 24 * 3600 * 1000)}</strong></p>
             <form method="post" action="/account/delete/cancel"><div class="acct-actions"><button class="btn primary" type="submit">${l.delCancel}</button></div></form>`
          : `<p class="mut small">${l.delP}</p>
             <form method="post" action="/account/delete" data-bw-validate>
               ${full.password_hash ? `<div class="field float"><input id="dpw" name="current_password" type="password" required autocomplete="current-password" placeholder=" " data-err-required="${esc(l.stepUpPw)}"><label for="dpw">${esc(l.stepUpPw)}</label></div>` : ''}
               <div class="field"><label style="display:flex;gap:8px;align-items:flex-start;font-weight:400"><input type="checkbox" name="confirm" required data-err-required="${esc(l.delConfirm)}" style="width:auto;margin-top:3px"><span>${l.delConfirm}</span></label></div>
               <div class="acct-actions"><button class="btn danger-solid" type="submit">${l.delBtn}</button></div></form>`}`)}
      </section>`, 7)}
    <script>(function(){try{
if(!window.MLFProxy||typeof window.MLFProxy.checkForUpdate!=='function')return;
var v='';try{v=window.MLFProxy.getAppVersion()||'';}catch(e){}
var sec=document.createElement('section');sec.className='acct-sec';sec.id='bwAppUpdate';
var upd=${JSON.stringify({ sec: l.appUpdSec, t: l.appUpdT, cur: l.appUpdCur, hint: l.appUpdHint })};
sec.innerHTML='<h2 class="acct-sec-t">'+upd.sec+'</h2><details class="card acct-fold" open><summary class="acct-fold-hd"><span class="card-t">'+upd.t+'</span><span class="acct-fold-sum">'+upd.cur.replace('{v}',v)+'</span></summary><div class="acct-rowflex"><p class="mut small" style="margin:0">'+upd.hint+'</p><button class="btn sm" type="button" id="bwCheckUpdate">'+upd.t+'</button></div></details>';
var danger=document.querySelector('[data-bw2="A6"]');
if(danger&&danger.parentNode)danger.parentNode.insertBefore(sec,danger);
else{var acct=document.querySelector('.acct');if(acct)acct.appendChild(sec);}
var b=document.getElementById('bwCheckUpdate');
if(b)b.addEventListener('click',function(){try{window.MLFProxy.checkForUpdate();}catch(e){}});
}catch(e){}})();</script>
  </div>`;
  return page({ ...ctx, site: 'auth', title: l.acctT, body });
}

// —— Handlers ——
/* loopnight43: emailOk shared from ident-norm */

// Create session + sign-in alert (T-15 recommendation adopted): at every sign-in, first record the seen device/region ledger;
// when the sign-in lands on an unseen device or region and the account was not just created, email an alert to the account email (best effort; failure never blocks sign-in).
// seedOnly = the sign-up / account-creation path: record only, no alert (signing in right after creation is not a "new device sign-in").
async function startSession(ctx, userId, { seedOnly = false } = {}) {
  const device = deviceLabel(ctx.ua);
  const sight = noteLoginSighting(ctx.db, userId, device, ctx.region, ctx.ip);
  // T-143: the session dedupe key is per-BROWSER, not per device class. deviceLabel() folds iPhone
  // Safari, the home-screen PWA, iPad and the Telegram in-app browser into one 'ios' bucket, and
  // keying dedupe on the bucket made every sign-in in one jar kill the session in the others
  // (forensic report t143-session-expiry-forensics-2026-11-24.md). The bw_browser id (server.js)
  // distinguishes the jars; a repeat sign-in in the SAME browser still replaces only its own row.
  // The sighting ledger and the alert mail keep the plain device label. Sessions stored before
  // this change carry the bare label and are never matched by the composite key, so existing
  // sign-ins survive the upgrade untouched. TG Mini App sessions do not pass through here
  // (pages-app.js creates them with the exact TG_DEVICE label) and stay isolated as before.
  const sessDevice = ctx.browserId ? `${device}#${ctx.browserId}` : device;
  const token = createSession(ctx.db, userId, sessDevice, ctx.ip);
  ctx.setSessionCookie(token);
  if (!seedOnly && (sight.isNewDevice || sight.isNewRegion)) {
    const u = ctx.db.prepare('SELECT email, created_at FROM users WHERE id = ?').get(userId);
    if (u?.email && Date.now() - u.created_at > 10 * 60 * 1000) {
      await sendLoginAlertMail(ctx.cfg, { to: u.email, device, region: ctx.region, ip: ctx.ip }).catch(() => {});
    }
  }
}

// Shared code-issuing flow: pass the in-house human check (T-45 same gate; no code without passing) -> issueCode -> create pending -> send mail.
// Returns the redirect target (errors go back to the original form; success goes to the code page / account page flash).
async function dispatchCode(ctx, { email, purpose, kind, payload, backUrl, okUrl, next = '', decoy = false }) { /* loopnight101 */
  const hv = humanOk(ctx);
  if (!hv.ok) return ctx.redirect(`${backUrl}?error=human${nextQuery(next)}`);
  const issued = issueCode(ctx.db, ctx.cfg, { email, purpose, ip: ctx.ip });
  if (!issued.ok) return ctx.redirect(`${backUrl}?error=${issued.error === 'cooldown' ? 'cooldown' : 'limit'}${nextQuery(next)}`);
  const mailWillFail = !ctx.cfg.resendApiKey;
  const p = { ...payload };
  if (mailWillFail && ctx.cfg.mode !== 'production' && !decoy) p.devCode = issued.code;
  const token = createPending(ctx.db, { kind, email, payload: p });
  ctx.setTempCookie('bw_pending', token);
  /* loopcont1 (forgot anti-enumeration): a decoy dispatch walks the
     exact same path — human gate, code issue (cooldown/daily caps
     behave identically), pending cookie, code page — but no mail is
     sent and the pending payload carries no userId, so verify can
     never reset anything. The old branch redirected to the code
     page WITHOUT a pending cookie, which bounced straight back to
     the form: an enumeration oracle and a dead end in one. */
  if (decoy) return ctx.redirect(next ? `${okUrl}${nextQuery(next, true)}` : okUrl);
  const mail = await sendCodeMail(ctx.cfg, { to: email, code: issued.code, purpose });
  /* loopcont1: only mail_not_configured was reported; a real send
     failure (provider 5xx / timeout / bad recipient) fell through
     to the code page as success — the user waited for a code that
     never arrived and the cooldown blocked the retry. Any failure
     in production is now an honest error, the pending flow is
     dropped, and the unsent code is voided so retry is immediate. */
  if (!mail.ok && ctx.cfg.mode === 'production') {
    dropPending(ctx.db, token);
    voidIssuedCode(ctx.db, ctx.cfg, { email, purpose, code: issued.code, ip: ctx.ip });
    return ctx.redirect(`${backUrl}?error=${mail.reason === 'mail_not_configured' ? 'mailcfg' : 'mailfail'}${nextQuery(next)}`);
  }
  return ctx.redirect(next ? `${okUrl}${nextQuery(next, true)}` : okUrl);
}

// —— Terms of Service / Privacy Policy (short bilingual version; the T-15 recommendation "short version first, sign-up checkbox required" adopted) ——
// Only finalized factual policy is written: the account system, order-lookup method, public-beta and training consent, real deletion on account closure.
// The billing & refunds section (added 2026-12-01 for the Waffo pre-submission self-check) states only what support actually does today:
// a 7-day, substantially-unused refund window, manual review, return via the original channel — no automatic or instant refund is promised anywhere.

function legalPage(ctx, kind) {
  const all = pick('legal', ctx.lang);
  const doc = all[kind] || all.terms;
  // Review-hide: the Terms' "Store & delivery" section (index 2 in
  // every language — parity pinned by test/review-hide.test.mjs) is
  // not rendered while the store face is hidden; the Privacy sections
  // carry no store content and are never filtered.
  /* loop140: stable per-section anchors (original index, so the
     review-hide filter never renumbers a deep link), an updated date
     (the Changes section promises publication — undated text cannot
     be checked against it), and the same supportEmail shape guard
     loop139 gave the help page (malformed config rendered a dead
     address here, and it was not even a mailto). */
  const visibleSecs = doc.secs.map((sec, i) => [sec, i]).filter(([, i]) => !(ctx.cfg?.reviewHide && kind === 'terms' && i === 2));
  const secs = visibleSecs.map(([[h, p], orig], i) => rv(`<div class="card" id="legal-s${orig}" style="margin-top:14px"><h2 class="card-t">${esc(h)}</h2><p class="mut small" style="margin:0">${esc(p)}</p></div>`, i)).join('');
  const supportEmail = /^[^\\s@<>"']+@[^\\s@<>"']+\\.[^\\s@<>"']+$/.test(String(ctx.cfg?.supportEmail || ctx.supportEmail || '')) ? String(ctx.cfg?.supportEmail || ctx.supportEmail) : 'help@botswork.me';
  const body = `<div class="narrow" style="padding-top:44px">${rv(`<h1 style="font-size:28px;margin:0">${esc(doc.t)}</h1><p class="mut small">Bot Work · ${esc(all.updated || 'Updated')} 2026-12-20 · <a href="mailto:${esc(supportEmail)}">${esc(supportEmail)}</a></p>`, 0)}${secs}</div>`;
  return page({ ...ctx, site: 'auth', title: `${doc.t} · Bot Work`, body });
}

// The OAuth redirect_uri origin, pinned (T-116 batch 4): the callbacks registered with
// GitHub/Google/Telegram live on the auth subdomain in its international shape, so every
// authorize/token-exchange call names this exact origin no matter which surface (legacy
// subdomain or path-style) the flow started from. Previously GitHub/Google used the
// request's own origin and Telegram the regional links.auth — identical on the intl auth
// subdomain, but they would drift on any other surface; now they cannot.
const pinnedAuthOrigin = (ctx) => `https://${hostFor('auth', 'intl', ctx.rootDomain)}`;

// Post-sign-in landing (user ruling 2026-11-20): a completed sign-in — and a
// signed-in visit to a sign-in surface — lands in the conversation window
// (the plan's "opening Bot Work is the conversation"), never on the account
// page. The account page keeps every account-internal flow's return target
// (profile/API/TG-binding/session posts below) and stays one tap away via
// the chat sidebar's account block. Absolute cross-surface URL: the same
// shape the chat gate uses to send signed-out visitors here (links.auth).
const afterSignIn = (ctx) => ctx.redirect(`${ctx.links.chat}/agent`);
/* loopnight101: a signed-in visit to a sign-in surface carrying a
   valid next goes to that destination, not the default landing —
   the market/component/OAuth entries hand next to already-signed-in
   users too. Entry-path nexts are refused by safeNextUrl, so this
   cannot loop back onto the login page. */
const signedInLanding = (ctx) => {
  const next = safeNextUrl(ctx, ctx.query.next);
  return next ? ctx.redirect(next) : afterSignIn(ctx);
};
const formNext = (ctx) => safeNextUrl(ctx, ctx.form.next);

/* loopcont23 step-up: a hijacked session alone must not be able to
   change the account email (then reset the password into the new
   mailbox), delete the account, or set a first password over an
   existing one. Accounts with a password re-prove it; passwordless
   (OAuth-only) accounts have no credential to re-prove and keep the
   existing flow. Guesses ride the per-IP failure bucket (server.js
   RATE_PATHS) via error= redirects. */
async function stepUpOk(ctx) {
  const row = ctx.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(ctx.user.id);
  if (!row?.password_hash) return true;
  return verifyPasswordAsync(String(ctx.form.current_password || ''), row.password_hash);
}

export const authRoutes = [
  ['GET', /^\/terms$/, (ctx) => ctx.html(200, legalPage(ctx, 'terms'))],
  ['GET', /^\/privacy$/, (ctx) => ctx.html(200, legalPage(ctx, 'privacy'))],
  ['GET', /^\/$/, (ctx) => ctx.user ? signedInLanding(ctx) : ctx.html(200, loginPage(ctx, ctx.query.error || ''))],
  // Bare /login (and its path-style /account/<seg>/login form) is
  // the same sign-in page — it used to redirect into a 404
  // (loopnight1: /login -> /account/en-US/login -> 404).
  ['GET', /^\/login$/, (ctx) => ctx.user ? signedInLanding(ctx) : ctx.html(200, loginPage(ctx, ctx.query.error || ''))],
  ['GET', /^\/register$/, (ctx) => ctx.user ? signedInLanding(ctx) : ctx.html(200, registerPage(ctx, ctx.query.error || ''))],
  ['POST', /^\/register\/code$/, async (ctx) => {
    // Turnstile (T-120b, user order 2026-11-18; the register form carries the same login key set as
    // sign-in): verify the token before anything else; a failed/absent token gets only the generic
    // error page (error=turnstile falls back to errGeneric — no detail leaks). Skipped entirely while
    // the login key set is unconfigured in HQ settings.
    const next = formNext(ctx); const nq = nextQuery(next);
    /* loop280: this face takes only display_name/email/
       password/tos plus the optional hidden next, the
       in-house human fields (human_answer/human_token/
       human_hp, rendered when the gate is on), the
       Turnstile widget field (cf-turnstile-response,
       added by the widget script when configured) and
       the injected _csrf (the register form POSTs exactly
       those, and no other client in the tree sends this
       face more; loop174 guarded stated garbage on
       display_name/email/password themselves, but not
       other stated fields), yet any other stated field
       was swallowed and a code was really dispatched
       behind the verify page -- JSON keep:false/"0"/0/
       null/["yes"]/{}/true, a stated cancel=/silent=/
       notify=/mode=off/confirm=false, a stated code= or
       a body userId naming another account beside a
       valid registration issued a code, built the
       pending flow and burned the cooldown/send log,
       bracket keys keep[]=false / keep[x]="0" /
       userId[x]=... / next[x]=... / human_token[x]=... /
       tos[x]=... and form keep=0 / keep[]=0 did the
       same, and a lone stated field or one beside
       invalid/missing/garbage known values or an
       existing email fell into the generic email/pw/tos/
       exists/badreg174 verdict with no stated answer.
       Refuse whole (badregisterpage280 red line on the
       register page, no code, no pending, no send log,
       no cookie, human challenge and turnstile token
       unconsumed) before both gates and the loop174
       check, so display_name[/email[/password[ bracket
       keys keep their badreg174 verdict; stated garbage
       values on those three fields themselves
       (badreg174), invalid/missing string email/pw/tos,
       exists, nametoolong160, next and a clean request
       (form or JSON, optional display_name/next, human/
       turnstile fields, a lone _csrf transport field)
       are unchanged. Non-object/malformed JSON bodies
       are folded to {} by readBody in server.js (outside
       this tree) and stay indistinguishable from empty. */
    const form280 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form280).some((k280) => k280 !== 'display_name'
        && k280 !== 'email' && k280 !== 'password' && k280 !== 'tos'
        && k280 !== 'next'
        && k280 !== 'human_answer' && k280 !== 'human_token'
        && k280 !== 'human_hp' && k280 !== 'cf-turnstile-response'
        && k280 !== '_csrf'
        && !k280.startsWith('display_name[') && !k280.startsWith('email[')
        && !k280.startsWith('password[')))
      return ctx.redirect(`/register?error=badregisterpage280${nq}`);
    const tv = await verifyTurnstileToken(ctx.db, { token: ctx.form['cf-turnstile-response'], ip: ctx.ip });
    if (!tv.ok) return ctx.redirect(`/register?error=turnstile${nq}`);
    /* loop174: loop173 refused stated garbage on the
       change-email face, but registration still coerced it --
       a stated password ["<pw>"], a stated numeric password
       (12345678901) or a stated {} password ("[object
       Object]", 15 chars) was String()-folded, hashed into
       the pending payload and a code really dispatched, so
       the account would be created under a password never
       stated as text; a stated email ["x@y.com"] was folded
       by normalizeEmailInput and dispatched to; a stated
       non-string display_name (["Alice"]/12345/true/{}/null)
       was silently cleared to '' by cleanDisplayName and
       dispatched anyway; other garbage was swallowed as
       error=email/pw, and a stated display_name[]/email[]/
       password[] bracket key beside a valid value (or alone)
       was ignored. Refuse whole (badreg174, no code, no
       pending, no account); missing display_name (optional),
       missing/invalid string email (email), short/missing
       string password (pw), tos, exists, nametoolong160 and
       normal dispatch are unchanged. The form always sends
       string display_name/email/password. Bind-register
       (pages-app/miniapp) is the same class, registered for
       a later round, not touched here. */
    if (['display_name', 'email', 'password'].some((fk) =>
        Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
        || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string')))
      return ctx.redirect(`/register?error=badreg174${nq}`);
    const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
    const pw = String(ctx.form.password || '');
    const name = cleanDisplayName(ctx.form.display_name, 40); // loopnight14 bidi/control strip
    /* loop160: the form states maxlength=40, but a stated longer
       name was silently truncated into the pending payload and the
       account created under a name never confirmed. Reject before
       any code is issued; exactly 40 still registers. The OAuth-
       derived name in auth.js stays protective-truncated: the user
       never stated it, and refusing sign-in would be worse. */
    if (Array.from(cleanDisplayName(ctx.form.display_name, 41)).length > 40) return ctx.redirect(`/register?error=nametoolong160${nq}`);
    if (!emailOk(email)) return ctx.redirect(`/register?error=email${nq}`);
    if (pw.length < 10 || pw.length > 512) return ctx.redirect(`/register?error=pw${nq}`); /* loopnight16: cap like app-api */
    if (ctx.form.tos !== 'on') return ctx.redirect(`/register?error=tos${nq}`);
    if (ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return ctx.redirect(`/register?error=exists${nq}`);
    return dispatchCode(ctx, {
      email, purpose: 'register', kind: 'register',
      payload: { pwHash: await hashPasswordAsync(pw), name },
      backUrl: '/register', okUrl: '/register/verify', next,
    });
  }],
  ['GET', /^\/register\/verify$/, (ctx) => {
    if (ctx.user) return signedInLanding(ctx);
    if (!getPending(ctx.db, ctx.cookies.bw_pending, 'register')) return ctx.redirect(`/register${nextQuery(safeNextUrl(ctx, ctx.query.next), true)}`);
    return ctx.html(200, verifyPage(ctx, { kind: 'register', error: ctx.query.error || '' }));
  }],
  ['POST', /^\/register\/verify$/, async (ctx) => {
    const pending = getPending(ctx.db, ctx.cookies.bw_pending, 'register');
    const next = formNext(ctx); const nq = nextQuery(next);
    if (!pending) return ctx.redirect(`/register${nextQuery(next, true)}`);
    /* loop276: this face takes only code plus the optional
       hidden next (the verify-page register form POSTs
       exactly those plus the injected _csrf, and no other
       client in the tree sends this face more; loop176
       guarded stated garbage on code itself, but not other
       stated fields), yet any other stated field was
       swallowed and the account was really created behind
       the sign-in landing -- JSON keep:false/"0"/0/null/
       ["yes"]/{}/true, a stated cancel=/silent=/notify=, a
       body userId naming another account, a stated email=/
       display_name=/password=/tos= beside a valid code
       inserted the user, dropped the pending, seeded the
       first bot and issued a session with the stated part
       dropped, bracket keys keep[]=false / keep[x]="0" /
       userId[x]=... / next[x]=... and form keep=0 /
       keep[]=0 did the same, and a lone stated field or
       one beside a wrong/missing code or garbage known
       values fell into the generic badcode/badregcode176
       verdict (the wrong-code shapes also burning one of
       the five verify attempts) with no stated answer.
       Refuse whole (badregisterverifypage276 red line on
       the verify page, no account, no session, no bot
       seeded, code unconsumed, no attempt burned, pending
       kept) after the pending gate and before the loop176
       check, so no-pending keeps its /register redirect
       and code[ bracket keys keep their badregcode176
       verdict; stated garbage values on code itself
       (badregcode176), wrong/missing string code (badcode,
       attempt counted), spaced/fullwidth string code and a
       clean request (form or JSON, optional next, a lone
       _csrf transport field) are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form276 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form276).some((k276) => k276 !== 'code'
        && k276 !== 'next' && k276 !== '_csrf'
        && !k276.startsWith('code[')))
      return ctx.redirect(`/register/verify?error=badregisterverifypage276${nq}`);
    /* loop176: loop174/175 refused stated garbage on the
       register-code and forgot faces, but the register verify
       step still coerced it -- a stated numeric/array code was
       folded by normalizeCodeInput (inside verifyCode) and the
       account really created from a code never stated as text;
       stated null/{}/true/false/0 code or a lone code[] bracket
       key was swallowed as error=badcode AND burned one of the
       five verify attempts, and code[] beside a valid code was
       ignored (account created, stated part dropped). Refuse
       whole (badregcode176, no account, no attempt burned,
       code unconsumed, pending kept); wrong/missing string
       code (badcode, attempt counted), spaced/fullwidth string
       code and normal verify are unchanged. The form always
       sends a string code. Bind-register (pages-app/miniapp)
       is the same class, registered for a later round. */
    if (Object.keys(ctx.form).some((k) => k.startsWith('code['))
        || (ctx.form.code !== undefined && typeof ctx.form.code !== 'string'))
      return ctx.redirect(`/register/verify?error=badregcode176${nq}`);
    const v = verifyCode(ctx.db, ctx.cfg, { email: pending.email, purpose: 'register', code: ctx.form.code });
    if (!v.ok) return ctx.redirect(`/register/verify?error=${v.error}${nq}`);
    if (ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email)) { dropPending(ctx.db, pending.token); return ctx.redirect(`/register?error=exists${nq}`); }
    const info = ctx.db.prepare('INSERT INTO users (email, password_hash, display_name, created_at) VALUES (?,?,?,?)')
      .run(pending.email, pending.payloadObj.pwHash || null, pending.payloadObj.name || '', Date.now());
    dropPending(ctx.db, pending.token);
    seedBotSoon(ctx, Number(info.lastInsertRowid));
    await startSession(ctx, info.lastInsertRowid, { seedOnly: true });
    return next ? ctx.redirect(next) : afterSignIn(ctx); /* loopnight101 */
  }],
  ['POST', /^\/login$/, async (ctx) => {
    // Turnstile (T-120, login key set): verify the token before credentials; a failed/absent token gets only
    // the generic error page (error=turnstile falls back to errGeneric — no detail leaks). Skipped entirely
    // while the login key set is unconfigured in HQ settings.
    // Post-login return target: validated once here; failure redirects
    // carry it along so a retry does not lose the destination, and a
    // successful sign-in honours it instead of the default landing.
    const next = safeNextUrl(ctx, ctx.form.next);
    const nextQ = next ? `&next=${encodeURIComponent(next)}` : '';
    /* loop279: this face takes only email/password plus
       the optional hidden next, the in-house human fields
       (human_answer/human_token/human_hp, rendered when
       the gate is on), the Turnstile widget field
       (cf-turnstile-response, added by the widget script
       when configured) and the injected _csrf (the login
       form POSTs exactly those, and no other client in
       the tree sends this face more; loop179 guarded
       stated garbage on email/password themselves, but
       not other stated fields), yet any other stated
       field was swallowed and a real session was issued
       behind the sign-in landing -- JSON keep:false/"0"/
       0/null/["yes"]/{}/true, a stated cancel=/silent=/
       notify=/mode=off/confirm=false or a body userId
       naming another account beside valid credentials
       signed in (session row and cookie, login sighting),
       bracket keys keep[]=false / keep[x]="0" /
       userId[x]=... / next[x]=... / human_token[x]=...
       and form keep=0 / keep[]=0 did the same, and a lone
       stated field or one beside wrong/missing
       credentials or garbage known values fell into the
       generic bad/badlogin179 verdict with no stated
       answer. Refuse whole (badloginpage279 red line on
       the login page, no session, no cookie, human
       challenge and turnstile token unconsumed) before
       the loop179 check and both gates, so email[/
       password[ bracket keys keep their badlogin179
       verdict; stated garbage values on email/password
       themselves (badlogin179), wrong/missing string
       credentials (bad), blocked, human failure, folded
       string email, next and a clean request (form or
       JSON, optional next, human/turnstile fields, a
       lone _csrf transport field) are unchanged.
       Non-object/malformed JSON bodies are folded to {}
       by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form279 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form279).some((k279) => k279 !== 'email'
        && k279 !== 'password' && k279 !== 'next'
        && k279 !== 'human_answer' && k279 !== 'human_token'
        && k279 !== 'human_hp' && k279 !== 'cf-turnstile-response'
        && k279 !== '_csrf'
        && !k279.startsWith('email[') && !k279.startsWith('password[')))
      return ctx.redirect(`/?error=badloginpage279${nextQ}`);
    /* loop179: loop174-178 refused stated garbage on the
       register/forgot/bind-register/bind-login faces, but the
       plain web sign-in still coerced it -- a stated array
       email was folded by normalizeEmailInput and a stated
       array/number/{} password String()-folded ("[object
       Object]"), so with the matching credential a real
       session was issued from values never stated as text;
       other stated garbage was swallowed as error=bad and
       consumed the one-time human challenge; bracket keys
       (email[]=x etc.) beside valid values were ignored, the
       stated part dropped. Refuse whole (badlogin179, no
       session, human challenge unconsumed) before the
       turnstile/human gates; missing/wrong string credentials
       (bad), blocked, human failure, folded string email,
       next and normal sign-in are unchanged. The form always
       sends strings. */
    if (['email', 'password'].some((fk) =>
        Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
        || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string')))
      return ctx.redirect(`/?error=badlogin179${nextQ}`);
    const tv = await verifyTurnstileToken(ctx.db, { token: ctx.form['cf-turnstile-response'], ip: ctx.ip });
    if (!tv.ok) return ctx.redirect(`/?error=turnstile${nextQ}`);
    // Human same-gate (T-45): pass the in-house check first; no sign-in without passing. Failure redirects contain error= and, together with password failures,
    // count into server.js's same-IP failure bucket (RATE_PATHS noteAttempt) — same gate, same bucket.
    const hv = humanOk(ctx);
    if (!hv.ok) return ctx.redirect(`/?error=human${nextQ}`);
    const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
    const pw = String(ctx.form.password || '');
    const u = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const pwOk = await verifyPasswordAsync(pw, u?.password_hash || DUMMY_PASSWORD_HASH); /* loopnight16: no timing leak */
    if (!u || !pwOk) return ctx.redirect(`/?error=bad${nextQ}`);
    if (u.status === 'blocked') return ctx.redirect(`/?error=blocked${nextQ}`);
    await maybeUpgradePasswordHash(ctx.db, u.id, pw, u.password_hash); /* pwfix1: scrypt N upgrade on sign-in */
    await startSession(ctx, u.id);
    if (next) return ctx.redirect(next);
    return afterSignIn(ctx);
  }],
  ['GET', /^\/forgot$/, (ctx) => ctx.user ? signedInLanding(ctx) : ctx.html(200, forgotPage(ctx, ctx.query.error || ''))],
  ['POST', /^\/forgot$/, async (ctx) => {
    const next = formNext(ctx); const nq = nextQuery(next); /* loopnight101 */
    /* loop281: this face takes only email plus the
       optional hidden next, the in-house human fields
       (human_answer/human_token/human_hp, rendered when
       the gate is on) and the injected _csrf (the forgot
       form POSTs exactly those -- unlike register/login
       it renders no Turnstile widget and this handler
       never reads cf-turnstile-response, so that field
       is stated-unknown here too -- and no other client
       in the tree sends this face more; loop175 guarded
       stated garbage on email itself, but not other
       stated fields), yet any other stated field was
       swallowed and a reset code was really dispatched
       behind the verify page -- JSON keep:false/"0"/0/
       null/["yes"]/{}/true, a stated cancel=/silent=/
       notify=/mode=off/confirm=false, a stated code=/
       password= or a body userId naming another account
       beside a valid address issued a code (real for an
       existent address, decoy for a non-existent one),
       built the pending flow, burned the cooldown/send
       log and set bw_pending, bracket keys keep[]=false
       / keep[x]="0" / userId[x]=... / next[x]=... /
       human_token[x]=... and form keep=0 / keep[]=0 did
       the same, and a lone stated field or one beside an
       invalid/missing/garbage email fell into the
       generic email/badforgot175 verdict with no stated
       answer. Refuse whole (badforgotpage281 red line on
       the forgot page, no code, no pending, no send log,
       no cookie, human challenge unconsumed) before the
       loop175 check and the user lookup, so email[
       bracket keys keep their badforgot175 verdict and
       the refusal is shape-only: existent, non-existent
       and missing addresses answer alike and the
       anti-enumeration decoy walk below is untouched;
       stated garbage values on email itself
       (badforgot175), invalid/missing string email
       (email), next and a clean request (form or JSON,
       optional next, human fields, a lone _csrf
       transport field) are unchanged, and a clean
       existent and a clean non-existent address still
       answer identically. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable
       from empty. */
    const form281 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form281).some((k281) => k281 !== 'email'
        && k281 !== 'next'
        && k281 !== 'human_answer' && k281 !== 'human_token'
        && k281 !== 'human_hp'
        && k281 !== '_csrf'
        && !k281.startsWith('email[')))
      return ctx.redirect(`/forgot?error=badforgotpage281${nq}`);
    /* loop175: loop174 refused stated garbage on the register
       face, but password recovery still coerced it -- a stated
       email ["x@y.com"] was folded by normalizeEmailInput and
       a reset code really dispatched, other non-strings were
       swallowed as error=email, and a stated email[] bracket
       key beside a valid address was ignored (alone it was
       swallowed as email). Refuse whole (badforgot175, no
       code, no pending); the refusal is shape-only, so
       existent and non-existent addresses answer alike and
       the anti-enumeration decoy walk below is untouched.
       Missing/invalid string email (email) and normal
       dispatch are unchanged. The form always sends a
       string email. */
    if (Object.keys(ctx.form).some((k) => k.startsWith('email['))
        || (ctx.form.email !== undefined && typeof ctx.form.email !== 'string'))
      return ctx.redirect(`/forgot?error=badforgot175${nextQuery(formNext(ctx))}`);
    const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
    if (!emailOk(email)) return ctx.redirect(`/forgot?error=email${nq}`);
    const u = ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    // Anti-enumeration (loopcont1): existent and non-existent emails
    // walk the identical dispatch — same gates, same pending cookie,
    // same code page. The non-existent branch is a decoy: no mail,
    // no userId in the payload, verify can never succeed.
    return dispatchCode(ctx, {
      email, purpose: 'reset', kind: 'reset',
      payload: u ? { userId: u.id } : { decoy: true },
      backUrl: '/forgot', okUrl: '/forgot/verify', next, decoy: !u,
    });
  }],
  ['GET', /^\/forgot\/verify$/, (ctx) => {
    if (!getPending(ctx.db, ctx.cookies.bw_pending, 'reset')) return ctx.redirect(`/forgot${nextQuery(safeNextUrl(ctx, ctx.query.next), true)}`);
    return ctx.html(200, verifyPage(ctx, { kind: 'reset', error: ctx.query.error || '' }));
  }],
  ['POST', /^\/forgot\/verify$/, async (ctx) => {
    const pending = getPending(ctx.db, ctx.cookies.bw_pending, 'reset');
    const next = formNext(ctx); const nq = nextQuery(next); /* loopnight101 */
    if (!pending) return ctx.redirect(`/forgot${nextQuery(next, true)}`);
    /* loop275: this face takes only code and password plus
       the optional hidden next (the verify-page reset form
       POSTs exactly those plus the injected _csrf, and no
       other client in the tree sends this face more;
       loop175 guarded stated garbage on code/password
       themselves, but not other stated fields), yet any
       other stated field was swallowed and the password was
       really reset behind flash=reset -- JSON
       keep:false/"0"/0/null/["yes"]/{}/true, a stated
       cancel=/silent=/notify=, a body userId naming another
       account or a stated email= beside a valid code and
       password rewrote password_hash, deleted every
       session and revoked app tokens, OAuth grants and
       sign-in tickets with the stated part dropped, bracket
       keys keep[]=false / keep[x]="0" / userId[x]=... /
       next[x]=... and form keep=0 / keep[]=0 did the same,
       and a lone stated field or one beside a short/missing
       password, a wrong code or garbage known-field values
       fell into the generic pw/badcode/badforgot175 verdict
       (the wrong-code shapes also burning one of the five
       verify attempts) with no stated answer. Refuse whole
       (badforgotverifypage275 red line on the verify page,
       password unchanged, no session/token/ticket revoked,
       code unconsumed, no attempt burned, pending kept)
       after the pending gate and before the loop175 check
       and the decoy branch, so no-pending keeps its
       /forgot redirect, decoy and real pendings answer
       alike and code[/password[ bracket keys keep their
       badforgot175 verdict; stated garbage values on the
       two known fields themselves (badforgot175),
       short/missing string password (pw), wrong/missing
       string code (badcode, attempt counted), spaced/
       fullwidth string code and a clean request (form or
       JSON, optional next, a lone _csrf transport field)
       are unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. */
    const form275 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form275).some((k275) => k275 !== 'code'
        && k275 !== 'password' && k275 !== 'next' && k275 !== '_csrf'
        && !k275.startsWith('code[')
        && !k275.startsWith('password[')))
      return ctx.redirect(`/forgot/verify?error=badforgotverifypage275${nq}`);
    /* loop175: a stated password ["<pw>"], a stated numeric
       password (12345678901) or a stated {} password
       ("[object Object]", 15 chars) was String()-folded and,
       with the right code, the password really reset to a
       value never stated as text; a stated numeric/array
       code was folded by normalizeCodeInput and really
       reset, while stated null/{}/true/0 code or password
       was swallowed as error=pw/badcode AND the code shapes
       burned one of the five verify attempts; stated code[]/
       password[] bracket keys beside valid values were
       ignored. Refuse whole (badforgot175, password
       unchanged, no attempt burned, code unconsumed) before
       the decoy branch, so decoy and real pendings answer
       alike; short/missing string password (pw), wrong/
       missing string code (badcode, attempt counted),
       spaced/fullwidth string code and normal reset are
       unchanged. The form always sends string code and
       password. Register/verify code and bind-register are
       the same class, registered for a later round. */
    if (['code', 'password'].some((fk) =>
        Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
        || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string')))
      return ctx.redirect(`/forgot/verify?error=badforgot175${nq}`);
    const pw = String(ctx.form.password || '');
    if (pw.length < 10 || pw.length > 512) return ctx.redirect(`/forgot/verify?error=pw${nq}`);
    /* loopcont1: decoy pending (email had no account) answers exactly
       like a wrong code — and can never reach the password update,
       even if the never-mailed code were guessed. */
    if (pending.payloadObj.decoy || !pending.payloadObj.userId) return ctx.redirect(`/forgot/verify?error=badcode${nq}`);
    const v = verifyCode(ctx.db, ctx.cfg, { email: pending.email, purpose: 'reset', code: ctx.form.code });
    if (!v.ok) return ctx.redirect(`/forgot/verify?error=${v.error}${nq}`);
    ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPasswordAsync(pw), pending.payloadObj.userId);
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(pending.payloadObj.userId);
    revokeAppTokens(ctx.db, { userId: pending.payloadObj.userId });
    /* loopnight19: reset is compromise recovery — external OAuth
       grants and outstanding sign-in tickets die too, not only
       web/app sessions. */
    revokeAllForSubject(ctx.db, ctx.cfg, `u:${pending.payloadObj.userId}`, 'password_reset');
    revokeLoginTickets(ctx.db, pending.payloadObj.userId);
    dropPending(ctx.db, pending.token);
    return ctx.redirect(`/?flash=reset${nextQuery(next)}`); /* loopnight101: reset returns to the destination after sign-in */
  }],
  ['GET', /^\/account$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop163: a stated garbage slot silently meant 'chat' — the
       page rendered the chat-slot form (hidden slot=chat), so a
       mistyped/stale slot link (slot=images, slot=IMAGE, slot=,
       slot[]=image, duplicated slot) filled in as another slot
       would overwrite the chat connection. The POST faces refuse
       a stated garbage slot (loop113, completed loop164); this
       display face was missed. Refuse explicitly with a red line
       and no wrong-slot form; absent slot still defaults chat. */
    const slotKeys163 = [...new URL(ctx.req.url || '', 'http://x').searchParams.keys()];
    if (slotKeys163.some((k163) => k163.startsWith('slot['))
        || slotKeys163.filter((k163) => k163 === 'slot').length > 1
        || (ctx.query.slot !== undefined && !isUserApiSlot(ctx.query.slot)))
      return ctx.redirect('/account?apierror=slot163#myapi');
    return ctx.html(200, await accountPage(ctx));
  }],
  // Telegram 双机器人绑定（T4）：深链签发 → 跳 t.me；6 位码核销；解绑。
  // 全部经网关桥（tg-gateway.js）；桥关/网关不可达一律回 tgflash=down，
  // 不假装成功。绑定是账号级的：一处绑定/解绑，两机器人同时生效。
  ['POST', /^\/account\/tg\/link$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop284: this face takes only bot (the account-page
       link form POSTs exactly the hidden bot plus the
       injected _csrf, and no other client in the tree
       sends this face anything; the sibling code/unbind
       faces were guarded loop283/loop282), yet any other
       stated field was swallowed and a bind deep-link
       token was really minted behind a 303 to t.me --
       JSON confirm:false/"0"/0/null/["yes"]/{}/true or a
       stated cancel=true/bind=false beside a valid bot
       fired the gateway /internal/bind-tokens call
       (minting a one-time bind token for this account),
       a body userId naming another account, a stated
       externalId=/code= (sibling-face field)/mode=off/
       garbage key did the same, bracket keys
       confirm[]=false / confirm[x]="0" / bot[x]=... /
       code[x]=... / _csrf[x]=... beside a valid bot and
       form confirm=0 / confirm[]=0 beside the real form
       fields did the same, and an already-bound account
       beside a stated field still minted. A stated "do
       not bind" minting a bind token is this face's
       worst shape. Refuse whole (badtglinkpage284 red
       line in the account page Telegram fold, no gateway
       call, no token minted) after the login gate and
       before issueBindLink, so a signed-out request
       still meets the login gate first and the refusal
       is shape-only (bridge up or down, bound or not
       answers alike); a clean request (bot, lone _csrf
       transport beside it), the garbage/missing-bot
       tgflash=down walk and the bridge-down
       tgflash=down walk below are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty (garbage bot, down). */
    const form284 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form284).some((k284) => k284 !== 'bot' && k284 !== '_csrf'))
      return ctx.redirect('/account?tgflash=badtglinkpage284');
    /* loop153: a garbage bot field silently linked the AI bot
       instead of saying the form was wrong. */
    if (ctx.form.bot !== 'ai' && ctx.form.bot !== 'store') return ctx.redirect('/account?tgflash=down');
    const bot = ctx.form.bot;
    const r = await issueBindLink(ctx.cfg, ctx.user.id, bot);
    if (!r) return ctx.redirect('/account?tgflash=down');
    return ctx.redirect(r.deepLink);
  }],
  ['POST', /^\/account\/tg\/code$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop283: this face takes only bot + code (the
       account-page code form POSTs exactly the hidden bot
       and the code input plus the injected _csrf, and no
       other client in the tree sends this face anything;
       the sibling link face stays registered for a later
       round), yet any other stated field was swallowed
       and the code was really redeemed behind
       tgflash=linked -- JSON confirm:false/"0"/0/null/
       ["yes"]/{}/true or a stated cancel=true/bind=false
       beside a valid bot+code fired the gateway
       /internal/bind/redeem-code call (consuming the
       one-time code) and wrote the identities telegram
       row, a body userId naming another account, a stated
       externalId=/mode=off/garbage key did the same,
       bracket keys confirm[]=false / confirm[x]="0" /
       bot[x]=... / code[x]=... / _csrf[x]=... beside a
       valid bot+code and form confirm=0 / confirm[]=0
       beside the real form fields did the same, and a
       stated field beside a wrong code still burned the
       gateway redeem attempt. A stated "do not bind"
       binding (and consuming the code) is this face's
       worst shape. Refuse whole (badtgcodepage283 red
       line in the account page Telegram fold, no gateway
       call, code unconsumed, no identity row) after the
       login gate and before redeemBindCode, so a
       signed-out request still meets the login gate first
       and the refusal is shape-only (bridge up or down,
       right or wrong code answers alike); a clean request
       (bot+code, lone _csrf transport beside them), the
       garbage-bot tgflash=down walk, the wrong-code
       tgflash=codebad walk and the bridge-down
       tgflash=down walk below are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty (garbage bot, down). */
    const form283 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form283).some((k283) => k283 !== 'bot' && k283 !== 'code' && k283 !== '_csrf'))
      return ctx.redirect('/account?tgflash=badtgcodepage283');
    if (ctx.form.bot !== 'ai' && ctx.form.bot !== 'store') return ctx.redirect('/account?tgflash=down'); /* loop153 */
    const bot = ctx.form.bot;
    const r = await redeemBindCode(ctx.cfg, normalizeCodeInput(ctx.form.code), bot, ctx.user.id); /* loopnight43: spaced/fullwidth/ar-digit bind code, same fold as email codes */
    if (r.ok) {
      // 双账本一致：网关绑定库之外，identities 也补一行（app. 登录/关联
      // 登录卡读这本账）。冲突时 linkIdentityRow 不写、返回错误码，此处
      // 不挡已成功的网关绑定，仅保持现状待人工核对。
      if (r.externalId) linkIdentityRow(ctx.db, ctx.user.id, r.externalId, '');
      return ctx.redirect('/account?tgflash=linked');
    }
    return ctx.redirect(`/account?tgflash=${r.error === 'down' ? 'down' : 'codebad'}`);
  }],
  ['POST', /^\/account\/tg\/unbind$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop282: this face takes no fields at all (the
       account-page unbind form POSTs only the injected
       _csrf, and no other client in the tree sends this
       face anything; the Mini App twin POST /tg/unbind
       was guarded loop225, this web twin stayed
       registered unguarded), yet any stated field was
       swallowed and the account was really unbound
       behind tgflash=unlinked -- JSON keep:false/"0"/0/
       null/["yes"]/{}/true, a stated cancel=true/
       unbind=false/confirm=false, a stated bot=/code=
       (sibling-face fields), a body userId naming
       another account or mode=off fired the gateway
       /internal/unbind call, deleted the identities
       telegram row and killed the TG-device sessions,
       bracket keys keep[]=false / keep[x]="0" /
       bot[x]=... / _csrf[x]=... and form keep=0 /
       keep[]=0 did the same, and an unbound account
       beside a stated field still burned the gateway
       call and its TG sessions. A stated "do not
       unbind" unbinding is this face's worst shape.
       Refuse whole (badtgunbindpage282 red line in the
       account page Telegram fold, no gateway call, no
       identity/session deletion) after the login gate
       and before unbindByUid, so a signed-out request
       still meets the login gate first and the refusal
       is shape-only (bridge up or down answers alike);
       a clean request (empty form/JSON, a lone _csrf
       transport field) and the bridge-down tgflash=down
       walk below are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in
       server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form282 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form282).some((k282) => k282 !== '_csrf'))
      return ctx.redirect('/account?tgflash=badtgunbindpage282');
    const ok = await unbindByUid(ctx.cfg, ctx.user.id);
    if (ok) unbindTelegram(ctx.db, ctx.user.id);
    return ctx.redirect(`/account?tgflash=${ok ? 'unlinked' : 'down'}`);
  }],
  ['POST', /^\/account\/profile$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop231: this face takes only the display_name field
       (the account-page profile form POSTs exactly that plus
       the injected _csrf, its email input is disabled and
       never submitted, and no other client in the tree sends
       it more; loop172 guarded stated non-string/bracket
       display_name, loop153 missing, loop160 overlong), but
       any other stated field was swallowed and the name was
       really rewritten behind flash=saved -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true or a stated
       email= beside a valid name renamed with the stated
       negation/garbage dropped, a stated field beside
       display_name="" cleared the name the same way, bracket
       keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 did the same, and a lone stated
       field with no display_name read as missing. Refuse
       whole (badprofile231 red line on the account page,
       display_name and email unchanged) after the login gate
       and before the loop172 check, so a signed-out request
       leaks nothing; display_name[] bracket keys and stated
       non-string display_name stay badacct172, a clean
       missing display_name stays notdone150, overlong stays
       nametoolong160, and a valid/empty/exact-40 name with a
       lone _csrf is unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty (missing display_name). */
    const form231 = ctx.form || {};
    if (Object.keys(form231).some((k231) => k231 !== 'display_name' && k231 !== '_csrf'
        && !k231.startsWith('display_name[')))
      return ctx.redirect('/account?error=badprofile231');
    /* loop153: a missing display_name field silently cleared
       the name behind flash=saved (an explicitly empty field
       still clears, as the form states it). */
    /* loop172: loop153/160 refused a missing/overlong name,
       but a stated non-string display_name (12345/true/["x"]/
       {}/null/false/0) was cleared to '' by cleanDisplayName
       behind flash=saved, and a stated display_name[] bracket
       key beside a valid name was ignored. Refuse whole
       (badacct172, old name intact); missing (notdone150),
       explicit empty (clear), exact 40 and overlong
       (nametoolong160) are unchanged. The form always sends
       a string display_name. */
    if (Object.keys(ctx.form).some((k) => k.startsWith('display_name['))
        || (ctx.form.display_name !== undefined && typeof ctx.form.display_name !== 'string'))
      return ctx.redirect('/account?error=badacct172');
    if (ctx.form.display_name === undefined) return ctx.redirect('/account?error=notdone150');
    /* loop160: stated name over the form's maxlength=40 was
       truncated and reported saved. Reject, old name intact;
       exactly 40 (and explicit empty = clear) unchanged. */
    if (Array.from(cleanDisplayName(ctx.form.display_name, 41)).length > 40) return ctx.redirect('/account?error=nametoolong160');
    ctx.db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(cleanDisplayName(ctx.form.display_name, 40), ctx.user.id);
    ctx.clearDraftCookie(`acct-profile@u${ctx.user.id}`); /* loopnight102 */
    return ctx.redirect('/account?flash=saved');
  }],
  ['POST', /^\/account\/logout-others$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop212: this face takes no fields (the account-page
       logout-others form POSTs only the injected _csrf), but
       any stated field was swallowed and every other session
       (and its app tokens) was really destroyed behind the
       success flash -- JSON confirm:false/"0"/0/null/["yes"]/
       {}/true, logout/others:false, bracket keys
       confirm[]=false / confirm[x]="0" and form confirm=0 /
       confirm[]=0 all signed the other devices out with the
       stated part dropped. Refuse whole
       (badlogoutothers212, all sessions kept) after the login
       gate and before destroyOtherSessions, so a signed-out
       request leaks nothing and an account with no other
       sessions is refused on shape alone; the empty body,
       JSON {}, an empty form, a lone _csrf transport field
       and signed-out are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form212 = ctx.form || {};
    if (Object.keys(form212).some((k212) => k212 !== '_csrf'))
      return ctx.redirect('/account?error=badlogoutothers212');
    destroyOtherSessions(ctx.db, ctx.user.id, ctx.token);
    return ctx.redirect('/account?flash=others');
  }],
  /* loopcont23: logged-in change/set password. Before this the only
     path was sign-out + forgot-password email code, and OAuth-only
     accounts could never gain a password. Success signs out every
     other session (app tokens included) and voids pending sign-in
     tickets, like a reset; this session stays. */
  ['POST', /^\/account\/password$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx));
    /* loop273: this face takes only new_password plus, when
       rendered, current_password (the account-page password
       form POSTs exactly those plus the injected _csrf, and
       no other client in the tree sends this face more;
       loop172 guarded stated garbage on the two fields
       themselves, but not other stated fields), yet any
       other stated field was swallowed and the password was
       really changed behind flash=saved -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, a stated
       keep=/silent=/notify=, a body userId naming another
       account or a stated email= beside valid
       current_password/new_password changed the password,
       destroyed every other session (app tokens included)
       and revoked outstanding sign-in tickets with the
       stated part dropped, bracket keys confirm[]=false /
       confirm[x]="0" / userId[x]=... and form confirm=0 /
       confirm[]=0 did the same, and a lone stated field or
       one beside a short new_password, a wrong
       current_password or garbage known-field values fell
       into the generic pw/bad/badacct172 verdict with no
       stated answer. Refuse whole (badpasswordpage273 red
       line on the account page, password unchanged, no
       session destroyed, no ticket revoked) after the login
       gate and before the loop172 check, so signed-out
       keeps its gate redirect and leaks nothing and
       new_password[/current_password[ bracket keys keep
       their badacct172 verdict; stated garbage values on
       the two known fields themselves, absent/short/
       overlong string new_password (pw), wrong/missing
       current_password (bad), a passwordless account
       setting its first password and a clean change (form
       or JSON, a lone _csrf transport field) are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form273 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form273).some((k273) => k273 !== 'new_password'
        && k273 !== 'current_password' && k273 !== '_csrf'
        && !k273.startsWith('new_password[')
        && !k273.startsWith('current_password[')))
      return ctx.redirect('/account?error=badpasswordpage273');
    /* loop172: a stated non-string new_password was
       String()-coerced and really set ({} became the literal
       "[object Object]", ["abcdefghij"] that string,
       12345678901 those digits) behind flash=saved;
       null/false/0/true were swallowed as error=pw, and a
       stated new_password[]/current_password[] bracket key
       beside a valid value (or a stated non-string
       current_password) was ignored/coerced into step-up.
       Refuse whole (badacct172, password unchanged, no
       session revocation); absent/short/overlong string
       (pw), wrong current password (bad) and normal saves
       are unchanged. The form always sends string
       new_password and, when rendered, string
       current_password. */
    if (['new_password', 'current_password'].some((fk) =>
        Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
        || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string')))
      return ctx.redirect('/account?error=badacct172');
    const pw = String(ctx.form.new_password || '');
    if (pw.length < 10 || pw.length > 512) return ctx.redirect('/account?error=pw');
    if (!(await stepUpOk(ctx))) return ctx.redirect('/account?error=bad');
    ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPasswordAsync(pw), ctx.user.id);
    destroyOtherSessions(ctx.db, ctx.user.id, ctx.token);
    revokeLoginTickets(ctx.db, ctx.user.id);
    return ctx.redirect('/account?flash=saved');
  }],
  ['POST', /^\/account\/sessions\/(\d+)\/revoke$/, (ctx, m) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop214: this face takes no fields (the account-page
       session revoke form POSTs only the injected _csrf), but
       any stated field was swallowed and that session (and
       its app tokens) was really destroyed behind the plain
       /account success bounce -- JSON confirm:false/"0"/0/
       null/["yes"]/{}/true, revoke/session:false, bracket
       keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 all signed that device out
       with the stated part dropped. Refuse whole
       (badsessionrevoke214, session kept) after the login
       gate and before destroySessionById, so a signed-out
       request leaks nothing and a gone/other session id is
       refused on shape alone; the empty body, JSON {}, an
       empty form, a lone _csrf transport field, gone/other
       notdone150 and signed-out are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody in
       server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form214 = ctx.form || {};
    if (Object.keys(form214).some((k214) => k214 !== '_csrf'))
      return ctx.redirect('/account?error=badsessionrevoke214');
    /* loop150: revoking a gone/other session bounced to /account
       exactly like success. Say it was not done. */
    if (!destroySessionById(ctx.db, ctx.user.id, Number(m[1]))) return ctx.redirect('/account?error=notdone150');
    return ctx.redirect('/account');
  }],
  ['POST', /^\/account\/email\/code$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop285: this face takes only new_email plus,
       when rendered, current_password, the in-house
       human fields (human_answer/human_token/human_hp,
       rendered when the gate is on) and the injected
       _csrf (the account-page change-email form POSTs
       exactly those -- no Turnstile widget on this form
       and this handler never reads
       cf-turnstile-response, so that field is
       stated-unknown here too -- and no other client in
       the tree sends this face more; loop173 guarded
       stated garbage on new_email/current_password
       themselves, but not other stated fields; the
       verify sibling was guarded loop277), yet any
       other stated field was swallowed and a
       change-email code was really dispatched behind
       flash=sent -- JSON keep:false/"0"/0/null/["yes"]/
       {}/true, a stated cancel=/silent=/notify=/
       mode=off/confirm=false, a body userId naming
       another account, a stated email=/code=
       (sibling-face fields) beside a valid
       new_email+current_password issued a code, built
       the change_email pending flow, burned the
       cooldown/send log and set bw_pending, bracket
       keys keep[]=false / keep[x]="0" / userId[x]=... /
       human_token[x]=... / _csrf[x]=... and form
       keep=0 / keep[]=0 did the same, a passwordless
       account beside a stated field dispatched the
       same way, and a lone stated field or one beside
       an invalid/missing/garbage new_email, a wrong
       current_password or an existing address fell into
       the generic email/bad/exists/badmail173 verdict
       with no stated answer. A stated "do not send"
       dispatching a code is this face's worst shape.
       Refuse whole (badacctemailcodepage285 red line on
       the account page, no code issued, no pending, no
       send log, no cookie, human challenge unconsumed)
       after the login gate and before the loop173
       check, step-up and dispatchCode, so a signed-out
       request still meets the login gate first,
       new_email[/current_password[ bracket keys keep
       their badmail173 verdict, and the refusal is
       shape-only: valid, existing, invalid and missing
       addresses, wrong-password and passwordless
       shapes answer alike; stated garbage values on
       the two known fields themselves (badmail173),
       invalid/missing string new_email (email),
       existing address (exists), wrong/missing current
       password (bad) and a clean request (form or
       JSON, human fields, a lone _csrf transport field)
       are unchanged. Non-object/malformed JSON bodies
       are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable
       from empty. */
    const form285 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form285).some((k285) => k285 !== 'new_email'
        && k285 !== 'current_password'
        && k285 !== 'human_answer' && k285 !== 'human_token'
        && k285 !== 'human_hp'
        && k285 !== '_csrf'
        && !k285.startsWith('new_email[')
        && !k285.startsWith('current_password[')))
      return ctx.redirect('/account?error=badacctemailcodepage285');
    /* loop173: loop172 refused stated garbage on profile/
       password/consent, but this face coerced it -- a stated
       new_email ["x@y.com"] was String()-folded by
       normalizeEmailInput and a code really dispatched
       (pending+code rows, flash=sent), other non-strings were
       swallowed as error=email, a stated new_email[]/
       current_password[] bracket key beside a valid value was
       ignored, a stated current_password ["<actual>"] coerced
       through step-up, and stated garbage current_password on
       a passwordless account (no such field rendered) was
       ignored. Refuse whole (badmail173, nothing dispatched);
       missing/invalid string new_email (email), existing
       address (exists), wrong/missing current password (bad)
       and normal dispatch are unchanged. The form always
       sends string new_email and, when rendered, string
       current_password. */
    if (['new_email', 'current_password'].some((fk) =>
        Object.keys(ctx.form).some((k) => k.startsWith(fk + '['))
        || (ctx.form[fk] !== undefined && typeof ctx.form[fk] !== 'string')))
      return ctx.redirect('/account?error=badmail173');
    const newEmail = normalizeEmailInput(ctx.form.new_email); /* loopnight43 */
    if (!(await stepUpOk(ctx))) return ctx.redirect('/account?error=bad'); /* loopcont23 */
    if (!emailOk(newEmail)) return ctx.redirect('/account?error=email');
    if (ctx.db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(newEmail, ctx.user.id)) return ctx.redirect('/account?error=exists');
    return dispatchCode(ctx, {
      email: newEmail, purpose: 'change_email', kind: 'change_email', payload: { userId: ctx.user.id },
      backUrl: '/account', okUrl: '/account?flash=sent',
    });
  }],
  ['POST', /^\/account\/email\/verify$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    const pending = getPending(ctx.db, ctx.cookies.bw_pending, 'change_email');
    if (!pending || pending.payloadObj.userId !== ctx.user.id) return ctx.redirect('/account?error=badcode');
    /* loop277: this face takes only code (the account-page
       change-email verify form POSTs exactly that plus the
       injected _csrf, and no other client in the tree sends
       this face more; loop173 guarded stated garbage on code
       itself, but not other stated fields), yet any other
       stated field was swallowed and the email was really
       changed behind flash=saved -- JSON keep:false/"0"/0/
       null/["yes"]/{}/true, a stated cancel=/silent=/notify=,
       a body userId naming another account, a stated email=/
       new_email=/current_password=<redacted> beside a valid code
       updated users.email, consumed the code and revoked
       magic login tickets with the stated part dropped,
       bracket keys keep[]=false / keep[x]="0" / userId[x]=...
       and form keep=0 / keep[]=0 did the same, and a lone
       stated field or one beside a wrong/missing code or
       garbage known values fell into the generic badcode/
       badmail173 verdict (the wrong-code shapes also burning
       one of the five verify attempts) with no stated answer.
       Refuse whole (badacctemailverifypage277 red line on the
       account page, email unchanged, code unconsumed, no
       attempt burned, pending kept, tickets untouched) after
       the login and pending-ownership gates and before the
       loop173 check, so signed-out and no-pending keep their
       existing redirects and code[ bracket keys keep their
       badmail173 verdict; stated garbage values on code
       itself (badmail173), wrong/missing string code
       (badcode, attempt counted), spaced/fullwidth string
       code and a clean request (form or JSON, a lone _csrf
       transport field) are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form277 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form277).some((k277) => k277 !== 'code'
        && k277 !== '_csrf' && !k277.startsWith('code[')))
      return ctx.redirect('/account?error=badacctemailverifypage277');
    /* loop173: a stated numeric/array code was String()-folded
       by normalizeCodeInput and really changed the email
       (flash=saved); stated null/{}/true/0 or a lone code[]
       bracket key was swallowed as badcode AND burned one of
       the five verify attempts, and code[] beside a valid
       code was ignored. Refuse whole (badmail173, email
       unchanged, no attempt burned, code unconsumed);
       wrong/missing string code (badcode, attempt counted),
       spaced/fullwidth string code and normal verify are
       unchanged. The form always sends a string code. */
    if (Object.keys(ctx.form).some((k) => k.startsWith('code['))
        || (ctx.form.code !== undefined && typeof ctx.form.code !== 'string'))
      return ctx.redirect('/account?error=badmail173');
    const v = verifyCode(ctx.db, ctx.cfg, { email: pending.email, purpose: 'change_email', code: ctx.form.code });
    if (!v.ok) return ctx.redirect(`/account?error=${v.error}`);
    /* loopnight15: uniqueness was only checked when the code was
       issued; another account registering the address in between
       made this UPDATE hit the UNIQUE constraint and 500. Recheck
       at verify time (register/verify already did). */
    if (ctx.db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(pending.email, ctx.user.id)) {
      dropPending(ctx.db, pending.token);
      return ctx.redirect('/account?error=exists');
    }
    ctx.db.prepare('UPDATE users SET email = ? WHERE id = ?').run(pending.email, ctx.user.id);
    revokeLoginTickets(ctx.db, ctx.user.id, { magicOnly: true }); /* loopnight19: magic links to the old mailbox die */
    return ctx.redirect('/account?flash=saved');
  }],
  ['POST', /^\/account\/consent$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop228: this face takes only the optional agree="1"
       switch (the account-page consent form POSTs agree=1 when
       on, nothing but the injected _csrf when off; no other
       client in the tree sends it more), but any other stated
       field was swallowed and train_consent was really
       rewritten behind flash=saved -- JSON confirm:false/"0"/
       0/null/["yes"]/{}/true or consent:false beside agree=1
       granted consent with the stated negation/garbage
       dropped, bracket keys confirm[]=false / confirm[x]="0"
       and form confirm=0 / confirm[]=0 did the same, and a
       lone stated field (confirm=false, a garbage key) read
       as switch-off and silently withdrew consent. Refuse
       whole (badacctconsent228 red line on the account page,
       consent unchanged) after the login gate and before the
       loop172 agree[] check, so a signed-out request leaks
       nothing; agree[] bracket keys stay badacct172, stated
       garbage/non-string agree stays notdone150, and agree=1,
       absent agree (switch off) and a lone _csrf are
       unchanged. Non-object/malformed JSON bodies are folded
       to {} by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form228 = ctx.form || {};
    if (Object.keys(form228).some((k228) => k228 !== 'agree' && k228 !== '_csrf'
        && !k228.startsWith('agree[')))
      return ctx.redirect('/account?error=badacctconsent228');
    /* loop154: the switch renders value=1 / absent=off; a stated
       garbage value (agree=yes/0/false) silently withdrew consent
       behind flash=saved (chat /ai/consent twin, loop150). */
    /* loop172: a stated agree[] bracket key was ignored --
       alone it read as absent=off and silently withdrew
       consent behind flash=saved, beside agree=1 the stated
       part was dropped. Refuse whole (badacct172, consent
       unchanged); absent=off, agree=1=on and stated garbage
       string (notdone150, loop154) are unchanged. */
    if (Object.keys(ctx.form).some((k) => k.startsWith('agree[')))
      return ctx.redirect('/account?error=badacct172');
    if (ctx.form.agree !== undefined && ctx.form.agree !== '1')
      return ctx.redirect('/account?error=notdone150');
    ctx.db.prepare('UPDATE users SET train_consent = ? WHERE id = ?').run(ctx.form.agree === '1' ? 1 : 0, ctx.user.id);
    return ctx.redirect('/account?flash=saved');
  }],
  // My API save (upgrade batch 2): verify BEFORE storing — the candidate
  // credential must answer a live /models call (and name the model when the
  // provider lists models). A failed verification stores nothing and returns
  // to the section with the reason; there is no silent fallback. A blank key
  // field keeps the stored key (the HQ pool precedent), and the kept key is
  // what gets verified. The key is never rendered back, in full, anywhere.
  ['POST', /^\/account\/api$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop278: this face takes only slot/model/provider/
       api_key/base_url (the account-page My-API form POSTs
       exactly those plus the injected _csrf, and no other
       client in the tree sends this face more; loop164
       guarded a stated garbage slot itself, but not other
       stated fields), yet any other stated field was
       swallowed and the BYOK configuration was really
       overwritten behind flash=saved -- JSON keep:false/"0"/
       0/null/["yes"]/{}/true, a stated cancel=/silent=/
       notify=/mode=off/confirm=false, a body userId naming
       another account or a stated email= beside a valid
       save dialed the typed endpoint for verification and
       rewrote user_api_configs (the aux same-connection
       save likewise), bracket keys keep[]=false /
       keep[x]="0" / userId[x]=... and model[]/provider[x]/
       api_key[]/base_url[x] beside valid values and form
       keep=0 / keep[]=0 did the same, and a lone stated
       field or one beside missing/garbage known values
       fell into the generic fields/slot164 verdict with no
       stated answer. Refuse whole (badapipage278 red line
       on the account page, configuration unchanged, no
       verification dial, no probe attempt burned) after
       the login gate and before the slot164 check and any
       credential handling, so a signed-out request leaks
       nothing and slot[ bracket keys keep their slot164
       verdict; stated garbage slot (slot164), missing/
       garbage known values (fields), a blank key keeping
       the stored one, an absent slot (chat default), the
       aux same-connection save and a clean request (form
       or JSON, a lone _csrf transport field) are
       unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. */
    const form278 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form278).some((k278) => k278 !== 'slot'
        && k278 !== 'model' && k278 !== 'provider'
        && k278 !== 'api_key' && k278 !== 'base_url'
        && k278 !== '_csrf' && !k278.startsWith('slot[')))
      return ctx.redirect('/account?apierror=badapipage278#myapi');
    const provider = String(ctx.form.provider || '');
    const model = normalizeModel76(ctx.form.model); /* loop76 quoted paste */
    const typedBase = String(ctx.form.base_url || '').trim();
    let key = normalizeApiKey75(ctx.form.api_key); /* loop75: Bearer prefix / wrapped paste */
    /* loop113: a stated unknown slot refuses instead of silently
       overwriting the chat credential; omitted slot stays chat. */
    if (statedSlotBad164(ctx.form)) return ctx.redirect('/account?apierror=slot164#myapi'); /* loop164 */
    const slot = isUserApiSlot(ctx.form.slot) ? String(ctx.form.slot) : 'chat';
    const existing = getUserApiConfig(ctx.db, ctx.user.id, slot);
    const typedKey78 = !!key; /* loop78: before the stored-key fill */
    // batch1: stored key may be enc:v1: ciphertext — decrypt before verify.
    if (!key && existing) key = storedUserApiKey(existing);
    // loopcont52a: blank key + same provider as the chat slot =
    // same-connection REFERENCE (only the model differs). The old
    // path copied the chat key into the aux row (and demanded the
    // base URL again for custom endpoints): rotating the chat key
    // left aux slots burning the stale copy — one fill, five copies.
    const chatRow52 = slot !== 'chat' ? getUserApiConfig(ctx.db, ctx.user.id, 'chat') : null;
    const chatCred52 = chatRow52 ? userApiCred(ctx.db, ctx.user.id, 'chat') : null;
    const sameConn52 = !key && chatCred52 && chatRow52.provider === provider
      && (!typedBase || typedBase.replace(/\/+$/, '') === String(chatRow52.base_url || '').replace(/\/+$/, ''));
    /* loop78: a follow-chat / implicit slot saved model-only with
       the model unchanged stays follow/implicit — the pick-only
       form must not silently pin it to today's chat model (the
       prefilled form did exactly that on a bare Save). Picking a
       different model still pins via sameConn52 below. */
    if (sameConn52 && !typedKey78 && AUX_SLOTS.includes(slot)
        && (!existing || existing.provider === FOLLOW_CHAT)
        && model && model === chatRow52.model) {
      return ctx.redirect(`/account?slot=${slot}&flash=saved#myapi`);
    }
    if (sameConn52) {
      if (!model || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) {
        return ctx.redirect(`/account?slot=${slot}&apierror=fields#myapi`);
      }
      if (!probeRateOk22(ctx.user.id, 'probe', 30)) return ctx.redirect(`/account?slot=${slot}&apierror=rate#myapi`); /* loop146 */
      const v52 = await verifyUserApi({ ...chatCred52, model }, { mode: ctx.cfg.mode });
      if (!v52.ok) return ctx.redirect(`/account?slot=${slot}&apierror=${v52.code}#myapi`);
      if (slotCapsBad50(v52.models, model, slot)) return ctx.redirect(`/account?slot=${slot}&apierror=notchat#myapi`);
      saveSameConnSlot(ctx.db, ctx.user.id, slot, model);
      return ctx.redirect(`/account?slot=${slot}&flash=saved#myapi`);
    }
    if (!USER_API_PROVIDERS.includes(provider) || !model || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model) || !key || key.length > 4096 || /[\u0000-\u0020\u007f]/.test(key) /* loopcont14 */
      || (provider === 'openai-compatible' && !typedBase)) {
      return ctx.redirect(`/account?slot=${slot}&apierror=fields#myapi`);
    }
    let baseUrl = '';
    if (provider === 'openai-compatible') {
      const chk = await assertPublicBaseUrl(typedBase, { mode: ctx.cfg.mode });
      if (!chk.ok) return ctx.redirect(`/account?slot=${slot}&apierror=url#myapi`);
      baseUrl = chk.url; // store the normalized URL that was actually verified
    }
    const cred = provider === 'openai-compatible' ? { provider, model, key, baseUrl } : { provider, model, key };
    if (!probeRateOk22(ctx.user.id, 'probe', 30)) return ctx.redirect(`/account?slot=${slot}&apierror=rate#myapi`); /* loop146 */
    const v = await verifyUserApi(cred, { mode: ctx.cfg.mode });
    if (!v.ok) return ctx.redirect(`/account?slot=${slot}&apierror=${v.code}#myapi`);
    /* loop50-api-auto: known non-chat model cannot be saved into a
       chat-needing slot (account page was the open door). */
    if (slotCapsBad50(v.models, model, slot)) return ctx.redirect(`/account?slot=${slot}&apierror=notchat#myapi`);
    saveUserApiConfig(ctx.db, ctx.user.id, { provider, model, baseUrl, key }, slot);
    // loopcont50: one fill auto-fills aux slots by model capability.
    if (slot === 'chat' && Array.isArray(v.models) && v.models.length) {
      try { autoFillAccountSlots50(ctx.db, ctx.user.id, v.models); } catch { /* implicit follow still covers */ }
    }
    return ctx.redirect(`/account?slot=${slot}&flash=saved#myapi`);
  }],
  // loop145: model list for the account picker. Same credential
  // resolution as save: a typed key dials the typed provider/base;
  // a blank key uses the stored connection (this slot, else the
  // chat connection an aux slot references) — the key itself is
  // never sent to the browser, only model ids come back. A stated
  // unknown slot refuses (loop113); a different provider with a
  // blank key refuses instead of dialing it with the stored key.
  ['POST', /^\/account\/api\/models$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, code: 'auth' });
    /* loop286: this face takes only slot/provider/
       api_key/base_url (the account-page model picker
       POSTs exactly those as JSON with the CSRF token in
       the header, the injected _csrf riding as a
       transport field is tolerated like the sibling
       faces, and no other client in the tree sends this
       face more; loop164 guarded a stated garbage slot
       itself and loop278 the /account/api save sibling,
       but not other stated fields here), yet any other
       stated field was swallowed and the endpoint was
       really dialed behind {ok:true,models} -- JSON
       keep:false/"0"/0/null/["yes"]/{}/true, a stated
       cancel=/silent=/notify=/mode=off/confirm=false,
       a body userId naming another account, a stated
       model= (the save sibling's field) or email=
       beside a valid typed key dialed the typed
       endpoint's /models with the typed key and burned
       a probe-bucket attempt, the blank-key arm dialed
       the stored connection with the stored key (which
       is never rendered back) the same way, bracket
       keys keep[]=false / keep[x]="0" / userId[x]=... /
       provider[x]=... / api_key[] / base_url[x] /
       _csrf[x] and form keep=0 / keep[]=0 did the
       same, and a lone stated field or one beside
       missing/garbage known values fell into the
       generic fields/slot164 verdict with no stated
       answer. A stated "do not fetch" dialing the
       endpoint is this face's worst shape. Refuse
       whole (400 badapimodelspage286 +
       errBadApiModelsPage286, no dial, no probe
       attempt burned, no config write, no cookie)
       after the login gate and before the loop146
       probe bucket and the slot164 check, so a
       signed-out request keeps its 401 and leaks
       nothing and slot[ bracket keys keep their
       slot164 verdict; stated garbage slot (slot164),
       the fields verdicts (unknown provider, vendor
       provider with a typed base, blank key with no
       stored connection or a provider mismatch), the
       rate bucket, a clean typed-key fetch, the
       blank-key stored-connection fetch, an absent
       slot (chat default) and a lone _csrf transport
       field are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable
       from empty. */
    const form286 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form286).some((k286) => k286 !== 'slot'
        && k286 !== 'provider' && k286 !== 'api_key'
        && k286 !== 'base_url' && k286 !== '_csrf'
        && !k286.startsWith('slot[')))
      return ctx.json(400, { ok: false, code: 'badapimodelspage286',
        message: pick('auth', ctx.lang).errBadApiModelsPage286 });
    /* loop146: same probe bucket as the sibling /account-models
       face (30/min) — loop145 shipped unlimited, and pick-only
       auto-fetch dials on every account-page open. */
    if (!probeRateOk22(ctx.user.id, 'probe', 30)) return ctx.json(429, { ok: false, code: 'rate' });
    if (statedSlotBad164(ctx.form)) return ctx.json(400, { ok: false, code: 'slot164', message: pick('auth', ctx.lang).apiErrSlot164 }); /* loop164 */
    const slot = isUserApiSlot(ctx.form.slot) ? String(ctx.form.slot) : 'chat';
    const provider = String(ctx.form.provider || '');
    const typedBase = String(ctx.form.base_url || '').trim();
    const key = normalizeApiKey75(ctx.form.api_key);
    let cred145 = null;
    /* loop146: a typed base_url is a stated destination — with a
       vendor provider it was silently ignored and the vendor was
       dialed instead of the typed endpoint. Refuse, like the
       provider-mismatch arm below. */
    if (typedBase && provider && provider !== 'openai-compatible') {
      return ctx.json(400, { ok: false, code: 'fields' });
    }
    if (key) {
      if (!USER_API_PROVIDERS.includes(provider) || key.length > 4096 || /[\u0000-\u0020\u007f]/.test(key)
        || (provider === 'openai-compatible' && !typedBase)) {
        return ctx.json(400, { ok: false, code: 'fields' });
      }
      cred145 = provider === 'openai-compatible' ? { provider, key, baseUrl: typedBase } : { provider, key };
    } else {
      const stored145 = userApiCred(ctx.db, ctx.user.id, slot)
        || (slot !== 'chat' ? userApiCred(ctx.db, ctx.user.id, 'chat') : null);
      if (!stored145) return ctx.json(400, { ok: false, code: 'fields' });
      if (provider && provider !== stored145.provider) return ctx.json(400, { ok: false, code: 'fields' });
      /* loop146: blank key = stored connection, destination
         included. A different typed base_url dialed the stored
         key (which is never rendered back) to an arbitrary
         endpoint — a key-exfiltration oracle for a hijacked
         session. Previewing a new base requires re-typing the
         key; the save path's intentional base migration is a
         separate, registered question. */
      if (typedBase && stored145.provider !== 'openai-compatible') {
        return ctx.json(400, { ok: false, code: 'fields' });
      }
      if (typedBase
        && typedBase.replace(/\/+$/, '') !== String(stored145.baseUrl || '').replace(/\/+$/, '')) {
        /* loop147: the same destination typed in an equivalent
           shape (scheme-less, host case, default port, /models
           suffix — the shapes assertPublicBaseUrl folds on save)
           refused as if it were a different base. Equivalence is
           judged on the normalized URLs; the dial still uses the
           stored credential verbatim, never the typed string, so
           no new destination can ride this arm. */
        const chk147 = await assertPublicBaseUrl(typedBase, { mode: ctx.cfg.mode });
        const storedChk147 = stored145.baseUrl
          ? await assertPublicBaseUrl(String(stored145.baseUrl), { mode: ctx.cfg.mode }) : null;
        if (!chk147.ok || !storedChk147 || !storedChk147.ok
          || chk147.url.replace(/\/+$/, '') !== storedChk147.url.replace(/\/+$/, '')) {
          return ctx.json(400, { ok: false, code: 'fields' });
        }
      }
      cred145 = stored145;
    }
    const r145 = await listUserApiModels145(cred145, { mode: ctx.cfg.mode });
    if (!r145.ok) return ctx.json(200, { ok: false, code: r145.code });
    /* loop146: ids shape unchanged (old shells keep working);
       caps146/bad146 ride alongside for the labelled list. */
    return ctx.json(200, { ok: true, ...modelListView146(r145.models, slot) });
  }],
  // My API remove: deleting the config deletes the key with it — hosted runs
  // fall back to the platform default from the next run on.
  ['POST', /^\/account\/api\/remove$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop226: this face takes only slot (the account-page
       remove/restore forms POST slot plus the injected _csrf;
       no other client in the tree sends it more), but any other
       stated field was swallowed and the slot's API
       configuration was really deleted behind flash=saved --
       JSON confirm:false/"0"/0/null/["yes"]/{}/true beside a
       valid slot, remove:false, bracket keys confirm[]=false /
       confirm[x]="0", form confirm=0 / confirm[]=0 and a lone
       confirm=false (absent slot defaults to chat) all deleted
       with the stated negation/garbage dropped, so a stated
       "do not remove" still removed the configuration. Refuse
       whole (badapiremove226 red line on the account page,
       configuration kept) after the login gate and before the
       slot164 check, so a signed-out request leaks nothing and
       an empty slot is refused on shape alone; slot[] bracket
       keys and stated garbage/non-string slot stay slot164,
       and slot alone, slot plus _csrf, absent-slot empty and
       nothing-stored notdone150 are unchanged. The
       /account/api/follow twin (extra fields beside slot/mode
       swallowed while follow/off really writes) stays
       registered. Non-object/malformed JSON bodies are folded
       to {} by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form226 = ctx.form || {};
    if (Object.keys(form226).some((k226) => k226 !== 'slot' && k226 !== '_csrf' && !k226.startsWith('slot[')))
      return ctx.redirect('/account?apierror=badapiremove226#myapi');
    /* loop113: unknown slot deletes nothing (was: deleted chat). */
    /* loop150: unknown slot / nothing stored bounced silently or
       flashed saved. Both now say not done (save path already did). */
    if (statedSlotBad164(ctx.form)) return ctx.redirect('/account?apierror=slot164#myapi'); /* loop164 */
    const slot = isUserApiSlot(ctx.form.slot) ? String(ctx.form.slot) : 'chat';
    if (!getUserApiConfig(ctx.db, ctx.user.id, slot)) return ctx.redirect(`/account?slot=${slot}&apierror=notdone150#myapi`);
    deleteUserApiConfig(ctx.db, ctx.user.id, slot);
    return ctx.redirect(`/account?slot=${slot}&flash=saved#myapi`);
  }],
  // Model-slots batch1: explicit follow-chat assignment for an aux
  // slot (no key stored; resolves to the chat credential at run time).
  ['POST', /^\/account\/api\/follow$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop227: this face takes only slot plus optional
       mode="off" (the account-page follow/off forms POST
       slot[/mode] plus the injected _csrf; no other client in
       the tree sends it more), but any other stated field was
       swallowed and follow-chat / off was really written
       behind flash=saved -- JSON confirm:false/"0"/0/null/
       ["yes"]/{}/true beside a valid slot, follow:false,
       bracket keys confirm[]=false / confirm[x]="0", form
       confirm=0 / confirm[]=0, and the same beside mode=off
       overwriting a stored slot configuration, all wrote with
       the stated negation/garbage dropped, so a stated "do
       not follow / do not switch off" still wrote. Refuse
       whole (badapifollow227 red line on the account page,
       nothing written) after the login gate and before the
       slot164 check, so a signed-out request leaks nothing
       and a chat/lone stated field is refused on shape alone;
       slot[] bracket keys and stated garbage/non-string slot
       stay slot164, mode[] brackets and stated non-string
       mode stay badapimode184, and slot alone, slot plus
       mode=off, slot plus _csrf, garbage mode, chat slot and
       image-follow fields are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form227 = ctx.form || {};
    if (Object.keys(form227).some((k227) => k227 !== 'slot' && k227 !== 'mode' && k227 !== '_csrf'
        && !k227.startsWith('slot[') && !k227.startsWith('mode[')))
      return ctx.redirect('/account?apierror=badapifollow227#myapi');
    const slot = String(ctx.form.slot || '');
    if (statedSlotBad164(ctx.form)) return ctx.redirect('/account?apierror=slot164#myapi'); /* loop164 */
    /* loop184: loop156 refused a stated garbage mode string and
       loop164 a stated garbage slot, but a stated non-string mode
       was still String()-coerced / swallowed and really wrote:
       ["off"] switched the slot off behind flash=saved,
       null/true/false/0/{}/123 fell into generic apierror=fields,
       a mode[]=off bracket key alone read as absent and wrote
       follow-chat (the opposite), and mode[] beside mode=off was
       ignored. Refuse whole (badapimode184, slot unchanged);
       missing mode (follow), "off", garbage strings (fields),
       garbage slot (slot164) and signed-out are unchanged. The
       form sends no mode (follow) or the string "off". */
    const form184 = ctx.form || {};
    if (Object.keys(form184).some((k184) => k184.startsWith('mode['))
        || (form184.mode !== undefined && typeof form184.mode !== 'string'))
      return ctx.redirect('/account?apierror=badapimode184#myapi');
    /* loop65-cap G3-A: image accepts off (and restore via remove)
       but not follow-chat — see SAME_CONN_SLOTS65 in user-api.js. */
    /* loop156: mode renders only as 'off' (follow sends no mode);
       a stated garbage mode silently saved follow-chat. */
    if (ctx.form.mode !== undefined && String(ctx.form.mode) !== 'off') return ctx.redirect('/account?apierror=fields#myapi');
    if (!AUX_SLOTS.includes(slot) && !(slot === 'image' && String(ctx.form.mode || '') === 'off')) return ctx.redirect('/account?apierror=fields#myapi'); /* loop150: was a silent bounce */
    if (String(ctx.form.mode || '') === 'off') saveOffSlot(ctx.db, ctx.user.id, slot);
    else saveFollowChatSlot(ctx.db, ctx.user.id, slot);
    return ctx.redirect(`/account?slot=${slot}&flash=saved#myapi`);
  }],
  ['POST', /^\/account\/delete$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop274: this face takes only confirm plus, when
       rendered, current_password (the account-page deletion
       form POSTs exactly those plus the injected _csrf, and
       no other client in the tree sends this face more;
       loop189 guarded stated garbage on the two fields
       themselves, but not other stated fields), yet any
       other stated field was swallowed and the deletion
       request was really filed behind flash=delreq -- JSON
       keep:false/"0"/0/null/["yes"]/{}/true, a stated
       cancel=/silent=/notify=, a body userId naming another
       account or a stated email= beside valid
       confirm="on"/current_password set
       deletion_requested_at (the 7-day clock started) with
       the stated part dropped, bracket keys keep[]=false /
       keep[x]="0" / userId[x]=... and form keep=0 /
       keep[]=0 did the same, and a lone stated field or
       one beside a missing/garbage-string confirm, a wrong
       current_password or garbage known-field values fell
       into the generic notdone150/bad/baddelete189 verdict
       with no stated answer. Refuse whole
       (baddeletepage274 red line on the account page, no
       deletion request filed, any pending request's first
       timestamp untouched) after the login gate and before
       the loop189 check, so signed-out keeps its gate
       redirect and leaks nothing and
       confirm[/current_password[ bracket keys keep their
       baddelete189 verdict; stated garbage values on the
       two known fields themselves (baddelete189),
       absent/garbage-string confirm (notdone150),
       wrong/missing current_password (bad), a passwordless
       account filing with confirm alone, a repeat request
       (first timestamp wins) and a clean request (form or
       JSON, a lone _csrf transport field) are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form274 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
    if (Object.keys(form274).some((k274) => k274 !== 'confirm'
        && k274 !== 'current_password' && k274 !== '_csrf'
        && !k274.startsWith('confirm[')
        && !k274.startsWith('current_password[')))
      return ctx.redirect('/account?error=baddeletepage274');
    /* loop189: loop172 refused stated garbage on profile/
       password/consent, but the deletion-request face still
       coerced it -- a stated current_password ["<pw>"] or a
       numeric current_password was String()-folded through
       step-up and really set deletion_requested_at behind
       flash=delreq, a confirm[]/current_password[] bracket key
       beside valid values was ignored and the request landed,
       stated garbage current_password on a passwordless account
       (no such field rendered) was ignored likewise, and stated
       confirm:["on"]/1/true/null/{} or current_password:null/
       true/{} fell into the generic notdone150/bad lines.
       Refuse whole (baddelete189, no deletion request) after
       the login gate and before the confirm/step-up logic;
       valid form/JSON strings, passwordless absent
       current_password, repeat request (first timestamp wins),
       absent/garbage-string confirm (notdone150), wrong/absent
       string current password (bad) and signed-out behaviour
       are unchanged. The form always sends string confirm and,
       when rendered, string current_password. */
    if (['confirm', 'current_password'].some((fk189) =>
        Object.keys(ctx.form).some((k189) => k189.startsWith(fk189 + '['))
        || (ctx.form[fk189] !== undefined && typeof ctx.form[fk189] !== 'string')))
      return ctx.redirect('/account?error=baddelete189');
    if (ctx.form.confirm !== 'on') return ctx.redirect('/account?error=notdone150'); /* loop150: unconfirmed delete read as nothing happening */
    if (!(await stepUpOk(ctx))) return ctx.redirect('/account?error=bad'); /* loopcont23 */
    /* loopnight93: a repeat POST reset the 7-day clock — the date
       shown to the user (and HQ) moved a week later each time.
       First request wins; cancel clears it for a fresh request. */
    ctx.db.prepare('UPDATE users SET deletion_requested_at = COALESCE(deletion_requested_at, ?) WHERE id = ?').run(Date.now(), ctx.user.id);
    return ctx.redirect('/account?flash=delreq');
  }],
  ['POST', /^\/account\/delete\/cancel$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop213: this face takes no fields (the account-page
       delete/cancel form POSTs only the injected _csrf), but
       any stated field was swallowed and the pending deletion
       request was really cancelled behind flash=saved -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true,
       cancel/delete:false, bracket keys confirm[]=false /
       confirm[x]="0" and form confirm=0 / confirm[]=0 all
       cleared deletion_requested_at with the stated part
       dropped. Refuse whole (baddelcancel213, deletion
       request kept) after the login gate and before the
       pending check, so a signed-out request leaks nothing
       and an account with no pending deletion is refused on
       shape alone; the empty body, JSON {}, an empty form,
       a lone _csrf transport field, no-pending notdone150
       and signed-out are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form213 = ctx.form || {};
    if (Object.keys(form213).some((k213) => k213 !== '_csrf'))
      return ctx.redirect('/account?error=baddelcancel213');
    /* loop150: cancelling with no pending deletion flashed saved. */
    const cur150 = ctx.db.prepare('SELECT deletion_requested_at FROM users WHERE id = ?').get(ctx.user.id);
    if (!cur150?.deletion_requested_at) return ctx.redirect('/account?error=notdone150');
    ctx.db.prepare('UPDATE users SET deletion_requested_at = NULL WHERE id = ?').run(ctx.user.id);
    return ctx.redirect('/account?flash=saved');
  }],
  ['GET', /^\/qr-login$/, (ctx) => ctx.html(200, qrLoginPage(ctx))],
  ['POST', /^\/logout$/, (ctx) => {
    /* loop224: this face takes no fields (the account-page
       logout form POSTs only the injected _csrf; no other
       client in the tree sends it fields), but any stated
       field was swallowed and the session was really
       destroyed (a Bearer app token with it) behind the
       redirect home -- JSON confirm:false/"0"/0/null/
       ["yes"]/{}/true, logout:false, bracket keys
       confirm[]=false / confirm[x]="0" and form confirm=0 /
       confirm[]=0 all signed the user out with the stated
       negation/garbage dropped, so a stated "do not sign
       out" still signed out. Refuse whole (badlogout224 red
       line, session and app token kept) before
       destroySession: a signed-in request returns to the
       account page's red alert, a signed-out/bearer-only
       request to the login-page red alert, leaking
       nothing either way; the empty body, JSON {}, an empty
       form, a lone _csrf transport field and signed-out
       empty (idempotent redirect home) are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form224 = ctx.form || {};
    if (Object.keys(form224).some((k224) => k224 !== '_csrf'))
      return ctx.redirect(ctx.user ? '/account?error=badlogout224' : '/login?error=badlogout224');
    destroySession(ctx.db, ctx.token);
    // sso1: a Bearer presented at logout dies too (app token + its
    // linked session), not only the cookie session.
    const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(String(ctx.req?.headers?.authorization || '').trim());
    if (m) revokeAppTokens(ctx.db, { tokenHash: createHash('sha256').update(m[1]).digest('hex') });
    ctx.clearSessionCookie();
    return ctx.redirect('/');
  }],

  // —— GitHub (enabled only when configuration is complete; pwfix1: CN gate removed) ——
  ['GET', /^\/auth\/github$/, (ctx) => {
    if (!ctx.cfg.oauthEnabled.github) return ctx.notFound();
    const state = newState();
    ctx.setTempCookie('bw_oauth_state', state);
    ctx.setTempCookie('bw_oauth_next', safeNextUrl(ctx, ctx.query.next)); /* loopnight101 */
    return ctx.redirect(githubAuthorizeUrl(ctx.cfg.oauth.github.clientId, `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.github}`, state));
  }],
  ['GET', new RegExp(`^${CALLBACK_PATHS.github}$`), async (ctx) => {
    if (!ctx.cfg.oauthEnabled.github) return ctx.notFound();
    const { code, state } = ctx.query;
    ctx.clearCookie('bw_oauth_state'); /* loopnight16: state is single-use, do not leave it replayable for its 10m TTL */
    const next = safeNextUrl(ctx, ctx.cookies.bw_oauth_next); ctx.clearCookie('bw_oauth_next'); /* loopnight101 */
    const nq = nextQuery(next);
    if (!code || !state || state !== ctx.cookies.bw_oauth_state) return ctx.redirect(`/?error=state${nq}`);
    const tokRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: ctx.cfg.oauth.github.clientId, client_secret: ctx.cfg.oauth.github.clientSecret, code, redirect_uri: `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.github}` }),
      redirect: 'error', // loopnight36: client_secret in body
      signal: AbortSignal.timeout(10000), // loopnight15: stalled provider hung the callback
    }).then(r => r.json()).catch(() => null);
    if (!tokRes?.access_token) return ctx.redirect(`/?error=bad${nq}`);
    const gh = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${tokRes.access_token}`, 'User-Agent': 'botswork-auth' }, signal: AbortSignal.timeout(10000) }).then(r => r.json()).catch(() => null);
    if (!gh?.id) return ctx.redirect(`/?error=bad${nq}`);
    const user = findOrCreateIdentityUser(ctx.db, 'github', gh.id, gh.login || '', gh.name || gh.login || '');
    seedBotSoon(ctx, user.id);
    await startSession(ctx, user.id);
    return next ? ctx.redirect(next) : afterSignIn(ctx); /* loopnight101 */
  }],

  // —— Google (enabled only when configuration is complete; pwfix1: CN gate removed) ——
  ['GET', /^\/auth\/google$/, (ctx) => {
    if (!ctx.cfg.oauthEnabled.google) return ctx.notFound();
    const state = newState();
    ctx.setTempCookie('bw_oauth_state', state);
    ctx.setTempCookie('bw_oauth_next', safeNextUrl(ctx, ctx.query.next)); /* loopnight101 */
    return ctx.redirect(googleAuthorizeUrl(ctx.cfg.oauth.google.clientId, `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.google}`, state));
  }],
  ['GET', new RegExp(`^${CALLBACK_PATHS.google}$`), async (ctx) => {
    if (!ctx.cfg.oauthEnabled.google) return ctx.notFound();
    const { code, state } = ctx.query;
    ctx.clearCookie('bw_oauth_state'); /* loopnight16: state is single-use, do not leave it replayable for its 10m TTL */
    const next = safeNextUrl(ctx, ctx.cookies.bw_oauth_next); ctx.clearCookie('bw_oauth_next'); /* loopnight101 */
    const nq = nextQuery(next);
    if (!code || !state || state !== ctx.cookies.bw_oauth_state) return ctx.redirect(`/?error=state${nq}`);
    const tokRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: ctx.cfg.oauth.google.clientId, client_secret: ctx.cfg.oauth.google.clientSecret, code, redirect_uri: `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.google}`, grant_type: 'authorization_code' }),
      redirect: 'error', /* loopnight36: client_secret in body */
      signal: AbortSignal.timeout(10000),
    }).then(r => r.json()).catch(() => null);
    if (!tokRes?.access_token) return ctx.redirect(`/?error=bad${nq}`);
    const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokRes.access_token}` }, signal: AbortSignal.timeout(10000) }).then(r => r.json()).catch(() => null);
    if (!info?.sub) return ctx.redirect(`/?error=bad${nq}`);
    const user = findOrCreateIdentityUser(ctx.db, 'google', info.sub, info.email || '', info.name || '');
    seedBotSoon(ctx, user.id);
    await startSession(ctx, user.id);
    return next ? ctx.redirect(next) : afterSignIn(ctx); /* loopnight101 */
  }],

  // —— Telegram OIDC (F-2, T-72 group 4; authorization code + PKCE + state stored in DB + JWKS verification of id_token) ——
  // Start: state and code_verifier are stored in pending_flows (kind=tg_oidc); the pending token is double-bound via the
  // bw_pending temporary cookie and the callback — the callback must match both the pending in the cookie and
  // the state in the query; missing either means rejection. The callback address is pinned to the auth domain
  // (pinnedAuthOrigin — the international auth subdomain, T-116 batch 4), character-for-character identical
  // to the Redirect URI registered in BotFather's "Login Widget (OIDC)".
  ['GET', /^\/auth\/telegram$/, (ctx) => {
    if (!ctx.cfg.oauthEnabled.telegram) return ctx.notFound(); /* pwfix1: CN gate removed */
    const state = newState();
    const verifier = newPkceVerifier();
    const token = createPending(ctx.db, { kind: 'tg_oidc', email: '', payload: { state, verifier, next: safeNextUrl(ctx, ctx.query.next) }, ttlMs: 10 * 60 * 1000 }); /* loopnight101 */
    ctx.setTempCookie('bw_pending', token);
    return ctx.redirect(telegramOidcAuthorizeUrl({
      clientId: ctx.cfg.oauth.telegram.clientId,
      redirectUri: `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.telegram}`,
      state, codeChallenge: pkceChallenge(verifier),
    }));
  }],
  ['GET', new RegExp(`^${CALLBACK_PATHS.telegram}$`), async (ctx) => {
    if (!ctx.cfg.oauthEnabled.telegram) return ctx.notFound();
    const { code, state } = ctx.query;
    const pending = getPending(ctx.db, ctx.cookies.bw_pending, 'tg_oidc');
    const next = safeNextUrl(ctx, pending?.payloadObj?.next); const nq = nextQuery(next); /* loopnight101 */
    if (!code || !state || !pending || pending.payloadObj.state !== state) return ctx.redirect(`/?error=state${nq}`);
    dropPending(ctx.db, pending.token);
    const tok = await exchangeTelegramCode({
      clientId: ctx.cfg.oauth.telegram.clientId,
      clientSecret: ctx.cfg.oauth.telegram.clientSecret,
      code, redirectUri: `${pinnedAuthOrigin(ctx)}${CALLBACK_PATHS.telegram}`,
      codeVerifier: pending.payloadObj.verifier,
    });
    if (!tok?.id_token) return ctx.redirect(`/?error=bad${nq}`);
    const verdict = await verifyTelegramIdToken(tok.id_token, ctx.cfg.oauth.telegram.clientId);
    if (!verdict.ok) return ctx.redirect(`/?error=bad${nq}`);
    const user = findOrCreateIdentityUser(ctx.db, 'telegram', verdict.telegramId, verdict.username, verdict.displayName);
    seedBotSoon(ctx, user.id);
    await startSession(ctx, user.id);
    return next ? ctx.redirect(next) : afterSignIn(ctx); /* loopnight101 */
  }],
];
