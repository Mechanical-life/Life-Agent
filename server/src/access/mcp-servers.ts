// run 级 MCP 连接下发（T-170 链接器一期·框架侧方案 A，2026-12-02）：
// 网关→框架的 run 发起请求可带可选 mcpServers——本 run 的 loop 工具
// 视图里额外接入这批用户自带 MCP 服务器的工具。与 modelCred 同构
// （凭据只随 run 本体、逐 run 校验、永不落盘、按指纹缓存 loop），
// 但隔离要求更硬：连接只存在于本 run 的 loop 视图内，绝不进进程级
// 全局注册表（停批报告 §一.5 的反面教材：货架全局注册会把一个用户
// 的 MCP 工具暴露给全部租户）。本文件只管契约形状校验与指纹；连接
// 的建立/SSRF 公网关/三态消费在 tools/mcp-run.ts（连接器），装配接
// 线在 server-main 的 buildLoop。
//
// 红线（与 model-cred.ts 同源）：
// - 只在本 run 生效：不落盘、不写日志、不进事件流与错误信息——
//   credential 只随连接规格在进程内传递；本文件的校验问题串只许
//   提 id/name/url/toolStates，永不回显 credential 值。
// - 非法即拒（错误码 mcp-servers-invalid），绝不静默忽略——忽略会
//   让调用方以为连接已接通、实际工具缺席（「假装接通」正是停批报
//   告环 2 钉死的成因）；校验置于 run 受理一切副作用之前（与
//   modelCred 同段同序）。
// - 缺省（请求无 mcpServers）＝既有装配行为逐字不变，本文件不参与。
import { createHash } from "node:crypto";

/** 契约错误码：mcpServers 形状/取值非法时 run 受理面以此回绝。 */
export const MCP_SERVERS_INVALID = "mcp-servers-invalid";

/** 单 run 连接数上限（设计 §七.7 配额护栏：一期账号上限 20 的 run 级同顶）。 */
export const MAX_MCP_SERVERS_PER_RUN = 20;

/** 逐工具三态（设计 §二.3，与现行审批体系一一对应，不造第二套语义）。 */
export type McpToolState = "ask" | "always" | "off";

/**
 * 账号属主对单个工具的声明分级（链接器详情页由属主确认落账、随
 * run 下发）：框架据此作策展分类（classifyTool 钩子的输入），与装
 * 配声明（AssemblyService declarations）同性质——人给的分类，不
 * 是服务器自报的 annotations（annotations 永不参与分级/放行判定，
 * 见 tools/mcp.ts 指纹面纪律）。缺省缺席＝未声明（external 缺省）。
 */
export type McpToolRiskClass = "read" | "write" | "exec";

/** 一个工具的三态条目（tool 为服务器侧原名，非注册名）。 */
export interface RunMcpToolState {
  tool: string;
  state: McpToolState;
  /** 属主声明分级（可选）：仅 state=always 且为 read 时才许落持久放行（设计 §九③）。 */
  riskClass?: McpToolRiskClass;
}

/**
 * 一份已校验的 run 级 MCP 连接规格。credential 是明文——只许在进
 * 程内随连接规格/传输头传递，永不落盘/入日志/进事件（见文件头红线）。
 */
export interface RunMcpServer {
  /** 连接 id（站点连接登记 id）：工具注册名 mcp.<id>.<工具名> 的中段，run 内唯一。 */
  id: string;
  /** 连接显示名（属主自起；只进审计归因与健康回写，不作凭据）。 */
  name: string;
  /** 端点 URL（已规范化：去首尾空白；形状关只验 http/https，公网关在连接器按形态分档施加）。 */
  url: string;
  /** 出网凭据（可选）：连接时以 Authorization: Bearer 发送；缺省无凭据连接。 */
  credential?: string;
  /** 逐工具三态（可选）：未列工具一律缺省 ask。 */
  toolStates?: RunMcpToolState[];
}

export type McpServersVerdict =
  | { ok: true; servers: RunMcpServer[] }
  | { ok: false; code: typeof MCP_SERVERS_INVALID; issues: string[] };

/** 已校验的 run 级 MCP 连接集（run 本体 mcpServers 字段的受理形态）。 */
export type RunMcpServersPayload = RunMcpServer[];

const MAX_ID_CHARS = 64;
const MAX_NAME_CHARS = 120;
const MAX_URL_CHARS = 2048;
const MAX_CREDENTIAL_CHARS = 8192;
const MAX_TOOL_STATES = 512;
const MAX_TOOL_NAME_CHARS = 256;
/** id 进工具注册名中段：只许安全段字符（与注册表 mcp.<id>. 前缀校验同口径）。 */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function validateToolStates(raw: unknown, issues: string[], prefix: string): RunMcpToolState[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issues.push(`${prefix}toolStates must be an array`);
    return undefined;
  }
  if (raw.length > MAX_TOOL_STATES) {
    issues.push(`${prefix}toolStates has too many entries (max ${MAX_TOOL_STATES})`);
    return undefined;
  }
  const out: RunMcpToolState[] = [];
  const seen = new Set<string>();
  raw.forEach((item, index) => {
    const at = `${prefix}toolStates[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      issues.push(`${at} must be an object`);
      return;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.tool !== "string" || !rec.tool.trim() || rec.tool.trim().length > MAX_TOOL_NAME_CHARS) {
      issues.push(`${at}.tool is required (string, max ${MAX_TOOL_NAME_CHARS} chars)`);
      return;
    }
    const tool = rec.tool.trim();
    if (rec.state !== "ask" && rec.state !== "always" && rec.state !== "off") {
      issues.push(`${at}.state must be "ask", "always" or "off"`);
      return;
    }
    let riskClass: McpToolRiskClass | undefined;
    if (rec.riskClass !== undefined) {
      if (rec.riskClass === "read" || rec.riskClass === "write" || rec.riskClass === "exec") {
        riskClass = rec.riskClass;
      } else {
        issues.push(`${at}.riskClass must be "read", "write" or "exec" when present`);
        return;
      }
    }
    if (seen.has(tool)) {
      issues.push(`${at}.tool "${tool}" is duplicated`);
      return;
    }
    seen.add(tool);
    out.push({ tool, state: rec.state, ...(riskClass !== undefined ? { riskClass } : {}) });
  });
  return out;
}

/**
 * 校验请求体里的 mcpServers 原始值。入参为 unknown（JSON 已解析）；
 * 成功返回规范化规格数组；失败返回问题清单——清单只描述字段与取
 * 值类属，永不含 credential 值。
 */
export function validateMcpServers(raw: unknown): McpServersVerdict {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, code: MCP_SERVERS_INVALID, issues: ["mcpServers must be a non-empty array"] };
  }
  if (raw.length > MAX_MCP_SERVERS_PER_RUN) {
    return {
      ok: false,
      code: MCP_SERVERS_INVALID,
      issues: [`mcpServers has too many entries (max ${MAX_MCP_SERVERS_PER_RUN})`],
    };
  }
  const issues: string[] = [];
  const servers: RunMcpServer[] = [];
  const seenIds = new Set<string>();
  raw.forEach((item, index) => {
    const at = `mcpServers[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      issues.push(`${at} must be an object`);
      return;
    }
    const rec = item as Record<string, unknown>;

    let id: string | undefined;
    if (typeof rec.id !== "string" || !rec.id.trim()) {
      issues.push(`${at}.id is required`);
    } else if (rec.id.trim().length > MAX_ID_CHARS || !ID_PATTERN.test(rec.id.trim())) {
      issues.push(`${at}.id must match [A-Za-z0-9][A-Za-z0-9_-]* (max ${MAX_ID_CHARS} chars)`);
    } else if (seenIds.has(rec.id.trim())) {
      issues.push(`${at}.id "${rec.id.trim()}" is duplicated`);
    } else {
      id = rec.id.trim();
      seenIds.add(id);
    }

    let name: string | undefined;
    if (typeof rec.name !== "string" || !rec.name.trim()) {
      issues.push(`${at}.name is required`);
    } else if (rec.name.trim().length > MAX_NAME_CHARS) {
      issues.push(`${at}.name is too long`);
    } else {
      name = rec.name.trim();
    }

    let url: string | undefined;
    if (typeof rec.url !== "string" || !rec.url.trim()) {
      issues.push(`${at}.url is required`);
    } else if (rec.url.trim().length > MAX_URL_CHARS) {
      issues.push(`${at}.url is too long`);
    } else {
      let parsed: URL | undefined;
      try {
        parsed = new URL(rec.url.trim());
      } catch {
        issues.push(`${at}.url is not a valid URL`);
      }
      if (parsed) {
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          issues.push(`${at}.url must use http or https`);
        } else if (parsed.username || parsed.password) {
          // 带内凭据与 credential 字段是两条路：混发会让调用方误以为
          // 凭据已按字段纪律处理（不落盘/不回显），响亮拒绝。
          issues.push(`${at}.url must not embed credentials (use the credential field)`);
        } else {
          url = rec.url.trim();
        }
      }
    }

    let credential: string | undefined;
    if (rec.credential !== undefined) {
      if (typeof rec.credential !== "string" || !rec.credential.trim()) {
        issues.push(`${at}.credential must be a non-empty string when present`);
      } else if (rec.credential.length > MAX_CREDENTIAL_CHARS) {
        issues.push(`${at}.credential is too long`);
      } else {
        credential = rec.credential.trim();
      }
    }

    const toolStates = validateToolStates(rec.toolStates, issues, `${at}.`);
    if (id !== undefined && name !== undefined && url !== undefined) {
      servers.push({
        id,
        name,
        url,
        ...(credential !== undefined ? { credential } : {}),
        ...(toolStates !== undefined ? { toolStates } : {}),
      });
    }
  });
  if (issues.length > 0) return { ok: false, code: MCP_SERVERS_INVALID, issues };
  return { ok: true, servers };
}

/**
 * 连接组指纹（sha256 十六进制）：供协议服按（会话, 指纹）缓存 loop
 * ——同会话换连接/换凭据/改三态即换 loop，不串连接。credential 只
 * 以自身 sha256 进指纹（不可逆推），指纹可安全留在内存键与诊断面
 * （永不与 credential 同现于日志）。
 */
export function mcpServersFingerprint(servers: readonly RunMcpServer[]): string {
  const canonical = servers.map((server) => [
    server.id,
    server.name,
    server.url,
    server.credential !== undefined
      ? createHash("sha256").update(server.credential).digest("hex")
      : "",
    (server.toolStates ?? []).map((entry) =>
      [entry.tool, entry.state, entry.riskClass ?? ""].join(":"),
    ),
  ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
