// plugin.json 规范实现（批 7）：十组字段校验＋版本范围＋规范化哈希。
// 规范拼装沿定版 §2.4 既定来源只借设计（Dify manifest 分层＋权限声明、
// VS Code engines 版本范围/禁通配、Goose 插件即 MCP、Coze 双份描述；
// 台账 #16/#13/#12/#11 均已定档），字段集与校验语义自研、无代码引入。
// fail-closed 口径：任一字段缺项/类型错/超范围即整份拒收，报错逐项
// 定位到字段路径；权限组必须显式写出（空组也要写空数组，不许省略）。

import { sha256Hex } from "../runtime/sha256-hex.js"; /* D143 */
import { stableStringify, type JsonSchema } from "../tools/validate.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { cleanAuditText } from "../runtime/clean-audit-text.js"; /* D114 */
import { arrayOrEmpty } from "../runtime/value-checks.js"; /* D186 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { structuredCloneValue } from "../runtime/structured-clone-value.js"; /* D208 */
import { booleanValue } from "../runtime/boolean-value.js"; /* D209 */
import { includesDot } from "../runtime/includes-dot.js"; /* D276 */
import { includesColonSlashSlash } from "../runtime/includes-colon-slash-slash.js"; /* D297 */
import { includesBackslash } from "../runtime/includes-backslash.js"; /* D302 */

/** 插件宿主 API 版本（engines.host 的求值对象；与 manifestVersion 分开）。 */
export const PLUGIN_HOST_VERSION = "1.0.0";
/** 本宿主可接受的 manifestVersion 集合。 */
export const SUPPORTED_MANIFEST_VERSIONS: readonly number[] = [1];
/** 内置供应商名（插件厂商不得冒用，注册期冲突）。 */
export const RESERVED_VENDORS: readonly string[] = [
  "deepseek",
  "qwen",
  "kimi",
  "glm",
  "openrouter",
  "ollama",
];

export interface PluginToolContribution {
  name: string;
  description: string;
  modelDescription?: string;
  parameters: JsonSchema;
  deprecated?: { since: string; replacement?: string };
  /**
   * 是否触发模型（MCP 二期设计 §十一-6）：调用本能力会不会引发
   * 我方模型推理——计费逐跳判定（§五）的声明面。缺省 false。
   */
  usesModel?: boolean;
  /**
   * 审批类（MCP 二期设计 §十一-6）：none＝不进审批；parked＝
   * 可能开审批卡。缺省由宿主按 riskClass 派生；声明只作目录
   * 标注与分流依据，不构成预授权（管线逐次裁决不变）。
   */
  approvalClass?: "none" | "parked";
}

export interface PluginProviderContribution {
  vendor: string;
  track: string;
  models: string[];
  wire: "openai-compatible";
  /** 用作 API key 的密钥名：必须在 permissions.secrets 中以 provider-auth 声明。 */
  secret?: string;
}

export interface PluginSettingField {
  key: string;
  type: "string" | "number" | "boolean" | "enum";
  label: string;
  enum?: string[];
  default?: string | number | boolean;
  maxLength?: number;
}

/**
 * UI 贡献目标（身体 B6-①，2026-11-30）：侧边栏条目点击后的去向。
 * 只许两形——插件自家网页（相对路径，由消费面经既有插件网页通
 * 道拼装真实地址，框架不铸站点 URL）与外链 URL（https，主机必
 * 须落在 permissions.network 声明内，与端点同口径）。不许插件
 * 指定站点内部路由（防冒充站点自有入口）。
 */
export type PluginUiTarget =
  | { kind: "plugin-page"; path: string }
  | { kind: "url"; url: string };

/**
 * UI 贡献（contributions.ui）：一期只开放工作台侧边栏一个槽位
 * （slot 恒为 "workbench.sidebar"）。条目是纯呈现声明——不带任
 * 何可执行内容；图标只许短 token 名（消费面映射自家图标集），
 * 不许外链图标 URL（防追踪像素与冒充）。
 */
export interface PluginUiContribution {
  slot: "workbench.sidebar";
  id: string;
  label: string;
  icon?: string;
  order?: number;
  target: PluginUiTarget;
}

/** 其余六个扩展点：仍只保留规范形状，出现非空声明即拒（不开放注册）。ui 已于身体 B6-① 开放。 */
export const RESERVED_EXTENSION_POINTS: readonly string[] = [
  "filters",
  "actions",
  "hostCalls",
  "commands",
  "dataSources",
  "triggers",
];

/**
 * 语音后端贡献（五官接续批 C-M01 开放）：插件提供一个 TTS 后端，
 * 工具名固定 `speak`（须同时在 tools 里声明，契约见
 * PluginToolSpeechBackend：回 JSON {"audioBase64","format":"wav"}）。
 * voiceRights 是 Q5 定版的授权声明门：克隆/拟真声线必须声明
 * self|licensed|synthetic，缺失/非法在清单校验期即拒——授权证明
 * 的人工审核原件在站点侧（市场终审），框架只钉声明在场且合法。
 */
export interface PluginSpeechBackendContribution {
  voiceRights: "self" | "licensed" | "synthetic";
  /** 每千字符积分费率（B3 落账口径），须为正数。 */
  creditsPer1000Chars: number;
}

/**
 * 视觉转接贡献（五官接续批 C-E02 开放）：插件为纯文本模型提供
 * 视觉转接，工具名固定 `vision_relay`（须同时在 tools 里声明，
 * 入参 {imageDataUrl, question?}，回证据文本或 JSON {"evidence"}）。
 */
export interface PluginVisionRelayContribution {
  /** 占位对象（工具名固定，无可调字段）；出现即声明。 */
}

export interface PluginContributions {
  tools?: PluginToolContribution[];
  providers?: PluginProviderContribution[];
  /** 事件订阅：事件类型全名或 `前缀/*` 形状。 */
  events?: string[];
  settings?: PluginSettingField[];
  /** UI 贡献（身体 B6-① 开放）：一期仅工作台侧边栏槽位。 */
  ui?: PluginUiContribution[];
  /** 语音后端贡献（C-M01）：见 PluginSpeechBackendContribution。 */
  speechBackend?: PluginSpeechBackendContribution;
  /** 视觉转接贡献（C-E02）：见 PluginVisionRelayContribution。 */
  visionRelay?: PluginVisionRelayContribution;
  [reserved: string]: unknown;
}

export interface PluginSecretDeclaration {
  name: string;
  /** provider-auth＝注入该插件自有供应商端点；host-call＝宿主代调用第三方。 */
  via: "provider-auth" | "host-call";
  /** host-call 时宿主附加密钥的请求头名（缺省 authorization，值作 Bearer）。 */
  header?: string;
}

export interface PluginPermissions {
  /** 出网域名集：精确域名或 `*.example.com`；裸 `*` 非法。必须显式写出。 */
  network: string[];
  secrets: PluginSecretDeclaration[];
  /** 插件可经 hostCalls 请宿主代跑的宿主工具名。必须显式写出。 */
  tools: string[];
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  publisher: string;
  description: string;
  modelDescription: string;
  manifestVersion: number;
  engines: { host: string };
  runtime: { tier: "L0" | "L1"; endpoint: string; eventsEndpoint?: string };
  contributions: PluginContributions;
  permissions: PluginPermissions;
  resources?: { timeoutMs?: number; maxResponseBytes?: number };
  dependencies?: {
    plugins?: { id: string; range: string }[];
    services?: string[];
  };
  environment?: { capabilities?: Record<string, boolean> };
  governance: { license: string; homepage?: string; support?: string };
}

/* ---------------- 版本与范围 ---------------- */

const SEMVER_RE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/; /* loop101 */

export function parseSemver(text: string): [number, number, number] | null {
  const m = SEMVER_RE.exec(text);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw new Error(`compareSemver: invalid version "${!pa ? a : b}"`);
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! < pb[i]! ? -1 : 1;
  }
  return 0;
}

export type RangeVerdict = { ok: true } | { ok: false; reason: string };

/**
 * engines.host 范围语法：空格分隔的比较符序列（AND），每项为
 * `>=a.b.c` / `>a.b.c` / `<=a.b.c` / `<a.b.c` / `=a.b.c` / 裸 `a.b.c`（精确）
 * / `^a.b.c` / `~a.b.c`。通配（`*`、`x`、`a.b.x` 等）一律非法（定版纪律）。
 */
export function validateVersionRange(range: string): RangeVerdict {
  if (typeof range !== "string" || !range.trim()) {
    return { ok: false, reason: "range must be a non-empty string" };
  }
  const parts = range.trim().split(/\s+/);
  for (const part of parts) {
    const m = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(part);
    if (!m) return { ok: false, reason: `invalid comparator "${part}"` };
    const versionPart = m[2]!;
    if (versionPart.includes("*") || versionPart.split(".").some((seg) => seg === "x" || seg === "X")) {
      return { ok: false, reason: "wildcards are forbidden in version ranges" };
    }
    if (!parseSemver(versionPart)) {
      return { ok: false, reason: `invalid comparator "${part}" (expected [op]a.b.c, no wildcards)` };
    }
  }
  return { ok: true };
}

function comparatorSatisfied(op: string, target: [number, number, number], v: [number, number, number]): boolean {
  const cmp = (v[0] - target[0]) || (v[1] - target[1]) || (v[2] - target[2]);
  const sign = cmp === 0 ? 0 : cmp > 0 ? 1 : -1;
  switch (op) {
    case "": case "=": return sign === 0;
    case ">": return sign > 0;
    case ">=": return sign >= 0;
    case "<": return sign < 0;
    case "<=": return sign <= 0;
    case "^": {
      if (sign < 0) return false;
      if (target[0] > 0) return v[0] === target[0];
      if (target[1] > 0) return v[0] === 0 && v[1] === target[1];
      return sign === 0;
    }
    case "~": return sign >= 0 && v[0] === target[0] && v[1] === target[1];
    default: return false;
  }
}

/** 范围是否接纳给定版本（范围本身先经 validateVersionRange；非法范围恒 false）。 */
export function versionSatisfies(range: string, version: string): boolean {
  if (!validateVersionRange(range).ok) return false;
  const v = parseSemver(version);
  if (!v) return false;
  for (const part of range.trim().split(/\s+/)) {
    const m = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(part)!;
    if (!comparatorSatisfied(m[1] ?? "", parseSemver(m[2]!)!, v)) return false;
  }
  return true;
}

/* ---------------- 域名 ---------------- */

const DOMAIN_RE = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

export function isDomainPattern(text: string): boolean {
  if (text === "localhost") return true;
  if (text.length > 253) return false;
  if (!DOMAIN_RE.test(text)) return false;
  // 裸域须至少一级点分；通配须作用于至少二级后缀（*.com 这类整 TLD 通配过宽，拒）。
  if (text.startsWith("*.")) return includesDot(text.slice(2), ".");
  return includesDot(text, ".");
}

/** 域名匹配：精确相等，或 `*.example.com` 匹配任意层级子域（不含裸域本身）。 */
export function domainMatches(pattern: string, host: string): boolean {
  // loop101: pattern/host both folded (wildcard suffix was case-sensitive);
  // a single trailing dot on the host is the same DNS name.
  const h = host.toLowerCase().replace(/\.$/, "");
  const p = pattern.toLowerCase().replace(/\.$/, "");
  if (p.startsWith("*.")) {
    const suffix = p.slice(1); // ".example.com"
    return h.endsWith(suffix) && h.length > suffix.length;
  }
  return h === p;
}

export function isLoopbackHost(host: string): boolean {
  // loop101 P1: "127.evil.com" / "127.0.0.1.evil.com" are public DNS
  // names, not loopback — the old startsWith("127.") let http endpoints
  // and secret-http egress skip the network grant entirely.
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h === "localhost" || h === "::1") return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  return booleanValue(m) && m!.slice(1).every((seg) => Number(seg) <= 255);
}

/* D113: host hostOf 与 market hostOfUrl 逐字同体双副本收口
   本底座导出 (两面本已 import 本模块, 零新边零新文件; 同
   D111/D112 口径): host 改名 import 回 hostOf、market 原名
   import, 调用点零改。口径逐字保留: URL hostname 小写
   (尾点/IDN punycode/IPv6 括号形同 URL 原样), 不可解析回
   undefined, 空 hostname (file:/data: 等) 回空串。内部接缝,
   不进 plugins/index 公共面。异形不并: tools/aux-platforms
   hostOf (裸域补协议+凭据拒+尾点剥+null 形)、tools/mcp-run
   hostOf (egress 归一+invalid 形) 语义各异, 留各面。 */
/** URL 主机名（小写）；不可解析回 undefined。 */
export function hostOfUrl(urlText: string): string | undefined {
  try {
    return new URL(urlText).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

/** Single-line, length-capped rendering of untrusted text for reasons/audit. */
/* D114: 本体收口 runtime/clean-audit-text 叶, 本面默认帽 120 钉死 (同 D55)。 */
export const cleanPluginText = (value: unknown, max = 120): string => cleanAuditText(value, max);

/* ---------------- 校验 ---------------- */

const ID_RE = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const NAME_RE = /^[a-z][a-z0-9_]*$/;
const VENDOR_RE = /^[a-z][a-z0-9-]*$/;
const SECRET_NAME_RE = /^[a-z][a-z0-9_]*$/;
const EVENT_PATTERN_RE = /^[a-z][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*(\/\*)?$/;

/** loop101: depth/size bound for embedded JSON (tool parameter schemas). */
function boundedJson(value: unknown, maxDepth: number, maxChars: number): boolean {
  let chars = 0;
  const seen = new Set<object>();
  const walk = (v: unknown, depth: number): boolean => {
    if (depth > maxDepth) return false;
    if (typeof v === "string") { chars += v.length + 2; return chars <= maxChars; }
    if (v === null || typeof v === "number" || typeof v === "boolean") { chars += 8; return chars <= maxChars; }
    if (typeof v !== "object") return false;
    if (seen.has(v)) return false;
    seen.add(v);
    const items = Array.isArray(v) ? v : objectValues(v);
    if (!Array.isArray(v)) for (const k of Object.keys(v)) chars += k.length + 3;
    for (const item of items) if (!walk(item, depth + 1)) { seen.delete(v); return false; }
    seen.delete(v);
    return chars <= maxChars;
  };
  return walk(value, 0);
}

class Checker {
  readonly issues: string[] = [];
  err(path: string, message: string): void {
    this.issues.push(`${path}: ${message}`);
  }
  singleLine(rec: Record<string, unknown>, key: string, path: string, max: number): string | undefined {
    // loop101: display names must not forge extra lines in approval/audit faces.
    const value = this.reqString(rec, key, path, max);
    if (value !== undefined && /[\u0000-\u001f\u007f]/.test(value)) {
      this.err(path, "must be a single line (no control characters)");
    }
    return value;
  }
  reqString(rec: Record<string, unknown>, key: string, path: string, max: number): string | undefined {
    const value = rec[key];
    if (value === undefined) {
      this.err(path, "required but missing");
      return undefined;
    }
    if (typeof value !== "string") {
      this.err(path, `expected string, got ${Array.isArray(value) ? "array" : typeof value}`);
      return undefined;
    }
    if (!value.length) {
      this.err(path, "must not be empty");
      return undefined;
    }
    if (value.length > max) this.err(path, `longer than ${max} characters`);
    return value;
  }
  optString(rec: Record<string, unknown>, key: string, path: string, max: number): string | undefined {
    const value = rec[key];
    if (value === undefined) return undefined;
    if (typeof value !== "string") {
      this.err(path, `expected string, got ${typeof value}`);
      return undefined;
    }
    if (value.length > max) this.err(path, `longer than ${max} characters`);
    return value;
  }
  reqRecord(rec: Record<string, unknown>, key: string, path: string): Record<string, unknown> | undefined {
    const value = rec[key];
    if (value === undefined) {
      this.err(path, "required but missing");
      return undefined;
    }
    if (!isRecord(value)) {
      this.err(path, "expected object");
      return undefined;
    }
    return value;
  }
  reqArray(rec: Record<string, unknown>, key: string, path: string, maxItems: number): unknown[] | undefined {
    const value = rec[key];
    if (value === undefined) {
      this.err(path, "required but missing (declare it explicitly, an empty array is allowed)");
      return undefined;
    }
    if (!Array.isArray(value)) {
      this.err(path, "expected array");
      return undefined;
    }
    if (value.length > maxItems) this.err(path, `more than ${maxItems} items`);
    return value;
  }
}

function checkEndpoint(c: Checker, raw: string, path: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    c.err(path, "not a valid URL");
    return undefined;
  }
  if (url.protocol === "http:") {
    if (!isLoopbackHost(url.hostname)) {
      c.err(path, "http endpoints are only allowed on loopback hosts");
    }
  } else if (url.protocol !== "https:") {
    c.err(path, `unsupported protocol "${url.protocol}" (https required)`);
  }
  if (url.username || url.password) c.err(path, "URL must not embed credentials");
  return url;
}

export type ManifestVerdict =
  | { ok: true; manifest: PluginManifest }
  | { ok: false; issues: string[] };

/** 十组字段全量校验：结构＋语义（兼容判定/保留扩展点/权限自洽）。 */
export function validateManifest(raw: unknown): ManifestVerdict {
  const c = new Checker();
  if (!isRecord(raw)) return { ok: false, issues: ["manifest: expected a JSON object"] };
  const m = raw;

  /* —— 1 身份 —— */
  const id = c.reqString(m, "id", "id", 128);
  if (id !== undefined && !ID_RE.test(id)) {
    c.err("id", "must be reverse-domain style (e.g. com.example.tool), lowercase");
  }
  c.singleLine(m, "name", "name", 80); /* loop101 */
  const version = c.reqString(m, "version", "version", 32);
  if (version !== undefined && !parseSemver(version)) {
    c.err("version", "must be an exact semver a.b.c (no ranges, no wildcards)");
  }
  c.singleLine(m, "publisher", "publisher", 80); /* loop101 */

  /* —— 2 双份描述 —— */
  c.reqString(m, "description", "description", 2000);
  c.reqString(m, "modelDescription", "modelDescription", 4000);

  /* —— 3 格式与兼容 —— */
  const manifestVersion = m["manifestVersion"];
  if (manifestVersion === undefined) c.err("manifestVersion", "required but missing");
  else if (!Number.isInteger(manifestVersion)) c.err("manifestVersion", "expected integer");
  else if (!SUPPORTED_MANIFEST_VERSIONS.includes(manifestVersion as number)) {
    c.err(
      "manifestVersion",
      `unsupported manifestVersion ${String(manifestVersion)} (host supports ${SUPPORTED_MANIFEST_VERSIONS.join(", ")})`,
    );
  }
  const engines = c.reqRecord(m, "engines", "engines");
  if (engines) {
    const host = c.reqString(engines, "host", "engines.host", 128);
    if (host !== undefined) {
      const verdict = validateVersionRange(host);
      if (!verdict.ok) c.err("engines.host", verdict.reason);
      else if (!versionSatisfies(host, PLUGIN_HOST_VERSION)) {
        c.err(
          "engines.host",
          `range "${host}" does not cover this host version ${PLUGIN_HOST_VERSION}`,
        );
      }
    }
  }

  /* —— 4 运行 —— */
  const runtime = c.reqRecord(m, "runtime", "runtime");
  let endpointUrl: URL | undefined;
  let eventsEndpointUrl: URL | undefined; /* loop101 */
  if (runtime) {
    const tier = runtime["tier"];
    if (tier === undefined) c.err("runtime.tier", "required but missing");
    else if (tier !== "L0" && tier !== "L1") {
      c.err("runtime.tier", `must be "L0" or "L1" in phase 1, got ${JSON.stringify(tier)}`);
    }
    const endpoint = c.reqString(runtime, "endpoint", "runtime.endpoint", 512);
    if (endpoint !== undefined) endpointUrl = checkEndpoint(c, endpoint, "runtime.endpoint");
    const eventsEndpoint = c.optString(runtime, "eventsEndpoint", "runtime.eventsEndpoint", 512);
    if (eventsEndpoint !== undefined) {
      eventsEndpointUrl = checkEndpoint(c, eventsEndpoint, "runtime.eventsEndpoint");
    }
  }

  /* —— 6 权限（先于贡献校验：贡献的自洽检查要引用它） —— */
  const permissions = c.reqRecord(m, "permissions", "permissions");
  const declaredSecrets = new Set<string>();
  const networkPatterns: string[] = [];
  if (permissions) {
    const network = c.reqArray(permissions, "network", "permissions.network", 32);
    if (network) {
      network.forEach((entry, i) => {
        if (typeof entry !== "string" || !isDomainPattern(entry)) {
          c.err(`permissions.network[${i}]`, "must be a domain or *.domain pattern (bare \"*\" is forbidden)");
        } else networkPatterns.push(entry);
      });
    }
    const secrets = c.reqArray(permissions, "secrets", "permissions.secrets", 16);
    if (secrets) {
      secrets.forEach((entry, i) => {
        const path = `permissions.secrets[${i}]`;
        if (!isRecord(entry)) {
          c.err(path, "expected object {name, via}");
          return;
        }
        const name = c.reqString(entry, "name", `${path}.name`, 64);
        if (name !== undefined) {
          if (!SECRET_NAME_RE.test(name)) c.err(`${path}.name`, "must match [a-z][a-z0-9_]*");
          else if (declaredSecrets.has(name)) c.err(`${path}.name`, `duplicate secret name "${name}"`);
          else declaredSecrets.add(name);
        }
        const via = entry["via"];
        if (via !== "provider-auth" && via !== "host-call") {
          c.err(`${path}.via`, 'must be "provider-auth" or "host-call"');
        }
        const header = c.optString(entry, "header", `${path}.header`, 64);
        // loop101: header name is written into the outbound request —
        // token shape only, never hop-by-hop/host/framing headers.
        if (
          header !== undefined &&
          (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(header) ||
            ["host", "content-length", "transfer-encoding", "connection", "keep-alive", "te", "trailer", "upgrade", "proxy-authorization", "proxy-connection"].includes(header.toLowerCase()))
        ) {
          c.err(`${path}.header`, "must be an HTTP header token name (host/framing/hop-by-hop headers are forbidden)");
        }
      });
    }
    const tools = c.reqArray(permissions, "tools", "permissions.tools", 32);
    if (tools) {
      tools.forEach((entry, i) => {
        if (typeof entry !== "string" || !entry || entry.length > 128) {
          c.err(`permissions.tools[${i}]`, "must be a non-empty tool name (<=128 chars)");
        }
      });
    }
  }
  // 端点域名必须在出网声明内（环回豁免，与 http 例外同口径）。
  // loop101: eventsEndpoint 同口径——此前可声明未入 network 的事件
  // 接收域名，授权面看不见、运行期又被授予闸静默吞掉。
  for (const [url, path] of [
    [endpointUrl, "runtime.endpoint"],
    [eventsEndpointUrl, "runtime.eventsEndpoint"],
  ] as const) {
    if (url && !isLoopbackHost(url.hostname)) {
      if (!networkPatterns.some((pattern) => domainMatches(pattern, url.hostname))) {
        c.err(
          path,
          `endpoint host "${url.hostname}" is not covered by permissions.network (egress is limited to declared domains)`,
        );
      }
    }
  }

  /* —— 5 贡献 —— */
  const contributions = c.reqRecord(m, "contributions", "contributions");
  let contributionCount = 0;
  if (contributions) {
    for (const point of RESERVED_EXTENSION_POINTS) {
      const value = contributions[point];
      if (value !== undefined && (!Array.isArray(value) || value.length > 0)) {
        c.err(
          `contributions.${point}`,
          "extension point is reserved in phase 1 and not open for registration",
        );
      }
    }
    const tools = contributions["tools"];
    if (tools !== undefined) {
      if (!Array.isArray(tools)) c.err("contributions.tools", "expected array");
      else {
        if (tools.length > 64) c.err("contributions.tools", "more than 64 items");
        const seen = new Set<string>();
        tools.forEach((entry, i) => {
          const path = `contributions.tools[${i}]`;
          if (!isRecord(entry)) {
            c.err(path, "expected object");
            return;
          }
          contributionCount++;
          const name = c.reqString(entry, "name", `${path}.name`, 64);
          if (name !== undefined) {
            if (!NAME_RE.test(name)) c.err(`${path}.name`, "must match [a-z][a-z0-9_]*");
            else if (seen.has(name)) c.err(`${path}.name`, `duplicate tool name "${name}"`);
            else seen.add(name);
          }
          c.reqString(entry, "description", `${path}.description`, 2000);
          c.optString(entry, "modelDescription", `${path}.modelDescription`, 4000);
          const parameters = entry["parameters"];
          if (parameters === undefined) c.err(`${path}.parameters`, "required but missing");
          else if (!isRecord(parameters) || (parameters["type"] !== undefined && parameters["type"] !== "object")) {
            c.err(`${path}.parameters`, "must be a JSON Schema object with type \"object\"");
          } else if (!boundedJson(parameters, 64, 65_536)) {
            // loop101: unbounded schema depth also collides in the
            // stable-stringify hash/signature payload past its depth cap.
            c.err(`${path}.parameters`, "schema is too deep or too large (max depth 64, max 65536 chars)");
          }
          const deprecated = entry["deprecated"];
          if (deprecated !== undefined) {
            if (!isRecord(deprecated) || typeof deprecated["since"] !== "string") {
              c.err(`${path}.deprecated`, "expected object {since, replacement?}");
            }
          }
          const usesModel = entry["usesModel"];
          if (usesModel !== undefined && typeof usesModel !== "boolean") {
            c.err(`${path}.usesModel`, "expected boolean when present");
          }
          const approvalClass = entry["approvalClass"];
          if (approvalClass !== undefined && approvalClass !== "none" && approvalClass !== "parked") {
            c.err(`${path}.approvalClass`, 'must be "none" or "parked" when present');
          }
        });
      }
    }
    const providers = contributions["providers"];
    if (providers !== undefined) {
      if (!Array.isArray(providers)) c.err("contributions.providers", "expected array");
      else {
        if (providers.length > 16) c.err("contributions.providers", "more than 16 items");
        providers.forEach((entry, i) => {
          const path = `contributions.providers[${i}]`;
          if (!isRecord(entry)) {
            c.err(path, "expected object");
            return;
          }
          contributionCount++;
          const vendor = c.reqString(entry, "vendor", `${path}.vendor`, 64);
          if (vendor !== undefined) {
            if (!VENDOR_RE.test(vendor)) c.err(`${path}.vendor`, "must match [a-z][a-z0-9-]*");
            else if (RESERVED_VENDORS.includes(vendor)) {
              c.err(`${path}.vendor`, `"${vendor}" is a built-in vendor and cannot be contributed by a plugin`);
            }
          }
          c.reqString(entry, "track", `${path}.track`, 64);
          const models = c.reqArray(entry, "models", `${path}.models`, 64);
          if (models) {
            models.forEach((model, j) => {
              if (typeof model !== "string" || !model || model.length > 128) {
                c.err(`${path}.models[${j}]`, "must be a non-empty model name (<=128 chars)");
              }
            });
          }
          if (entry["wire"] !== "openai-compatible") {
            c.err(`${path}.wire`, 'must be "openai-compatible" in phase 1');
          }
          const secret = entry["secret"];
          if (secret !== undefined) {
            if (typeof secret !== "string" || !declaredSecrets.has(secret)) {
              c.err(`${path}.secret`, "must name a secret declared in permissions.secrets");
            } else {
              const decl = (permissions?.["secrets"] as Record<string, unknown>[]).find(
                (s) => s["name"] === secret,
              );
              if (decl && decl["via"] !== "provider-auth") {
                c.err(`${path}.secret`, `secret "${secret}" must be declared with via "provider-auth"`);
              }
            }
          }
        });
      }
    }
    const events = contributions["events"];
    if (events !== undefined) {
      if (!Array.isArray(events)) c.err("contributions.events", "expected array");
      else {
        if (events.length > 32) c.err("contributions.events", "more than 32 items");
        events.forEach((entry, i) => {
          if (typeof entry !== "string" || !EVENT_PATTERN_RE.test(entry)) {
            c.err(`contributions.events[${i}]`, "must be an event type or prefix/* pattern");
          } else contributionCount++;
        });
      }
    }
    const settings = contributions["settings"];
    if (settings !== undefined) {
      if (!Array.isArray(settings)) c.err("contributions.settings", "expected array");
      else {
        if (settings.length > 32) c.err("contributions.settings", "more than 32 items");
        const seen = new Set<string>();
        settings.forEach((entry, i) => {
          const path = `contributions.settings[${i}]`;
          if (!isRecord(entry)) {
            c.err(path, "expected object");
            return;
          }
          contributionCount++;
          const key = c.reqString(entry, "key", `${path}.key`, 64);
          if (key !== undefined) {
            if (!NAME_RE.test(key)) c.err(`${path}.key`, "must match [a-z][a-z0-9_]*");
            else if (seen.has(key)) c.err(`${path}.key`, `duplicate setting key "${key}"`);
            else seen.add(key);
          }
          const type = entry["type"];
          if (type !== "string" && type !== "number" && type !== "boolean" && type !== "enum") {
            c.err(`${path}.type`, 'must be "string" | "number" | "boolean" | "enum"');
          }
          c.singleLine(entry, "label", `${path}.label`, 120); /* loop101 */
          const enumValues = entry["enum"];
          if (type === "enum") {
            if (
              !Array.isArray(enumValues) || !enumValues.length || enumValues.length > 256 ||
              enumValues.some((v) => typeof v !== "string" || !v || v.length > 128) ||
              new Set(enumValues).size !== enumValues.length
            ) {
              c.err(`${path}.enum`, "enum settings require 1-256 unique non-empty string values (<=128 chars)");
            }
          }
          const def = entry["default"];
          if (def !== undefined) {
            // loop101: default must match the declared type (it is sent
            // to the plugin verbatim); NaN/Infinity are not JSON values.
            const defOk =
              (type === "string" && typeof def === "string") ||
              (type === "number" && typeof def === "number" && Number.isFinite(def)) ||
              (type === "boolean" && typeof def === "boolean") ||
              (type === "enum" && typeof def === "string" &&
                Array.isArray(enumValues) && enumValues.includes(def));
            if (!defOk) c.err(`${path}.default`, `default must match the declared setting type "${String(type)}"`);
          }
          if (entry["maxLength"] !== undefined && (!Number.isInteger(entry["maxLength"]) || (entry["maxLength"] as number) < 1 || (entry["maxLength"] as number) > 100_000)) {
            c.err(`${path}.maxLength`, "must be an integer between 1 and 100000");
          }
        });
      }
    }
    const ui = contributions["ui"];
    if (ui !== undefined) {
      if (!Array.isArray(ui)) c.err("contributions.ui", "expected array");
      else {
        if (ui.length > 16) c.err("contributions.ui", "more than 16 items");
        const seen = new Set<string>();
        ui.forEach((entry, i) => {
          const path = `contributions.ui[${i}]`;
          if (!isRecord(entry)) {
            c.err(path, "expected object");
            return;
          }
          contributionCount++;
          if (entry["slot"] !== "workbench.sidebar") {
            c.err(`${path}.slot`, 'must be "workbench.sidebar" (the only UI slot open for registration)');
          }
          const entryId = c.reqString(entry, "id", `${path}.id`, 64);
          if (entryId !== undefined) {
            if (!NAME_RE.test(entryId)) c.err(`${path}.id`, "must match [a-z][a-z0-9_]*");
            else if (seen.has(entryId)) c.err(`${path}.id`, `duplicate ui entry id "${entryId}"`);
            else seen.add(entryId);
          }
          c.singleLine(entry, "label", `${path}.label`, 80); /* loop101 */
          const icon = c.optString(entry, "icon", `${path}.icon`, 40);
          if (icon !== undefined && !/^[a-z0-9][a-z0-9_-]*$/.test(icon)) {
            c.err(`${path}.icon`, "must be a short icon token ([a-z0-9_-]); external icon URLs are not allowed");
          }
          const order = entry["order"];
          if (order !== undefined && (!Number.isInteger(order) || (order as number) < -1000 || (order as number) > 1000)) {
            c.err(`${path}.order`, "must be an integer between -1000 and 1000");
          }
          const target = entry["target"];
          if (!isRecord(target)) {
            c.err(`${path}.target`, "expected object {kind, ...}");
          } else if (target["kind"] === "plugin-page") {
            const pagePath = c.reqString(target, "path", `${path}.target.path`, 512);
            if (pagePath !== undefined) {
              if (!pagePath.startsWith("/") || pagePath.includes("..") || includesColonSlashSlash(pagePath, "://") || includesBackslash(pagePath, "\\")) {
                c.err(`${path}.target.path`, "must be an absolute path on the plugin's own web surface (starts with /, no .., no scheme)");
              }
            }
          } else if (target["kind"] === "url") {
            const rawUrl = c.reqString(target, "url", `${path}.target.url`, 2048);
            if (rawUrl !== undefined) {
              const parsed = checkEndpoint(c, rawUrl, `${path}.target.url`);
              if (parsed && !isLoopbackHost(parsed.hostname)) {
                if (!networkPatterns.some((pattern) => domainMatches(pattern, parsed.hostname))) {
                  c.err(
                    `${path}.target.url`,
                    `url host "${parsed.hostname}" is not covered by permissions.network (sidebar links are limited to declared domains)`,
                  );
                }
              }
            }
          } else {
            c.err(`${path}.target.kind`, 'must be "plugin-page" or "url"');
          }
        });
      }
    }
    /* —— 五官后端贡献（C-M01 语音后端／C-E02 视觉转接） ——
     * 两件都是「声明＋固定名工具」形态：声明给注册点（费率/权
     * 利/在场），工具给调用面。校验三道：声明形状合法、权利声
     * 明在 Q5 枚举内、固定名工具确在 tools 里声明——缺工具的
     * 声明是空头支票，清单期即拒，不等运行期才发现调不通。 */
    const declaredToolNames = new Set<string>(
      (arrayOrEmpty(tools) /* D186 */)
        .map((t) => (isRecord(t) && typeof t["name"] === "string" ? t["name"] : undefined))
        .filter((n): n is string => n !== undefined),
    );
    const speechBackend = contributions["speechBackend"];
    if (speechBackend !== undefined) {
      if (!isRecord(speechBackend)) c.err("contributions.speechBackend", "expected object {voiceRights, creditsPer1000Chars}");
      else {
        contributionCount++;
        const rights = speechBackend["voiceRights"];
        if (rights !== "self" && rights !== "licensed" && rights !== "synthetic") {
          c.err("contributions.speechBackend.voiceRights", 'must be "self" | "licensed" | "synthetic" (Q5 voice-rights declaration is required for speech backends)');
        }
        const rate = speechBackend["creditsPer1000Chars"];
        if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
          c.err("contributions.speechBackend.creditsPer1000Chars", "must be a positive number (per-1000-chars credit rate, B3)");
        }
        if (!declaredToolNames.has("speak")) {
          c.err("contributions.speechBackend", 'declares a speech backend but no tool named "speak" in contributions.tools (the backend contract tool name is fixed)');
        }
      }
    }
    const visionRelay = contributions["visionRelay"];
    if (visionRelay !== undefined) {
      if (!isRecord(visionRelay)) c.err("contributions.visionRelay", "expected object {} (declaration only; the relay tool name is fixed)");
      else {
        contributionCount++;
        if (!declaredToolNames.has("vision_relay")) {
          c.err("contributions.visionRelay", 'declares a vision relay but no tool named "vision_relay" in contributions.tools (the relay contract tool name is fixed)');
        }
      }
    }
    if (contributionCount === 0 && c.issues.length === 0) {
      c.err("contributions", "must contribute at least one of tools/providers/events/settings/ui/speechBackend/visionRelay");
    }
  }

  /* —— 7 资源 —— */
  const resources = m["resources"];
  if (resources !== undefined) {
    if (!isRecord(resources)) c.err("resources", "expected object");
    else {
      const timeoutMs = resources["timeoutMs"];
      if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || (timeoutMs as number) < 100 || (timeoutMs as number) > 120_000)) {
        c.err("resources.timeoutMs", "must be an integer between 100 and 120000");
      }
      const maxResponseBytes = resources["maxResponseBytes"];
      if (maxResponseBytes !== undefined && (!Number.isInteger(maxResponseBytes) || (maxResponseBytes as number) < 1024 || (maxResponseBytes as number) > 4_194_304)) {
        c.err("resources.maxResponseBytes", "must be an integer between 1024 and 4194304");
      }
    }
  }

  /* —— 8 依赖 —— */
  const dependencies = m["dependencies"];
  if (dependencies !== undefined) {
    if (!isRecord(dependencies)) c.err("dependencies", "expected object");
    else {
      const plugins = dependencies["plugins"];
      if (plugins !== undefined) {
        if (!Array.isArray(plugins)) c.err("dependencies.plugins", "expected array");
        else if (plugins.length > 32) c.err("dependencies.plugins", "more than 32 items"); /* loop101 */
        else {
          plugins.forEach((entry, i) => {
            const path = `dependencies.plugins[${i}]`;
            if (!isRecord(entry)) {
              c.err(path, "expected object {id, range}");
              return;
            }
            const depId = c.reqString(entry, "id", `${path}.id`, 128);
            if (depId !== undefined && !ID_RE.test(depId)) c.err(`${path}.id`, "must be reverse-domain style");
            if (depId !== undefined && depId === id) c.err(`${path}.id`, "a plugin cannot depend on itself");
            const range = c.reqString(entry, "range", `${path}.range`, 128);
            if (range !== undefined) {
              const verdict = validateVersionRange(range);
              if (!verdict.ok) c.err(`${path}.range`, verdict.reason);
            }
          });
        }
      }
      const services = dependencies["services"];
      if (
        services !== undefined &&
        (!Array.isArray(services) || services.length > 32 ||
          services.some((s) => typeof s !== "string" || !s || s.length > 128))
      ) {
        c.err("dependencies.services", "expected an array of at most 32 service key strings (<=128 chars)");
      }
    }
  }

  /* —— 9 环境能力 —— */
  const environment = m["environment"];
  if (environment !== undefined) {
    if (!isRecord(environment)) c.err("environment", "expected object");
    else {
      const capabilities = environment["capabilities"];
      if (capabilities !== undefined) {
        if (!isRecord(capabilities)) c.err("environment.capabilities", "expected object of booleans");
        else {
          const entries = Object.entries(capabilities);
          if (entries.length > 64) c.err("environment.capabilities", "more than 64 entries"); /* loop101 */
          for (const [key, value] of entries) {
            if (!/^[a-z][a-z0-9-]{0,63}$/.test(key)) {
              c.err("environment.capabilities", `capability key "${cleanPluginText(key, 64)}" must match [a-z][a-z0-9-]*`);
            }
            if (typeof value !== "boolean") c.err(`environment.capabilities.${cleanPluginText(key, 64)}`, "expected boolean");
          }
        }
      }
    }
  }

  /* —— 10 治理 —— */
  const governance = c.reqRecord(m, "governance", "governance");
  if (governance) {
    c.reqString(governance, "license", "governance.license", 64);
    c.optString(governance, "homepage", "governance.homepage", 512);
    c.optString(governance, "support", "governance.support", 512);
  }

  if (c.issues.length) return { ok: false, issues: c.issues };
  // loop101: return a deep copy — the caller mutating its bundle object
  // after install must not rewrite the stored manifest/grants surface
  // (hash pinned at install would silently stop describing the record).
  let manifest: PluginManifest;
  try {
    manifest = structuredCloneValue(m) as unknown as PluginManifest;
  } catch {
    return { ok: false, issues: ["manifest: must be plain JSON-shaped data (no functions or cycles)"] };
  }
  return { ok: true, manifest };
}

/** 规范化哈希（钉版记录值）：sha256(稳定序列化 manifest)。 */
export function manifestHash(manifest: PluginManifest): string {
  return sha256Hex(stableStringify(manifest)); /* D143: body in runtime/sha256-hex.ts */
}

/** 事件订阅模式是否命中事件类型：精确相等或 `前缀/*`。 */
export function eventPatternMatches(pattern: string, type: string): boolean {
  if (pattern.endsWith("/*")) return type.startsWith(pattern.slice(0, -1)) && type.length > pattern.length - 1;
  return pattern === type;
}
