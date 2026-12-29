// Ollama 本地轨适配器（原生 /api/chat）。
// 协议坑屏蔽（R6 §②-1/§②-6）：①工具参数双形态——回执中 arguments 可能是
// 对象或 JSON 字符串，统一归一；②静默截断——运行时默认上下文分配可能远
// 小于模型上限且超长静默截断最老内容，故显式下发 num_ctx 并以估算预检，
// 超限出网前拒绝（fail-closed），不接受静默截断冒充成功。
// ③流式工具调用（T-226 盒测实锤）：tool_calls 只出现在某个非终局块里、
// 终局块的 message 往往是空的——stream() 必须沿途收集最后一份完整
// tool_calls 集并在 done 时并入解析，只看终局块会把模型发起的工具调用
// 整个丢掉（步骤结果变空文本＋零调用，eval_count 却证明模型生成过）。
import { randomUUID } from "node:crypto";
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
  type VendorAdapter,
} from "./types.js";
import {
  estimateRequestTokens as estimateRequestTokensShared,
  estimateTextTokens,
  type TokenizerClass,
} from "./token-estimate.js";
import {
  collectRequestToolNames,
  createWireNameSession,
  decodeWireToolName,
  encodeWireToolName,
  type WireNameSession,
} from "./wire-names.js";
import {
  MODEL_VIEWABLE_IMAGE_MEDIA_TYPES,
  attachedImageNote,
  parseDataImageRef,
  unviewableImageNote,
} from "./image-refs.js";
import { sanitizeSchema } from "./compat.js";
import { repairToolArgs39 } from "./tool-args-repair.js"; /* loopcont40 */

export { OLLAMA_BASE_URL } from "../endpoints.js"; // decouple D1: single source, surface unchanged
import { OLLAMA_BASE_URL } from "../endpoints.js";

/** Token 估算真尺（T-230 U3）：口径真源 access/token-estimate.ts。 */
export function estimateTokens(text: string): number {
  return estimateTextTokens(text);
}

export function estimateRequestTokens(request: UnifiedRequest): number {
  // T-230 U4 第二段起本轨真发图（images 裸 base64）：图片额改回
  // 缺省固定额（token-estimate 同口径），不再传 0 低估。
  return estimateRequestTokensShared(request);
}

export interface OllamaAdapterOptions {
  /** 显式上下文窗口（num_ctx）：配置优先于派生。 */
  numCtx?: number;
  /**
   * 模型能力查询（T-230 U3，A-5 收口）：装配侧注入注册表读面，
   * num_ctx 按所载模型窗口同源派生（/api/show 吸收的
   * context_length 经覆盖层落条目后在此读到）；查不到回落缺省
   * 32768。tokenizerClass 同源供出网预检估算分口径。
   */
  capabilityFor?: (model: string) => {
    contextWindowTokens?: number;
    tokenizerClass?: TokenizerClass;
  };
}

/** num_ctx 派生上下限：下限防极小窗口退化，上限防本地 KV 缓存爆内存。 */
export const OLLAMA_NUM_CTX_MIN = 4096;
export const OLLAMA_NUM_CTX_MAX = 262_144;
export const OLLAMA_NUM_CTX_DEFAULT = 32_768;

export function deriveOllamaNumCtx(
  options: OllamaAdapterOptions,
  model: string,
): number {
  if (options.numCtx !== undefined) return options.numCtx;
  const window = options.capabilityFor?.(model).contextWindowTokens;
  if (window === undefined || !Number.isFinite(window) || window <= 0) {
    return OLLAMA_NUM_CTX_DEFAULT;
  }
  return Math.max(OLLAMA_NUM_CTX_MIN, Math.min(Math.floor(window), OLLAMA_NUM_CTX_MAX));
}

interface OllamaToolCall {
  /** 新版上游回的调用 id（旧版无线位）：有则优先采用（U4 第二段）。 */
  id?: string;
  function?: { name?: string; arguments?: unknown };
}

/** 工具参数双形态归一（纯函数）：对象直用；字符串尝试 JSON 解析。 */
export function normalizeOllamaArguments(
  raw: unknown,
  observations: UnifiedResult["observations"],
): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    observations.push({ kind: "tool-args-normalized", detail: "object form" });
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string" && raw.trim()) {
    /* loopcont40: deterministic repair (fences/single quotes/
       trailing commas) before giving up — approval sees repaired. */
    const fixed40 = repairToolArgs39(raw);
    if (fixed40) {
      observations.push({ kind: "tool-args-normalized",
        detail: fixed40.repaired ? "string form repaired" : "string form" });
      return fixed40.args;
    }
  }
  observations.push({ kind: "tool-args-unparseable", detail: "ollama arguments" });
  return {};
}

/**
 * 图片整形（T-230 U4 第二段 ⑥）：user imageRefs 与已解析的
 * contentBlocks 图片块真发 images（裸 base64，parseDataImageRef
 * 取 payload）。mention-only 只注记不发图；URL/upload/att 等未
 * 解析引用与不可视格式降级注记（正文已有注记行含引用本身时不
 * 重复）。tool 角色图在网关解析缝已按 tool-result-image 能力
 * 门控（本轨未登记该键→网关剥块注记），此处只处理到达本轨的
 * user 图与已解析块；直调时 tool 的已解析 data 块同口径真发。
 */
function shapeOllamaImages(message: UnifiedMessage): { content: string; images?: string[] } {
  const refs = [
    ...new Set([
      ...(message.imageRefs ?? []),
      ...(message.contentBlocks ?? [])
        .filter((block) => block.type === "image-ref")
        .map((block) => (block as { ref: string }).ref),
    ]),
  ];
  if (!refs.length) return { content: message.content };
  const images: string[] = [];
  const notes: string[] = [];
  for (const ref of refs) {
    if (message.imageInputMode === "mention-only") {
      const note = attachedImageNote(ref);
      if (!message.content.includes(ref) && !message.content.includes(note)) notes.push(note);
      continue;
    }
    const dataImage = parseDataImageRef(ref);
    if (dataImage && MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(dataImage.mediaType)) {
      images.push(dataImage.base64);
    } else if (dataImage) {
      notes.push(unviewableImageNote(dataImage.mediaType));
    } else if (!message.content.includes(ref)) {
      notes.push(attachedImageNote(ref));
    }
  }
  const content = notes.length
    ? message.content
      ? `${message.content}\n${notes.join("\n")}`
      : notes.join("\n")
    : message.content;
  return images.length ? { content, images } : { content };
}

export function buildOllamaBody(
  model: string,
  request: UnifiedRequest,
  stream: boolean,
  numCtx: number,
  session?: WireNameSession,
): Record<string, unknown> {
  // 工具名出网净化（U4 第二段 ⑤，照 qwen 轨形）：点号命名空间名
  // 映射为合法线名、合法名原样；无 session 时走独立编解码，
  // 签名向后兼容（旧调用方四参不变）。
  const encode = (name: string): string =>
    session ? session.encode(name) : encodeWireToolName(name);
  // tool 结果按 id→name 表发 tool_name（③）：Ollama 线形无
  // tool_call_id 位，新版认 tool_name；表里命中才发，查不到
  // （孤儿结果/跨轨历史）不编造。
  const nameByCallId = new Map<string, string>();
  for (const message of request.messages) {
    for (const call of message.toolCalls ?? []) {
      if (call.id) nameByCallId.set(call.id, encode(call.name));
    }
  }
  const messages = request.messages.map((message) => {
    const shaped = shapeOllamaImages(message);
    const wire: Record<string, unknown> = { role: message.role, content: shaped.content };
    if (shaped.images) wire.images = shaped.images;
    if (message.toolCalls?.length) {
      wire.tool_calls = message.toolCalls.map((call) => ({
        function: { name: encode(call.name), arguments: call.arguments },
      }));
    }
    if (message.role === "tool" && message.toolCallId) {
      const toolName = nameByCallId.get(message.toolCallId);
      if (toolName) wire.tool_name = toolName;
    }
    // reasoningContent 出站回送（⑦）：wire.thinking，带来源门——
    // 来源缺席（存量历史）或 ollama/local 自产才发，他轨思考
    // 摘要不冒充本轨 thinking（照 openai-compatible 先例）。
    if (
      message.reasoningContent !== undefined &&
      (message.reasoningSource === undefined || message.reasoningSource === "ollama/local")
    ) {
      wire.thinking = message.reasoningContent;
    }
    return wire;
  });
  // toolChoice 提示级强制（①）：Ollama 无 tool_choice 线位——
  // required/{name} 追加系统指令点名工具、none 剥 tools、auto
  // 不动。明示：这是提示级约束、非等价保证（模型仍可不调），
  // 探针的强制调用据此生效但不构成硬保证。
  if (request.toolChoice === "required" && request.tools?.length) {
    const names = request.tools.map((tool) => encode(tool.name)).join(", ");
    const insertAt = messages.findIndex((m) => m.role !== "system");
    messages.splice(insertAt === -1 ? messages.length : insertAt, 0, {
      role: "system",
      content: `You must call at least one of the available tools (${names}) in your next response. Do not answer with plain text instead of a tool call.`,
    });
  } else if (request.toolChoice && typeof request.toolChoice === "object") {
    const insertAt = messages.findIndex((m) => m.role !== "system");
    messages.splice(insertAt === -1 ? messages.length : insertAt, 0, {
      role: "system",
      content: `You must call the tool "${encode(request.toolChoice.name)}" in your next response. Do not answer with plain text or call a different tool instead.`,
    });
  }
  const body: Record<string, unknown> = {
    model,
    messages,
    stream,
    options: { num_ctx: numCtx },
  };
  // 思考开关（/api/chat 的 think 字段）：请求了就必须发，不发即静默失效。
  // 思考预算档位（T-29 B5）：Ollama 的 think 是布尔面，档位收敛为
  // 开/关（off→false、其余→true），出现时优先于 thinking 布尔。
  if (request.reasoningEffort !== undefined) body.think = request.reasoningEffort !== "off";
  else if (request.thinking !== undefined) body.think = request.thinking;
  if (request.tools?.length && request.toolChoice !== "none") {
    body.tools = request.tools.map((tool) => ({
      type: "function",
      function: {
        name: encode(tool.name),
        ...(tool.description ? { description: tool.description } : {}),
        parameters: sanitizeSchema(tool.parameters, "generic").schema, /* loopcont36 */
      },
    }));
  }
  if (request.temperature !== undefined) {
    (body.options as Record<string, unknown>).temperature = request.temperature;
  }
  if (request.topP !== undefined) {
    (body.options as Record<string, unknown>).top_p = request.topP;
  }
  // 输出上限（②）：maxOutputTokens→options.num_predict，仅定义时发。
  if (request.maxOutputTokens !== undefined) {
    (body.options as Record<string, unknown>).num_predict = request.maxOutputTokens;
  }
  return body;
}

export function parseOllamaResult(json: unknown, session?: WireNameSession): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const message = (root.message ?? {}) as Record<string, unknown>;
  const observations: UnifiedResult["observations"] = [];
  const toolCalls: UnifiedToolCall[] = Array.isArray(message.tool_calls)
    ? (message.tool_calls as OllamaToolCall[]).map((raw) => {
        const wireName = raw.function?.name ?? "";
        return {
          // 调用 id（④）：优先上游 id；缺席合成全局唯一 id——旧
          // ollama-${index} 每轮重编、多轮重复，跨轨回送会串话。
          id: typeof raw.id === "string" && raw.id ? raw.id : `ollama-${randomUUID()}`,
          // 回程还原（⑤）：线名 → 框架内部名。
          name: wireName ? (session ? session.decode(wireName) : decodeWireToolName(wireName)) : "",
          arguments: normalizeOllamaArguments(raw.function?.arguments, observations),
        };
      })
    : [];
  const thinking = typeof message.thinking === "string" ? message.thinking : undefined;
  observations.push({ kind: thinking ? "reasoning-present" : "reasoning-absent" });
  const result: UnifiedResult = {
    text: typeof message.content === "string" ? message.content : "",
    toolCalls,
    finishReason: typeof root.done_reason === "string" ? root.done_reason : "unknown",
    rawUsage: {
      prompt_eval_count: root.prompt_eval_count ?? null,
      eval_count: root.eval_count ?? null,
      total_duration: root.total_duration ?? null,
    },
    citations: [],
    observations,
  };
  if (thinking !== undefined) {
    result.reasoningContent = thinking;
    result.reasoningSource = "ollama/local";
  }
  return result;
}

export function createOllamaAdapter(options: OllamaAdapterOptions = {}): VendorAdapter {
  const guard = (model: string, request: UnifiedRequest): number => {
    const numCtx = deriveOllamaNumCtx(options, model);
    const tokenizerClass = options.capabilityFor?.(model).tokenizerClass;
    // 图片额缺省固定额（U4 第二段真发图后改回，不再传 0）。
    const estimated = estimateRequestTokensShared(request, {
      ...(tokenizerClass ? { tokenizerClass } : {}),
    });
    if (estimated > Math.floor(numCtx * 0.95)) {
      throw new AccessError(
        "context-overflow",
        `ollama: estimated ${estimated} tokens exceeds num_ctx ${numCtx} (silent truncation refused)`,
        { retryable: false },
      );
    }
    return numCtx;
  };
  return {
    vendor: "ollama",
    track: "local",
    officialBaseUrl: OLLAMA_BASE_URL,
    async complete(model, request, ctx, transport, baseUrl) {
      const numCtx = guard(model, request);
      const names = createWireNameSession(collectRequestToolNames(request));
      const { json } = await transport.postJson(`${baseUrl}/api/chat`, transportInit({}, buildOllamaBody(model, request, false, numCtx, names), ctx));
      return parseOllamaResult(json, names);
    },
    async *stream(model, request, ctx, transport, baseUrl) {
      const numCtx = guard(model, request);
      const names = createWireNameSession(collectRequestToolNames(request));
      let text = "";
      let thinking = "";
      let lastJson: unknown = null;
      // 流式工具调用收集（坑③）：Ollama 把完整 tool_calls 集放在单个
      // 非终局块里下发，终局块 message 通常为空——保留最后一份非空集，
      // done 时并入解析，否则模型发起的调用会被整段丢弃。
      let streamedToolCalls: OllamaToolCall[] = [];
      for await (const line of transport.postLines(`${baseUrl}/api/chat`, transportInit({}, buildOllamaBody(model, request, true, numCtx, names), ctx))) {
        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        lastJson = chunk;
        const message = (chunk.message ?? {}) as Record<string, unknown>;
        if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
          streamedToolCalls = message.tool_calls as OllamaToolCall[];
        }
        if (typeof message.content === "string" && message.content) {
          text += message.content;
          yield { type: "text-delta", text: message.content } satisfies UnifiedChunk;
        }
        if (typeof message.thinking === "string" && message.thinking) {
          thinking += message.thinking;
          yield { type: "reasoning-delta", text: message.thinking } satisfies UnifiedChunk;
        }
        if (chunk.done) {
          const mergedMessage: Record<string, unknown> = { ...message, content: text, thinking };
          if (streamedToolCalls.length > 0) mergedMessage.tool_calls = streamedToolCalls;
          const result = parseOllamaResult({ ...chunk, message: mergedMessage }, names);
          yield { type: "done", result };
          return;
        }
      }
      const lastRoot = (lastJson ?? {}) as Record<string, unknown>;
      const lastMessage = (lastRoot.message ?? {}) as Record<string, unknown>;
      const mergedMessage: Record<string, unknown> = { ...lastMessage };
      if (streamedToolCalls.length > 0) mergedMessage.tool_calls = streamedToolCalls;
      const result = parseOllamaResult({ ...lastRoot, message: mergedMessage }, names);
      result.text = text;
      yield { type: "done", result };
    },
  };
}
