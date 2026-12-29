// 多门入站（吸收 FCC「多门入站保留调用方线协议」设计，独立实现）：
// Anthropic Messages 与 OpenAI Chat/Responses 三门并存，外部 harness 改
// 端点即可接入；翻译层只做线协议↔统一形态互转，归属（userId/botId）只
// 来自令牌映射，请求体内的归属字段一律忽略（威胁面 T-2-01/T-2-06）。
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { AccessError, type UnifiedContentBlock, type UnifiedMessage, type UnifiedRequest, type UnifiedResult } from "../access/types.js";
import { VENDOR_SPECS } from "../access/vendors.js";
import { parseModelKey } from "../access/model-key.js";
import { Gateway, type CallContext, type ChainEntry } from "./gateway.js";
import { normalizeUsage } from "./billing.js";
import { subsetSchema, type SchemaSubsetDegradation } from "../tools/validate.js";
import { hashToken } from "../runtime/sha256-hex.js"; /* D126 */
import { errorMessage } from "../runtime/value-checks.js"; /* D187 */
import { bufferConcat } from "../runtime/buffer-concat.js"; /* D216 */
import { newURL } from "../runtime/new-url.js"; /* D249 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */

export interface InboundPrincipal {
  userId: string;
  botId: string;
}

export interface InboundServerConfig {
  gateway: Gateway;
  /** 令牌哈希 → 归属。令牌明文不落配置：以 sha256 哈希比对。 */
  tokenHashes: ReadonlyMap<string, InboundPrincipal>;
  /** model 引用解析不出厂商时的兜底链（如某门的默认供应商）。 */
  defaultChain?: ChainEntry[];
  /** 请求体上限（字节），缺省 4MB。 */
  maxBodyBytes?: number;
}

export { hashToken }; /* D126: body in runtime/sha256-hex.ts */

/** model 引用解析：`<vendor>/<track>/<model...>`（model 可含斜杠，
 * 与全仓 modelKey 共享解析同口径，T-230 U2 R6）。 */
export function parseModelRef(model: string): ChainEntry | null {
  const parsed = parseModelKey(model);
  if (!parsed) return null;
  if (!VENDOR_SPECS[parsed.vendor]) return null;
  return { vendor: parsed.vendor, track: parsed.track, model: parsed.model };
}

// —— 线协议 → 统一形态 ——

interface ParsedBlocks {
  text: string;
  /** 图片块（U4）；无图时为空。 */
  imageBlocks: Extract<UnifiedContentBlock, { type: "image-ref" }>[];
  toolCalls: UnifiedMessage["toolCalls"];
  toolCallId?: string;
  isError?: boolean;
  /** Anthropic 形 tool_result 子结果（逐个展开成 tool 消息）。 */
  toolResults: { toolCallId: string; isError?: boolean; text: string; imageBlocks: ParsedBlocks["imageBlocks"] }[];
}

/** 单个图片块（Anthropic image / OpenAI image_url / Responses
 * input_image 三形）→ image-ref 块；解析不了回 null（调用方注记
 * 降级，不静默丢）。 */
function imageBlockOf(block: Record<string, unknown>): ParsedBlocks["imageBlocks"][number] | null {
  if (block.type === "image") {
    const source = (block.source ?? {}) as Record<string, unknown>;
    if (source.type === "base64" && typeof source.data === "string") {
      const mediaType = typeof source.media_type === "string" ? source.media_type : "image/png";
      return { type: "image-ref", ref: `data:${mediaType};base64,${source.data}`, mediaType };
    }
    if (source.type === "url" && typeof source.url === "string") {
      return { type: "image-ref", ref: source.url };
    }
    return null;
  }
  if (block.type === "image_url" || block.type === "input_image") {
    const imageUrl = block.image_url;
    const url =
      typeof imageUrl === "string"
        ? imageUrl
        : imageUrl && typeof imageUrl === "object" && typeof (imageUrl as Record<string, unknown>).url === "string"
          ? ((imageUrl as Record<string, unknown>).url as string)
          : undefined;
    if (url) return { type: "image-ref", ref: url };
    return null;
  }
  return null;
}

function textOfBlocks(content: unknown): ParsedBlocks {
  const empty: ParsedBlocks = { text: "", imageBlocks: [], toolCalls: undefined, toolResults: [] };
  if (typeof content === "string") return { ...empty, text: content };
  if (!Array.isArray(content)) return empty;
  let text = "";
  const imageBlocks: ParsedBlocks["imageBlocks"] = [];
  const toolCalls: NonNullable<UnifiedMessage["toolCalls"]> = [];
  const toolResults: ParsedBlocks["toolResults"] = [];
  let toolCallId: string | undefined;
  let isError: boolean | undefined;
  for (const block of content as Record<string, unknown>[]) {
    if (
      (block.type === "text" || block.type === "input_text" || block.type === "output_text") &&
      typeof block.text === "string"
    ) {
      text += block.text;
    } else if (block.type === "image" || block.type === "image_url" || block.type === "input_image") {
      const image = imageBlockOf(block);
      if (image) imageBlocks.push(image);
      else text += `[unsupported image block (${String(block.type)}) — image not shown]`;
    } else if (block.type === "tool_use") {
      toolCalls.push({
        id: typeof block.id === "string" ? block.id : "",
        name: typeof block.name === "string" ? block.name : "",
        arguments: (block.input as Record<string, unknown>) ?? {},
      });
    } else if (block.type === "tool_result") {
      // U4 入站等价：is_error 与块形 content（text/image）全解析，
      // 此前只取字符串 content、is_error/图片块静默丢弃。
      const inner = textOfBlocks(block.content);
      const result = {
        toolCallId: typeof block.tool_use_id === "string" ? block.tool_use_id : "",
        ...(block.is_error === true ? { isError: true } : {}),
        text: inner.text,
        imageBlocks: inner.imageBlocks,
      };
      toolResults.push(result);
      toolCallId = result.toolCallId || undefined;
      if (result.isError) isError = true;
    } else if (block.type === "thinking" || block.type === "redacted_thinking") {
      // 思考块非内容面：入站历史回送的思考块维持既有略过口径
      // （签名回送是出站适配器纪律，入站不冒充），不注记污染正文。
    } else if (typeof block.type === "string" && block.type) {
      // 解析不了的块降级注记，不静默丢。
      text += `[unsupported content block (${block.type}) — not shown]`;
    }
  }
  return {
    text,
    imageBlocks,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    toolResults,
    ...(toolCallId ? { toolCallId } : {}),
    ...(isError ? { isError } : {}),
  };
}

/** 文本＋图片块 → 消息的 contentBlocks（有图才带；text 块与
 * content 同源，U4 不变量）。 */
function contentBlocksOf(
  text: string,
  imageBlocks: ParsedBlocks["imageBlocks"],
): UnifiedContentBlock[] | undefined {
  if (!imageBlocks.length) return undefined;
  return [...(text ? [{ type: "text" as const, text }] : []), ...imageBlocks];
}

/**
 * 入站客户端 tools 子集整形（T-230 U4 第三段，与 MCP 注册同族）：
 * 客户端自带 tools 的 parameters 原样出网会把完整 JSON Schema
 * 关键字面裸发各轨，且与校验器子集语义分叉——组装点统一映射进
 * 子集，降级逐条收集，服务端经网关事件通道落账＋响应头明示
 * （x-framework-schema-subset 计数），不静默改写客户端声明。
 */
function subsetInboundTools(
  tools: { name: string; description?: string; parameters: Record<string, unknown> }[],
): {
  tools: { name: string; description?: string; parameters: Record<string, unknown> }[];
  degradations: SchemaSubsetDegradation[];
} {
  const degradations: SchemaSubsetDegradation[] = [];
  const shaped = tools.map((tool) => {
    const result = subsetSchema(tool.parameters, tool.name);
    degradations.push(...result.degradations);
    return { ...tool, parameters: result.schema as Record<string, unknown> };
  });
  return { tools: shaped, degradations };
}

export interface InboundTranslation {
  request: UnifiedRequest;
  model: string;
  /** 本请求 tools 整形的降级留痕（无降级为空数组）。 */
  schemaDegradations: SchemaSubsetDegradation[];
}

export function anthropicToUnified(body: Record<string, unknown>): InboundTranslation {
  const messages: UnifiedMessage[] = [];
  if (typeof body.system === "string") {
    messages.push({ role: "system", content: body.system });
  } else if (Array.isArray(body.system)) {
    messages.push({ role: "system", content: textOfBlocks(body.system).text });
  }
  for (const raw of (body.messages as Record<string, unknown>[] | undefined) ?? []) {
    const parsed = textOfBlocks(raw.content);
    if (parsed.toolResults.length) {
      // tool_result 逐个展开成 tool 消息（is_error/图片块等价带入）；
      // 同轮其余块（文本/图片）另成一条原角色消息，不与结果混排。
      if (parsed.text || parsed.imageBlocks.length || parsed.toolCalls) {
        const message: UnifiedMessage = {
          role: (raw.role as UnifiedMessage["role"]) ?? "user",
          content: parsed.text,
        };
        if (parsed.toolCalls) message.toolCalls = parsed.toolCalls;
        const blocks = contentBlocksOf(parsed.text, parsed.imageBlocks);
        if (blocks) {
          message.contentBlocks = blocks;
          message.imageRefs = parsed.imageBlocks.map((block) => block.ref);
        }
        messages.push(message);
      }
      for (const result of parsed.toolResults) {
        const message: UnifiedMessage = {
          role: "tool",
          content: result.text,
          toolCallId: result.toolCallId,
          ...(result.isError ? { isError: true } : {}),
        };
        const blocks = contentBlocksOf(result.text, result.imageBlocks);
        if (blocks) message.contentBlocks = blocks;
        messages.push(message);
      }
      continue;
    }
    const message: UnifiedMessage = {
      role: (raw.role as UnifiedMessage["role"]) ?? "user",
      content: parsed.text,
    };
    if (parsed.toolCalls) message.toolCalls = parsed.toolCalls;
    const blocks = contentBlocksOf(parsed.text, parsed.imageBlocks);
    if (blocks) {
      message.contentBlocks = blocks;
      if (message.role !== "tool") message.imageRefs = parsed.imageBlocks.map((block) => block.ref);
    }
    messages.push(message);
  }
  const shaped = Array.isArray(body.tools)
    ? subsetInboundTools(
        (body.tools as Record<string, unknown>[]).map((tool) => ({
          name: String(tool.name ?? ""),
          ...(typeof tool.description === "string" ? { description: tool.description } : {}),
          parameters: (tool.input_schema as Record<string, unknown>) ?? { type: "object" },
        })),
      )
    : undefined;
  const request: UnifiedRequest = {
    sessionId: "",
    messages,
    ...(shaped ? { tools: shaped.tools } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...(typeof body.max_tokens === "number" ? { maxOutputTokens: body.max_tokens } : {}),
  };
  return { request, model: String(body.model ?? ""), schemaDegradations: shaped?.degradations ?? [] };
}

export function openAiChatToUnified(body: Record<string, unknown>): InboundTranslation {
  const messages: UnifiedMessage[] = [];
  for (const raw of (body.messages as Record<string, unknown>[] | undefined) ?? []) {
    const parsed = textOfBlocks(raw.content);
    const message: UnifiedMessage = {
      role: (raw.role as UnifiedMessage["role"]) ?? "user",
      content: parsed.text,
    };
    // U4 入站等价：tool 消息分片（text/image_url）解析成块；
    // is_error 字段（部分客户端携带）等价带入。非 tool 图同时
    // 落 imageRefs 供适配器既有消费面。
    const blocks = contentBlocksOf(parsed.text, parsed.imageBlocks);
    if (blocks) {
      message.contentBlocks = blocks;
      if (message.role !== "tool") message.imageRefs = parsed.imageBlocks.map((block) => block.ref);
    }
    if (raw.is_error === true) message.isError = true;
    if (Array.isArray(raw.tool_calls)) {
      message.toolCalls = (raw.tool_calls as Record<string, unknown>[]).map((call) => {
        const fn = (call.function ?? {}) as Record<string, unknown>;
        let args: Record<string, unknown> = {};
        if (typeof fn.arguments === "string") {
          try {
            args = JSON.parse(fn.arguments) as Record<string, unknown>;
          } catch {
            args = {};
          }
        }
        return { id: String(call.id ?? ""), name: String(fn.name ?? ""), arguments: args };
      });
    }
    if (typeof raw.tool_call_id === "string") message.toolCallId = raw.tool_call_id;
    if (typeof raw.reasoning_content === "string") message.reasoningContent = raw.reasoning_content;
    messages.push(message);
  }
  const shaped = Array.isArray(body.tools)
    ? subsetInboundTools(
        (body.tools as Record<string, unknown>[]).map((tool) => {
          const fn = (tool.function ?? {}) as Record<string, unknown>;
          return {
            name: String(fn.name ?? ""),
            ...(typeof fn.description === "string" ? { description: fn.description } : {}),
            parameters: (fn.parameters as Record<string, unknown>) ?? { type: "object" },
          };
        }),
      )
    : undefined;
  const request: UnifiedRequest = {
    sessionId: "",
    messages,
    ...(shaped ? { tools: shaped.tools } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...(typeof body.max_tokens === "number" ? { maxOutputTokens: body.max_tokens } : {}),
  };
  return { request, model: String(body.model ?? ""), schemaDegradations: shaped?.degradations ?? [] };
}

export function openAiResponsesToUnified(body: Record<string, unknown>): InboundTranslation {
  const messages: UnifiedMessage[] = [];
  if (typeof body.instructions === "string") {
    messages.push({ role: "system", content: body.instructions });
  }
  const input = body.input;
  if (typeof input === "string") {
    messages.push({ role: "user", content: input });
  } else if (Array.isArray(input)) {
    for (const item of input as Record<string, unknown>[]) {
      if (item.type === "function_call_output") {
        // U4 入站等价：output 数组形（text/input_image 块）解析
        // 成块，字符串形逐字不变；解析不了的块注记降级不静默丢。
        const parsed = textOfBlocks(item.output);
        const message: UnifiedMessage = {
          role: "tool",
          content: parsed.text,
          toolCallId: String(item.call_id ?? ""),
          ...(item.is_error === true ? { isError: true } : {}),
        };
        const blocks = contentBlocksOf(parsed.text, parsed.imageBlocks);
        if (blocks) message.contentBlocks = blocks;
        messages.push(message);
      } else if (item.type === "function_call") {
        let args: Record<string, unknown> = {};
        if (typeof item.arguments === "string") {
          try {
            args = JSON.parse(item.arguments) as Record<string, unknown>;
          } catch {
            args = {};
          }
        }
        const call = { id: String(item.call_id ?? ""), name: String(item.name ?? ""), arguments: args };
        // 同一轮的 function_call 并入前一条 assistant 消息（三门等价口径）
        const previous = messages[messages.length - 1];
        if (previous?.role === "assistant") {
          previous.toolCalls = [...(previous.toolCalls ?? []), call];
        } else {
          messages.push({ role: "assistant", content: "", toolCalls: [call] });
        }
      } else if (typeof item.role === "string") {
        const parsed = textOfBlocks(item.content);
        const message: UnifiedMessage = {
          role: item.role as UnifiedMessage["role"],
          content: parsed.text,
        };
        const blocks = contentBlocksOf(parsed.text, parsed.imageBlocks);
        if (blocks) {
          message.contentBlocks = blocks;
          if (message.role !== "tool") message.imageRefs = parsed.imageBlocks.map((block) => block.ref);
        }
        messages.push(message);
      }
    }
  }
  const shaped = Array.isArray(body.tools)
    ? subsetInboundTools(
        (body.tools as Record<string, unknown>[])
          .filter((tool) => tool.type === "function")
          .map((tool) => ({
            name: String(tool.name ?? ""),
            ...(typeof tool.description === "string" ? { description: tool.description } : {}),
            parameters: (tool.parameters as Record<string, unknown>) ?? { type: "object" },
          })),
      )
    : undefined;
  const request: UnifiedRequest = {
    sessionId: "",
    messages,
    ...(shaped ? { tools: shaped.tools } : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...(typeof body.max_output_tokens === "number" ? { maxOutputTokens: body.max_output_tokens } : {}),
  };
  return { request, model: String(body.model ?? ""), schemaDegradations: shaped?.degradations ?? [] };
}

// —— 统一结果 → 线协议 ——

export function unifiedToAnthropicResult(model: string, result: UnifiedResult): Record<string, unknown> {
  const content: Record<string, unknown>[] = [];
  if (result.text) content.push({ type: "text", text: result.text });
  for (const call of result.toolCalls) {
    content.push({ type: "tool_use", id: call.id, name: call.name, input: call.arguments });
  }
  const usage = normalizeUsage("anthropic-shape", result.rawUsage, result.usageDialect);
  return {
    id: result.responseId ?? `msg_${randomUUID()}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: result.toolCalls.length ? "tool_use" : "end_turn",
    usage: { input_tokens: usage.inputTokens, output_tokens: usage.outputTokens },
  };
}

export function unifiedToOpenAiChatResult(model: string, result: UnifiedResult): Record<string, unknown> {
  const usage = normalizeUsage("openai-shape", result.rawUsage, result.usageDialect);
  const message: Record<string, unknown> = { role: "assistant", content: result.text || null };
  if (result.toolCalls.length) {
    message.tool_calls = result.toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.arguments) },
    }));
  }
  if (result.reasoningContent) message.reasoning_content = result.reasoningContent;
  return {
    id: result.responseId ?? `chatcmpl_${randomUUID()}`,
    object: "chat.completion",
    model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: result.toolCalls.length ? "tool_calls" : "stop",
      },
    ],
    usage: {
      prompt_tokens: usage.inputTokens,
      completion_tokens: usage.outputTokens,
      total_tokens: usage.totalTokens,
    },
  };
}

export function unifiedToOpenAiResponsesResult(model: string, result: UnifiedResult): Record<string, unknown> {
  const usage = normalizeUsage("openai-shape", result.rawUsage, result.usageDialect);
  const output: Record<string, unknown>[] = [];
  if (result.text) {
    output.push({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: result.text }],
    });
  }
  for (const call of result.toolCalls) {
    output.push({
      type: "function_call",
      call_id: call.id,
      name: call.name,
      arguments: JSON.stringify(call.arguments),
    });
  }
  return {
    id: result.responseId ?? `resp_${randomUUID()}`,
    object: "response",
    model,
    output,
    usage: {
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      total_tokens: usage.totalTokens,
    },
  };
}

// —— HTTP server ——

function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return newPromise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new AccessError("body-too-large", "inbound: request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(bufferConcat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(body ?? {}); /* loopcont35: never an empty body */
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text), ...headers }); /* loopcont35 */
  res.end(text);
}

function statusForError(error: unknown): number {
  if (error instanceof AccessError) {
    if (error.code === "budget-denied" || error.code === "rate-denied") return 429;
    if (error.code === "capability-unsupported" || error.code === "hosted-tool-mutex") return 400;
    if (error.code === "upstream-client-error") return 400;
    if (error.code === "missing-credential") return 500;
    return 502;
  }
  return 500;
}

export function createInboundServer(config: InboundServerConfig): Server {
  const maxBodyBytes = config.maxBodyBytes ?? 4 * 1024 * 1024;
  const routes: Record<
    string,
    {
      door: string;
      parse: (body: Record<string, unknown>) => InboundTranslation;
      format: (model: string, result: UnifiedResult) => Record<string, unknown>;
    }
  > = {
    "/v1/messages": { door: "anthropic", parse: anthropicToUnified, format: unifiedToAnthropicResult },
    "/v1/chat/completions": { door: "openai-chat", parse: openAiChatToUnified, format: unifiedToOpenAiChatResult },
    "/v1/responses": { door: "openai-responses", parse: openAiResponsesToUnified, format: unifiedToOpenAiResponsesResult },
  };

  const server = createServer(async (req, res) => {
    try {
      const path = newURL(req.url ?? "/", "http://inbound").pathname;
      if (req.method === "GET" && path === "/health") {
        sendJson(res, 200, { status: "ok" });
        return;
      }
      const route = routes[path];
      if (!route || req.method !== "POST") {
        sendJson(res, 404, { error: { type: "not_found", message: "unknown route" } });
        return;
      }
      // 鉴权：令牌只认哈希映射；归属来自映射而非请求体。
      const authHeader = req.headers.authorization;
      const apiKeyHeader = req.headers["x-api-key"];
      const token =
        typeof authHeader === "string" && authHeader.startsWith("Bearer ")
          ? authHeader.slice("Bearer ".length)
          : typeof apiKeyHeader === "string"
            ? apiKeyHeader
            : undefined;
      const principal = token ? config.tokenHashes.get(hashToken(token)) : undefined;
      if (!principal) {
        config.gateway.recordDoorDenial(route.door, token ? "unknown-token" : "missing-token");
        sendJson(res, 401, { error: { type: "unauthorized", message: "invalid or missing gateway token" } });
        return;
      }
      const rawBody = await readBody(req, maxBodyBytes);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        sendJson(res, 400, { error: { type: "bad_request", message: "body must be JSON" } });
        return;
      }
      const { request, model, schemaDegradations } = route.parse(body);
      const runId =
        (typeof req.headers["x-framework-run-id"] === "string" && req.headers["x-framework-run-id"]) ||
        randomUUID();
      const sessionId =
        (typeof req.headers["x-framework-session-id"] === "string" && req.headers["x-framework-session-id"]) ||
        runId;
      request.sessionId = sessionId;
      // 整形降级留痕：事件通道落账（mcp/schema-subset，door 标
      // 来源）＋成功响应头明示计数，客户端可观测、不静默改写。
      config.gateway.recordSchemaSubset(route.door, schemaDegradations, principal, sessionId);
      const subsetHeaders: Record<string, string> = schemaDegradations.length
        ? { "x-framework-schema-subset": String(schemaDegradations.length) }
        : {};
      const entry = parseModelRef(model) ?? config.defaultChain?.[0];
      if (!entry) {
        sendJson(res, 400, {
          error: { type: "bad_request", message: `cannot resolve model "${model}" to a vendor chain` },
        });
        return;
      }
      const ctx: CallContext = { userId: principal.userId, botId: principal.botId, runId, sessionId };
      // 经一次性路由覆写网关链：入站门的链由 model 引用决定。
      const { result } = await config.gateway.chatWithChain(request, ctx, [entry]);
      sendJson(res, 200, route.format(model, result), subsetHeaders);
    } catch (error) {
      const status = statusForError(error);
      sendJson(res, status, {
        error: {
          type: error instanceof AccessError ? error.code : "internal",
          message: errorMessage(error) /* D187 */,
        },
      });
    }
  });
  return server;
}
