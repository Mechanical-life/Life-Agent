// BYOK provider directory (decouple D4 leaf, moved verbatim from
// pages-chat.js): imports only the endpoints leaf, so user-api no longer
// imports the chat page module. pages-chat.js re-exports providerDirectory,
// so existing importers (hq) keep their surface.
import { OLLAMA_BASE_URL } from './endpoints.js'; // decouple D1

// —— BYOK provider directory (F13; companies as first-class entries, fully tiled) ——
// The single name source = the framework registry VENDOR_DIRECTORY (agent-framework/src/access/vendors.ts, T-76):
// thirteen rows in the same order with the same ids; display names lead with the company and follow with the model (labelZh/labelEn verbatim); preset endpoints are taken verbatim from
// the registry adapters' base URLs (the client appends /chat/completions and /models after them).
// The BotWork in-house row has no independent endpoint or credentials (runtimeVendor=ollama) and is display-only (an info row, no preset form).
// Ollama exception note: the registry base is the native-track root (OLLAMA_BASE_URL in endpoints.js); this directory serves an OpenAI-shaped
// client, so the preset takes the same endpoint's compatible surface (root + /v1) — host and port verbatim, only the path follows the client shape.
export function providerDirectory(lang) {
  const zh = lang === 'zh', tw = lang === 'tw';
  const rows = [
    { id: 'openai', zh: 'OpenAI', en: 'OpenAI', base: 'https://api.openai.com/v1', key: true },
    { id: 'anthropic', zh: 'Anthropic · Claude', en: 'Anthropic · Claude', base: 'https://api.anthropic.com/v1', key: true },
    { id: 'google', zh: 'Google · Gemini', en: 'Google · Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', key: true },
    { id: 'xai', zh: 'xAI · Grok', en: 'xAI · Grok', base: 'https://api.x.ai/v1', key: true },
    { id: 'mistral', zh: 'Mistral AI', en: 'Mistral AI', base: 'https://api.mistral.ai/v1', key: true },
    { id: 'cohere', zh: 'Cohere · Command', en: 'Cohere · Command', base: 'https://api.cohere.ai/compatibility/v1', key: true, omitStreamOptions: true },
    { id: 'deepseek', zh: 'DeepSeek（深度求索）', en: 'DeepSeek', base: 'https://api.deepseek.com', key: true },
    { id: 'qwen', zh: '阿里云 Alibaba Cloud · 通义千问', tw: '阿里雲 Alibaba Cloud · 通義千問', en: 'Alibaba Cloud · Qwen', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', key: true },
    { id: 'kimi', zh: 'Moonshot AI · Kimi', en: 'Moonshot AI · Kimi', base: 'https://api.moonshot.cn/v1', key: true },
    { id: 'glm', zh: '智谱 AI · GLM', tw: '智譜 AI · GLM', en: 'Zhipu AI · GLM', base: 'https://open.bigmodel.cn/api/paas/v4', key: true },
    { id: 'openrouter', zh: 'OpenRouter（聚合）', en: 'OpenRouter (aggregator)', base: 'https://openrouter.ai/api/v1', key: true },
    { id: 'ollama', zh: 'Ollama（本地）', en: 'Ollama (local)', base: `${OLLAMA_BASE_URL}/v1`, key: false },
    { id: 'botwork', zh: 'Bot Work', en: 'Bot Work', info: true },
  ];
  return rows.map((r) => {
    const label = zh ? r.zh : tw ? (r.tw || r.zh) : r.en;
    const i = label.indexOf(' · ');
    const out = { id: r.id, name: i < 0 ? label : label.slice(0, i), sub: i < 0 ? '' : label.slice(i + 3) };
    if (r.info) out.info = true;
    else { out.base = r.base; out.key = r.key; if (r.omitStreamOptions) out.omitStreamOptions = true; }
    return out;
  });
}
