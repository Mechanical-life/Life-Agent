// OpenAI 兼容轨适配基座：DeepSeek/Qwen-Chat/Kimi/GLM/OpenRouter 五家共用
// 线协议骨架，差异以配置钩子收敛（协议坑屏蔽，R6 §⑤-5）：
// - DeepSeek：thinking 回送必须带 reasoning_content；strict 走 /beta 且
//   schema 须全字段 required + additionalProperties:false（本文件整形）。
// - 参数/回执形状按 OpenAI Chat Completions。
import {
  AccessError,
  transportInit,
  type AdapterCallContext,
  type HttpTransport,
  type UnifiedChunk,
  type UnifiedMessage,
  type UnifiedRequest,
  type UnifiedResult,
  type UnifiedToolCall,
  type UnifiedToolDef,
  type VendorAdapter,
} from "./types.js";
import {
  collectRequestToolNames,
  createWireNameSession,
  decodeWireToolName,
  encodeWireToolName,
  type WireNameSession,
} from "./wire-names.js";
import { repairToolArgs39 } from "./tool-args-repair.js"; /* loopcont39 */
import {
  applyOpenRouterModelVariant,
  buildOpenRouterProviderField,
  type OpenRouterModelVariant,
  type OpenRouterRoutingOptions,
  type OpenRouterServiceTier,
} from "./openrouter.js";
import {
  MODEL_VIEWABLE_IMAGE_MEDIA_TYPES,
  attachedImageNote,
  parseDataImageRef,
  unviewableImageNote,
} from "./image-refs.js";
import { sanitizeSchema } from "./compat.js";

export interface OpenAiCompatibleConfig {
  vendor: string;
  track: string;
  /** 官方端点（默认 base，允许清单与 launcher 校验共用）。 */
  baseUrl: string;
  chatPath?: string;
  /** strict 工具走的备用 base（如 DeepSeek /beta）。 */
  strictBaseUrl?: string;
  /** 助手消息回送时带 reasoning_content（DeepSeek thinking 轨必需）。 */
  echoReasoningContent?: boolean;
  /**
   * 思考参数方言（T-230 U4 第二段）：思考开关/档位的线形按方言
   * 分发，不再只认 vendor 名——deepseek＝thinking.type 开关、
   * qwen＝enable_thinking 布尔、effort＝reasoning_effort 三档、
   * none＝不发任何思考字段。缺席时按 vendor 名回落（deepseek→
   * deepseek、qwen→qwen、其余→effort），存量行为逐字不变。
   * 本钩子只落代码 config 层：实例层（ProviderInstance）尚无此
   * 字段、校验白名单会剥未知字段，目录型非原生厂商亦无适配器
   * 装配点——用户级配置是更大一包，未通，勿误报。
   */
  thinkingDialect?: "deepseek" | "qwen" | "effort" | "none" | "thinking-type"; /* loopcont38 kimi/glm */
  /** 额外请求头（如 OpenRouter 的归因头），不含 Authorization。 */
  extraHeaders?: Record<string, string>;
  /**
   * 流式时不下发 stream_options（Cohere 兼容 API 不支持该字段，
   * 带上会被拒）：该家的流式回执因此没有 usage，计费面如实缺失，
   * 不许伪造。
   */
  omitStreamOptions?: boolean;
  /**
   * Body 覆写（T-29 B6，源 Aru 请求档案「自定义请求：Headers/Body
   * 覆写」）：顶层键合并进出网 body——供应商私有参数（如各家的
   * 扩展字段）经此注入，不必为每个参数开一个框架字段。受保护键
   * （见 EXTRA_BODY_PROTECTED_KEYS）拒覆写：applyExtraBody 响亮
   * 抛错，不静默吞、不许顶掉协议不变量。
   */
  extraBody?: Record<string, unknown>;
  /**
   * OpenRouter 专属成形面（批二十 MF-12；仅 vendor=openrouter 生效，
   * 其余厂商忽略）：provider 路由选项全表，字段/校验/互斥纪律见
   * openrouter.ts——成形点唯一在本文件的 buildWireBody，不许调用方
   * 改走 extraBody 拼 provider 对象。
   */
  openRouterRouting?: OpenRouterRoutingOptions;
  /** OpenRouter service_tier 顶层参数（官方枚举，见 openrouter.ts）。 */
  openRouterServiceTier?: OpenRouterServiceTier;
  /** OpenRouter 模型变体后缀（:nitro/:floor，slug 级成形）。 */
  openRouterModelVariant?: OpenRouterModelVariant;
}

/** Body 覆写的受保护键：覆写这些会顶掉协议不变量（发给谁/发什么/流式与工具面）。 */
export const EXTRA_BODY_PROTECTED_KEYS: ReadonlySet<string> = new Set([
  "model",
  "messages",
  "stream",
  "stream_options",
  "tools",
  "tool_choice",
]);

/**
 * 把 extraBody 顶层合并进 body（纯函数，返回新对象）：键冲突时
 * extraBody 赢（这正是「覆写」的语义），但受保护键出现即抛
 * AccessError——配置错误要在出网前响亮失败，不许带病上路。
 */
export function applyExtraBody(
  body: Record<string, unknown>,
  extraBody: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!extraBody) return body;
  for (const key of Object.keys(extraBody)) {
    if (EXTRA_BODY_PROTECTED_KEYS.has(key)) {
      throw new AccessError(
        "extra-body-protected-key",
        `extraBody may not override protected key "${key}" (protocol invariants are not overridable)`,
        { retryable: false },
      );
    }
  }
  return { ...body, ...extraBody };
}

/** 统一消息 → OpenAI 线协议消息（纯函数，契约用例锁定）。 */
export function toWireMessages(
  request: UnifiedRequest,
  config: Pick<OpenAiCompatibleConfig, "echoReasoningContent"> &
    Partial<Pick<OpenAiCompatibleConfig, "vendor" | "track">>,
  session?: WireNameSession,
): Record<string, unknown>[] {
  return request.messages.map((message) => toWireMessage(message, config, session));
}

function toWireMessage(
  message: UnifiedMessage,
  config: Pick<OpenAiCompatibleConfig, "echoReasoningContent"> &
    Partial<Pick<OpenAiCompatibleConfig, "vendor" | "track">>,
  session?: WireNameSession,
): Record<string, unknown> {
  const wire: Record<string, unknown> = { role: message.role, content: message.content };
  if (message.toolCalls?.length) {
    wire.tool_calls = message.toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      // 历史回送的调用名同样要净化（F9）：云端对整条请求校验名字字符集。
      function: {
        name: session ? session.encode(call.name) : encodeWireToolName(call.name),
        arguments: JSON.stringify(call.arguments),
      },
    }));
  }
  if (message.toolCallId) wire.tool_call_id = message.toolCallId;
  // DeepSeek 协议坑：thinking 模式下回送历史必须带回 reasoning_content，漏传 400。
  // 来源门（T-230 U3，C-8）：只回送本轨自产的 reasoning——run 内
  // 跨轨 failover 时他轨思考摘要（如 Anthropic 的）不得冒充本轨
  // reasoning_content 发出。来源缺席（存量历史/入站客户端自带）
  // 按旧口径放行；本轨身份未知（旧调用方只传开关）同样放行。
  if (
    config.echoReasoningContent &&
    message.reasoningContent !== undefined &&
    (message.reasoningSource === undefined ||
      config.vendor === undefined ||
      config.track === undefined ||
      message.reasoningSource === `${config.vendor}/${config.track}`)
  ) {
    wire.reasoning_content = message.reasoningContent;
  }
  if (message.role === "tool" && (message.contentBlocks?.length || message.imageRefs?.length)) {
    // U4 tool 结果图收紧为能力门控的线形面：适配器不查能力表，
    // 靠网关解析缝决定块是否已转 data URL——只有已解析块（data
    // URL 可视格式/http(s) URL）才发 image_url 分片，未解析引用
    // （att-* 等）发注记文本（正文已有 ref 注记行则不重复拼），
    // 绝不裸发引用。此前 tool 带 imageRefs 会裸发 image_url，
    // 本段收紧。isError 本轨无线位，靠正文前缀保留。
    const imageParts: Record<string, unknown>[] = [];
    const notes: string[] = [];
    const refs = [
      ...(message.contentBlocks ?? [])
        .filter((block) => block.type === "image-ref")
        .map((block) => (block as { ref: string }).ref),
      ...(message.imageRefs ?? []),
    ];
    for (const ref of refs) {
      const dataImage = parseDataImageRef(ref);
      if (/^https?:\/\//.test(ref) || (dataImage && MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(dataImage.mediaType))) {
        imageParts.push({ type: "image_url", image_url: { url: ref } });
      } else if (dataImage) {
        notes.push(unviewableImageNote(dataImage.mediaType));
      } else if (!message.content.includes(ref)) {
        notes.push(attachedImageNote(ref));
      }
    }
    const text = notes.length ? `${message.content}\n${notes.join("\n")}` : message.content;
    wire.content = imageParts.length ? [{ type: "text", text }, ...imageParts] : text;
    return wire;
  }
  if (message.imageRefs?.length) {
    // 图片输入模式（T-29 B7）：mention-only 只告知不发图——引用以
    // 文本注记随正文出现（data URL 只报格式不带正文，1.6.3）；
    // 其余模式（inline/both/vision-first 变换后仍带引用的情形）
    // 走 image_url 分片，但 data URL 且格式不可视（avif 等）的
    // 引用降级为注记明说看不到——发过去只会被上游 400 整轮
    // 失败（1.6.3 一致兜底，与 Anthropic 轨同口径）。
    if (message.imageInputMode === "mention-only") {
      wire.content =
        message.content +
        message.imageRefs.map((ref) => `\n${attachedImageNote(ref)}`).join("");
    } else {
      const imageParts: Record<string, unknown>[] = [];
      const notes: string[] = [];
      for (const ref of message.imageRefs) {
        const dataImage = parseDataImageRef(ref);
        if (dataImage && !MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(dataImage.mediaType)) {
          notes.push(unviewableImageNote(dataImage.mediaType));
        } else {
          imageParts.push({ type: "image_url", image_url: { url: ref } });
        }
      }
      wire.content = [
        {
          type: "text",
          text: notes.length ? `${message.content}\n${notes.join("\n")}` : message.content,
        },
        ...imageParts,
      ];
    }
  }
  return wire;
}

/**
 * strict schema 整形（DeepSeek /beta 口径）：递归地把每个对象 schema 的
 * 全部属性置为 required 并钉 additionalProperties:false。纯函数、不改原对象；
 * 非对象 schema 原样返回（契约用例断言字段集合不丢）。
 */
export function toStrictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toStrictSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    out[key] = toStrictSchema(value);
  }
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    const properties = out.properties as Record<string, unknown>;
    out.required = Object.keys(properties);
    out.additionalProperties = false;
  }
  return out;
}

export function toWireTools(
  tools: UnifiedToolDef[] | undefined,
  strict: boolean,
  session?: WireNameSession,
): Record<string, unknown>[] | undefined {
  if (!tools?.length) return undefined;
  return tools.map((tool) => ({
    type: "function",
    function: {
      // 工具名出网净化（F9）：点号命名空间名映射为合法线名。
      name: session ? session.encode(tool.name) : encodeWireToolName(tool.name),
      ...(tool.description ? { description: tool.description } : {}),
      // loopcont36: schema 方言修复接出网——坏工具只降自身，不毒全轮。
      parameters: sanitizeSchema(tool.parameters, strict ? "openai-strict" : "generic").schema,
      ...(strict ? { strict: true } : {}),
    },
  }));
}

interface WireToolCall {
  id?: string;
  function?: { name?: string; arguments?: string | Record<string, unknown> };
}

/** loopcont36: content 数组形（[{type:text,text}]）与字符串形同认。 */
export function wireContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((p) => {
      if (typeof p === "string") return p;
      if (p && typeof p === "object") {
        const r = p as Record<string, unknown>;
        if (typeof r.text === "string") return r.text;
        if (typeof r.content === "string") return r.content;
      }
      return "";
    }).join("");
  }
  return "";
}

function parseToolCall(
  raw: WireToolCall,
  observations: UnifiedResult["observations"],
  session?: WireNameSession,
): UnifiedToolCall {
  let args: Record<string, unknown> = {};
  const rawArgs = raw.function?.arguments;
  if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    args = rawArgs as Record<string, unknown>; /* loopcont36 object-form args */
  } else if (typeof rawArgs === "string" && rawArgs.trim()) {
    const fixed39 = repairToolArgs39(rawArgs); /* loopcont39 */
    if (fixed39) {
      args = fixed39.args;
      if (fixed39.repaired) observations.push({ kind: "tool-args-normalized", detail: "arguments repaired (extraction/structure)" });
    } else {
      observations.push({ kind: "tool-args-unparseable", detail: "arguments JSON parse failed" });
    }
  }
  const wireName = raw.function?.name ?? "";
  return {
    id: raw.id ?? "",
    // 回程还原（F9）：线名 → 框架内部名，精确配对不串名。
    name: wireName ? (session ? session.decode(wireName) : decodeWireToolName(wireName)) : "",
    arguments: args,
  };
}

/** OpenAI 兼容回执 → 统一结果（纯函数，契约用例以录制回放夹具锁定）。
 * reasoningSource＝本轨 "vendor/track"（U3 来源标记），适配器传入。 */
export function parseWireCompletion(
  json: unknown,
  session?: WireNameSession,
  reasoningSource?: string,
): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = (choices[0] ?? {}) as Record<string, unknown>;
  const message = (first.message ?? {}) as Record<string, unknown>;
  const observations: UnifiedResult["observations"] = [];
  const toolCalls = Array.isArray(message.tool_calls)
    ? (message.tool_calls as WireToolCall[]).map((raw) => parseToolCall(raw, observations, session))
    : [];
  const reasoning = typeof message.reasoning_content === "string" ? message.reasoning_content
    : typeof message.reasoning === "string" ? message.reasoning : undefined; /* loopcont36 */
  observations.push({ kind: reasoning ? "reasoning-present" : "reasoning-absent" });
  const result: UnifiedResult = {
    text: wireContentText(message.content),
    toolCalls,
    finishReason: typeof first.finish_reason === "string" ? first.finish_reason : "unknown",
    rawUsage: root.usage ?? null,
    citations: [],
    observations,
  };
  if (reasoning !== undefined) {
    result.reasoningContent = reasoning;
    if (reasoningSource) result.reasoningSource = reasoningSource;
  }
  if (typeof root.id === "string") result.responseId = root.id;
  return result;
}

export function buildWireBody(
  model: string,
  request: UnifiedRequest,
  config: OpenAiCompatibleConfig,
  stream: boolean,
  session?: WireNameSession,
): Record<string, unknown> {
  /* loopcont38 strict auto-set: OpenAI + DeepSeek(/beta) get strict
     tool schemas by default; explicit request.strictTools wins. */
  const strict = request.strictTools ?? (config.vendor === "openai" || config.vendor === "deepseek");
  // 工具名净化会话（F9）：缺省按本请求名集现建，适配器两路调用时
  // 显式传入同一会话，保证出网编码与回程解码严格同表。
  const names = session ?? createWireNameSession(collectRequestToolNames(request));
  // OpenRouter 变体后缀是 slug 级成形（批二十 MF-12）：在组装 body
  // 前落到 model 上，与 sort/order 叠加的冲突在 openrouter.ts 内
  // 响亮抛错；变体与 routing.sort/order 同配＝许愿打架，此处先行拦截。
  let wireModel = model;
  if (config.vendor === "openrouter" && config.openRouterModelVariant !== undefined) {
    if (config.openRouterRouting?.sort !== undefined || config.openRouterRouting?.order !== undefined) {
      throw new AccessError(
        "openrouter-routing-invalid",
        `openrouter routing: model variant ":${config.openRouterModelVariant}" is a superset of sort and cannot be combined with "sort"/"order"`,
        { retryable: false },
      );
    }
    wireModel = applyOpenRouterModelVariant(model, config.openRouterModelVariant);
  }
  const body: Record<string, unknown> = {
    model: wireModel,
    messages: toWireMessages(request, config, names),
    stream,
  };
  // OpenRouter 专属成形（批二十 MF-12）：provider 对象＋service_tier
  // 只此一处下发；未表态不下发任何字段（官方缺省即我方缺省）。
  if (config.vendor === "openrouter") {
    const provider = buildOpenRouterProviderField(config.openRouterRouting);
    if (provider) body.provider = provider;
    if (config.openRouterServiceTier !== undefined) body.service_tier = config.openRouterServiceTier;
  }
  const tools = toWireTools(request.tools, strict, names);
  if (tools) body.tools = tools;
  if (request.parallelToolCalls === false && tools) body.parallel_tool_calls = false; /* loopcont36 */
  if (request.responseFormat === "json" && config.vendor !== "cohere") {
    body.response_format = { type: "json_object" }; /* loopcont38 JSON mode */
  }
  if (request.toolChoice) {
    body.tool_choice =
      typeof request.toolChoice === "string"
        ? request.toolChoice
        : { type: "function", function: { name: names.encode(request.toolChoice.name) } };
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.topP !== undefined) body.top_p = request.topP;
  if (request.maxOutputTokens !== undefined) body.max_tokens = request.maxOutputTokens;
  // 思考预算档位（T-29 B5）：reasoningEffort 出现时以它为准——
  // DeepSeek 只有开关（thinking.type）、Qwen 只有布尔
  // （enable_thinking），档位在这两家收敛为开/关；其余兼容家
  // （Kimi/GLM/OpenRouter 等）吃 OpenAI 式 reasoning_effort；
  // limits1: max 映射 xhigh（OpenAI 现行最高档，名实一致）——
  // 不支持 xhigh 的供应商在执行层诚实回落 high 并标注
  // effort-fallback 观测，不静默同档。off 不下发该参数。
  // 方言解析（T-230 U4 第二段）：config.thinkingDialect 显式优先，
  // 缺席按 vendor 名回落——存量轨行为逐字不变；none 不发任何
  // 思考字段（effort 与 thinking 布尔两路都不发）。
  const thinkingDialect =
    config.thinkingDialect ??
    (config.vendor === "deepseek" ? "deepseek" : config.vendor === "qwen" ? "qwen"
      : config.vendor === "kimi" || config.vendor === "glm" ? "thinking-type" : "effort"); /* loopcont38 */
  if (request.reasoningEffort !== undefined) {
    const effort = request.reasoningEffort;
    if (thinkingDialect === "deepseek" || thinkingDialect === "thinking-type") {
      body.thinking = { type: effort === "off" ? "disabled" : "enabled" };
    } else if (thinkingDialect === "qwen") {
      body.enable_thinking = effort !== "off";
    } else if (thinkingDialect === "effort" && effort !== "off") {
      body.reasoning_effort = effort === "light" ? "low" : effort === "medium" ? "medium" : effort === "max" ? "xhigh" : "high";
    }
  } else if (request.thinking !== undefined && (thinkingDialect === "deepseek" || thinkingDialect === "thinking-type")) {
    body.thinking = { type: request.thinking ? "enabled" : "disabled" };
  }
  // Qwen 混合思考开关（DashScope 兼容模式参数名 enable_thinking）：
  // 注册表声明 thinking 支持，不接线即静默失效，故与 DeepSeek 同级处理。
  if (request.reasoningEffort === undefined && request.thinking !== undefined && thinkingDialect === "qwen") {
    body.enable_thinking = request.thinking;
  }
  // Body 覆写最后合并（T-29 B6）：框架已整形的字段都在 body 里，
  // 覆写只许碰受保护集之外的键（applyExtraBody 内校验）。
  return applyExtraBody(body, config.extraBody);
}


/** Responses-only 自定义端点（Jarvis 类）：Chat 面 404 unsupported_endpoint 时切 /responses。 */
export function isResponsesOnlyError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? "");
  return /unsupported_endpoint/i.test(text) || /only supports the Responses API/i.test(text) || /wire_api\s*=\s*["']responses["']/i.test(text);
}
const responsesOnlyEndpoints = new Set<string>();

/** limits1: 供应商拒 xhigh（max 档）的错误形状——回落 high 的触发判据。 */
export function isEffortXhighUnsupportedError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? "");
  return /xhigh/i.test(text)
    || (/reasoning[._ ]?effort/i.test(text)
      && /(invalid|unsupported|not supported|unknown|must be|allowed|enum|one of)/i.test(text));
}
const EFFORT_FALLBACK_DETAIL = "max effort (xhigh) unsupported by this provider; retried at high";
function annotateEffortFallback(result: UnifiedResult): UnifiedResult {
  result.observations.push({ kind: "effort-fallback", detail: EFFORT_FALLBACK_DETAIL });
  return result;
}

export function buildResponsesWireBody(
  model: string,
  request: UnifiedRequest,
  config: OpenAiCompatibleConfig,
  session?: WireNameSession,
): Record<string, unknown> {
  const names = session ?? createWireNameSession(collectRequestToolNames(request));
  const strict = request.strictTools ?? (config.vendor === "openai" || config.vendor === "deepseek"); /* loopcont38 */
  const input: Record<string, unknown>[] = [];
  for (const message of request.messages) {
    if (message.role === "tool") {
      input.push({ type: "function_call_output", call_id: message.toolCallId ?? "", output: message.content });
      continue;
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      if (message.content) input.push({ role: "assistant", content: message.content });
      for (const call of message.toolCalls) {
        input.push({ type: "function_call", call_id: call.id, name: names.encode(call.name), arguments: JSON.stringify(call.arguments) });
      }
      continue;
    }
    if (message.imageRefs?.length && message.imageInputMode !== "mention-only") {
      const parts: Record<string, unknown>[] = [{ type: "input_text", text: message.content }];
      for (const ref of message.imageRefs) {
        const dataImage = parseDataImageRef(ref);
        if (!dataImage || MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(dataImage.mediaType)) {
          parts.push({ type: "input_image", image_url: ref });
        } else {
          parts.push({ type: "input_text", text: unviewableImageNote(dataImage.mediaType) });
        }
      }
      input.push({ role: message.role, content: parts });
    } else {
      const notes = message.imageRefs?.length ? message.imageRefs.map((ref) => `\n${attachedImageNote(ref)}`).join("") : "";
      input.push({ role: message.role, content: message.content + notes });
    }
  }
  const body: Record<string, unknown> = { model, input, stream: true };
  if (request.responseFormat === "json") body.text = { format: { type: "json_object" } }; /* loopcont38 */
  if (request.tools?.length) {
    body.tools = request.tools.map((tool) => ({
      type: "function",
      name: names.encode(tool.name),
      ...(tool.description ? { description: tool.description } : {}),
      parameters: strict ? toStrictSchema(tool.parameters) : tool.parameters,
      ...(strict ? { strict: true } : {}),
    }));
  }
  if (request.toolChoice) {
    body.tool_choice = typeof request.toolChoice === "string"
      ? request.toolChoice
      : { type: "function", name: names.encode(request.toolChoice.name) };
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.topP !== undefined) body.top_p = request.topP;
  if (request.maxOutputTokens !== undefined) body.max_output_tokens = request.maxOutputTokens;
  if (request.reasoningEffort && request.reasoningEffort !== "off") {
    body.reasoning = { effort: request.reasoningEffort === "light" ? "low" : request.reasoningEffort === "medium" ? "medium" : request.reasoningEffort === "max" ? "xhigh" : "high" };
  }
  return applyExtraBody(body, config.extraBody);
}

export function parseResponsesWireResult(
  json: unknown,
  session?: WireNameSession,
  reasoningSource?: string,
): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const output = Array.isArray(root.output) ? root.output as Record<string, unknown>[] : [];
  const observations: UnifiedResult["observations"] = [];
  let text = typeof root.output_text === "string" ? root.output_text : "";
  let reasoning = "";
  const toolCalls: UnifiedToolCall[] = [];
  for (const item of output) {
    if (item.type === "reasoning") {
      for (const part of [
        ...(Array.isArray(item.summary) ? item.summary as Record<string, unknown>[] : []),
        ...(Array.isArray(item.content) ? item.content as Record<string, unknown>[] : []),
      ]) if (typeof part.text === "string") reasoning += part.text;
    } else if (item.type === "message" && Array.isArray(item.content)) {
      for (const part of item.content as Record<string, unknown>[]) {
        if ((part.type === "output_text" || part.type === "text") && typeof part.text === "string") text += part.text;
      }
    } else if (item.type === "function_call") {
      let args: Record<string, unknown> = {};
      if (typeof item.arguments === "string" && item.arguments.trim()) {
        const fixed39 = repairToolArgs39(item.arguments); /* loopcont39 */
        if (fixed39) {
          args = fixed39.args;
          if (fixed39.repaired) observations.push({ kind: "tool-args-normalized", detail: "arguments repaired (extraction/structure)" });
        } else observations.push({ kind: "tool-args-unparseable", detail: "arguments JSON parse failed" });
      } else if (item.arguments && typeof item.arguments === "object" && !Array.isArray(item.arguments)) {
        args = item.arguments as Record<string, unknown>;
      }
      const wireName = typeof item.name === "string" ? item.name : "";
      toolCalls.push({
        id: typeof item.call_id === "string" ? item.call_id : typeof item.id === "string" ? item.id : "",
        name: wireName ? (session ? session.decode(wireName) : decodeWireToolName(wireName)) : "",
        arguments: args,
      });
    }
  }
  observations.push({ kind: reasoning ? "reasoning-present" : "reasoning-absent" });
  const result: UnifiedResult = {
    text,
    toolCalls,
    finishReason: typeof root.status === "string" ? root.status : "unknown",
    rawUsage: root.usage ?? null,
    citations: [],
    observations,
  };
  if (reasoning) {
    result.reasoningContent = reasoning;
    if (reasoningSource) result.reasoningSource = reasoningSource;
  }
  if (typeof root.id === "string") result.responseId = root.id;
  return result;
}

async function* streamResponsesWire(
  model: string,
  request: UnifiedRequest,
  config: OpenAiCompatibleConfig,
  ctx: AdapterCallContext,
  transport: HttpTransport,
  base: string,
  headers: Record<string, string>,
  names: WireNameSession,
): AsyncIterable<UnifiedChunk> {
  const itemMeta = new Map<number, { type: string; callId: string; name: string }>();
  const textByIndex = new Map<number, string>();
  const reasoningByIndex = new Map<number, string>();
  const argsByIndex = new Map<number, string>();
  let completed: unknown;
  const indexOf = (event: Record<string, unknown>): number => typeof event.output_index === "number" ? event.output_index : 0;
  for await (const line of transport.postLines(`${base}/responses`, transportInit(headers, buildResponsesWireBody(model, request, config, names), ctx))) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    let event: Record<string, unknown>;
    try { event = JSON.parse(payload) as Record<string, unknown>; } catch { continue; }
    if (event.type === "response.output_item.added" || event.type === "response.output_item.done") {
      const item = (event.item ?? {}) as Record<string, unknown>;
      if (typeof item.type === "string") itemMeta.set(indexOf(event), {
        type: item.type,
        callId: typeof item.call_id === "string" ? item.call_id : typeof item.id === "string" ? item.id : "",
        name: typeof item.name === "string" ? item.name : "",
      });
      // done 项带完整 arguments，覆盖 delta 累积防重复。
      if (event.type === "response.output_item.done" && item.type === "function_call" && typeof item.arguments === "string") {
        argsByIndex.set(indexOf(event), item.arguments);
      }
    } else if (event.type === "response.output_text.delta" && typeof event.delta === "string" && event.delta) {
      const i = indexOf(event);
      textByIndex.set(i, (textByIndex.get(i) ?? "") + event.delta);
      yield { type: "text-delta", text: event.delta };
    } else if ((event.type === "response.reasoning_summary_text.delta" || event.type === "response.reasoning_text.delta") && typeof event.delta === "string" && event.delta) {
      const i = indexOf(event);
      reasoningByIndex.set(i, (reasoningByIndex.get(i) ?? "") + event.delta);
      yield { type: "reasoning-delta", text: event.delta };
    } else if (event.type === "response.function_call_arguments.delta" && typeof event.delta === "string" && event.delta) {
      const i = indexOf(event);
      argsByIndex.set(i, (argsByIndex.get(i) ?? "") + event.delta);
    } else if (event.type === "response.completed") {
      completed = event.response;
    } else if (event.type === "response.failed" || event.type === "response.error" || event.type === "error") {
      const error = (event.response as Record<string, unknown> | undefined)?.error ?? event.error;
      const detail = error && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string"
        ? String((error as Record<string, unknown>).message) : "responses stream failed";
      throw new AccessError("upstream-response-failed", detail, { retryable: false });
    }
  }
  if (completed !== undefined) {
    yield { type: "done", result: parseResponsesWireResult(completed, names, `${config.vendor}/${config.track}`) };
    return;
  }
  const output: Record<string, unknown>[] = [];
  for (const i of [...itemMeta.keys()].sort((a, b) => a - b)) {
    const meta = itemMeta.get(i)!;
    if (meta.type === "reasoning") output.push({ type: "reasoning", summary: [{ type: "summary_text", text: reasoningByIndex.get(i) ?? "" }] });
    else if (meta.type === "message") output.push({ type: "message", content: [{ type: "output_text", text: textByIndex.get(i) ?? "" }] });
    else if (meta.type === "function_call") output.push({ type: "function_call", call_id: meta.callId, name: meta.name, arguments: argsByIndex.get(i) ?? "" });
  }
  if (!output.length) {
    const text = [...textByIndex.values()].join("");
    const reasoning = [...reasoningByIndex.values()].join("");
    if (reasoning) output.push({ type: "reasoning", summary: [{ type: "summary_text", text: reasoning }] });
    if (text) output.push({ type: "message", content: [{ type: "output_text", text }] });
  }
  yield { type: "done", result: parseResponsesWireResult({ output, status: "completed", usage: null }, names, `${config.vendor}/${config.track}`) };
}

export function createOpenAiCompatibleAdapter(config: OpenAiCompatibleConfig): VendorAdapter {
  const chatPath = config.chatPath ?? "/chat/completions";
  const headers = (ctx: AdapterCallContext): Record<string, string> => ({
    ...(ctx.apiKey ? { authorization: `Bearer ${ctx.apiKey}` } : {}),
    ...(config.extraHeaders ?? {}),
    // 调用级头最后合并（实例级标识如千帆 appid 覆盖静态同名头）。
    ...(ctx.extraHeaders ?? {}),
  });
  // strict 走备用 base（如 DeepSeek /beta）：仅当 base 未被装配层改写时生效
  // （测试/自托管改写 base 后，strict 同样走改写后的 base，不许偷跑官方端点）。
  const effectiveBase = (request: UnifiedRequest, baseUrl: string): string =>
    (request.strictTools ?? (config.vendor === "openai" || config.vendor === "deepseek")) /* loopcont38 */
      && config.strictBaseUrl && baseUrl === config.baseUrl
      ? config.strictBaseUrl
      : baseUrl;

  const streamOnce = async function* (
    model: string,
    request: UnifiedRequest,
    ctx: AdapterCallContext,
    transport: HttpTransport,
    baseUrl: string,
  ): AsyncIterable<UnifiedChunk> {
      const base = effectiveBase(request, baseUrl);
      const names = createWireNameSession(collectRequestToolNames(request));
      const endpointKey = `${base}|${model}`;
      if (config.vendor === "openai-compatible" && responsesOnlyEndpoints.has(endpointKey)) {
        yield* streamResponsesWire(model, request, config, ctx, transport, base, headers(ctx), names);
        return;
      }
      const body = buildWireBody(model, request, config, true, names);
      if (!config.omitStreamOptions) body.stream_options = { include_usage: true };
      let text = "";
      let reasoning = "";
      let finishReason = "unknown";
      let rawUsage: unknown = null;
      let responseId: string | undefined;
      // 工具调用分槽（外部审计 2026-11-11 坐实、与 SA 同构同病的修复）：
      // 旧实现按 delta 的 index 分槽、index 缺失默认 0——Anthropic 经
      // OpenAI 兼容网关的典型形状是**每个调用都从 index 0 重发**，
      // 于是多个调用被并进同一槽：name 被后调覆盖、args 跨调用拼接，
      // 工具结果整体错乱。新口径：
      //   - 有 provider call id → 以 id 为主键分槽（交错重发也各归其位）；
      //   - 无 id → name 的出现即新调用的开始（流式语义里 name 只在
      //     调用首个 delta 出现），永远开新槽，绝不并入既有槽；
      //   - 既无 id 又无 name → 当前打开槽的参数续片；
      //   - args 只在槽内追加，任何情况下不跨槽拼接；
      //   - index 不再参与身份判定（它正是被证伪的信号）。
      // 已知取舍：同一调用先无 id、后有 id 的混杂序列会被分成两槽
      // （前段成为空名/残参槽并在观测里留痕）——宁可分裂留痕，也
      // 不做任何「猜测合并」，猜测合并正是本次要根除的病。
      interface PartialCall {
        id: string;
        name: string;
        args: string;
      }
      const partialSlots: PartialCall[] = [];
      const partialById = new Map<string, PartialCall>();
      const openPartial = (rawId: string | null, rawName: string | null): PartialCall => {
        if (rawId) {
          const hit = partialById.get(rawId);
          if (hit) return hit;
          const slot: PartialCall = { id: rawId, name: "", args: "" };
          partialById.set(rawId, slot);
          partialSlots.push(slot);
          return slot;
        }
        if (rawName) {
          const slot: PartialCall = { id: "", name: "", args: "" };
          partialSlots.push(slot);
          return slot;
        }
        const open = partialSlots[partialSlots.length - 1];
        if (open) return open;
        const slot: PartialCall = { id: "", name: "", args: "" };
        partialSlots.push(slot);
        return slot;
      };
      let yieldedAny = false;
      try {
      for await (const line of transport.postLines(`${base}${chatPath}`, transportInit(headers(ctx), body, ctx))) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice("data:".length).trim();
        if (payload === "[DONE]") break;
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (typeof chunk.id === "string") responseId = chunk.id;
        if (chunk.usage) rawUsage = chunk.usage;
        const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
        const first = (choices[0] ?? {}) as Record<string, unknown>;
        if (typeof first.finish_reason === "string") finishReason = first.finish_reason;
        const delta = (first.delta ?? {}) as Record<string, unknown>;
        const deltaText = wireContentText(delta.content); /* loopcont36 array-form */
        if (deltaText) {
          text += deltaText;
          yieldedAny = true; yield { type: "text-delta", text: deltaText };
        }
        const deltaReasoning = typeof delta.reasoning_content === "string" ? delta.reasoning_content
          : typeof delta.reasoning === "string" ? delta.reasoning : ""; /* loopcont36 */
        if (deltaReasoning) {
          reasoning += deltaReasoning;
          yieldedAny = true; yield { type: "reasoning-delta", text: deltaReasoning };
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const raw of delta.tool_calls as Record<string, unknown>[]) {
            const fn = (raw.function ?? {}) as Record<string, unknown>;
            const rawId = typeof raw.id === "string" && raw.id ? raw.id : null;
            const rawName = typeof fn.name === "string" && fn.name ? fn.name : null;
            const slot = openPartial(rawId, rawName);
            if (rawName) slot.name = rawName;
            if (typeof fn.arguments === "string") slot.args += fn.arguments;
            else if (fn.arguments && typeof fn.arguments === "object" && !Array.isArray(fn.arguments))
              slot.args = JSON.stringify(fn.arguments); /* loopcont36 object-form delta args (cumulative) */
          }
        }
      }
      } catch (error) {
        if (yieldedAny || config.vendor !== "openai-compatible" || !isResponsesOnlyError(error)) throw error;
        responsesOnlyEndpoints.add(endpointKey);
        yield* streamResponsesWire(model, request, config, ctx, transport, base, headers(ctx), names);
        return;
      }
      const observations: UnifiedResult["observations"] = [
        { kind: reasoning ? "reasoning-present" : "reasoning-absent" },
      ];
      const toolCalls: UnifiedToolCall[] = partialSlots.map((slot) => {
        let args: Record<string, unknown> = {};
        if (slot.args.trim()) {
          const fixed39 = repairToolArgs39(slot.args); /* loopcont39 */
          if (fixed39) {
            args = fixed39.args;
            if (fixed39.repaired) observations.push({ kind: "tool-args-normalized", detail: `tool ${slot.name} arguments repaired` });
          } else {
            observations.push({ kind: "tool-args-unparseable", detail: `tool ${slot.name}` });
          }
        }
        // 回程还原（F9）：槽内累积的是线名，收口时统一解码回内部名。
        return { id: slot.id, name: slot.name ? names.decode(slot.name) : "", arguments: args };
      });
      const result: UnifiedResult = {
        text,
        toolCalls,
        finishReason,
        rawUsage,
        citations: [],
        observations,
      };
      if (reasoning) {
        result.reasoningContent = reasoning;
        result.reasoningSource = `${config.vendor}/${config.track}`;
      }
      if (responseId) result.responseId = responseId;
      yield { type: "done", result };
  };

  return {
    vendor: config.vendor,
    track: config.track,
    officialBaseUrl: config.baseUrl,

    async complete(model, request, ctx, transport, baseUrl) {
      const base = effectiveBase(request, baseUrl);
      const names = createWireNameSession(collectRequestToolNames(request));
      const endpointKey = `${base}|${model}`;
      const responsesComplete = async (): Promise<UnifiedResult> => {
        // Responses-only 端点常强制 stream:true，complete 也走流式收口。
        for await (const chunk of streamResponsesWire(model, request, config, ctx, transport, base, headers(ctx), names)) {
          if (chunk.type === "done") return chunk.result;
        }
        throw new AccessError("upstream-response-failed", "responses stream ended without a result", { retryable: false });
      };
      const attemptComplete = async (req: UnifiedRequest): Promise<UnifiedResult> => {
        if (config.vendor === "openai-compatible" && responsesOnlyEndpoints.has(endpointKey)) {
          for await (const chunk of streamResponsesWire(model, req, config, ctx, transport, base, headers(ctx), names)) {
            if (chunk.type === "done") return chunk.result;
          }
          throw new AccessError("upstream-response-failed", "responses stream ended without a result", { retryable: false });
        }
        try {
          const { json } = await transport.postJson(`${base}${chatPath}`, transportInit(headers(ctx), buildWireBody(model, req, config, false, names), ctx));
          return parseWireCompletion(json, names, `${config.vendor}/${config.track}`);
        } catch (error) {
          if (config.vendor !== "openai-compatible" || !isResponsesOnlyError(error)) throw error;
          responsesOnlyEndpoints.add(endpointKey);
          for await (const chunk of streamResponsesWire(model, req, config, ctx, transport, base, headers(ctx), names)) {
            if (chunk.type === "done") return chunk.result;
          }
          throw new AccessError("upstream-response-failed", "responses stream ended without a result", { retryable: false });
        }
      };
      try {
        return await attemptComplete(request);
      } catch (error) {
        // limits1: max→xhigh 被拒时诚实回落 high 重试一次并标注，
        // 不让整轮因档位名实失败，也不静默同档冒充 max。
        if (request.reasoningEffort !== "max" || !isEffortXhighUnsupportedError(error)) throw error;
        return annotateEffortFallback(await attemptComplete({ ...request, reasoningEffort: "high" }));
      }
    },

    async *stream(model, request, ctx, transport, baseUrl) {
      let yielded = false;
      try {
        for await (const chunk of streamOnce(model, request, ctx, transport, baseUrl)) {
          yielded = true;
          yield chunk;
        }
      } catch (error) {
        // limits1: xhigh 被拒且尚未产出任何增量时回落 high 重试
        // 并在 done 结果标注 effort-fallback；已产出则原样抛出
        // （重试会重复上屏）。
        if (yielded || request.reasoningEffort !== "max" || !isEffortXhighUnsupportedError(error)) throw error;
        for await (const chunk of streamOnce(model, { ...request, reasoningEffort: "high" }, ctx, transport, baseUrl)) {
          if (chunk.type === "done") annotateEffortFallback(chunk.result);
          yield chunk;
        }
      }
    },
  };
}

/** 出网前本地校验：Qwen Responses 的 code_interpreter 与 function 互斥等。 */
export function assertNoHostedMutex(request: UnifiedRequest): void {
  if (
    request.hostedTools?.includes("code_interpreter") &&
    (request.tools?.length ?? 0) > 0
  ) {
    throw new AccessError(
      "hosted-tool-mutex",
      "code_interpreter cannot be combined with function tools in one request (Qwen Responses)",
      { retryable: false },
    );
  }
}
