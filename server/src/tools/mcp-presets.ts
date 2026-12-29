// MCP 服务器预设（SA 迁移批二，M-21）：SA mcp.js 平台预设的
// 框架形态——预设只给「形状」（名字/传输/端点/鉴权类型/凭据
// ref），凭据本体永远经保险库 ref 在连接时解析，预设数据里
// 不许出现任何明文秘密。平台 Box 预设对位 SA platformBoxRow：
// slug 恒为 box、token 鉴权、端点可经装配覆盖（SA 的
// SA_PLATFORM_BOX_URL 同位）。

import { createHttpMcpTransport, StdioMcpTransport, type McpTransport } from "./mcp.js";

export interface McpServerPreset {
  id: string;
  name: string;
  transport: "http" | "stdio";
  url?: string;
  command?: string;
  args?: readonly string[];
  authType: "none" | "token" | "oauth"; /* loopcont38 oauth presets are guide-only until connected */
  /** 保险库 ref（token 鉴权时必填）：连接时解析为 Bearer。 */
  credentialRef?: string;
  timeoutSec?: number;
  /** 字面环境变量（非秘密：路径/开关类）；秘密一律走 envRefs。 */
  env?: Record<string, string>;
  /**
   * 环境变量 ← 保险库 ref 映射（stdio 预设的凭据注入通道，身体
   * B2 补）：连接时经 resolveSecret 解析后注入子进程环境；规格
   * 里只有 ref 名、永不含秘密本体；任一 ref 缺凭据即响亮拒绝
   * 连接（与 token 鉴权的缺凭据纪律同一条）。
   */
  envRefs?: Record<string, string>;
  /** 运维注记（宿主要求/作用域警告）：货架权限面原样呈现。 */
  note?: string;
  /** loopcont38: official setup guide URL + credential kind, shown
      honestly before connection (未连接明示，不冒充已连接). */
  guideUrl?: string;
  credentialKind?: "oauth" | "static-token" | "api-key-in-url" | "app-credentials";
  /** 非自由网络提示：该服务在非自由网络下可能打不开。 */
  restrictedNetworkNote?: boolean;
}

export const PLATFORM_BOX_URL = "https://mcp.box.simular.ai/mcp";
export const GITHUB_MCP_URL = "https://api.githubcopilot.com/mcp/";
/** 桌面之手预设 id（身体 B3）：装配层据此挂策展分类/接管闸/
 * 轨迹钩子，统一轨迹带据此认桌面面工具名前缀。 */
export const AGENT_DESKTOP_SERVER_ID = "agent-desktop";

export const MCP_SERVER_PRESETS: readonly McpServerPreset[] = [
  {
    id: "platform-box",
    name: "Simular Box",
    transport: "http",
    url: PLATFORM_BOX_URL,
    authType: "token",
    credentialRef: "mcp/box/token",
    timeoutSec: 120,
  },
  {
    id: "github",
    name: "GitHub",
    transport: "http",
    url: GITHUB_MCP_URL,
    authType: "token",
    credentialRef: "mcp/github/token",
  },
  // —— 货架余五件（身体 B2，2026-11-29；许可证逐件复核在案：
  // filesystem/fetch/ha-mcp MIT、playwright Apache-2.0、dbhub
  // MIT；五件均已在盒上以 initialize＋tools/list 冒烟通过）——
  {
    id: "filesystem",
    name: "Filesystem",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "{workspaceDir}"],
    authType: "none",
    note: "Root = the instance workspace directory (the {workspaceDir} argument is resolved by the assembly at connect time). A stdio server runs OUTSIDE the framework workspace guard: only enable it where every actor of this instance may see that whole tree — never for multi-tenant hosted assemblies.",
  },
  {
    id: "fetch",
    name: "Fetch",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-fetch"],
    authType: "none",
    note: "Needs uv (uvx) on the host PATH.",
  },
  {
    id: "playwright",
    name: "Playwright",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest"],
    authType: "none",
    note: "Tools register as mcp.playwright.* (no clash with the built-in browser tools). The first browser action downloads a browser build on the host.",
  },
  {
    id: "dbhub",
    name: "DBHub",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@bytebase/dbhub", "--transport", "stdio"],
    authType: "none",
    envRefs: { DSN: "mcp/dbhub/dsn" },
    note: "The database connection string comes from the vault (ref mcp/dbhub/dsn) and is injected as the DSN env var at connect time; without it the connection is refused.",
  },
  // —— 桌面之手（身体 B3，2026-11-29）：vercel-labs/agent-desktop
  // （Apache-2.0， intake 已核）经其自带 MCP stdio 模式接入——
  // OS 无障碍树＋元素 refs 操控（macOS AX／Windows UIA／Linux
  // AT-SPI），不用截图点像素。工具登记为 mcp.agent-desktop.*，
  // 动作分类由装配层策展钩子单独定（observe=read 免卡、act=
  // write 逐次弹卡、sandbox/batch=exec；未知工具维持 external
  // fail-closed），不复用浏览器分类。
  {
    id: AGENT_DESKTOP_SERVER_ID,
    name: "Agent Desktop (Computer Use)",
    transport: "stdio",
    command: "agent-desktop",
    args: ["mcp"],
    authType: "none",
    note: "Drives the desktop of the machine this process runs on through the OS accessibility tree — enable ONLY in local-runtime assemblies (never in multi-tenant hosted ones). Requires the agent-desktop binary on the host PATH (npm i -g agent-desktop, Apache-2.0) and a live graphical session (Linux: Ubuntu 24.04+ with at-spi2-core). Pin the agent-desktop version at install time and re-check `agent-desktop version` after any upgrade: new upstream tools stay approval-parked by default (curated classification is fail-closed) and definition changes abort calls until re-registered. Desktop actions act on the user's real desktop: act-class tools stay approval-parked under the curated desktop classification, and the user can take control at any time (desktop takeover blocks bot actions until handed back). Note: sandbox_exec/batch guests run inside agent-desktop's own sandbox with the graphical-session environment, so one approval covers an arbitrary command (including desktop-driving tools such as xdotool) — treat those approvals as full-machine exec approvals; the takeover gate still blocks them while the user holds control.",
  },
  {
    id: "home-assistant",
    name: "Home Assistant",
    transport: "stdio",
    command: "uvx",
    args: ["ha-mcp"],
    authType: "none",
    envRefs: {
      HOMEASSISTANT_URL: "mcp/home-assistant/url",
      HOMEASSISTANT_TOKEN: "mcp/home-assistant/token",
    },
    note: "Needs uv (uvx) on the host PATH. The instance URL and long-lived token come from the vault (refs mcp/home-assistant/url and mcp/home-assistant/token); without them the connection is refused.",
  },
  /* loopcont38 preset expansion: public hosted MCP endpoints only.
     OAuth presets cannot connect with a static Bearer — the transport
     builder refuses them loudly until an OAuth flow exists; the
     catalogue still lists them with the official guide so the state
     is honest (not connected) instead of invisible. */
  {
    id: "notion",
    name: "Notion",
    transport: "http",
    url: "https://mcp.notion.com/mcp",
    authType: "oauth",
    credentialKind: "oauth",
    guideUrl: "https://developers.notion.com/docs/mcp",
    restrictedNetworkNote: true,
    note: "Notion hosted MCP uses OAuth sign-in; no static token. Connect via the OAuth flow when available — until then this preset is listed but not connected.",
  },
  {
    id: "amap",
    name: "高德地图 Amap",
    transport: "http",
    url: "https://mcp.amap.com/mcp",
    authType: "token",
    credentialRef: "mcp/amap/key",
    credentialKind: "api-key-in-url",
    guideUrl: "https://lbs.amap.com/api/mcp-server/gettingstarted",
    note: "Amap MCP takes your own Amap Web-service API key (appended as ?key= by the assembly); without a key the connection is refused.",
  },
  {
    id: "feishu",
    name: "飞书 Feishu/Lark",
    transport: "http",
    url: "https://mcp.feishu.cn/mcp",
    authType: "oauth",
    credentialKind: "app-credentials",
    guideUrl: "https://open.feishu.cn/document/mcp_open_tools",
    note: "Feishu/Lark MCP needs your own app credentials / OAuth in the Feishu open platform; listed as a guide preset, not connected until you complete that setup.",
  },
  {
    id: "dingtalk",
    name: "钉钉 DingTalk",
    transport: "http",
    url: "https://mcp.dingtalk.com/mcp",
    authType: "oauth",
    credentialKind: "app-credentials",
    guideUrl: "https://open.dingtalk.com/document/ai-dev/dingtalk-mcp-server",
    note: "DingTalk MCP needs your own app credentials / OAuth in the DingTalk open platform; listed as a guide preset, not connected until you complete that setup.",
  },
  {
    /* loopcont42: Figma remote MCP is OAuth-only and accepts only
     directory-listed clients — a personal access token cannot
     connect it (the old static-token preset was a dead end). */
    id: "figma",
    name: "Figma",
    transport: "http",
    url: "https://mcp.figma.com/mcp",
    authType: "oauth",
    credentialKind: "oauth",
    guideUrl: "https://help.figma.com/hc/en-us",
    restrictedNetworkNote: true,
    note: "Figma remote MCP uses OAuth sign-in and only accepts directory-listed clients; a personal access token cannot connect it. Listed as a guide preset, not connected until OAuth is available.",
  },
  {
    id: "weather",
    name: "天气 Weather (Open-Meteo)",
    transport: "stdio",
    command: "npx",
    args: ["-y", "open-meteo-mcp-server"],
    authType: "none",
    guideUrl: "https://open-meteo.com/",
    note: "Local-runtime stdio preset over the keyless Open-Meteo API; hosted assemblies should use the built-in weather tools instead.",
  },
];

export function getMcpServerPreset(id: string): McpServerPreset | undefined {
  return MCP_SERVER_PRESETS.find((p) => p.id === id);
}

/**
 * 图形会话 env 透传名单（身体 B3；B3 后 Fable P2-5 钉死）：只有
 * agent-desktop 预设（操作本机图形会话的服务器）许透传这组键，
 * 且只许这一组——名单是封闭集合，增删必须改本常量并过契约测
 * 试（test/contract/mcp-env-passthrough.test.ts），不许装配侧
 * 临时加键。理由：stdio 子进程 env 是凭据/会话面，透传口子一
 * 旦随手扩散，任何预设都能把宿主会话地址甚至钥匙带进子进程。
 * HOME 在名单内是 agent-desktop 找用户桌面配置的工作前提（与
 * 显示类变量同批，B3 盒测实证缺之不可）。
 */
export const AGENT_DESKTOP_ENV_PASSTHROUGH: readonly string[] = [
  "DISPLAY",
  "DBUS_SESSION_BUS_ADDRESS",
  "XDG_RUNTIME_DIR",
  "XDG_SESSION_TYPE",
  "GTK_MODULES",
  "QT_ACCESSIBILITY",
  "HOME",
];

/**
 * 预设 stdio env 组装（createPresetTransport 的 stdio 分支本体，
 * 独立导出供契约测试直核）：buildStdioEnv 的字面/envRefs 口径
 * 之上，只把 envPassthrough 名单内的 process.env 键并入；名单
 * 外的宿主 env 一律不进子进程。
 */
export function buildPresetStdioEnv(
  preset: McpServerPreset,
  options: {
    resolveSecret?: (ref: string) => string | undefined;
    envPassthrough?: readonly string[];
  } = {},
): Record<string, string> {
  const env = buildStdioEnv(preset, options.resolveSecret);
  for (const key of options.envPassthrough ?? []) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

/**
 * stdio 参数占位替换（身体 B2）：args 里的 {name} 占位由装配侧
 * 经 argVars 给值（如 {workspaceDir}）；替换后仍残留占位即响亮
 * 拒绝——不许把字面 "{workspaceDir}" 当路径传给服务器瞎跑。
 */
export function resolvePresetArgs(
  preset: { id: string; args?: readonly string[] },
  argVars: Record<string, string> = {},
): string[] {
  const args = (preset.args ?? []).map((arg) => {
    let out = arg;
    for (const [name, value] of Object.entries(argVars)) {
      out = out.split(`{${name}}`).join(value);
    }
    return out;
  });
  const unresolved = args.find((a) => /\{[a-zA-Z][a-zA-Z0-9]*\}/.test(a));
  if (unresolved !== undefined) {
    throw new Error(
      `mcp server "${preset.id}": argument "${unresolved}" contains an unresolved placeholder — the assembly must supply it (fail-closed)`,
    );
  }
  return args;
}

/**
 * stdio 环境组装（身体 B2）：字面 env 原样带入，envRefs 逐条经
 * 保险库解析；任一 ref 缺凭据即响亮拒绝（与 token 鉴权同一条纪
 * 律）。预设路径与货架自备规格路径共用本函数，不许两面两口径。
 */
export function buildStdioEnv(
  spec: { id: string; env?: Record<string, string>; envRefs?: Record<string, string> },
  resolveSecret?: (ref: string) => string | undefined,
): Record<string, string> {
  const env: Record<string, string> = { ...(spec.env ?? {}) };
  for (const [name, ref] of Object.entries(spec.envRefs ?? {})) {
    const secret = resolveSecret?.(ref);
    if (!secret) {
      throw new Error(
        `mcp server "${spec.id}": credential "${ref}" (env ${name}) is not in the vault — refusing to connect without it`,
      );
    }
    env[name] = secret;
  }
  return env;
}

/**
 * 按预设构造传输层。token 鉴权的预设缺凭据时响亮拒绝——
 * 不许静默以无鉴权形态连上一个本应带 token 的端点。
 * resolveSecret 是装配侧的保险库读口（同步形态对位 PersistentVault.get）。
 */
export function createPresetTransport(
  preset: McpServerPreset,
  options: {
    resolveSecret?: (ref: string) => string | undefined;
    urlOverride?: string;
    /** args 占位给值（如 { workspaceDir }）：装配侧按实例解析。 */
    argVars?: Record<string, string>;
    /** 出网足迹钩子（W2-26）：透传给 HTTP 传输，未传则不入账。 */
    onEgress?: import("./mcp.js").McpEgressHook;
    /**
     * 图形会话 env 透传名单（身体 B3）：列出的 process.env 键在场
     * 时原样并入 stdio 子进程 env。只给「操作的正是本机会话」的
     * 服务器用（agent-desktop 需要 DISPLAY/DBUS 地址才能找到用户
     * 桌面）；其余预设恒不传——stdio env 纪律不因此开口子。
     */
    envPassthrough?: readonly string[];
  } = {},
): McpTransport {
  if (preset.transport === "stdio") {
    if (!preset.command) throw new Error(`mcp preset "${preset.id}": stdio preset needs a command`);
    const env = buildPresetStdioEnv(preset, options);
    return new StdioMcpTransport({
      command: preset.command,
      args: resolvePresetArgs(preset, options.argVars ?? {}),
      env,
    });
  }
  if (preset.authType === "oauth") {
    throw new Error(
      `mcp preset "${preset.id}": OAuth sign-in required (${preset.guideUrl ?? "see official guide"}) — not connected yet, refusing to fake a static-token connection`,
    );
  }
  const url = options.urlOverride || preset.url;
  if (!url) throw new Error(`mcp preset "${preset.id}": http preset needs a url`);
  const headers: Record<string, string> = {};
  if (preset.authType === "token") {
    if (!preset.credentialRef) {
      throw new Error(`mcp preset "${preset.id}": token auth needs a credentialRef`);
    }
    const secret = options.resolveSecret?.(preset.credentialRef);
    if (!secret) {
      throw new Error(
        `mcp preset "${preset.id}": credential "${preset.credentialRef}" is not in the vault — refusing to connect without it`,
      );
    }
    headers.authorization = `Bearer ${secret}`;
  }
  // HTTP 预设走双代工厂（era 缺省 auto，T-31 F2）；stdio 预设维持
  // legacy 握手语义——无状态化只针对 HTTP，配置面明示此不对称，
  // 不许误以为 stdio 也分代。
  return createHttpMcpTransport(url, { headers, serverId: preset.id, onEgress: options.onEgress });
}
