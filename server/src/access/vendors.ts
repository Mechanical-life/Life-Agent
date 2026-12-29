// 供应商注册表（T-76 扩全）：公司一等条目全量平铺——适配器实例、
// 官方端点（launcher 允许清单的真源）、凭据引用解析（env 按名取，
// 明文只在调用上下文中短暂出现，永不入日志）。docs 与 chat BYOK
// 的供应商名源都是本表：显示名以公司为主、模型系列为副，不许再
// 拿模型名（qwen/kimi/glm）冒充供应商名。
import { createOpenAiCompatibleAdapter } from "./openai-compatible.js";
import { createAnthropicAdapter } from "./anthropic.js";
import { createOllamaAdapter, OLLAMA_BASE_URL } from "./ollama.js";
import { createQwenResponsesAdapter, QWEN_BASE_URL } from "./qwen-responses.js";
import { createGeminiAdapter } from "./gemini.js";
import type { VendorAdapter } from "./types.js";

/** 条目类别：公司一等条目为主，聚合/本地/自研如实标注、并列不混。 */
export type VendorKind = "company" | "aggregator" | "local" | "self";

/**
 * 接入验证状态（与「真 key 实打」严格分开记，不许混）：
 * - live-verified：真凭据实打通过（当前仅 Ollama 本地轨，T-31 实证）；
 * - access-verified：三级阶梯全过（官方文档对位＋无凭据实探命中
 *   鉴权边界＋适配器成形测试），真 key 实打仍属「待凭据」；
 * - preset-unverified：预置可用，未过阶梯。
 */
export type VendorAccess = "live-verified" | "access-verified" | "preset-unverified";

export interface VendorSpec {
  vendor: string;
  /** 显示名：公司为主（docs/BYOK 名源）。 */
  labelZh: string;
  labelEn: string;
  kind: VendorKind;
  access: VendorAccess;
  /** env 变量名（主 key 与多 key 轮换：<NAME>、<NAME>_2、<NAME>_3…）。 */
  envNames: string[];
  /** 官方端点主机允许清单（精确主机名，launcher SSRF 校验共用）。 */
  officialHosts: string[];
  /** 本地轨（允许回环端点，必须显式标记）。 */
  local?: boolean;
  /** 协议口径注记（如「走该家 OpenAI 兼容端点」），名源面如实展示。 */
  protocolNote?: string;
}

// loopcont27: 无原型表——VENDOR_SPECS["toString"] 此前经原型链
// 冒充规格（gateway/launcher/inbound 多处直查），查表恒只认自有键。
export const VENDOR_SPECS: Readonly<Record<string, VendorSpec>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, VendorSpec>, {
  openai: {
    vendor: "openai",
    labelZh: "OpenAI",
    labelEn: "OpenAI",
    kind: "company",
    access: "access-verified",
    envNames: ["OPENAI_API_KEY"],
    officialHosts: ["api.openai.com"],
  },
  anthropic: {
    vendor: "anthropic",
    labelZh: "Anthropic · Claude",
    labelEn: "Anthropic · Claude",
    kind: "company",
    access: "access-verified",
    envNames: ["ANTHROPIC_API_KEY"],
    officialHosts: ["api.anthropic.com"],
    protocolNote: "原生 Messages API（x-api-key＋anthropic-version 头），不走兼容层",
  },
  google: {
    vendor: "google",
    labelZh: "Google · Gemini",
    labelEn: "Google · Gemini",
    kind: "company",
    access: "access-verified",
    envNames: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    officialHosts: ["generativelanguage.googleapis.com"],
    protocolNote: "缺省走 Google 官方 OpenAI 兼容端点（/v1beta/openai）；原生 generateContent 轨须凭据 protocol=gemini-native 显式选入",
  },
  xai: {
    vendor: "xai",
    labelZh: "xAI · Grok",
    labelEn: "xAI · Grok",
    kind: "company",
    access: "access-verified",
    envNames: ["XAI_API_KEY"],
    officialHosts: ["api.x.ai"],
  },
  mistral: {
    vendor: "mistral",
    labelZh: "Mistral AI",
    labelEn: "Mistral AI",
    kind: "company",
    access: "access-verified",
    envNames: ["MISTRAL_API_KEY"],
    officialHosts: ["api.mistral.ai"],
  },
  cohere: {
    vendor: "cohere",
    labelZh: "Cohere · Command",
    labelEn: "Cohere · Command",
    kind: "company",
    access: "access-verified",
    envNames: ["COHERE_API_KEY"],
    officialHosts: ["api.cohere.ai"],
    protocolNote: "走 Cohere 官方兼容 API（/compatibility/v1），非原生 /v2 形状；该兼容面不支持 stream_options 与 reasoning_effort 的 low/medium 档",
  },
  deepseek: {
    vendor: "deepseek",
    labelZh: "DeepSeek（深度求索）",
    labelEn: "DeepSeek",
    kind: "company",
    access: "access-verified",
    envNames: ["DEEPSEEK_API_KEY"],
    officialHosts: ["api.deepseek.com"],
  },
  qwen: {
    vendor: "qwen",
    labelZh: "阿里云 Alibaba Cloud · 通义千问",
    labelEn: "Alibaba Cloud · Qwen",
    kind: "company",
    access: "access-verified",
    envNames: ["DASHSCOPE_API_KEY", "QWEN_API_KEY"],
    officialHosts: ["dashscope.aliyuncs.com", "dashscope-intl.aliyuncs.com"],
  },
  kimi: {
    vendor: "kimi",
    labelZh: "Moonshot AI · Kimi",
    labelEn: "Moonshot AI · Kimi",
    kind: "company",
    access: "access-verified",
    envNames: ["MOONSHOT_API_KEY", "KIMI_API_KEY"],
    officialHosts: ["api.moonshot.cn", "api.moonshot.ai"],
  },
  glm: {
    vendor: "glm",
    labelZh: "智谱 AI · GLM",
    labelEn: "Zhipu AI · GLM",
    kind: "company",
    access: "access-verified",
    envNames: ["GLM_API_KEY", "ZHIPU_API_KEY"],
    officialHosts: ["open.bigmodel.cn"],
  },
  openrouter: {
    vendor: "openrouter",
    labelZh: "OpenRouter（聚合）",
    labelEn: "OpenRouter (aggregator)",
    kind: "aggregator",
    access: "access-verified",
    envNames: ["OPENROUTER_API_KEY"],
    officialHosts: ["openrouter.ai"],
  },
  ollama: {
    vendor: "ollama",
    labelZh: "Ollama（本地）",
    labelEn: "Ollama (local)",
    kind: "local",
    access: "live-verified",
    envNames: ["OLLAMA_API_KEY"],
    officialHosts: ["127.0.0.1", "localhost"],
    local: true,
  },
  }),
);

export interface VendorDirectoryEntry {
  vendor: string;
  labelZh: string;
  labelEn: string;
  kind: VendorKind;
  access: VendorAccess;
  /**
   * 实际承载调用的 vendor（仅自研行：D5-1 形态 A——自研模型打包
   * GGUF 上 Ollama 托管，vendor 仍是 ollama，自研只是一个 model
   * tag＋目录条目，零新适配器）。公司行缺席＝自身即承载。
   */
  runtimeVendor?: string;
  protocolNote?: string;
}

/**
 * 供应商目录全表（平铺顺序即展示顺序）：十二家规格行＋自研行。
 * 自研行没有自己的 env/端点/适配器——它借 Ollama 本地轨运行，
 * 故不进 VENDOR_SPECS（不许给它编造凭据面），只在目录里并列。
 */
export const VENDOR_DIRECTORY: readonly VendorDirectoryEntry[] = [
  ...Object.values(VENDOR_SPECS).map((spec) => ({
    vendor: spec.vendor,
    labelZh: spec.labelZh,
    labelEn: spec.labelEn,
    kind: spec.kind,
    access: spec.access,
    ...(spec.protocolNote ? { protocolNote: spec.protocolNote } : {}),
  })),
  {
    vendor: "botwork",
    labelZh: "BotWork（自研）",
    labelEn: "BotWork (in-house)",
    kind: "self",
    access: "preset-unverified",
    runtimeVendor: "ollama",
    protocolNote: "自研模型经 Ollama 本地轨托管（GGUF），无独立端点与凭据；登记路径级验证（T-31 F4）",
  },
];

/** 按 vendor id 取目录行；未知 id 返回 undefined（不猜）。 */
export function getVendorDirectoryEntry(vendor: string): VendorDirectoryEntry | undefined {
  return VENDOR_DIRECTORY.find((entry) => entry.vendor === vendor);
}

/**
 * 按引用解析凭据：第 index 个 key（0 起）。引用形态 `${vendor}#${index}`，
 * 日志/账本只记引用。无 key 时返回 undefined（Ollama 本地轨可无 key 运行，
 * 云厂商缺 key 由网关在出网前 fail-closed 拒绝，见 gateway.ts）。
 */
export function resolveApiKey(
  vendor: string,
  keyIndex: number,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (!Number.isInteger(keyIndex) || keyIndex < 0) return undefined;
  return availableApiKeys(vendor, env)[keyIndex];
}

/**
 * env 可用钥清单（loopcont27 收口）：旧口径逐 index 直查——只设
 * NAME_2（无 NAME）时 countApiKeys=1 而 resolveApiKey(0)=undefined，
 * 网关按计数建链、按 index0 取钥必 missing-credential；别名 env
 * （GEMINI/GOOGLE）同值重复计数还会让 failover 换到同一把坏钥。
 * 现按旧 index 序收集候选（0: NAME/NAME_1/别名/别名_1，
 * 1: NAME_2/别名_2，…）、trim、去重、压紧空缺后按序取。
 */
function availableApiKeys(vendor: string, env: NodeJS.ProcessEnv): string[] {
  if (!Object.hasOwn(VENDOR_SPECS, vendor)) return [];
  const spec = VENDOR_SPECS[vendor]!;
  const keys: string[] = [];
  for (let index = 0; index < 16 && keys.length < 16; index++) {
    const suffixes = index === 0 ? ["", "_1"] : [`_${index + 1}`];
    let found: string | undefined;
    for (const suffix of suffixes) {
      for (const name of spec.envNames) {
        const value = env[`${name}${suffix}`]?.trim();
        if (value) {
          found = value;
          break;
        }
      }
      if (found) break;
    }
    if (found && !keys.includes(found)) keys.push(found);
  }
  return keys;
}

/** 该厂商在 env 中可得的 key 数量（failover 换 key 链的长度来源）。 */
export function countApiKeys(vendor: string, env: NodeJS.ProcessEnv = process.env): number {
  return availableApiKeys(vendor, env).length;
}

export function keyRef(vendor: string, keyIndex: number): string {
  return `${vendor}#${keyIndex}`;
}

/**
 * 厂商缺省 track（T-31 F1）：按适配器注册表解析——同一厂商多轨时
 * 优先 "chat"（qwen 的 chat/responses 双轨），单轨厂商返回其唯一
 * track（ollama＝"local"）。调用方不许再把 track 写死 "chat"：
 * ollama/chat 在注册表里不存在，网关会直接以 no adapter 拒绝。
 * 厂商未注册返回 undefined，调用方响亮报错。
 */
export function defaultTrackForVendor(
  vendor: string,
  adapters: ReadonlyMap<string, VendorAdapter>,
): string | undefined {
  const tracks: string[] = [];
  for (const adapter of adapters.values()) {
    if (adapter.vendor === vendor && !tracks.includes(adapter.track)) tracks.push(adapter.track);
  }
  if (tracks.length === 0) return undefined;
  return tracks.includes("chat") ? "chat" : tracks[0];
}

/** 全部适配器（十二家厂商十三轨＋openai-compatible 通用轨，按 vendor/track 索引）。
 * options.ollamaCapabilityFor：本地轨 num_ctx/估算口径的注册表读面
 * （T-230 U3），装配侧注入；缺席时 ollama 回落缺省 num_ctx。 */
export function createAllAdapters(options: {
  ollamaCapabilityFor?: import("./ollama.js").OllamaAdapterOptions["capabilityFor"];
} = {}): Map<string, VendorAdapter> {
  const adapters = new Map<string, VendorAdapter>();
  const add = (adapter: VendorAdapter) => adapters.set(`${adapter.vendor}/${adapter.track}`, adapter);
  add(
    createOpenAiCompatibleAdapter({
      vendor: "openai",
      track: "chat",
      baseUrl: "https://api.openai.com/v1",
      chatPath: "/chat/completions",
    }),
  );
  add(createAnthropicAdapter());
  // Gemini 原生轨（ForgeMind 批）：显式 protocol 选入，缺省仍兼容轨。
  add(createGeminiAdapter());
  add(
    createOpenAiCompatibleAdapter({
      vendor: "google",
      track: "chat",
      // Google 官方 OpenAI 兼容端点（Gemini）；原生 generateContent
      // 形状不在本轨，见 spec 的 protocolNote。
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      chatPath: "/chat/completions",
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "xai",
      track: "chat",
      baseUrl: "https://api.x.ai/v1",
      chatPath: "/chat/completions",
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "mistral",
      track: "chat",
      baseUrl: "https://api.mistral.ai/v1",
      chatPath: "/chat/completions",
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "cohere",
      track: "chat",
      // Cohere 官方兼容 API；该面拒收 stream_options，流式不带它。
      baseUrl: "https://api.cohere.ai/compatibility/v1",
      chatPath: "/chat/completions",
      omitStreamOptions: true,
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "deepseek",
      track: "chat",
      baseUrl: "https://api.deepseek.com",
      strictBaseUrl: "https://api.deepseek.com/beta",
      echoReasoningContent: true,
      // 思考方言显式标注（T-230 U4 第二段）：与 vendor 名回落同值，
      // 标注后方言不再依赖名字推断。
      thinkingDialect: "deepseek",
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "qwen",
      track: "chat",
      baseUrl: QWEN_BASE_URL,
      thinkingDialect: "qwen",
    }),
  );
  add(createQwenResponsesAdapter());
  add(
    createOpenAiCompatibleAdapter({
      vendor: "kimi",
      track: "chat",
      baseUrl: "https://api.moonshot.cn/v1",
      chatPath: "/chat/completions",
      thinkingDialect: "thinking-type", /* loopcont38 */
      echoReasoningContent: true, /* Kimi tool rounds require reasoning_content passback */
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "glm",
      track: "chat",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      chatPath: "/chat/completions",
      thinkingDialect: "thinking-type", /* loopcont38 */
      echoReasoningContent: true,
    }),
  );
  add(
    createOpenAiCompatibleAdapter({
      vendor: "openrouter",
      track: "chat",
      baseUrl: "https://openrouter.ai/api/v1",
      chatPath: "/chat/completions",
    }),
  );
  add(
    createOllamaAdapter(
      options.ollamaCapabilityFor
        ? { capabilityFor: options.ollamaCapabilityFor }
        : {},
    ),
  );
  // run 级凭据专用（T-108 托管结合批）：openai-compatible 通用轨——
  // 复用 OpenAI 兼容基座、无厂商怪癖钩子，供 modelCred 以 baseUrl
  // 直连任意 OpenAI 格式端点（Fable/Mwapi 类中转）。baseUrl 在此
  // 只是注册占位（取 openai 本家端点，主机已在允许清单内）：cred
  // 链条目恒带 baseUrl 覆盖（modelCredChainEntry 强制），本值永不
  // 作缺省出网目标；且本 vendor 不进 VENDOR_SPECS——env 凭据路径
  // 对它恒 0 把钥，无 cred 的条目走到网关会以 missing-credential
  // fail-closed，不存在「裸奔打占位端点」的路径。
  add(
    createOpenAiCompatibleAdapter({
      vendor: "openai-compatible",
      track: "chat",
      baseUrl: "https://api.openai.com/v1",
      chatPath: "/chat/completions",
    }),
  );
  return adapters;
}

export { OLLAMA_BASE_URL, QWEN_BASE_URL };
