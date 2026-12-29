// Linker hub page (T-170 phase 1, design linker-hub-design-2026-12-01
// §2): the account-level "连接器 (MCP) / Connectors" surface — one place that
// answers "what have I connected". Three sections: my MCP connections
// (site book, src/connectors.js), my A2A agents (the framework
// registry,收编 from the per-bot settings editor onto the gateway's
// existing /agent/hosted/external-agents routes), and the platform
// directory (verified MCP presets + custom-add entries; Google/GitHub
// OAuth connectors are phase 2 and are labelled as such, per the
// 2026-12-01 ruling).
//
// The page is a server-rendered shell; all data moves through
// public/connectors.js against the hosted gateway APIs (session +
// CSRF, same discipline as the chat surface). Copy lives in the
// 'connectors' i18n namespace, all 15 languages (loopcont23 migrated
// the old zh/en in-module table).
import { page, esc, ASSET_V } from './chrome.js';
import { MCP_DIRECTORY_PRESETS } from './connectors.js';
import { pick } from './i18n.js';

export function connectorsPage(ctx) {
  const c = pick('connectors', ctx.lang); /* loopcont23: full 15-language page */
  const { links } = ctx;
  const presets = MCP_DIRECTORY_PRESETS.map((p) => {
    const oauth38 = p.authKind === 'oauth';
    const note38 = oauth38 ? c.presetOauth : p.authKind === 'api-key' ? c.presetApiKey : p.authKind === 'none' ? (c.presetNoCred || '') : p.needsCredential ? c.presetNeedsToken : ''; /* loopcont39 */
    return `
    <div class="card lk-preset" style="margin-top:10px">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">
        <div><strong>${esc(p.name)}</strong> <span class="lk-badge lk-badge-ok">${esc(c.verified)}</span>${(oauth38 || p.guideOnly) ? ` <span class="lk-badge">${esc(c.presetNotConnected)}</span>` : ''}<!-- loopcont42: comment was inside the template and rendered on every preset card -->
        <div class="small mut mono" style="word-break:break-all">${esc(p.url)}</div>
        ${note38 ? `<div class="small mut">${esc(note38)}</div>` : ''}
        ${p.restrictedNetwork ? `<div class="small mut">${esc(c.presetRestricted)}</div>` : ''}
        ${p.guideUrl ? `<div class="small"><a href="${esc(p.guideUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.presetGuide)}</a></div>` : ''}</div>
        ${(oauth38 || p.guideOnly) ? '' : `<button class="btn" type="button" data-preset="${esc(p.id)}" data-name="${esc(p.name)}" data-url="${esc(p.url)}">${esc(c.presetAdd)}</button>`}
      </div>
    </div>`;
  }).join('');
  const body = `<div class="wrap" style="padding-top:56px;max-width:860px">
    <p class="kicker">BOT WORK · CONNECTORS</p>
    <h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px">${esc(c.title)}</h1>
    <p class="lede">${esc(c.sub)}</p>
    <p class="small mut" style="line-height:1.7">${esc(c.boundary)}</p>
    <p class="small" style="margin-top:6px"><a href="${esc(links.docs)}/connect">${esc(c.connectGuide)}</a></p>
    <p class="small mut">${esc(c.connectedApps)}</p>
    <div class="lk-addmenu-wrap">
      <button class="btn primary" type="button" id="lkAddMenuBtn" aria-haspopup="menu" aria-expanded="false">${esc(c.addMenu)}<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      <div class="lk-addmenu" id="lkAddMenu" role="menu" hidden>
        <a role="menuitem" href="#lkDir" data-lk-add="dir"><span>${esc(c.addDir)}</span><small>${esc(c.addDirSub)}</small></a>
        <a role="menuitem" href="#lkAddCard" data-lk-add="url"><span>${esc(c.addUrl)}</span><small>${esc(c.addUrlSub)}</small></a>
        <a role="menuitem" href="#lkA2aCard" data-lk-add="a2a"><span>${esc(c.addA2a)}</span><small>${esc(c.addA2aSub)}</small></a>
      </div>
    </div>

    <h2 class="sec" style="margin-top:34px">${esc(c.mcpH)}</h2>
    <p class="small mut" id="lkCapLine"></p>
    <div id="lkMcpList"><p class="small mut" role="status" aria-busy="true">${esc(c.loading)}</p><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div></div><!-- loop109: cold-load skeleton, connectors.js arms the 15s slow retry -->

    <div class="card lk-anchor" id="lkAddCard" style="margin-top:16px">
      <h3 style="margin:0 0 10px">${esc(c.addMcp)}</h3>
      <form id="lkAddForm" autocomplete="off">
        <div class="field"><label for="lkName">${esc(c.fName)}</label><input id="lkName" type="text" maxlength="120" autocomplete="off" placeholder="${esc(c.fNamePh)}"></div>
        <div class="field"><label for="lkUrl">${esc(c.fUrl)}</label><input id="lkUrl" type="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="${esc(c.fUrlPh)}"></div>
        <div class="field"><label for="lkCred">${esc(c.fCred)}</label><input id="lkCred" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(c.fCredPh)}"></div>
        <input id="lkOrigin" type="hidden" value="custom">
        <p class="small" id="lkAddErr" style="color:var(--danger,#c0392b);margin:6px 0" hidden></p>
        <div class="btnrow"><button class="btn primary" type="submit" id="lkAddBtn">${esc(c.add)}</button></div>
      </form>
      <p class="small mut" style="line-height:1.7;margin-top:10px">${esc(c.permNote)}</p>
      <p class="small mut" style="line-height:1.7">${esc(c.costNote)}</p>
      <p class="small mut" style="line-height:1.7">${esc(c.unverifiedNote)}</p>
      <p class="small mut" style="line-height:1.7">${esc(c.httpWarn)}</p>
    </div>

    <h2 class="sec" style="margin-top:34px">${esc(c.a2aH)}</h2>
    <div id="lkA2aList"><p class="small mut" role="status" aria-busy="true">${esc(c.loading)}</p><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div><div class="skl" aria-hidden="true" style="height:56px;margin-top:8px"></div></div><!-- loop109 -->
    <div class="card lk-anchor" id="lkA2aCard" style="margin-top:16px">
      <h3 style="margin:0 0 10px">${esc(c.a2aAdd)}</h3>
      <form id="lkA2aForm" autocomplete="off">
        <div class="field"><input id="lkA2aName" type="text" maxlength="120" autocomplete="off" placeholder="${esc(c.a2aNamePh)}" aria-label="${esc(c.a2aNamePh)}"></div>
        <div class="field"><input id="lkA2aCardUrl" type="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="${esc(c.a2aCardPh)}" aria-label="${esc(c.a2aCardPh)}"></div>
        <div id="lkA2aPreview"></div>
        <p class="small" id="lkA2aErr" style="color:var(--danger,#c0392b);margin:6px 0" hidden></p>
        <div class="btnrow"><button class="btn" type="button" id="lkA2aPreviewBtn">${esc(c.a2aPreview)}</button><button class="btn primary" type="submit" id="lkA2aAddBtn">${esc(c.a2aRegister)}</button></div>
      </form>
    </div>

    <h2 class="sec lk-anchor" id="lkDir" style="margin-top:34px">${esc(c.dirH)}</h2>
    <h3 style="margin-top:14px">${esc(c.dirMcpH)}</h3>
    ${presets}
    <h3 style="margin-top:20px">${esc(c.oauthH)}</h3>
    <div class="card" style="margin-top:10px">
      <p style="margin:0"><strong>Google</strong> · <strong>GitHub</strong></p>
      <p class="small mut" style="margin:6px 0 0;line-height:1.7">${esc(c.oauthNote)}</p>
    </div>
    <p class="small mut" style="margin-top:14px;line-height:1.7">${esc(c.dirA2aNote)}</p>
  </div>
  <script>window.BW_LINKER=${JSON.stringify({ ...c, stateTimeout: pick('chat', ctx.lang).stateTimeout || '' }).replace(/</g, '\\u003c')};window.BW_USER=${JSON.stringify(ctx.user ? String(ctx.user.id) : 'anon')};</script><!-- loop109: slow-line copy borrowed from chat dict, zero new i18n -->
  <script src="/connectors.js?v=${ASSET_V}" defer></script>`;
  return page({ ...ctx, site: 'chat', title: `${c.title} · Bot Work`, desc: c.sub, body, path: '/connectors' });
}
