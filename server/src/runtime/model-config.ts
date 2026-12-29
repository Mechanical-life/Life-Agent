// 首装向导模型配置接线（身体 B1 收尾批）：向导（botwork-installer/
// wizard）把用户填的 BYOK 钥与模型档落 <dataDir>/firstrun/model-
// config.json；本模块是这份文件的唯一框架侧读者——守护进程启动时
// 经 entry.ts 加载、装配进运行时本地模型面的 cloudEntries（云 BYO
// 兜底链），钥与模型档由此真生效（批 11 modelChain 消费）。
//
// 形状契约（与向导 POST /api/model 的落盘形状逐字对齐）：
//   { provider: "anthropic"|"deepseek"|"custom", baseUrl?: string,
//     model: string, tier: "fast"|"balanced"|"strong",
//     apiKey: string, verified: boolean, savedAt?: number }
// provider 映射到框架凭据面：anthropic/deepseek 同名原生厂商；
// custom＝用户自填端点的 OpenAI 兼容面 → "openai-compatible"
// （baseUrl 必填）。映射后一律再过 validateModelCred 二道门——
// 向导格式与凭据契约一旦漂移，启动响亮报错，绝不静默回落到
// 「没有配置」或别的钥（串钥/误账方向必须收紧，口径同 model-cred）。
//
// 红线（与全仓凭据纪律同源）：
// - 文件不存在＝未配置（返回 null，守护进程行为与此前逐字一致）；
//   文件存在但损坏/形状不对＝响亮抛错，错误信息只提文件路径与
//   字段类属，永不回显 apiKey 值。
// - apiKey 只随链条目在进程内传递（modelCredChainEntry），不写
//   日志、不进事件流、不进状态文件；对外摘要（modelConfigSummary）
//   只给末 4 位提示。
// - 钥文件落点 <dataDir>/firstrun/ 与设备私钥同属 dataDir 保管区
//   （<dataDir>/identity/），不在任何沙箱工作区内；本模块只读不写。
// - 信任边界与同 uid 残余的如实记录见 docs/sandbox.md「本地运行
//   时凭据边界（model-config）」节（Fable P2-4 文档化定版）。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createAllAdapters } from "../access/vendors.js";
import {
  OPENAI_COMPATIBLE_PROVIDER,
  modelCredChainEntry,
  validateModelCred,
  type RunModelCred,
} from "../access/model-cred.js";
import type { ChainEntry } from "../gateway/gateway.js";
import type { HardwareProbe } from "./probe.js";
import type { LocalModelsOptions } from "./runtime.js";

/** 向导模型配置的相对落点（相对 dataDir）。 */
export const FIRST_RUN_MODEL_CONFIG_RELPATH = "firstrun/model-config.json";

/** 向导侧 provider id 全集（与向导 PROVIDERS 表逐字对齐）。 */
export const FIRST_RUN_PROVIDERS = ["anthropic", "deepseek", "custom"] as const;
export type FirstRunProvider = (typeof FIRST_RUN_PROVIDERS)[number];

/** 向导侧模型档位全集（与向导 tier 口径逐字对齐）。 */
export const FIRST_RUN_TIERS = ["fast", "balanced", "strong"] as const;
export type FirstRunTier = (typeof FIRST_RUN_TIERS)[number];

/** 一份已校验的首装模型配置。apiKey 是明文——只许进程内传递（见文件头红线）。 */
export interface FirstRunModelConfig {
  provider: FirstRunProvider;
  /** 仅 custom 带：用户自填的 OpenAI 兼容端点（已剥尾随斜杠）。 */
  baseUrl?: string;
  model: string;
  /**
   * 档位：向导落盘时已由 tier 决定 model 名——接线消费以 model
   * 本体为准，tier 只作记录与摘要展示，不参与链构成（Fable 复核
   * 2026-11-29 记录的设计债务：勿让消费方误以为 tier 有自动选型
   * 语义；手改文件只改 tier 不改 model 时按 model 生效、不报错）。
   */
  tier: FirstRunTier;
  apiKey: string;
  /** 向导落盘时是否已向服务商验活（信息字段，不作门控）。 */
  verified: boolean;
  /** 向导落盘时刻（epoch ms）；老文件可缺省。 */
  savedAt?: number;
}

/** 对外摘要：可进状态文件/启动回显/日志——永不含 apiKey 本体。 */
export interface ModelConfigSummary {
  provider: FirstRunProvider;
  model: string;
  tier: FirstRunTier;
  verified: boolean;
  /** 钥提示：末 4 位（短钥只给固定占位），口径与向导 maskKey 一致。 */
  keyHint: string;
}

/** 配置文件路径（绝对）：<dataDir>/firstrun/model-config.json。 */
export function firstRunModelConfigPath(dataDir: string): string {
  return join(dataDir, FIRST_RUN_MODEL_CONFIG_RELPATH);
}

function configError(path: string, issues: readonly string[]): Error {
  return new Error(
    `botwork: first-run model config at ${path} is invalid: ${issues.join("; ")} ` +
      "(fix or delete the file, or re-run the setup wizard)",
  );
}

/**
 * 读首装模型配置：文件不存在返回 null（未配置，缺省行为不变）；
 * 存在则严校验——JSON 损坏/形状不对/provider 未知/钥含空白/
 * custom 缺 baseUrl 等一律抛错（响亮，不回落）。错误信息永不
 * 含 apiKey 值（问题描述只提字段与类属）。
 */
export function loadFirstRunModelConfig(dataDir: string): FirstRunModelConfig | null {
  const path = firstRunModelConfigPath(dataDir);
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw configError(path, [
      `not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    ]);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw configError(path, ["top level must be a JSON object"]);
  }
  const rec = parsed as Record<string, unknown>;
  const issues: string[] = [];

  let provider: FirstRunProvider | undefined;
  if (typeof rec.provider !== "string" || !(FIRST_RUN_PROVIDERS as readonly string[]).includes(rec.provider)) {
    issues.push(`provider must be one of ${FIRST_RUN_PROVIDERS.join("|")}`);
  } else {
    provider = rec.provider as FirstRunProvider;
  }

  let model: string | undefined;
  if (typeof rec.model !== "string" || !rec.model.trim()) {
    issues.push("model is required");
  } else {
    model = rec.model.trim();
  }

  let tier: FirstRunTier | undefined;
  if (typeof rec.tier !== "string" || !(FIRST_RUN_TIERS as readonly string[]).includes(rec.tier)) {
    issues.push(`tier must be one of ${FIRST_RUN_TIERS.join("|")}`);
  } else {
    tier = rec.tier as FirstRunTier;
  }

  let apiKey: string | undefined;
  if (typeof rec.apiKey !== "string" || !rec.apiKey) {
    issues.push("apiKey is required");
  } else if (/\s/.test(rec.apiKey)) {
    // 向导落盘前已拦空白；读侧再拦一遍——文件被手改出空白即漂移，响亮。
    issues.push("apiKey contains whitespace");
  } else {
    apiKey = rec.apiKey;
  }

  let baseUrl: string | undefined;
  if (rec.baseUrl !== undefined) {
    if (typeof rec.baseUrl !== "string" || !rec.baseUrl.trim()) {
      issues.push("baseUrl must be a non-empty string when present");
    } else {
      baseUrl = rec.baseUrl.trim().replace(/\/+$/, "");
    }
  }
  if (provider === "custom" && baseUrl === undefined && rec.baseUrl === undefined) {
    issues.push("baseUrl is required for provider custom");
  }
  // loopcont27: 非 custom 带 baseUrl 此前被静默丢弃、钥打到官方
  // 端点——用户以为走中转、实际直连官方（误账/串钥方向），响亮拒。
  if (provider !== undefined && provider !== "custom" && rec.baseUrl !== undefined) {
    issues.push("baseUrl is only allowed for provider custom");
  }
  if (model !== undefined && model.length > 512) issues.push("model is too long");
  if (apiKey !== undefined && apiKey.length > 8192) issues.push("apiKey is too long");

  let verified = false;
  if (rec.verified !== undefined) {
    if (typeof rec.verified !== "boolean") {
      issues.push("verified must be a boolean when present");
    } else {
      verified = rec.verified;
    }
  }

  let savedAt: number | undefined;
  if (rec.savedAt !== undefined) {
    if (typeof rec.savedAt !== "number" || !Number.isFinite(rec.savedAt) || rec.savedAt < 0) {
      issues.push("savedAt must be a finite number when present");
    } else {
      savedAt = rec.savedAt;
    }
  }

  if (issues.length > 0) throw configError(path, issues);
  return {
    provider: provider!,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    model: model!,
    tier: tier!,
    apiKey: apiKey!,
    verified,
    ...(savedAt !== undefined ? { savedAt } : {}),
  };
}

/**
 * 配置 → run 级凭据：provider 映射（custom → openai-compatible）
 * 后过 validateModelCred 二道门；不过即抛错——两份契约漂移必须
 * 在启动时响亮，不许带病装配。
 */
export function firstRunModelCred(config: FirstRunModelConfig): RunModelCred {
  const raw =
    config.provider === "custom"
      ? {
          provider: OPENAI_COMPATIBLE_PROVIDER,
          model: config.model,
          key: config.apiKey,
          baseUrl: config.baseUrl,
        }
      : { provider: config.provider, model: config.model, key: config.apiKey };
  const verdict = validateModelCred(raw);
  if (!verdict.ok) {
    throw new Error(
      `botwork: first-run model config does not satisfy the credential contract: ${verdict.issues.join("; ")}`,
    );
  }
  return verdict.cred;
}

/** 配置 → 网关链条目（带 apiKey/baseUrl 的 run 级覆盖条目）。 */
export function firstRunModelChainEntry(config: FirstRunModelConfig): ChainEntry {
  return modelCredChainEntry(firstRunModelCred(config), createAllAdapters());
}

/**
 * 配置 → 运行时本地模型装配面：钥条目作云 BYO 兜底链唯一成员。
 * 本地模型计划/守卫照批 11 原语义装配（小机器 plan-empty 落
 * cloud-byo、链只剩本条目；有本地候选时本地段在前、本条目兜底）。
 * probe 为测试夹具缝（缺省真机探测）。
 */
export function firstRunLocalModelsOptions(
  config: FirstRunModelConfig,
  probe?: HardwareProbe,
): LocalModelsOptions {
  return {
    cloudEntries: [firstRunModelChainEntry(config)],
    ...(probe !== undefined ? { probe } : {}),
  };
}

/** 对外摘要（状态文件/回显用）：钥只给末 4 位提示，短钥给固定占位。 */
export function modelConfigSummary(config: FirstRunModelConfig): ModelConfigSummary {
  return {
    provider: config.provider,
    model: config.model,
    tier: config.tier,
    verified: config.verified,
    keyHint: config.apiKey.length < 8 ? "saved" : `••••••••${config.apiKey.slice(-4)}`,
  };
}
