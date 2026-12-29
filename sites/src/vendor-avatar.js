// loopcont30: BYOK vendor-avatar resolution, server mirror of the
// client rules in public/agent-chat.js (VENDOR_LOGOS /
// MODEL_VENDOR_RULES / PROVIDER_VENDOR, Liam 2026-12-15: own-API
// wears the MODEL vendor's logo, platform wears the Life icon,
// unknown vendor = own-API initial disc). The framework's
// avatarResolved only knows the bot record's providerId — under
// account BYOK that is not the burning model, so GET /bots answered
// source:'house' for a gpt-* account key (test-account I33). The
// gateway overlays this resolution when an account credential
// exists; custom uploads still win (caller checks source first).
import { cleanDisplayName } from './name-clean.js'; /* loop125: label hygiene */

const VENDOR_LOGOS = {
  anthropic: { name: 'Anthropic', file: 'claude' },
  openai: { name: 'OpenAI', file: 'chatgpt' },
  google: { name: 'Google', file: 'gemini' },
  deepseek: { name: 'DeepSeek', file: 'deepseek' },
  alibaba: { name: 'Alibaba', file: 'qwen' },
  bytedance: { name: 'ByteDance', file: 'doubao' },
  moonshot: { name: 'Moonshot AI', file: 'kimi' },
  zhipu: { name: 'Zhipu AI', file: 'glm' },
  minimax: { name: 'MiniMax', file: 'minimax' },
};
const MODEL_VENDOR_RULES = [
  [/^claude(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'anthropic'],
  [/^(gpt(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))|chatgpt(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))|o[134](?:[-._]|$))/, 'openai'],
  [/^gemini(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'google'],
  [/^deepseek(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'deepseek'],
  [/^(qwen|qwq)([\-._0-9]|$)/, 'alibaba'],
  [/^doubao(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'bytedance'],
  [/^(kimi|moonshot)(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'moonshot'],
  [/^(glm|chatglm)([\-._0-9]|$)/, 'zhipu'],
  [/^(minimax|abab)(?:[-._]|$|\d+(?:\.\d+)?(?:[-._]|$))/, 'minimax'],
];
const PROVIDER_VENDOR = { openai: 'openai', anthropic: 'anthropic', claude: 'anthropic',
  google: 'google', gemini: 'google', deepseek: 'deepseek', qwen: 'alibaba',
  alibaba: 'alibaba', dashscope: 'alibaba', doubao: 'bytedance', bytedance: 'bytedance',
  ark: 'bytedance', kimi: 'moonshot', moonshot: 'moonshot', glm: 'zhipu',
  zhipu: 'zhipu', chatglm: 'zhipu', minimax: 'minimax' };

export function vendorForModel(model, providerId) {
  const m = String(model || '').trim().toLowerCase();
  const seg = m.split('/').pop() || '';
  for (const [re, vendor] of MODEL_VENDOR_RULES) {
    if (re.test(seg) || re.test(m)) return vendor;
  }
  return PROVIDER_VENDOR[String(providerId || '').trim().toLowerCase()] || null;
}

// cred: { provider, model } of the account BYOK slot (never the key).
// Returns the avatarResolved shape, or null when no credential.
export function byokAvatarResolved(cred) {
  if (!cred || !cred.model) return null;
  const vendor = vendorForModel(cred.model, cred.provider);
  if (vendor) {
    return { source: 'provider', vendor, providerId: vendor,
      url: `/pimg/brands/${VENDOR_LOGOS[vendor].file}.svg` };
  }
  /* loop125: code-unit slice split surrogate pairs and bidi controls
     rode the label into the initial disc — same hygiene as names. */
  return { source: 'own', kind: 'initial', label: cleanDisplayName(String(cred.model), 80) };
}
