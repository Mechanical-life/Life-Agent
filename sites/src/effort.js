// 思考强度（T-231 B2）：用户面统一档与各轨支持形态的站点侧真源。
// 框架侧语义在 agent-framework src/access/types.ts ReasoningEffort
// （off/light/medium/high/max，各适配器映射自家参数）；用户面出
// 关/自动（缺席＝厂商缺省）/低/中/高/最高（2026-12-20 limits1：
// off/max 上用户面，名实与框架档位一致）。
// 支持形态镜像框架适配器方言（openai-compatible thinkingDialect
// 解析＋anthropic/ollama 适配器）：
//   graded —— 真分档（Anthropic thinking 预算/effort、兼容轨
//             reasoning_effort low/medium/high/xhigh）；
//   switch —— 只有思考开/关（DeepSeek thinking.type、Qwen
//             enable_thinking、Ollama think 布尔），低/中/高在
//             这些轨上收敛为同一「开」，弹层只出自动/开两段，
//             不摆假分档；
//   unknown —— 自定义兼容端点，方言不可知，弹层整段隐藏。
// 与推演预算（deduction-budget.js）是两套参数：effort 管单次模型
// 思考深度，节流仍按订阅档位，不许互相冒充。

export const EFFORT_LEVELS = ['off', 'light', 'medium', 'high', 'max'];

export function isEffortLevel(v) {
  return EFFORT_LEVELS.includes(v);
}

// 站点受理口径：null/''/undefined＝清除（自动）；合法档原样；
// 其余 undefined 哨兵由调用方 400（与 band-pref 同纪律）。
export function sanitizeEffortPref(v) {
  if (v === null || v === '' || v === undefined) return null;
  return isEffortLevel(v) ? v : undefined;
}

// Cohere rides switch, not graded: the framework registry records
// its compat surface as none/high only (vendors.ts note +
// registry-data reasoning-effort review), so low/medium segments
// would be fake gradations or upstream refusals. "On" sends high.
const SWITCH_PROVIDERS = new Set(['deepseek', 'qwen', 'ollama', 'cohere']);
const GRADED_PROVIDERS = new Set([
  'anthropic', 'openai', 'google', 'xai', 'mistral',
  'kimi', 'glm', 'openrouter',
]);

export function effortSupportForProvider(provider) {
  /* loopnight39: account-cred provider strings are user-typed in
     some faces ('OpenAI', ' openai ') — normalise before lookup. */
  const p = String(provider || '').trim().toLowerCase();
  if (GRADED_PROVIDERS.has(p)) return 'graded';
  if (SWITCH_PROVIDERS.has(p)) return 'switch';
  return 'unknown';
}

// reference-batch1: support is a property of the model, not only of
// the provider id — a custom/account endpoint serving gpt-*/claude/
// gemini/... has real depth even when the provider string is custom.
export function effortSupportForModel(model) {
  const m = String(model || '').toLowerCase();
  /* loop126: aggregator ids also separate with space/+/@/parens
     ('vendor claude-sonnet-4', 'foo+gpt-5') — the depth control
     hid for a model that has it. Word-internal hits stay unknown. */
  if (/(^|[/_\-.: +@()])(deepseek|qwen|qwq)([/_\-.: +@()]|$|[0-9])/.test(m)) return 'switch'; /* loopnight39: boundary, like graded below — 'notdeepseek-x' is not DeepSeek */
  /* loopnight37: bare substrings graded any model whose name merely
     contained a vendor word ("my-command-model", "enigma-llama-x"
     fine but "acclimated"/"glimmer" style hits showed fake depth
     segments the endpoint then refused). Vendor words need a
     start/separator boundary; aggregator prefixes (vendor/model)
     still match. */
  if (/(^|[/_\-.: +@()])(gpt-?\d|o[134]([/_\-.: +@()]|$))/.test(m)) return 'graded'; /* loopnight42: bare o1/o3 and gpt5 spelling are the same reasoning families */
  if (/(^|[/_\-.: +@()])(chatgpt|claude|gemini|grok|kimi|moonshot|glm|zhipu|minimax|mistral|llama|command)([/_\-.: +@()]|$|[0-9])/.test(m)) return 'graded';
  return 'unknown';
}

export function effortSupportFor(provider, model) {
  /* loopnight31: a switch-only model (DeepSeek/Qwen) served via a
     graded provider id (aggregator/custom) must not show fake
     low/medium gradations — the model's switch shape wins. */
  if (effortSupportForModel(model) === 'switch') return 'switch';
  const byProvider = effortSupportForProvider(provider);
  return byProvider !== 'unknown' ? byProvider : effortSupportForModel(model);
}
