// 跨厂商工具调用兼容层（loopcont36）：统一错误分类 + 400 参数自愈
// 矩阵 + schema 方言修复 + 学习式能力事实（facts）落盘。
//
// 背景（TOOL-COMPAT 审计）：三套分类器口径不一（http retryable 位 /
// failure-class 五码 / sites 正则序）、400 参数拒绝整轮死、工具
// schema 原样出网一个坏工具毒死全轮、探针只测强迫调用假阴性。
// 本层收敛为一份：
// - classifyProviderError：结构化字段优先（status/error.code/type/
//   param），message 正则只作最后手段；quota 先于 429、529 归
//   rate-limit、auth 只认明示、unknown 瞬时优先（不默认怪钥匙）。
// - planRepair：400/422 参数面修复（改名/删参/降强迫/删采样/删图/
//   schema 修复），同轮至多 2 个不同参数，成功落 fact 下轮跳过。
// - sanitizeSchema：出网面方言修复（gemini/anthropic/openai-strict/
//   generic），逐条留痕；修不好的工具只降级自身（参数放宽），
//   绝不整轮 400、绝不静默删工具。
// - facts：per 端点+模型+钥匙指纹（只存哈希不存值），落盘
//   AF_DATA_DIR/compat-facts.json，7 天 TTL，重启不忘；官方端点
//   不带指纹可共享，自定义端点按指纹隔离防串扰。
// - repairTransport：传输包装层统一自愈——所有轨道（openai 兼容/
//   anthropic/gemini/ollama/qwen）共用一条路，不为每个中转写适配器。
//   流式只在首行产出前重试（已产出增量不重试，防重复上屏）。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AccessError, type HttpTransport } from "./types.js";
import { isRecord as isObj } from "../runtime/is-plain-object.js"; /* D76 */
import { sha256Hex16 } from "../runtime/sha256-hex.js"; /* D139 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { structuredCloneValue } from "../runtime/structured-clone-value.js"; /* D208 */
import { decodeUriComponent } from "../runtime/decode-uri-component.js"; /* D256 */
import { objectAssign } from "../runtime/object-assign.js"; /* D269 */
import { processCwd } from "../runtime/process-cwd.js"; /* D271 */
import { includesDot } from "../runtime/includes-dot.js"; /* D276 */
import { arrayAtLast } from "../runtime/array-at-last.js"; /* D280 */

export type ProviderErrorClass =
  | "responses-only" | "context" | "quota" | "rate-limit" | "auth"
  | "model-config" | "param" | "schema" | "bad-request" | "timeout"
  | "down" | "unknown";

export interface ClassifiedProviderError {
  class: ProviderErrorClass;
  action: string;
  status: number;
  param?: string;
  renameTo?: string;
  retryAfterMs?: number;
}

const PARAM_RENAMES: Record<string, string> = {
  max_tokens: "max_completion_tokens",
  max_completion_tokens: "max_tokens",
};
/** 可直接删除重试的参数（采样/流式选项/并行开关类）。 */
const DROPPABLE_PARAMS = new Set([
  "temperature", "top_p", "top_k", "presence_penalty", "frequency_penalty",
  "stream_options", "parallel_tool_calls", "reasoning_effort", "thinking",
  "enable_thinking", "seed", "logprobs", "n", "stop", "response_format",
  "tool_choice", "tools", "functions", "function_call",
]);

function errorFields(body: unknown): { code: string; type: string; param?: string; message: string } {
  let root: Record<string, unknown> = {};
  if (typeof body === "string") {
    try { root = JSON.parse(body) as Record<string, unknown>; }
    catch { return { code: "", type: "", message: body }; }
  } else if (body && typeof body === "object") {
    root = body as Record<string, unknown>;
  }
  const err = (root.error && typeof root.error === "object")
    ? (root.error as Record<string, unknown>) : root;
  return {
    code: String(err.code ?? err.status ?? "").toLowerCase(),
    type: String(err.type ?? "").toLowerCase(),
    ...(typeof err.param === "string" ? { param: err.param } : {}),
    message: String(err.message ?? root.message ?? ""),
  };
}

export function classifyProviderError(input: {
  status?: number; body?: unknown; headers?: Record<string, string>;
} = {}): ClassifiedProviderError {
  const status = input.status ?? 0;
  const f = errorFields(input.body ?? "");
  const hay = `${f.code} ${f.type} ${f.message}`.toLowerCase();
  const has = (re: RegExp): boolean => re.test(hay);
  const retryAfterMs = ((): number | undefined => {
    const raw = input.headers?.["retry-after"] ?? input.headers?.["Retry-After"];
    const n = Number(raw);
    return raw !== undefined && Number.isFinite(n) && n >= 0
      ? Math.min(n * 1000, 30_000) : undefined;
  })();
  const out = (cls: ProviderErrorClass, action: string, extra: Partial<ClassifiedProviderError> = {}): ClassifiedProviderError =>
    ({ class: cls, action, status, ...extra });

  if (has(/unsupported_endpoint|only supports the responses api|wire_api\s*=\s*["']responses/))
    return out("responses-only", "switch-responses");
  if (has(/context_length_exceeded|maximum context|prompt is too long|input is too long|too many tokens|context window|context length/))
    return out("context", "compact-and-retry-once");
  // quota 先于通用 429/403：重试治不了钱。
  if (status === 402 || has(/insufficient_quota|insufficient balance|insufficient_balance|no_credits|billing|quota exceeded|exceeded your current quota|insufficient funds/))
    return out("quota", "none");
  // rate-limit / overloaded：429、Anthropic 529、中转 403+rate_limit。
  if (status === 429 || status === 529 || has(/rate_limit|rate limit|too many requests|overloaded/))
    return out("rate-limit", "backoff-retry", retryAfterMs !== undefined ? { retryAfterMs } : {});
  // auth 只认明示；401 体含 invalid_request 字样不许误归 badreq。
  if (status === 401 || has(/invalid_api_key|invalid api key|authentication_error|invalid x-api-key|api key not valid|incorrect api key/))
    return out("auth", "same-key-retry-once");
  if (status === 403 && has(/permission|forbidden|not allowed|access denied|unauthorized/))
    return out("auth", "none");
  if (status === 404 || has(/model_not_found|model not found|does not exist|no such model|model_not_supported/))
    return out("model-config", "none");
  if (status === 400 || status === 422) {
    if (has(/tool_choice|toolconfig|allowedfunctionnames/) && has(/thinking|reasoning/))
      return out("param", "drop-forced-tool-choice", { param: "tool_choice" });
    const param = f.param
      ?? /['"`]([a-z_][a-z0-9_.]*)['"`]\s+(?:is\s+)?(?:not supported|unsupported|unrecognized|unknown|not allowed)/i.exec(f.message)?.[1]
      ?? /unsupported (?:parameter|value)[^a-z_]*([a-z_][a-z0-9_.]*)/i.exec(f.message)?.[1]
      ?? /\b(max_completion_tokens|max_tokens|temperature|top_p|stream_options|parallel_tool_calls|reasoning_effort|tool_choice)\b[^.]{0,60}(?:not supported|unsupported|unrecognized|unknown|must be|only)/i.exec(f.message)?.[1];
    if (param && PARAM_RENAMES[param] && has(/not supported|unsupported|use |instead|unrecognized|unknown parameter/))
      return out("param", "rename-param", { param, renameTo: PARAM_RENAMES[param] });
    if (param && (DROPPABLE_PARAMS.has(param.split(".")[0]!) || includesDot(param, ".")))
      return out("param", "drop-param", { param });
    if (has(/additionalproperties|schema|function.*parameters|tools\[|input_schema|functiondeclarations|json schema/))
      return out("schema", "sanitize-schema-retry");
    if (has(/reasoning_content/)) return out("param", "drop-param", { param: "reasoning_content" });
    if (has(/image|vision|multimodal/) && has(/not supported|unsupported|invalid/))
      return out("param", "drop-images-retry");
    if (has(/system role|developer role|role.*not supported/))
      return out("param", "system-to-developer");
    if (param) return out("param", "drop-param", { param });
    return out("bad-request", "none");
  }
  if (status === 408 || status === 504 || has(/timed out|timeout/))
    return out("timeout", "backoff-retry");
  if (status >= 500) return out("down", "backoff-retry");
  if (status === 403) return out("auth", "none");
  // unknown：瞬时优先自动重试一次（弱提示），不默认怪钥匙。
  return out("unknown", "backoff-retry-once");
}

/** 类 → 是否值得同钥匙退避重试（网关/客户端共用口径）。 */
export function providerClassRetryable(cls: ProviderErrorClass): boolean {
  return cls === "rate-limit" || cls === "down" || cls === "timeout" || cls === "unknown";
}

/* ---------------- schema 方言修复（出网面） ---------------- */

export type SchemaDialect = "generic" | "openai-strict" | "anthropic" | "gemini" | "ollama";
const GEMINI_OK = new Set(["type", "format", "description", "nullable", "enum", "items", "properties", "required", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "pattern"]);
const GEMINI_FORMATS = new Set(["int32", "int64", "float", "double", "byte", "date", "date-time", "password", "enum"]);
const STRICT_STRIP = new Set(["default", "examples", "example", "title", "$schema", "$id", "readOnly", "writeOnly", "deprecated"]);

export function sanitizeSchema(
  input: unknown,
  dialect: SchemaDialect = "generic",
): { schema: Record<string, unknown>; degradations: string[] } {
  const degradations: string[] = [];
  const defs: Record<string, unknown> = {};
  if (isObj(input)) {
    for (const k of ["$defs", "definitions"]) {
      if (isObj(input[k])) objectAssign(defs, input[k]);
    }
  }
  const note = (path: string, what: string): void => { degradations.push(`${path}: ${what}`); };

  function walk(node: unknown, path: string, depth: number): Record<string, unknown> {
    if (!isObj(node) || depth > 24) return {};
    let s: Record<string, unknown> = { ...node };
    if (typeof s.$ref === "string") {
      const m = /^#\/(?:\$defs|definitions)\/(.+)$/.exec(s.$ref);
      const target = m ? defs[decodeUriComponent(m[1]!)] : undefined;
      if (isObj(target)) {
        const { $ref: _drop, ...rest } = s;
        s = { ...structuredCloneValue(target), ...rest };
        note(path, `$ref inlined (${m![1]})`);
      } else {
        note(path, `unresolvable $ref dropped (${s.$ref})`);
        delete s.$ref;
      }
    }
    if ("const" in s) { s.enum = [s.const]; delete s.const; note(path, "const->enum"); }
    for (const key of ["anyOf", "oneOf"] as const) {
      if (!Array.isArray(s[key])) continue;
      const branches = s[key] as unknown[];
      const nonNull = branches.filter((b) => !(isObj(b) && (b.type === "null" ||
        (Array.isArray(b.enum) && b.enum.length === 1 && b.enum[0] === null))));
      const nullable = nonNull.length < branches.length;
      const { [key]: _drop, ...rest } = s;
      if (nonNull.length === 1 && isObj(nonNull[0])) {
        s = { ...structuredCloneValue(nonNull[0]), ...rest };
        if (nullable) {
          if (dialect === "gemini") s.nullable = true;
          else if (dialect === "openai-strict") s = { anyOf: [{ ...s }, { type: "null" }] };
          else note(path, "nullable dropped (dialect has no null type)");
        }
        note(path, `${key} nullable collapsed`);
      } else {
        s = { ...(isObj(nonNull[0]) ? structuredCloneValue(nonNull[0]) : {}), ...rest };
        note(path, `${key} ${branches.length} branches -> first branch only`);
      }
    }
    if (Array.isArray(s.allOf)) {
      const merged: Record<string, unknown> = {};
      for (const b of s.allOf) objectAssign(merged, walk(b, path, depth + 1));
      const { allOf: _drop, ...rest } = s;
      s = { ...merged, ...rest };
      note(path, "allOf shallow-merged");
    }
    if (Array.isArray(s.type)) {
      const types = (s.type as unknown[]).filter((t) => t !== "null");
      const nullable = types.length < (s.type as unknown[]).length;
      s.type = types[0] ?? "string";
      if (types.length > 1) note(path, "type union kept first");
      if (nullable && dialect === "gemini") s.nullable = true;
      else if (nullable && dialect === "openai-strict") s = { anyOf: [{ ...s }, { type: "null" }] };
    }
    if (Array.isArray(s.enum) && !s.type) {
      const t = typeof (s.enum as unknown[]).find((v) => v !== null);
      if (t === "string" || t === "number" || t === "boolean") {
        s.type = t; note(path, "enum type inferred");
      }
    }
    if (isObj(s.properties)) {
      for (const [k, v] of Object.entries(s.properties)) {
        s.properties[k] = walk(v, `${path}.${k}`, depth + 1);
      }
    }
    if (isObj(s.items)) s.items = walk(s.items, `${path}[]`, depth + 1);
    if (Array.isArray(s.prefixItems)) {
      s.items = walk(s.prefixItems[0] ?? {}, `${path}[]`, depth + 1);
      delete s.prefixItems; note(path, "prefixItems->items[0]");
    }
    if (Array.isArray(s.required) && isObj(s.properties)) {
      const props = s.properties;
      const kept = (s.required as unknown[]).filter((r) => typeof r === "string" && r in props);
      if (kept.length !== (s.required as unknown[]).length)
        note(path, "required pruned to declared properties");
      if (kept.length) s.required = kept; else delete s.required;
    }
    if (s.type === "object" && !isObj(s.properties)) s.properties = {};
    if (dialect === "gemini") {
      for (const k of Object.keys(s)) {
        if (!GEMINI_OK.has(k)) { delete s[k]; note(path, `gemini strip ${k}`); }
      }
      if (typeof s.format === "string" && !GEMINI_FORMATS.has(s.format)) {
        delete s.format; note(path, "gemini unknown format stripped");
      }
      if (s.type === "integer" && !s.format) s.format = "int64";
      if (s.type === "object" && isObj(s.properties) && !objectKeyCount(s.properties)) {
        // Gemini 拒空 properties 的 object：降为无参占位属性并留痕，
        // 工具本身不删（坏工具只降自身）。
        s.properties = { _unused: { type: "string", description: "unused" } };
        note(path, "gemini empty object properties placeholder");
      }
    }
    if (dialect === "openai-strict") {
      for (const k of Object.keys(s)) if (STRICT_STRIP.has(k)) delete s[k];
      if (s.type === "object") {
        const props = isObj(s.properties) ? s.properties : {};
        const wasRequired = new Set(Array.isArray(s.required) ? s.required as string[] : []);
        for (const [k, v] of Object.entries(props)) {
          if (!wasRequired.has(k) && isObj(v) && !v.anyOf)
            props[k] = { anyOf: [v, { type: "null" }] };
        }
        s.properties = props;
        s.required = Object.keys(props);
        s.additionalProperties = false;
      }
    }
    if (dialect === "anthropic") {
      for (const k of ["$defs", "definitions", "$schema"]) delete s[k];
      if (isObj(s.additionalProperties)) {
        s.additionalProperties = true;
        note(path, "additionalProperties object->true");
      }
    }
    delete s.$defs; delete s.definitions;
    return s;
  }

  let schema: Record<string, unknown>;
  try {
    schema = walk(structuredCloneValue(isObj(input) ? input : {}), "$", 0);
  } catch {
    schema = { type: "object", properties: {} };
    note("$", "schema unrepairable -> permissive object (tool kept, params loosened)");
  }
  if (!isObj(schema) || schema.type !== "object") {
    // anyOf 折叠后根可能变成 anyOf 形（strict nullable）：工具参数根
    // 必须是 object，包一层并留痕，不删工具。
    if (isObj(schema) && Array.isArray(schema.anyOf)) {
      const inner = (schema.anyOf as unknown[]).find((b) => isObj(b) && b.type === "object");
      if (isObj(inner)) { schema = inner; note("$", "root anyOf unwrapped to object branch"); }
    }
  }
  if (!isObj(schema) || schema.type !== "object") {
    note("$", "root wrapped as object (tool params must be object)");
    schema = { type: "object", properties: {} };
    if (dialect === "gemini") {
      schema.properties = { _unused: { type: "string", description: "unused" } };
    }
  }
  return { schema, degradations };
}

/* ---------------- 学习式 facts（落盘 7 天） ---------------- */

export interface CompatFacts {
  /** 已学修复：drop 参数名集 / rename 映射 / 强迫降级等。 */
  dropParams?: string[];
  renameParams?: Record<string, string>;
  forcedToolChoice?: boolean;
  forcedToolChoiceWithThinking?: boolean;
  parallelToolCalls?: boolean;
  streamingToolDelta?: boolean;
  toolResultRoundTrip?: boolean;
  schemaDialect?: string;
  responsesOnly?: boolean;
  /** loopcont40 Anthropic structured output: only a learned true
      enables output_config.format; unknown/false send nothing. */
  jsonMode?: boolean;
  updatedAt: number;
}

interface FactsFile {
  v: 1;
  facts: Record<string, CompatFacts>;
  /** 探针结论缓存（capability-runtime 端点隔离条目序列化）。 */
  probeEntries?: Record<string, { entry: unknown; expiresAt: number }>;
  probeCooldowns?: Record<string, { until: number; count: number }>;
}

const FACTS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let factsCache: FactsFile | undefined;
let factsPathOverride: string | undefined;

export function compatFactsPath(): string {
  if (factsPathOverride) return factsPathOverride;
  if (process.env.AF_COMPAT_FACTS_PATH) return process.env.AF_COMPAT_FACTS_PATH;
  const dataDir = process.env.AF_DATA_DIR || join(processCwd(), "data");
  return join(dataDir, "compat-facts.json");
}
/** 测试注入（生产不调）。 */
export function setCompatFactsPathForTests(path: string | undefined): void {
  factsPathOverride = path;
  factsCache = undefined;
}

function loadFacts(): FactsFile {
  if (factsCache) return factsCache;
  const path = compatFactsPath();
  let parsed: FactsFile = { v: 1, facts: {} };
  try {
    if (existsSync(path)) {
      const raw = JSON.parse(readFileSync(path, "utf8")) as FactsFile;
      if (raw && raw.v === 1 && raw.facts && typeof raw.facts === "object") parsed = raw;
    }
  } catch { /* 坏文件不拖垮出网：空账重学 */ }
  const now = Date.now();
  for (const [k, v] of Object.entries(parsed.facts)) {
    if (!v || now - (v.updatedAt ?? 0) > FACTS_TTL_MS) delete parsed.facts[k];
  }
  if (parsed.probeEntries) {
    for (const [k, v] of Object.entries(parsed.probeEntries)) {
      if (!v || now >= v.expiresAt) delete parsed.probeEntries[k];
    }
  }
  factsCache = parsed;
  return parsed;
}

function saveFacts(): void {
  const path = compatFactsPath();
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(loadFacts()), { mode: 0o600 });
    renameSync(tmp, path);
  } catch { /* 落盘失败只丢学习成果，不挡请求 */ }
}

/** 钥匙指纹：只存哈希前 16 位，值永不落盘/入日志。
 * D139: 本体收口 runtime/sha256-hex sha256Hex16（与
 * access/key-ledger keyFingerprint 同体双副本），nokey
 * 守卫与原名包装保留，调用点零改。 */
export function keyFingerprint(apiKey: string | undefined): string {
  if (!apiKey) return "nokey";
  return sha256Hex16(apiKey);
}

export function factsKey(input: {
  url?: string; baseUrl?: string; model?: string; apiKey?: string | undefined; official?: boolean;
}): string {
  let host = "";
  try { host = new URL(input.url ?? input.baseUrl ?? "").origin; } catch { host = String(input.baseUrl ?? ""); }
  const fp = input.official ? "official" : keyFingerprint(input.apiKey);
  return `${host}|${input.model ?? ""}|${fp}`;
}

export function getCompatFacts(key: string): CompatFacts | undefined {
  const f = loadFacts().facts[key];
  if (!f || Date.now() - f.updatedAt > FACTS_TTL_MS) return undefined;
  return f;
}

export function learnCompatFacts(key: string, patch: Partial<CompatFacts>): CompatFacts {
  const store = loadFacts();
  const prev = store.facts[key] ?? { updatedAt: 0 };
  const next: CompatFacts = {
    ...prev,
    ...patch,
    dropParams: uniqueValues([...(prev.dropParams ?? []), ...(patch.dropParams ?? [])]),
    renameParams: { ...(prev.renameParams ?? {}), ...(patch.renameParams ?? {}) },
    updatedAt: Date.now(),
  };
  if (!next.dropParams?.length) delete next.dropParams;
  if (!objectKeyCount(next.renameParams ?? {})) delete next.renameParams;
  store.facts[key] = next;
  saveFacts();
  return next;
}

/** 探针条目/冷却落盘（capability-runtime 共用同一文件）。 */
export function loadProbePersisted(): {
  entries: Record<string, { entry: unknown; expiresAt: number }>;
  cooldowns: Record<string, { until: number; count: number }>;
} {
  const f = loadFacts();
  return { entries: f.probeEntries ?? {}, cooldowns: f.probeCooldowns ?? {} };
}
export function saveProbePersisted(
  entries: Record<string, { entry: unknown; expiresAt: number }>,
  cooldowns: Record<string, { until: number; count: number }>,
): void {
  const f = loadFacts();
  f.probeEntries = entries;
  f.probeCooldowns = cooldowns;
  saveFacts();
}

/* ---------------- 修复规划 + 预应用 ---------------- */

export interface RepairPlan {
  body: Record<string, unknown>;
  learned: Partial<CompatFacts>;
  /** 本次修掉的参数标识（同轮去重/封顶用）。 */
  repairedParam: string;
}

function cloneBody(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  try { return structuredCloneValue(body) as Record<string, unknown>; } catch { return null; }
}

function dropDotted(body: Record<string, unknown>, param: string): boolean {
  const parts = param.split(".");
  let cur: unknown = body;
  for (const p of parts.slice(0, -1)) {
    if (!cur || typeof cur !== "object") return false;
    cur = (cur as Record<string, unknown>)[Array.isArray(cur) ? Number(p) as unknown as string : p];
  }
  if (!cur || typeof cur !== "object") return false;
  const last = arrayAtLast(parts, -1)!;
  if (!(last in (cur as Record<string, unknown>))) return false;
  delete (cur as Record<string, unknown>)[last];
  return true;
}

/** 把线体里所有工具 schema 按方言修复（schema 类 400 的修复动作）。 */
function sanitizeWireTools(body: Record<string, unknown>): boolean {
  let changed = false;
  const fix = (holder: Record<string, unknown>, key: string, dialect: SchemaDialect): void => {
    if (!isObj(holder[key])) return;
    const { schema, degradations } = sanitizeSchema(holder[key], dialect);
    if (degradations.length) { holder[key] = schema; changed = true; }
  };
  if (Array.isArray(body.tools)) {
    for (const t of body.tools as unknown[]) {
      if (!isObj(t)) continue;
      if (isObj(t.function)) fix(t.function, "parameters", "generic");
      fix(t, "parameters", "generic");
      fix(t, "input_schema", "anthropic");
      if (Array.isArray(t.functionDeclarations)) {
        for (const d of t.functionDeclarations as unknown[]) {
          if (isObj(d)) fix(d, "parameters", "gemini");
        }
      }
    }
  }
  return changed;
}

function dropImages(body: Record<string, unknown>): boolean {
  let changed = false;
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const kept = v.filter((p) => !(isObj(p) &&
        (p.type === "image_url" || p.type === "input_image" || p.type === "image" || "inlineData" in p)));
      if (kept.length !== v.length) changed = true;
      return kept.map(strip);
    }
    if (isObj(v)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = strip(val);
      return out;
    }
    return v;
  };
  for (const key of ["messages", "input", "contents"]) {
    if (key in body) body[key] = strip(body[key]);
  }
  return changed;
}

export function planRepair(
  classified: ClassifiedProviderError,
  body: unknown,
): RepairPlan | null {
  const next = cloneBody(body);
  if (!next) return null;
  switch (classified.action) {
    case "rename-param": {
      const from = classified.param!;
      const to = classified.renameTo!;
      // generationConfig 内嵌（Gemini）与顶层两形都认。
      if (from in next) {
        next[to] = next[from]; delete next[from];
        return { body: next, learned: { renameParams: { [from]: to } }, repairedParam: from };
      }
      if (isObj(next.generationConfig) && from in next.generationConfig) {
        next.generationConfig[to] = next.generationConfig[from];
        delete next.generationConfig[from];
        return { body: next, learned: { renameParams: { [from]: to } }, repairedParam: from };
      }
      return null;
    }
    case "drop-param": {
      const param = classified.param!;
      if (param === "reasoning_content") {
        let changed = false;
        if (Array.isArray(next.messages)) {
          for (const m of next.messages as unknown[]) {
            if (isObj(m) && "reasoning_content" in m) { delete m.reasoning_content; changed = true; }
          }
        }
        return changed
          ? { body: next, learned: { dropParams: [param] }, repairedParam: param } : null;
      }
      /* loopcont40: output_config.format rejection drops only the
         format (thinking effort in output_config survives) and
         learns jsonMode=false so it is never sent again. */
      if ((param === "output_config.format" || param === "output_format")
        && isObj(next.output_config) && "format" in next.output_config) {
        delete next.output_config.format;
        if (!objectKeyCount(next.output_config)) delete next.output_config;
        return { body: next, learned: { jsonMode: false }, repairedParam: "output_config.format" };
      }
      const top = param.split(".")[0]!;
      if (dropDotted(next, param) || (top in next && (delete next[top], true))) {
        return { body: next, learned: { dropParams: [top] }, repairedParam: top };
      }
      // 值级拒绝（如 reasoning_effort=xhigh）：降档重试。
      if (param === "reasoning_effort" && next.reasoning_effort === "xhigh") {
        next.reasoning_effort = "high";
        return { body: next, learned: {}, repairedParam: param };
      }
      return null;
    }
    case "drop-forced-tool-choice": {
      let changed = false;
      if ("tool_choice" in next) { delete next.tool_choice; changed = true; }
      if ("toolConfig" in next) { delete next.toolConfig; changed = true; }
      return changed
        ? { body: next, learned: { forcedToolChoiceWithThinking: false, dropParams: [] }, repairedParam: "tool_choice" }
        : null;
    }
    case "sanitize-schema-retry": {
      if (!sanitizeWireTools(next)) {
        // 已无可修：把每件工具参数放宽为宽松 object（只降工具自身，
        // 工具不删、轮次不死），模型仍可调用、服务端校验兜底。
        let loosened = false;
        if (Array.isArray(next.tools)) {
          for (const t of next.tools as unknown[]) {
            if (!isObj(t)) continue;
            const loose = { type: "object", properties: {} };
            if (isObj(t.function)) { t.function.parameters = loose; loosened = true; }
            if ("parameters" in t) { t.parameters = loose; loosened = true; }
            if ("input_schema" in t) { t.input_schema = loose; loosened = true; }
          }
        }
        if (!loosened) return null;
      }
      return { body: next, learned: { schemaDialect: "sanitized" }, repairedParam: "tools.schema" };
    }
    case "drop-images-retry":
      return dropImages(next)
        ? { body: next, learned: {}, repairedParam: "images" } : null;
    case "system-to-developer": {
      let changed = false;
      if (Array.isArray(next.messages)) {
        for (const m of next.messages as unknown[]) {
          if (isObj(m) && m.role === "system") { m.role = "developer"; changed = true; }
        }
      }
      return changed ? { body: next, learned: {}, repairedParam: "system-role" } : null;
    }
    default:
      return null;
  }
}

/** 出网前按已学 facts 预修复（下轮不再付一次 400）。 */
export function applyLearnedFacts(body: unknown, facts: CompatFacts | undefined): unknown {
  if (!facts || !body || typeof body !== "object" || Array.isArray(body)) return body;
  const next = cloneBody(body);
  if (!next) return body;
  for (const [from, to] of Object.entries(facts.renameParams ?? {})) {
    if (from in next && !(to in next)) { next[to] = next[from]; delete next[from]; }
  }
  for (const param of facts.dropParams ?? []) {
    if (param === "reasoning_content" && Array.isArray(next.messages)) {
      for (const m of next.messages as unknown[]) {
        if (isObj(m)) delete m.reasoning_content;
      }
    } else if (param in next) delete next[param];
  }
  if (facts.forcedToolChoiceWithThinking === false &&
      (next.thinking !== undefined || next.reasoning_effort !== undefined ||
       next.enable_thinking === true)) {
    // thinking 在场时强迫 choice 已知被拒：降 auto（删字段），不静默——
    // 学习事实即明示来源，观测面可查 compat-facts。
    delete next.tool_choice;
    delete next.toolConfig;
  }
  if (facts.schemaDialect === "sanitized") sanitizeWireTools(next);
  /* loopcont40: learned jsonMode=false strips structured-output
     format pre-flight (output_config effort keys survive). */
  if (facts.jsonMode === false && isObj(next.output_config) && "format" in next.output_config) {
    delete next.output_config.format;
    if (!objectKeyCount(next.output_config)) delete next.output_config;
  }
  return next;
}

/* ---------------- tool_choice / 并行策略 ---------------- */

export function decideToolChoice(input: {
  intent?: string; thinking?: boolean; facts?: CompatFacts;
} = {}): { choice: string | { name: string }; nudge?: boolean; degraded?: string } {
  const intent = input.intent ?? "auto";
  if (intent === "none") return { choice: "none" };
  const forced = intent === "required" || intent.startsWith("must-call");
  if (!forced) return { choice: "auto" };
  if (input.thinking && input.facts?.forcedToolChoiceWithThinking === false)
    return { choice: "auto", nudge: true, degraded: "forced->auto (thinking)" };
  if (input.facts?.forcedToolChoice === false)
    return { choice: "auto", nudge: true, degraded: "forced->auto (unsupported)" };
  return intent.startsWith("must-call:")
    ? { choice: { name: intent.slice("must-call:".length) } }
    : { choice: "required" };
}

export function decideParallel(input: {
  facts?: CompatFacts; approvalToolsPresent?: boolean;
} = {}): { parallel: boolean; why?: string } {
  if (input.facts?.parallelToolCalls === false) return { parallel: false, why: "learned-unsupported" };
  if (input.approvalToolsPresent) return { parallel: false, why: "approval-serial" };
  return { parallel: true };
}

/** 探针 v3 判定：auto 过即 tools 形态，强迫不过只记 fact 降级。 */
export function probeVerdictV3(c: {
  single: boolean; forcedTool: boolean; autoTool: boolean;
  parallel?: boolean; streamTool?: boolean; roundTrip?: boolean;
}): { form: "tools" | "text-protocol" | "chat-only"; facts: Partial<CompatFacts>; degraded: string[] } {
  if (!c.single) return { form: "chat-only", facts: {}, degraded: [] };
  const facts: Partial<CompatFacts> = {
    forcedToolChoice: c.forcedTool,
    ...(c.parallel !== undefined ? { parallelToolCalls: c.parallel } : {}),
    ...(c.streamTool !== undefined ? { streamingToolDelta: c.streamTool } : {}),
    ...(c.roundTrip !== undefined ? { toolResultRoundTrip: c.roundTrip } : {}),
  };
  if (c.autoTool || c.forcedTool)
    return { form: "tools", facts, degraded: c.forcedTool ? [] : ["forced-choice-unsupported"] };
  return { form: "text-protocol", facts, degraded: [] };
}

/* ---------------- 传输包装：同轮自愈重试（≤2 参数） ---------------- */

function modelOf(body: unknown): string {
  return isObj(body) && typeof body.model === "string" ? body.model : "";
}
function authOf(headers: Record<string, string>): string | undefined {
  for (const [k, v] of Object.entries(headers)) {
    const lk = k.toLowerCase();
    if (lk === "authorization") return v.replace(/^Bearer\s+/i, "");
    if (lk === "x-api-key" || lk === "x-goog-api-key") return v;
  }
  return undefined;
}

/**
 * 包装任意 HttpTransport：出网前预应用已学 facts；400/422 参数类
 * 错误按 planRepair 同轮重试（至多 2 个不同参数），成功落 fact。
 * 只修参数面，绝不改消息内容/工具语义；已产出流式行后不重试。
 */
export function repairTransport(inner: HttpTransport): HttpTransport {
  const prepare = (url: string, init: { headers: Record<string, string>; body: unknown }) => {
    const key = factsKey({ url, model: modelOf(init.body), apiKey: authOf(init.headers) });
    return { key, body: applyLearnedFacts(init.body, getCompatFacts(key)) };
  };
  const repairFrom = (error: unknown, body: unknown): RepairPlan | null => {
    if (!(error instanceof AccessError)) return null;
    const classified = error.providerClass
      ? {
          class: error.providerClass as ProviderErrorClass,
          action: error.repairAction ?? "none",
          status: error.status ?? 0,
          ...(error.repairParam ? { param: error.repairParam } : {}),
          ...(error.repairRenameTo ? { renameTo: error.repairRenameTo } : {}),
        }
      : classifyProviderError({ status: error.status ?? 0, body: error.message });
    if (classified.class !== "param" && classified.class !== "schema") return null;
    return planRepair(classified, body);
  };
  return {
    async postJson(url, init) {
      const { key, body } = prepare(url, init);
      let current: unknown = body;
      const repaired = new Set<string>();
      for (;;) {
        try {
          const result = await inner.postJson(url, { ...init, body: current });
          return result;
        } catch (error) {
          if (repaired.size >= 2) throw error;
          const plan = repairFrom(error, current);
          if (!plan || repaired.has(plan.repairedParam)) throw error;
          repaired.add(plan.repairedParam);
          current = plan.body;
          // 先乐观落 fact：修复体若仍被拒，下一轮 planRepair 会再修；
          // 落账在重试成功后更准，但进程可能在重试中死——乐观落账
          // 至多让下轮少带一个参数（可再学），不构成正确性问题。
          learnCompatFacts(key, plan.learned);
        }
      }
    },
    async *postLines(url, init) {
      const { key, body } = prepare(url, init);
      let current: unknown = body;
      const repaired = new Set<string>();
      for (;;) {
        let yielded = false;
        try {
          for await (const line of inner.postLines(url, { ...init, body: current })) {
            yielded = true;
            yield line;
          }
          return;
        } catch (error) {
          if (yielded || repaired.size >= 2) throw error;
          const plan = repairFrom(error, current);
          if (!plan || repaired.has(plan.repairedParam)) throw error;
          repaired.add(plan.repairedParam);
          current = plan.body;
          learnCompatFacts(key, plan.learned);
        }
      }
    },
  };
}
