// 协议注册表（ForgeMind 批）：显式协议选择与状态面的单一真源。
// native＝厂商原生线形状；compat＝官方 OpenAI 兼容端点；
// auto-switch＝通用兼容轨遇 Responses-only 端点自动切 /v1/responses
// （openai-compatible 轨既有行为）。状态面只许照此表如实呈现，
// 不许把 compat 说成 native。
export type ProtocolKind = "native" | "compat" | "auto-switch";

export interface ProtocolEntry {
  /** 凭据 protocol 字段取值（显式选入用）。 */
  id: string;
  vendor: string;
  track: string;
  kind: ProtocolKind;
  /** 线形状一句话（状态面展示，英文技术名不译）。 */
  wire: string;
  /** 是否该厂商缺省轨。 */
  isDefault: boolean;
}

export const PROTOCOL_REGISTRY: readonly ProtocolEntry[] = [
  { id: "anthropic-messages", vendor: "anthropic", track: "chat", kind: "native", wire: "Anthropic Messages API", isDefault: true },
  { id: "gemini-native", vendor: "google", track: "native", kind: "native", wire: "Gemini generateContent", isDefault: false },
  { id: "gemini-openai-compat", vendor: "google", track: "chat", kind: "compat", wire: "Gemini via OpenAI-compatible endpoint", isDefault: true },
  { id: "ollama-native", vendor: "ollama", track: "local", kind: "native", wire: "Ollama /api/chat", isDefault: true },
  { id: "qwen-responses", vendor: "qwen", track: "responses", kind: "native", wire: "Qwen Responses API", isDefault: false },
  { id: "openai-chat", vendor: "openai", track: "chat", kind: "compat", wire: "OpenAI Chat Completions", isDefault: true },
  { id: "openai-compatible-auto", vendor: "openai-compatible", track: "chat", kind: "auto-switch", wire: "OpenAI-compatible (auto-switch to /v1/responses when needed)", isDefault: true },
] as const;

export function protocolEntry(id: string): ProtocolEntry | undefined {
  return PROTOCOL_REGISTRY.find((e) => e.id === id);
}
