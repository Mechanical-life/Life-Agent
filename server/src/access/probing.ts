// 探测层（第一层＝registry-data.ts 静态表）：
// 第 0 层 模板检查（T-31 F4 新增）：/api/show 的 template 字段先过
//   template-check.ts 的结构判定——能力自省数组回答「运行时认为
//   支持什么」，模板形态回答「按什么形态喂入」，后者缺位正是
//   codegemma:2b 被误判能聊天的根因。
// 第二层 配置时探活：Ollama /api/show 把「运行时能力自省」填成注册表覆盖
//   层；云厂商以 /models 探达（有 key 才探）。
// 第三层 运行时回读校验：以适配器观测（reasoning 是否出现、工具参数是否
//   可解析）与注册表声明对表，不符只产生**降级方向**的修正建议并入账，
//   永不自动升级（威胁面 T-2-07）。
import type { CapabilityRegistry, CapabilityState, CorrectionSuggestion } from "./capabilities.js";
import { parseModelMetadata, type ModelMetadata } from "./capability-runtime.js";
import { classifyChatTemplate, templateHasFimMarkers } from "./template-check.js";
import type { UnifiedRequest, UnifiedResult } from "./types.js";

export interface ProbeResult {
  vendor: string;
  ok: boolean;
  detail: string;
  models: string[];
  time: number;
  /** /models 元数据吸收面（T-230 U1）：逐型号明示字段，不推断。 */
  modelMetadata?: ModelMetadata[];
}

/** /api/show → 上下文窗口（T-230 U1 补 A-5）：model_info 的
 * *.context_length 明示值；parameters 里 num_ctx 是运行参数不是
 * 模型窗口，不吸收。读不到回 undefined（未知不猜）。 */
export function ollamaShowContextWindow(show: unknown): number | undefined {
  const root = (show ?? {}) as Record<string, unknown>;
  const info =
    root.model_info && typeof root.model_info === "object"
      ? (root.model_info as Record<string, unknown>)
      : undefined;
  if (!info) return undefined;
  for (const [key, value] of Object.entries(info)) {
    if (
      key.endsWith(".context_length") &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0
    ) {
      return Math.floor(value);
    }
  }
  return undefined;
}

const STATE_RANK: Record<CapabilityState, number> = {
  supported: 3,
  partial: 2,
  unsupported: 1,
  unknown: 0,
};

/** /api/show 回执 → 能力覆盖（纯函数，契约用例锁定）。 */
export function ollamaShowToCapabilities(show: unknown): Record<string, CapabilityState> {
  const root = (show ?? {}) as Record<string, unknown>;
  const caps = Array.isArray(root.capabilities) ? (root.capabilities as string[]) : [];
  const has = (name: string) => caps.includes(name);
  // 第 0 层（T-31 F4）：模板形态先于能力自省定调。钉死规则——
  // fim-only 的模型 tool-calling 不得登记 supported，无论 /api/show
  // 的 capabilities 怎么报（codegemma:2b 教训的强制口径）。
  const template = typeof root.template === "string" ? root.template : undefined;
  const templateClass = classifyChatTemplate(template);
  const chatTemplate: CapabilityState =
    templateClass === "structured"
      ? "supported"
      : templateClass === "fim-only"
        ? "unsupported"
        : "unknown";
  const fimCompletion: CapabilityState =
    templateClass === "unknown"
      ? "unknown"
      : templateHasFimMarkers(template)
        ? templateClass === "fim-only"
          ? "supported"
          : "partial"
        : "unsupported";
  return {
    "tool-calling":
      templateClass === "fim-only"
        ? "unsupported"
        : has("tools")
          ? "supported"
          : "unsupported",
    "image-input": has("vision") ? "supported" : "unsupported",
    thinking: has("thinking") ? "supported" : "unsupported",
    streaming: "supported",
    "chat-template": chatTemplate,
    "fim-completion": fimCompletion,
  };
}

/**
 * Ollama 探活：/api/tags 列型号 → 逐型号 /api/show 填覆盖层。
 * 探活走 GET/小 POST，与聊天出网的 HttpTransport（POST 形态）分开，
 * 直接用 fetch——探活是配置期动作，不占网关出网面。
 */
export async function probeOllama(
  baseUrl: string,
  registry: CapabilityRegistry,
  timeoutMs: number = 5000,
): Promise<ProbeResult> {
  return probeOllamaViaFetch(baseUrl, registry, timeoutMs);
}

function saneProbeTimeoutMs(raw: number): number {
  return Number.isFinite(raw) && raw > 0 ? Math.min(60_000, Math.max(100, Math.floor(raw))) : 5_000;
}

async function probeOllamaViaFetch(
  baseUrl: string,
  registry: CapabilityRegistry,
  timeoutMs: number,
): Promise<ProbeResult> {
  const time = Date.now();
  // loopcont27: 尾随斜杠双拼、非法超时直达 AbortSignal 同 connect 收口。
  const base = baseUrl.trim().replace(/\/+$/, "");
  timeoutMs = saneProbeTimeoutMs(timeoutMs);
  try {
    const tagsResponse = await fetch(`${base}/api/tags`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!tagsResponse.ok) {
      return { vendor: "ollama", ok: false, detail: `tags HTTP ${tagsResponse.status}`, models: [], time };
    }
    const tags = (await tagsResponse.json()) as { models?: { name?: string }[] };
    // loopcont27: 去重+上限——此前清单多长就逐个串行 /api/show 多久，
    // 异常端点回万级型号可把配置期探活挂到天荒地老。
    const models = [
      ...new Set(
        (Array.isArray(tags.models) ? tags.models : [])
          .map((m) => (typeof m?.name === "string" ? m.name.trim() : ""))
          .filter(Boolean),
      ),
    ].slice(0, 200);
    for (const model of models) {
      const showResponse = await fetch(`${base}/api/show`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!showResponse.ok) continue;
      const show = (await showResponse.json()) as unknown;
      const contextWindowTokens = ollamaShowContextWindow(show);
      registry.registerOverlay({
        vendor: "ollama",
        track: "local",
        model,
        capabilities: {
          ...ollamaShowToCapabilities(show),
          "context-window": contextWindowTokens !== undefined ? "supported" : "unknown",
          "tokenizer-class": "unknown",
        },
        ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
        tokenizerClass: "unknown",
        evidenceSource: "ollama-show",
        version: "probe:/api/show",
        checkedAt: new Date(time).toISOString().slice(0, 10),
        validDays: 7,
        note: "探活层填充（第二层），覆盖静态兜底条目",
      });
    }
    return { vendor: "ollama", ok: true, detail: `probed ${models.length} models`, models, time };
  } catch (error) {
    return {
      vendor: "ollama",
      ok: false,
      detail: "probe failed: endpoint unreachable",
      models: [],
      time,
    };
  }
}

/** 云厂商探达：GET /models（有 key 才探；无 key 回 skipped 而非失败）。 */
export async function probeCloudVendor(
  vendor: string,
  baseUrl: string,
  modelsPath: string,
  apiKey: string | undefined,
  timeoutMs: number = 5000,
): Promise<ProbeResult> {
  const time = Date.now();
  if (!apiKey?.trim()) {
    return { vendor, ok: false, detail: "skipped: no credential in env", models: [], time };
  }
  try {
    const base = baseUrl.trim().replace(/\/+$/, "");
    const path = modelsPath.startsWith("/") ? modelsPath : `/${modelsPath}`;
    const response = await fetch(`${base}${path}`, {
      headers: { authorization: `Bearer ${apiKey.trim()}` },
      signal: AbortSignal.timeout(saneProbeTimeoutMs(timeoutMs)),
    });
    if (!response.ok) {
      return { vendor, ok: false, detail: `models HTTP ${response.status}`, models: [], time };
    }
    const json = (await response.json()) as { data?: unknown[] };
    const seen = new Set<string>();
    const modelMetadata: ModelMetadata[] = [];
    for (const record of Array.isArray(json.data) ? json.data : []) {
      const meta = parseModelMetadata(record);
      if (!meta || seen.has(meta.id)) continue;
      seen.add(meta.id);
      modelMetadata.push(meta);
      if (modelMetadata.length >= 1000) break;
    }
    const models = modelMetadata.map((meta) => meta.id);
    return {
      vendor,
      ok: true,
      detail: `reachable, ${models.length} models listed`,
      models,
      time,
      modelMetadata,
    };
  } catch (error) {
    return {
      vendor,
      ok: false,
      detail: "probe failed: endpoint unreachable",
      models: [],
      time,
    };
  }
}

/**
 * 运行时回读校验（第三层）：观测与注册表不符时产出修正建议。
 * 只降不升：建议状态必须严格低于当前生效状态（含已生效修正
 * 叠加后的状态）才成立；unknown 不再产出建议（已是 fail-closed
 * 地板）。建议登记注册表去重计数（R9）：单次只入账、count>=2
 * 才在 lookup 生效；返回的建议带 count/applied 回填，调用方
 * 事件载荷据此标明「建议」还是「已生效」，不许把未生效的
 * 建议读成已降级。
 *
 * 端点作用域（U4 双家复核采纳，与 U1 探针覆盖层隔离同族）：
 * 注册表是全租户共享面，非官方端点（BYOK/中转）的观测只产出
 * 建议供事件留痕、不登记进共享注册表（record=false），防一家
 * 中转的行为污染所有人的能力判定。官方端点观测才登记。
 */
export function verifyRuntime(
  registry: CapabilityRegistry,
  input: {
    vendor: string;
    track: string;
    model: string;
    request: UnifiedRequest;
    result: UnifiedResult;
    /** 是否登记进共享注册表；非官方端点传 false（只留痕）。 */
    record?: boolean;
  },
  now: number = Date.now(),
): CorrectionSuggestion[] {
  const { vendor, track, model, request, result } = input;
  const suggestions: CorrectionSuggestion[] = [];
  const consider = (
    capability: CorrectionSuggestion["capability"],
    observed: string,
    suggested: CapabilityState,
  ) => {
    const verdict = registry.lookup(vendor, track, model, capability, now);
    if (STATE_RANK[verdict.state] > STATE_RANK[suggested]) {
      suggestions.push({
        vendor,
        track,
        model,
        capability,
        // registered 记登记真值：verdict 已被修正叠加时取其来源
        // 标记里的登记值，不把叠加后状态冒充登记值。
        registered: verdict.viaCorrection?.registered ?? verdict.state,
        observed,
        suggested,
        time: now,
      });
    }
  };
  const kinds = new Set(result.observations.map((o) => o.kind));
  // 工具参数不可解析而注册表称 tool-calling supported → 建议降为 partial
  if (kinds.has("tool-args-unparseable")) {
    consider("tool-calling", "tool arguments unparseable in live response", "partial");
  }
  // 要求了 thinking 却无 reasoning 回执 → thinking 降为 partial
  if (request.thinking && kinds.has("reasoning-absent") && !kinds.has("reasoning-present")) {
    consider("thinking", "reasoning_content absent despite thinking requested", "partial");
  }
  for (const suggestion of suggestions) {
    if (input.record === false) {
      suggestion.count = 0;
      suggestion.applied = false;
      continue;
    }
    const outcome = registry.addCorrection(suggestion);
    suggestion.count = outcome.count;
    suggestion.lastAt = outcome.lastAt;
    suggestion.applied = outcome.applied;
    // suggested 以注册表保留的历次最低为准（事件载荷与生效值同源）。
    suggestion.suggested = outcome.suggested;
  }
  return suggestions;
}
