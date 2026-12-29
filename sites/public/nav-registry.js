/* BotWork navigation registry (2026-12-16, entry-IA P1).
   One record per destination: label key, icon name, scope, canonical
   landing, search aliases, allowed surfaces and depth budget.
   Settings rows, the "+" panel annotation and the command palette
   all resolve through BwNav.navigate(id) — never by copying a DOM
   id into another surface (that is how MCP rows landed in the
   plugin market). Canonical type 'element' clicks the one real
   control that owns the destination; 'href' goes to the page. */
(function () {
  'use strict';
  var D = [
    { id: 'connectors', labelKey: 'panelLinker', icon: 'link', scope: 'account', canonical: { type: 'href', target: '/connectors' }, aliases: 'mcp connectors linker a2a 连接器 链接器', surfaces: ['panel', 'settings', 'tool-centre', 'cmdk', 'tool-status'], depth: 2, daily: true },
    { id: 'plugins', labelKey: 'panelPlugins', icon: 'plug', scope: 'account', canonical: { type: 'element', target: 'agPanelPlugins' }, aliases: 'plugins plugin market 插件 插件市场', surfaces: ['panel', 'settings', 'cmdk', 'drawer'], depth: 2, daily: true },
    { id: 'skills', labelKey: 'panelSkills', icon: 'sparkle', scope: 'assistant', canonical: { type: 'element', target: 'agPanelSkills' }, aliases: 'skills skill 技能', surfaces: ['panel', 'settings', 'cmdk', 'assistant'], depth: 2, daily: true },
    { id: 'tool-centre', labelKey: 'tcT', icon: 'grid', scope: 'assistant', canonical: { type: 'element', target: 'agPanelTools' }, aliases: 'tools tool centre center 工具 工具中心', surfaces: ['panel', 'settings', 'assistant'], depth: 2, daily: true },
    { id: 'store', labelKey: 'panelStore', icon: 'bag', scope: 'account', canonical: { type: 'element', target: 'agPanelStore' }, aliases: 'store shop 商店', surfaces: ['panel', 'drawer', 'cmdk'], depth: 2, daily: true },
    { id: 'schedule', labelKey: 'panelSched', icon: 'calendar', scope: 'assistant', canonical: { type: 'element', target: 'agPanelSched' }, aliases: 'schedule scheduled 定时', surfaces: ['panel', 'settings', 'cmdk'], depth: 2, daily: true },
    { id: 'commands', labelKey: 'panelCmds', icon: 'terminal', scope: 'session', canonical: { type: 'element', target: 'agPanelCmd' }, aliases: 'commands slash 命令', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'tool-status', labelKey: 'panelToolStatus', icon: 'wrench', scope: 'session', canonical: { type: 'element', target: 'agPanelToolStatus' }, aliases: 'tool status 工具状态', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'my-api', labelKey: 'panelMyApi', icon: 'key', scope: 'account', canonical: { type: 'element', target: 'agPanelMyApi' }, aliases: 'api byok key 我的api 密钥', surfaces: ['panel', 'settings', 'cmdk'], depth: 2, daily: true },
    { id: 'usage', labelKey: 'panelUsage', icon: 'chart', scope: 'account', canonical: { type: 'quota', target: '/account' } /* loopcont34: /usage is HQ-only, dead for users */, aliases: 'usage quota 用量', surfaces: ['panel', 'settings', 'cmdk'], depth: 2 },
    { id: 'wallet', labelKey: 'panelWallet', icon: 'wallet', scope: 'account', canonical: { type: 'element', target: 'agPanelWallet' }, aliases: 'wallet balance 钱包 余额', surfaces: ['panel', 'settings', 'cmdk'], depth: 2 },
    { id: 'appearance', labelKey: 'glassT', icon: 'circle', scope: 'device', canonical: { type: 'element', target: 'agPanelTint' }, aliases: 'appearance glass theme 外观 主题', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'wake', labelKey: 'wakeLock', icon: 'moon', scope: 'device', canonical: { type: 'element', target: 'agPanelWake' }, aliases: 'wake screen 亮屏', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'generation', labelKey: 'panelGen', icon: 'sliders', scope: 'assistant', canonical: { type: 'element', target: 'agPanelGen' }, aliases: 'generation context 生成 上下文', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'perm-status', labelKey: 'panelPermStatus', icon: 'shield', scope: 'device', canonical: { type: 'element', target: 'agPanelPermStatus' }, aliases: 'permission permissions 权限', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'shares', labelKey: 'panelShares', icon: 'share', scope: 'account', canonical: { type: 'element', target: 'agPanelShares' }, aliases: 'share links 分享', surfaces: ['panel', 'settings'], depth: 2 },
    { id: 'settings', labelKey: 'panelSettings', icon: 'gear', scope: 'account', canonical: { type: 'element', target: 'agPanelSettings' }, aliases: 'settings 设置', surfaces: ['panel', 'drawer', 'cmdk'], depth: 1, daily: true },
    { id: 'help', labelKey: 'panelHelp', icon: 'help', scope: 'account', canonical: { type: 'element', target: 'agPanelHelp' }, aliases: 'help 帮助', surfaces: ['panel'], depth: 2 },
    { id: 'upgrade', labelKey: 'panelUpgrade', icon: 'arrow-up', scope: 'account', canonical: { type: 'element', target: 'agPanelUpgrade' }, aliases: 'upgrade update 升级 更新', surfaces: ['panel'], depth: 2 },
    { id: 'storage', labelKey: 'storageManage', icon: 'database', scope: 'device', canonical: { type: 'storage', target: '' }, aliases: 'storage cache clean space 存储 缓存 清理 空间', surfaces: ['settings', 'cmdk'], depth: 2 },
    { id: 'group', labelKey: 'panelGroup', icon: 'people', scope: 'assistant', canonical: { type: 'element', target: 'agPanelGroup' }, aliases: 'group team 群组 团队', surfaces: ['panel', 'cmdk'], depth: 2 }
  ];
  var byId = Object.create(null);
  D.forEach(function (d) { byId[d.id] = d; });
  /* "+" panel rows are server-rendered; annotate each with its
     registry id so duplicate/orphan lint and tests can see the
     mapping instead of guessing from DOM ids. */
  var PANEL_ELEMENTS = {
    agPanelLinker: 'connectors', agPanelPlugins: 'plugins',
    agPanelSkills: 'skills', agPanelTools: 'tool-centre',
    agPanelStore: 'store', agPanelSched: 'schedule',
    agPanelCmd: 'commands', agPanelToolStatus: 'tool-status',
    agPanelMyApi: 'my-api', agPanelUsage: 'usage',
    agPanelWallet: 'wallet', agPanelTint: 'appearance',
    agPanelWake: 'wake', agPanelGen: 'generation',
    agPanelPermStatus: 'perm-status', agPanelShares: 'shares',
    agPanelSettings: 'settings', agPanelHelp: 'help',
    agPanelUpgrade: 'upgrade', agPanelGroup: 'group'
  };
  function annotate() {
    Object.keys(PANEL_ELEMENTS).forEach(function (elId) {
      var el = document.getElementById(elId);
      if (el) el.setAttribute('data-nav-id', PANEL_ELEMENTS[elId]);
    });
    /* simfix1 P1-2: server links are absolute to the bare domain.
       When this page is served from another origin (preview
       mirror, loopback), following them drops the session and
       lands on the login page — keep the path, stay on origin.
       Same-origin production is a no-op. */
    document.querySelectorAll('.ag-acct[href]').forEach(function (a) {
      try {
        var u = new URL(a.getAttribute('href'), location.href);
        // loopnight34: only http(s) links get origin-rewritten — a
        // mailto:/tel: href used to be mangled into its pathname.
        if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== location.origin) a.setAttribute('href', u.pathname + u.search + u.hash);
      } catch (e) { /* relative href already */ }
    });
  }
  function sameOrigin(href) {
    try {
      var u = new URL(href, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '/';
      return u.origin === location.origin ? href : u.pathname + u.search + u.hash;
    } catch (e) { return href; }
  }
  /* loopcont34: registry hrefs are inner paths; navigating to the
     bare inner path dropped /<target>/<locale-seg> (language lost,
     /connectors unsegmented). Rebuild segmented from current URL. */
  function segPath34(inner) {
    var head = String(inner || '').split('/')[1] || '';
    var owner = { dm: 'messages', groups: 'messages', u: 'community', agent: 'chat', ai: 'chat', connectors: 'chat', share: 'chat', login: 'account', register: 'account', account: 'account', modules: 'modules', apps: 'apps' }[head];
    var m = /^\/(home|chat|account|community|messages|docs|help|modules|apps|bute|api)\/([a-z]{2,3}(?:-[a-z0-9]{2,8})?)\//i.exec(location.pathname || '');
    if (!m || !owner) return (window.BW_BASE || '') + inner;
    var rest = inner;
    if (owner === 'account' && rest === '/account') rest = '/';
    else if (owner === 'account' && rest.indexOf('/account/') === 0) rest = rest.slice(8);
    if (owner === 'messages' && rest === '/dm') rest = '/';
    return '/' + owner + '/' + m[2] + (rest === '/' ? '/' : rest);
  }
  function navigate(id) {
    var d = byId[id];
    if (!d) return false;
    /* loopfix1: usage canonical was element agPanelUsage, whose
       click runs the /usage slash command = toggleMeterPop() — any
       navigate('usage') caller outside the pop reopened the quick
       pop instead of full usage (buddyfix1 fixed one caller; the
       registry itself was still a dead loop). Canonical landing is
       the phase1a quota sheet; /usage page only without phase1a.
       The "+" panel row keeps its own quick-pop behaviour. */
    if (d.canonical.type === 'quota') {
      if (window.BwPhase1 && BwPhase1.open) { BwPhase1.open('quota'); return true; }
      location.href = segPath34(d.canonical.target); /* loopcont34 */
      return true;
    }
    if (d.canonical.type === 'storage') { if (window.BwStorageSheet) { BwStorageSheet(); return true; } return false; } /* loop145 */
    if (d.canonical.type === 'href') {
      var href = (id === 'connectors' && window.BW_LINKER) ? window.BW_LINKER : segPath34(d.canonical.target); /* loopcont34 */
      location.href = sameOrigin(href);
      return true;
    }
    var el = document.getElementById(d.canonical.target);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  window.BwNav = {
    destinations: D,
    get: function (id) { return byId[id] || null; },
    navigate: navigate,
    annotate: annotate,
    panelElements: PANEL_ELEMENTS
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', annotate);
  else annotate();
})();
