// 插件兼容评估（插件市场批一，2026-11-21）：validateManifest 回答「清单写得对不对」，
// 本文件回答「这台宿主装不装得了」——格式版本、宿主版本范围、运行档、宿主能力
// 词表四项结构化判定，外加授予面的超声明判定。产出的原因码是失败呈现的唯一
// 口径：安装回执、市场条目置灰、HQ 审核参考都用同一组码，不许各面自造。
// 设计正本：plugin-market-design-2026-11-21.md §2。
import {
  cleanPluginText,
  PLUGIN_HOST_VERSION,
  SUPPORTED_MANIFEST_VERSIONS,
  validateManifest,
  validateVersionRange,
  versionSatisfies,
  type PluginManifest,
} from "./manifest.js";
import { validateGrants, type PluginGrants } from "./permissions.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */

/**
 * 宿主能力词表 v1：每一键必须对应一个真实存在的宿主机制，只许随真实支持
 * 扩充，不许先占坑。插件在 environment.capabilities 里以 true 声明「我需要」
 * 的键不在词表内 → capability-unsupported 拒装（fail-closed）；false 只是
 * 显式不要，不拒。
 */
export const HOST_CAPABILITY_VOCABULARY: readonly string[] = [
  // 插件可请宿主代办 secret-http / 代跑宿主工具（host.ts processHostCalls）。
  "host-calls",
  // 宿主向插件投递会话事件（host.ts deliverEvent，eventsEndpoint）。
  "event-delivery",
  // 插件声明设置字段、由宿主渲染与保管（contributions.settings）。
  "settings",
  // 插件可贡献模型供应商（contributions.providers）。
  "model-providers",
  // 插件可贡献工作台 UI 条目（contributions.ui，身体 B6-① 开放：一期仅侧边栏槽位）。
  "ui-contributions",
];

/** 本机开放的运行档：L0 远程 HTTP（代码跑插件自家服务端）/L1 MCP 独立进程。
 *  进程内运行档（L2+）不开——不可信代码永不进程内执行（设计 §5 纪律一）。 */
export const SUPPORTED_RUNTIME_TIERS: readonly string[] = ["L0", "L1"];

export interface PluginCompatReason {
  code: string;
  field?: string;
  message: string;
  /** manifest-invalid 时附带的 validateManifest 全量 issues。 */
  issues?: string[];
}

export interface PluginCompatReport {
  ok: boolean;
  pluginId: string | null;
  hostVersion: string;
  reasons: PluginCompatReason[];
}

/** 本机兼容画像：市场呈现与外部核对的单一事实源。 */
export const HOST_COMPATIBILITY_PROFILE = {
  hostVersion: PLUGIN_HOST_VERSION,
  supportedManifestVersions: SUPPORTED_MANIFEST_VERSIONS,
  capabilityVocabulary: HOST_CAPABILITY_VOCABULARY,
  supportedRuntimeTiers: SUPPORTED_RUNTIME_TIERS,
} as const;

/** 插件声明「需要」的能力键（environment.capabilities 中值为 true 的键）。 */
export function requiredCapabilities(raw: unknown): string[] {
  if (!isRecord(raw)) return [];
  const environment = raw["environment"];
  if (!isRecord(environment)) return [];
  const capabilities = environment["capabilities"];
  if (!isRecord(capabilities)) return [];
  return Object.entries(capabilities)
    .filter(([, value]) => value === true)
    .map(([key]) => key);
}

/**
 * 兼容评估（纯函数、无 IO）：先对四个结构化字段做定点探针给出精确原因码，
 * 再跑 validateManifest 收全量合法性（不一致时以探针码为准、manifest-invalid
 * 附全量 issues 兜底）。ok 当且仅当 reasons 为空。
 */
export function evaluatePluginCompatibility(raw: unknown): PluginCompatReport {
  const reasons: PluginCompatReason[] = [];
  const pluginId =
    isRecord(raw) && typeof raw["id"] === "string"
      ? cleanPluginText(raw["id"], 128) || null /* loop101: no line forgery */
      : null;

  if (isRecord(raw)) {
    const manifestVersion = raw["manifestVersion"];
    if (
      Number.isInteger(manifestVersion) &&
      !SUPPORTED_MANIFEST_VERSIONS.includes(manifestVersion as number)
    ) {
      reasons.push({
        code: "manifest-version-unsupported",
        field: "manifestVersion",
        message: `manifestVersion ${String(manifestVersion)} is not supported (host supports ${SUPPORTED_MANIFEST_VERSIONS.join(", ")})`,
      });
    }

    const engines = raw["engines"];
    const hostRange =
      isRecord(engines) && typeof engines["host"] === "string"
        ? (engines["host"] as string)
        : null;
    if (hostRange !== null) {
      const verdict = validateVersionRange(hostRange);
      if (!verdict.ok) {
        reasons.push({
          code: "host-range-invalid",
          field: "engines.host",
          message: verdict.reason,
        });
      } else if (!versionSatisfies(hostRange, PLUGIN_HOST_VERSION)) {
        reasons.push({
          code: "host-version-mismatch",
          field: "engines.host",
          message: `range "${cleanPluginText(hostRange)}" does not cover this host version ${PLUGIN_HOST_VERSION}`,
        });
      }
    }

    const runtime = raw["runtime"];
    const tier =
      isRecord(runtime) && typeof runtime["tier"] === "string"
        ? (runtime["tier"] as string)
        : null;
    if (tier !== null && !SUPPORTED_RUNTIME_TIERS.includes(tier)) {
      reasons.push({
        code: "runtime-tier-unsupported",
        field: "runtime.tier",
        message: `runtime tier "${cleanPluginText(tier, 64)}" is not supported (this host runs L0 remote HTTP / L1 MCP subprocess plugins only)`,
      });
    }

    const unsupported = requiredCapabilities(raw).filter(
      (key) => !HOST_CAPABILITY_VOCABULARY.includes(key),
    );
    if (unsupported.length) {
      reasons.push({
        code: "capability-unsupported",
        field: "environment.capabilities",
        message: `requires host capabilities this host does not offer: ${unsupported.map((k) => cleanPluginText(k, 64)).join(", ")}`,
      });
    }
  }

  const verdict = validateManifest(raw);
  if (!verdict.ok) {
    reasons.push({
      code: "manifest-invalid",
      message: "manifest failed validation",
      issues: verdict.issues,
    });
  }

  return { ok: reasons.length === 0, pluginId, hostVersion: PLUGIN_HOST_VERSION, reasons };
}

/**
 * 授予面兼容：授予集必须是声明子集（声明—授予白名单模型），越界逐项给
 * grant-exceeds-declaration。底层判定沿用 validateGrants，本函数只做
 * 结构化原因码包装，供授权面与市场呈现共用口径。
 */
export function evaluateGrantCompatibility(
  manifest: PluginManifest,
  grants: PluginGrants,
): PluginCompatReport {
  const reasons: PluginCompatReason[] = validateGrants(manifest, grants).map(
    (message) => ({ code: "grant-exceeds-declaration", message }),
  );
  return {
    ok: reasons.length === 0,
    pluginId: manifest.id,
    hostVersion: PLUGIN_HOST_VERSION,
    reasons,
  };
}
