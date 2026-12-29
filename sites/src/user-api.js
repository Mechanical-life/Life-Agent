// Account-level user API configuration (upgrade batch 2, 2026-11-18; spec:
// botswork-plan-user-2026-11-18 item 5 "设置内用自己的 Api 接入", design batch 2).
// One standing config per account and function slot (model-slots batch1,
// 2026-12-19: slot 'chat' is the original standing config, shared by all of
// the user's bots; aux slots fast/memory/translate/ocr sit beside it and
// never replace it), managed on the account page ("我的 API"). It upgrades the per-run own-key toggle's source
// from "re-derived from browser BYOK on every run" to a persistent account-side
// setting: saved once, verified at save time, then used by hosted runs.
//
// Credential policy (the site vault rules, same as settings.js):
//   - The key is stored ONLY in user_api_configs (account side). Read paths
//     return provider/model/baseUrl + a mask with the last 4 — never the key.
//   - Save verifies BEFORE it stores: a live GET {base}/models with the key
//     must succeed (and name the model when the provider lists models). A
//     failed verification stores nothing and the caller shows the failure —
//     there is no silent fallback to the platform key at save time.
//   - Removing the config deletes the row and the key with it; hosted runs
//     then fall back to the platform default (see hosted.js resolution).
//   - Nothing in this module logs; callers must not log creds either.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { HOSTED_MODEL_PROVIDERS, maskSecret, encryptSecretValue, decryptSecretValue } from './settings.js';
import { providerDirectory } from './provider-directory.js'; // decouple D4 leaf
import { isPrivateIp, pinnedRequest, readResponseText, ssrfPost } from './plugin-ssrf.js';

// Providers offered on the account page: the framework-native vendors plus
// openai-compatible for custom endpoints — minus 'ollama'. Ollama is a
// loopback runtime on the user's own machine: a hosted (server-side) run
// cannot reach it, its configs carry no key (the modelCred contract requires
// one), and a server-side verification call to 127.0.0.1 would test the
// server itself. Local-mode users keep using the browser BYOK config.
export const USER_API_PROVIDERS = HOSTED_MODEL_PROVIDERS.filter((p) => p !== 'ollama');

export function userApiProviderOptions(lang, customLabel) {
  const rows = providerDirectory(lang)
    .filter((p) => !p.info && USER_API_PROVIDERS.includes(p.id))
    .map((p) => ({ id: p.id, label: p.sub ? `${p.name} · ${p.sub}` : p.name }));
  rows.push({ id: 'openai-compatible', label: customLabel });
  return rows;
}

function providerBase(provider) {
  const row = providerDirectory('en').find((p) => p.id === provider);
  return row && row.base ? row.base : '';
}

/* ---------------- storage ---------------- */

// Function slots (model-slots batch1). 'chat' is the standing chat
// credential (legacy single-row behaviour, unchanged); the aux slots
// are per-function credentials resolved by resolveAuxCreds below.
// Fallback chains are explicit and never reach a platform/HQ key:
//   memory    -> fast -> off (extraction honestly does not run)
//   translate -> fast -> unconfigured
//   ocr       -> chat (follow the conversation model) when unset
//   fast      -> unconfigured (never silently follows chat)
// A slot may also be set to follow-chat explicitly (provider sentinel
// FOLLOW_CHAT, no key stored) — the Agora "使用当前模型" form.
/* loop65-cap G3-A: 'image' joins USER_API_SLOTS (account page link,
   view, save/remove, model-list fetch) but deliberately NOT
   AUX_SLOTS: aux creds ride to the framework, whose auxCreds
   contract knows only the original slots and refuses unknown ones.
   The image slot's consumer is accountImageCred51 below, never the
   framework aux channel. No schema change: slot is a free column
   and the row shape (same-conn sentinel / off / explicit) already
   exists from the loop58 repair row. */
export const USER_API_SLOTS = ['chat', 'fast', 'memory', 'translate', 'ocr', 'image', 'compress'];
export const AUX_SLOTS = ['fast', 'memory', 'translate', 'ocr', 'compress'];
/* Slots that may hold a same-connection reference or an explicit
   off row. Follow-chat stays AUX-only: for image it would name the
   chat model as the image model, which is only true when that
   model generates images — auto-fill already covers that case by
   picking it as the image model itself. */
export const SAME_CONN_SLOTS65 = [...AUX_SLOTS, 'image'];
// loopcont19: compress is consumed by THIS layer (/context/compress).
// The framework's auxCreds contract knows only the original four and
// refuses a run carrying an unknown slot, so compress must be stripped
// at every framework-bound boundary (web run body, TG gateway hand-off).
export const FW_AUX_SLOTS = ['fast', 'memory', 'translate', 'ocr'];
export function frameworkAuxCreds(creds) {
  const out = {};
  /* loop113: only cred-shaped entries cross to the framework —
     a garbage entry previously rode verbatim into the run body. */
  for (const slot of FW_AUX_SLOTS) {
    const c = creds && typeof creds === 'object' ? creds[slot] : null;
    if (c && typeof c === 'object' && typeof c.provider === 'string'
        && typeof c.model === 'string' && typeof c.key === 'string' && c.key) out[slot] = c;
  }
  return out;
}
export const FOLLOW_CHAT = '__follow_chat__';
/* loopcont50 一处填全槽复用: SAME_CONN = same connection as chat row
   (provider/key/base resolved from chat at run time, only the model
   differs — key rotation follows automatically, nothing copied);
   OFF_SLOT = explicitly off (deleting a row now means implicit
   follow, so off needs its own sentinel). */
export const SAME_CONN = '__same_conn__';
export const OFF_SLOT = '__off__';
export function isUserApiSlot(v) { return USER_API_SLOTS.includes(String(v || '')); }

/* loop113: an omitted slot is the legacy chat default, but a STATED
   unknown slot must never fall back to chat — save/remove with a
   typo'd slot overwrote/deleted the chat credential, and a view
   labelled the chat row with the garbage slot name. Unknown stated
   slot = no row / no write, everywhere. */
function slot113(slot) {
  if (slot === undefined || slot === null || slot === '') return 'chat';
  return isUserApiSlot(slot) ? String(slot) : null;
}
function userId113(userId) {
  if (Number.isInteger(userId) && userId > 0) return userId;
  if (typeof userId === 'string' && /^[1-9][0-9]*$/.test(userId)) return Number(userId);
  return null;
}
/* loop113: stored baseUrl shape — http(s), a host, no embedded
   credentials (they leaked through the masked view and rode the
   cred), no fragment (path would land in the fragment), no
   whitespace/control. Query strings stay (api-version routing). */
function baseUrl113(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 2048 || /[\u0000-\u0020\u007f]/.test(s)) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname
      || u.username || u.password || u.hash) return null;
  return s.replace(/\/+$/, '');
}
function viewBase113(raw) {
  const clean = baseUrl113(typeof raw === 'string' ? raw : '');
  if (clean) return clean;
  /* loop113: display never carries userinfo/fragment even for a
     legacy/hand-edited row the cred path now refuses. */
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    u.username = ''; u.password = ''; u.hash = '';
    return u.toString().replace(/\/+$/, '').slice(0, 2048);
  } catch { return ''; }
}

export function getUserApiConfig(db, userId, slot = 'chat') {
  const s113 = slot113(slot); const u113 = userId113(userId);
  if (!s113 || !u113) return null;
  return db.prepare('SELECT * FROM user_api_configs WHERE user_id = ? AND slot = ?')
    .get(u113, s113) || null;
}

export function saveUserApiConfig(db, userId, cred113, slot = 'chat') {
  /* loop113: storage-boundary shape — object/huge/whitespace-key
     shapes were stored verbatim (or threw at the SQLite bind).
     Invalid shape stores nothing and returns false; every live
     caller already validated, so valid saves are unchanged. */
  const s113 = slot113(slot); const u113 = userId113(userId);
  if (!s113 || !u113 || !cred113 || typeof cred113 !== 'object' || Array.isArray(cred113)) return false;
  const provider = typeof cred113.provider === 'string' ? cred113.provider.trim() : '';
  const model = typeof cred113.model === 'string' ? cred113.model.trim() : '';
  const key = typeof cred113.key === 'string' ? cred113.key.trim() : '';
  const baseRaw = cred113.baseUrl === undefined || cred113.baseUrl === null ? '' : cred113.baseUrl;
  const baseUrl = baseRaw === '' ? '' : baseUrl113(baseRaw);
  if (!USER_API_PROVIDERS.includes(provider)
      || !model || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)
      || !key || key.length > 4096 || /\s/.test(key)
      || baseUrl === null || (provider === 'openai-compatible' && !baseUrl)) return false;
  // hosted-stop1: account BYOK is now the cross-surface credential, so it
  // rides the same AES-256-GCM envelope as secret settings / connector
  // credentials (enc:v1:, settings.js). Legacy plaintext rows still read
  // (decryptSecretValue passes them through) and migrate on next save.
  // When no master key is configured the envelope layer is off (dev/test
  // behaviour of settings.js) — production must keep settingsEncKey set.
  db.prepare(`INSERT INTO user_api_configs (user_id, slot, provider, model, base_url, api_key, updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id, slot) DO UPDATE SET provider = excluded.provider, model = excluded.model,
      base_url = excluded.base_url, api_key = excluded.api_key, updated_at = excluded.updated_at`)
    .run(u113, s113, provider, model, baseUrl, encryptSecretValue(key), Date.now());
  return true;
}


/* loopcont50 model capability auto-classify. Sources graded:
   'meta' = provider /models metadata (modalities/capabilities/type),
   'name' = known family name rules, absent = unknown (never guessed
   as certain; UI says pick yourself). Multi-label: a model can be
   chat+vision+image_gen at once. Probe verification is stamped only
   after a real successful call, never pre-claimed. */
export function classifyModelCaps50(id, m) {
  var name = String(id || '').toLowerCase();
  var caps = {}, src = {};
  function add(c, s) {
    var rank = { name: 1, meta: 2, probe: 3 };
    if (!caps[c] || (rank[s] || 0) > (rank[src[c]] || 0)) { caps[c] = 1; src[c] = s; }
  }
  m = (m && typeof m === 'object') ? m : {};
  /* loop69-cap: list elements arrive as strings on most gateways
     and as {type|name|id} objects on others; Bedrock spells the
     fields inputModalities/outputModalities. A bare modalities
     ARRAY does not say in vs out, so it is kept apart below and
     never read as a direction. */
  function str69(x) {
    return String((x && typeof x === 'object') ? (x.type || x.name || x.id || '') : (x == null ? '' : x)).toLowerCase();
  }
  function list69(v) {
    /* loop71-cap: some gateways send "chat,vision" as one string. */
    if (typeof v === 'string' && /[,;|]/.test(v)) v = v.split(/[,;|]/);
    return (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v])).map(str69).filter(Boolean);
  }
  var arch = (m.architecture && typeof m.architecture === 'object') ? m.architecture : {};
  var mods = (m.modalities && typeof m.modalities === 'object' && !Array.isArray(m.modalities)) ? m.modalities : {};
  var inMods = list69(arch.input_modalities).concat(list69(m.input_modalities), list69(m.inputModalities), list69(mods.input), list69(mods.inputs));
  var outMods = list69(arch.output_modalities).concat(list69(m.output_modalities), list69(m.outputModalities), list69(mods.output), list69(mods.outputs));
  /* loop71-cap: supported_modalities, a bare modalities string
     without "->", and modalities-object boolean keys state no
     direction either — same corroboration-only treatment as the
     modalities array below. vision/audio keys are excluded: they
     already carry the directional llama.cpp reading above. */
  var modArr69 = (Array.isArray(m.modalities) ? list69(m.modalities)
    : (Array.isArray(arch.modalities) ? list69(arch.modalities) : []))
    .concat(list69(m.supported_modalities), list69(arch.supported_modalities),
      (typeof m.modalities === 'string' && m.modalities.indexOf('->') < 0) ? list69(m.modalities) : [],
      Object.keys(mods).filter(function (k) {
        return mods[k] === true && /^(text|image|video|speech|embedding|embeddings|rerank|moderation|transcription)$/.test(k);
      }));
  var modality = String(arch.modality || m.modality || (typeof m.modalities === 'string' ? m.modalities : '')); /* loop68-cap */
  var modSides = modality.split('->');
  var modIn = modSides.length > 1 ? modSides[0] : '';
  var modOut = modSides.length > 1 ? modSides[modSides.length - 1] : '';
  /* loop50-b: capability lists arrive as object flags on some
     gateways and as string arrays on others; read both, plus a
     features array. Unknown strings are ignored, never guessed. */
  var capList = list69(m.capabilities).concat(list69(m.features)); /* loop69-cap: object elements too */
  function capFlag() {
    for (var i = 0; i < arguments.length; i++) {
      var k = arguments[i];
      if (m[k] === true || (m[k] && typeof m[k] === 'object' && m[k].supported === true)) return true; /* loop69-cap */
      if (m.capabilities && !Array.isArray(m.capabilities) &&
          (m.capabilities[k] === true ||
           (m.capabilities[k] && typeof m.capabilities[k] === 'object' && m.capabilities[k].supported === true))) return true; /* loop69-cap: Anthropic nested */
      if (capList.indexOf(k) >= 0) return true;
    }
    return false;
  }
  /* loop69-cap: endpoint/method/task lists are provider-stated
     routing facts (Cohere endpoints, Gemini generation methods,
     HF pipeline_tag / Cloudflare task name). Exact tokens only. */
  var endpoints69 = list69(m.endpoints);
  var methods69 = list69(m.supportedGenerationMethods || m.supported_generation_methods);
  var task69 = str69(typeof m.pipeline_tag === 'string' ? m.pipeline_tag
    : (typeof m.task === 'string' ? m.task : ((m.task && m.task.name) || ''))).replace(/[\s_]+/g, '-');
  function tok69(list) {
    for (var i = 1; i < arguments.length; i++) if (list.indexOf(arguments[i]) >= 0) return true;
    return false;
  }
  var taskChat69 = /^(text-generation|image-text-to-text|conversational)$/.test(task69);
  var taskPure69 = /^(automatic-speech-recognition|text-to-speech|text-to-audio|text-to-image|image-to-image|text-to-video|image-to-video|feature-extraction|sentence-similarity|text-embeddings|embeddings|image-to-text|visual-question-answering|document-question-answering|text-classification|token-classification|zero-shot-classification|zero-shot-image-classification|image-classification|object-detection|image-segmentation|translation|summarization|question-answering|fill-mask|audio-classification)$/.test(task69);
  /* loop71-cap: image in + image-only out is an edit source
     (flux-kontext shape), not vision understanding — it must not
     fill the OCR slot. Stated vision capability still counts. */
  var imgEdit71 = (outMods.length > 0 && !outMods.some(function(x){return /text/i.test(x);}) &&
      outMods.some(function(x){return /image/i.test(x);})) ||
    (/image/i.test(modOut) && !/text/i.test(modOut));
  if ((!imgEdit71 && (inMods.some(function(x){return /image|vision/i.test(x);}) || /image/i.test(modIn))) || mods.vision === true || /* loop69-cap: llama.cpp modalities object */
      /^(image-text-to-text|image-to-text|visual-question-answering|document-question-answering)$/.test(task69) ||
      capFlag('vision', 'image_input', 'image-understanding', 'supports_vision', 'supports_image_input', 'vision_input') /* loop69-cap */) add('vision','meta');
  if (outMods.some(function(x){return /image/i.test(x);}) || /image/i.test(modOut) ||
      capFlag('image_generation', 'image_output', 'image-generation', 'image_gen') /* loop68-cap */) add('image_gen','meta');
  /* loop71-cap: speech is an audio-input token too, and the
     modality string states audio direction (audio->text /
     text->audio) — both were unread, so those shapes classified
     as chat-meta or cap-less. */
  if (inMods.some(function(x){return /audio|speech/i.test(x);}) || /audio|speech/i.test(modIn) || capFlag('audio_input', 'transcription', 'audio_in', 'speech_recognition', 'supports_audio_input', 'audio_transcription', 'speech_to_text') /* loop69-cap: Mistral */) add('audio_in','meta');
  if (outMods.some(function(x){return /audio/i.test(x);}) || /audio|speech/i.test(modOut) || capFlag('audio_output', 'tts', 'speech', 'audio_out', 'speech_synthesis', 'audio_speech', 'text_to_speech') /* loop69-cap: Mistral */) add('audio_out','meta');
  if (outMods.some(function(x){return /video/i.test(x);}) || /video/i.test(modOut) ||
      capFlag('video_generation', 'video_output', 'video_gen') /* loop68-cap */) add('video_gen','meta');
  /* loop69-cap: catalogs spell non-text output as the endpoint
     itself (embeddings/rerank/speech/transcription); Bedrock
     output EMBEDDING lands here too. Task/endpoint/method tokens
     state the same routing facts in their own vocabularies. */
  if (tok69(outMods, 'embedding', 'embeddings') || tok69(endpoints69, 'embed', 'embed_image', 'embedding', 'embeddings') ||
      tok69(methods69, 'embedcontent', 'batchembedcontents') ||
      /^(feature-extraction|sentence-similarity|text-embeddings|embeddings)$/.test(task69)) add('embedding','meta');
  if (tok69(outMods, 'rerank', 'reranking') || tok69(endpoints69, 'rerank')) add('rerank','meta');
  if (tok69(outMods, 'moderation') || tok69(modArr69, 'moderation')) add('moderation','meta');
  if (tok69(outMods, 'speech') || tok69(endpoints69, 'speech') ||
      /^(text-to-speech|text-to-audio)$/.test(task69)) add('audio_out','meta');
  if (tok69(outMods, 'transcription') || tok69(endpoints69, 'transcription', 'transcriptions') ||
      tok69(modArr69, 'transcription') || task69 === 'automatic-speech-recognition' || mods.audio === true) add('audio_in','meta');
  if (/^(text-to-image|image-to-image)$/.test(task69)) add('image_gen','meta');
  if (/^(text-to-video|image-to-video)$/.test(task69)) add('video_gen','meta');
  if (tok69(modArr69, 'embedding', 'embeddings')) add('embedding','meta');
  if (tok69(modArr69, 'rerank', 'reranking')) add('rerank','meta');
  var typeStr = String(m.type || m.model_type || m.modelType || m.task_type || m.category || m.kind || m.endpoint_type || m.mode || ''); /* loop68-cap: LiteLLM mode; loop71-cap: model_type spellings */
  if (/embed/i.test(typeStr)) add('embedding','meta');
  if (/rerank/i.test(typeStr)) add('rerank','meta');
  if (/image/i.test(typeStr) && !/chat|text/i.test(typeStr)) add('image_gen','meta');
  if (/video/i.test(typeStr) && !/chat|text/i.test(typeStr)) add('video_gen','meta');
  if (/(transcri|speech-to-text|asr)/i.test(typeStr)) add('audio_in','meta');
  if (/(text-to-speech|tts)/i.test(typeStr)) add('audio_out','meta');
  if (/audio_speech|speech_synthesis/i.test(typeStr)) add('audio_out','meta'); /* loop68-cap */
  if (/moderation/i.test(typeStr)) add('moderation','meta'); /* loop68-cap */
  if (/(^|[^a-z])vlm([^a-z]|$)/i.test(typeStr)) add('vision','meta'); /* loop69-cap: LM Studio type */
  if (/(^|[^a-z])ocr([^a-z]|$)/i.test(typeStr)) add('vision','meta'); /* loop69-cap */
  /* loop68-cap: canonical capability names are provider-stated
     evidence too — Ollama lists completion/thinking/embedding,
     gateways list chat/embedding/rerank/moderation. A stated
     embedding/rerank/moderation endpoint with no stated text-out
     is never a chat model, whatever its name family says; a
     stated chat/completion alongside it still chats (multi-cap). */
  if (capFlag('embedding', 'embeddings')) add('embedding','meta');
  if (capFlag('rerank', 'reranking')) add('rerank','meta');
  if (capFlag('moderation')) add('moderation','meta');
  if (caps.rerank && caps.embedding && src.embedding !== 'probe') { delete caps.embedding; delete src.embedding; }
  var metaChatCap68 = capFlag('chat', 'completion', 'chat_completion', 'text_generation', 'completion_chat', 'supports_chat'); /* loop69-cap: Mistral/Fireworks */
  /* loop69-cap: chat is explicit only when stated as chat (capability,
     endpoint, method, task, type). A pure endpoint with merely
     text-shaped output (ASR transcript, rerank scores) is not chat. */
  var explicitChat69 = metaChatCap68 || taskChat69 ||
    tok69(endpoints69, 'chat', 'generate') ||
    tok69(methods69, 'generatecontent', 'streamgeneratecontent', 'batchgeneratecontent') ||
    /(^|[^a-z])chat([^a-z]|$)/i.test(typeStr) || /^(llm|vlm|language|language[-_]model)$/i.test(typeStr.trim());
  var metaPure68 = /embed|rerank|moderation|classif|translation|summarization|(^|[^a-z])ocr([^a-z]|$)/i.test(typeStr)
    || capFlag('embedding', 'embeddings', 'rerank', 'reranking', 'moderation', 'classification', 'completion_fim')
    || tok69(outMods, 'embedding', 'embeddings', 'rerank', 'reranking', 'moderation', 'transcription')
    || tok69(endpoints69, 'embed', 'embed_image', 'embedding', 'embeddings', 'rerank', 'classify', 'summarize', 'transcription', 'transcriptions', 'parse')
    || tok69(methods69, 'embedcontent', 'batchembedcontents', 'predict', 'predictlongrunning')
    || tok69(modArr69, 'embedding', 'embeddings', 'rerank', 'reranking', 'moderation', 'transcription')
    || taskPure69; /* loop69-cap */
  var params = list69(m.supported_parameters).concat(list69(m.supported_params)); /* loop69-cap */
  if (m.supported_parameters && typeof m.supported_parameters === 'object' && !Array.isArray(m.supported_parameters))
    params = params.concat(Object.keys(m.supported_parameters).filter(function (k) {
      return m.supported_parameters[k] !== false;
    }).map(str69)); /* loop69-cap: object-map form, false = not supported */
  if (params.some(function(x){return /^(tools|tool_choice|functions|function_calling)$/i.test(String(x));}) ||
      capFlag('tools', 'function_calling', 'tool_calling', 'tool_use', 'supports_function_calling', 'supports_tools') /* loop69-cap */) add('tools','meta');
  if (params.some(function(x){return /reasoning/i.test(String(x));}) || capFlag('reasoning', 'thinking', 'supports_reasoning') /* loop68-cap: Ollama thinking */) add('reasoning','meta');
  // name rules
  if (/(dall-e|gpt-image|imagen|flux|stable-diffusion|sdxl|seedream|wanx|cogview|kolors|ideogram|recraft|midjourney|txt2img|image-gen|gemini[^/]*image|qwen-image|doubao[^/]*seedream|hunyuan-image|nano-banana|grok[^/]*image|z-image|ernie-image|glm-image|pixart|hidream|omnigen|kandinsky)/.test(name)) add('image_gen','name'); /* loop68-cap */
  if (/(embedding|text-embed|(^|\/)embed-|bge-(?!rerank)|e5-|gte-|voyage-(?!.*rerank)|jina-embed|minilm|[-/]embed([-_/]|$)|colbert|colpali|colqwen|paraphrase-|sentence-transformer|embedqa|stella[-_])/.test(name)) add('embedding','name'); /* loop69-cap */
  if (/(whisper|paraformer|sensevoice|speech-to-text|\basr\b|transcribe|parakeet|funasr|wav2vec|moonshine|zipformer|sherpa|vosk|nemo-canary|canary-asr|speech-recognition|(^|[-_/])stt([-_/]|$))/.test(name)) add('audio_in','name'); /* loop69-cap */
  if (/(\btts\b|-tts|cosyvoice|text-to-speech|speech-synthesis|(^|\/)tts-|kokoro|piper|xtts|chatterbox|melotts|(^|[-/])bark([-_/]|$)|fish-speech|chattts|styletts|speecht5|vall-e|voxcpm|maskgct|indextts)/.test(name)) add('audio_out','name'); /* loop69-cap */
  if (/(sora|veo-|kling|runway|hailuo|luma|pika|text-to-video|video-gen|wan[0-9.]*-(t2v|i2v)|seedance|cogvideo|hunyuan-video|pixverse|ltx-video|skyreels|open-sora|opensora|mochi|(^|[-_/])vidu([-_/]|$)|step-video|minimax-video|hunyuanvideo)/.test(name)) add('video_gen','name'); /* loop69-cap */
  if (/rerank|cross-encoder|ms-marco/.test(name)) { add('rerank','name'); delete caps.embedding; delete src.embedding; } /* loop69-cap */
  if (/moderation|llama-guard|shieldgemma|nemo-guard|granite-guardian|wildguard|prompt-guard|nemoguard|shieldstral|content-safety|aegis/.test(name)) add('moderation','name'); /* loop69-cap */
  if (/realtime/.test(name)) { add('audio_in','name'); add('audio_out','name'); }
  else if (/-audio(-|_|$)|audio-preview|qwen[^/]*audio|glm-4-voice/.test(name)) { add('audio_in','name'); add('audio_out','name'); }
  if (/(^|\/)o[134](-|$)|deepseek-r1|qwq|magistral|[-_/]thinking([-_/]|$)|[-_/]reasoning([-_/]|$)|qvq|skywork-o1|marco-o1|exaone-deep|[-_/]o1([-_/]|$)/.test(name)) add('reasoning','name'); /* loop69-cap */
  if (/(vision|-vl\b|-vl-|qwen[^/]*vl|glm-4v|llava|pixtral|internvl|step-1v|step-1o|gpt-4o|gpt-4\.1|gpt-5|claude|gemini|omni|doubao[^/]*vision|doubao-seed|moonshot[^/]*vision|ernie[^/]*vl|hunyuan[^/]*vision|gemma-3|llama-4|smolvlm|moondream|minicpm-v|paligemma|glm-4\.\dv|-vl\d|vlm|qvq|(^|[-_/])ovis|janus|paddleocr|rapidocr|tesseract|trocr|donut|nougat|(^|[-_/])ocr([-_/]|$)|[-_/]ocr([-_/]|$))/.test(name)) add('vision','name'); /* loop69-cap: OCR/document families */
  if (/(^|\/)(clip|jina-clip|siglip)/.test(name)) { add('vision','name'); add('embedding','name'); }
  var pureNonChat = /(^|\/)(dall-e|gpt-image|qwen-image|hunyuan-image|flux|stable-diffusion|sdxl|imagen|cogview|kolors|wanx|ideogram|recraft|midjourney|seedream|whisper|paraformer|sensevoice|cosyvoice|sora|veo-|kling|runway|hailuo|luma|pika|nano-banana|clip|siglip|jina-clip)|embedding|txt2img|image-gen|-tts(\b|$)|transcribe|moderation|rerank|text-to-video|video-gen|seedance|cogvideo|hunyuan-video|pixverse|ltx-video|llama-guard|shieldgemma|nemo-guard|kokoro|piper|xtts|chatterbox|parakeet|funasr|wav2vec|moonshine|minilm|z-image|ernie-image|glm-image|pixart|hidream|omnigen|kandinsky|[-/]embed([-_/]|$)|skyreels|open-sora|opensora|mochi|(^|[-_/])vidu([-_/]|$)|step-video|minimax-video|hunyuanvideo|fish-speech|chattts|styletts|speecht5|vall-e|voxcpm|maskgct|indextts|granite-guardian|wildguard|prompt-guard|nemoguard|shieldstral|content-safety|colbert|colpali|colqwen|cross-encoder|ms-marco|paraphrase-|sentence-transformer|embedqa|stella[-_]|zipformer|sherpa|vosk|speech-to-text|speech-recognition|(^|[-_/])(asr|stt)([-_/]|$)|paddleocr|rapidocr|tesseract|trocr|donut|nougat|(^|[-_/])ocr([-_/]|$)|[-_/]ocr([-_/]|$)|wan[0-9.]*-(t2v|i2v)|(^|\/)(e5-|bge-(?!rerank)|gte-|jina-embed|text-embed|embed-|tts-)|grok[^/]*image/.test(name)
    || /doubao[^/]*seedream/.test(name);
  if ((pureNonChat || /realtime/.test(name)) && src.vision === 'name' &&
      !/(^|\/)(clip|siglip|jina-clip)/.test(name) &&
      !/paddleocr|rapidocr|tesseract|trocr|donut|nougat|(^|[-_/])ocr([-_/]|$)|[-_/]ocr([-_/]|$)/.test(name)) { delete caps.vision; delete src.vision; } /* loop69-cap */
  var chatFamily = /(gpt-|chatgpt|claude|gemini|deepseek|qwen|glm|llama|mistral|mixtral|moonshot|kimi|doubao|ernie|hunyuan|step-|yi-|minimax|grok|command|nova|phi-|chat|instruct|omni|seed-|gemma|codestral|devstral|magistral|ministral|granite|hermes|olmo|smollm|falcon|reka|jamba|exaone|dbrx|nemotron|solar[-_]|baichuan|internlm|vicuna|wizardlm|starling|zephyr|rwkv|skywork|xverse|aquila|sensenova|longcat|mimo[-_]|qvq)/.test(name) /* loop69-cap */
    || /(^|\/)o[134](-|$)/.test(name)
    || /(^|[-/])(aya|bloom|ling|ring|spark|yuan)([-_/]|$)/.test(name); /* loop69-cap: bounded short families */
  /* provider metadata outranks name guessing both ways — text-out
     metadata makes an unknown name a chat model AND lets a known
     image family chat when the provider says it answers in text
     (image model that can chat; generation stays a tool);
     image/audio-only output vetoes a chat-family name. */
  var textOut71 = outMods.some(function(x){return /text/i.test(x);}) || /text/i.test(modOut);
  var metaTextOut = textOut71 || explicitChat69; /* loop69-cap */
  /* loop71-cap: stated input direction decides what text-out
     means. Audio/speech-only in + text out is the ASR shape (a
     transcript is not chat) unless chat is stated explicitly.
     Image/video-only in + text out may be OCR/caption or a VLM
     whose gateway omitted text-in: chat stays inferred (.55, or
     .7 when a chat family names it), never meta .9, so Auto does
     not fill fast slots with it. Video-in with text-out is sight. */
  var inStated71 = inMods.length > 0 || !!modIn;
  var textIn71 = inMods.some(function(x){return /text/i.test(x);}) || /text/i.test(modIn);
  var audioOnlyIn71 = inStated71 && !textIn71 && !explicitChat69 &&
    (inMods.some(function(x){return /audio|speech/i.test(x);}) || /audio|speech/i.test(modIn)) &&
    !inMods.some(function(x){return /image|vision|video/i.test(x);}) && !/image|vision|video/i.test(modIn);
  var nonTextIn71 = inStated71 && !textIn71 && !explicitChat69 && textOut71;
  if (audioOnlyIn71) add('audio_in', 'meta');
  if ((inMods.some(function(x){return /video/i.test(x);}) || /video/i.test(modIn)) &&
      (textOut71 || explicitChat69)) add('vision', 'meta'); /* loop71-cap */
  var metaNoTextOut = !metaTextOut &&
    ((outMods.length > 0) || /(image|audio|video)/i.test(modOut));
  if (!metaNoTextOut && !(metaPure68 && !explicitChat69) && !audioOnlyIn71 && (metaTextOut || (!pureNonChat && (chatFamily || caps.vision || params.length)))) /* loop69-cap */
    add('chat', (metaTextOut && !nonTextIn71) ? 'meta' : 'name'); /* loop71-cap */
  /* loop69-cap: a modalities array states no direction, so it
     only corroborates a cap the name family already chose
     (src name -> meta); an unknown name with modalities
     [text,image] stays unknown rather than guessing vision vs
     image generation. Chat corroboration needs a chat family:
     inferred .55 chat is exactly the uncertainty it cannot settle. */
  if (modArr69.length) {
    var up69 = function (c, keys) {
      if (caps[c] && src[c] === 'name' && keys.some(function (k) { return modArr69.indexOf(k) >= 0; })) src[c] = 'meta';
    };
    if (chatFamily) up69('chat', ['text']);
    up69('vision', ['image', 'vision']);
    up69('image_gen', ['image']);
    up69('audio_in', ['audio', 'speech']);
    up69('audio_out', ['audio', 'speech']);
    up69('video_gen', ['video']);
  }
  var ctx = Number(m.context_length) || Number(m.contextLength) ||
    Number(m.top_provider && m.top_provider.context_length) || Number(m.max_context_length) || Number(m.max_context_window) || Number(m.context_size) || Number(m.max_input_tokens) || Number(m.input_token_limit) || Number(m.context_window) || Number(m.inputTokenLimit) || Number(m.max_model_len) || Number(m.max_seq_len) || 0; /* loop69-cap: Gemini/vLLM; loop71-cap */
  if (!(ctx > 0)) ctx = 0; /* loop71-cap: negative/NaN ctx is no ctx */
  if (ctx >= 128000) add('longctx','meta');
  /* loop50-b probe facts: only a real successful call may stamp
     'probe'; a real failed call denies the cap outright (fact
     outranks meta/name) and is reported in denied, never hidden.
     Accepted shapes: m.probe={caps:[],failed:[]},
     m.verified_caps=[], m.probed_caps=[]. */
  var denied = [];
  /* loop113: probe facts only from arrays — a bare string
     verified_caps:'chat' previously stamped a probe fact. */
  var arr113 = function (v) { return Array.isArray(v) ? v : []; };
  var probeOk = [].concat(arr113(m.probe && m.probe.caps), arr113(m.verified_caps), arr113(m.probed_caps));
  var probeBad = [].concat(arr113(m.probe && m.probe.failed), arr113(m.denied_caps));
  var knownCaps = { chat:1, vision:1, image_gen:1, audio_in:1, audio_out:1, embedding:1, rerank:1, video_gen:1, tools:1, reasoning:1, longctx:1, moderation:1 };
  probeOk.forEach(function (c) { if (knownCaps[c]) add(c, 'probe'); });
  probeBad.forEach(function (c) {
    if (!knownCaps[c]) return;
    if (caps[c]) { delete caps[c]; delete src[c]; }
    if (denied.indexOf(c) < 0) denied.push(c);
  });
  /* confidence per cap, graded by evidence source only:
     probe fact .98, provider metadata .9, family name .7.
     Inferred chat (params/vision only, no chat family) is .55 —
     usable for slot fill, shown as low-confidence, never certain. */
  var conf = {};
  Object.keys(caps).forEach(function (c) {
    conf[c] = src[c] === 'probe' ? 0.98 : src[c] === 'meta' ? 0.9 : 0.7;
  });
  if (caps.chat && src.chat === 'name' && !chatFamily) conf.chat = 0.55;
  var list = Object.keys(caps);
  return { caps: list, src: src, conf: conf, denied: denied, ctx: ctx || 0, unknown: list.length === 0 };
}

export function classifyModels50(data) {
  const arr = Array.isArray(data) ? data : [];
  /* loop113: string ids only (an object id became the model
     "[object Object]"), list capped before classifying. */
  return arr.slice(0, 2000)
    .filter((m) => m && typeof m === 'object'
      && ((typeof m.id === 'string' && m.id.trim()) || (typeof m.name === 'string' && m.name.trim())))
    .map((m) => {
      const id113 = (typeof m.id === 'string' && m.id.trim() ? m.id : m.name).trim();
      return { id: id113, ...classifyModelCaps50(id113, m) };
    });
}
function pickCap50(models, cap, small, opts64) {
  /* loop64 G1: auto-fill only on conf>=0.7; .55 inferred chat is a
     manual pick, never auto-filled (slot keeps implicit reference).
     Old rows without conf fall back to src grading. The legacy
     non-chat repair passes {allowLowConf:true}: a .55 chat candidate
     still beats a known pure-image chat model that cannot send. */
  /* loop66-cap: conf validated (mirror of client
     capView66/confRead66): string/NaN/out-of-range conf falls
     back to source grading — a stored conf of 2 or "0.9"
     no longer distorts the gate or the score. */
  const confRead66 = (m) => {
    const v = m.conf && m.conf[cap];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) return v;
    return m.src && m.src[cap] === 'probe' ? 0.98 : m.src && m.src[cap] === 'meta' ? 0.9
      : m.src && m.src[cap] === 'name' ? 0.7 : null;
  };
  const cands = (Array.isArray(models) ? models : []).filter((m) => {
    /* loop113: caps/denied must be arrays (caps:'chatty' matched
       'chat' by substring) and the id a storable model name
       (a 500-char id was truncated into a wrong slot model). */
    if (!m || typeof m !== 'object' || typeof m.id !== 'string'
        || !m.id.trim() || m.id.trim().length > 200 || /[\u0000-\u001f\u007f]/.test(m.id)) return false;
    if (!Array.isArray(m.caps) || !m.caps.includes(cap)) return false;
    /* loop71-cap: image-edit / i2v sight is not OCR (mirror of
       the local pick) — pure image/video never fills vision. */
    if (cap === 'vision' && !m.caps.includes('chat')
        && (m.caps.includes('image_gen') || m.caps.includes('video_gen'))
        && !(Array.isArray(m.denied) && m.denied.includes('image_gen') && m.denied.includes('video_gen'))) return false;
    if (Array.isArray(m.denied) && m.denied.includes(cap)) return false;
    if (opts64 && opts64.allowLowConf) return true;
    const cf = confRead66(m);
    return cf !== null && cf >= 0.7;
  });
  if (!cands.length) return null;
  const score = (m) => ((confRead66(m) !== null ? (1 - confRead66(m)) * 4 : 2)) + /* loop66-cap */
    (small && /(mini|flash|lite|small|turbo|air|haiku|nano)/i.test(m.id) ? 0 : 1) +
    /* loop50-api-auto: a chat+image/audio model is a bad fast/
       memory/translate/ocr pick (aux calls must stay text) */
    (cap !== 'image_gen' && m.caps.includes('image_gen') && !(Array.isArray(m.denied) && m.denied.includes('image_gen')) ? 4 : 0) +
    (cap !== 'audio_out' && m.caps.includes('audio_out') && !(Array.isArray(m.denied) && m.denied.includes('audio_out')) ? 4 : 0) +
    (m.caps.includes('video_gen') && !(Array.isArray(m.denied) && m.denied.includes('video_gen')) ? 4 : 0) +
    /* loop71-cap: embedding/rerank/moderation are bad chat/vision
       picks too (clip shape filling the OCR slot). */
    (cap !== 'embedding' && m.caps.includes('embedding') && !(Array.isArray(m.denied) && m.denied.includes('embedding')) ? 4 : 0) +
    (m.caps.includes('rerank') && !(Array.isArray(m.denied) && m.denied.includes('rerank')) ? 4 : 0) +
    (m.caps.includes('moderation') && !(Array.isArray(m.denied) && m.denied.includes('moderation')) ? 4 : 0); /* loop67-cap: denied caps do not penalize */
  return cands.sort((a, b) => score(a) - score(b) || a.id.length - b.id.length)[0];
}
/* After chat save: aux slots that are unset/implicit get a same-conn
   model chosen by capability (fast=memory/translate/compress small
   chat, ocr=vision). Explicit rows (own key / follow / off) are
   never touched; unknown capability leaves the slot implicit-follow
   and the UI says so. Returns filled slot names. */
export function autoFillAccountSlots50(db, userId, models) {
  const filled = [];
  const fast = pickCap50(models, 'chat', true);
  const vision = pickCap50(models, 'vision', true);
  /* loop65-cap G3-A: the account image slot auto-fills from the
     same list (image_gen, conf>=0.7 and not probe-denied via
     pickCap50; small=false mirrors the local autoFill image pick).
     No candidate = no row: the slot stays honestly unset, it never
     implicitly follows the chat model (see userApiView). */
  const image = pickCap50(models, 'image_gen', false);
  const plan = { fast, memory: fast, translate: fast, compress: fast, ocr: vision, image };
  for (const slot of SAME_CONN_SLOTS65) {
    const row = getUserApiConfig(db, userId, slot);
    if (row && row.provider !== SAME_CONN) continue; // explicit user choice wins
    /* loop50-api-auto: a same-conn row whose model is still listed
       with the needed capability (or simply absent from a possibly
       partial list) is kept — re-pulling the list used to silently
       overwrite a hand-picked aux model every time. Only a listed
       model that lost the capability is re-filled. */
    if (row && row.provider === SAME_CONN && row.model) {
      const cur = (Array.isArray(models) ? models : []).find((m) => m && m.id === row.model); /* loop113 */
      const need = slot === 'ocr' ? 'vision' : slot === 'image' ? 'image_gen' : 'chat';
      /* loop66-cap: a kept same-conn model now probe-denied for
         the needed cap has lost the capability in fact — refill
         instead of keeping a measured-dead slot model. */
      if (!cur || (Array.isArray(cur.caps) && cur.caps.includes(need)
        && !(Array.isArray(cur.denied) && cur.denied.includes(need)))) continue; /* loop113 caps array */
    }
    const cand = plan[slot];
    if (!cand) continue;
    saveSameConnSlot(db, userId, slot, cand.id);
    filled.push(slot);
  }
  return filled;
}
export function saveSameConnSlot(db, userId, slot, model) {
  /* loop113: no silent truncation/coercion — an over-long or
     object model is refused, never stored as a different model. */
  const u113 = userId113(userId);
  if (!SAME_CONN_SLOTS65.includes(slot) || !u113 || typeof model !== 'string'
      || !model.trim() || model.trim().length > 200
      || /[\u0000-\u001f\u007f]/.test(model)) return false; /* loop65-cap G3-A whitelist +image */
  db.prepare(`INSERT INTO user_api_configs (user_id, slot, provider, model, base_url, api_key, updated_at)
    VALUES (?,?,?,?,'','',?)
    ON CONFLICT(user_id, slot) DO UPDATE SET provider = excluded.provider, model = excluded.model,
      base_url = '', api_key = '', updated_at = excluded.updated_at`)
    .run(u113, slot, SAME_CONN, model.trim(), Date.now());
  return true;
}
export function saveOffSlot(db, userId, slot) {
  const u113 = userId113(userId);
  if (!SAME_CONN_SLOTS65.includes(slot) || !u113) return false; /* loop65-cap: image off is a real state accountImageCred51 honours */
  db.prepare(`INSERT INTO user_api_configs (user_id, slot, provider, model, base_url, api_key, updated_at)
    VALUES (?,?,?,'','','',?)
    ON CONFLICT(user_id, slot) DO UPDATE SET provider = excluded.provider, model = '',
      base_url = '', api_key = '', updated_at = excluded.updated_at`)
    .run(u113, slot, OFF_SLOT, Date.now());
  return true;
}

// Explicit follow-chat assignment: no key material is stored, the slot
// resolves to whatever the chat credential is at run time.
export function saveFollowChatSlot(db, userId, slot) {
  const u113 = userId113(userId);
  if (!AUX_SLOTS.includes(slot) || !u113) return false;
  db.prepare(`INSERT INTO user_api_configs (user_id, slot, provider, model, base_url, api_key, updated_at)
    VALUES (?,?,?,'','','',?)
    ON CONFLICT(user_id, slot) DO UPDATE SET provider = excluded.provider, model = '',
      base_url = '', api_key = '', updated_at = excluded.updated_at`)
    .run(u113, slot, FOLLOW_CHAT, Date.now());
  return true;
}
export function storedUserApiKey(row) {
  try { return decryptSecretValue(row?.api_key || ''); } catch { return ''; }
}

export function deleteUserApiConfig(db, userId, slot = 'chat') {
  const s113 = slot113(slot); const u113 = userId113(userId);
  if (!s113 || !u113) return false; /* loop113: unknown slot deletes nothing */
  db.prepare('DELETE FROM user_api_configs WHERE user_id = ? AND slot = ?')
    .run(u113, s113);
  return true;
}

// The account page's read view: everything except the key itself.
export function userApiView(db, userId, slot = 'chat') {
  slot = slot113(slot);
  if (!slot) return null; /* loop113: never label chat as a garbage slot */
  const row = getUserApiConfig(db, userId, slot);
  const chatRow = slot === 'chat' ? row : getUserApiConfig(db, userId, 'chat');
  const chatRef = chatRow && chatRow.provider !== FOLLOW_CHAT && chatRow.provider !== SAME_CONN && chatRow.provider !== OFF_SLOT
    ? { provider: chatRow.provider, model: chatRow.model, baseUrl: viewBase113(chatRow.base_url), masked: maskSecret(storedUserApiKey(chatRow)) } : null; /* loop74; loop113 base sanitized */
  if (!row) {
    // loopcont50: unset aux + configured chat = implicit reference to
    // the same connection (shown as such, overridable, off-able).
    // loop65-cap: image is the exception — unset means no image
    // model was recognised/filled, and showing the chat model as
    // the image slot would claim a capability it may not have.
    if (slot !== 'chat' && slot !== 'image' && chatRef) return { slot, followChat: true, implicit: true, provider: chatRef.provider, model: chatRef.model, baseUrl: chatRef.baseUrl, masked: chatRef.masked }; /* loop74: show the reused endpoint, never invite re-filling it */
    return null;
  }
  if (row.provider === OFF_SLOT) return { slot, off: true, provider: '', model: '', baseUrl: '', masked: '' };
  if (row.provider === SAME_CONN) return { slot, sameConn: true, provider: chatRef ? chatRef.provider : '', model: row.model, baseUrl: chatRef ? chatRef.baseUrl : '', masked: chatRef ? chatRef.masked : '' }; /* loop74 */
  if (row.provider === FOLLOW_CHAT) return { slot, followChat: true, provider: chatRef ? chatRef.provider : '', model: chatRef ? chatRef.model : '', baseUrl: chatRef ? chatRef.baseUrl : '', masked: chatRef ? chatRef.masked : '' }; /* loop74 */
  const view58 = {
    slot,
    provider: row.provider,
    model: row.model,
    baseUrl: viewBase113(row.base_url), /* loop113: no userinfo/fragment in view */
    masked: maskSecret(storedUserApiKey(row)),
  };
  /* loop58: a legacy chat row holding a KNOWN non-chat model (pure
     image/voice/embedding saved before the picker routing existed)
     is flagged on every read face so the UI can say so and offer the
     fix, instead of every send dying at the provider. */
  if (slot === 'chat' && row.model) {
    const caps58 = classifyModelCaps50(row.model, {}).caps;
    if (caps58.length && !caps58.includes('chat')) {
      view58.chatModelNonChat = true;
      view58.chatModelCaps = caps58;
    }
  }
  return view58;
}
export function userApiSlotViews(db, userId) {
  const out = {};
  for (const slot of USER_API_SLOTS) out[slot] = userApiView(db, userId, slot);
  return out;
}

// The credential a hosted run carries for this account, in the gateway's
// modelCred shape. The stored row passed verification at save time; this
// re-checks the shape defensively (mirrors the gateway's sanitize contract)
// so a hand-edited row can never smuggle a malformed credential downstream —
// it resolves to null and the caller falls through, exactly as if no config
// existed. Never throws, never logs. A follow-chat aux row resolves to the
// chat credential (recursion depth one: chat itself never follows).
export function userApiCred(db, userId, slot = 'chat') {
  slot = slot113(slot);
  if (!slot) return null; /* loop113 */
  const row = getUserApiConfig(db, userId, slot);
  if (!row) return null;
  if (row.provider === OFF_SLOT) return null;
  if (row.provider === FOLLOW_CHAT) {
    return slot === 'chat' ? null : userApiCred(db, userId, 'chat');
  }
  if (row.provider === SAME_CONN) {
    if (slot === 'chat') return null;
    const chat = userApiCred(db, userId, 'chat');
    if (!chat || !row.model) return null;
    return { ...chat, model: String(row.model).trim() };
  }
  const provider = String(row.provider || '');
  if (!USER_API_PROVIDERS.includes(provider)) return null;
  const key = String(storedUserApiKey(row) || '').trim();
  const model = String(row.model || '').trim();
  /* loop113: whitespace/control in the key (header injection /
     framework rejection) and control chars in the model refuse
     here, at the defensive re-check this function promises. */
  if (!key || key.length > 4096 || /\s/.test(key)
      || !model || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) return null; /* loopnight32: JWT-shaped keys exceed 512 */
  if (provider === 'openai-compatible') {
    const baseUrl = baseUrl113(row.base_url); /* loop113: no embedded creds/fragment */
    if (!baseUrl) return null;
    return { provider, model, key, baseUrl };
  }
  return { provider, model, key };
}

// Account-level aux resolution (the run-out / no-browser path: TG,
// scheduled tasks, other devices). Run-carried local references are
// merged by the caller BEFORE this (local ref wins for that run); this
// fills the rest from account slots and applies the fallback chains.
// Returns { creds: {slot: cred}, sources: {slot: 'account'|'fast'|'chat'} }
// — only configured slots appear; absence is the honest unconfigured
// state, never a platform substitute.
export function resolveAccountAuxCreds(db, userId) {
  const creds = {};
  const sources = {};
  for (const slot of AUX_SLOTS) {
    const cred = userApiCred(db, userId, slot);
    if (cred) {
      creds[slot] = cred;
      // follow-chat rows resolve through the chat credential: mark the
      // source 'chat' so a run carrying its own chat cred re-pins the
      // slot to THAT chat cred in mergeAuxCreds (使用当前模型 means the
      // current conversation model, not the account chat row).
      sources[slot] = [FOLLOW_CHAT, SAME_CONN].includes(getUserApiConfig(db, userId, slot)?.provider) ? 'chat' : 'account';
    }
  }
  /* loop113: fallback chains fill UNSET slots only. An explicit
     row (own key / follow-chat / same-conn / off) that cannot
     resolve stays honestly unconfigured — substituting the fast
     or chat key burns a different credential than the user chose
     (explicit follow-chat with no chat row filled from fast). */
  const unset113 = (slot) => !getUserApiConfig(db, userId, slot);
  if (!creds.memory && creds.fast && unset113('memory')) { creds.memory = creds.fast; sources.memory = 'fast'; }
  if (!creds.compress && creds.fast && unset113('compress')) { creds.compress = creds.fast; sources.compress = 'fast'; } /* loopcont19 */
  if (!creds.translate && creds.fast && unset113('translate')) { creds.translate = creds.fast; sources.translate = 'fast'; }
  // loopcont50: unset aux slots implicitly reference the chat
  // connection (one fill, all slots). Explicit rows stay as chosen.
  const chat50 = userApiCred(db, userId, 'chat');
  if (chat50) {
    for (const slot of AUX_SLOTS) {
      if (!creds[slot] && unset113(slot)) {
        creds[slot] = chat50; sources[slot] = 'chat';
      }
    }
  }
  return { creds, sources };
}

/* ---------------- base-URL safety (custom endpoints) ---------------- */

// loopfix8: unified classification from plugin-ssrf.js (NAT64/6to4/
// Teredo embedded-v4 included); ipPrivate keeps the old name/shape.
const ipPrivate = (ip) => isPrivateIp(ip);

// A user-typed custom endpoint makes THIS server fetch an arbitrary URL at
// verification time, so in production mode it must be a public http(s)
// address: no embedded credentials, no localhost/.local names, and neither
// the literal host nor any DNS answer may be a private/loopback/reserved
// address. Non-production modes run the whole stack on one local box (the
// framework itself is loopback there), so only the structural checks apply.
// Loop round 11: production success also returns `addresses` — the exact
// validated address set — so the caller can PIN its connection to it.
// Returning only ok/url left verifyUserApi to bare-fetch the hostname,
// a second unchecked DNS resolution (rebinding TOCTOU: first answer
// public, second answer private, key sent to the private address).
/* loop75: pasted credentials arrive in human shapes — a key copied
   with its "Bearer " prefix or wrapped across lines, a base URL
   without scheme, or a full endpoint URL. Keys never contain
   whitespace (save validation forbids it), so folding it out cannot
   change a valid key; it only stops a good key reading as a bad one. */
export function normalizeApiKey75(raw) {
  /* loop76: the next paste shapes after loop75 Bearer/wrap — a key
     copied out of docs/.env/a header line arrives quoted
     ("sk-…", 'sk-…', `sk-…`), as NAME=sk-… or as a whole
     "Authorization: Bearer sk-…" line, sometimes with a trailing
     comma/semicolon from a JSON snippet. None of those characters
     can occur in a valid key (save validation forbids whitespace
     and quotes), so stripping them cannot change a valid key. */
  /* loop77: the next shapes after loop76 — copied out of a shell
     profile (export NAME=…), a JSON snippet ("api_key": "…"), a
     header line (x-api-key: …), angle/paren wrapping from prose
     (<sk-…>), and zero-width joiners from chat-app pastes. Same
     argument as loop75/76: none of these can occur in a valid key,
     so folding cannot change one. A trailing '.' is NOT stripped
     (JWT-shaped keys legitimately contain dots). */
  let s77 = String(raw || '').replace(/[​-‍⁠﻿]/g, '').trim()
    .replace(/^export\s+/i, '')
    .replace(/^["']?(?:x-api-key|api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|key)["']?\s*[:=]\s*/i, '')
    .replace(/^authorization\s*:\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '')
    .replace(/^\s*Bearer\s+/i, '')
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`,;]+$/g, '');
  if (/^<[^<>]+>$/.test(s77) || /^\([^()]+\)$/.test(s77)) s77 = s77.slice(1, -1).replace(/^["'`]+|["'`,;]+$/g, '');
  return s77;
}
/* loop76: a model id pasted from docs carries the same wrapping
   quotes/backticks; ids never contain them. Internal spaces are
   left alone (some providers name models with spaces). */
export function normalizeModel76(raw) {
  /* loop77: model ids copied as a labelled line too — "model: x",
     '"model": "x",', MODEL=x, export OPENAI_MODEL=x — plus
     zero-width joiners and a trailing list comma/CJK full stop.
     Internal spaces still preserved. */
  return String(raw || '').replace(/[​-‍⁠﻿]/g, '').trim()
    .replace(/^export\s+/i, '')
    .replace(/^["']?(?:model(?:[_-]?(?:id|name))?)["']?\s*[:=]\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '')
    .trim().replace(/[,;，。]+$/, '').trim().replace(/^["'`]+|["'`]+$/g, '').replace(/[,;，。]+$/, '').trim();
}

export async function assertPublicBaseUrl(raw, { mode = 'production', lookupImpl = lookup } = {}) {
  let u;
  /* loop76: base URL pasted quoted / as NAME=https://… / wrapped
     across lines — same folding as the key, checks below unchanged. */
  /* loop77: base copied as export NAME=…, a JSON "base_url": "…"
     line, a markdown link [api](https://…), <https://…> from
     prose, fullwidth punctuation from a CJK IME (https：//…,
     trailing 。), or with zero-width joiners. Fold the shape,
     then every check below runs unchanged (SSRF/private/
     credentialed/ftp still refused — unit-tested). */
  let typed75 = String(raw || '').replace(/[​-‍⁠﻿]/g, '').trim()
    .replace(/^[^\s]*?\((https?:\/\/[^)\s]+)\)$/, '$1')
    .replace(/^<([^<>]+)>$/, '$1')
    .replace(/^export\s+/i, '')
    .replace(/^["']?(?:base[_-]?url|api[_-]?base|endpoint|url)["']?\s*[:=]\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '')
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .replace(/[。．，；]+$/, '');
  /* loop75: "api.example.com/v1" is a base URL missing its scheme,
     not a different destination — assume https and run every check
     below unchanged. Anything with another scheme stays rejected. */
  if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(typed75)) typed75 = 'https://' + typed75;
  if (typed75.length > 2048) return { ok: false }; /* loop113 */
  try { u = new URL(typed75); } catch { return { ok: false }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false };
  if (u.username || u.password) return { ok: false };
  const host = u.hostname.toLowerCase().replace(/\.$/, ''); /* loopnight32 trailing dot */
  if (!host) return { ok: false };
  let addresses = null;
  if (mode === 'production') {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return { ok: false };
    if (isIP(host)) {
      if (ipPrivate(host)) return { ok: false };
      addresses = [{ address: host, family: isIP(host) }];
    } else {
      let answers;
      try { answers = await lookupImpl(host, { all: true }); } catch { return { ok: false }; }
      /* loop113: malformed answer entries refused, never thrown
         (a null entry crashed the save path) and never pinned. */
      if (!Array.isArray(answers) || !answers.length
          || answers.some((a) => !a || typeof a.address !== 'string' || !a.address || ipPrivate(a.address))) return { ok: false };
      addresses = answers.map((a) => ({
        address: a.address,
        family: a.family === 4 || a.family === 6 ? a.family : (a.address.includes(':') ? 6 : 4),
      }));
    }
  }
  /* loopnight32: the query string was silently dropped — endpoints
     that route on ?api-version=… verified against the wrong URL. */
  /* loop75: a pasted full endpoint (".../v1/chat/completions",
     ".../responses", ".../models") names the same base the client
     face derives (modelsUrl/endpointRoot); storing it verbatim made
     verification dial ".../chat/completions/models" and fail. */
  const path75 = u.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses|models)$/i, '');
  return { ok: true, url: `${u.origin}${path75}${u.search}`, addresses };
}

/* ---------------- save-time verification ---------------- */

// Verify a candidate config against the provider before it may be stored:
// GET {base}/models with the key. Outcomes:
//   { ok: true }
//   { ok: false, code: 'url' }   — custom base URL failed the safety checks
//   { ok: false, code: 'auth' }  — the provider refused the key (401/403)
//   { ok: false, code: 'model' } — key works, but the provider's model list
//                                  does not contain the chosen model
//   { ok: false, code: 'reach' } — no answer / timeout / unexpected status
// When the models response is not a JSON id list, a 200 alone counts as
// verified (some compatible endpoints do not enumerate).
/* loop113: bounded body read for the non-production fetch path
   (production already caps via readResponseText/ssrfPost) — the
   dev path buffered whatever arrived, unbounded. */
async function readBounded113(res, cap) {
  const reader = res && res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  if (!reader) {
    const text = await res.text();
    if (text.length > cap) throw new Error('body_too_large');
    return text;
  }
  const chunks = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) { try { await reader.cancel(); } catch { /* gone */ } throw new Error('body_too_large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function verifyUserApi(cred, { fetchImpl = fetch, mode = 'production', lookupImpl, pinnedImpl = pinnedRequest } = {}) {
  if (!cred || typeof cred !== 'object') return { ok: false, code: 'reach' }; /* loopnight32 */
  /* loop113: key/model shape before any header is built — a
     whitespace key rode into Authorization verbatim. */
  if (typeof cred.key !== 'string' || !cred.key.trim() || /\s/.test(cred.key.trim())
      || cred.key.length > 4096) return { ok: false, code: 'auth' };
  if (typeof cred.model !== 'string' || !cred.model.trim()
      || /[\u0000-\u001f\u007f]/.test(cred.model)) return { ok: false, code: 'model' };
  let base;
  let addresses = null;
  if (cred.provider === 'openai-compatible') {
    const chk = await assertPublicBaseUrl(cred.baseUrl, { mode, ...(lookupImpl ? { lookupImpl } : {}) });
    if (!chk.ok) return { ok: false, code: 'url' };
    base = chk.url;
    addresses = chk.addresses;
  } else {
    base = providerBase(cred.provider);
    if (!base) return { ok: false, code: 'reach' };
    if (mode === 'production') {
      // Known-vendor bases get the same pinning: the host is not
      // user-typed, but a bare fetch still re-resolves unchecked and
      // buffers the body unbounded. A vendor host resolving private
      // is a DNS fault, reported as reach (not the user's url error).
      const chk = await assertPublicBaseUrl(base, { mode, ...(lookupImpl ? { lookupImpl } : {}) });
      if (!chk.ok) return { ok: false, code: 'reach' };
      addresses = chk.addresses;
    }
  }
  const headers = { Authorization: `Bearer ${cred.key}` };
  if (cred.provider === 'anthropic') {
    headers['x-api-key'] = cred.key;
    headers['anthropic-version'] = '2023-06-01';
  }
  let status;
  let bodyText = '';
  if (mode === 'production' && addresses) {
    // Pinned dial: TCP goes only to the validated set, Host/SNI stay
    // the hostname, redirects are never followed (a 3xx is a final
    // non-200 -> reach, exactly the old redirect:'error' outcome),
    // and the body is byte-capped (1 MiB; model lists are far
    // smaller) instead of res.json() buffering whatever arrives.
    let res;
    try {
      res = await pinnedImpl(new URL(base.includes('?') ? base.replace('?', '/models?') : `${base}/models`), addresses, { timeoutMs: 10000, headers }); /* loopnight32 query-aware */
    } catch { return { ok: false, code: 'reach' }; }
    status = res.statusCode;
    if (status !== 200) { try { res.destroy(); } catch { /* already gone */ } }
    else {
      try { bodyText = await readResponseText(res, 1024 * 1024, { timeoutMs: 10000 }); }
      catch { return { ok: false, code: 'reach' }; }
    }
  } else {
    // Non-production only: the whole stack is one local box and the
    // endpoint may legitimately be loopback, so no pinning applies.
    let res;
    try {
      res = await fetchImpl(base.includes('?') ? base.replace('?', '/models?') : `${base}/models`, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch { return { ok: false, code: 'reach' }; }
    status = res.status;
    if (status === 200) {
      try { bodyText = await readBounded113(res, 1024 * 1024); } /* loop113 */
      catch { return { ok: false, code: 'reach' }; }
    }
  }
  if (status === 401 || status === 403) return { ok: false, code: 'auth' };
  if (status !== 200) return { ok: false, code: 'reach' };
  let ids = null; let models50 = [];
  try {
    const json = JSON.parse(bodyText);
    if (json && Array.isArray(json.data)) {
      ids = json.data.map((d) => (d && typeof d === 'object'
        ? (typeof d.id === 'string' ? d.id : (typeof d.name === 'string' ? d.name : '')) : '')).filter(Boolean); /* loop113 string ids */
      models50 = classifyModels50(json.data);
    }
  } catch { /* non-JSON 200: liveness only */ }
  if (ids && ids.length && !ids.includes(cred.model)) return { ok: false, code: 'model', models: models50 }; /* loopcont51 list still usable */
  return { ok: true, models: models50 };
}

/* loop145: model LIST for the account page picker. The account
   My-API form said "just pick a model" (apiPickOnly78) while the
   only control was a hand-typed model input — no fetch, no list
   (the chat panel and HQ pool both had one; this surface was
   missed). Reuses verifyUserApi's pinned /models dial verbatim:
   a listed-or-not model both come back with the classified list,
   auth/reach/url propagate. No new dial path, key never leaves
   the server. */
export async function listUserApiModels145(cred, opts = {}) {
  const model145 = cred && typeof cred.model === 'string' && cred.model.trim()
    ? cred.model : '__bw_list_models__';
  const v = await verifyUserApi({ ...cred, model: model145 }, opts);
  if (v.ok || v.code === 'model') return { ok: true, models: Array.isArray(v.models) ? v.models : [] };
  return { ok: false, code: v.code || 'reach' };
}

/* ---------------- one-shot chat on the user's own slot ----------------
   loopnight4 context compression: the ONLY caller is the compress
   endpoint, and the credential is always the user's own fast slot
   (local reference, account slot, or explicit follow-chat) — there
   is no platform key anywhere in this path. Same SSRF discipline as
   verifyUserApi: production dials go through ssrfPost (public-IP
   validated + DNS-pinned per hop, credential headers stripped on
   cross-origin redirect); non-production may reach a loopback stub.
   Returns { ok:true, text } | { ok:false, code:'url'|'auth'|'reach'|'empty' }. */
/* loopcont32 aux responses fallback helpers (see callUserChat). */
const responsesOnlyAux32 = new Set();
function rememberResponsesOnly113(base) {
  /* loop113: bounded memory — one entry per distinct endpoint
     forever was an unbounded Set in a long-lived process. */
  if (responsesOnlyAux32.size >= 256) {
    const oldest = responsesOnlyAux32.values().next().value;
    responsesOnlyAux32.delete(oldest);
  }
  responsesOnlyAux32.add(base);
}
function isResponsesOnlyText32(text) {
  const t = String(text || '');
  return /unsupported_endpoint/i.test(t) || /only supports the Responses API/i.test(t)
    || /wire_api\s*=\s*["']responses["']/i.test(t);
}
function responsesPayload32(cred, messages, maxTokens) {
  return {
    model: cred.model,
    input: messages.map((m) => ({ role: m.role === 'system' ? 'developer' : m.role,
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '') })),
    stream: true,
    max_output_tokens: maxTokens,
    temperature: 0.2,
  };
}
function parseResponsesAux32(text) {
  let out = ''; let truncated = false; let usage = null;
  const takeUsage = (u) => {
    if (!u || typeof u !== 'object') return;
    const inp = Number(u.input_tokens ?? u.prompt_tokens);
    const outp = Number(u.output_tokens ?? u.completion_tokens);
    if (Number.isFinite(inp) && Number.isFinite(outp) && inp >= 0 && outp >= 0)
      usage = { input: Math.floor(inp), output: Math.floor(outp) };
  };
  const takeResponse = (j) => {
    if (!j || typeof j !== 'object') return;
    if (typeof j.output_text === 'string' && j.output_text) out = j.output_text;
    if (Array.isArray(j.output)) {
      let acc = '';
      for (const item of j.output) {
        if (item && item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part && (part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') acc += part.text;
          }
        }
      }
      if (acc) out = acc;
    }
    if (j.status === 'incomplete' || j.incomplete_details?.reason === 'max_output_tokens') truncated = true;
    takeUsage(j.usage);
  };
  const raw = String(text || '').trim();
  if (raw.startsWith('{')) {
    try { takeResponse(JSON.parse(raw)); } catch { return { ok: false, code: 'empty' }; }
  } else {
    let delta = '';
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let ev; try { ev = JSON.parse(payload); } catch { continue; }
      if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') delta += ev.delta;
      else if ((ev.type === 'response.completed' || ev.type === 'response.incomplete') && ev.response) takeResponse(ev.response);
      else if (ev.type === 'response.failed' || ev.type === 'error') return { ok: false, code: 'reach' };
    }
    if (!out && delta) out = delta;
  }
  out = String(out || '').trim();
  return out ? { ok: true, text: out, truncated, usage } : { ok: false, code: 'empty', usage };
}
export async function callUserChat(cred, messages, { mode = 'production', maxTokens = 1200, timeoutMs = 60000 } = {}) {
  if (!cred || typeof cred !== 'object' || !Array.isArray(messages)) return { ok: false, code: 'reach' }; /* loopnight32 shape */
  /* loop113: clamp numeric knobs (NaN timeout threw inside
     AbortSignal and read as a dead endpoint; NaN/huge maxTokens
     rode upstream) and sanitize message shapes (null/role-spoof
     entries were forwarded verbatim). OCR array content stays. */
  maxTokens = Number.isFinite(maxTokens) ? Math.min(16384, Math.max(1, Math.floor(maxTokens))) : 1200;
  timeoutMs = Number.isFinite(timeoutMs) ? Math.min(300000, Math.max(1000, Math.floor(timeoutMs))) : 60000;
  if (typeof cred.key !== 'string' || !cred.key.trim() || /\s/.test(cred.key.trim())
      || typeof cred.model !== 'string' || !cred.model.trim()) return { ok: false, code: 'auth' };
  let totalChars113 = 0;
  for (const m of messages) {
    if (!m || typeof m !== 'object' || !['system', 'user', 'assistant'].includes(m.role)) return { ok: false, code: 'fields' };
    if (typeof m.content === 'string') totalChars113 += m.content.length;
    else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (!part || typeof part !== 'object' || typeof part.type !== 'string') return { ok: false, code: 'fields' };
      }
      totalChars113 += JSON.stringify(m.content).length;
    } else return { ok: false, code: 'fields' };
    if (totalChars113 > 2_000_000) return { ok: false, code: 'fields' };
  }
  if (!messages.length) return { ok: false, code: 'fields' };
  let base;
  if (cred.provider === 'openai-compatible') {
    const chk = await assertPublicBaseUrl(cred.baseUrl, { mode });
    if (!chk.ok) return { ok: false, code: 'url' };
    base = chk.url;
  } else {
    base = providerBase(cred.provider);
    if (!base) return { ok: false, code: 'reach' };
  }
  const anthropic = cred.provider === 'anthropic';
  const headers = { 'content-type': 'application/json', Authorization: `Bearer ${cred.key}` };
  if (anthropic) {
    headers['x-api-key'] = cred.key;
    headers['anthropic-version'] = '2023-06-01';
  }
  const urlFor = (suffix) => base.includes('?') ? base.replace('?', `${suffix}?`) : `${base}${suffix}`; /* loopnight32 query-aware */
  const post = async (suffix, payload) => {
    const body = JSON.stringify(payload);
    if (mode === 'production') {
      const res = await ssrfPost(urlFor(suffix), { headers, body, timeoutMs, maxBytes: 4 * 1024 * 1024 });
      return { status: res.status, text: res.text || '' };
    }
    const res = await fetch(urlFor(suffix), { method: 'POST', headers, body, redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, text: await readBounded113(res, 4 * 1024 * 1024).catch(() => '') }; /* loop113 */
  };
  /* loopcont32: responses-only custom endpoints (Jarvis class) —
     the main chat auto-switches to /responses on
     unsupported_endpoint, but aux consumers (compress/translate/
     title/ocr via this helper) only ever tried /chat/completions
     and died as compress_reach. Same detection + endpoint memory
     as the framework adapter; stream:true because such endpoints
     often force it, SSE and plain JSON both parsed below. */
  const responsesOnly = cred.provider === 'openai-compatible'
    && responsesOnlyAux32.has(base);
  let status; let text = ''; let viaResponses = false;
  try {
    if (anthropic) {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      ({ status, text } = await post('/messages', { model: cred.model, max_tokens: maxTokens, system,
        messages: messages.filter((m) => m.role !== 'system') }));
    } else if (responsesOnly) {
      viaResponses = true;
      ({ status, text } = await post('/responses', responsesPayload32(cred, messages, maxTokens)));
    } else {
      ({ status, text } = await post('/chat/completions',
        { model: cred.model, messages, max_tokens: maxTokens, temperature: 0.2 }));
      if (cred.provider === 'openai-compatible' && status !== 200 && status !== 401 && status !== 403
        && isResponsesOnlyText32(text)) {
        rememberResponsesOnly113(base); /* loop113 */
        viaResponses = true;
        ({ status, text } = await post('/responses', responsesPayload32(cred, messages, maxTokens)));
      }
    }
  } catch { return { ok: false, code: 'reach' }; }
  if (status === 401 || status === 403) return { ok: false, code: 'auth' };
  if (status !== 200) return { ok: false, code: 'reach' };
  if (viaResponses) return parseResponsesAux32(text);
  let out = ''; let truncated = false; let usage = null;
  try {
    const j = JSON.parse(text);
    if (anthropic) { out = (Array.isArray(j.content) ? j.content : []).map((b) => b && b.text || '').join(''); truncated = j.stop_reason === 'max_tokens'; }
    else { out = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''; truncated = !!(j.choices && j.choices[0] && j.choices[0].finish_reason === 'length'); }
    if (Array.isArray(out)) out = out.map((b) => (b && (b.text || b.content)) || '').join('');
    /* loopcont19: provider-reported token usage, when present.
       OpenAI shape usage.prompt_tokens/completion_tokens, Anthropic
       usage.input_tokens/output_tokens. Absent/garbled stays null —
       never invent a number the provider did not report. */
    const u = j && typeof j.usage === 'object' ? j.usage : null;
    if (u) {
      const inp = Number(u.prompt_tokens ?? u.input_tokens);
      const outp = Number(u.completion_tokens ?? u.output_tokens);
      if (Number.isFinite(inp) && Number.isFinite(outp) && inp >= 0 && outp >= 0)
        usage = { input: Math.floor(inp), output: Math.floor(outp) };
    }
  } catch { return { ok: false, code: 'empty' }; }
  out = String(out || '').trim();
  return out ? { ok: true, text: out, truncated, usage } : { ok: false, code: 'empty', usage };
}

/* loopcont51 P1-2: fetch the model list for a SAVED account connection.
   The key is read server-side and never returned; the response carries
   model ids + capability labels only. Fetching also auto-fills unset
   aux slots by capability (same as save-time). */
/* loop58 legacy repair: the saved CHAT model is a known non-chat
   model (pure image/voice/embedding stored before picker routing).
   With a fresh model list in hand, move chat to the best listed chat
   model on the SAME connection (provider/key/base untouched) and
   preserve the old model as the account image reference row
   (slot 'image', same-conn sentinel, no key copied) when it is an
   image model and no image row exists yet. Nothing is deleted; the
   caller reports migratedFrom so the UI can tell the user. Returns
   null when no repair applies (unknown capability = user's pick,
   never second-guessed; no chat candidate listed = leave as-is). */
export function repairNonChatChatModel58(db, userId, models) {
  const row = getUserApiConfig(db, userId, 'chat');
  const cred = userApiCred(db, userId, 'chat');
  if (!row || !cred || !cred.model) return null;
  const listed58 = (Array.isArray(models) ? models : []).find((m) => m && m.id === cred.model); /* loop113 */
  /* loop67-cap: effective caps minus probe-denied (mirror of client
     effCaps67) — a chat+image model measured unable to chat repairs
     like a pure image model; denied image_gen is not preserved. */
  const denied58 = listed58 && Array.isArray(listed58.denied) ? listed58.denied : [];
  const caps58 = (listed58 ? (Array.isArray(listed58.caps) ? listed58.caps : []) : classifyModelCaps50(cred.model, {}).caps)
    .filter((c) => !denied58.includes(c)); /* loop113 */
  if (caps58.includes('chat')) return null;
  if (!caps58.length && !denied58.includes('chat')) return null;
  const cand58 = pickCap50(models || [], 'chat', false, { allowLowConf: true }) /* loop64 G1 repair */;
  if (!cand58 || cand58.id === cred.model) return null;
  if (caps58.includes('image_gen')) {
    try {
      const imgRow58 = db.prepare('SELECT slot FROM user_api_configs WHERE user_id = ? AND slot = ?').get(userId, 'image');
      if (!imgRow58) db.prepare(`INSERT INTO user_api_configs (user_id, slot, provider, model, base_url, api_key, updated_at)
        VALUES (?,?,?,?,'','',?)`).run(userId, 'image', SAME_CONN, String(cred.model).slice(0, 200), Date.now());
    } catch { /* preservation is best-effort; chat repair still lands */ }
  }
  saveUserApiConfig(db, userId, {
    provider: cred.provider, model: cand58.id,
    baseUrl: cred.baseUrl || row.base_url || '', key: cred.key,
  }, 'chat');
  return { migratedFrom: cred.model, migratedTo: cand58.id, caps: caps58 };
}
export async function fetchAccountModels51(db, userId, slot = 'chat', opts = {}) {
  slot = slot113(slot);
  if (!slot) return { ok: false, code: 'fields' }; /* loop113: unknown slot never fetches chat */
  const cred = userApiCred(db, userId, slot);
  if (!cred) return { ok: false, code: 'nokey' };
  const v = await verifyUserApi(cred, { mode: opts.mode || 'production', ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  const models = Array.isArray(v.models) ? v.models.slice(0, 500) : [];
  if (!v.ok && v.code !== 'model') return { ok: false, code: v.code || 'reach' };
  let filled = [];
  /* loop65-cap: auto-fill writes same-conn rows that resolve
     through the CHAT connection, so it may only run on a list
     fetched from that connection (chat slot, or a same-conn /
     follow-chat row). A list from an explicit own-key aux/image
     connection would plant its model names into slots that burn
     the chat key. */
  const row65 = getUserApiConfig(db, userId, slot);
  const chatConn65 = !slot || slot === 'chat' || (row65 && (row65.provider === SAME_CONN || row65.provider === FOLLOW_CHAT));
  if (models.length && chatConn65) { try { filled = autoFillAccountSlots50(db, userId, models); } catch { /* implicit follow covers */ } }
  /* loop58: repair a legacy non-chat chat model now that the list
     proves both the problem and a same-connection chat candidate. */
  let repair58 = null;
  if (models.length && (!slot || slot === 'chat')) {
    try { repair58 = repairNonChatChatModel58(db, userId, models); } catch { repair58 = null; }
  }
  return { ok: true, provider: cred.provider,
    currentModel: repair58 ? repair58.migratedTo : cred.model, models, filled,
    ...(repair58 ? { migratedFrom: repair58.migratedFrom, migratedTo: repair58.migratedTo } : {}) };
}
/* loopcont51: switch the account chat model within the same saved
   connection (provider/key/base unchanged), verified first. */
export async function setAccountChatModel51(db, userId, model, opts = {}) {
  if (typeof model !== 'string') return { ok: false, code: 'fields' }; /* loop113 no coercion */
  const m = model.trim();
  if (!m || m.length > 200 || /[\u0000-\u001f\u007f]/.test(m)) return { ok: false, code: 'fields' };
  const row = getUserApiConfig(db, userId, 'chat');
  const cred = userApiCred(db, userId, 'chat');
  if (!row || !cred) return { ok: false, code: 'nokey' };
  const v = await verifyUserApi({ ...cred, model: m }, { mode: opts.mode || 'production', ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  if (!v.ok) return { ok: false, code: v.code || 'reach' };
  /* loop50-api-auto: a KNOWN non-chat model (pure image/voice/
     embedding/...) must never become the chat model through this
     door either (picker routing alone left it open). Unknown
     capability stays the user's explicit pick. */
  const listed = (Array.isArray(v.models) ? v.models : []).find((x) => x.id === m);
  /* loop67-cap: effective caps minus probe-denied — a model measured
     unable to chat must not become the chat model through this door. */
  const denied51 = listed && Array.isArray(listed.denied) ? listed.denied : [];
  const caps51 = (listed ? (Array.isArray(listed.caps) ? listed.caps : []) : classifyModelCaps50(m, {}).caps)
    .filter((c) => !denied51.includes(c)); /* loop113 */
  if ((caps51.length && !caps51.includes('chat')) || (!caps51.length && denied51.includes('chat')))
    return { ok: false, code: 'notchat' };
  saveUserApiConfig(db, userId, {
    provider: cred.provider, model: m,
    baseUrl: cred.baseUrl || row.base_url || '', key: cred.key,
  }, 'chat');
  let filled = [];
  if (Array.isArray(v.models) && v.models.length) {
    try { filled = autoFillAccountSlots50(db, userId, v.models); } catch { /* implicit follow covers */ }
  }
  return { ok: true, provider: cred.provider, currentModel: m, filled };
}
/* loop71-cap: hand-pick an account OCR model on the SAME saved
   connection (vision/OCR pick on the account face previously hit
   the no-slot dead end although the OCR slot exists). OCR only:
   other slots keep their existing doors. No upstream call (the
   picker list already came from this connection; unknown
   capability stays the user's pick, a name-known wrong cap is
   refused). An explicit own-key OCR row is never overwritten —
   that would silently delete its key; off/follow/same-conn rows
   carry no key and may be replaced by this explicit pick. */
export function setAccountSlotModel71(db, userId, slot, model) {
  if (slot !== 'ocr' || typeof model !== 'string') return { ok: false, code: 'fields' }; /* loop71 merge live-rerun: numeric model was String()-coerced and saved */
  const m = model.trim();
  if (!m || m.length > 200 || /[\u0000-\u001f\u007f]/.test(m)) return { ok: false, code: 'fields' };
  if (!userApiCred(db, userId, 'chat')) return { ok: false, code: 'nokey' };
  const caps71 = classifyModelCaps50(m, {}).caps;
  if (caps71.length && !caps71.includes('vision') && !caps71.includes('chat'))
    return { ok: false, code: 'notfit' };
  const row71 = getUserApiConfig(db, userId, 'ocr');
  if (row71 && row71.provider !== SAME_CONN && row71.provider !== OFF_SLOT
      && row71.provider !== FOLLOW_CHAT)
    return { ok: false, code: 'explicit' };
  saveSameConnSlot(db, userId, 'ocr', m);
  return { ok: true, slot: 'ocr', model: m };
}
/* loopcont51 P1-2: image credential resolved from the saved account
   chat connection at run admission. Key stays server-side; the client
   sends only {imageCredRef:'account', imageModel}. https only. */
export function accountImageCred51(db, userId, model, size) {
  if (model !== undefined && model !== null && typeof model !== 'string') return null; /* loop113 */
  let m = String(model || '').trim();
  /* loop58/loop65-cap G3-A: the account image row (auto-filled
     same-conn, hand-picked same-conn, explicit own key, or off).
     No explicit model = the row's model. An explicit off row
     blocks even an explicit model: off means the user turned the
     account image slot off, and silently burning the chat key
     anyway would make the switch a lie. */
  const imgRow65 = getUserApiConfig(db, userId, 'image');
  if (imgRow65 && imgRow65.provider === OFF_SLOT) return null;
  if (!m) m = String(imgRow65?.model || '').trim();
  if (!m || m.length > 200 || /[\u0000-\u001f\u007f]/.test(m)) return null;
  /* Connection: an explicit own-key image row burns ITS key (the
     old code always burned the chat key with the row's model —
     wrong connection, silent). Same-conn/follow rows resolve
     through userApiCred to the chat connection; no row keeps the
     legacy explicit-model-on-chat-connection behaviour. The
     explicit model, when given, wins over the row's model on
     whichever connection the row names. */
  const cred = userApiCred(db, userId, 'image') || userApiCred(db, userId, 'chat');
  if (!cred) return null;
  /* loop113: https + clean shape — embedded credentials and
     fragments previously passed the prefix regex verbatim. */
  const base = baseUrl113(cred.baseUrl || providerBase(cred.provider) || '');
  if (!base || !base.startsWith('https://')) return null;
  const sz = typeof size === 'string' ? size.trim() : '';
  const szm113 = /^([1-9][0-9]{0,4})x([1-9][0-9]{0,4})$/.exec(sz);
  if (sz && (!szm113 || Number(szm113[1]) > 8192 || Number(szm113[2]) > 8192)) return null; /* loop113 size cap */
  return { baseUrl: base, key: cred.key, model: m, ...(sz ? { size: sz } : {}) };
}
