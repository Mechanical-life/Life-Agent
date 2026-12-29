// 能力证据运行时（T-230 U1 地基接线）：把造好未通电的探针组接进
// 运行时——能力获取改「探测优先、静态表降为先验」。
//
// 触发口径（fail-closed 不放宽）：
// - 精确型号条目新鲜且 tool-calling 已有结论（supported/partial/
//   unsupported）→ 直接用先验，不发探针（生产当红路径零变化）；
// - 条目缺失/过期/只有轨级兜底/tool-calling unknown → 触发重探：
//   元数据（/models 记录）先吸收上下文窗口，再跑合成探针组定级，
//   报告落账为覆盖层条目（validDays 7，过期再触发重探）；
// - 探针不可达（单轮都调不通：网络/鉴权/端点错）→ 不落账、不
//   升格，能力保持 missing/expired 的 fail-closed 语义，失败进
//   冷却表（15 分钟内不重探，防每 run 轰炸上游）；
// - 探针证不出的一律 unknown：合并先验时只保留先验里探针覆盖
//   不到的项（hosted-search/citations 等），探针结论恒压过先验。
//
// 成本纪律：探针是配置期/首用一次性小调用（单轮＋工具＋流式，
// 上下文探针封顶 32k），统一关思考限输出（probe-suite 内置）；
// 同型号并发首用经 in-flight 去重只跑一轮。
import type {
  CapabilityEntry,
  CapabilityRegistry,
  CapabilityState,
  TokenizerClass,
} from "./capabilities.js";
import { deriveExecutionForm, type ExecutionForm } from "./execution-form.js";
import {
  probeReportToCapabilityEntry,
  runCapabilityProbeSuite,
  type CapabilityProbeReport,
  type ProbeCaller,
} from "./probe-suite.js";
import type { HttpTransport, VendorAdapter } from "./types.js";
import { factsKey, keyFingerprint, learnCompatFacts, loadProbePersisted, saveProbePersisted } from "./compat.js";

export interface CapabilityTarget {
  vendor: string;
  track: string;
  model: string;
}

/** /models 元数据记录吸收面（OpenRouter 形为超集，其余家子集）。 */
export interface ModelMetadata {
  id: string;
  contextWindowTokens?: number;
  inputModalities?: string[];
  supportedParameters?: string[];
  tokenizer?: string;
}

const asPositiveInt = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;

const asStringList = (value: unknown): string[] | undefined =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.length > 0)
    : undefined;

/**
 * /models 单条记录 → 元数据（纯函数）：只吸收明示字段，不推断。
 * context_length / top_provider.context_length（OpenRouter）、
 * context_window / max_context_length（兼容家变体）任一明示即取；
 * architecture.input_modalities / supported_parameters 原样保留。
 */
export function parseModelMetadata(record: unknown): ModelMetadata | undefined {
  if (!record || typeof record !== "object") return undefined;
  const row = record as Record<string, unknown>;
  const id = typeof row.id === "string" && row.id ? row.id : undefined;
  if (!id) return undefined;
  const architecture =
    row.architecture && typeof row.architecture === "object"
      ? (row.architecture as Record<string, unknown>)
      : undefined;
  const topProvider =
    row.top_provider && typeof row.top_provider === "object"
      ? (row.top_provider as Record<string, unknown>)
      : undefined;
  const contextWindowTokens =
    asPositiveInt(row.context_length) ??
    asPositiveInt(topProvider?.context_length) ??
    asPositiveInt(row.context_window) ??
    asPositiveInt(row.max_context_length) ??
    asPositiveInt(row.contextWindowTokens);
  const inputModalities =
    asStringList(architecture?.input_modalities) ?? asStringList(row.input_modalities);
  const supportedParameters = asStringList(row.supported_parameters);
  const tokenizer =
    typeof architecture?.tokenizer === "string" && architecture.tokenizer
      ? architecture.tokenizer
      : undefined;
  return {
    id,
    ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
    ...(inputModalities?.length ? { inputModalities } : {}),
    ...(supportedParameters?.length ? { supportedParameters } : {}),
    ...(tokenizer ? { tokenizer } : {}),
  };
}

/** 元数据 tokenizer 名 → 口径类别：只认明示的 CJK 向标记，其余 unknown 不猜。 */
export function tokenizerClassOf(metadata: ModelMetadata | undefined): TokenizerClass {
  const name = metadata?.tokenizer?.toLowerCase() ?? "";
  if (name.includes("cjk") || name.includes("qwen") || name.includes("deepseek")) {
    return "cjk-aware";
  }
  return "unknown";
}

/**
 * 是否需要探针：精确条目缺失/过期，或 tool-calling 仍 unknown
 * （含只有轨级兜底的情形——兜底不是型号事实）。
 */
export function needsCapabilityProbe(
  registry: CapabilityRegistry,
  target: CapabilityTarget,
  now: number = Date.now(),
): boolean {
  const exact = registry.exactEntry(target.vendor, target.track, target.model, now);
  if (!exact || !registry.entryFresh(exact, now)) return true;
  const tool = exact.capabilities["tool-calling"] ?? "unknown";
  return tool === "unknown";
}

/** 按注册表证据派生执行形态（模板类由 chat-template 登记面映射）。 */
export function executionFormFor(
  registry: CapabilityRegistry,
  target: CapabilityTarget,
  options: { now?: number; coderOriented?: boolean } = {},
): ExecutionForm {
  const now = options.now ?? Date.now();
  const chatTemplate = registry.lookup(
    target.vendor,
    target.track,
    target.model,
    "chat-template",
    now,
  ).state;
  const toolCalling = registry.lookup(
    target.vendor,
    target.track,
    target.model,
    "tool-calling",
    now,
  ).state;
  return deriveExecutionForm({
    templateClass:
      chatTemplate === "supported"
        ? "structured"
        : chatTemplate === "unsupported"
          ? "fim-only"
          : "unknown",
    toolCalling,
    ...(options.coderOriented !== undefined
      ? { coderOriented: options.coderOriented }
      : {}),
  });
}

/* loopcont48 P1-2 + probe SWR: synchronous peek at whatever evidence
   exists RIGHT NOW (endpoint cache for BYOK, registry for official).
   A loop built while the probe was still running re-reads this at
   every run start, so a late probe result takes effect next run
   instead of being frozen out for the session's whole life. Returns
   undefined when there is no tool verdict yet (caller keeps its
   build-time form / gateway shaping fallback). */
export function peekCapabilityForm48(deps: {
  registry: CapabilityRegistry; target: CapabilityTarget;
  baseUrl: string; officialBaseUrl: string; apiKey?: string; now?: number;
}): { form: ExecutionForm; entry?: CapabilityEntry; source: string } | undefined {
  const now = deps.now ?? Date.now();
  const official = deps.baseUrl.replace(/\/+$/, "") === deps.officialBaseUrl.replace(/\/+$/, "");
  ensureProbePersistLoaded();
  if (!official) {
    const key = probeKey(deps.target, deps.baseUrl, deps.apiKey, false);
    const cached = endpointCache.get(key);
    if (cached && now < cached.expiresAt && hasToolVerdict(cached.entry)) {
      return { form: formOfEntry(cached.entry), entry: cached.entry, source: "probe-cache48" };
    }
    return undefined;
  }
  if (needsCapabilityProbe(deps.registry, deps.target, now)) return undefined;
  const entry = deps.registry.getEntry(deps.target.vendor, deps.target.track, deps.target.model, now);
  return { form: executionFormFor(deps.registry, deps.target, { now }),
    ...(entry ? { entry } : {}), source: "registry48" };
}

export interface EnsureCapabilityResult {
  status: "fresh-prior" | "probed" | "probe-failed" | "cooldown";
  form: ExecutionForm;
  entry?: CapabilityEntry;
  report?: CapabilityProbeReport;
  /** probe-failed/cooldown 的人话原因（不含凭据）。 */
  detail?: string;
}

export interface EnsureCapabilityDeps {
  registry: CapabilityRegistry;
  adapter: VendorAdapter;
  transport: HttpTransport;
  target: CapabilityTarget;
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  metadata?: ModelMetadata;
  /** 强制重探（供应商测试面显式请求时）；缺省按 needsCapabilityProbe。 */
  force?: boolean;
  now?: number;
  timeoutMs?: number;
  coderOriented?: boolean;
}

const inFlight = new Map<string, Promise<EnsureCapabilityResult>>();
/** 非官方端点（BYOK/中转）探针结论的端点隔离缓存：注册表键不含
 * 端点/租户，自定义端点的定级若落共享覆盖层会跨租户污染（把
 * 工具模型探成 chat-only 是 DoS、把 fim 探成 tools 是放行）。
 * 官方端点结论才落共享覆盖层；自定义端点只进本缓存（同 7 天）。 */
const endpointCache = new Map<string, { entry: CapabilityEntry; expiresAt: number }>();
/** edit-bench 成绩的独立缓存：成绩不是能力定级。无探针结论时只存
 * 这里，绝不建「只有 edit-format」的条目进 endpointCache/覆盖层——
 * 那种残缺条目会被 fresh-prior 路径采信、把 tools 形态翻成
 * chat-only（2026-12-19 BYOK 工具 0 个实证：首跑 tools 触发
 * bench 登记，次跑命中残缺缓存 suppressed 全部工具）。 */
const editEvidenceCache = new Map<string, {
  format: NonNullable<CapabilityEntry["editFormat"]>;
  bench: NonNullable<CapabilityEntry["editBench"]>;
  expiresAt: number;
}>();

/** 条目是否带 tool-calling 结论（缓存命中采信形态的前提）。 */
function hasToolVerdict(entry: CapabilityEntry): boolean {
  const tool = entry.capabilities["tool-calling"];
  return tool === "supported" || tool === "partial" || tool === "unsupported";
}

/** 把独立缓存的 edit 成绩合并进条目（条目已有成绩时不覆盖）。 */
function withEditEvidence(entry: CapabilityEntry, key: string, now: number): CapabilityEntry {
  if (entry.editFormat && entry.editBench) return entry;
  const edit = editEvidenceCache.get(key);
  if (!edit || now >= edit.expiresAt) return entry;
  return {
    ...entry,
    capabilities: { ...entry.capabilities, "edit-format": "supported" },
    editFormat: edit.format,
    editBench: edit.bench,
  };
}

function formOfEntry(entry: CapabilityEntry, coderOriented?: boolean): ExecutionForm {
  const chatTemplate = entry.capabilities["chat-template"] ?? "unknown";
  return deriveExecutionForm({
    templateClass:
      chatTemplate === "supported"
        ? "structured"
        : chatTemplate === "unsupported"
          ? "fim-only"
          : "unknown",
    toolCalling: entry.capabilities["tool-calling"] ?? "unknown",
    ...(coderOriented !== undefined ? { coderOriented } : {}),
  });
}
const failureCooldownUntil = new Map<string, number>();
const failureCounts = new Map<string, number>();
/** 首败冷却 2 分钟（瞬时抖动不黑洞首用），连败升 15 分钟。 */
const FIRST_FAILURE_COOLDOWN_MS = 2 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 15 * 60 * 1000;

function noteProbeFailure(key: string, now: number): void {
  const count = (failureCounts.get(key) ?? 0) + 1;
  failureCounts.set(key, count);
  failureCooldownUntil.set(
    key,
    now + (count <= 1 ? FIRST_FAILURE_COOLDOWN_MS : FAILURE_COOLDOWN_MS),
  );
  persistProbeState(); /* loopcont36 */
}
const PROBE_VALID_DAYS = 7;

const probeKey = (target: CapabilityTarget, baseUrl: string, apiKey?: string, official?: boolean): string =>
  // loopcont36: 非官方端点带钥匙指纹隔离（同 base+model 不同钥匙不串扰）；
  // 官方端点不带指纹可共享。只存哈希，值永不入键/落盘。
  `${target.vendor}\u0000${target.track}\u0000${target.model}\u0000${baseUrl.replace(/\/+$/, "")}\u0000${official ? "official" : keyFingerprint(apiKey)}`;

/* loopcont36: 探针结论+冷却落盘 compat-facts（7 天），重启不忘；
   首次访问懒载入内存表。 */
let probePersistLoaded = false;
function ensureProbePersistLoaded(): void {
  if (probePersistLoaded) return;
  probePersistLoaded = true;
  try {
    const { entries, cooldowns } = loadProbePersisted();
    const now = Date.now();
    for (const [k, v] of Object.entries(entries)) {
      if (v && now < v.expiresAt && !endpointCache.has(k))
        endpointCache.set(k, { entry: v.entry as CapabilityEntry, expiresAt: v.expiresAt });
    }
    for (const [k, v] of Object.entries(cooldowns)) {
      if (v && now < v.until) {
        failureCooldownUntil.set(k, v.until);
        failureCounts.set(k, v.count);
      }
    }
  } catch { /* 落盘坏账不挡探针 */ }
}
function persistProbeState(): void {
  try {
    const entries: Record<string, { entry: unknown; expiresAt: number }> = {};
    for (const [k, v] of endpointCache) entries[k] = { entry: v.entry, expiresAt: v.expiresAt };
    const cooldowns: Record<string, { until: number; count: number }> = {};
    for (const [k, until] of failureCooldownUntil)
      cooldowns[k] = { until, count: failureCounts.get(k) ?? 1 };
    saveProbePersisted(entries, cooldowns);
  } catch { /* 同上 */ }
}

/** 测试用：清 in-flight 与冷却表（生产不调）。 */
export function resetCapabilityProbeStateForTests(): void {
  inFlight.clear();
  failureCooldownUntil.clear();
  failureCounts.clear();
  endpointCache.clear();
  editEvidenceCache.clear();
  probePersistLoaded = false;
}

async function runEnsure(deps: EnsureCapabilityDeps): Promise<EnsureCapabilityResult> {
  const { registry, target } = deps;
  const now = deps.now ?? Date.now();
  const formOf = (): ExecutionForm =>
    executionFormFor(registry, target, {
      now,
      ...(deps.coderOriented !== undefined
        ? { coderOriented: deps.coderOriented }
        : {}),
    });
  ensureProbePersistLoaded(); /* loopcont36 */
  const officialEndpoint =
    deps.baseUrl.replace(/\/+$/, "") ===
    deps.adapter.officialBaseUrl.replace(/\/+$/, "");
  const key0 = probeKey(target, deps.baseUrl, deps.apiKey, officialEndpoint);
  if (!deps.force && !officialEndpoint) {
    const cached = endpointCache.get(key0);
    // 只采信带 tool-calling 结论的缓存：残缺条目（edit-only 等）
    // 不是定级，命中也不许短路先验/探针。
    if (cached && now < cached.expiresAt && hasToolVerdict(cached.entry)) {
      const entry = withEditEvidence(cached.entry, key0, now);
      return {
        status: "fresh-prior",
        form: formOfEntry(entry, deps.coderOriented),
        entry,
      };
    }
  }
  const exactPrior = registry.exactEntry(target.vendor, target.track, target.model, now);
  const fimKnown =
    exactPrior !== undefined &&
    registry.entryFresh(exactPrior, now) &&
    exactPrior.capabilities["chat-template"] === "unsupported";
  if (!deps.force && (fimKnown || !needsCapabilityProbe(registry, target, now))) {
    const rawEntry = registry.getEntry(target.vendor, target.track, target.model, now);
    const entry = rawEntry ? withEditEvidence(rawEntry, key0, now) : undefined;
    return { status: "fresh-prior", form: formOf(), ...(entry ? { entry } : {}) };
  }
  const key = key0;
  const cooldownUntil = failureCooldownUntil.get(key) ?? 0;
  if (!deps.force && now < cooldownUntil) {
    const entry = registry.getEntry(target.vendor, target.track, target.model, now);
    return {
      status: "cooldown",
      form: formOf(),
      ...(entry ? { entry } : {}),
      detail: `capability probe failed recently; tools are NOT silently disabled — retry after ${new Date(cooldownUntil).toISOString()} (cooldown, form=${formOf()})`, /* loopcont36 明示 */
    };
  }
  const prior = registry.exactEntry(target.vendor, target.track, target.model, now);
  const declaredContextTokens =
    deps.metadata?.contextWindowTokens ?? prior?.contextWindowTokens;
  const caller: ProbeCaller = {
    complete: (request) =>
      deps.adapter.complete(
        target.model,
        request,
        {
          ...(deps.apiKey ? { apiKey: deps.apiKey } : {}),
          ...(deps.headers ? { extraHeaders: deps.headers } : {}),
          timeoutMs: deps.timeoutMs ?? 30_000,
        },
        deps.transport,
        deps.baseUrl,
      ),
    stream: (request) =>
      deps.adapter.stream(
        target.model,
        request,
        {
          ...(deps.apiKey ? { apiKey: deps.apiKey } : {}),
          ...(deps.headers ? { extraHeaders: deps.headers } : {}),
          timeoutMs: deps.timeoutMs ?? 30_000,
        },
        deps.transport,
        deps.baseUrl,
      ),
  };
  let report: CapabilityProbeReport;
  try {
    report = await runCapabilityProbeSuite(caller, target, {
      ...(declaredContextTokens !== undefined ? { declaredContextTokens } : {}),
      at: new Date(now),
    });
  } catch (error) {
    // 探针组自身不应抛（逐检捕获），抛了按不可达处置：不落账。
    noteProbeFailure(key, now);
    return {
      status: "probe-failed",
      form: formOf(),
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  const singleTurn = report.checks.find((check) => check.id === "single-turn");
  const reachable =
    singleTurn?.ok === true ||
    report.checks.some((check) => check.ran && check.ok) ||
    (singleTurn !== undefined && !singleTurn.detail.startsWith("call failed:"));
  if (!reachable) {
    noteProbeFailure(key, now);
    return {
      status: "probe-failed",
      form: formOf(),
      report,
      detail: singleTurn?.detail ?? "probe unreachable",
    };
  }
  failureCooldownUntil.delete(key);
  failureCounts.delete(key);
  const probed = probeReportToCapabilityEntry(report, PROBE_VALID_DAYS);
  // 合并先验：探针结论恒压过先验；先验只补探针覆盖不到的项。
  // 先验已过期时其 supported 项随探针一并续窗（设计 §2.1 先验语义：
  // 过期触发重探、重探成立则先验继续作未探项依据），note 明示。
  const priorStaleBeyondGrace =
    prior !== undefined &&
    !registry.entryFresh(prior, now) &&
    now >
      Date.parse(prior.checkedAt) + (prior.validDays + 30) * 24 * 60 * 60 * 1000;
  const priorCapabilities: Partial<Record<string, CapabilityState>> = {
    ...(prior?.capabilities ?? {}),
  };
  if (priorStaleBeyondGrace) {
    for (const [capKey, state] of Object.entries(priorCapabilities)) {
      if (state === "supported" || state === "partial") {
        priorCapabilities[capKey] = "unknown";
      }
    }
  }
  const mergedCapabilities: Partial<Record<string, CapabilityState>> = {
    ...priorCapabilities,
    ...probed.capabilities,
  };
  const metadataContext = deps.metadata?.contextWindowTokens;
  const contextVerdict = report.verdicts["context-window"];
  const contextWindowTokens =
    contextVerdict === "partial" || contextVerdict === "unsupported"
      ? report.verifiedContextTokens
      : (metadataContext ?? report.verifiedContextTokens ?? prior?.contextWindowTokens);
  if (contextWindowTokens !== undefined && mergedCapabilities["context-window"] === undefined) {
    mergedCapabilities["context-window"] = "supported";
  }
  const tokenizerClass =
    tokenizerClassOf(deps.metadata) !== "unknown"
      ? tokenizerClassOf(deps.metadata)
      : prior?.tokenizerClass;
  if (tokenizerClass && tokenizerClass !== "unknown") {
    mergedCapabilities["tokenizer-class"] = "supported";
  }
  // 编辑格式成绩保留（T-230 U5）：探针组不测编辑格式，能力重探
  // 合并时先验的 editFormat/editBench 必须原样保留，否则一次
  // 重探就把 edit-bench 成绩冲掉、格式裁定无声回落缺省。
  const cachedIncomplete = !officialEndpoint ? endpointCache.get(key)?.entry : undefined;
  const editCached = editEvidenceCache.get(key);
  const editFormat = prior?.editFormat ?? cachedIncomplete?.editFormat ??
    (editCached && now < editCached.expiresAt ? editCached.format : undefined);
  const editBench = prior?.editBench ?? cachedIncomplete?.editBench ??
    (editCached && now < editCached.expiresAt ? editCached.bench : undefined);
  if (editFormat && editBench) {
    mergedCapabilities["edit-format"] = "supported";
  }
  // 元数据明示图入模态只在先验/探针无结论时补 partial（适配器是否
  // 真发图未实证，不许直接 supported——T-237 反向假话纪律）。
  if (
    deps.metadata?.inputModalities?.includes("image") &&
    (mergedCapabilities["image-input"] === undefined ||
      mergedCapabilities["image-input"] === "unknown")
  ) {
    mergedCapabilities["image-input"] = "partial";
  }
  const entry: CapabilityEntry = {
    ...probed,
    capabilities: mergedCapabilities as CapabilityEntry["capabilities"],
    ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
    ...(tokenizerClass ? { tokenizerClass } : {}),
    ...(editFormat ? { editFormat } : {}),
    ...(editBench ? { editBench } : {}),
    evidenceSource: prior ? "probe+prior" : "probe",
    note: [
      probed.note,
      prior
        ? `先验条目 ${prior.version}（checkedAt ${prior.checkedAt}）未探项保留`
        : "无先验条目，结论全出探针",
      ...(metadataContext !== undefined
        ? [`上下文窗口 ${metadataContext} 出 /models 元数据`]
        : []),
    ].join("；"),
  };
  if (officialEndpoint) {
    registry.registerOverlay(entry);
    return { status: "probed", form: formOf(), entry, report };
  }
  endpointCache.set(key, {
    entry,
    expiresAt: now + PROBE_VALID_DAYS * 24 * 60 * 60 * 1000,
  });
  persistProbeState(); /* loopcont36 */
  if (report.facts) {
    try {
      learnCompatFacts(
        factsKey({ baseUrl: deps.baseUrl, model: target.model, apiKey: deps.apiKey, official: officialEndpoint }),
        report.facts as never,
      );
    } catch { /* facts 落账失败不挡定级 */ }
  }
  return {
    status: "probed",
    form: formOfEntry(entry, deps.coderOriented),
    entry,
    report,
  };
}

/**
 * 登记 edit-bench 成绩进能力证据（T-230 U5）：官方端点合并进
 * 覆盖层条目（无条目时以成绩为据建最小条目，能力面其余键保持
 * unknown 不冒充）；自定义/BYOK 端点只进端点隔离缓存，与探针
 * 结论同一隔离纪律（成绩是端点实测，不得跨租户污染共享层）。
 * 返回登记后的条目（装配侧取格式裁定用）。
 */
export function registerEditBenchEvidence(deps: {
  registry: CapabilityRegistry;
  target: CapabilityTarget;
  baseUrl: string;
  officialBaseUrl: string;
  format: import("./capabilities.js").EditFormat;
  bench: import("./capabilities.js").EditBenchRecord;
  now?: number;
}): CapabilityEntry {
  const now = deps.now ?? Date.now();
  const official =
    deps.baseUrl.replace(/\/+$/, "") === deps.officialBaseUrl.replace(/\/+$/, "");
  const key = probeKey(deps.target, deps.baseUrl);
  // 成绩先入独立缓存：后续探针/先验合并时带上；本身不定级。
  editEvidenceCache.set(key, {
    format: deps.format,
    bench: deps.bench,
    expiresAt: now + 30 * 24 * 60 * 60 * 1000,
  });
  const cachedRaw = !official ? endpointCache.get(key)?.entry : undefined;
  const cached = cachedRaw && hasToolVerdict(cachedRaw) ? cachedRaw : undefined;
  // 自定义端点无隔离缓存条目时不借静态先验建条目——先验是官方
  // 型号事实，借进端点缓存会让未探针的自定义端点冒充已定级
  // （runEnsure 的 fresh-prior 路径会直接采信缓存条目形态）。
  const prior =
    cached ??
    (official
      ? deps.registry.exactEntry(deps.target.vendor, deps.target.track, deps.target.model, now)
      : undefined);
  const entry: CapabilityEntry = prior
    ? {
        ...prior,
        capabilities: { ...prior.capabilities, "edit-format": "supported" },
        editFormat: deps.format,
        editBench: deps.bench,
      }
    : {
        vendor: deps.target.vendor,
        track: deps.target.track,
        model: deps.target.model,
        capabilities: { "edit-format": "supported" },
        version: deps.bench.version,
        checkedAt: new Date(now).toISOString().slice(0, 10),
        validDays: PROBE_VALID_DAYS,
        editFormat: deps.format,
        editBench: deps.bench,
        evidenceSource: "probe",
        note: "edit-bench 双格式对照实测登记；其余能力未探、保持 unknown",
      };
  // 只有合并进带 tool 结论的既有条目时才落缓存/覆盖层；无既有
  // 定级时成绩只留在独立缓存，返回的最小条目不进任何定级面，
  // 不许毒化下一次 ensure 的形态判定。
  if (prior) {
    if (official) {
      deps.registry.registerOverlay(entry);
    } else {
      endpointCache.set(key, {
        entry,
        expiresAt: now + PROBE_VALID_DAYS * 24 * 60 * 60 * 1000,
      });
    }
  }
  return entry;
}

/**
 * 确保型号能力证据可用：新鲜先验直用，缺失/过期/unknown 触发
 * 重探并落账。同型号同端点并发去重；失败冷却 15 分钟。
 */
export function ensureCapabilityEvidence(
  deps: EnsureCapabilityDeps,
): Promise<EnsureCapabilityResult> {
  const key = probeKey(deps.target, deps.baseUrl, deps.apiKey,
    deps.baseUrl.replace(/\/+$/, "") === deps.adapter.officialBaseUrl.replace(/\/+$/, ""));
  const existing = inFlight.get(key);
  if (existing && !deps.force) return existing;
  const promise = runEnsure(deps).finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}
