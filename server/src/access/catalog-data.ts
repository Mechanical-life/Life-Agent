// 供应商目录（SA 迁移批一，M-09/M-10）：逐家平铺的一等条目＋预设
// 模型组。数据对位 SA providers-catalog.js（18 条）与 presets.js
// （7 组），2026-11-11 以机器导出对齐，非手抄；T-76（2026-11-12）
// 另加 Mistral/Cohere 两条并给六家国际厂商补 nativeVendor 链接与
// 预设组（对位框架注册表 vendors.ts，非 SA 导出）。本层只持目录事实：
// 条目形状（id/双语名/协议/端点/控制台/种子模型组）、它映射到的
// 框架原生 vendor（十二家有原生适配器，其余一律走 OpenAI 兼容通路，
// 与 SA「预设即 OpenAI 兼容端点、key 直达供应商」的口径一致）。
// 自定义表单只是兜底（custom 条目），不是目录主体——用户面通则
// 钉死：目录全量平铺、逐家一等条目。

import { OLLAMA_BASE_URL } from "../endpoints.js"; // decouple D1

export type ProviderProtocol = "openai" | "claude" | "gemini" | "vertex";

export interface ProviderPreset {
  /** 预设种子模型组（建供应商时的初始清单，之后可增删改）。 */
  models: readonly string[];
  /** 预设默认模型（须在 models 内）。 */
  model: string;
}

export interface ProviderCatalogEntry {
  id: string;
  labelZh: string;
  labelEn: string;
  accessType: string;
  protocol: ProviderProtocol;
  protocols: readonly ProviderProtocol[];
  baseUrl: string;
  consoleUrl: string;
  /** 目录种子模型清单（能力槽位指派只能在此清单内选，见 slots.ts）。 */
  models: readonly string[];
  /** 框架原生 vendor id（十二家之一）；无原生适配时缺席＝走兼容通路。 */
  nativeVendor?: string;
  preset?: ProviderPreset;
}


export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    id: "minimax", labelZh: "MiniMax", labelEn: "MiniMax",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://api.minimax.io/v1", consoleUrl: "https://platform.minimax.io",
    models: ["MiniMax-M3", "MiniMax-M3.1-Flash"],
  },
  {
    id: "openai", labelZh: "OpenAI", labelEn: "OpenAI",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://api.openai.com/v1", consoleUrl: "https://platform.openai.com",
    models: ["gpt-5", "gpt-4o", "gpt-4o-mini"],
    nativeVendor: "openai",
    preset: { models: ["gpt-5", "gpt-4o", "gpt-4o-mini"], model: "gpt-5" },
  },
  {
    id: "openrouter", labelZh: "OpenRouter（聚合）", labelEn: "OpenRouter (aggregator)",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://openrouter.ai/api/v1", consoleUrl: "https://openrouter.ai",
    models: ["qwen/qwen3-coder", "deepseek/deepseek-chat", "moonshotai/kimi-k2", "openai/gpt-oss-120b"],
    nativeVendor: "openrouter",
    preset: { models: ["qwen/qwen3-coder", "deepseek/deepseek-chat", "moonshotai/kimi-k2", "openai/gpt-oss-120b"], model: "qwen/qwen3-coder" },
  },
  {
    id: "opencode-zen", labelZh: "OpenCode Zen", labelEn: "OpenCode Zen",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude", "gemini"],
    baseUrl: "https://opencode.ai/zen/v1", consoleUrl: "https://opencode.ai/auth",
    models: ["qwen3-coder", "kimi-k2", "big-pickle"],
  },
  {
    id: "anthropic", labelZh: "Anthropic (Claude)", labelEn: "Anthropic (Claude)",
    accessType: "api-key", protocol: "claude", protocols: ["claude", "openai"],
    baseUrl: "https://api.anthropic.com/v1", consoleUrl: "https://console.anthropic.com",
    models: ["claude-sonnet-4-5", "claude-sonnet-4", "claude-haiku-4-5"],
    nativeVendor: "anthropic",
    preset: { models: ["claude-sonnet-4-5", "claude-sonnet-4", "claude-haiku-4-5"], model: "claude-sonnet-4-5" },
  },
  {
    id: "google-aistudio", labelZh: "Google AI Studio (Gemini)", labelEn: "Google AI Studio (Gemini)",
    accessType: "api-key", protocol: "gemini", protocols: ["gemini", "openai"],
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", consoleUrl: "https://aistudio.google.com",
    models: ["gemini-2.5-pro", "gemini-2.5-flash"],
    nativeVendor: "google",
    preset: { models: ["gemini-2.5-pro", "gemini-2.5-flash"], model: "gemini-2.5-flash" },
  },
  {
    id: "vertex", labelZh: "Vertex AI (Google Cloud)", labelEn: "Vertex AI (Google Cloud)",
    accessType: "token", protocol: "vertex", protocols: ["vertex", "openai"],
    baseUrl: "https://aiplatform.googleapis.com/v1beta1/projects/{project}/locations/{location}/endpoints/openapi", consoleUrl: "https://console.cloud.google.com/vertex-ai",
    models: ["google/gemini-2.5-flash", "google/gemini-2.5-pro"],
  },
  {
    id: "deepseek", labelZh: "DeepSeek（深度求索）", labelEn: "DeepSeek",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://api.deepseek.com/v1", consoleUrl: "https://platform.deepseek.com",
    // T-230 U1：现行名 deepseek-flash/v4-pro 在前，退役别名
    // deepseek-chat 保留防槽位消毒误删存量配置。
    models: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"],
    nativeVendor: "deepseek",
    preset: { models: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"], model: "deepseek-flash" },
  },
  {
    id: "siliconflow", labelZh: "硅基流动 SiliconFlow", labelEn: "SiliconFlow",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://api.siliconflow.cn/v1", consoleUrl: "https://cloud.siliconflow.cn",
    models: ["deepseek-ai/DeepSeek-V4-Flash", "Qwen/Qwen2.5-72B-Instruct"],
  },
  {
    id: "moonshot", labelZh: "Moonshot · Kimi", labelEn: "Moonshot · Kimi",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://api.moonshot.cn/v1", consoleUrl: "https://platform.moonshot.cn",
    models: ["kimi-k3.1-pro", "kimi-k2-0711-preview", "moonshot-v1-32k", "moonshot-v1-128k"],
    nativeVendor: "kimi",
    preset: { models: ["kimi-k3.1-pro", "kimi-k2-0711-preview", "moonshot-v1-32k", "moonshot-v1-128k"], model: "kimi-k3.1-pro" },
  },
  {
    id: "volcengine-ark", labelZh: "火山方舟（豆包）", labelEn: "Volcengine Ark (Doubao)",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3", consoleUrl: "https://console.volcengine.com/ark",
    models: ["doubao-seed-1-6-251015"],
  },
  {
    id: "dashscope", labelZh: "阿里云百炼 · 通义千问", labelEn: "Alibaba Bailian · Qwen (DashScope)",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", consoleUrl: "https://bailian.console.aliyun.com",
    models: ["qwen3-coder-plus", "qwen3-coder-flash", "qwen3.8-max", "qwen3-max", "qwen-plus"],
    nativeVendor: "qwen",
    preset: { models: ["qwen3-coder-plus", "qwen3-coder-flash", "qwen3.8-max", "qwen3-max", "qwen-plus"], model: "qwen3-coder-plus" },
  },
  {
    id: "bigmodel", labelZh: "智谱 BigModel · GLM", labelEn: "Zhipu BigModel · GLM",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://open.bigmodel.cn/api/paas/v4", consoleUrl: "https://open.bigmodel.cn",
    models: ["glm-4.6", "glm-4.5", "glm-4.5-air"],
    nativeVendor: "glm",
    preset: { models: ["glm-4.6", "glm-4.5", "glm-4.5-air"], model: "glm-4.6" },
  },
  {
    id: "qianfan", labelZh: "百度千帆（文心）", labelEn: "Baidu Qianfan (ERNIE)",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://qianfan.baidubce.com/v2", consoleUrl: "https://console.bce.baidu.com/qianfan",
    models: ["ernie-4.5-turbo-128k", "ernie-4.0-turbo-8k", "deepseek-v3.2"],
  },
  {
    id: "xiaomi-mimo", labelZh: "Xiaomi MiMo", labelEn: "Xiaomi MiMo",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude"],
    baseUrl: "https://api.xiaomimimo.com/v1", consoleUrl: "https://platform.xiaomimimo.com",
    models: [],
  },
  {
    id: "xai", labelZh: "xAI (Grok)", labelEn: "xAI (Grok)",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://api.x.ai/v1", consoleUrl: "https://console.x.ai",
    models: ["grok-4.3", "grok-4"],
    nativeVendor: "xai",
    preset: { models: ["grok-4.3", "grok-4"], model: "grok-4.3" },
  },
  {
    id: "mistral", labelZh: "Mistral AI", labelEn: "Mistral AI",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://api.mistral.ai/v1", consoleUrl: "https://console.mistral.ai",
    models: ["mistral-large-latest", "mistral-small-latest"],
    nativeVendor: "mistral",
    preset: { models: ["mistral-large-latest", "mistral-small-latest"], model: "mistral-large-latest" },
  },
  {
    id: "cohere", labelZh: "Cohere · Command", labelEn: "Cohere · Command",
    accessType: "api-key", protocol: "openai", protocols: ["openai"],
    baseUrl: "https://api.cohere.ai/compatibility/v1", consoleUrl: "https://dashboard.cohere.com",
    models: ["command-a-03-2025"],
    nativeVendor: "cohere",
    preset: { models: ["command-a-03-2025"], model: "command-a-03-2025" },
  },
  {
    id: "ollama", labelZh: "Ollama（本机/局域网）", labelEn: "Ollama (local / LAN)",
    accessType: "local", protocol: "openai", protocols: ["openai"],
    baseUrl: `${OLLAMA_BASE_URL}/v1`, consoleUrl: "https://ollama.com",
    models: ["qwen3-coder:30b", "qwen2.5-coder:7b", "qwen2.5-coder:1.5b"],
    nativeVendor: "ollama",
    preset: { models: ["qwen3-coder:30b", "qwen2.5-coder:7b", "qwen2.5-coder:1.5b"], model: "qwen3-coder:30b" },
  },
  {
    id: "custom", labelZh: "自定义 OpenAI 兼容接口", labelEn: "Custom OpenAI-compatible endpoint",
    accessType: "api-key", protocol: "openai", protocols: ["openai", "claude", "gemini", "vertex"],
    baseUrl: "", consoleUrl: "",
    models: [],
    preset: { models: [], model: "" },
  },
];

/** 按 id 取目录条目；未知 id 返回 undefined（不猜、不回落 custom）。 */
export function getProviderCatalogEntry(id: string): ProviderCatalogEntry | undefined {
  return PROVIDER_CATALOG.find((entry) => entry.id === id);
}

/** 框架原生 vendor → 目录条目（十二家原生适配的目录面）。 */
export function getCatalogEntryByVendor(vendor: string): ProviderCatalogEntry | undefined {
  return PROVIDER_CATALOG.find((entry) => entry.nativeVendor === vendor);
}
