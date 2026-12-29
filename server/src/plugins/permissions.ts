// 插件权限模型（批 7）：声明—授予分离。manifest 里的是「声明」，
// 本文件的 Grants 是「授予」——授予恒为声明的子集，由显式 grant
// 动作产生并入审计；运行时一切出网/密钥/工具面检查都对授予集求值，
// 未授予即不存在（fail-closed）。更新提权＝新声明超出已授予的部分，
// 由 escalationDiff 计算，非空即冻结在 update-pending 等待再确认。

import { cleanPluginText, type PluginManifest } from "./manifest.js"; /* loop101 */
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */

export interface PluginGrants {
  /** 已授予的出网域名模式（声明集的子集）。 */
  network: string[];
  /** 已授予的密钥名（声明集的子集）。 */
  secrets: string[];
  /** 已授予的 hostCalls 代跑工具名（声明集的子集）。 */
  tools: string[];
  contributions: {
    /** 已授予启用的贡献工具名（声明集的子集）。 */
    tools: string[];
    providers: boolean;
    events: boolean;
    settings: boolean;
    /** UI 贡献（侧边栏条目）已授予呈现（身体 B6-①；旧记录无此字段＝未授予，读面一律按 false 求值）。 */
    ui: boolean;
  };
}

export function emptyGrants(): PluginGrants {
  return {
    network: [],
    secrets: [],
    tools: [],
    contributions: { tools: [], providers: false, events: false, settings: false, ui: false },
  };
}

/** 全量授予（用户在授权面确认全部声明时使用）。 */
export function fullGrants(manifest: PluginManifest): PluginGrants {
  return {
    network: [...manifest.permissions.network],
    secrets: manifest.permissions.secrets.map((s) => s.name),
    tools: [...manifest.permissions.tools],
    contributions: {
      tools: (manifest.contributions.tools ?? []).map((t) => t.name),
      providers: (manifest.contributions.providers ?? []).length > 0,
      events: (manifest.contributions.events ?? []).length > 0,
      settings: (manifest.contributions.settings ?? []).length > 0,
      ui: (manifest.contributions.ui ?? []).length > 0,
    },
  };
}

function stringList(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
}
/** loop101: normalize an untrusted grants shape; null = malformed. */
export function normalizeGrants(raw: unknown): PluginGrants | null {
  if (!isRecord(raw)) return null;
  const network = stringList(raw["network"]);
  const secrets = stringList(raw["secrets"]);
  const tools = stringList(raw["tools"]);
  const contrib = raw["contributions"];
  if (!network || !secrets || !tools || !isRecord(contrib)) return null;
  const contribTools = stringList(contrib["tools"]);
  if (!contribTools) return null;
  for (const key of ["providers", "events", "settings", "ui"]) {
    if (contrib[key] !== undefined && typeof contrib[key] !== "boolean") return null;
  }
  const knownTop = new Set(["network", "secrets", "tools", "contributions"]);
  const knownContrib = new Set(["tools", "providers", "events", "settings", "ui"]);
  if (Object.keys(raw).some((k) => !knownTop.has(k))) return null;
  if (Object.keys(contrib).some((k) => !knownContrib.has(k))) return null;
  const dedupe = (xs: string[]) => [...new Set(xs)];
  return {
    network: dedupe(network), secrets: dedupe(secrets), tools: dedupe(tools),
    contributions: {
      tools: dedupe(contribTools),
      providers: contrib["providers"] === true,
      events: contrib["events"] === true,
      settings: contrib["settings"] === true,
      ui: contrib["ui"] === true,
    },
  };
}

/** 授予合法性：每一项都必须是声明的子集；越界授予即非法（不许凭空造权）。 */
export function validateGrants(manifest: PluginManifest, grants: PluginGrants): string[] {
  // loop101: malformed shapes (string-as-list, missing contributions,
  // truthy non-booleans, unknown fields) are issues, never throws and
  // never char-by-char / substring interpretations.
  const normalized = normalizeGrants(grants);
  if (!normalized) return ["grants: malformed grants shape (expected network/secrets/tools string arrays and contributions object)"];
  grants = normalized;
  const issues: string[] = [];
  const declaredNetwork = new Set(manifest.permissions.network);
  for (const pattern of grants.network) {
    if (!declaredNetwork.has(pattern)) issues.push(`network grant "${cleanPluginText(pattern)}" is not declared in the manifest`);
  }
  const declaredSecrets = new Set(manifest.permissions.secrets.map((s) => s.name));
  for (const name of grants.secrets) {
    if (!declaredSecrets.has(name)) issues.push(`secret grant "${cleanPluginText(name)}" is not declared in the manifest`);
  }
  const declaredTools = new Set(manifest.permissions.tools);
  for (const name of grants.tools) {
    if (!declaredTools.has(name)) issues.push(`tool grant "${cleanPluginText(name)}" is not declared in the manifest`);
  }
  const declaredContribTools = new Set((manifest.contributions.tools ?? []).map((t) => t.name));
  for (const name of grants.contributions.tools) {
    if (!declaredContribTools.has(name)) {
      issues.push(`contribution tool grant "${cleanPluginText(name)}" is not declared in the manifest`);
    }
  }
  if (grants.contributions.providers && !(manifest.contributions.providers ?? []).length) {
    issues.push("providers grant given but the manifest declares no providers");
  }
  if (grants.contributions.events && !(manifest.contributions.events ?? []).length) {
    issues.push("events grant given but the manifest declares no event subscriptions");
  }
  if (grants.contributions.settings && !(manifest.contributions.settings ?? []).length) {
    issues.push("settings grant given but the manifest declares no settings");
  }
  if (grants.contributions.ui && !(manifest.contributions.ui ?? []).length) {
    issues.push("ui grant given but the manifest declares no ui contributions");
  }
  return issues;
}

export interface EscalationDiff {
  network: string[];
  secrets: string[];
  tools: string[];
  contributionTools: string[];
  providers: boolean;
  events: boolean;
  settings: boolean;
  ui: boolean;
  /** 任一面有新增未授予项即 true。 */
  any: boolean;
}

/** 提权差集：新 manifest 的声明相对「已授予集」多出的部分。 */
export function escalationDiff(manifest: PluginManifest, grantsInput: PluginGrants): EscalationDiff {
  // loop101: malformed persisted grants count as empty (fail-closed:
  // everything escalates), never substring membership on a string.
  const grants = normalizeGrants(grantsInput) ?? emptyGrants();
  const network = manifest.permissions.network.filter((p) => !grants.network.includes(p));
  const secrets = manifest.permissions.secrets
    .map((s) => s.name)
    .filter((name) => !grants.secrets.includes(name));
  const tools = manifest.permissions.tools.filter((t) => !grants.tools.includes(t));
  const contributionTools = (manifest.contributions.tools ?? [])
    .map((t) => t.name)
    .filter((name) => !grants.contributions.tools.includes(name));
  const providers = (manifest.contributions.providers ?? []).length > 0 && !grants.contributions.providers;
  const events = (manifest.contributions.events ?? []).length > 0 && !grants.contributions.events;
  const settings = (manifest.contributions.settings ?? []).length > 0 && !grants.contributions.settings;
  const ui = (manifest.contributions.ui ?? []).length > 0 && !grants.contributions.ui;
  return {
    network,
    secrets,
    tools,
    contributionTools,
    providers,
    events,
    settings,
    ui,
    any:
      network.length > 0 ||
      secrets.length > 0 ||
      tools.length > 0 ||
      contributionTools.length > 0 ||
      providers ||
      events ||
      settings ||
      ui,
  };
}

/** 审计摘要形状（只含名称/域名集，永不含密钥值）。 */
export function grantsSummary(grantsInput: PluginGrants): Record<string, unknown> {
  const grants = normalizeGrants(grantsInput) ?? emptyGrants(); /* loop101 */
  return {
    network: [...grants.network],
    secrets: [...grants.secrets],
    tools: [...grants.tools],
    contributions: {
      tools: [...grants.contributions.tools],
      providers: grants.contributions.providers,
      events: grants.contributions.events,
      settings: grants.contributions.settings,
      ui: grants.contributions.ui === true,
    },
  };
}
