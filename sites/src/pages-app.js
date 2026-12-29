// app. subdomain (T-32): TG Mini App shell page + bridge layer + bot backend (design source of truth:
// goals/agent/hidden_files/t159-tg-miniapp-design.md）。
// Topology iron rule: the framework on 8787 has no auth and listens only on localhost; all Mini App traffic passes this bridge — the bridge gates on the BotWork account
// session (ctx.user comes from the site-wide single session system) and only allows whitelisted paths; the approval surface is sanitized at the bridge layer
// (sanitizeInterrupt strips raw arguments + summarizeInterrupt produces plain-language summaries, items 51/53).
// The bot backend runs in the same process: the webhook hangs at /tg/hook/<random segment> (the segment value is stored in the HQ config telegramWebhookSecret;
// unconfigured = the endpoint 404s and sleeps); its token reads only the HQ config slot telegramBotToken (cfg.oauth.telegram) and stays asleep.
// WebApp initData verification is a different key: it uses the AI bot's token first (HQ slot tgAiBotToken -> cfg.tgBots.aiToken,
// the bot that actually opens this WebApp), falling back to the legacy slot — see webAppBotToken in tg-bridge.js (2026-11-20).
import { request as httpRequest } from 'node:http';
import { FW_BASE_URL } from './endpoints.js'; // decouple D1
import { timingSafeEqual } from 'node:crypto';
import { createSession, verifyPasswordAsync, hashPasswordAsync, maybeUpgradePasswordHash, DUMMY_PASSWORD_HASH, getSessionUser } from './auth.js'; /* pwfix1 */
import { issueCode, verifyCode, voidIssuedCode, createPending, getPending, dropPending } from './codes.js';
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */
import { sendCodeMail } from './mailer.js';
import { issueChallenge, verifyChallenge, challengeFromForm } from './human.js';
import { csrfToken, csrfValid } from './csrf.js';
import { esc } from './chrome.js';
import { ASSET_V } from './chrome.js';
import { pick, LANGS, LANG_META, htmlLang, langDir } from './i18n.js';
import {
  TG_DEVICE, verifyWebAppInitData, signTgTicket, verifyTgTicket, fwCall, avatarForName,
  summarizeInterrupt, sanitizeInterrupt, getTgPrefs, setTgPrefs, unbindTelegram,
  tgApi, botConfigured, webAppBotToken, bindBotConfigured, linkIdentityRow, mapTgLang, fmtDur,
} from './tg-bridge.js';
import { bindDirectToGateway, unbindByUid, gatewayDeliveries, gatewayDeliveryDownload } from './tg-gateway.js';
import { signHostedTicket, workspaceStoredBytesTotal, workspaceUserQuotaBytes, workspaceWouldReuse, createStreamScrubber, seedHostedBot, safeUploadName133, safeUploadType133 } from './hosted.js'; /* loopcont11 header hygiene mirror */
import { sanitizeSummary, sanitizeStatePayload } from './run-failure.js';
import { billingState, siteSubject } from './billing.js';
import { userApiCred } from './user-api.js'; // hosted-stop1
import { deductionBudgetFor } from './deduction-budget.js';
import { signDownloadToken, verifyDownloadToken, recordDownloadLink, revokeDownloadLink, checkDownloadLinkRow, validDownloadPath11 } from './download-links.js'; /* loopcont11 */
import { listProducts, productCopy, freshStock } from './shop.js';
import { createCartCheckout, payCartWithBalance, payCartWithCard, payCartWithCrypto } from './store-chat.js'; /* loopcont3 */
import { nowPaymentsEnabled } from './nowpayments.js'; /* loopcont3 */
import { capMap } from './client-ip.js';
import { cleanDisplayName } from './name-clean.js';
import { safeContentType, pureDownloadHeaders } from './http-headers.js'; /* loopcont30 */

/* loopnight43: emailOk shared from ident-norm */
const BOT_NAME = 'Bot Work';

// Bind-surface rate limiting (same policy as the site-wide sign-in surface: 10 failures from the same IP within 10 minutes means a brief rejection)
const bindAttempts = new Map();
function bindRateLimited(ip) {
  const rec = bindAttempts.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > 10 * 60 * 1000) { bindAttempts.delete(ip); return false; }
  return rec.count >= 10;
}
function noteBindAttempt(ip, failed) {
  if (!failed) { bindAttempts.delete(ip); return; }
  const rec = bindAttempts.get(ip) || { first: Date.now(), count: 0 };
  rec.count += 1; bindAttempts.delete(ip); bindAttempts.set(ip, rec);
  capMap(bindAttempts, 10000, (r) => Date.now() - r.first > 10 * 60 * 1000); // loopnight14: IP-keyed, was unbounded
}

// The bind form's in-house human-verification field (T-45, the same gate as the auth site, src/human.js): the challenge is issued when the shell renders,
// and the one-time token is submitted with the form; after a failed submission the frontend fetches a fresh challenge via GET /api/human/challenge (refreshHuman).
// [Final] The Turnstile widget formerly embedded here has been deleted — pages must never embed the widget again; the reasons are in the config.js note.
function bindHumanField(ctx, dict) {
  const ch = issueChallenge(ctx.db, ctx.cfg, ctx.ip);
  if (!ch) return '';
  return `<div class="field"><label>${esc(dict.bindHumanT)}</label>
        <p class="mut small" style="margin:0 0 6px"><strong class="mono human-q" data-a="${ch.a}" data-op="${ch.op}" data-b="${ch.b}">${esc(ch.text)} = ?</strong></p>
        <input name="human_answer" inputmode="numeric" autocomplete="off">
        <input type="hidden" name="human_token" value="${ch.token}">
        <input type="text" name="human_hp" value="" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0"></div>`;
}
const bindHumanOk = (ctx) => verifyChallenge(ctx.db, ctx.cfg, { ...challengeFromForm(ctx.form), ip: ctx.ip });

// ---------- Shell page ----------
// Mini App dedicated shell (not the site-wide chrome). Navigation is a
// single-track drawer (2026-11-15 定版: no bottom tab bar anywhere,
// Mini App included — the header carries a menu button with the
// pending-approvals badge, the drawer lists all six destinations).
// The dictionary and links are injected as JSON; all rendering happens in public/miniapp.js; the server side carries zero fake body data.
function miniappShell(ctx) {
  const dict = pick('miniapp', ctx.lang);
  const boot = {
    dict, lang: ctx.lang, csrf: ctx.csrfToken || '',
    langs: LANGS.map(l => ({ code: l, name: LANG_META[l].name })),
    links: { chat: ctx.links.chat, auth: ctx.links.auth, help: ctx.links.help, app: ctx.selfOrigin },
  };
  const json = JSON.stringify(boot).replace(/</g, '\\u003c');
  const dir = langDir(ctx.lang);
  return `<!DOCTYPE html>
<html lang="${htmlLang(ctx.lang)}"${dir === 'rtl' ? ' dir="rtl"' : ''} data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="theme-color" id="bw-tc" content="#F3F3F3">
<title>Bot Work</title>
<link rel="manifest" href="/pwa.webmanifest">
<link rel="apple-touch-icon" href="/icon-180-v2.png">
<link rel="icon" type="image/jpeg" href="/logo.jpg">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192-v2.png">
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script>try{var t=localStorage.getItem('bw-theme');if(t!=='light'&&t!=='dark'){var tg82=window.Telegram&&window.Telegram.WebApp;t=(tg82&&(tg82.colorScheme==='dark'||tg82.colorScheme==='light'))?tg82.colorScheme:((window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light');}document.documentElement.dataset.theme=t;var tc82=document.getElementById('bw-tc');if(tc82)tc82.setAttribute('content',t==='dark'?'#141414':'#F3F3F3');}catch(e){}</script>
<style>
:root{color-scheme:light;--bg:#F3F3F3;--card:#FFFFFF;--ink:#1A1A1A;--mut:#656565;--line:#DCDCDC;--accent:#1C1C1C;--accent-d:#3F3F3F;--accent-ink:#FFFFFF;--ok:#0FA87A;--bad:#D93B2B;--warn:#E8A33D;--soft:#E6E6E6}
[data-theme="dark"]{color-scheme:dark;--bg:#141414;--card:#1E1E1E;--ink:#F0F0F0;--mut:#9A9A9A;--line:#323232;--accent:#EFEFEF;--accent-d:#C9C9C9;--accent-ink:#101010;--soft:#252525}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%} /* loopnight83 */
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif}
a{color:var(--accent-d)}
button{font:inherit;cursor:pointer}
.mw-head{display:flex;align-items:center;gap:12px;padding:14px 16px 8px}
.mw-avatar{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:19px;flex:none}
.mw-head h1{font-size:19px;margin:0}
.mw-head .tag{color:var(--mut);font-size:12.5px;margin:0}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block;margin-inline-end:6px;background:var(--mut)}
.dot.on{background:var(--ok)}.dot.off{background:var(--bad)}
main{padding:6px 14px 20px;max-width:640px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px;margin:12px 0}
.card h2{margin:0 0 8px;font-size:15.5px}
.mut{color:var(--mut)}.small{font-size:13px}.tiny{font-size:12px}
.btn{display:inline-block;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:8px 16px;font-weight:600;text-decoration:none;transition:transform .12s ease}
.btn:active{transform:translateY(1px)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn.danger{color:var(--bad);border-color:var(--bad)}
.btn:disabled{opacity:.45;cursor:default}
.btnrow{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.stats{display:flex;gap:10px}
.stats .card{flex:1;text-align:center;margin:6px 0}
.stats b{font-size:22px;display:block}
.chip{display:inline-block;background:var(--soft);border-radius:999px;padding:2px 10px;font-size:12px;margin:2px 2px 2px 0}
.row{display:flex;align-items:center;gap:10px;padding:11px 2px;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:none}
.row .grow{flex:1;min-width:0}
.ellipsis{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.field{margin:10px 0}.field label{display:block;font-size:13px;color:var(--mut);margin-bottom:5px}
.field input,.field textarea{width:100%;background:var(--card);border:1px solid var(--line);border-radius:12px;color:var(--ink);font:inherit;font-size:16px;padding:11px 13px;outline:none}
.field input:focus,.field textarea:focus{border-color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.submit{width:100%;background:var(--accent);color:var(--accent-ink);border:none;border-radius:999px;padding:12px;font-weight:700;margin-top:8px;transition:transform .12s ease}
.submit:active{transform:translateY(1px)}
.submit:disabled{opacity:.45}
.alert{border-radius:12px;padding:10px 13px;font-size:13.5px;margin:10px 0}
.alert.err{background:#FDECEA;color:#8F1D12}
.alert.ok{background:#E5F6F0;color:#0B6B4F}
[data-theme="dark"] .alert.err{background:#3B1712;color:#F2B8AE}
[data-theme="dark"] .alert.ok{background:#12332A;color:#9FE3CC}
.seg{display:flex;background:var(--soft);border-radius:999px;padding:3px;gap:3px}
.seg button{flex:1;border:none;background:transparent;border-radius:999px;padding:7px 4px;color:var(--mut);font-weight:600;transition:background .15s ease,color .15s ease}
.seg button:active{background-color:var(--card);color:var(--ink)}
.seg button.on{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.14)}
.mw-navbtn{position:relative;width:40px;height:40px;flex:none;border:1px solid var(--line);background:var(--card);border-radius:12px;color:var(--ink);display:flex;align-items:center;justify-content:center;padding:0}
.mw-navbtn:active{transform:scale(.96)}
.mw-navbtn .badge{position:absolute;top:-5px;inset-inline-end:-5px}
.mw-scrim{position:fixed;inset:0;background:rgba(12,9,6,.44);z-index:40;opacity:0;transition:opacity .28s var(--ease-slide)}
.mw-scrim.show{opacity:1}
.mw-drawer{position:fixed;top:0;bottom:0;inset-inline-start:0;width:min(300px,84vw);background:var(--card);z-index:41;transform:translateX(-106%);transition:transform var(--dur-3) var(--ease-slide);display:flex;flex-direction:column;padding:14px 12px calc(12px + env(safe-area-inset-bottom));box-shadow:0 0 44px rgba(0,0,0,.25);overflow-y:auto}
[dir="rtl"] .mw-drawer{transform:translateX(106%)}
.mw-drawer.open{transform:translateX(0)}
.mw-drawer-head{display:flex;align-items:center;gap:10px;padding:2px 4px 12px}
.mw-nav{display:flex;flex-direction:column;gap:4px}
.mw-nav button{display:flex;align-items:center;gap:10px;width:100%;text-align:start;background:none;border:none;color:var(--ink);font:inherit;font-weight:600;font-size:15px;padding:12px;border-radius:12px}
.mw-nav button.on{background:var(--soft);color:var(--accent-d)}
.mw-nav button:active{background:var(--soft);transform:scale(.99)}
.mw-nav .badge{margin-inline-start:auto}
.mw-navbtn:focus-visible,.mw-nav button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.mw-codewrap{position:relative}
.mw-cells{display:flex;gap:8px}
.mw-cell{flex:1;max-width:52px;height:56px;border:1.5px solid var(--line);border-radius:13px;background:var(--card);display:flex;align-items:center;justify-content:center;font-size:23px;font-weight:800;color:var(--ink)}
.mw-cell.cur{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.mw-cell.pop{animation:mwPop .18s var(--ease-slide)}
@keyframes mwPop{0%{transform:scale(.82)}100%{transform:scale(1)}}
.mw-codewrap.err .mw-cells{animation:mwShake .4s}
@keyframes mwShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
.mw-code-real{position:absolute;inset:0;width:100%;height:100%;opacity:0;border:0;background:none;color:transparent;caret-color:transparent;font-size:16px}
.badge{background:var(--bad);color:#fff;border-radius:999px;font-size:10.5px;min-width:18px;height:18px;line-height:18px;padding:0 5px;text-align:center;display:inline-block}
.msg{border-radius:14px;padding:9px 12px;margin:7px 0;max-width:92%;white-space:pre-wrap;word-break:break-word;font-size:14.5px}
.msg.me{background:var(--accent);color:var(--accent-ink);margin-inline-start:auto}
.msg.bot{background:var(--card);border:1px solid var(--line)}
.tool{font-size:12.5px;color:var(--mut);border-inline-start:3px solid var(--line);padding:3px 9px;margin:5px 0}
.switch{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)}
.switch:last-child{border-bottom:none}
.sw{width:46px;height:27px;border-radius:999px;background:var(--line);border:none;position:relative;flex:none;transition:transform .12s ease}
.sw:active{transform:scale(.94)}
.sw::after{content:"";position:absolute;top:3px;inset-inline-start:3px;width:21px;height:21px;border-radius:50%;background:#fff;transition:left .15s}
.sw.on{background:var(--ok)}
.sw.on::after{inset-inline-start:22px}
.count{font-weight:700;color:var(--accent-d)}
details.toolbox{margin:8px 0}
.shot{width:100%;border-radius:12px;border:1px solid var(--line)}
.boot{padding:70px 20px;text-align:center;color:var(--mut)}
/* loopnight106: print / PDF parity (dark theme printed white-on-white,
   drawer/scrim repeated, own bubbles vanished without background graphics) */
@media print{@page{margin:14mm}:root,[data-theme="dark"]{color-scheme:light;--bg:#FFFFFF;--card:#FFFFFF;--ink:#1A1A1A;--mut:#565656;--line:#DCDCDC;--accent:#1C1C1C;--accent-d:#3F3F3F;--accent-ink:#FFFFFF;--soft:#E6E6E6}body{background:#FFFFFF;color:#1A1A1A}*,*::before,*::after{animation:none!important;transition:none!important;box-shadow:none!important}.mw-drawer,.mw-scrim,.mw-navbtn,.seg,.submit,.btnrow,#boot{display:none!important}main{max-width:none}.card,.msg{break-inside:avoid}.msg.me{background:#FFFFFF;color:#1A1A1A;border:1px solid #A0A0A0}.badge,.sw.on{-webkit-print-color-adjust:exact;print-color-adjust:exact}input[type="password"]{color:transparent!important}img{max-width:100%;height:auto}}
</style>
</head>
<body>
<div id="boot" class="boot">${esc(dict.loading)}</div>

<section id="bindView" hidden>
  <div class="mw-head"><div class="mw-avatar" id="bindAvatar">B</div><div><h1>${esc(dict.bindT)}</h1><p class="tag">${esc(dict.bindSub)}</p></div></div>
  <main>
    <div class="card">
      <form id="bindLoginForm">
        <div class="field"><label>${esc(dict.bindEmailPh)}</label><input autocapitalize="off" spellcheck="false" name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label>${esc(dict.bindPwPh)}</label><input name="password" type="password" required autocomplete="current-password"></div>
        ${bindHumanField(ctx, dict)}
        <div class="alert err" id="bindLoginErr" hidden></div>
        <button class="submit" type="submit">${esc(dict.bindLoginBtn)}</button>
      </form>
      <p class="mut small" id="bindHaveNote">${esc(dict.bindHaveAcct)}</p>
    </div>
    <div class="card">
      <h2>${esc(dict.bindRegT)}</h2>
      <p class="mut small" id="bindNoNote">${esc(dict.bindNoAcct)}</p>
      <form id="bindRegForm">
        <div class="field"><label>${esc(dict.bindNamePh)}</label><input name="display_name" type="text" maxlength="40" autocomplete="nickname"></div>
        <div class="field"><label>${esc(dict.bindEmailPh)}</label><input autocapitalize="off" spellcheck="false" name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label>${esc(dict.bindPwPh)}</label><input name="password" type="password" required autocomplete="new-password"></div>
        ${bindHumanField(ctx, dict)}
        <div class="alert err" id="bindRegErr" hidden></div>
        <div class="alert ok" id="bindRegDev" hidden></div>
        <button class="submit" type="submit">${esc(dict.bindRegBtn)}</button>
      </form>
      <form id="bindVerifyForm" hidden>
        <div class="field"><label>${esc(dict.bindCodePh)}</label><input autocapitalize="off" spellcheck="false" name="code" inputmode="numeric" required maxlength="12" autocomplete="one-time-code"></div>
        <div class="alert err" id="bindVerifyErr" hidden></div>
        <button class="submit" type="submit">${esc(dict.bindVerifyBtn)}</button>
      </form>
    </div>
  </main>
</section>

<div id="app" hidden>
  <div class="mw-head">
    <button type="button" class="mw-navbtn" id="navBtn" aria-label="${esc(dict.navMenu)}" aria-expanded="false" aria-controls="navDrawer">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <span class="badge" id="apprBadge" hidden>0</span>
    </button>
    <div class="mw-avatar" id="headAvatar">B</div>
    <div class="grow" style="flex:1;min-width:0">
      <h1>Bot Work</h1>
      <p class="tag ellipsis" id="headSub"></p>
    </div>
    <span class="small mut" id="healthLine"></span>
  </div>
  <main id="mainView"></main>
  <div class="mw-scrim" id="navScrim" hidden></div>
  <aside class="mw-drawer" id="navDrawer" aria-hidden="true" inert aria-label="${esc(dict.navMenu)}">
    <div class="mw-drawer-head">
      <div class="mw-avatar" id="drawerAvatar">B</div>
      <div class="grow" style="flex:1;min-width:0">
        <strong>Bot Work</strong>
        <p class="mut small ellipsis" id="drawerSub" style="margin:0"></p>
      </div>
      <button type="button" class="mw-navbtn" id="navClose" aria-label="${esc(dict.navMenu)}">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    </div>
    <nav class="mw-nav">
      <button type="button" data-tab="bot" class="on">${esc(dict.tabBot)}</button>
      <button type="button" data-tab="tasks">${esc(dict.tabTasks)}</button>
      <button type="button" data-tab="approvals">${esc(dict.tabApprovals)}<span class="badge" id="apprBadgeDrawer" hidden>0</span></button>
      <button type="button" data-tab="cards">${esc(dict.tabCards)}</button>
      <button type="button" data-tab="files">${esc(dict.tabFiles)}</button>
      <button type="button" data-tab="store">${esc(dict.tabStore)}</button>
      <button type="button" data-tab="mine">${esc(dict.tabMine)}</button>
    </nav>
  </aside>
</div>

<script>window.__BW = ${json};</script>
<script src="/paste-md.js?v=${ASSET_V}" defer></script>
<script src="/miniapp.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

// ---------- Session gate ----------
function needUser(ctx) {
  if (!ctx.user) { ctx.json(401, { error: 'login_required' }); return false; }
  return true;
}

// ---------- Ticket exchange / binding ----------
async function tgAuth(ctx) {
  const token = webAppBotToken(ctx.cfg);
  if (!token) return ctx.json(503, { error: 'bot_not_configured' });
  /* loop287: this face takes only initData (the Mini App
     client POSTs exactly {initData} as JSON, CSRF-exempt
     because the signed initData is the credential, the
     injected _csrf riding as a transport field is
     tolerated like the sibling faces, and no other client
     in the tree sends this face more; loop190 guarded a
     stated garbage initData itself and loop225 the
     /tg/unbind sibling, but not other stated fields
     here), yet any other stated field was swallowed and
     sign-in really landed behind {ok:true,bound:true} --
     JSON keep:false/"0"/0/null/["yes"]/{}/true, a stated
     cancel=/silent=/notify=/mode=off/confirm=false, a
     body userId naming another account, a stated email=/
     password=/code= (the bind siblings' fields) beside a
     valid signed initData issued a session cookie,
     rotated the TG-device session row, updated the
     identity username and wrote tg_prefs lang, the
     unbound arm issued the bw_tg_ticket bind-ticket
     cookie the same way, bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / _csrf[x] and form
     keep=0 / keep[]=0 did the same, and a lone stated
     field or one beside a garbage/blocked initData fell
     into the generic 401/403 verdict with no stated
     answer. A stated "do not sign in" issuing a session
     is this face's worst shape. Refuse whole (400
     badtgauthpage287 + errBadTgAuthPage287, no session,
     no ticket, no identity/prefs write) after the
     bot-configured gate and before the loop190 check and
     verification, so an unconfigured bot keeps its 503
     and leaks nothing and initData[ bracket keys keep
     their loop190 verdict; stated garbage initData
     (loop190), missing/empty/garbage-string/bad-hash
     initData (401), blocked account (403), a clean bound
     or unbound sign-in and a lone _csrf transport field
     are unchanged. The tg bind login/code/verify faces
     stay registered for later rounds. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form287 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form287).some((k287) => k287 !== 'initData'
      && k287 !== '_csrf' && !k287.startsWith('initData[')))
    return ctx.json(400, { error: 'badtgauthpage287',
      message: pick('miniapp', ctx.lang).errBadTgAuthPage287 });
  /* loop190: loop177/178 refused stated garbage on TG bind
     register/login, but the Mini App auth face still coerced
     it -- a stated initData [<valid signed initData>] was
     String()-folded and really issued a session (bound) or a
     bind ticket cookie (unbound) from a value never stated as
     text, an initData[]/initData[x] bracket key beside a valid
     initData was ignored and the session landed, and stated
     initData:123/true/null/{}/0 fell into the generic 401
     missing/missing_hash lines. Refuse whole (badtgauth190,
     no session, no ticket) after the bot-configured gate and
     before verification; valid form/JSON string initData,
     missing/empty/garbage-string/bad-hash initData (401),
     blocked account (403) and bot-not-configured (503) are
     unchanged. The Mini App always sends a string initData. */
  const form190 = ctx.form || {};
  if (Object.keys(form190).some((k190) => k190.startsWith('initData['))
      || (form190.initData !== undefined && typeof form190.initData !== 'string'))
    return ctx.json(400, { error: 'badtgauth190', message: pick('miniapp', ctx.lang).errBadTgAuth190 });
  const v = verifyWebAppInitData(String(ctx.form.initData || ''), token);
  if (!v.ok) return ctx.json(401, { error: v.reason });
  const link = ctx.db.prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_uid = ?").get(v.user.id);
  if (link) {
    const userRow = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(link.user_id);
    if (!userRow || userRow.status === 'blocked') return ctx.json(403, { error: 'account_blocked' });
    if (v.user.username) ctx.db.prepare("UPDATE identities SET username = ? WHERE provider = 'telegram' AND provider_uid = ?").run(v.user.username, v.user.id);
    const t = createSession(ctx.db, userRow.id, TG_DEVICE, ctx.ip);
    ctx.setSessionCookie(t);
    // 自愈同步：identities 已有绑定但网关绑定库缺行时（例如绑定当时桥
    // 不可达），借这次已验签的登录把绑定补写进网关库。不阻塞登录。
    bindDirectToGateway(ctx.cfg, userRow.id, v.user.id).catch(() => {});
    if (v.user.languageCode) setTgPrefs(ctx.db, userRow.id, { lang: mapTgLang(v.user.languageCode) });
    return ctx.json(200, { ok: true, bound: true, csrf: csrfToken(ctx.cfg, 'user', t), startParam: v.startParam || '', user: { id: userRow.id, name: userRow.display_name || '', email: userRow.email || '' } });
  }
  const ticket = signTgTicket(ctx.cfg, { tgId: v.user.id, username: v.user.username, lang: mapTgLang(v.user.languageCode) });
  ctx.setCookie('bw_tg_ticket', ticket, 1800);
  return ctx.json(200, { ok: true, bound: false, startParam: v.startParam || '' });
}

function ticketOf(ctx) {
  return verifyTgTicket(ctx.cfg, ctx.cookies.bw_tg_ticket || '');
}

function linkIdentity(ctx, userId, ticket) {
  return linkIdentityRow(ctx.db, userId, ticket.tgId, ticket.username || '');
}

// 绑定落库后同步网关共享绑定库（机器人认的是那本账）。网关明确冲突
// （409）→ 回滚刚写的 identities 行并把冲突报给用户，不许两边各绑一半；
// 桥关/不可达（null）→ 保留本地绑定，日后 app 登录时 tgAuth 自愈补写。
async function syncBindToGateway(ctx, userId, ticket) {
  let r = null;
  try { r = await bindDirectToGateway(ctx.cfg, userId, ticket.tgId); } catch { r = null; }
  if (r && r.error) {
    unbindTelegram(ctx.db, userId);
    return r.error;
  }
  return '';
}

function finishBind(ctx, userRow, ticket) {
  const t = createSession(ctx.db, userRow.id, TG_DEVICE, ctx.ip);
  ctx.setSessionCookie(t);
  ctx.clearCookie('bw_tg_ticket');
  if (ticket.lang) setTgPrefs(ctx.db, userRow.id, { lang: ticket.lang });
  return ctx.json(200, { ok: true, bound: true, csrf: csrfToken(ctx.cfg, 'user', t), user: { id: userRow.id, name: userRow.display_name || '', email: userRow.email || '' } });
}

async function tgBindLogin(ctx) {
  const d = pick('miniapp', ctx.lang);
  if (bindRateLimited(ctx.ip)) return ctx.json(429, { error: 'rate', message: d.bindErrGeneric });
  const ticket = ticketOf(ctx);
  if (!ticket) return ctx.json(401, { error: 'no_ticket' });
  /* loop288: this face takes only email/password plus,
     when rendered, the in-house human fields
     (human_answer/human_token/human_hp) and the injected
     _csrf riding as a transport field (the Mini App bind
     form POSTs exactly those as JSON via formObj -- no
     Turnstile widget on this form and this handler never
     reads cf-turnstile-response, so that field is
     stated-unknown here too -- and no other client in the
     tree sends this face more; loop178 guarded stated
     garbage on email/password themselves and loop287 the
     /tg/auth sibling, but not other stated fields here),
     yet any other stated field was swallowed and the
     Telegram account really linked behind
     {ok:true,bound:true} -- JSON keep:false/"0"/0/null/
     ["yes"]/{}/true, a stated cancel=/silent=/notify=/
     mode=off/confirm=false/bind=false, a body userId
     naming another account, a stated code=/display_name=/
     initData= (sibling-face fields) or a garbage key
     beside valid credentials linked the identity, issued
     a session cookie, cleared the bind ticket and wrote
     tg_prefs lang, bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / human_token[x]=... /
     _csrf[x]=... and form keep=0 / keep[]=0 did the
     same, and a lone stated field or one beside wrong/
     missing/blocked credentials fell into the generic
     401 bad / 403 blocked verdict (burning the human
     challenge and the per-IP bind rate bucket on the way)
     with no stated answer. A stated "do not bind"
     linking the account is this face's worst shape.
     Refuse whole (400 badtgbindloginpage288 +
     errBadTgBindLoginPage288, no link, no session, no
     prefs write, ticket kept, human challenge and rate
     bucket unburned) after the rate/ticket gates and
     before the loop178 check, human gate and credential
     check, so a rate-limited or ticketless request keeps
     its 429/401 and leaks nothing and email[/password[
     bracket keys keep their loop178 verdict; stated
     garbage email/password (loop178), missing/wrong
     credentials (401 bad), blocked account (403), a
     clean bind (JSON or form, human fields, a lone _csrf
     transport field) are unchanged. The tg bind
     code/verify faces stay registered for later rounds.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form288 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form288).some((k288) => k288 !== 'email'
      && k288 !== 'password'
      && k288 !== 'human_answer' && k288 !== 'human_token'
      && k288 !== 'human_hp'
      && k288 !== '_csrf'
      && !k288.startsWith('email[')
      && !k288.startsWith('password[')))
    return ctx.json(400, { error: 'badtgbindloginpage288',
      message: d.errBadTgBindLoginPage288 });
  /* loop178: loop177 refused stated garbage on TG bind-register
     and registered bind-login as the same class -- a stated
     array email was folded by normalizeEmailInput and a stated
     array/number/{} password String()-folded ("[object
     Object]"), so with the matching credential the account
     really TG-linked and a session issued from values never
     stated as text; other stated garbage was swallowed as 401
     bad and burned the per-IP bind rate bucket and the human
     challenge; bracket keys (email[]=x etc.) beside valid
     values were ignored, the stated part dropped. Refuse whole
     (badbindlogin178, no link/session, no rate/human burn)
     before the human gate; missing/wrong string credentials
     (bad), blocked, rate and normal login-bind are unchanged.
     The form always sends strings. */
  if (Object.keys(ctx.form).some((k) => k.startsWith('email[') || k.startsWith('password['))
      || ['email', 'password'].some((f) => ctx.form[f] !== undefined && typeof ctx.form[f] !== 'string'))
    return ctx.json(400, { error: 'badbindlogin178', message: d.bindErrBadLogin178 });
  // Human same-gate (T-45): pass the in-house check first; failures count into the same bucket as password failures (noteBindAttempt).
  const hv = bindHumanOk(ctx);
  if (!hv.ok) { noteBindAttempt(ctx.ip, true); return ctx.json(400, { error: 'human', message: d.bindErrHuman }); }
  const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
  const pw = String(ctx.form.password || '');
  const u = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  const pwOk = await verifyPasswordAsync(pw, u?.password_hash || DUMMY_PASSWORD_HASH); /* loopnight16: async + no timing leak */
  if (!u || !pwOk) { noteBindAttempt(ctx.ip, true); return ctx.json(401, { error: 'bad', message: d.bindErrBad }); }
  if (u.status === 'blocked') return ctx.json(403, { error: 'blocked', message: d.bindErrBad });
  await maybeUpgradePasswordHash(ctx.db, u.id, pw, u.password_hash); /* pwfix1 */
  noteBindAttempt(ctx.ip, false);
  const err = linkIdentity(ctx, u.id, ticket);
  if (err) return ctx.json(409, { error: err, message: d.bindErrGeneric });
  const gerr = await syncBindToGateway(ctx, u.id, ticket);
  if (gerr) return ctx.json(409, { error: gerr, message: d.bindErrGeneric });
  return finishBind(ctx, u, ticket);
}

async function tgBindCode(ctx) {
  const d = pick('miniapp', ctx.lang);
  const ticket = ticketOf(ctx);
  if (!ticket) return ctx.json(401, { error: 'no_ticket' });
  /* loop289: this face takes only display_name/email/
     password plus, when rendered, the in-house human
     fields (human_answer/human_token/human_hp) and the
     injected _csrf riding as a transport field (the Mini
     App bind-register form POSTs exactly those as JSON
     via formObj -- no Turnstile widget on this form and
     this handler never reads cf-turnstile-response, so
     that field is stated-unknown here too -- and no other
     client in the tree sends this face more; loop177
     guarded stated garbage on display_name/email/password
     themselves and loop288 the /tg/bind/login sibling, but
     not other stated fields here), yet any other stated
     field was swallowed and a register code really
     dispatched behind {ok:true} -- JSON keep:false/"0"/0/
     null/["yes"]/{}/true, a stated cancel=/silent=/
     notify=/mode=off/confirm=false/register=false, a body
     userId naming another account, a stated code=/
     initData= (sibling-face fields)/
     cf-turnstile-response= or a garbage key beside valid
     register fields issued the code (email_codes +
     code_send_log rows, burning the 60s resend cooldown
     and daily caps), parked the tg_register pending flow
     (pending_flows, password hash + TG id) and set the
     bw_pending cookie, bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / human_token[x]=... /
     _csrf[x]=... and form keep=0 / keep[]=0 did the same,
     and a lone stated field or one beside invalid/short/
     existing fields fell into the generic email/pw/exists
     verdict (burning the human challenge on the way when
     the fields were otherwise valid) with no stated
     answer. A stated "do not register / do not send"
     dispatching the code and parking the pending account
     is this face's worst shape. Refuse whole (400
     badtgbindcodepage289 + errBadTgBindCodePage289, no
     code issued, no pending row, no bw_pending cookie,
     human challenge and code quotas unburned) after the
     ticket gate and before the loop177 check, field
     gates, human gate and code issue, so a ticketless
     request keeps its 401 and leaks nothing and
     display_name[/email[/password[ bracket keys keep
     their loop177 verdict; stated garbage
     display_name/email/password (loop177), the
     name_too_long/email/pw/exists/human verdicts, code
     cooldown 429 and a clean dispatch (JSON or form,
     human fields, a lone _csrf transport field) are
     unchanged. The tg bind verify face stays registered
     for a later round. Non-object/malformed JSON bodies
     are folded to {} by readBody in server.js (outside
     this tree) and stay indistinguishable from empty. */
  const form289 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form289).some((k289) => k289 !== 'display_name'
      && k289 !== 'email' && k289 !== 'password'
      && k289 !== 'human_answer' && k289 !== 'human_token'
      && k289 !== 'human_hp'
      && k289 !== '_csrf'
      && !k289.startsWith('display_name[')
      && !k289.startsWith('email[')
      && !k289.startsWith('password[')))
    return ctx.json(400, { error: 'badtgbindcodepage289',
      message: d.errBadTgBindCodePage289 });
  /* loop177: loop174-176 refused stated garbage on the
     register/forgot faces, but TG bind-register still coerced
     it -- a stated array email was folded by normalizeEmailInput
     and a code really dispatched to an address never stated as
     text; a stated array/number/{} password was String()-folded
     ("[object Object]" passes the >=10 gate) and hashed as the
     new account's password; a stated non-string display_name
     was swallowed to '' by cleanDisplayName and the code
     dispatched under no name; bracket keys (email[]=x etc.)
     beside valid values were ignored, the stated part dropped.
     Refuse whole (badbindreg177, nothing dispatched, no
     pending/code row); missing/invalid string fields, the
     loop160 name_too_long gate and normal dispatch are
     unchanged. The form always sends strings. Bind-login is
     the same class, registered for a later round. */
  if (Object.keys(ctx.form).some((k) => k.startsWith('display_name[') || k.startsWith('email[') || k.startsWith('password['))
      || ['display_name', 'email', 'password'].some((f) => ctx.form[f] !== undefined && typeof ctx.form[f] !== 'string'))
    return ctx.json(400, { error: 'badbindreg177', message: d.bindErrBadReg177 });
  const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
  const pw = String(ctx.form.password || '');
  const name = cleanDisplayName(ctx.form.display_name, 40);
  /* loop160: bind-register form states maxlength=40; a stated
     longer name was truncated into the pending payload and bound
     under a name never confirmed. Reject before any code issue. */
  if (Array.from(cleanDisplayName(ctx.form.display_name, 41)).length > 40) return ctx.json(400, { error: 'name_too_long', message: d.bindErrNameTooLong160 });
  if (!emailOk(email)) return ctx.json(400, { error: 'email', message: d.bindErrEmail });
  if (pw.length < 10 || pw.length > 512) return ctx.json(400, { error: 'pw', message: d.bindErrPw });
  if (ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return ctx.json(409, { error: 'exists', message: d.bindErrExists });
  const hv = bindHumanOk(ctx);
  if (!hv.ok) return ctx.json(400, { error: 'human', message: d.bindErrHuman });
  const issued = issueCode(ctx.db, ctx.cfg, { email, purpose: 'register', ip: ctx.ip });
  if (!issued.ok) return ctx.json(429, { error: issued.error, message: d.bindErrGeneric });
  const payload = { pwHash: await hashPasswordAsync(pw), name, tg: String(ticket.tgId) };
  const mailWillFail = !ctx.cfg.resendApiKey;
  if (mailWillFail && ctx.cfg.mode !== 'production') payload.devCode = issued.code;
  const pendingToken = createPending(ctx.db, { kind: 'tg_register', email, payload });
  ctx.setTempCookie('bw_pending', pendingToken);
  const mail = await sendCodeMail(ctx.cfg, { to: email, code: issued.code, purpose: 'register' });
  /* loopcont1: same honesty as dispatchCode — any production send
     failure is a 503, never a fake ok; void the unsent code and
     drop the pending flow so the retry is immediate. */
  if (!mail.ok && ctx.cfg.mode === 'production') {
    dropPending(ctx.db, pendingToken);
    voidIssuedCode(ctx.db, ctx.cfg, { email, purpose: 'register', code: issued.code, ip: ctx.ip });
    return ctx.json(503, { error: mail.reason === 'mail_not_configured' ? 'mailcfg' : 'mailfail', message: d.bindErrMailcfg });
  }
  return ctx.json(200, { ok: true, ...(payload.devCode ? { devCode: payload.devCode } : {}) });
}

async function tgBindVerify(ctx) {
  const d = pick('miniapp', ctx.lang);
  const ticket = ticketOf(ctx);
  if (!ticket) return ctx.json(401, { error: 'no_ticket' });
  /* loop290: this face takes only code plus the injected
     _csrf riding as a transport field (the Mini App verify
     form POSTs exactly {code} as JSON via formObj -- no
     human/Turnstile widget on this form and this handler
     never reads human fields or cf-turnstile-response, so those
     fields are stated-unknown here too -- and no other
     client in the tree sends this face more; loop177
     guarded stated garbage on code itself and loop289 the
     /tg/bind/code sibling, but not other stated fields
     here), yet any other stated field was swallowed and
     the account really created and Telegram really linked
     behind {ok:true,bound:true} -- JSON keep:false/"0"/0/
     null/["yes"]/{}/true, a stated cancel=/silent=/
     notify=/mode=off/confirm=false/register=false/
     bind=false, a body userId naming another account, a
     stated email=/password=/display_name=/initData=
     (sibling-face fields)/human_answer=/
     cf-turnstile-response= or a garbage key beside the
     valid code consumed the code, inserted the users row,
     dropped the pending flow, linked the identity, issued
     a session cookie, cleared the bind ticket and wrote
     tg_prefs lang, bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / _csrf[x]=... and form
     keep=0 / keep[]=0 did the same, and a lone stated
     field or one beside a wrong/missing/non-string code
     or a missing pending flow fell into the generic
     nocode/badcode verdict (burning one of the five verify
     attempts when a pending flow was parked) with no
     stated answer. A stated "do not create / do not bind"
     creating the account and linking Telegram is this
     face's worst shape. Refuse whole (400
     badtgbindverifypage290 + errBadTgBindVerifyPage290,
     no account, no link, no session, code unconsumed,
     pending and ticket kept, no verify attempt burned)
     after the ticket gate and before the pending gate,
     loop177 check and code verification, so a ticketless
     request keeps its 401 and leaks nothing and code[
     bracket keys keep their loop177 verdict; stated
     garbage code (loop177), the nocode/badcode/exists
     verdicts and a clean verify (JSON or form, a lone
     _csrf transport field) are unchanged. The tg bind
     faces are now all guarded; the agent/four faces,
     ai/chat and wallet points-buy/subscribe stay
     registered for later rounds. Non-object/malformed
     JSON bodies are folded to {} by readBody in server.js
     (outside this tree) and stay indistinguishable from
     empty. */
  const form290 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form290).some((k290) => k290 !== 'code'
      && k290 !== '_csrf'
      && !k290.startsWith('code[')))
    return ctx.json(400, { error: 'badtgbindverifypage290',
      message: d.errBadTgBindVerifyPage290 });
  const pending = getPending(ctx.db, ctx.cookies.bw_pending, 'tg_register');
  if (!pending || String(pending.payloadObj.tg || '') !== String(ticket.tgId)) return ctx.json(400, { error: 'nocode', message: d.bindErrCode });
  /* loop177: same class on the bind-register verify step -- a
     stated numeric/array code was folded by normalizeCodeInput
     (inside verifyCode) and the account really created and
     TG-linked from a code never stated as text; stated
     null/{}/true/false/0 code or a lone code[] bracket key was
     swallowed as badcode AND burned one of the five verify
     attempts, and code[] beside a valid code was ignored
     (account created, stated part dropped). Refuse whole
     (badbindreg177, no account/link, no attempt burned, code
     unconsumed, pending kept); wrong/missing string code
     (badcode, attempt counted), spaced/fullwidth string code
     and normal verify are unchanged. */
  if (Object.keys(ctx.form).some((k) => k.startsWith('code['))
      || (ctx.form.code !== undefined && typeof ctx.form.code !== 'string'))
    return ctx.json(400, { error: 'badbindreg177', message: d.bindErrBadReg177 });
  const v = verifyCode(ctx.db, ctx.cfg, { email: pending.email, purpose: 'register', code: ctx.form.code });
  if (!v.ok) return ctx.json(400, { error: v.error, message: d.bindErrCode });
  if (ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email)) { dropPending(ctx.db, pending.token); return ctx.json(409, { error: 'exists', message: d.bindErrExists }); }
  const info = ctx.db.prepare('INSERT INTO users (email, password_hash, display_name, created_at) VALUES (?,?,?,?)')
    .run(pending.email, pending.payloadObj.pwHash || null, pending.payloadObj.name || '', Date.now());
  dropPending(ctx.db, pending.token);
  seedHostedBot(ctx.db, ctx.cfg, Number(info.lastInsertRowid)).catch(() => {}); // first-bot seed, never blocks bind
  const userRow = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  const err = linkIdentity(ctx, userRow.id, ticket);
  if (err) return ctx.json(409, { error: err, message: d.bindErrGeneric });
  const gerr = await syncBindToGateway(ctx, userRow.id, ticket); /* liveturn1 audit: was userRow object — register-bind dead end */
  if (gerr) return ctx.json(409, { error: gerr, message: d.bindErrGeneric });
  return finishBind(ctx, userRow, ticket);
}

async function tgUnbind(ctx) {
  if (!needUser(ctx)) return;
  /* loop225: this face takes no fields (the Mini App client
     POSTs body:{}; no other client in the tree sends it
     fields), but any stated field was swallowed and Telegram
     was really unbound locally (identities telegram row and
     TG-device sessions deleted) behind {ok:true,wasBound:true}
     -- JSON confirm:false/"0"/0/null/["yes"]/{}/true,
     unbind:false, bracket keys confirm[]=false /
     confirm[x]="0" and form confirm=0 / confirm[]=0 all
     unbound with the stated negation/garbage dropped, so a
     stated "do not unbind" still unbound, even with the
     gateway bridge off. Refuse whole (badtgunbind225, the
     Mini App's red send-failed retry on non-200, binding and
     sessions kept) after the login gate and before
     unbindTelegram, so a signed-out request leaks nothing and
     an unbound account is refused on shape alone; the empty
     body, JSON {}, an empty form, a lone _csrf transport
     field and unbound-empty wasBound:false are unchanged.
     The /account/tg/unbind web twin stays registered: it is
     gateway-first and writes nothing locally while the bridge
     is down. Non-object/malformed JSON bodies are folded to
     {} by readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form225 = ctx.form || {};
  if (Object.keys(form225).some((k225) => k225 !== '_csrf'))
    return ctx.json(400, { error: 'badtgunbind225', message: pick('miniapp', ctx.lang).errBadTgUnbind225 });
  const was = unbindTelegram(ctx.db, ctx.user.id);
  // 解绑双向一致：网关绑定库同步删行（best effort，桥关时网关侧靠用户
  // 在机器人里 /unbind 或下次状态核对收敛，不阻塞本地解绑）。
  if (was) { try { await unbindByUid(ctx.cfg, ctx.user.id); } catch { /* best effort */ } }
  // If the current session is exactly the TG ticket-exchange session, unbindTelegram has already deleted it — clear the cookie in sync to avoid a fake signed-in state
  // (sessions store token_hash, never plaintext; liveness follows the same getSessionUser policy)
  if (!getSessionUser(ctx.db, ctx.token)) ctx.clearSessionCookie();
  return ctx.json(200, { ok: true, wasBound: was });
}

function tgStatus(ctx) {
  const identity = ctx.user
    ? ctx.db.prepare("SELECT provider_uid, username FROM identities WHERE user_id = ? AND provider = 'telegram'").get(ctx.user.id)
    : null;
  return ctx.json(200, {
    csrf: ctx.csrfToken || '',
    user: ctx.user ? { id: ctx.user.id, name: ctx.user.display_name || '', email: ctx.user.email || '' } : null,
    bound: Boolean(identity),
    tgUsername: identity?.username || '',
    botConfigured: bindBotConfigured(ctx.cfg),
    botUsername: ctx.cfg.oauth.telegram.botUsername || '',
    bot: { name: BOT_NAME, botId: 'web', avatar: avatarForName(BOT_NAME) },
    prefs: ctx.user ? getTgPrefs(ctx.db, ctx.user.id) : null,
  });
}

function tgPrefsGet(ctx) {
  if (!needUser(ctx)) return;
  return ctx.json(200, { prefs: getTgPrefs(ctx.db, ctx.user.id) });
}
function tgPrefsPost(ctx) {
  if (!needUser(ctx)) return;
  /* loop161: stated garbage was silently rewritten by bool112 —
     "off"/"no"/"garbage"/{}/[]/2 turned the switch ON, null/""
     turned it OFF, and an empty or unknown-key-only body (lang)
     fake-succeeded 200 with nothing changed. The miniapp sends
     one JSON boolean per tap; unambiguous form shapes
     ('true'/'false'/'1'/'0', 1/0) stay accepted. Anything else
     stated refuses atomically: 400, no write. Internal
     setTgPrefs callers (lang sync) are untouched. */
  const d161 = pick('miniapp', ctx.lang);
  const form161 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  const bool161 = (v) => (v === true || v === 'true' || v === '1' || v === 1) ? true
    : (v === false || v === 'false' || v === '0' || v === 0) ? false : undefined;
  const next161 = {};
  for (const k161 of Object.keys(form161)) {
    if (k161 === '_csrf') continue; // form transport, not a stated pref
    if (!['approval', 'done', 'failed'].includes(k161) || bool161(form161[k161]) === undefined)
      return ctx.json(400, { error: 'bad_prefs', message: d161.prefsErrBad161 });
    next161[k161] = bool161(form161[k161]);
  }
  if (!Object.keys(next161).length)
    return ctx.json(400, { error: 'bad_prefs', message: d161.prefsErrBad161 });
  const prefs = setTgPrefs(ctx.db, ctx.user.id, next161);
  return ctx.json(200, { prefs });
}

// ---------- Framework proxy ----------
// Whitelisted paths are pinned one by one in the route table; this function only forwards already-allowed requests as-is to local 8787.
// POST bodies are re-serialized from the server-parsed ctx.form (the bridge's POST surfaces are all JSON objects).
function proxyUpstream(ctx, { stream = false } = {}) {
  return new Promise((resolve) => {
    const { req, res, cfg } = ctx;
    const upstream = new URL(cfg.botworkApiUrl);
    const isPost = req.method === 'POST';
    // Deduction budget (T-234 D1): this bridge is a run-starting
    // path of its own (the Mini App composer posts runs straight
    // through the proxy, bypassing the hosted admission), so a run
    // POST gets the server-tabled budget for the caller's billing
    // tier — overwriting any client-supplied deductionBudget, which
    // must never be able to widen its own throttling. A client
    // carrying its own modelCred(s) is BYOK by construction; the
    // owner exemption still wins. Every other proxied path forwards
    // byte-identical, as before.
    let form = ctx.form || {};
    if (isPost && /^\/api\/sessions\/[^/]+\/runs(?:\?|$)/.test(req.url || '')) {
      // Vault-fallback seal (2026-12-16): this proxy forwards the
      // client's form as-is, so a run carrying no modelCred(s) is
      // served by the framework's own env/vault provider. While
      // the platform pool has an enabled entry that is the Mini
      // App's hosted route and stays untouched; once the pool is
      // cleared (BYOK-only cutover) a credential-less run must
      // fail closed here instead of silently burning the
      // framework key. A client-carried modelCred(s) (BYOK) is
      // never gated by this check; the framework still validates
      // its shape. Account-level BYOK injection for this face is
      // part of the undecided cross-surface credential decision,
      // not this seal.
      // hosted-stop1: client BYOK passes; else inject the account API;
      // else honest ai_unavailable. The platform pool is never consulted.
      if (!form.modelCred && !form.modelCreds) {
        const accountCred = ctx.user ? userApiCred(ctx.db, ctx.user.id) : null;
        if (!accountCred) {
          ctx.json(502, { error: 'byok_required', message: pick('chat', ctx.lang || 'en').byokRequired });
          resolve();
          return;
        }
        form = { ...form, modelCred: accountCred, ownModelIdentity: { provider: accountCred.provider, model: accountCred.model } };
      }
      let st = null;
      try { st = ctx.user ? billingState(ctx.db, cfg, siteSubject(ctx.user.id)) : null; } catch { /* free-row fallback below */ }
      form = {
        ...form,
        deductionBudget: deductionBudgetFor({
          byok: true,
          owner: st?.owner === true,
        }),
      };
    }
    const payload = isPost ? Buffer.from(JSON.stringify(form), 'utf8') : null;
    const headers = { host: upstream.host, accept: req.headers.accept || '*/*' };
    if (payload) { headers['content-type'] = 'application/json'; headers['content-length'] = payload.length; }
    if (req.headers['last-event-id']) headers['last-event-id'] = req.headers['last-event-id'];
    if (stream) req.socket.setTimeout(0);
    const upReq = httpRequest({ hostname: upstream.hostname, port: upstream.port || 80, path: req.url, method: req.method, headers }, (upRes) => {
      if (stream) {
        res.writeHead(upRes.statusCode || 502, {
          'Content-Type': safeContentType(upRes.headers['content-type'], 'text/event-stream; charset=utf-8'),
          'Cache-Control': 'no-cache', Connection: 'keep-alive',
        });
        // T-231 B1 (bridge-face audit): this events stream used to
        // pipe byte-identical — the one forwarding face where model
        // free text (reply deltas, RUN_ERROR raw text, and now the
        // RUN_FINISHED suggestions chips) reached a user surface
        // without the brand scrub / shape validation the hosted
        // pipe applies. Route it through the same scrubber at
        // SSE-block granularity; id: lines survive rewrites, so the
        // Mini App's Last-Event-ID resume is unaffected, and every
        // non-text control event still passes byte-identical. A
        // terminal block left in the residue takes the scrubber
        // lane too; other residue completes raw (hosted pipe rule).
        const scrubber = createStreamScrubber();
        let sseBuf = '';
        /* loopnight72: this face wrote without backpressure (a slow
           MiniApp client buffered the whole run in res), and an
           upstream 'aborted'/'close' without 'end'/'error' never
           settled the promise or ended res — the client spun on a
           half-open stream instead of reconnecting from lastSeq.
           Pause on a full downstream buffer, settle exactly once
           on any terminal signal from either side. */
        let settled = false;
        const settle = (flushTail) => {
          if (settled) return; settled = true;
          if (flushTail && !res.destroyed) {
            const tail = /(^|\n)event: RUN_(FINISHED|ERROR)\b/.test(sseBuf)
              ? scrubber.processBlock(sseBuf.replace(/\n+$/, ''))
              : (sseBuf ? sseBuf + (sseBuf.endsWith('\n') ? '\n' : '\n\n') : '');
            const out = scrubber.flushHolds() + tail;
            if (out) { try { res.write(out); } catch { /* gone */ } }
          }
          try { res.end(); } catch { /* already gone */ }
          resolve();
        };
        upRes.setEncoding('utf8');
        upRes.on('data', (chunk) => {
          if (settled) return;
          sseBuf += chunk;
          let out = '';
          let cut;
          while ((cut = sseBuf.indexOf('\n\n')) >= 0) {
            out += scrubber.processBlock(sseBuf.slice(0, cut));
            sseBuf = sseBuf.slice(cut + 2);
          }
          if (sseBuf.length > 65536) { out += sseBuf.slice(0, -8192); sseBuf = sseBuf.slice(-8192); }
          if (out && !res.destroyed && !res.write(out)) upRes.pause();
        });
        res.on('drain', () => { if (!settled) { try { upRes.resume(); } catch { /* gone */ } } });
        upRes.on('end', () => settle(true));
        upRes.on('aborted', () => settle(false));
        upRes.on('error', () => settle(false));
        upRes.on('close', () => settle(false));
        req.on('close', () => { try { upReq.destroy(); } catch { /* already disconnected */ } settle(false); });
        res.on('close', () => { try { upReq.destroy(); } catch { /* already disconnected */ } settle(false); });
        return;
      }
      const chunks = [];
      let size = 0;
      upRes.on('data', (c) => { size += c.length; if (size > 16 * 1024 * 1024) { try { upReq.destroy(); } catch { /* already disconnected */ } return; } chunks.push(c); });
      upRes.on('end', () => {
        if (!res.headersSent) {
          res.writeHead(upRes.statusCode || 502, {
            'Content-Type': safeContentType(upRes.headers['content-type']),
            'Cache-Control': 'no-store',
          });
        }
        res.end(Buffer.concat(chunks));
        resolve();
      });
      upRes.on('error', () => { if (!res.headersSent) ctx.json(502, { error: 'runtime_offline' }); resolve(); });
    });
    upReq.on('error', () => { if (!res.headersSent) ctx.json(502, { error: 'runtime_offline' }); resolve(); });
    if (payload) upReq.write(payload);
    upReq.end();
  });
}

const proxy = (opts) => async (ctx) => { if (!needUser(ctx)) return; await proxyUpstream(ctx, opts); };

/* loop316: POST /api/sessions/:id/runs/:id/cancel takes no
   field at all (the Mini App stop button POSTs exactly
   body {} and the framework cancel handler reads no body --
   it releases the run's waits, aborts the run and appends
   the LoopCancelRequested event), but the bridge proxy
   re-serialized and forwarded any stated extra field and
   the run was really cancelled behind the framework's 202
   {cancelling:true}: JSON keep=true/false/"0"/0/null/
   ["yes"]/{}, a stated dry_run/preview=true,
   confirm=false, cancel=false, undo=true, a body
   sessionId/runId naming another run, userId naming
   another account, reason=/force=/scope= the framework
   never reads, or a garbage key all cancelled anyway;
   bracket keep[]/keep[x]/runId[x] and form keep=1/
   confirm=0/keep[]=1 did the same. Worst: a stated
   keep/dry_run/preview/confirm=false still killed the
   run. Refuse whole (400 badruncancelpage316 +
   errBadRunCancelPage316, miniapp namespace, nothing
   forwarded upstream) after the needUser gate and before
   proxyUpstream, so a signed-out stated shape keeps the
   401 login_required verdict and leaks nothing (the
   server.js CSRF gate still runs before the route, as
   before); a clean contract request (empty body, JSON {},
   a lone _csrf transport field, an empty form) forwards
   exactly as before. The other proxy faces (sessions
   create/state, runs create, interrupts resume, browsers
   viewer-link/control/stop), the shop guest lookup faces,
   pages-oauth and hq (outside this tree) and agent
   points-buy/subscribe (hosted_retired, does not execute)
   stay registered. Non-object/malformed JSON bodies are
   folded to {} by readBody in server.js (outside this
   tree) and stay indistinguishable from empty. */
const runCancelProxy316 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form316 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form316).some((k316) => k316 !== '_csrf'))
    return ctx.json(400, { ok: false, error: 'badruncancelpage316',
      code: 'badruncancelpage316',
      message: pick('miniapp', ctx.lang).errBadRunCancelPage316 });
  await proxyUpstream(ctx);
};

/* loop317: POST /api/sessions/:id/browsers/:id/viewer-link
   takes no field at all (the Mini App viewer button POSTs
   exactly body {} and the framework viewer-link handler
   reads only a body userId, which the hosted identity
   ignores -- it mints a bearer viewer link for the browser
   activity), but the bridge proxy re-serialized and
   forwarded any stated extra field and a viewer link was
   really minted behind the framework's 200 {url}: JSON
   keep=true/false/"0"/0/null/["yes"]/{}, a stated
   dry_run/preview=true, confirm=false, mint=false,
   revoke=true, a body sessionId/activityId naming another
   activity, userId naming another account, reason=/ttl=/
   scope= the framework never reads, or a garbage key all
   minted anyway; bracket keep[]/keep[x]/activityId[x] and
   form keep=1/confirm=0/keep[]=1 did the same. Worst: a
   stated keep/dry_run/preview/confirm=false still minted
   a bearer link. Refuse whole (400
   badbrowserviewerlinkpage317 +
   errBadBrowserViewerLinkPage317, miniapp namespace,
   nothing forwarded upstream) after the needUser gate and
   before proxyUpstream, so a signed-out stated shape keeps
   the 401 login_required verdict and leaks nothing (the
   server.js CSRF gate still runs before the route, as
   before); a clean contract request (empty body, JSON {},
   a lone _csrf transport field, an empty form) forwards
   exactly as before, and the sibling control/stop legs of
   the split route keep the plain proxy. The other proxy
   faces (sessions create/state, runs create, interrupts
   resume, browsers control/stop), the hosted
   /agent/hosted browser-action face, the shop guest lookup
   faces, pages-oauth and hq (outside this tree) and agent
   points-buy/subscribe (hosted_retired, does not execute)
   stay registered. Non-object/malformed JSON bodies are
   folded to {} by readBody in server.js (outside this
   tree) and stay indistinguishable from empty. */
const browserViewerLinkProxy317 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form317 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form317).some((k317) => k317 !== '_csrf'))
    return ctx.json(400, { ok: false, error: 'badbrowserviewerlinkpage317',
      code: 'badbrowserviewerlinkpage317',
      message: pick('miniapp', ctx.lang).errBadBrowserViewerLinkPage317 });
  await proxyUpstream(ctx);
};

/* loop318: POST /api/sessions/:id/browsers/:id/stop takes
   no field at all (the Mini App stop button POSTs exactly
   body {} and the framework stop handler reads only a body
   userId, which the hosted identity ignores -- it really
   stops the browser activity), but the bridge proxy
   re-serialized and forwarded any stated extra field and
   the browser was really stopped behind the framework's
   200 {stopped:true}: JSON keep=true/false/"0"/0/null/
   ["yes"]/{}, a stated dry_run/preview=true,
   confirm=false, stop=false, resume=true, a body
   sessionId/activityId naming another activity, userId
   naming another account, reason=/force=/scope= the
   framework never reads, or a garbage key all stopped
   anyway; bracket keep[]/keep[x]/activityId[x] and form
   keep=1/confirm=0/keep[]=1 did the same. Worst: a stated
   keep/dry_run/preview/confirm=false/stop=false still
   killed the browser. Refuse whole (400
   badbrowserstoppage318 + errBadBrowserStopPage318,
   miniapp namespace, nothing forwarded upstream) after
   the needUser gate and before proxyUpstream, so a
   signed-out stated shape keeps the 401 login_required
   verdict and leaks nothing (the server.js CSRF gate
   still runs before the route, as before); a clean
   contract request (empty body, JSON {}, a lone _csrf
   transport field, an empty form) forwards exactly as
   before, and the sibling viewer-link (loop317 guard)
   and control legs keep their handlers. The other proxy
   faces (sessions create/state, runs create, interrupts
   resume, browsers control), the hosted /agent/hosted
   browser-action face, the shop guest lookup faces,
   pages-oauth and hq (outside this tree) and agent
   points-buy/subscribe (hosted_retired, does not execute)
   stay registered. Non-object/malformed JSON bodies are
   folded to {} by readBody in server.js (outside this
   tree) and stay indistinguishable from empty. */
const browserStopProxy318 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form318 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form318).some((k318) => k318 !== '_csrf'))
    return ctx.json(400, { ok: false, error: 'badbrowserstoppage318',
      code: 'badbrowserstoppage318',
      message: pick('miniapp', ctx.lang).errBadBrowserStopPage318 });
  await proxyUpstream(ctx);
};

/* loop319: POST /api/sessions/:id/browsers/:id/control
   takes exactly one field, action:'take' (the client
   take-over button POSTs exactly that body and the
   framework control handler reads body.action -- anything
   but "take" is its own 400 unsupported-action -- plus a
   body userId, which the hosted identity ignores; it
   really flips browser control ownership to the user),
   but the bridge proxy re-serialized and forwarded any
   stated extra field beside action:'take' and control
   was really taken behind the framework's 200
   {controlOwner:'user'}: JSON keep=true/false/"0"/0/
   null/["yes"]/{}, a stated dry_run/preview=true,
   confirm=false, release=true, stop=true, a body
   sessionId/activityId naming another activity, userId
   naming another account, reason=/force=/scope= the
   framework never reads, or a garbage key all took
   control anyway; bracket keep[]/keep[x]/activityId[x]
   and form keep=1/confirm=0/keep[]=1 did the same.
   Worst: a stated keep/dry_run/preview/confirm=false/
   release=true still seized the browser. Refuse whole
   (400 badbrowsercontrolpage319 +
   errBadBrowserControlPage319, miniapp namespace,
   nothing forwarded upstream) after the needUser gate
   and before proxyUpstream, so a signed-out stated
   shape keeps the 401 login_required verdict and leaks
   nothing (the server.js CSRF gate still runs before
   the route, as before); a clean contract request
   ({action:'take'}, a lone _csrf transport field
   beside it, the form spelling) forwards exactly as
   before, and a missing/non-"take" action with no
   extra field still forwards for the framework's own
   400 unsupported-action verdict, unchanged. The other
   proxy faces (sessions create/state, runs create,
   interrupts resume), the hosted /agent/hosted
   browser-action face, the shop guest lookup faces,
   pages-oauth and hq (outside this tree) and agent
   points-buy/subscribe (hosted_retired, does not
   execute) stay registered. Non-object/malformed JSON
   bodies are folded to {} by readBody in server.js
   (outside this tree) and stay indistinguishable from
   empty. */
const browserControlProxy319 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form319 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form319).some((k319) => k319 !== '_csrf' && k319 !== 'action'))
    return ctx.json(400, { ok: false, error: 'badbrowsercontrolpage319',
      code: 'badbrowsercontrolpage319',
      message: pick('miniapp', ctx.lang).errBadBrowserControlPage319 });
  await proxyUpstream(ctx);
};

/* loop320: POST /api/sessions (sessions create) takes
   exactly two optional fields, id and botId (the
   framework create handler reads only body.id -- a
   non-string falls back to a generated id -- and
   body.botId, shape-checked with its own 400
   invalid-bot-id; it really creates the session:
   createdSessions, owner/bot records, ensureSession,
   201 {id}), but the bridge proxy re-serialized and
   forwarded any stated extra field and a session was
   really created behind the framework's 201 {id}:
   JSON keep=true/false/"0"/0/null/["yes"]/{}, a stated
   dry_run/preview=true, confirm=false, create=false,
   delete=true, a body sessionId naming another
   session, userId naming another account, title=/
   reason=/force=/scope= the framework never reads, or
   a garbage key all created anyway; bracket
   keep[]/keep[x]/id[x] and form keep=1/confirm=0/
   keep[]=1 did the same. Worst: a stated keep/dry_run/
   preview/confirm=false/create=false still created
   the session. Refuse whole (400
   badsessioncreatepage320 + errBadSessionCreatePage320,
   miniapp namespace, nothing forwarded upstream) after
   the needUser gate and before proxyUpstream, so a
   signed-out stated shape keeps the 401 login_required
   verdict and leaks nothing (the server.js CSRF gate
   still runs before the route, as before); a clean
   contract request ({}, {id}, {botId}, {id,botId}, a
   lone _csrf transport field, the form spellings)
   forwards exactly as before, and invalid botId /
   non-string id values with no extra field still
   forward for the framework's own verdicts, unchanged.
   The other proxy faces (sessions state, runs create,
   interrupts resume -- the last two already refuse
   unknown keys framework-side via validateResumeRequest
   / validateStateWriteRequest), the hosted
   /agent/hosted browser-action face, the shop guest
   lookup faces, pages-oauth and hq (outside this tree)
   and agent points-buy/subscribe (hosted_retired, does
   not execute) stay registered. Non-object/malformed
   JSON bodies are folded to {} by readBody in
   server.js (outside this tree) and stay
   indistinguishable from empty. */
const sessionCreateProxy320 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form320 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form320).some((k320) => k320 !== '_csrf' && k320 !== 'id' && k320 !== 'botId'))
    return ctx.json(400, { ok: false, error: 'badsessioncreatepage320',
      code: 'badsessioncreatepage320',
      message: pick('miniapp', ctx.lang).errBadSessionCreatePage320 });
  await proxyUpstream(ctx);
};

/* loop321: POST /api/sessions/:id/runs (runs create) -- the
   contract face deferred since loop316 as too large to
   guard safely, enumerated whole this round. The framework
   handler (botwork/src/protocol/server.ts runMatch) reads
   exactly 36 top-level body fields and never spreads or
   passes the body whole: task/taskKind/clientMsgId/botId,
   the credential groups modelCred/modelCreds/imageCred/
   auxCreds/accountModelCreds, accountRoster/accountFacts/
   accountDisabledToolsByBot, marathon/mcpServers/
   composerSegments/delegationGrants, research/social/
   planOnly, budget/tools/disabledTools/deductionBudget,
   effort/genParams/generation/condenser/limits,
   modelDisplayName/ownModelIdentity, language/timeZone/
   surface, chainBudgetCredits/chainLabel/intentCorrection
   (each shape-checked or sanitized framework-side with its
   own verdicts); the Mini App client sends exactly
   {task,taskKind,clientMsgId}, and every fwRunBody key the
   hosted gateway assembles for its direct upstream call is
   inside the same 36. But the bridge proxy re-serialized
   and forwarded any stated extra field and a run was
   really started behind the framework's 202 {runId}:
   JSON keep=true/false/"0"/0/null/["yes"]/{}, a stated
   dry_run/preview=true, confirm=false, run=false,
   cancel=true, retry=true (the hosted face's retry mark,
   meaningless here), a body sessionId/runId naming another
   run, userId naming another account, title=/reason=/
   force=/scope= the framework never reads, or a garbage
   key all started anyway; bracket keep[]/keep[x]/task[x]
   and form keep=1/confirm=0/keep[]=1 did the same. Worst:
   a stated keep/dry_run/preview/confirm=false/run=false
   still burned a real run. Refuse whole (400
   badruncreatepage321 + errBadRunCreatePage321, miniapp
   namespace, nothing forwarded upstream) after the
   needUser gate and before proxyUpstream -- so before its
   account-credential injection / byok_required seal and
   deduction-budget overwrite too: a signed-out stated
   shape keeps the 401 login_required verdict and leaks
   nothing (the server.js CSRF gate still runs before the
   route, as before), and a stated shape from a
   credential-less account gets this 400, not the
   byok_required oracle. A clean contract request (the
   Mini App {task,taskKind,clientMsgId} shape, any subset
   of the 36, a lone _csrf transport field, the form
   spellings) forwards exactly as before, and invalid
   contract values with no extra field (effort garbage,
   a missing/blank task, a malformed modelCred) still
   forward for the framework's own verdicts, unchanged;
   the credential-less clean shape still meets the
   proxyUpstream byok_required seal, unchanged. The guard
   does not look the session up (gone/other session id in
   the path gets the same verdict, no oracle). The other
   proxy faces (sessions state, interrupts resume -- both
   already refuse unknown keys framework-side via
   validateStateWriteRequest / validateResumeRequest),
   the hosted /agent/hosted browser-action face, the shop
   guest lookup faces, pages-oauth and hq (outside this
   tree) and agent points-buy/subscribe (hosted_retired,
   does not execute) stay registered. Non-object/malformed
   JSON bodies are folded to {} by readBody in server.js
   (outside this tree) and stay indistinguishable from
   empty. */
const RUN_CREATE_FIELDS321 = new Set([
  'task', 'taskKind', 'clientMsgId', 'botId',
  'modelCred', 'modelCreds', 'imageCred', 'auxCreds',
  'accountModelCreds', 'accountRoster', 'accountFacts', 'accountDisabledToolsByBot',
  'marathon', 'mcpServers', 'composerSegments', 'delegationGrants',
  'research', 'social', 'planOnly', 'budget',
  'tools', 'disabledTools', 'deductionBudget', 'effort',
  'genParams', 'generation', 'condenser', 'limits',
  'modelDisplayName', 'ownModelIdentity', 'language', 'timeZone',
  'surface', 'chainBudgetCredits', 'chainLabel', 'intentCorrection',
]);
const runCreateProxy321 = async (ctx) => {
  if (!needUser(ctx)) return;
  const form321 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form321).some((k321) => k321 !== '_csrf' && !RUN_CREATE_FIELDS321.has(k321)))
    return ctx.json(400, { ok: false, error: 'badruncreatepage321',
      code: 'badruncreatepage321',
      message: pick('miniapp', ctx.lang).errBadRunCreatePage321 });
  await proxyUpstream(ctx);
};

// ---------- Composer uploads (2026-11-22 fix: the Mini App had no upload path at all) ----------
// POST /api/uploads — the tasks composer's attach flow. Root cause of
// the 2026-11-22 user report ("MiniApp 里我上传不了文件"): the bridge
// whitelist carried only the READ face of attachments
// (GET /api/attachments/:id), the composer had no attach entry, and
// the generic body reader (64 KB utf8 form cap, server.js) would have
// destroyed any binary body anyway. server.js therefore invokes this
// handler BEFORE that reader, exactly like the hosted gateway; the
// handler runs its own session + CSRF gates (the global CSRF gate
// sits behind the body reader and never sees this route). Bytes
// forward raw to the framework's staged-upload face, ticketless like
// every other bridge proxy call — the staged binding is the bridge's
// own actor, the same actor the composer's runs execute under, so
// the `upload:<id> (name)` refs the client appends to the task text
// resolve at run start (framework consumeUploadRefs). The cap mirrors
// the framework's UPLOAD_MAX_BYTES via the site config's hosted cap
// (both 10 MB by default); an oversize body dies here with a 413 the
// client turns into its plain-language too-big toast.
async function readRawBodyApp(req, cap) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > cap) { const e = new Error('too large'); e.code = 'too_large'; throw e; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export async function handleAppUpload(ctx) {
  const { req, res, cfg, cookies, user } = ctx;
  if (!user) return ctx.json(401, { error: 'login_required' });
  if (!csrfValid(cfg, cookies, req.headers['x-csrf-token'])) return ctx.json(403, { error: 'csrf' });
  let raw;
  try { raw = await readRawBodyApp(req, cfg.hostedMaxFileBytes); }
  catch (e) {
    if (e && e.code === 'too_large') return ctx.json(413, { error: 'file_too_large' });
    throw e;
  }
  /* loopcont11: mirror hosted loop133 — empty uploads stored as
     real files, and raw x-file-name/Content-Type forwarding let
     control chars make fetch throw (mislabelled runtime_offline)
     and bidi/unbounded names ride upstream. */
  if (!raw.length) return ctx.json(400, { error: 'invalid_request' });
  if (!String(req.headers['x-file-name'] || '').trim()) return ctx.json(400, { error: 'upload_required' }); /* loop72 */
  const base = String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/uploads`, {
      method: 'POST',
      headers: {
        'x-file-name': safeUploadName133(req.headers['x-file-name']),
        'Content-Type': safeUploadType133(req.headers['content-type']),
      },
      body: raw,
      signal: AbortSignal.timeout(60000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  const text = await up.text();
  res.writeHead(up.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(text);
}

// ---------- Workspace persistent upload (2026-11-23) ----------
// POST /api/workspace/upload?bot=<localBotId> — the files page's durable
// store. A SEPARATE channel from the staged composer upload above:
// bytes land in the bot workspace's inbox/ for good, under the
// persistent channel's own per-file cap (cfg.hostedWorkspacePersistMax-
// FileBytes, 50 MB — never the staged 10 MB key). Like handleAppUpload
// this runs BEFORE the generic body reader (server.js), so it carries
// its own session + CSRF gates; unlike it, the forward is TICKETED —
// the framework root comes from the caller's own hosted_bots row (a
// client-supplied bot id only ever names a row in the caller's own
// book), and the per-user main gate (current stored bytes summed over
// all the user's bots vs the user's quota, shared with the hosted
// bridge in src/hosted.js) runs before the forward. Framework replies
// pass through untouched (201 with the final stored name — renames are
// the framework's call and the client shows what it gets back).
export async function handleAppWorkspaceUpload(ctx) {
  const { req, res, cfg, cookies, user } = ctx;
  if (!user) return ctx.json(401, { error: 'login_required' });
  if (!csrfValid(cfg, cookies, req.headers['x-csrf-token'])) return ctx.json(403, { error: 'csrf' });
  if (!cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
  const row = ctx.db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
    .get(user.id, String(ctx.query.bot || ''));
  if (!row) return ctx.json(404, { error: 'bot_not_found' });
  let raw;
  try { raw = await readRawBodyApp(req, cfg.hostedWorkspacePersistMaxFileBytes); }
  catch (e) {
    if (e && e.code === 'too_large') return ctx.json(413, { error: 'file_too_large' });
    throw e;
  }
  if (!raw.length) return ctx.json(400, { error: 'invalid_request' }); /* loopcont11 empty persistent file */
  if (!String(req.headers['x-file-name'] || '').trim()) return ctx.json(400, { error: 'upload_required' }); /* loop72 */
  const stored = await workspaceStoredBytesTotal(cfg, ctx.db, user.id);
  if (!stored) return ctx.json(502, { error: 'runtime_offline' });
  if (stored.total + raw.length > workspaceUserQuotaBytes(cfg, ctx.db, user.id)) {
    // Idempotent-reuse exemption (the framework writer's own rule: same
    // name + same size already in inbox/ adds no stock and is exempt
    // from its gates) — a retried upload at full quota must not be
    // falsely rejected. Best-effort; any doubt keeps the gate.
    /* loopcont11: mirror hosted loop134 — the stored name is the
       cleaned one; comparing the raw header missed reuse for
       bidi/control names and 429'd a retry at full quota. */
    let rawName = 'file';
    try { rawName = decodeURIComponent(safeUploadName133(req.headers['x-file-name'])); } catch { /* keep default */ }
    if (!(await workspaceWouldReuse(cfg, ctx.db, user.id, row.fw_bot_id, rawName, raw.length))) {
      return ctx.json(429, { error: 'workspace_full' });
    }
  }
  const ticket = signHostedTicket(cfg, { uid: user.id, botId: row.fw_bot_id });
  const base = String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/workspace/upload`, {
      method: 'POST',
      headers: {
        'x-bw-hosted-ticket': ticket || '',
        'x-file-name': safeUploadName133(req.headers['x-file-name']), /* loopcont11 */
        'Content-Type': safeUploadType133(req.headers['content-type']),
      },
      body: raw,
      signal: AbortSignal.timeout(120000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  const text = await up.text();
  res.writeHead(up.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(text);
}

// GET /api/sessions + GET /api/sessions/:id/state (2026-11-22): these two
// reads carry the framework's session summary, which can be the
// hard-coded English "Task completed" sentinel or a raw run error
// ("Run failed: gateway: failover chain exhausted (last error: POST
// api.…: HTTP 503 …)") — neither may reach the Mini App as a task
// title. Like the interrupts face, they are sanitized at this bridge
// layer with the miniapp dictionary before delivery; everything else
// about the payload passes through untouched.
async function sessionsListProxy(ctx) {
  if (!needUser(ctx)) return;
  try {
    const r = await fwCall(ctx.cfg, '/api/sessions');
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.sessions)) {
      return ctx.json(r.status >= 400 ? r.status : 502, r.json || { error: 'runtime_offline' });
    }
    const dict = pick('miniapp', ctx.lang);
    for (const s of r.json.sessions) {
      if (s && typeof s.summary === 'string') s.summary = sanitizeSummary(s.summary, dict);
    }
    return ctx.json(200, r.json);
  } catch {
    return ctx.json(502, { error: 'runtime_offline' });
  }
}
async function sessionStateProxy(ctx) {
  if (!needUser(ctx)) return;
  const m = /^\/api\/sessions\/([^/]+)\/state$/.exec(ctx.path);
  if (!m) return ctx.json(404, { error: 'not_found' });
  try {
    const r = await fwCall(ctx.cfg, `/api/sessions/${encodeURIComponent(decodeURIComponent(m[1]))}/state`);
    if (r.status !== 200 || !r.json) {
      return ctx.json(r.status >= 400 ? r.status : 502, r.json || { error: 'runtime_offline' });
    }
    // Summary + run error (dual-review round, 2026-11-22): the shared
    // state sanitizer localizes/cleans the session summary AND reduces
    // run.error to its class (run.failClass), matching the hosted
    // gateway's /state and the SSE RUN_ERROR discipline — the raw
    // upstream text never reaches the Mini App either.
    sanitizeStatePayload(r.json, pick('miniapp', ctx.lang));
    return ctx.json(200, r.json);
  } catch {
    return ctx.json(502, { error: 'runtime_offline' });
  }
}

// GET /api/interrupts: sanitized and summarized at the bridge layer before delivery (raw args never leave the bridge)
async function interruptsProxy(ctx) {
  if (!needUser(ctx)) return;
  if (badQuery71(ctx)) return ctx.json(400, { error: 'bad_args' }); /* loop71 */
  /* loop162: a stated garbage status silently meant pending and a
     stated limit was swallowed (full list back, no hint) — the
     hosted twin face was fixed in loop56/loop72, this bridge face
     was missed. Mirror the twin: stated status must be
     pending/resolved/all, stated limit an integer 1..500 that
     actually slices with total/effectiveLimit stated; anything
     else stated refuses 400 before any upstream call. Absent
     status still defaults pending (the miniapp sends
     status=pending), absent limit keeps the old response shape. */
  const dict162 = pick('miniapp', ctx.lang);
  if (ctx.query.status !== undefined && !['pending', 'resolved', 'all'].includes(ctx.query.status))
    return ctx.json(400, { error: 'invalid_status_filter', message: dict162.interruptsErrBad162 });
  let ivLimit162 = null;
  if (ctx.query.limit !== undefined) {
    if (!/^\d+$/.test(String(ctx.query.limit))) return ctx.json(400, { error: 'invalid_fields', message: dict162.interruptsErrBad162 });
    ivLimit162 = Number(ctx.query.limit);
    if (ivLimit162 < 1 || ivLimit162 > 500) return ctx.json(400, { error: 'invalid_fields', message: dict162.interruptsErrBad162 });
  }
  const filter = ['pending', 'resolved', 'all'].includes(ctx.query.status) ? ctx.query.status : 'pending';
  try {
    const r = await fwCall(ctx.cfg, `/api/interrupts?status=${filter}`);
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.interrupts)) {
      return ctx.json(r.status >= 400 ? r.status : 502, r.json || { error: 'runtime_offline' });
    }
    const dict = pick('miniapp', ctx.lang);
    const list = r.json.interrupts.map(iv => ({ ...sanitizeInterrupt(iv), summary: summarizeInterrupt(dict, iv) }));
    return ctx.json(200, ivLimit162
      ? { interrupts: list.slice(0, ivLimit162), total: list.length, effectiveLimit: ivLimit162 }
      : { interrupts: list });
  } catch {
    return ctx.json(502, { error: 'runtime_offline' });
  }
}

// ---------- Workspace (linkage surface) ----------
// app. is the bot<->site linkage surface (2026-11-20): files a bot run
// produced but could not deliver into the chat (oversize / over-count /
// send-failed) stay in the tenant workspace (framework root
// tenants/<fwBotId>); this surface is how the user reaches them from
// inside Telegram. Unlike the framework proxy above, these routes must
// NOT forward ticketless — the workspace is tenant-scoped, so each call
// resolves the caller's own bot mapping from hosted_bots and signs a
// fresh hosted ticket, exactly like the chat. hosted gateway
// (src/hosted.js /agent/hosted/workspace/*). The read face below was the
// whole surface until 2026-11-23; the persistent-store write face
// (upload/delete/usage) lives further down and, unlike the staged
// composer upload above, is ticketed per bot — the root comes from the
// caller's own hosted_bots row, never from a client-supplied bot id.
/* loop71 P3: Mini App workspace faces read ctx.query.path/bot —
   ?path[]=x became a separate key, path read as absent and list
   fell to the bot root (hosted residue, same class). Refuse []
   and duplicate query keys on these faces. */
function badQuery71(ctx) {
  try {
    const seen71 = new Set();
    for (const k71 of new URL(ctx.req.url || '', 'http://x').searchParams.keys()) {
      if (k71.includes('[') || seen71.has(k71)) return true;
      seen71.add(k71);
    }
  } catch { /* fall through */ }
  return false;
}
function wsBotRow(ctx, localBotId) {
  return ctx.db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
    .get(ctx.user.id, localBotId);
}

async function wsBots(ctx) {
  if (!needUser(ctx)) return;
  const rows = ctx.db.prepare('SELECT local_bot_id, fw_bot_id FROM hosted_bots WHERE user_id = ? ORDER BY created_at ASC, local_bot_id ASC').all(ctx.user.id);
  const bots = [];
  for (const r of rows) {
    // Display name is decoration: read the framework profile with the
    // bot's own ticket (faces grading allows a hosted actor to read its
    // own bot); any failure just falls back to the local id.
    let name = '';
    if (ctx.cfg.hostedTicketKey) {
      try {
        const ticket = signHostedTicket(ctx.cfg, { uid: ctx.user.id, botId: r.fw_bot_id });
        const base = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
        const up = await fetch(`${base}/api/bots/${encodeURIComponent(r.fw_bot_id)}`, {
          headers: { 'x-bw-hosted-ticket': ticket || '' },
          signal: AbortSignal.timeout(5000),
        });
        if (up.ok) { const j = await up.json().catch(() => null); name = j?.bot?.name || ''; }
      } catch { /* fall back to the local id */ }
    }
    bots.push({ localBotId: r.local_bot_id, fwBotId: r.fw_bot_id, name: name || r.local_bot_id });
  }
  return ctx.json(200, { bots });
}

async function wsCall(ctx, kind) {
  if (!needUser(ctx)) return;
  if (badQuery71(ctx)) return ctx.json(400, { error: 'bad_args' }); /* loop71 */
  if (!ctx.cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
  const row = wsBotRow(ctx, String(ctx.query.bot || ''));
  if (!row) return ctx.json(404, { error: 'bot_not_found' });
  const ticket = signHostedTicket(ctx.cfg, { uid: ctx.user.id, botId: row.fw_bot_id });
  const base = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/workspace/${kind}?path=${encodeURIComponent(String(ctx.query.path || ''))}`, {
      headers: { 'x-bw-hosted-ticket': ticket || '' },
      signal: AbortSignal.timeout(kind === 'download' ? 60000 : 15000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  const buf = Buffer.from(await up.arrayBuffer());
  /* loopcont30: download face = pureDownloadHeaders (HTML ships
     octet-stream+no-transform; Cloudflare must not inject its
     insights script into downloaded files). List stays JSON. */
  const headers = kind === 'list'
    ? { 'Content-Type': safeContentType(up.headers.get('content-type'), 'application/json; charset=utf-8'), 'Cache-Control': 'no-store' }
    : pureDownloadHeaders(up.headers.get('content-type'), up.headers.get('content-disposition'));
  ctx.res.writeHead(up.status, headers);
  ctx.res.end(buf);
}

// DELETE /api/workspace/file?bot=&path= — persistent-store delete. The
// global CSRF gate in server.js only covers POST, so this handler checks
// the token itself (same header discipline as handleAppUpload); the
// framework enforces files-only semantics and answers for its own root.
async function wsDeleteFile(ctx) {
  if (!needUser(ctx)) return;
  if (badQuery71(ctx)) return ctx.json(400, { error: 'bad_args' }); /* loop71 */
  if (!csrfValid(ctx.cfg, ctx.cookies, ctx.req.headers['x-csrf-token'])) return ctx.json(403, { error: 'csrf' });
  if (!ctx.cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
  const row = wsBotRow(ctx, String(ctx.query.bot || ''));
  if (!row) return ctx.json(404, { error: 'bot_not_found' });
  const ticket = signHostedTicket(ctx.cfg, { uid: ctx.user.id, botId: row.fw_bot_id });
  const base = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/workspace/file?path=${encodeURIComponent(String(ctx.query.path || ''))}`, {
      method: 'DELETE',
      headers: { 'x-bw-hosted-ticket': ticket || '' },
      signal: AbortSignal.timeout(15000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  const text = await up.text();
  ctx.res.writeHead(up.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  ctx.res.end(text);
}

// GET /api/workspace/usage?bot= — this bot's stored stock (framework
// fields verbatim) plus the per-user picture the files page renders:
// userStoredBytes (summed over the caller's bots; null when any bot's
// usage could not be read) and userQuotaBytes (the site's quota for
// this user, tier table applied).
async function wsUsage(ctx) {
  if (!needUser(ctx)) return;
  if (badQuery71(ctx)) return ctx.json(400, { error: 'bad_args' }); /* loop71 */
  if (!ctx.cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
  const row = wsBotRow(ctx, String(ctx.query.bot || ''));
  if (!row) return ctx.json(404, { error: 'bot_not_found' });
  const ticket = signHostedTicket(ctx.cfg, { uid: ctx.user.id, botId: row.fw_bot_id });
  const base = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/workspace/usage`, {
      headers: { 'x-bw-hosted-ticket': ticket || '' },
      signal: AbortSignal.timeout(15000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  const json = await up.json().catch(() => null);
  if (up.status !== 200 || !json) return ctx.json(up.status >= 400 ? up.status : 502, json || { error: 'runtime_offline' });
  const stored = await workspaceStoredBytesTotal(ctx.cfg, ctx.db, ctx.user.id, { strict: false });
  return ctx.json(200, {
    ...json,
    userStoredBytes: stored.complete ? stored.total : null,
    userQuotaBytes: workspaceUserQuotaBytes(ctx.cfg, ctx.db, ctx.user.id),
  });
}

// Undelivered-files inbox: the gateway's per-user delivery records
// (files a run produced that Telegram would not take). Session-gated
// here; ownership is enforced again at the gateway (a path that is not
// in the caller's records 404s there), so this layer only forwards the
// caller's own uid from the session — never a client-supplied one.
async function wsDeliveries(ctx) {
  if (!needUser(ctx)) return;
  const r = await gatewayDeliveries(ctx.cfg, ctx.user.id);
  if (!r) return ctx.json(502, { error: 'gateway_unreachable' });
  return ctx.json(200, { files: Array.isArray(r.files) ? r.files : [] });
}

async function wsDeliveryDownload(ctx) {
  if (!needUser(ctx)) return;
  if (badQuery71(ctx)) return ctx.json(400, { error: 'bad_args' }); /* loop71 */
  const path = String(ctx.query.path || '');
  if (!path) return ctx.json(400, { error: 'path_required' });
  const r = await gatewayDeliveryDownload(ctx.cfg, ctx.user.id, path);
  if (!r) return ctx.json(502, { error: 'gateway_unreachable' });
  if (r.status !== 200) return ctx.json(r.status, { error: 'not_found' });
  const headers = pureDownloadHeaders(r.contentType, r.contentDisposition); /* loopcont30 */
  ctx.res.writeHead(200, headers);
  ctx.res.end(r.buf);
}

// ---------- Timed download links (2026-11-20) ----------
// POST /api/workspace/share-link: the files page's "get share link"
// action. Session-gated; ownership is proven BEFORE minting (a 'dl'
// path must be in the caller's own delivery registry, a 'ws' path must
// sit under a bot slot the caller owns) — after that the token itself
// is the credential, so /d/ below needs no session.
async function wsShareLink(ctx) {
  if (!needUser(ctx)) return;
  /* loop270: this face takes only kind/bot/path (the Mini App
     files-page client POSTs exactly {kind, bot, path} as JSON
     with the CSRF token in the header, the hosted twin client
     sends {bot, path} to its own face which loop68 already
     refuses unknown fields on, and no other client in the
     tree sends this face more; loop128 guarded stated
     garbage on kind/path themselves and loop269 guarded the
     revoke twin), but any other stated field was swallowed
     and a bearer link was really minted behind
     {url,expiresAt,jti} -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated keep=/silent=/notify=, a body
     userId naming another account, a stated hours/expiresAt
     or public beside a valid kind/bot/path minted with the
     stated part dropped and wrote the download_link_mint
     audit row, bracket keys confirm[]=false /
     confirm[x]="0" / kind[x]=... and form confirm=0 /
     confirm[]=0 did the same, and a lone stated field or
     one beside an unknown/other-owner bot or an
     unregistered dl path fell into the generic
     bad_request/bot_not_found/not_found verdict with no
     stated answer. Refuse whole (400 badsharelinkpage270
     + errBadShareLinkPage270, no link minted, no audit
     row, nobody notified, no upstream ownership probe)
     after the login gate and before kind is read, so
     signed-out keeps its 401 and leaks nothing; stated
     garbage values on kind/path/bot themselves, the
     unknown/other-owner bot 404, the unregistered-path
     404, the missing-file 404 and a clean mint (JSON or
     form, a lone _csrf transport field) are unchanged.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form270 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form270).some((k270) => k270 !== 'kind' && k270 !== 'bot'
      && k270 !== 'path' && k270 !== '_csrf'))
    return ctx.json(400, { ok: false, error: 'badsharelinkpage270',
      message: pick('chat', ctx.lang).errBadShareLinkPage270 });
  const kind = typeof ctx.form?.kind === 'string' ? ctx.form.kind : ''; /* loop128 */
  const path = typeof ctx.form?.path === 'string' ? ctx.form.path : ''; /* loop128 */
  if ((kind !== 'dl' && kind !== 'ws') || !validDownloadPath11(path)) return ctx.json(400, { error: 'bad_request' }); /* loopcont11 */
  if (kind === 'dl') {
    const r = await gatewayDeliveries(ctx.cfg, ctx.user.id);
    if (!r) return ctx.json(502, { error: 'gateway_unreachable' });
    const files = Array.isArray(r.files) ? r.files : [];
    if (!files.some((f) => f.path === path)) return ctx.json(404, { error: 'not_found' });
  } else {
    const row11 = wsBotRow(ctx, String(ctx.form?.bot || ''));
    if (!row11) return ctx.json(404, { error: 'bot_not_found' });
    /* loopcont11: 'ws' minted dead links for nonexistent files
       ('dl' already proved registry membership). Mirror the
       bot-tool mint's existence check with the owner's ticket. */
    if (!ctx.cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
    const ticket11 = signHostedTicket(ctx.cfg, { uid: ctx.user.id, botId: row11.fw_bot_id });
    const base11 = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
    let meta11;
    try {
      meta11 = await fetch(`${base11}/api/workspace/file?path=${encodeURIComponent(path)}`, {
        headers: { 'x-bw-hosted-ticket': ticket11 || '' },
        signal: AbortSignal.timeout(15000),
      });
    } catch { return ctx.json(502, { error: 'runtime_offline' }); }
    if (meta11.status !== 200) return ctx.json(404, { error: 'file_not_found' });
  }
  const bot = kind === 'ws' && typeof ctx.form?.bot === 'string' ? ctx.form.bot : ''; /* loop128 */
  const signed = signDownloadToken(ctx.cfg, { kind, uid: ctx.user.id, path, bot });
  if (!signed) return ctx.json(503, { error: 'links_not_configured' });
  // v2 links are recorded + audit-logged so the owner can revoke them
  // before expiry; reissue mints a new link and old ones coexist until
  // they expire or are revoked (2026-12-13 download-link completion).
  recordDownloadLink(ctx.db, {
    jti: signed.jti, uid: ctx.user.id, kind, bot, path,
    expiresAt: signed.expiresAt, source: 'files-page',
  });
  return ctx.json(200, { url: `${ctx.selfOrigin}/d/${signed.token}`, expiresAt: signed.expiresAt, jti: signed.jti });
}

// POST /api/workspace/share-link/revoke { jti }: owner-only kill switch
// for a live download link. Another user's jti (or an unknown one)
// 404s identically — existence is never confirmed across accounts.
async function wsShareLinkRevoke(ctx) {
  if (!needUser(ctx)) return;
  /* loop269: this face takes only the jti field (the Mini App
     files-page client POSTs exactly {jti} as JSON with the
     CSRF token in the header, the hosted twin client sends
     the same shape to its own face, and no other client in
     the tree sends this face more; loop128 guarded stated
     garbage on jti itself), but any other stated field was
     swallowed and the link was really revoked behind
     {ok:true,revoked:true} -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated keep=/silent=/notify=, a body
     userId naming another account or a stated status beside
     a valid jti revoked with the stated part dropped and
     wrote the download_link_revoke audit row, bracket keys
     confirm[]=false / confirm[x]="0" / jti[x]=... and form
     confirm=0 / confirm[]=0 did the same, and a lone stated
     field or one beside an unknown/other-owner jti fell
     into the generic bad_request/not_found verdict with no
     stated answer. Refuse whole (400 badsharerevokepage269
     + errBadShareRevokePage269, link not revoked, no audit
     row, nobody notified) after the login gate and before
     the jti is read, so signed-out keeps its 401 and leaks
     nothing; stated garbage values on jti itself, the
     unknown/other-owner 404 and already-revoked idempotent
     200 for clean posts, a lone _csrf transport field, and
     a clean {jti} revoke are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form269 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form269).some((k269) => k269 !== 'jti' && k269 !== '_csrf'))
    return ctx.json(400, { ok: false, error: 'badsharerevokepage269',
      message: pick('chat', ctx.lang).errBadShareRevokePage269 });
  const jti = typeof ctx.form?.jti === 'string' ? ctx.form.jti : ''; /* loop128 */
  if (!jti) return ctx.json(400, { error: 'bad_request' });
  if (!revokeDownloadLink(ctx.db, { uid: ctx.user.id, jti })) {
    return ctx.json(404, { error: 'not_found' });
  }
  return ctx.json(200, { ok: true, revoked: true });
}

// Serve a buffered download honouring Range, so the in-app download
// manager can resume a share-link download instead of restarting.
function sendDownloadBuf(ctx, buf, headers) {
  /* loopnight15: this face issues no validator (no ETag/Last-Modified
     of its own), so an If-Range can never match anything we sent —
     honouring the Range anyway would splice a slice of the current
     file onto bytes of a previous version. Answer the full body. */
  const range = ctx.req.headers['if-range'] ? null
    : /^bytes=(\d*)-(\d*)$/.exec(ctx.req.headers.range || '');
  const h = { ...headers, 'Accept-Ranges': 'bytes' };
  if (range && (range[1] || range[2]) && buf.length > 0) {
    let start = 0, end = buf.length - 1;
    if (range[1]) start = parseInt(range[1], 10);
    if (range[2]) end = Math.min(parseInt(range[2], 10), buf.length - 1);
    if (!range[1] && range[2]) { start = Math.max(0, buf.length - parseInt(range[2], 10)); end = buf.length - 1; }
    if (start > end || start >= buf.length) {
      ctx.res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` }); ctx.res.end(); return;
    }
    ctx.res.writeHead(206, { ...h, 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1 });
    ctx.res.end(buf.subarray(start, end + 1)); return;
  }
  ctx.res.writeHead(200, { ...h, 'Content-Length': buf.length });
  ctx.res.end(buf);
}
function dlGonePage(ctx, status, titleKey) {
  const dict = pick('miniapp', ctx.lang);
  /* loopnight82: this standalone page guessed from the OS alone —
     a user who explicitly chose ink/light on the site got the
     opposite grade (white flash) here. The bw_theme cookie is the
     explicit choice; only its absence follows the system. */
  const pref82 = ctx.cookies && ctx.cookies.bw_theme;
  const theme82 = pref82 === 'ink' ? 'dark' : pref82 === 'light' ? 'light' : 'system';
  const tc82 = theme82 === 'dark' ? '<meta name="theme-color" content="#101010">'
    : theme82 === 'light' ? '<meta name="theme-color" content="#F3F3F3">'
    : '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F3F3F3"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101010">';
  const body = `<!DOCTYPE html>
<html lang="${htmlLang(ctx.lang)}"${langDir(ctx.lang) === 'rtl' ? ' dir="rtl"' : ''} data-theme="${theme82}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
${tc82}
<title>${esc(dict[titleKey] || dict.dlInvalidT)} · Bot Work</title><style>html{-webkit-text-size-adjust:100%;text-size-adjust:100%}:root{color-scheme:light}html[data-theme="light"]{color-scheme:light}html[data-theme="dark"]{color-scheme:dark}body{background:#F3F3F3;color:#181818}html[data-theme="dark"] body{background:#101010;color:#EEEEEE}html[data-theme="dark"] p{color:#C2C2C2!important}@media (prefers-color-scheme:dark){:root{color-scheme:light dark}html[data-theme="system"] body{background:#101010;color:#EEEEEE}html[data-theme="system"] p{color:#C2C2C2!important}}@media print{body{background:#FFFFFF!important;color:#181818!important}html[data-theme] p{color:#181818!important}}</style></head>
<body style="font:15px/1.6 -apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;padding:48px calc(20px + env(safe-area-inset-right,0px)) calc(48px + env(safe-area-inset-bottom,0px)) calc(20px + env(safe-area-inset-left,0px));max-width:520px;margin:0 auto">
<h1 style="font-size:19px">${esc(dict[titleKey] || dict.dlInvalidT)}</h1>
<p style="color:#6F685B">${esc(dict.dlGoneBody)}</p>
</body></html>`;
  return ctx.html(status, body);
}

// GET /d/<token>: bearer download, no session. The token names exactly
// one file; fetch-time ownership is enforced again downstream (gateway
// registry for 'dl', hosted_bots slot + hosted ticket for 'ws').
async function dlDownload(ctx, m) {
  const v = verifyDownloadToken(ctx.cfg, m[1]);
  if (!v.ok) {
    if (v.reason === 'expired') return dlGonePage(ctx, 410, 'dlExpiredT');
    return dlGonePage(ctx, 404, 'dlInvalidT');
  }
  const p = v.payload;
  // v2 links carry a jti: the registry row is the revocation gate
  // (legacy v1 tokens have no row and simply run out their ≤72h).
  if (p.v === 2) {
    const rowState = checkDownloadLinkRow(ctx.db, p);
    if (rowState === 'revoked') return dlGonePage(ctx, 410, 'dlRevokedT');
    if (rowState !== 'ok') return dlGonePage(ctx, 404, 'dlInvalidT');
  }
  if (p.k === 'dl') {
    const r = await gatewayDeliveryDownload(ctx.cfg, p.u, p.p);
    if (!r) return ctx.json(502, { error: 'gateway_unreachable' });
    if (r.status !== 200) return dlGonePage(ctx, 404, 'dlInvalidT');
    const headers = pureDownloadHeaders(r.contentType, r.contentDisposition); /* loopcont30 */
    return sendDownloadBuf(ctx, r.buf, headers);
  }
  // 'ws': resolve the owner's slot and fetch with a fresh hosted ticket,
  // exactly like the session-gated workspace download.
  if (!ctx.cfg.hostedTicketKey) return ctx.json(503, { error: 'hosted_not_configured' });
  const row = ctx.db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
    .get(Number(p.u), p.b);
  if (!row) return dlGonePage(ctx, 404, 'dlInvalidT');
  const ticket = signHostedTicket(ctx.cfg, { uid: Number(p.u), botId: row.fw_bot_id });
  const base = String(ctx.cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  let up;
  try {
    up = await fetch(`${base}/api/workspace/download?path=${encodeURIComponent(p.p)}`, {
      headers: { 'x-bw-hosted-ticket': ticket || '' },
      signal: AbortSignal.timeout(60000),
    });
  } catch { return ctx.json(502, { error: 'runtime_offline' }); }
  if (up.status !== 200) return dlGonePage(ctx, 404, 'dlInvalidT');
  const buf = Buffer.from(await up.arrayBuffer());
  const headers = pureDownloadHeaders(up.headers.get('content-type'), up.headers.get('content-disposition')); /* loopcont30 */
  return sendDownloadBuf(ctx, buf, headers);
}

// ---------- Bot backend ----------
// web_app buttons hang only on private chats and menus (design section 0: channel posts reject web_app buttons; never stuff them into channels).
const openAppMarkup = (dict, url, startapp = '') => ({
  inline_keyboard: [[{ text: dict.bot.openApp, web_app: { url: startapp ? `${url}?startapp=${encodeURIComponent(startapp)}` : url } }]],
});

function boundUserOf(db, tgId) {
  const link = db.prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_uid = ?").get(String(tgId));
  if (!link) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(link.user_id);
}

async function botStart(ctx, chatId, from, dict) {
  const cfg = ctx.cfg;
  const appUrl = `${ctx.selfOrigin}/`;
  await tgApi(cfg, 'setChatMenuButton', {
    chat_id: chatId,
    menu_button: { type: 'web_app', text: dict.bot.openApp, web_app: { url: appUrl } },
  });
  const user = boundUserOf(ctx.db, from.id);
  const name = user ? (user.display_name || user.email || '') : '';
  const text = user
    ? `${dict.bot.startBound.replace('{name}', () => name)}\n${dict.bot.appCard}`
    : dict.bot.startUnbound;
  await tgApi(cfg, 'sendMessage', { chat_id: chatId, text, reply_markup: openAppMarkup(dict, appUrl) });
}

async function botStatusCmd(ctx, chatId, dict) {
  let lines;
  try {
    const health = await fwCall(ctx.cfg, '/api/health');
    if (health.status !== 200) throw new Error('offline');
    const sessions = await fwCall(ctx.cfg, '/api/sessions');
    const pending = await fwCall(ctx.cfg, '/api/interrupts?status=pending');
    const list = sessions.json?.sessions || [];
    lines = [
      dict.bot.statusOnline,
      dict.bot.statusRunning.replace('{n}', String(list.filter(s => s.status === 'running' || s.status === 'waiting').length)),
      dict.bot.statusPending.replace('{n}', String((pending.json?.interrupts || []).length)),
    ];
  } catch {
    lines = [dict.bot.statusOffline];
  }
  await tgApi(ctx.cfg, 'sendMessage', { chat_id: chatId, text: lines.join('\n'), reply_markup: openAppMarkup(dict, `${ctx.selfOrigin}/`) });
}

async function botPendingCmd(ctx, chatId, dict, lang) {
  const appUrl = `${ctx.selfOrigin}/`;
  let list = [];
  try {
    const r = await fwCall(ctx.cfg, '/api/interrupts?status=pending');
    if (r.status === 200 && Array.isArray(r.json?.interrupts)) list = r.json.interrupts;
  } catch { list = []; }
  if (!list.length) {
    return tgApi(ctx.cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.pendingEmpty, reply_markup: openAppMarkup(dict, appUrl) });
  }
  const rows = list.slice(0, 10).map(iv => {
    const waited = dict.bot.waitedWord.replace('{dur}', fmtDur(Date.now() - Number(iv.openedAt || Date.now())));
    return [{ text: `${summarizeInterrupt(dict, iv)} · ${waited}`, web_app: { url: `${appUrl}?startapp=${encodeURIComponent(`pending_${iv.interruptId}`)}` } }];
  });
  return tgApi(ctx.cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.pendingT, reply_markup: { inline_keyboard: rows } });
}

async function handleTgUpdate(ctx, update) {
  const cfg = ctx.cfg;
  // —— callback_query (/unbind second confirmation) ——
  const cbq = update?.callback_query;
  if (cbq) {
    const lang = mapTgLang(cbq.from?.language_code);
    const dict = pick('miniapp', lang);
    const chatId = cbq.message?.chat?.id;
    const messageId = cbq.message?.message_id;
    const user = boundUserOf(ctx.db, cbq.from?.id);
    if (cbq.data === 'unbind:yes' || cbq.data === 'unbind:no') {
      /* loop151: a stale unbind:yes (already unlinked — double tap,
         old confirm card) fell through to a bare callback answer and
         the card kept its buttons forever; an editMessageText failure
         (message too old) was discarded the same way. The desired
         state is already true for yes, so say done; if the edit
         cannot land, send the verdict as a fresh message. */
      if (cbq.data === 'unbind:yes' && user) unbindTelegram(ctx.db, user.id);
      const verdict151 = cbq.data === 'unbind:yes' ? dict.bot.unbindDone : dict.bot.unbindKept;
      await tgApi(cfg, 'answerCallbackQuery', { callback_query_id: cbq.id });
      let edited151 = false;
      if (chatId && messageId) {
        const er151 = await tgApi(cfg, 'editMessageText', { chat_id: chatId, message_id: messageId, text: verdict151 });
        edited151 = Boolean(er151 && er151.ok);
      }
      if (!edited151 && chatId) await tgApi(cfg, 'sendMessage', { chat_id: chatId, text: verdict151 });
    } else {
      await tgApi(cfg, 'answerCallbackQuery', { callback_query_id: cbq.id });
    }
    return;
  }
  const msg = update?.message;
  if (!msg || !msg.chat || !msg.from) return;
  const lang = mapTgLang(msg.from.language_code);
  const dict = pick('miniapp', lang);
  const chatId = msg.chat.id;
  const text = String(msg.text || '').trim();
  const isCommand = text.startsWith('/');
  // Groups: reply with a single "please use a private chat" line; never hang the complex web_app surface (design section 3.2 product policy)
  if (msg.chat.type !== 'private') {
    if (isCommand) await tgApi(cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.groupHint });
    return;
  }
  if (!isCommand) {
    await tgApi(cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.hintText, reply_markup: openAppMarkup(dict, `${ctx.selfOrigin}/`) });
    return;
  }
  const cmd = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const appUrl = `${ctx.selfOrigin}/`;
  if (cmd === '/start' || cmd === '/app') {
    if (cmd === '/start') return botStart(ctx, chatId, msg.from, dict);
    return tgApi(cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.appCard, reply_markup: openAppMarkup(dict, appUrl) });
  }
  if (cmd === '/status') return botStatusCmd(ctx, chatId, dict);
  if (cmd === '/pending') return botPendingCmd(ctx, chatId, dict, lang);
  if (cmd === '/bind') {
    const user = boundUserOf(ctx.db, msg.from.id);
    const text2 = user
      ? dict.bot.bindBound.replace('{name}', () => user.display_name || user.email || '')
      : dict.bot.bindUnbound;
    return tgApi(cfg, 'sendMessage', { chat_id: chatId, text: text2, reply_markup: openAppMarkup(dict, appUrl) });
  }
  if (cmd === '/unbind') {
    const user = boundUserOf(ctx.db, msg.from.id);
    if (!user) return tgApi(cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.bindUnbound, reply_markup: openAppMarkup(dict, appUrl) });
    return tgApi(cfg, 'sendMessage', {
      chat_id: chatId,
      text: dict.bot.unbindAsk.replace('{name}', () => user.display_name || user.email || ''),
      reply_markup: { inline_keyboard: [[
        { text: dict.bot.unbindYes, callback_data: 'unbind:yes' },
        { text: dict.bot.unbindNo, callback_data: 'unbind:no' },
      ]] },
    });
  }
  if (cmd === '/help') {
    const lines = [
      dict.bot.helpT,
      '/start · /app · /status · /pending · /bind · /unbind · /help',
      `${dict.bot.helpOpen} ${ctx.links.help}`,
    ];
    return tgApi(cfg, 'sendMessage', { chat_id: chatId, text: lines.join('\n'), reply_markup: openAppMarkup(dict, appUrl) });
  }
  return tgApi(cfg, 'sendMessage', { chat_id: chatId, text: dict.bot.unknownCmd });
}

async function tgWebhook(ctx, m) {
  const secret = ctx.cfg.telegramWebhookSecret || '';
  // Random segment or token unconfigured: the bot backend sleeps; the endpoint has the same shape as nonexistent (404)
  if (!secret || !botConfigured(ctx.cfg)) return ctx.text(404, 'not found');
  const given = Buffer.from(String(m[1] || ''), 'utf8');
  const expected = Buffer.from(secret, 'utf8');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return ctx.text(404, 'not found');
  try { await handleTgUpdate(ctx, ctx.form || {}); }
  catch (e) { console.error('[botswork-sites] tg webhook failed', e); }
  return ctx.json(200, { ok: true });
}

// Webhook registration (best-effort once at startup): point the webhook at the app subdomain's random-segment path.
// Failure does not block startup (TG-side reachability belongs to the deployment surface; verified at B5 acceptance).
export async function registerTgWebhook(cfg) {
  const secret = cfg.telegramWebhookSecret || '';
  if (!secret || !botConfigured(cfg)) return { skipped: 'not_configured' };
  const url = `https://app.${String(cfg.rootDomain || 'botswork.me').toLowerCase()}/tg/hook/${secret}`;
  const r = await tgApi(cfg, 'setWebhook', { url, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
  return { ok: r.ok, description: r.description || r.error || '' };
}

// Phase 4 Mini App store: catalog for bound/signed-in users only
// (store stays login-only, publicly hidden). Digital goods check out
// with Telegram Stars inside the store bot; card payment continues on
// the web store. No prices/stock are invented: live product rows only.
function miniStore(ctx) {
  if (!needUser(ctx)) return;
  const products = listProducts(ctx.db, { onSaleOnly: true }).slice(0, 100).map((p) => {
    const copy = productCopy(ctx.db, p, ctx.lang);
    const price = Number(p.price) || 0;
    return {
      id: p.id, name: copy.name || p.name,
      description: String(copy.description || p.description || '').slice(0, 300),
      price, currency: p.currency || 'USDT',
      stars: Math.max(1, Math.ceil(price * 50)),
      soldOut: freshStock(p) === 0,
      category: p.category || '',
    };
  });
  const root = String(ctx.cfg.rootDomain || 'botswork.me').toLowerCase();
  return ctx.json(200, {
    products,
    cryptoEnabled: nowPaymentsEnabled(ctx.cfg), /* loopcont3 */
    storeBotUrl: 'https://t.me/storehubapp',
    webStoreUrl: `https://store.${root}/`,
  });
}
// Phase 6 Mini App store library: the signed-in user's own orders
// (receipts). Login-only like the catalog; foreign orders never listed.
function miniStoreOrders(ctx) {
  if (!needUser(ctx)) return;
  let rows = [];
  try {
    rows = ctx.db.prepare(`SELECT order_no, product_name, quantity, amount, currency, status, created_at
      FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`).all(ctx.user.id);
  } catch { rows = []; }
  return ctx.json(200, { orders: rows.map((r) => ({ orderNo: r.order_no, product: r.product_name,
    quantity: r.quantity, amount: r.amount, currency: r.currency, status: r.status, createdAt: r.created_at })) });
}


// loopcont2: miniapp cart merged checkout (one group, one payment).
async function miniCartCheckout(ctx) {
  if (!needUser(ctx)) return;
  /* loop272: this face takes only productIds/idempotencyKey/
     expectedTotal (the Mini App cart client POSTs exactly
     {productIds, idempotencyKey, expectedTotal} as JSON, CSRF
     in the header, and no other client in the tree sends this
     face more; loop197 guarded stated garbage on those three
     fields themselves and loop271 the cart-pay twin's other
     stated fields, but neither guarded other stated fields
     here), yet any other stated field was swallowed and
     pending cart orders were really created behind ok:true --
     JSON confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId naming another
     account, a stated amount=/currency=/quantity= beside
     valid productIds/idempotencyKey/expectedTotal created the
     pending orders (with lookup passwords) and wrote the
     checkout audit row with the stated part dropped, bracket
     keys confirm[]=false / confirm[x]="0" / amount[x]=...
     and form confirm=0 / confirm[]=0 did the same, and a
     lone stated field or one beside an unknown product, a
     wrong expectedTotal or garbage known-field values fell
     into the generic bad_cart/not_found/price_changed/
     badminicartcheckout197 verdict with no stated answer.
     Refuse whole (400 badminicartcheckoutpage272 +
     errBadMiniCartCheckoutPage272, no orders created, no
     audit row, nobody notified, no lookup passwords minted)
     after the login gate and before the loop197 check, so
     signed-out keeps its 401 and leaks nothing and
     productIds[/idempotencyKey[/expectedTotal[ bracket keys
     keep their badminicartcheckout197 verdict; stated
     garbage values on the three known fields themselves,
     absent/garbage ids (bad_cart), unknown product
     (not_found), wrong finite total (price_changed),
     idempotency replay/conflict and a clean checkout (JSON,
     a lone _csrf transport field; a clean form body keeps
     its badminicartcheckout197, productIds being no array
     there) are unchanged.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form272 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form272).some((k272) => k272 !== 'productIds'
      && k272 !== 'idempotencyKey' && k272 !== 'expectedTotal'
      && k272 !== '_csrf'
      && !k272.startsWith('productIds[')
      && !k272.startsWith('idempotencyKey[')
      && !k272.startsWith('expectedTotal[')))
    return ctx.json(400, { ok: false, error: 'badminicartcheckoutpage272',
      code: 'badminicartcheckoutpage272',
      message: pick('chat', ctx.lang).errBadMiniCartCheckoutPage272 });
  /* loop197: loop196 refused stated garbage on the cart-pay face,
     but the cart-checkout face still coerced it -- productIds
     [[id]]/[true] elements were Number()-folded, idempotencyKey
     ["k"]/123/true/{} String()-folded and expectedTotal
     [total]/[[total]] Number()-folded, all really creating
     pending orders behind ok:true; expectedTotal {}/"abc" made
     Number() NaN so the price_changed comparison never fired and
     orders were created with the price check bypassed; bracket
     keys (productIds[]=x / idempotencyKey[]=x /
     expectedTotal[]=x) beside valid values were ignored while
     checkout went through, and stated null/{}/123 shapes fell
     into the generic bad_cart/price_changed. Refuse whole
     (badminicartcheckout197, no orders created) after the login
     gate; valid JSON shapes (productIds array of number/string
     ids, string idempotencyKey, number/string finite
     expectedTotal), absent fields (bad_cart / random group / no
     price check), garbage-string ids (bad_cart), unknown product
     (not_found), wrong finite total (price_changed) and
     signed-out are unchanged. The Mini App always sends JSON
     productIds:number[], idempotencyKey:string,
     expectedTotal:number. */
  const form197 = ctx.form || {};
  const bad197 = ['productIds', 'idempotencyKey', 'expectedTotal'].some((fk197) =>
        Object.keys(form197).some((k197) => k197.startsWith(fk197 + '[')))
    || (form197.productIds !== undefined
        && (!Array.isArray(form197.productIds)
          || form197.productIds.some((v197) =>
            typeof v197 !== 'number' && typeof v197 !== 'string')))
    || (form197.idempotencyKey !== undefined
        && typeof form197.idempotencyKey !== 'string')
    || (form197.expectedTotal !== undefined
        && ((typeof form197.expectedTotal !== 'number'
              && typeof form197.expectedTotal !== 'string')
          || String(form197.expectedTotal).trim() === ''
          || !Number.isFinite(Number(form197.expectedTotal))));
  if (bad197)
    return ctx.json(400, { ok: false, error: 'badminicartcheckout197', code: 'badminicartcheckout197',
      message: pick('chat', ctx.lang).errBadMiniCartCheckout197 });
  const env = { db: ctx.db, cfg: ctx.cfg, lang: ctx.lang, fetchImpl: ctx.fetch };
  const r = await createCartCheckout(env, ctx.user.id, {
    productIds: ctx.form?.productIds, idempotencyKey: ctx.form?.idempotencyKey,
    expectedTotal: ctx.form?.expectedTotal,
  });
  return ctx.json(r.ok ? 200 : 400, r);
}
async function miniCartPay(ctx) {
  if (!needUser(ctx)) return;
  /* loop271: this face takes only group/method (the Mini App
     cart client POSTs exactly {group, method} as JSON for the
     balance/card/crypto legs, CSRF in the header, and no other
     client in the tree sends this face more; loop196 guarded
     stated garbage on group/method themselves and loop197 the
     checkout twin's values, but neither guarded other stated
     fields), yet any other stated field was swallowed and the
     wallet balance was really spent behind ok:true -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId naming another
     account, a stated amount=/currency= beside a valid
     group/method:'balance' debited the wallet, advanced the
     cart orders and wrote the payment audit rows with the
     stated part dropped, bracket keys confirm[]=false /
     confirm[x]="0" / amount[x]=... and form confirm=0 /
     confirm[]=0 did the same, a stated field beside a
     card/crypto method reached those legs' verdicts, and a
     lone stated field or one beside an unknown/other-owner
     group or a garbage method fell into the generic
     bad_method/not_found verdict with no stated answer.
     Refuse whole (400 badminicartpaypage271 +
     errBadMiniCartPayPage271, wallet and orders untouched,
     no audit row, nobody notified, no card/crypto leg
     reached) after the login gate and before the loop196
     check, so signed-out keeps its 401 and leaks nothing and
     group[/method[ bracket keys keep their
     badminicartpay196 verdict; stated garbage values on
     group/method themselves, garbage/absent method
     (bad_method), absent/unknown/other-owner group
     (not_found), card/crypto-unavailable, insufficient
     balance and a clean pay (JSON or form, a lone _csrf
     transport field) are unchanged. Non-object/malformed
     JSON bodies are folded to {} by readBody in server.js
     (outside this tree) and stay indistinguishable from
     empty. */
  const form271 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form271).some((k271) => k271 !== 'group' && k271 !== 'method'
      && k271 !== '_csrf'
      && !k271.startsWith('group[') && !k271.startsWith('method[')))
    return ctx.json(400, { ok: false, error: 'badminicartpaypage271',
      code: 'badminicartpaypage271',
      message: pick('chat', ctx.lang).errBadMiniCartPayPage271 });
  /* loop196: loop195 refused stated garbage on the /ai chat face,
     but the Mini App cart-pay face still coerced it -- method
     ["balance"]/[["balance"]] and group ["<group>"]/[["<group>"]]
     were String()-folded and really spent the wallet balance
     behind ok:true, bracket keys (method[]=x / group[]=x) beside
     valid values were ignored while the payment went through,
     and stated null/true/{}/123 method/group fell into the
     generic bad_method/not_found. Refuse whole
     (badminicartpay196, wallet and orders untouched) after the
     login gate; valid JSON/form strings, absent/garbage-string
     method (bad_method), absent/unknown group (not_found),
     card/crypto-unavailable, insufficient balance and signed-out
     are unchanged. The Mini App always sends JSON strings
     group/method. */
  const form196 = ctx.form || {};
  if (['method', 'group'].some((fk196) =>
        Object.keys(form196).some((k196) => k196.startsWith(fk196 + '['))
        || (form196[fk196] !== undefined && typeof form196[fk196] !== 'string')))
    return ctx.json(400, { ok: false, error: 'badminicartpay196', code: 'badminicartpay196',
      message: pick('chat', ctx.lang).errBadMiniCartPay196 });
  const env = { db: ctx.db, cfg: ctx.cfg, lang: ctx.lang, fetchImpl: ctx.fetch };
  const method = String(ctx.form?.method || '');
  const group = String(ctx.form?.group || '');
  let r;
  if (method === 'balance') r = await payCartWithBalance(env, ctx.user.id, group);
  else if (method === 'card' || method === 'wechat' || method === 'alipay') r = await payCartWithCard(env, ctx.user.id, group, method);
  else if (method === 'crypto') r = await payCartWithCrypto(env, ctx.user.id, group); /* loopcont3 */
  else return ctx.json(400, { ok: false, error: 'bad_method' });
  return ctx.json(r.ok ? 200 : 400, r);
}

// ---------- Route table ----------
export const appRoutes = [
  ['GET', /^\/(miniapp)?$/, (ctx) => ctx.html(200, miniappShell(ctx))],
  // In-house human-verification challenge refresh (T-45): after a failed bind-form submission the SPA fetches a fresh challenge (tokens are one-time; the old challenge is consumed).
  ['GET', /^\/api\/human\/challenge$/, (ctx) => {
    const ch = issueChallenge(ctx.db, ctx.cfg, ctx.ip);
    if (!ch) return ctx.json(404, { error: 'human_disabled' });
    return ctx.json(200, { token: ch.token, a: ch.a, op: ch.op, b: ch.b });
  }],
  ['POST', /^\/tg\/auth$/, tgAuth],
  ['POST', /^\/tg\/bind\/login$/, tgBindLogin],
  ['POST', /^\/tg\/bind\/code$/, tgBindCode],
  ['POST', /^\/tg\/bind\/verify$/, tgBindVerify],
  ['POST', /^\/tg\/unbind$/, tgUnbind],
  ['GET', /^\/tg\/status$/, tgStatus],
  ['GET', /^\/api\/store$/, miniStore],
  ['GET', /^\/api\/store\/orders$/, miniStoreOrders],
  ['POST', /^\/api\/store\/cart\/checkout$/, miniCartCheckout],
  ['POST', /^\/api\/store\/cart\/pay$/, miniCartPay],
  ['GET', /^\/tg\/prefs$/, tgPrefsGet],
  ['POST', /^\/tg\/prefs$/, tgPrefsPost],
  ['POST', /^\/tg\/hook\/([^/]+)$/, tgWebhook],
  // —— Framework proxy surface (whitelist, session-gated) ——
  ['GET', /^\/api\/health$/, proxy()],
  ['GET', /^\/api\/catalog$/, proxy()],
  ['GET', /^\/api\/sessions$/, sessionsListProxy],
  ['POST', /^\/api\/sessions$/, sessionCreateProxy320], /* loop320 */
  ['GET', /^\/api\/sessions\/[^/]+\/state$/, sessionStateProxy],
  ['POST', /^\/api\/sessions\/[^/]+\/state$/, proxy()],
  ['GET', /^\/api\/sessions\/[^/]+\/events$/, proxy({ stream: true })],
  ['POST', /^\/api\/sessions\/[^/]+\/runs$/, runCreateProxy321], /* loop321 */
  ['POST', /^\/api\/sessions\/[^/]+\/runs\/[^/]+\/cancel$/, runCancelProxy316], /* loop316 */
  ['GET', /^\/api\/interrupts$/, interruptsProxy],
  ['POST', /^\/api\/interrupts\/[^/]+\/resume$/, proxy()],
  ['GET', /^\/api\/attachments\/[^/]+$/, proxy()],
  // —— Workspace linkage surface (ticketed handlers, not the raw proxy) ——
  ['GET', /^\/api\/workspace\/bots$/, wsBots],
  ['GET', /^\/api\/workspace\/list$/, (ctx) => wsCall(ctx, 'list')],
  ['GET', /^\/api\/workspace\/download$/, (ctx) => wsCall(ctx, 'download')],
  ['DELETE', /^\/api\/workspace\/file$/, wsDeleteFile],
  ['GET', /^\/api\/workspace\/usage$/, wsUsage],
  ['GET', /^\/api\/workspace\/deliveries$/, wsDeliveries],
  ['GET', /^\/api\/workspace\/deliveries\/download$/, wsDeliveryDownload],
  ['POST', /^\/api\/workspace\/share-link$/, wsShareLink],
  ['POST', /^\/api\/workspace\/share-link\/revoke$/, wsShareLinkRevoke],
  // Timed download links: bearer route, deliberately outside the
  // session-gated workspace surface (the token is the credential).
  ['GET', /^\/d\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/, dlDownload],
  ['POST', /^\/api\/sessions\/[^/]+\/browsers\/[^/]+\/viewer-link$/, browserViewerLinkProxy317], /* loop317 */
  ['POST', /^\/api\/sessions\/[^/]+\/browsers\/[^/]+\/stop$/, browserStopProxy318], /* loop318 */
  ['POST', /^\/api\/sessions\/[^/]+\/browsers\/[^/]+\/control$/, browserControlProxy319], /* loop319 */
  ['GET', /^\/viewer\/[^/]+$/, proxy()],
];
