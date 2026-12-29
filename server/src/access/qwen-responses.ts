// Qwen Responses 轨适配器（DashScope 兼容模式 /responses）。
// 与 Chat 轨的差异（R6 §①-5）：内置工具（web_search/web_extractor/
// code_interpreter）只在此轨；previous_response_id 服务端会话（7 天有效）；
// code_interpreter 与 function calling 同请求互斥（出网前本地拒绝）。
import { assertNoHostedMutex } from "./openai-compatible.js";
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
  collectRequestToolNames,
  createWireNameSession,
  decodeWireToolName,
  encodeWireToolName,
  type WireNameSession,
} from "./wire-names.js";
import { attachedImageNote } from "./image-refs.js";
import { repairToolArgs39 } from "./tool-args-repair.js"; /* loopcont40 */

/**
 * 图片引用降级注记（T-230 U4 第二段）：本轨不发图（imageRefs /
 * contentBlocks 图片块均不渲染像素），但不许静默丢——引用以
 * attachedImageNote 族注记随正文出现（data URL 只报格式不带
 * 正文）。正文已有注记行（tool 结果的 ref 注记行含引用本身，
 * 或同文注记已在正文）时不重复拼。tool 图的真发面由网关
 * tool-result-image 能力门控，本轨未登记该键、网关已剥块注记，
 * 此处是直调适配器时的同口径兜底。
 */
function imageNotesFor(message: UnifiedMessage): string[] {
  const refs = [
    ...new Set([
      ...(message.imageRefs ?? []),
      ...(message.contentBlocks ?? [])
        .filter((block) => block.type === "image-ref")
        .map((block) => (block as { ref: string }).ref),
    ]),
  ];
  const notes: string[] = [];
  for (const ref of refs) {
    const note = attachedImageNote(ref);
    if (message.content.includes(ref) || message.content.includes(note)) continue;
    notes.push(note);
  }
  return notes;
}

function withImageNotes(message: UnifiedMessage): string {
  const notes = imageNotesFor(message);
  if (!notes.length) return message.content;
  return message.content ? `${message.content}\n${notes.join("\n")}` : notes.join("\n");
}

export const QWEN_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";

export function buildResponsesBody(
  model: string,
  request: UnifiedRequest,
  stream: boolean,
  session?: WireNameSession,
): Record<string, unknown> {
  assertNoHostedMutex(request);
  // 工具名出网净化（F9，与 Chat 轨同口径）：Responses 的 function
  // 名同受云端函数名字符集约束。
  const encode = (name: string): string =>
    session ? session.encode(name) : encodeWireToolName(name);
  // 多调用展开（T-230 U4 第二段）：assistant 一轮的全部 toolCalls
  // 逐条发 function_call（旧实现只发 [0] 且丢正文，tool 结果却全
  // 保留——孤儿 function_call_output 有 400 风险）；正文非空时先
  // 发正文项再逐条调用，顺序与历史一致。thinking/reasoningContent
  // 本轨本段不接（入站 reasoning 已解析、出站不回送，留后续）。
  const input = request.messages.flatMap((message): Record<string, unknown>[] => {
    if (message.role === "tool") {
      return [
        {
          type: "function_call_output",
          call_id: message.toolCallId ?? "",
          output: withImageNotes(message),
        },
      ];
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      const text = withImageNotes(message);
      return [
        ...(text ? [{ role: "assistant", content: text }] : []),
        ...message.toolCalls.map((call) => ({
          type: "function_call",
          call_id: call.id,
          name: encode(call.name),
          arguments: JSON.stringify(call.arguments),
        })),
      ];
    }
    return [{ role: message.role, content: withImageNotes(message) }];
  });
  const tools: Record<string, unknown>[] = [];
  for (const tool of request.tools ?? []) {
    tools.push({
      type: "function",
      name: encode(tool.name),
      ...(tool.description ? { description: tool.description } : {}),
      parameters: tool.parameters,
    });
  }
  for (const hosted of request.hostedTools ?? []) {
    tools.push({ type: hosted });
  }
  const body: Record<string, unknown> = { model, input, stream };
  if (tools.length) body.tools = tools;
  // tool_choice 消费（T-230 U4 第二段）：Responses 线形——字符串档
  // （auto/none/required）原样，指定工具形 {type:"function",name}
  // （name 走 wire-name 编码与 tools 定义同表）。按官方线形实现、
  // 契约测钉死，DashScope 实打未验（报告明示）。
  if (request.toolChoice !== undefined) {
    body.tool_choice =
      typeof request.toolChoice === "string"
        ? request.toolChoice
        : { type: "function", name: encode(request.toolChoice.name) };
  }
  if (request.serverSession?.previousResponseId) {
    body.previous_response_id = request.serverSession.previousResponseId;
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.topP !== undefined) body.top_p = request.topP;
  if (request.maxOutputTokens !== undefined) body.max_output_tokens = request.maxOutputTokens;
  return body;
}

export function parseResponsesResult(json: unknown, session?: WireNameSession): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const output = Array.isArray(root.output) ? root.output : [];
  const observations: UnifiedResult["observations"] = [];
  let text = "";
  let reasoning = "";
  const toolCalls: UnifiedToolCall[] = [];
  for (const item of output as Record<string, unknown>[]) {
    if (item.type === "reasoning") {
      // reasoning 项：摘要在 summary[]（summary_text/text），部分实现放 content[]
      for (const part of [
        ...(Array.isArray(item.summary) ? (item.summary as Record<string, unknown>[]) : []),
        ...(Array.isArray(item.content) ? (item.content as Record<string, unknown>[]) : []),
      ]) {
        if (typeof part.text === "string") reasoning += part.text;
      }
    } else if (item.type === "message" && Array.isArray(item.content)) {
      for (const part of item.content as Record<string, unknown>[]) {
        if (part.type === "output_text" && typeof part.text === "string") text += part.text;
      }
    } else if (item.type === "function_call") {
      let args: Record<string, unknown> = {};
      if (typeof item.arguments === "string" && item.arguments.trim()) {
        /* loopcont40: repair before giving up (streaming accumulation
           funnels through this same final parse point). */
        const fixed40 = repairToolArgs39(item.arguments);
        if (fixed40) {
          args = fixed40.args;
          if (fixed40.repaired)
            observations.push({ kind: "tool-args-normalized", detail: "string form repaired" });
        } else {
          observations.push({ kind: "tool-args-unparseable", detail: String(item.name ?? "") });
        }
      } else if (item.arguments && typeof item.arguments === "object") {
        args = item.arguments as Record<string, unknown>;
      }
      const wireName = typeof item.name === "string" ? item.name : "";
      toolCalls.push({
        id: typeof item.call_id === "string" ? item.call_id : "",
        // 回程还原（F9）。
        name: wireName ? (session ? session.decode(wireName) : decodeWireToolName(wireName)) : "",
        arguments: args,
      });
    }
  }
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
    result.reasoningSource = "qwen/responses";
    observations.push({ kind: "reasoning-present" });
  } else {
    observations.push({ kind: "reasoning-absent" });
  }
  if (typeof root.id === "string") {
    result.responseId = root.id;
    observations.push({ kind: "response-id-present" });
  }
  return result;
}

export function createQwenResponsesAdapter(): VendorAdapter {
  const headers = (ctx: AdapterCallContext): Record<string, string> => ({
    ...(ctx.apiKey ? { authorization: `Bearer ${ctx.apiKey}` } : {}),
  });
  return {
    vendor: "qwen",
    track: "responses",
    officialBaseUrl: QWEN_BASE_URL,
    async complete(model, request, ctx, transport, baseUrl) {
      const names = createWireNameSession(collectRequestToolNames(request));
      const { json } = await transport.postJson(`${baseUrl}/responses`, transportInit(headers(ctx), buildResponsesBody(model, request, false, names), ctx));
      return parseResponsesResult(json, names);
    },
    async *stream(model, request, ctx, transport, baseUrl) {
      // Responses 流式事件细化（批 5 修复批合 P2-2-01）：按事件类型分发——
      // output_text.delta → text-delta 直产；reasoning_summary_text.delta /
      // reasoning_text.delta → reasoning-delta 直产；function_call_arguments
      // .delta 按 output_index 累积（工具调用以完整调用为单位，只进 done 结果，
      // 与其他轨一致）；response.completed 的 response 对象为权威收口（经
      // parseResponsesResult 与非流式同解析器）；流末无 completed 时以累积项
      // 组装等价 response 再走同一解析器（两路结果同构）。response.failed /
      // error 事件抛 AccessError（网关按已出流口径处理：首块前可切换、
      // 已出流整轮报错）。
      const names = createWireNameSession(collectRequestToolNames(request));
      const body = buildResponsesBody(model, request, true, names);
      const itemMeta = new Map<number, { type: string; callId: string; name: string }>();
      const textByIndex = new Map<number, string>();
      const reasoningByIndex = new Map<number, string>();
      const argsByIndex = new Map<number, string>();
      let completed: unknown;
      const indexOf = (event: Record<string, unknown>): number =>
        typeof event.output_index === "number" ? event.output_index : 0;
      for await (const line of transport.postLines(`${baseUrl}/responses`, transportInit(headers(ctx), body, ctx))) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice("data:".length).trim();
        if (!payload || payload === "[DONE]") continue;
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          continue;
        }
        switch (event.type) {
          case "response.output_item.added":
          case "response.output_item.done": {
            const item = (event.item ?? {}) as Record<string, unknown>;
            if (typeof item.type === "string") {
              itemMeta.set(indexOf(event), {
                type: item.type,
                callId: typeof item.call_id === "string" ? item.call_id : "",
                name: typeof item.name === "string" ? item.name : "",
              });
            }
            break;
          }
          case "response.output_text.delta": {
            if (typeof event.delta === "string" && event.delta) {
              const i = indexOf(event);
              textByIndex.set(i, (textByIndex.get(i) ?? "") + event.delta);
              yield { type: "text-delta", text: event.delta } satisfies UnifiedChunk;
            }
            break;
          }
          case "response.reasoning_summary_text.delta":
          case "response.reasoning_text.delta": {
            if (typeof event.delta === "string" && event.delta) {
              const i = indexOf(event);
              reasoningByIndex.set(i, (reasoningByIndex.get(i) ?? "") + event.delta);
              yield { type: "reasoning-delta", text: event.delta } satisfies UnifiedChunk;
            }
            break;
          }
          case "response.function_call_arguments.delta": {
            if (typeof event.delta === "string" && event.delta) {
              const i = indexOf(event);
              argsByIndex.set(i, (argsByIndex.get(i) ?? "") + event.delta);
            }
            break;
          }
          case "response.completed": {
            completed = event.response;
            break;
          }
          case "response.failed":
          case "response.error":
          case "error": {
            const error = (event.response as Record<string, unknown> | undefined)?.error ??
              event.error;
            const detail =
              error && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string"
                ? String((error as Record<string, unknown>).message)
                : "responses stream failed";
            throw new AccessError("upstream-response-failed", detail, { retryable: false });
          }
          default:
            break;
        }
      }
      if (completed !== undefined) {
        yield { type: "done", result: parseResponsesResult(completed, names) } satisfies UnifiedChunk;
        return;
      }
      const output: Record<string, unknown>[] = [];
      for (const i of [...itemMeta.keys()].sort((a, b) => a - b)) {
        const meta = itemMeta.get(i)!;
        if (meta.type === "reasoning") {
          output.push({
            type: "reasoning",
            summary: [{ type: "summary_text", text: reasoningByIndex.get(i) ?? "" }],
          });
        } else if (meta.type === "message") {
          output.push({
            type: "message",
            content: [{ type: "output_text", text: textByIndex.get(i) ?? "" }],
          });
        } else if (meta.type === "function_call") {
          output.push({
            type: "function_call",
            call_id: meta.callId,
            name: meta.name,
            arguments: argsByIndex.get(i) ?? "",
          });
        }
      }
      // 项元数据缺失（极端截断流）时至少保住已累积的文本/推理。
      if (!output.length) {
        const text = [...textByIndex.values()].join("");
        const reasoning = [...reasoningByIndex.values()].join("");
        if (reasoning) output.push({ type: "reasoning", summary: [{ type: "summary_text", text: reasoning }] });
        if (text) output.push({ type: "message", content: [{ type: "output_text", text }] });
      }
      yield {
        type: "done",
        result: parseResponsesResult({ output, status: "completed", usage: null }, names),
      } satisfies UnifiedChunk;
    },
  };
}
