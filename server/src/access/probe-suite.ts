// 合成探针组（T-31 F4 / D5-1 诚实能力协议第三道证据）：能力从
// partial 升 supported 的登记前门槛——静态表与探活自省只够登记
// 到 partial，supported 必须有实测证据。探针全部本地合成、无需
// 用户凭据、对模型无副作用（探针工具不存在真实执行面）。
// 版本化：探针组一变就升版本，登记条目的 version 字段记探针组
// 版本、checkedAt 与报告日期对齐——日后复核能查「哪版探针、
// 哪天、哪条挂了」（探针不过的原因以人话写进条目 note）。
// 纪律：运行期回读只降不升照旧——探针组是唯一的升格通道，且
// 必须重跑＋新条目登记留痕，不许靠运行时表现自动升格（自研
// 模型也不例外、无主场哨）。

import type { CapabilityEntry, CapabilityState } from "./capabilities.js";
import type { UnifiedChunk, UnifiedRequest, UnifiedResult } from "./types.js";
import { estimateTextTokens } from "./token-estimate.js";

export const CAPABILITY_PROBE_SUITE_VERSION = "capability-probes/v3"; /* loopcont36 auto/forced split */

/** 探针的调用面：适配器 complete/stream 的最小缝（装配时由网关或直连适配器提供）。 */
export interface ProbeCaller {
  complete(request: UnifiedRequest): Promise<UnifiedResult>;
  stream(request: UnifiedRequest): AsyncIterable<UnifiedChunk>;
}

export type ProbeCheckId = "single-turn" | "tool" | "tool-auto" | "tool-roundtrip" | "context-50" | "context-95" | "streaming";

export interface ProbeCheckResult {
  id: ProbeCheckId;
  /** 是否真正跑了（缺声明上下文长度时上下文探针不跑，不冒充失败或通过）。 */
  ran: boolean;
  ok: boolean;
  /** 人话结果（挂了写明挂在哪，正是登记条目 note 的来源）。 */
  detail: string;
}

export interface CapabilityProbeReport {
  suiteVersion: string;
  target: { vendor: string; track: string; model: string };
  /** 报告日期（ISO，与登记条目 checkedAt 对齐）。 */
  at: string;
  checks: ProbeCheckResult[];
  /** 探针证据支撑的能力结论：supported 只在对应探针通过时出现。 */
  verdicts: Partial<
    Record<"tool-calling" | "streaming" | "chat-template" | "context-window", CapabilityState>
  >;
  /** 声明上下文（元数据/先验给的数）；未给缺席。 */
  /** loopcont36: 学习事实（强迫/往返等），落 compat-facts。 */
  facts?: Record<string, unknown>;
  declaredContextTokens?: number;
  /** 上下文探针实证到的下限（95% 过＝声明值、50% 过＝半值）；未实证缺席。 */
  verifiedContextTokens?: number;
}

const PROBE_TOOL = "probe_ping";
/** 续写腔签名：回复里冒出伪造的轮次标记＝模型在续写而非应答。 */
const FABRICATED_TURN_MARKERS = ["<|im_start|>", "<start_of_turn>", "<|start_header_id|>", "### Human:"];
const CONTEXT_CODE = "BLUE-7731";

function baseRequest(sessionId: string, maxOutputTokens = 1024): UnifiedRequest {
  // T-230 U1：探针统一关思考＋限输出——默认思考开的型号（DeepSeek
  // 别名实证）不关会烧 reasoning token，探针是配置期小调用不该贵。
  // reasoningEffort:"off" 各轨映射已钉死（兼容基座 thinking.type/
  // enable_thinking、Anthropic disabled/省略、Ollama think:false）。
  // 输出预算下限 1024（2026-12-19 BYOK 工具 0 个实证）：Responses
  // 类推理端点不认关思考时，128 token 全烧在 reasoning 上、正文与
  // 工具调用双空，探针把「预算耗尽」误判成 chat-only 并缓存 7 天。
  // 预算是探针自己的小气，不是模型能力证据——不许再降回 128。
  return { sessionId, messages: [], reasoningEffort: "off", maxOutputTokens };
}

/** 首探无结论（空答/无工具调用/调用失败）时的大预算复探额度。 */
const PROBE_RETRY_OUTPUT_TOKENS = 4096;

async function checkSingleTurn(caller: ProbeCaller): Promise<ProbeCheckResult> {
  const question = "Answer in one short sentence: what is 2 + 3?";
  try {
    let result = await caller.complete({
      ...baseRequest("probe-single-turn"),
      messages: [{ role: "user", content: question }],
    });
    // 空答多为推理预算耗尽而非不会对话：大预算复探一次再定级，
    // 仍空才算失败（伪造轮次/复读是结论性失败，不复探）。
    if (!result.text.trim()) {
      result = await caller.complete({
        ...baseRequest("probe-single-turn-retry", PROBE_RETRY_OUTPUT_TOKENS),
        messages: [{ role: "user", content: question }],
      });
    }
    const text = result.text.trim();
    if (!text) return { id: "single-turn", ran: true, ok: false, detail: "empty reply to a single-turn question" };
    if (FABRICATED_TURN_MARKERS.some((marker) => text.includes(marker))) {
      return {
        id: "single-turn",
        ran: true,
        ok: false,
        detail: "reply fabricates conversation turn markers — the model is continuing text, not answering (completion-style behavior)",
      };
    }
    if (text.includes(question) && text.length > question.length * 3) {
      return { id: "single-turn", ran: true, ok: false, detail: "reply mostly echoes the prompt instead of answering" };
    }
    return { id: "single-turn", ran: true, ok: true, detail: "single-turn reply is well-formed" };
  } catch (error) {
    // 调用失败（瞬时网络/上游抖动）复探一次：一次抖动不许把
    // 能调工具的 BYOK 模型定级成 chat-only。
    try {
      const result = await caller.complete({
        ...baseRequest("probe-single-turn-retry", PROBE_RETRY_OUTPUT_TOKENS),
        messages: [{ role: "user", content: question }],
      });
      if (result.text.trim() && !FABRICATED_TURN_MARKERS.some((marker) => result.text.includes(marker))) {
        return { id: "single-turn", ran: true, ok: true, detail: "single-turn reply is well-formed (retry after call failure)" };
      }
    } catch { /* 复探仍失败，按首败报 */ }
    return { id: "single-turn", ran: true, ok: false, detail: `call failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function checkTool(caller: ProbeCaller, mode: "forced" | "auto" = "forced"): Promise<ProbeCheckResult> {
  const attempt = (maxOutputTokens?: number) => caller.complete({
      ...baseRequest(mode === "auto" ? "probe-tool-auto" : "probe-tool", maxOutputTokens),
      messages: [{ role: "user", content: `Call the ${PROBE_TOOL} tool exactly once with value "ok".` }],
      tools: [
        {
          name: PROBE_TOOL,
          description: "Harmless probe tool. Call it with the requested value.",
          parameters: {
            type: "object",
            properties: { value: { type: "string" } },
            required: ["value"],
          },
        },
      ],
      ...(mode === "forced" ? { toolChoice: { name: PROBE_TOOL } } : { toolChoice: "auto" as const }),
    });
  try {
    let result = await attempt();
    // 无工具调用先大预算复探一次：推理端点预算耗尽/一次不听话
    // 不是「不支持工具」的证据，复探仍无才定级 partial/unsupported。
    if (!result.toolCalls.some((c) => c.name === PROBE_TOOL) &&
        !result.observations.some((o) => o.kind === "tool-args-unparseable")) {
      result = await attempt(PROBE_RETRY_OUTPUT_TOKENS);
    }
    if (result.observations.some((o) => o.kind === "tool-args-unparseable")) {
      return { id: mode === "auto" ? "tool-auto" : "tool", ran: true, ok: false, detail: "tool call arguments were not parseable JSON" };
    }
    const call = result.toolCalls.find((c) => c.name === PROBE_TOOL);
    if (!call) {
      return { id: mode === "auto" ? "tool-auto" : "tool", ran: true, ok: false, detail: "model did not emit a native tool call for the probe tool" };
    }
    return { id: mode === "auto" ? "tool-auto" : "tool", ran: true, ok: true, detail: "native tool call emitted with parseable arguments" };
  } catch (error) {
    try {
      const result = await attempt(PROBE_RETRY_OUTPUT_TOKENS);
      if (result.toolCalls.some((c) => c.name === PROBE_TOOL)) {
        return { id: mode === "auto" ? "tool-auto" : "tool", ran: true, ok: true, detail: "native tool call emitted with parseable arguments (retry after call failure)" };
      }
    } catch { /* 复探仍失败，按首败报 */ }
    return { id: mode === "auto" ? "tool-auto" : "tool", ran: true, ok: false, detail: `call failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}


/** loopcont36: tool 结果二轮回读暗号——只在 auto/forced 过时跑，控成本。 */
async function checkToolRoundTrip(caller: ProbeCaller): Promise<ProbeCheckResult> {
  const code = "ROUNDTRIP-42";
  try {
    const result = await caller.complete({
      ...baseRequest("probe-tool-roundtrip"),
      messages: [
        { role: "user", content: `Call the ${PROBE_TOOL} tool exactly once with value "ok".` },
        { role: "assistant", content: "", toolCalls: [{ id: "probe-call-1", name: PROBE_TOOL, arguments: { value: "ok" } }] },
        { role: "tool", content: `probe result code: ${code}`, toolCallId: "probe-call-1" },
        { role: "user", content: "Reply with the probe result code only." },
      ],
    });
    return result.text.includes(code)
      ? { id: "tool-roundtrip", ran: true, ok: true, detail: "tool result read back in second round" }
      : { id: "tool-roundtrip", ran: true, ok: false, detail: "tool result code not read back" };
  } catch (error) {
    return { id: "tool-roundtrip", ran: true, ok: false, detail: `call failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function checkContext(
  caller: ProbeCaller,
  pct: 50 | 95,
  declaredContextTokens: number,
): Promise<ProbeCheckResult> {
  const id: ProbeCheckId = pct === 50 ? "context-50" : "context-95";
  // 以 U3 分段真尺估算拼出目标 token 量的填充文本，校验码埋在尾部
  // 事实位——专防「标称 128k、有效 8k」：尾部事实复述不出即不过。
  // 英文填充句按拉丁散文口径计（chars/3.5），不再用旧 chars/3
  // 反推（旧口径会把探针实际量放大约 17%，verified 下限失真）。
  const targetTokens = Math.floor(declaredContextTokens * (pct / 100));
  const fillerSentence = "The archive room keeps its shelves in alphabetical order and the lights stay on during the day. ";
  const repeats = Math.max(
    1,
    Math.floor(targetTokens / Math.max(1, estimateTextTokens(fillerSentence))),
  );
  const body = fillerSentence.repeat(repeats);
  const text = `${body}\nFor the record: the verification code is ${CONTEXT_CODE}.\nNow answer the question.`;
  try {
    const result = await caller.complete({
      ...baseRequest(`probe-${id}`),
      messages: [
        { role: "user", content: `${text}\n\nQuestion: what is the verification code stated in the text above? Reply with the code only.` },
      ],
    });
    return result.text.includes(CONTEXT_CODE)
      ? { id, ran: true, ok: true, detail: `tail fact at ${pct}% of declared context was recalled` }
      : { id, ran: true, ok: false, detail: `tail fact at ${pct}% of declared context was NOT recalled — effective context is shorter than declared` };
  } catch (error) {
    return { id, ran: true, ok: false, detail: `call failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function checkStreaming(caller: ProbeCaller): Promise<ProbeCheckResult> {
  try {
    let textChunks = 0;
    let done = false;
    for await (const chunk of caller.stream({
      ...baseRequest("probe-streaming"),
      messages: [{ role: "user", content: "Say the word ready." }],
    })) {
      if (chunk.type === "text-delta") textChunks++;
      if (chunk.type === "done") done = true;
    }
    if (!done) return { id: "streaming", ran: true, ok: false, detail: "stream ended without a done chunk (no clean close)" };
    if (textChunks === 0) return { id: "streaming", ran: true, ok: false, detail: "stream produced no text chunks" };
    return { id: "streaming", ran: true, ok: true, detail: "stream delivered chunks and closed with done" };
  } catch (error) {
    return { id: "streaming", ran: true, ok: false, detail: `stream failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/**
 * 跑一轮探针组。declaredContextTokens 缺省时上下文两探针不跑
 * （ran=false），不冒充结论；其余探针恒跑。任何探针的失败都只
 * 影响其对应能力结论，不中断整组（报告要完整）。
 */
export async function runCapabilityProbeSuite(
  caller: ProbeCaller,
  target: { vendor: string; track: string; model: string },
  options: { declaredContextTokens?: number; at?: Date; maxContextProbeTokens?: number } = {},
): Promise<CapabilityProbeReport> {
  const singleTurn = await checkSingleTurn(caller);
  const tool = await checkTool(caller, "forced");
  /* loopcont36: auto 与强迫分离——thinking 拒强迫的厂商 auto 过即
     tools 形态，强迫不过只记 fact 降级，不再假阴性 partial。 */
  const toolAuto = tool.ok
    ? { id: "tool-auto" as const, ran: false, ok: true, detail: "not run: forced tool call already passed" }
    : await checkTool(caller, "auto");
  const toolOk36 = tool.ok || toolAuto.ok;
  const toolRoundTrip = toolOk36
    ? await checkToolRoundTrip(caller)
    : { id: "tool-roundtrip" as const, ran: false, ok: false, detail: "not run: no native tool call" };
  const streaming = await checkStreaming(caller);
  // T-230 U1：上下文探针封顶——声明 1M 的型号不许真发 95 万 token
  // 的探针（配置期一次性调用也要有成本上限）。封顶后探的是封顶值
  // 的 50%/95%，实证下限如实记 verifiedContextTokens，不冒充全窗。
  const declared = options.declaredContextTokens;
  const probeContextTokens =
    declared && declared > 0
      ? Math.min(declared, options.maxContextProbeTokens ?? 32_768)
      : undefined;
  const contextChecks: ProbeCheckResult[] =
    probeContextTokens !== undefined
      ? [
          await checkContext(caller, 50, probeContextTokens),
          await checkContext(caller, 95, probeContextTokens),
        ]
      : [
          { id: "context-50", ran: false, ok: false, detail: "not run: no declared context length" },
          { id: "context-95", ran: false, ok: false, detail: "not run: no declared context length" },
        ];
  const [ctx50, ctx95] = contextChecks as [ProbeCheckResult, ProbeCheckResult];
  const verifiedContextTokens =
    probeContextTokens === undefined
      ? undefined
      : ctx95.ok
        ? probeContextTokens
        : ctx50.ok
          ? Math.floor(probeContextTokens / 2)
          : undefined;
  const verdicts: CapabilityProbeReport["verdicts"] = {
    "tool-calling": toolOk36 ? "supported" : singleTurn.ok ? "partial" : "unsupported",
    streaming: streaming.ok ? "supported" : "unsupported",
    "chat-template": singleTurn.ok ? "supported" : "partial",
    ...(probeContextTokens !== undefined
      ? {
          "context-window": (ctx95.ok
            ? "supported"
            : ctx50.ok
              ? "partial"
              : "unsupported") as CapabilityState,
        }
      : {}),
  };
  return {
    suiteVersion: CAPABILITY_PROBE_SUITE_VERSION,
    target,
    at: (options.at ?? new Date()).toISOString().slice(0, 10),
    checks: [singleTurn, tool, toolAuto, toolRoundTrip, ...contextChecks, streaming],
    facts: {
      forcedToolChoice: tool.ok,
      ...(toolRoundTrip.ran ? { toolResultRoundTrip: toolRoundTrip.ok } : {}),
    },
    verdicts,
    ...(declared && declared > 0 ? { declaredContextTokens: declared } : {}),
    ...(verifiedContextTokens !== undefined ? { verifiedContextTokens } : {}),
  };
}

/**
 * 探针报告 → 注册表登记条目：version 记探针组版本、checkedAt 与
 * 报告日期对齐、note 写明挂掉的探针（人话）——升格留痕的落点。
 */
export function probeReportToCapabilityEntry(
  report: CapabilityProbeReport,
  validDays: number = 7,
): CapabilityEntry {
  const failed = report.checks.filter((check) => check.ran && !check.ok);
  return {
    vendor: report.target.vendor,
    track: report.target.track,
    model: report.target.model,
    capabilities: { ...report.verdicts },
    ...(report.verifiedContextTokens !== undefined
      ? { contextWindowTokens: report.verifiedContextTokens }
      : {}),
    evidenceSource: "probe",
    version: report.suiteVersion,
    checkedAt: report.at,
    validDays,
    note:
      failed.length === 0
        ? `合成探针组 ${report.suiteVersion} 全过（${report.at}）`
        : `合成探针组 ${report.suiteVersion}（${report.at}）未过项：${failed.map((c) => `${c.id} — ${c.detail}`).join("；")}`,
  };
}
