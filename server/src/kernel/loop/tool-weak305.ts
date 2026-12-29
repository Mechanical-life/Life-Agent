// loop305 human-fit P1-8: 弱模型工具面收窄 + 短描述投影。
// 审计（human-fit REPORT §7）：弱模型与强模型吃同一套 328
// 工具 + 长描述，选错工具/填错参被目录规模放大；且懒加载
// 此前只对托管 actor 激活，弱 BYOK/本地 actor 吃全量面。
// 本叶是纯函数投影层（只依赖 tool-desc304 的三件套行表
// 与零 import 叶 runtime/code-point-at D272、
// runtime/trim-end D274）：
//
// - 弱判定沿用既有 weak38 口径（text-protocol 形态，或能力
//   证据窗口 <32768），不新造分级信号——原生 tools + 大窗口
//   的弱模型无证据字段可判，属已知边界（见 CAP305）。
// - 收窄：弱模型无条件激活 tool_search 懒加载（核心集常驻、
//   长尾 deferred 靠 tool_search 按需拉入，意图预载/会话已载
//   提升照常）；MCP 常驻额度、会话已载提升数、单次
//   tool_search 加载数对弱模型封顶。强模型面逐字不变。
// - 短描述：核心 30 用人工压缩头（保留硬纪律句：MUST/never/
//   不编造/审批）+ loop304 三件套后缀逐字（触发原话/Not for/
//   Defaults）；长尾通用短化（首句 + 三件套句 + 硬纪律句 +
//   calc op 清单），总字节封顶。参数 schema 只短化嵌套
//   description 说明，examples/default/enum/required/
//   properties 键集逐字保留（预填/示例不丢）；examples/
//   default/enum/const 子树是数据不碰。
// - 投影只改模型面副本，注册表存储 def 永不回写；校验/分发
//   走注册表原 schema，语义不变。幂等：短化输出恒 ≤封顶，
//   再过一遍原样返回。

import { TOOL_DESC304, augmentToolDef304, type ToolDef304 } from "./tool-desc304.js";
import { codePointAt } from "../../runtime/code-point-at.js"; /* D272 */
import { trimEnd } from "../../runtime/trim-end.js"; /* D274 */

/** 弱模型单工具描述字节封顶（UTF-8）。 */
export const WEAK_DESC_MAX_BYTES305 = 512;
/** 弱模型参数嵌套 description 字节封顶。 */
export const WEAK_PROP_DESC_MAX_BYTES305 = 160;
/** 弱模型 MCP 常驻额度封顶（溢出 deferred，名字目录仍在）。 */
export const WEAK_PREFIX_BUDGET_MAX305 = 1024;
/** 弱模型会话已载集提升封顶（最近使用者优先）。 */
export const WEAK_SESSION_LOADED_MAX305 = 8;
/** 弱模型单次 tool_search 加载封顶（强模型 8）。 */
export const WEAK_TOOL_SEARCH_MAX_LOADS305 = 4;
/** 弱判定窗口阈值（与 loopcont38 weak38 同口径）。 */
export const WEAK_CONTEXT_WINDOW305 = 32768;

export function utf8Bytes305(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = codePointAt(ch, 0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** 弱模型判定：text-protocol 形态或小窗口证据（weak38 同源）。 */
export function isWeakModel305(input: {
  form?: string;
  contextWindowTokens?: number;
}): boolean {
  return input.form === "text-protocol"
    || (input.contextWindowTokens !== undefined
      && input.contextWindowTokens < WEAK_CONTEXT_WINDOW305);
}

/**
 * 懒加载激活判定：强模型维持既有口径（托管 actor 才激活，
 * 逐字不变）；弱模型不看 actor 类型——BYOK/本地弱模型同样
 * 只带核心集，长尾靠 tool_search。face <16 的小面全量直带
 * 更便宜，两面一致不激活。
 */
export function toolSearchActive305(input: {
  toolLess: boolean;
  hasCoreTools: boolean;
  hostedActor: boolean;
  weak: boolean;
  faceCount: number;
  minFaceTools: number;
}): boolean {
  return !input.toolLess
    && input.hasCoreTools
    && (input.hostedActor || input.weak)
    && input.faceCount >= input.minFaceTools;
}

/** 弱模型 MCP 常驻额度封顶；强模型/未配置原样。 */
export function weakPrefixBudget305(
  configured: number | undefined,
  weak: boolean,
): number | undefined {
  if (!weak || configured === undefined) return configured;
  return Math.min(configured, WEAK_PREFIX_BUDGET_MAX305);
}

/** 弱模型会话已载提升只取最近 8 件；强模型全量原序。 */
export function weakSessionLoaded305(
  names: readonly string[],
  weak: boolean,
): string[] {
  if (!weak || names.length <= WEAK_SESSION_LOADED_MAX305) return [...names];
  return names.slice(names.length - WEAK_SESSION_LOADED_MAX305);
}

export function weakToolSearchMaxLoads305(weak: boolean, strongMax: number): number {
  return weak ? Math.min(strongMax, WEAK_TOOL_SEARCH_MAX_LOADS305) : strongMax;
}

/** 弱模型 tool_search 元工具短描述（目录后缀由组装段照常追加）。 */
export const WEAK_TOOL_SEARCH_DESC305 =
  "Load deferred tools into this run. Only core tools are loaded now; "
  + "other tools cannot be called until loaded here. Pass names (exact tool "
  + "names) and/or query (keywords, e.g. the activity/domain in the user's "
  + "words). Loaded tools are callable from the next step; if nothing "
  + "matches, try different keywords, never invent a tool name.";

// 核心 30 人工压缩头：只压缩原描述的「做什么 + 硬纪律」
// （MUST/never/不编造/审批/明拒），三件套后缀在投影时逐字
// 追加（触发原话/Not for/Defaults 不改一字）。generate_image
// 的 304 行是整段重写无后缀，头内自带三件套。
export const WEAK_SHORT_HEAD305: Readonly<Record<string, string>> = {
  web_search: "Search the public web; returns title/URL/snippet results. Never invent results — answer from what returns.",
  web_fetch: "Fetch one public https page as readable text. Never invent page content.",
  shop_products: "Search/browse the Bot Work store catalog — only source of product truth, never invent products/prices/stock. Omit query to browse; only a browse total is the catalog size, never present a search total as it.",
  trend_hot: "Fetch real current trending/hot lists. MUST call for 热搜/trending asks; never answer from memory or substitute web search. Omit source for all sources; one call per named platform.",
  update_tasks: "Maintain the visible task checklist for this conversation (your plan, not the user's to-dos).",
  present_card: "Present one rich card (text/table/chart/code/link blocks). Chart asks use a chart block with real numbers, never ASCII charts. Never invent image URLs; buttons are links only — never ask/confirm/pay via card.",
  ask_choice: "Ask the user to pick 1 of 2-6 options as tappable buttons, never a numbered text list. Only genuine decisions; never for unclear/gibberish messages.",
  ask_user: "Ask 1-4 structured questions with options, only when answers change the work. Never ask what the user already said.",
  create_document: "Create a real docx/xlsx/pptx/pdf file and deliver it. Table blocks for spreadsheets, slide blocks for decks; unknown fields refused; never put keys/credentials in documents.",
  device_intent: "Ask the user's device to act (alarm/calendar/clipboard/share/dial/sms/maps/location/notify) via a confirm card they tap; nothing runs before they confirm. Dial/SMS only prefill, never auto-call/send; clipboard_read/location only when explicitly asked.",
  reminder_create: "Create a reminder firing at dueAt. Clock times MUST use dueAt ISO 8601 (naive local + timeZone) — never inMinutes for a clock time; compute ISO even for relative asks. Never ask only about the zone; confirm exact time + zone.",
  skill_load: "Load one ENABLED catalogue skill's full procedure by exact name before following it. Never invent a skill or its procedure; grants no permission.",
  browser_navigate: "Open a web page in the session's real browser (rendered, clickable). Only when THIS request needs a live page; a new task navigates to its own target first, never reuse a leftover page. Observe next.",
  browser_observe: "Observe the open page: elements with refs (e1, e2…) for browser_act. No arguments.",
  browser_act: "Click/type/select/press/scroll in the open page by ref from browser_observe. sensitive=true for payment-like actions.",
  browser_extract: "Extract text/links/form values from the open page as a digest. No arguments.",
  browser_screenshot: "Screenshot the open page and return it as an attachment. No arguments.",
  browser_login: "Fill this task's page login from a vault credentialRef (values never exposed, domain must match). Never accept a username/password in chat — refused.",
  browser_close: "Close the session browser when the browsing task is done. No arguments.",
  browser_takeover: "Ask the user to operate the live browser themselves (captcha/payment) and wait. Needs a live session from this task; if they cancel/time out, say plainly it was NOT done.",
  ext_app_catalog: "Read the external-apps catalog (Telegram/WhatsApp/WeChat/QQ/Douyin/TikTok/Instagram/Facebook): installed state, download source, variant. Read-only; never invent versions/hashes/installed state.",
  ext_app_action: "Request an approved action in an external app (draft/send/post/delete/install); every call raises a per-call approval card, never remembered. Never ask for passwords/codes in chat; no mass automation.",
  note_create: "Save a memo in the user's visible notebook, searchable later. Not long-term memory.",
  todo_create: "Add a to-do item, optional dueAt ISO 8601 (naive = timeZone wall time).",
  memory_recall: "Recall this bot's long-term memory for a query. Answer from what returns; if nothing matches, say so.",
  generate_image: "Generate an image from a text prompt. Use when user says \"画一个…/来张图\" / \"draw…\". Not for: editing an existing image (edit_image), charts (present_card). Defaults: n=1 (1-4), size optional WxH. No backend configured fails image-backend-unconfigured — say so, never pretend, never ask for a key in chat. Results are AI-generated, say so.",
  weather: "Current weather + hourly/daily forecast + air quality for a place name or lat/lng. Use for any weather question instead of web search.",
  file_read: "Read a workspace text file, windowed. Paths confined to the workspace; unknown fields refused.",
  analyze_data: "Analyze a workspace table file (csv/tsv/json/xlsx): no query args profiles all columns; groupBy+metrics aggregates. Numbers come from the file, never invent them.",
  kb_search: "Search the user's knowledge base; answer from cited passages and cite the document title. Nothing matches = say so, never guess. Keep exact codes verbatim in query.",
};

const TRIO_PATTERNS305: readonly RegExp[] = [
  /Use when[^.]*\./,
  /Not for:[^.]*\./,
  /Defaults:[^.]*\./,
];
const HARD_SENTENCE305 =
  /[^.]*\b(?:HARD RULE|MUST|never|Never|Do not|do not|refused|approval card)\b[^.]*\./g;

/** 按 UTF-8 字节封顶截断（不切碎多字节字符），子句边界优先。 */
function capBytes305(text: string, maxBytes: number): string {
  if (utf8Bytes305(text) <= maxBytes) return text;
  let out = "";
  let bytes = 0;
  for (const ch of text) {
    const size = utf8Bytes305(ch);
    if (bytes + size > maxBytes - 3) break; // 留 "…" 3 字节
    out += ch;
    bytes += size;
  }
  const clause = Math.max(
    out.lastIndexOf("; "), out.lastIndexOf(", "), out.lastIndexOf(" — "),
    out.lastIndexOf("、"), out.lastIndexOf("，"),
  );
  if (clause > out.length * 0.6) out = out.slice(0, clause);
  return `${trimEnd(out)}…`;
}

/**
 * 通用短描述：首句（做什么）+ 三件套句（触发/Not for/
 * Defaults，逐字保留、永不先砍）+ 硬纪律句（至多 2）+
 * calc op 清单，封顶 WEAK_DESC_MAX_BYTES305。已 ≤封顶原样
 * 返回（幂等基座）。
 */
export function shortenDescription305(description: string): string {
  if (utf8Bytes305(description) <= WEAK_DESC_MAX_BYTES305) return description;
  const trio: string[] = [];
  for (const pattern of TRIO_PATTERNS305) {
    const hit = description.match(pattern)?.[0]?.trim();
    if (hit && !trio.includes(hit)) trio.push(hit);
  }
  const firstEnd = description.indexOf(". ");
  let head = (firstEnd > 0 ? description.slice(0, firstEnd + 1) : description).trim();
  // calc 族首句含中文触发短语但很长：子句封顶保触发词在场。
  head = capBytes305(head, 320);
  const parts: string[] = [head, ...trio.filter((s) => !head.includes(s))];
  // calc op 清单：字段细节在 parameters，op 名保路由信息。
  const ops = [...new Set(
    [...description.matchAll(/\bop=([a-z][a-z0-9_-]*)/g)].map((m) => m[1]!),
  )];
  if (ops.length >= 2) {
    parts.push(
      `Ops: ${ops.join("/")} (fields in parameters; every figure is the user's, a missing figure refuses — never guess).`,
    );
  }
  const hard: string[] = [];
  for (const match of description.matchAll(HARD_SENTENCE305)) {
    const sentence = match[0].trim();
    if (!sentence) continue;
    if (parts.some((p) => p.includes(sentence) || sentence.includes(p))) continue;
    if (hard.includes(sentence)) continue;
    hard.push(sentence);
    if (hard.length >= 2) break;
  }
  // 含中文的句子多半是用户原话触发形（tool_search 关键词匹配
  // 也靠它），head 未含时作候选保留一句。
  const cjkSentence = description
    .split(/(?<=[.!?。])\s+/)
    .map((sentence) => sentence.trim())
    .find((sentence) => /[\u4e00-\u9fff]/.test(sentence)
      && !parts.some((p) => p.includes(sentence) || sentence.includes(p)));
  // 组装：head+三件套必保；op/触发/硬纪律句在封顶内逐个
  // 加入，放不下整句时子句截断加入（纪律句不整句丢弃）。
  let out = parts.slice(0, 1 + trio.length).join(" ");
  const extras = [
    ...parts.slice(1 + trio.length),
    ...(cjkSentence ? [cjkSentence] : []),
    ...hard,
  ];
  for (const extra of extras) {
    const remaining = WEAK_DESC_MAX_BYTES305 - utf8Bytes305(out) - 1;
    if (remaining < 40) break;
    out = `${out} ${capBytes305(extra, remaining)}`;
  }
  if (utf8Bytes305(out) > WEAK_DESC_MAX_BYTES305) {
    // 三件套本身挤爆时只压缩 head，三件套逐字不动。
    const trioText = trio.join(" ");
    const headBudget = Math.max(
      60, WEAK_DESC_MAX_BYTES305 - utf8Bytes305(trioText) - 1,
    );
    out = trioText
      ? `${capBytes305(head, headBudget)} ${trioText}`
      : capBytes305(head, WEAK_DESC_MAX_BYTES305);
  }
  return out;
}

/** 参数嵌套 description 短化：首句/子句封顶，其余原样。 */
function shortenPropDescription305(text: string): string {
  if (utf8Bytes305(text) <= WEAK_PROP_DESC_MAX_BYTES305) return text;
  const firstEnd = text.indexOf(". ");
  const first = firstEnd > 0 ? text.slice(0, firstEnd + 1) : text;
  return capBytes305(first.trim(), WEAK_PROP_DESC_MAX_BYTES305);
}

const DATA_SUBTREES305 = new Set(["examples", "default", "enum", "const"]);

/**
 * schema 深拷贝短化：只改 description 字符串值；examples/
 * default/enum/const 子树是数据（示例骨架/预填值）整棵不碰。
 * 无变化时返回原对象（引用相等可测）。
 */
function shortenSchema305<T>(node: T): T {
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((item) => {
      const shortened = shortenSchema305(item);
      if (shortened !== item) changed = true;
      return shortened;
    });
    return (changed ? next : node) as T;
  }
  if (typeof node !== "object" || node === null) return node;
  const record = node as Record<string, unknown>;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "description" && typeof value === "string") {
      const shortened = shortenPropDescription305(value);
      next[key] = shortened;
      if (shortened !== value) changed = true;
    } else if (DATA_SUBTREES305.has(key)) {
      next[key] = value;
    } else {
      const shortened = shortenSchema305(value);
      next[key] = shortened;
      if (shortened !== value) changed = true;
    }
  }
  return (changed ? next : node) as T;
}

/**
 * 弱模型单工具短投影：核心 30 = 压缩头 + 304 三件套后缀
 * 逐字；其余通用短化。parameters 只短化说明文字，示例/
 * 预填/键集保留。已是短投影时再过一遍不变（幂等：核心
 * 头已在场则不重复拼后缀，通用路输出 ≤封顶原样返回）。
 */
export function shortenToolDef305<T extends ToolDef304>(def: T): T {
  const head = WEAK_SHORT_HEAD305[def.name];
  let description: string;
  if (head !== undefined) {
    const suffix = TOOL_DESC304[def.name]?.suffix ?? "";
    description = def.description.startsWith(head)
      ? def.description
      : head + suffix;
    description = capBytes305(description, WEAK_DESC_MAX_BYTES305);
  } else {
    description = shortenDescription305(def.description);
  }
  const parameters = shortenSchema305(def.parameters);
  if (description === def.description && parameters === def.parameters) {
    return def;
  }
  return { ...def, description, parameters };
}

/**
 * 模型面投影单点：先 loop304 三件套叠加（示例/预填注入），
 * 弱模型再短化；强模型返回与 loop304 逐字相同的投影。
 */
export function projectToolDef305<T extends ToolDef304>(def: T, weak: boolean): T {
  const augmented = augmentToolDef304(def);
  return weak ? shortenToolDef305(augmented) : augmented;
}
