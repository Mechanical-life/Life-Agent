// Gemini 原生轨适配器（ForgeMind 批）：Google 官方 generateContent
// 形状（/v1beta/models/{model}:generateContent，流式
// :streamGenerateContent?alt=sse），与既有 google/chat 的官方
// OpenAI 兼容轨并列——缺省仍走兼容轨（defaultTrackForVendor 优先
// chat），原生轨须经凭据 protocol:"gemini-native" 显式选入。
// 鉴权走 x-goog-api-key 头（key 不进 URL/日志）。工具名出网净化与
// 其余轨同口（wire-names）；functionResponse 须带工具名，按
// toolCallId→name 表回填，查不到不编造（降级纯文本 part）。
import { randomUUID } from "node:crypto";
import {
  AccessError,
  transportInit,
  type AdapterCallContext,
  type HttpTransport,
  type UnifiedChunk,
  type UnifiedRequest,
  type UnifiedResult,
  type UnifiedToolCall,
  type VendorAdapter,
} from "./types.js";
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
} from "./image-refs.js";
import { sanitizeSchema } from "./compat.js";

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

type Part = Record<string, unknown>;

function imageParts(message: UnifiedRequest["messages"][number]): Part[] {
  if (message.imageInputMode === "mention-only") return [];
  const refs = [
    ...new Set([
      ...(message.imageRefs ?? []),
      ...(message.contentBlocks ?? [])
        .filter((b) => b.type === "image-ref")
        .map((b) => (b as { ref: string }).ref),
    ]),
  ];
  const parts: Part[] = [];
  for (const ref of refs) {
    const data = parseDataImageRef(ref);
    if (data && MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(data.mediaType)) {
      parts.push({ inlineData: { mimeType: data.mediaType, data: data.base64 } });
    } else if (!message.content.includes(ref)) {
      parts.push({ text: attachedImageNote(ref) });
    }
  }
  return parts;
}

export function buildGeminiBody(
  request: UnifiedRequest,
  session?: WireNameSession,
): Record<string, unknown> {
  const encode = (name: string): string =>
    session ? session.encode(name) : encodeWireToolName(name);
  const nameByCallId = new Map<string, string>();
  for (const m of request.messages) {
    for (const c of m.toolCalls ?? []) if (c.id) nameByCallId.set(c.id, encode(c.name));
  }
  const systemTexts: string[] = [];
  const contents: { role: string; parts: Part[] }[] = [];
  for (const m of request.messages) {
    if (m.role === "system") {
      if (m.content) systemTexts.push(m.content);
      continue;
    }
    const parts: Part[] = [];
    if (m.role === "tool") {
      const name = m.toolCallId ? nameByCallId.get(m.toolCallId) : undefined;
      if (name) {
        parts.push({
          functionResponse: {
            name,
            ...(m.toolCallId ? { id: m.toolCallId } : {}), /* loopcont36 */
            response: { result: m.content, ...(m.isError ? { error: true } : {}) },
          },
        });
      } else if (m.content) {
        parts.push({ text: m.content });
      }
      contents.push({ role: "user", parts: parts.length ? parts : [{ text: "" }] });
      continue;
    }
    if (m.content) parts.push({ text: m.content });
    parts.push(...imageParts(m));
    for (const c of m.toolCalls ?? []) {
      parts.push({
        functionCall: { name: encode(c.name), args: c.arguments, ...(c.id ? { id: c.id } : {}) },
        // loopcont36: Gemini 3 多轮 function calling 须原样回传签名，缺失 400。
        ...(c.thoughtSignature ? { thoughtSignature: c.thoughtSignature } : {}),
      });
    }
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: parts.length ? parts : [{ text: "" }],
    });
  }
  const body: Record<string, unknown> = { contents };
  if (systemTexts.length) {
    body.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  if (request.tools?.length && request.toolChoice !== "none") {
    body.tools = [{
      functionDeclarations: request.tools.map((tool) => ({
        name: encode(tool.name),
        ...(tool.description ? { description: tool.description } : {}),
        parameters: sanitizeSchema(tool.parameters, "gemini").schema, /* loopcont36 */
      })),
    }];
    const mode =
      request.toolChoice === "required" || (request.toolChoice && typeof request.toolChoice === "object")
        ? "ANY"
        : "AUTO";
    body.toolConfig = {
      functionCallingConfig: {
        mode,
        ...(request.toolChoice && typeof request.toolChoice === "object"
          ? { allowedFunctionNames: [encode(request.toolChoice.name)] }
          : {}),
      },
    };
  }
  const gen: Record<string, unknown> = {};
  if (request.temperature !== undefined) gen.temperature = request.temperature;
  if (request.topP !== undefined) gen.topP = request.topP;
  if (request.maxOutputTokens !== undefined) gen.maxOutputTokens = request.maxOutputTokens;
  if (request.responseFormat === "json") gen.responseMimeType = "application/json"; /* loopcont38 */
  // 思考档位→thinkingBudget（-1＝动态；off＝0 关思考，2.5 系口径）。
  const effort = request.reasoningEffort;
  if (effort !== undefined || request.thinking !== undefined) {
    const budget =
      effort === "off" || (effort === undefined && request.thinking === false) ? 0
      : effort === "light" ? 1024
      : effort === "medium" ? 8192
      : effort === "high" ? 24576
      : -1;
    gen.thinkingConfig = { thinkingBudget: budget, includeThoughts: budget !== 0 };
  }
  if (Object.keys(gen).length) body.generationConfig = gen;
  return body;
}

export function parseGeminiResult(json: unknown, session?: WireNameSession): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const candidates = Array.isArray(root.candidates) ? root.candidates : [];
  const first = (candidates[0] ?? {}) as Record<string, unknown>;
  const content = (first.content ?? {}) as Record<string, unknown>;
  const parts = Array.isArray(content.parts) ? (content.parts as Part[]) : [];
  const observations: UnifiedResult["observations"] = [];
  let text = "";
  let thoughts = "";
  const toolCalls: UnifiedToolCall[] = [];
  for (const part of parts) {
    if (typeof part.text === "string") {
      if (part.thought === true) thoughts += part.text;
      else text += part.text;
    }
    const fc = part.functionCall as Record<string, unknown> | undefined;
    if (fc && typeof fc.name === "string") {
      const args = fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
        ? (fc.args as Record<string, unknown>)
        : {};
      toolCalls.push({
        id: typeof fc.id === "string" && fc.id ? fc.id : `gemini-${randomUUID()}`,
        name: session ? session.decode(fc.name) : decodeWireToolName(fc.name),
        arguments: args,
        ...(typeof part.thoughtSignature === "string" && part.thoughtSignature
          ? { thoughtSignature: part.thoughtSignature } : {}), /* loopcont36 */
      });
    }
  }
  observations.push({ kind: thoughts ? "reasoning-present" : "reasoning-absent" });
  const result: UnifiedResult = {
    text,
    toolCalls,
    finishReason: typeof first.finishReason === "string" ? first.finishReason : "unknown",
    rawUsage: root.usageMetadata ?? null,
    citations: [],
    observations,
  };
  if (thoughts) {
    result.reasoningContent = thoughts;
    result.reasoningSource = "google/native";
  }
  return result;
}

function headersOf(ctx: AdapterCallContext): Record<string, string> {
  if (!ctx.apiKey) {
    throw new AccessError("missing-credential", "gemini native: api key required", { retryable: false });
  }
  return { "x-goog-api-key": ctx.apiKey, ...(ctx.extraHeaders ?? {}) };
}

export function createGeminiAdapter(): VendorAdapter {
  return {
    vendor: "google",
    track: "native",
    officialBaseUrl: GEMINI_BASE_URL,
    async complete(model, request, ctx, transport, baseUrl) {
      const names = createWireNameSession(collectRequestToolNames(request));
      const { json } = await transport.postJson(
        `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
        transportInit(headersOf(ctx), buildGeminiBody(request, names), ctx),
      );
      return parseGeminiResult(json, names);
    },
    async *stream(model, request, ctx, transport, baseUrl) {
      const names = createWireNameSession(collectRequestToolNames(request));
      let text = "";
      let thoughts = "";
      const toolCalls: UnifiedToolCall[] = [];
      let lastJson: unknown = null;
      for await (const line of transport.postLines(
        `${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
        transportInit(headersOf(ctx), buildGeminiBody(request, names), ctx),
      )) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        let chunk: unknown;
        try { chunk = JSON.parse(trimmed.slice(5).trim()); } catch { continue; }
        lastJson = chunk;
        const parsed = parseGeminiResult(chunk, names);
        if (parsed.text) {
          text += parsed.text;
          yield { type: "text-delta", text: parsed.text } satisfies UnifiedChunk;
        }
        if (parsed.reasoningContent) {
          thoughts += parsed.reasoningContent;
          yield { type: "reasoning-delta", text: parsed.reasoningContent } satisfies UnifiedChunk;
        }
        for (const call of parsed.toolCalls) {
          // loopcont36: 累积式 chunk 会重发同一调用——按 name+args 指纹去重。
          const fp = `${call.name}\u0000${JSON.stringify(call.arguments)}`;
          if (toolCalls.some((c) => `${c.name}\u0000${JSON.stringify(c.arguments)}` === fp)) continue;
          toolCalls.push(call);
          yield { type: "tool-call", call } satisfies UnifiedChunk;
        }
      }
      const result = parseGeminiResult(lastJson, names);
      result.text = text;
      result.toolCalls = toolCalls;
      if (thoughts) {
        result.reasoningContent = thoughts;
        result.reasoningSource = "google/native";
      }
      yield { type: "done", result };
    },
  };
}
