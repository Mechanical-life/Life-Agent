// 外部插件清单格式兼容（G-63 余项①）：只读解析三种外部格式
// ——agent-plugins.org 开放标准（根 plugin.json＋skills/＋mcp.json)、
// Cursor 插件（.cursor-plugin/plugin.json)、Grok 插件
// (.grok-plugin/plugin.json＋.mcp.json)。兼容是单向读取：把外
// 部包里的**连接器声明**与**技能部件**抽出来，交给本框架自己
// 的准入面处置；不反向生成任何外部格式、不冒充任何一家的官
// 方清单。
// 纪律三条钉死：
//   1. 只取连接器与技能：会执行代码的部件（hooks/commands/
//      agents/LSP/rules 等）一律跳过，并在报告里逐项明说跳过
//      了什么、为什么——沉默丢弃不许（与 Rakazo 自身做法同向）。
//   2. 外部清单是不可信输入：JSON 形状逐项校验、路径必须留在
//      包内（.. 逃逸拒）、MCP env/headers 只记键名永不回显值
//      （值可能是密钥）；抽出的技能内容仍须走 SkillStore 的扫
//      描＋确认准入（importExternalPackageSkills 以 draft 入册）。
//   3. 连接器只出声明不出连接：是否真的注册/连接由装配层另行
//      决定，本层不碰网络、不起进程。

import { isCommitSha } from "../kernel/source-pin.js";
import { cleanPluginText } from "./manifest.js"; /* loop101 */

/** 包文件面：posix 相对路径 → 文本内容（装配侧读目录/解包后喂入）。 */
export type ExternalPackageFiles = Readonly<Record<string, string>>;

export type ExternalManifestFormat = "agent-plugins" | "cursor-plugin" | "grok-plugin";

export const AGENT_PLUGINS_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";

export interface ExternalConnectorDecl {
  name: string;
  transport: "stdio" | "streamable-http" | "sse";
  command?: string;
  args?: string[];
  url?: string;
  /** 只记键名——env 值可能是密钥，永不进报告。 */
  envKeys: string[];
  /** 只记键名（同上）。 */
  headerKeys: string[];
  /** 出处文件（如 "mcp.json" / ".mcp.json"）。 */
  source: string;
}

export interface ExternalSkillComponent {
  /** 技能目录名（skills/<name>/SKILL.md 的 <name>）。 */
  name: string;
  /** SKILL.md 在包内的路径。 */
  path: string;
}

export interface ExternalSkippedComponent {
  kind: string;
  name: string;
  reason: string;
}

export interface ExternalManifestReport {
  format: ExternalManifestFormat | null;
  name: string;
  version?: string;
  description?: string;
  connectors: ExternalConnectorDecl[];
  skills: ExternalSkillComponent[];
  skipped: ExternalSkippedComponent[];
  issues: string[];
  /** 包自身声明的源 commit（如 Grok 市场条目的 sha），供导入侧钉源。 */
  sourceCommit?: string;
}

/* ---------------- 基础工具 ---------------- */

function normalizePath(path: string): string {
  return String(path || "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");
}

function normalizeFiles(files: ExternalPackageFiles, issues?: string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!files || typeof files !== "object" || Array.isArray(files)) return out; /* loop101 */
  for (const [key, value] of Object.entries(files)) {
    const norm = normalizePath(key);
    // loop101: "./plugin.json" vs "plugin.json" (or "/plugin.json") must
    // not silently overwrite — first wins and the ambiguity is reported.
    if (out.has(norm)) {
      issues?.push(`duplicate package path "${cleanPluginText(norm)}" after normalization — later copy ignored`);
      continue;
    }
    if (typeof value !== "string") {
      issues?.push(`package file "${cleanPluginText(norm)}" is not text — ignored`);
      continue;
    }
    out.set(norm, value);
  }
  return out;
}

/** 包内路径断言：归一后不许带 .. 段（外部清单是不可信输入）。 */
function containedPath(path: string): string | null {
  const norm = normalizePath(path);
  if (!norm || norm.split("/").includes("..")) return null;
  return norm;
}

function readJson(files: Map<string, string>, path: string, issues: string[]): Record<string, unknown> | null {
  const raw = files.get(path);
  if (raw === undefined) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      issues.push(`${path}: expected a JSON object`);
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    issues.push(`${path}: invalid JSON (${(error as Error).message})`);
    return null;
  }
}

function str(value: unknown): string | undefined {
  // loop101: report fields are single-line capped (no line forgery).
  return typeof value === "string" && value.trim() ? cleanPluginText(value, 512) : undefined;
}

function strList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map((v) => v.trim());
  return [];
}

/* ---------------- MCP 服务器声明抽取（三家共用形状） ---------------- */

function parseMcpServers(config: Record<string, unknown> | null, source: string, issues: string[]): ExternalConnectorDecl[] {
  if (!config) return [];
  const mapRaw =
    config.mcpServers && typeof config.mcpServers === "object" && !Array.isArray(config.mcpServers)
      ? (config.mcpServers as Record<string, unknown>)
      : config;
  const out: ExternalConnectorDecl[] = [];
  for (const [name, raw] of Object.entries(mapRaw)) {
    if (name === "$schema") continue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      issues.push(`${source}: MCP server "${cleanPluginText(name, 128)}" is not an object — skipped`);
      continue;
    }
    const server = raw as Record<string, unknown>;
    const command = str(server.command);
    const url = str(server.url);
    const typeField = str(server.type);
    const cleanName = cleanPluginText(name, 128);
    // loop101: declared transport must match its payload — "stdio" with
    // only a url (or an unknown type silently read as stdio) misleads
    // the admission face about whether local code would run.
    if (typeField !== undefined && !["stdio", "streamable-http", "sse", "http"].includes(typeField)) {
      issues.push(`${source}: MCP server "${cleanName}" declares unknown transport "${cleanPluginText(typeField, 64)}" — skipped`);
      continue;
    }
    const transport: ExternalConnectorDecl["transport"] | null =
      typeField === "stdio" || typeField === "streamable-http" || typeField === "sse"
        ? typeField
        : typeField === "http"
          ? "streamable-http"
          : command
            ? "stdio"
            : url
              ? "streamable-http"
              : null;
    if (!transport || (transport === "stdio" && !command) || (transport !== "stdio" && !url)) {
      issues.push(`${source}: MCP server "${cleanName}" transport does not match its command/url — skipped`);
      continue;
    }
    if (Array.isArray(server.args) && server.args.some((a) => typeof a !== "string")) {
      issues.push(`${source}: MCP server "${cleanName}" args contain non-strings — skipped`);
      continue;
    }
    if (Array.isArray(server.args) && server.args.length > 64) {
      issues.push(`${source}: MCP server "${cleanName}" declares more than 64 args — skipped`);
      continue;
    }
    const env = server.env && typeof server.env === "object" && !Array.isArray(server.env) ? Object.keys(server.env as object) : [];
    const headers =
      server.headers && typeof server.headers === "object" && !Array.isArray(server.headers)
        ? Object.keys(server.headers as object)
        : [];
    out.push({
      name: cleanName,
      transport,
      ...(command ? { command } : {}),
      ...(Array.isArray(server.args) ? { args: server.args.filter((a): a is string => typeof a === "string") } : {}),
      ...(url ? { url } : {}),
      envKeys: env.map((k) => cleanPluginText(k, 128)).sort(),
      headerKeys: headers.map((k) => cleanPluginText(k, 128)).sort(),
      source,
    });
  }
  return out;
}

/* ---------------- 技能部件发现 ---------------- */

/** 按 skills/<name>/SKILL.md 的固定位置发现（immediate 子目录，不深搜）。 */
function discoverSkills(files: Map<string, string>, prefix: string): ExternalSkillComponent[] {
  const out: ExternalSkillComponent[] = [];
  // loop101: prefix comes from declared paths — escape regex syntax
  // ("*.example.com" as a skills path threw SyntaxError / over-matched).
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}([^/]+)\/SKILL\.md$`);
  for (const path of files.keys()) {
    const m = re.exec(path);
    // loop101: skills/../SKILL.md is not a skill named "..".
    if (m && m[1] !== "." && m[1] !== "..") out.push({ name: cleanPluginText(m[1], 128), path });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** 清单显式给的技能路径（目录或 SKILL.md 文件）→ 部件清单。 */
function skillsFromDeclaredPaths(
  files: Map<string, string>,
  declared: string[],
  issues: string[],
): ExternalSkillComponent[] {
  const out: ExternalSkillComponent[] = [];
  const seen = new Set<string>();
  const push = (name: string, path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ name, path });
  };
  for (const rawPath of declared) {
    const path = containedPath(rawPath);
    if (!path) {
      issues.push(`skills path "${cleanPluginText(rawPath)}" escapes the package — skipped`);
      continue;
    }
    if (path.endsWith("SKILL.md")) {
      if (files.has(path)) push(path.split("/").slice(-2, -1)[0] ?? path, path);
      else issues.push(`skills path "${cleanPluginText(rawPath)}" not found in the package — skipped`);
      continue;
    }
    // 目录：先看目录本身，再看一层子目录（与固定位置发现同口径）。
    if (files.has(`${path}/SKILL.md`)) {
      push(path.split("/").pop() ?? path, `${path}/SKILL.md`);
      continue;
    }
    const sub = discoverSkills(files, `${path}/`);
    if (sub.length) sub.forEach((s) => push(s.name, s.path));
    else issues.push(`skills path "${cleanPluginText(rawPath)}" contains no SKILL.md — skipped`);
  }
  return out;
}

/** 目录型跳过部件枚举（commands/agents/rules 等）：逐个文件列名跳过。 */
function enumerateSkipped(
  files: Map<string, string>,
  dir: string,
  kind: string,
  reason: string,
  skipped: ExternalSkippedComponent[],
): void {
  const prefix = `${dir}/`;
  for (const path of [...files.keys()].sort()) {
    if (path.startsWith(prefix)) skipped.push({ kind, name: path, reason });
  }
}

/* ---------------- 三家格式解析 ---------------- */

function baseReport(format: ExternalManifestFormat | null): ExternalManifestReport {
  return { format, name: "", connectors: [], skills: [], skipped: [], issues: [] };
}

function parseAgentPlugins(files: Map<string, string>): ExternalManifestReport {
  const report = baseReport("agent-plugins");
  const manifest = readJson(files, "plugin.json", report.issues);
  if (!manifest) {
    report.issues.push("plugin.json: missing or unreadable — an Agent Plugins package requires it");
    return report;
  }
  if (manifest.$schema !== AGENT_PLUGINS_SCHEMA) {
    report.issues.push(`plugin.json: $schema is not the Agent Plugins 1.0.0 schema — treated as unrecognized`);
    report.format = null;
    return report;
  }
  report.name = str(manifest.name) ?? "";
  if (!report.name) report.issues.push("plugin.json: name is required");
  const version = str(manifest.version);
  if (version) report.version = version;
  const description = str(manifest.description);
  if (description) report.description = description;
  report.skills = discoverSkills(files, "skills/");
  report.connectors = parseMcpServers(readJson(files, "mcp.json", report.issues), "mcp.json", report.issues);
  const extensions = manifest.extensions;
  if (extensions && typeof extensions === "object" && !Array.isArray(extensions)) {
    for (const key of Object.keys(extensions)) {
      report.skipped.push({
        kind: "extension",
        name: key,
        reason: "client-specific extension namespace — not imported (only skills and connectors are)",
      });
    }
  }
  return report;
}

function parseCursorPlugin(files: Map<string, string>): ExternalManifestReport {
  const report = baseReport("cursor-plugin");
  const manifest = readJson(files, ".cursor-plugin/plugin.json", report.issues);
  if (!manifest) {
    report.issues.push(".cursor-plugin/plugin.json: missing or unreadable — a Cursor plugin package requires it");
    return report;
  }
  report.name = str(manifest.name) ?? "";
  if (!report.name) report.issues.push(".cursor-plugin/plugin.json: name is required");
  const version = str(manifest.version);
  if (version) report.version = version;
  const description = str(manifest.description);
  if (description) report.description = description;
  const declaredSkills = strList(manifest.skills);
  report.skills = declaredSkills.length
    ? skillsFromDeclaredPaths(files, declaredSkills, report.issues)
    : discoverSkills(files, "skills/");
  // mcpServers：路径串 → 读该文件；对象 → 内联；数组 → 逐项。缺省发现根 mcp.json。
  const mcpField = manifest.mcpServers;
  if (typeof mcpField === "string") {
    const path = containedPath(mcpField);
    if (path) report.connectors = parseMcpServers(readJson(files, path, report.issues), path, report.issues);
    else report.issues.push(`mcpServers path "${cleanPluginText(mcpField)}" escapes the package — skipped`);
  } else if (Array.isArray(mcpField)) {
    for (const entry of mcpField) {
      if (typeof entry === "string") {
        const path = containedPath(entry);
        if (path) report.connectors.push(...parseMcpServers(readJson(files, path, report.issues), path, report.issues));
        else report.issues.push(`mcpServers path "${cleanPluginText(entry)}" escapes the package — skipped`); /* loop101 */
      } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        report.connectors.push(...parseMcpServers(entry as Record<string, unknown>, ".cursor-plugin/plugin.json (inline)", report.issues));
      }
    }
  } else if (mcpField && typeof mcpField === "object") {
    report.connectors = parseMcpServers(mcpField as Record<string, unknown>, ".cursor-plugin/plugin.json (inline)", report.issues);
  } else if (files.has("mcp.json")) {
    report.connectors = parseMcpServers(readJson(files, "mcp.json", report.issues), "mcp.json", report.issues);
  }
  // 跳过部件逐项明说（只取技能与连接器，其余不进）：清单显式
  // 给的路径逐项列；指向目录的展开成目录内文件，不重复报目录本身。
  const skipDeclared = (declared: string[], kind: string, reason: string) => {
    for (const path of declared) {
      const norm = containedPath(path);
      if (norm && [...files.keys()].some((k) => k.startsWith(`${norm}/`))) {
        enumerateSkipped(files, norm, kind, reason, report.skipped);
      } else {
        report.skipped.push({ kind, name: path, reason });
      }
    }
  };
  const RULE_REASON = "Cursor rules are host-specific prompt files — not imported (only skills and connectors are)";
  const AGENT_REASON = "agent definitions are executable components — not imported";
  const COMMAND_REASON = "agent-executable command files — not imported";
  skipDeclared(strList(manifest.rules), "rule", RULE_REASON);
  if (!strList(manifest.rules).length) enumerateSkipped(files, "rules", "rule", RULE_REASON, report.skipped);
  skipDeclared(strList(manifest.agents), "agent", AGENT_REASON);
  if (!strList(manifest.agents).length) enumerateSkipped(files, "agents", "agent", AGENT_REASON, report.skipped);
  skipDeclared(strList(manifest.commands), "command", COMMAND_REASON);
  if (!strList(manifest.commands).length) enumerateSkipped(files, "commands", "command", COMMAND_REASON, report.skipped);
  if (manifest.hooks !== undefined) {
    report.skipped.push({ kind: "hooks", name: "hooks", reason: "hooks execute code around agent actions — never imported" });
  }
  if (manifest.variables !== undefined) {
    report.skipped.push({ kind: "variables", name: "variables", reason: "configuration declarations are not imported — declare configuration through host settings instead" });
  }
  return report;
}

function parseGrokPlugin(files: Map<string, string>): ExternalManifestReport {
  const report = baseReport("grok-plugin");
  const manifest = readJson(files, ".grok-plugin/plugin.json", report.issues);
  if (!manifest) {
    if (files.has(".grok-plugin/marketplace.json")) {
      report.issues.push(".grok-plugin/marketplace.json is a marketplace catalog, not a plugin package — nothing to import from it directly");
    } else {
      report.issues.push(".grok-plugin/plugin.json: missing or unreadable");
    }
    return report;
  }
  report.name = str(manifest.name) ?? "";
  if (!report.name) report.issues.push(".grok-plugin/plugin.json: name is required");
  const version = str(manifest.version);
  if (version) report.version = version;
  const description = str(manifest.description);
  if (description) report.description = description;
  const declaredSkills = strList(manifest.skills);
  report.skills = declaredSkills.length
    ? skillsFromDeclaredPaths(files, declaredSkills, report.issues)
    : discoverSkills(files, "skills/");
  const mcpPath = files.has(".mcp.json") ? ".mcp.json" : files.has("mcp.json") ? "mcp.json" : null;
  if (mcpPath) report.connectors = parseMcpServers(readJson(files, mcpPath, report.issues), mcpPath, report.issues);
  enumerateSkipped(files, "commands", "command", "agent-executable command files — not imported", report.skipped);
  enumerateSkipped(files, "agents", "agent", "agent definitions are executable components — not imported", report.skipped);
  if (files.has("hooks/hooks.json")) {
    report.skipped.push({ kind: "hooks", name: "hooks/hooks.json", reason: "hooks execute code around agent actions — never imported" });
  }
  if (files.has(".lsp.json")) {
    report.skipped.push({ kind: "lsp", name: ".lsp.json", reason: "language server configs execute local binaries — not imported" });
  }
  // 包自身声明的源 commit（市场条目形态的 sha/commit 字段）→ 导入钉源候选。
  const commitCandidate = str(manifest.sha) ?? str(manifest.commit);
  if (commitCandidate && isCommitSha(commitCandidate)) report.sourceCommit = commitCandidate;
  return report;
}

/**
 * 解析一个外部插件包（文件面输入）：按清单位置识别格式——
 * .cursor-plugin/plugin.json → Cursor；.grok-plugin/ → Grok；
 * 根 plugin.json → Agent Plugins（$schema 不符则不认）。识别
 * 不了返回 format=null＋issues，不猜。
 */
export function parseExternalPackage(filesInput: ExternalPackageFiles): ExternalManifestReport {
  const dupIssues: string[] = [];
  const files = normalizeFiles(filesInput, dupIssues);
  const finish = (report: ExternalManifestReport): ExternalManifestReport => {
    report.issues.push(...dupIssues);
    return report;
  };
  if (files.has(".cursor-plugin/plugin.json")) return finish(parseCursorPlugin(files));
  if (files.has(".grok-plugin/plugin.json") || files.has(".grok-plugin/marketplace.json")) return finish(parseGrokPlugin(files));
  if (files.has("plugin.json")) return finish(parseAgentPlugins(files));
  const report = baseReport(null);
  report.issues.push(
    "no recognized plugin manifest found (looked for plugin.json, .cursor-plugin/plugin.json, .grok-plugin/plugin.json)",
  );
  return finish(report);
}

/* ---------------- 技能部件导入桥 ---------------- */

/** 技能入册面（装配侧以 SkillStore.importSkill 绑定；鸭子类型，不反向依赖技能层实现）。 */
export interface ExternalSkillImporter {
  importSkill(input: {
    ownerId: string;
    content: string;
    sourceType?: string;
    sourceDetail?: string;
    status?: "draft" | "active";
    sourcePin?: { commit: string; source?: string };
  }): { id: string; name: string; scan: { level: string } };
}

export interface ExternalSkillImportOutcome {
  skill: string;
  path: string;
  status: "imported" | "skipped";
  reason?: string;
  skillId?: string;
  scanLevel?: string;
}

/**
 * 把兼容报告里的技能部件入册：逐个走导入方的正常准入路径
 * （扫描＋确认键纪律都在导入方），一律以 draft 入册——兼容层
 * 只负责搬运，启用与否由技能面自己的闸决定。内容不在文件面
 * 里、或文档解析不过的，逐项 skipped 并写明原因。
 */
export function importExternalPackageSkills(
  report: ExternalManifestReport,
  filesInput: ExternalPackageFiles,
  importer: ExternalSkillImporter,
  options: { ownerId: string; sourceCommit?: string },
): ExternalSkillImportOutcome[] {
  const files = normalizeFiles(filesInput);
  const commit = options.sourceCommit ?? report.sourceCommit;
  const outcomes: ExternalSkillImportOutcome[] = [];
  // loop101: the report is caller-supplied — re-assert containment,
  // owner and commit shape here instead of trusting the parse step.
  const commitOk = commit === undefined || isCommitSha(commit);
  for (const skill of report.skills ?? []) {
    if (!options.ownerId || !commitOk || !containedPath(skill.path) || containedPath(skill.path) !== skill.path) {
      outcomes.push({ skill: cleanPluginText(skill.name, 128), path: cleanPluginText(skill.path),
        status: "skipped",
        reason: !options.ownerId ? "ownerId is required" : !commitOk ? "sourceCommit is not a full commit sha" : "skill path escapes the package" });
      continue;
    }
    const content = files.get(skill.path);
    if (content === undefined) {
      outcomes.push({ skill: skill.name, path: skill.path, status: "skipped", reason: "skill content not present in the provided package files" });
      continue;
    }
    try {
      const record = importer.importSkill({
        ownerId: options.ownerId,
        content,
        sourceType: "external-plugin",
        sourceDetail: `${report.format ?? "unknown"}:${cleanPluginText(report.name, 128)}`,
        status: "draft",
        ...(commit ? { sourcePin: { commit, source: `${report.format ?? "unknown"}:${cleanPluginText(report.name, 128)}` } } : {}),
      });
      outcomes.push({ skill: skill.name, path: skill.path, status: "imported", skillId: record.id, scanLevel: record.scan.level });
    } catch (error) {
      outcomes.push({ skill: skill.name, path: skill.path, status: "skipped", reason: `import refused: ${(error as Error).message}` });
    }
  }
  return outcomes;
}
