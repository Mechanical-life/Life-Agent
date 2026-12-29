// Anthropic 原生轨（Messages API）：与 OpenAI 兼容基座的线形状不同
// （system 独立字段、内容块消息、tool_use/tool_result 块、max_tokens
// 必填），故独立成轨，不硬塞兼容基座。协议对位（2026-11-12 核对
// 官方文档 docs.anthropic.com/en/api/messages）：
// - 端点 POST https://api.anthropic.com/v1/messages
// - 鉴权头 x-api-key（不用 Authorization），版本头
//   anthropic-version: 2023-06-01 必带，缺之 400。
// - 错误形状 {type:"error", error:{type:"authentication_error",…}}，
//   无效 key 回 401（2026-11-12 无凭据实探坐实）；传输层 httpError
//   已把状态/retryable 分类成框架 AccessError，本轨不另解析错误体。
// extended thinking 纪律（批十八 R-9 接线，2026-11-13 按官方
// Thinking／Extended thinking 页复核）：
// - 出站成形按模型代际三档分流（MF-15）：≥4.7 只认 adaptive＋
//   effort（enabled 直接 400）；4.6 adaptive 优先（enabled 容忍但
//   deprecated，本轨不发）；≤4.5 只认 enabled＋budget_tokens
//   （adaptive 反 400）。判据与映射见 anthropicThinkingTier／
//   anthropicThinkingConfig，契约用例钉死。
// - display 恒显式发 summarized（MF-16）：缺省在 4.7+／5 代是
//   omitted（思考块文本为空、签名与计费照常），不显式发就没有
//   摘要可呈。拿回的文本永远是**思考摘要**不是原始思维链，呈现
//   文案只许称「思考摘要」。
// - **签名纪律反转（核销正本 §三.4 唯一一处明文反转）**：旧纪律
//   「thinking 块回送需要厂商签名、本框架不保存签名」是 R-9 未
//   接线时的诚实登记；接线后失效——thinking 块的 signature 与
//   redacted_thinking 块的 data 必须随历史**原样保存、原样回传**
//   （不渲染、不改写、不入记忆正文）。缺失或被改写会让工具续接
//   400／思考链断裂（官方 Preserving thinking blocks：最新助手轮
//   的连续思考块序列不许重排、编辑或部分丢弃）。无签名的思考块
//   （如他轨历史里的纯文本摘要）不回送：签名是厂商签发的加密
//   原文，编造即造假、裸发即被拒——与「不编造」一致。历史里的
//   reasoningContent 字符串在本轨仍静默略过（它没有签名载体）。
import {
  AccessError,
  transportInit,
  type AdapterCallContext,
  type HttpTransport,
  type ReasoningEffort,
  type RuntimeObservation,
  type UnifiedMessage,
  type UnifiedRequest,
  type UnifiedResult,
  type UnifiedThinkingBlock,
  type UnifiedToolCall,
  type VendorAdapter,
} from "./types.js";
import { repairToolArgs39 } from "./tool-args-repair.js"; /* loopcont39 */
import {
  collectRequestToolNames,
  createWireNameSession,
  type WireNameSession,
} from "./wire-names.js";
import { factsKey, getCompatFacts, sanitizeSchema } from "./compat.js"; /* loopcont40 facts-gated JSON */
import {
  MODEL_VIEWABLE_IMAGE_MEDIA_TYPES,
  attachedImageNote,
  parseDataImageRef,
  unviewableImageNote,
} from "./image-refs.js";

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
export const ANTHROPIC_VERSION = "2023-06-01";
/** Messages API 要求 max_tokens 必填：调用方未给时的缺省下限
 * （最老型号的安全值）。现代型号缺省按代际抬高，见
 * anthropicDefaultMaxTokens——托管停后用户自付，不许用 4096
 * 把长回复/长思考掐断（2026-12-19 无硬限制批）。 */
export const ANTHROPIC_DEFAULT_MAX_TOKENS = 4096;

/** 调用方未给 maxOutputTokens 时按型号代际派生缺省（不超该代
 * 官方输出上限，超了上游直接 400）：4.5+/5 代 64k、4.0–4.4
 * 32k（Opus 4/4.1 上限即 32k）、3.5+ 8k、更老 4k；无版本号
 * 的新型号按 32k。用户显式设值恒覆盖本派生。 */
export function anthropicDefaultMaxTokens(model: string): number {
  const version = parseClaudeVersion(model);
  if (!version) return 32_768;
  const [major, minor] = version;
  if (major > 4 || (major === 4 && minor >= 5)) return 65_536;
  if (major === 4) return 32_768;
  if (major === 3 && minor >= 5) return 8_192;
  return ANTHROPIC_DEFAULT_MAX_TOKENS;
}

interface AnthropicBodyOptions {
  session?: WireNameSession;
  /**
   * 提示缓存断点意图（TTFT 批 A 件）：true 时在 system 块与 tools
   * 末位各打一个 cache_control ephemeral 断点（Anthropic Prompt
   * caching 官方形状）。意图由网关按注册表 context-cache-managed 门控
   * 后经 AdapterCallContext.promptCache 传入，本轨只消费、不自判。
   * 缺省/false 时输出与无缓存时逐字一致。
   */
  promptCache?: boolean;
  /** loopcont40: learned compat fact — only true enables
      output_config.format structured output. Unknown/false (the
      default everywhere today) = byte-identical body. */
  jsonModeFact?: boolean;
}

/** loopcont40 pure gate: structured-output fields or nothing. */
export function anthropicJsonFields40(input: {
  responseFormat?: string | undefined;
  jsonSchema?: Record<string, unknown> | undefined;
  jsonModeFact?: boolean | undefined;
}): Record<string, unknown> {
  if (input.responseFormat !== "json") return {};
  if (input.jsonModeFact !== true) return {};
  if (!input.jsonSchema) return {};
  return { format: { type: "json_schema", schema: input.jsonSchema } };
}

/**
 * 模型代际（MF-15 分流判据）：以模型 id 中的主次版本号为准——
 * adaptive＝4.7 及以上与 5 代（enabled 直接 400、thinking 在 5 代
 * 缺省开）；adaptive-preferred＝4.6 代（enabled 已 deprecated、
 * adaptive 为官方推荐形）；enabled＝4.5 及以下（含 3.x 与初代 4，
 * adaptive 反 400）。无版本号的新代际型号（如 mythos-preview，
 * 官方配置表 adaptive 可用）按 adaptive 处理。
 */
export type AnthropicThinkingTier = "adaptive" | "adaptive-preferred" | "enabled";

/** 从模型 id 解析 [主版本, 次版本]：先剥 8 位日期后缀防误读。 */
function parseClaudeVersion(model: string): [number, number] | null {
  const cleaned = model.toLowerCase().replace(/-\d{8}\b/g, "");
  const match = cleaned.match(/(\d+)(?:-(\d+))?/);
  if (!match) return null;
  return [Number(match[1]), match[2] ? Number(match[2]) : 0];
}

export function anthropicThinkingTier(model: string): AnthropicThinkingTier {
  const version = parseClaudeVersion(model);
  if (!version) return "adaptive";
  const [major, minor] = version;
  if (major > 4) return "adaptive";
  if (major === 4 && minor >= 7) return "adaptive";
  if (major === 4 && minor === 6) return "adaptive-preferred";
  return "enabled";
}

type ClaudeFamily = "opus" | "sonnet" | "haiku" | "fable" | "mythos" | "other";

function claudeFamily(model: string): ClaudeFamily {
  const lower = model.toLowerCase();
  if (lower.includes("fable")) return "fable";
  if (lower.includes("mythos")) return "mythos";
  if (lower.includes("opus")) return "opus";
  if (lower.includes("sonnet")) return "sonnet";
  if (lower.includes("haiku")) return "haiku";
  return "other";
}

/** 统一思考档位 → Anthropic effort（现行五档 low/medium/high/xhigh/max 中我方枚举可达四档；xhigh 无对应档，不编造）。 */
const EFFORT_TO_ANTHROPIC: Record<Exclude<ReasoningEffort, "off">, string> = {
  light: "low",
  medium: "medium",
  high: "high",
  max: "max",
};

/** 统一思考档位 → 手动模式 budget_tokens 框架映射（官方调优建议：简单任务近 1024 起、复杂任务 16k+）。 */
const EFFORT_TO_BUDGET: Record<Exclude<ReasoningEffort, "off">, number> = {
  light: 2048,
  medium: 4096,
  high: 8192,
  max: 16384,
};

/** 只给了 thinking 布尔、无档位时的缺省预算（enabled 档用）。 */
const DEFAULT_THINKING_BUDGET = 4096;

/**
 * 关闭思考的成形（官方逐模型配置表，2026-11-13 复核）：多数型号
 * 认 {type:"disabled"}；Fable／Mythos 全系与 Opus 5.5 拒 disabled
 * （400）——这些型号思考关不掉，省略 thinking 字段如实保持缺省；
 * Sonnet 5.5 的最低档是 between_tools（只保留工具间进度更新）。
 * 返回 null＝省略字段。
 */
function anthropicDisabledForm(
  model: string,
  tier: AnthropicThinkingTier,
): Record<string, unknown> | null {
  if (tier !== "adaptive") return { type: "disabled" };
  const family = claudeFamily(model);
  if (family === "fable" || family === "mythos") return null;
  const version = parseClaudeVersion(model);
  const atLeast55 = version !== null && (version[0] > 5 || (version[0] === 5 && version[1] >= 5));
  if (family === "sonnet" && atLeast55) return { type: "between_tools" };
  if (family === "opus" && atLeast55) return null;
  return { type: "disabled" };
}

/**
 * 思考出站成形（纯函数，契约用例钉死）：调用方没表态
 * （thinking 与 reasoningEffort 都缺省）时不发 thinking 字段，
 * 保持各型号厂商缺省（5 代缺省开、4.7/4.8 缺省关），不替调用方
 * 改行为。reasoningEffort 出现时优先于 thinking 布尔（types.ts
 * 既定口径）。display 恒 summarized（见文件头纪律）。
 * enabled 档的 budget 恒满足官方约束 1024 ≤ budget < max_tokens：
 * 按 max_tokens 夹取（max_tokens 过小到无解时取 1024 下限，
 * 该请求本身已无合法成形、由上游报错，不在此静默改 max_tokens）。
 */
export function anthropicThinkingConfig(
  model: string,
  request: UnifiedRequest,
): { thinking?: Record<string, unknown>; outputConfig?: { effort: string } } {
  const effort = request.reasoningEffort;
  const activeEffort: Exclude<ReasoningEffort, "off"> | undefined =
    effort !== undefined && effort !== "off" ? effort : undefined;
  const wantOff = effort === "off" || (effort === undefined && request.thinking === false);
  const wantOn = effort !== undefined ? effort !== "off" : request.thinking === true;
  if (!wantOn && !wantOff) return {};
  const tier = anthropicThinkingTier(model);
  if (wantOff) {
    const disabled = anthropicDisabledForm(model, tier);
    return disabled ? { thinking: disabled } : {};
  }
  if (tier === "enabled") {
    const maxTokens = request.maxOutputTokens ?? anthropicDefaultMaxTokens(model);
    // limits1: max 档名实——budget 随 max_tokens 派生（75%），不再
    // 封顶 16k 掐长思考；其余档维持映射表。仍满足官方约束
    // 1024 ≤ budget < max_tokens（下方夹取）。
    const desired = activeEffort === "max"
      ? Math.max(EFFORT_TO_BUDGET.max, Math.floor(maxTokens * 0.75))
      : activeEffort ? EFFORT_TO_BUDGET[activeEffort] : DEFAULT_THINKING_BUDGET;
    const budget = Math.max(1024, Math.min(desired, Math.max(1024, maxTokens - 1024)));
    return { thinking: { type: "enabled", budget_tokens: budget, display: "summarized" } };
  }
  const config: { thinking?: Record<string, unknown>; outputConfig?: { effort: string } } = {
    thinking: { type: "adaptive", display: "summarized" },
  };
  if (activeEffort) {
    config.outputConfig = { effort: EFFORT_TO_ANTHROPIC[activeEffort] };
  }
  return config;
}

/**
 * 一轮思考块 → 呈现观测（MF-16/17 四态在结果层的落点）：无块＝
 * reasoning-absent（adaptive 下合法常态）；有块有摘要文本＝
 * reasoning-present；有块但文本全空＝reasoning-omitted（合法
 * 常态）；含 redacted 块另加 reasoning-redacted（可与前两者并存）。
 */
export function reasoningObservations(blocks: readonly UnifiedThinkingBlock[]): RuntimeObservation[] {
  if (!blocks.length) return [{ kind: "reasoning-absent" }];
  const observations: RuntimeObservation[] = [];
  const hasText = blocks.some((block) => block.redactedData === undefined && block.text !== "");
  observations.push({ kind: hasText ? "reasoning-present" : "reasoning-omitted" });
  if (blocks.some((block) => block.redactedData !== undefined)) {
    observations.push({ kind: "reasoning-redacted" });
  }
  return observations;
}

/** system 段（拆分标记随段走，供 buildAnthropicBody 分块打断点）。 */
interface AnthropicSystemPart {
  text: string;
  cacheSegment?: "stable" | "dynamic";
}

/** 图片引用 → Anthropic image 块或降级注记（user 图与 U4 tool
 * 结果图共用同一翻译）：URL 走原生 url 块；data URL 可视格式走
 * base64 块；不可视格式/未解析引用（att-* 等）只回注记，绝不把
 * 未解析引用裸发上游。 */
function anthropicImageRef(ref: string): { block?: Record<string, unknown>; note?: string } {
  if (/^https?:\/\//.test(ref)) {
    return { block: { type: "image", source: { type: "url", url: ref } } };
  }
  const dataImage = parseDataImageRef(ref);
  if (dataImage && MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(dataImage.mediaType)) {
    return {
      block: {
        type: "image",
        source: { type: "base64", media_type: dataImage.mediaType, data: dataImage.base64 },
      },
    };
  }
  if (dataImage) return { note: unviewableImageNote(dataImage.mediaType) };
  return { note: attachedImageNote(ref) };
}

/** 统一消息列 → Anthropic 线消息列＋system 分段（内部真源）。
 * deferDynamic（T-230 U3，C-4；U4 第三段扩到全部动态块＋系统
 * 动态段）：cacheSegment="dynamic" 的 user 动态区块（槽位/
 * resident/turn/project/research/social）与 system 动态段不进
 * messages 主列/system 字段，单独回 dynamicMessages——调用方
 * 把它们拼在历史之后、断点只打历史末尾，动态内容逐 step/run
 * 变化不再作废历史前缀缓存。语义位置变化明示：动态区块从
 * 历史前挪到历史后（注记的 recency 位置，离当前轮更近）；
 * system 动态段从 system 字段降为历史后的 user 注记块（与槽位
 * 块同待遇——它本就是逐 run 召回/意图/情绪注记，不是恒定
 * 系统指令；权威性靠段内框定语维持）。内容逐字不变、动态块
 * 彼此相对序不变。非 promptCache 路径 deferDynamic=false，
 * 顺序与角色逐字不变。 */
function convertAnthropicRequest(
  request: UnifiedRequest,
  session?: WireNameSession,
  options: { deferDynamic?: boolean } = {},
): {
  systemParts: AnthropicSystemPart[];
  messages: Record<string, unknown>[];
  dynamicMessages: Record<string, unknown>[];
} {
  const names = session ?? createWireNameSession(collectRequestToolNames(request));
  const systemParts: AnthropicSystemPart[] = [];
  const messages: Record<string, unknown>[] = [];
  const dynamicMessages: Record<string, unknown>[] = [];
  const pushUserBlocks = (blocks: Record<string, unknown>[]) => {
    const last = messages[messages.length - 1];
    if (last && last.role === "user" && Array.isArray(last.content)) {
      (last.content as Record<string, unknown>[]).push(...blocks);
    } else {
      messages.push({ role: "user", content: blocks });
    }
  };
  for (const message of request.messages) {
    if (message.role === "system") {
      if (message.content) {
        if (options.deferDynamic && message.cacheSegment === "dynamic") {
          // 系统动态段 defer（U4 第三段）：历史后 user 注记块，
          // 不进 system 字段、不进缓存前缀（见函数头语义明示）。
          dynamicMessages.push({
            role: "user",
            content: [{ type: "text", text: message.content }],
          });
        } else {
          systemParts.push({
            text: message.content,
            ...(message.cacheSegment ? { cacheSegment: message.cacheSegment } : {}),
          });
        }
      }
      continue;
    }
    if (message.role === "tool") {
      // tool_result 必须挂在 user 轮里；连续的工具结果合并进同一轮。
      // U4：isError→is_error 线位；已解析图片块（data URL/URL，
      // 网关解析缝注入）使 content 改块数组（text＋image）；无图
      // 块维持字符串形（压缓存字节变化面）。未解析 att 引用不发
      // 上游——正文已有 ref 注记行则不重复拼注记。
      const imageBlocks: Record<string, unknown>[] = [];
      const notes: string[] = [];
      for (const block of message.contentBlocks ?? []) {
        if (block.type !== "image-ref") continue;
        const translated = anthropicImageRef(block.ref);
        if (translated.block) imageBlocks.push(translated.block);
        else if (translated.note && !message.content.includes(block.ref)) {
          notes.push(translated.note);
        }
      }
      const text = notes.length ? `${message.content}\n${notes.join("\n")}` : message.content;
      pushUserBlocks([
        {
          type: "tool_result",
          tool_use_id: message.toolCallId ?? "",
          ...(message.isError ? { is_error: true } : {}),
          content: imageBlocks.length
            ? [{ type: "text", text }, ...imageBlocks]
            : text,
        },
      ]);
      continue;
    }
    if (message.role === "assistant") {
      const blocks: Record<string, unknown>[] = [];
      // 思考块回送（MF-16 硬口径）：逐块按原序置于本轮之首、原样
      // 带回——redacted 块带 data、普通块带 signature；无签名的块
      // 不回送（见文件头纪律）。块序在本框架统一形态里归一到轮首
      // （与 text/tool_use 的既有归一同法），块间相对顺序不变。
      for (const block of message.thinkingBlocks ?? []) {
        if (block.redactedData !== undefined) {
          blocks.push({ type: "redacted_thinking", data: block.redactedData });
        } else if (block.signature) {
          blocks.push({ type: "thinking", thinking: block.text, signature: block.signature });
        }
      }
      if (message.content) blocks.push({ type: "text", text: message.content });
      for (const call of message.toolCalls ?? []) {
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: names.encode(call.name),
          input: call.arguments,
        });
      }
      if (blocks.length === 0) blocks.push({ type: "text", text: "" });
      messages.push({ role: "assistant", content: blocks });
      continue;
    }
    // user：文本＋图片引用。URL 引用走原生 url image 块；data
    // URL（上传内联的真图）走原生 base64 image 块真图入链
    // （1.6.3 P1 修复——此前一律降级成文本注记、还把 base64
    // 正文塞进注记，BYOK 真 Anthropic 钥用户发的图等于没发）；
    // data URL 但格式不可视（avif 等）降级为短注记明说看不到，
    // 不发上游必 400 的块；其余引用（upload id 等）维持注记。
    const blocks: Record<string, unknown>[] = [];
    const imageBlocks: Record<string, unknown>[] = [];
    const notes: string[] = [];
    for (const ref of message.imageRefs ?? []) {
      const translated = anthropicImageRef(ref);
      if (translated.block) imageBlocks.push(translated.block);
      else if (translated.note) notes.push(translated.note);
    }
    blocks.push(...imageBlocks);
    const text = notes.length ? `${message.content}\n${notes.join("\n")}` : message.content;
    blocks.push({ type: "text", text });
    const target =
      options.deferDynamic && message.cacheSegment === "dynamic"
        ? dynamicMessages
        : messages;
    target.push({ role: "user", content: blocks });
  }
  return {
    systemParts,
    messages,
    dynamicMessages,
  };
}

/** 统一消息列 → Anthropic 线消息列＋system（纯函数，契约用例锁定）。 */
export function toAnthropicMessages(
  request: UnifiedRequest,
  session?: WireNameSession,
): { system?: string; messages: Record<string, unknown>[] } {
  const { systemParts, messages } = convertAnthropicRequest(request, session);
  return {
    ...(systemParts.length ? { system: systemParts.map((part) => part.text).join("\n\n") } : {}),
    messages,
  };
}

/**
 * 历史末尾断点（提示缓存阶段 1）：给最后一条消息的最后一个可缓存
 * 块打 ephemeral 断点——上一回合末尾写入的缓存成为本回合更长前缀
 * 的真前缀，滚动断点逐回合前移是官方前缀缓存的通行用法。思考块
 * （thinking/redacted_thinking）不可打断点，逆序跳过；无可打块或
 * 无消息时不打。就地改传入的线消息列（调用方本地副本）。
 */
function applyHistoryBreakpoint(messages: Record<string, unknown>[]): void {
  const CACHEABLE = new Set(["text", "tool_result", "tool_use", "image"]);
  const last = messages[messages.length - 1];
  if (!last || !Array.isArray(last.content)) return;
  const blocks = last.content as Record<string, unknown>[];
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i]!;
    if (typeof block.type === "string" && CACHEABLE.has(block.type)) {
      blocks[i] = { ...block, cache_control: { type: "ephemeral" } };
      return;
    }
  }
}

/** 统一请求 → Messages API 请求体（纯函数，契约用例锁定）。 */
export function buildAnthropicBody(
  model: string,
  request: UnifiedRequest,
  stream: boolean,
  options: AnthropicBodyOptions = {},
): Record<string, unknown> {
  const names = options.session ?? createWireNameSession(collectRequestToolNames(request));
  const { systemParts, messages, dynamicMessages } = convertAnthropicRequest(
    request,
    names,
    { deferDynamic: Boolean(options.promptCache) },
  );
  const body: Record<string, unknown> = {
    model,
    max_tokens: request.maxOutputTokens ?? anthropicDefaultMaxTokens(model),
    messages,
    stream,
  };
  if (systemParts.length) {
    const systemText = systemParts.map((part) => part.text).join("\n\n");
    if (!options.promptCache) {
      body.system = systemText;
    } else {
      // promptCache：system 改块数组（一源段一块）。dynamic 段已
      // 在 convert 阶段 defer 到历史后（不在 systemParts 里）；
      // 断点打在最后一个 stable 段末尾，无分段标记时退回拆分前
      // 口径：断点打在（合并后的）末块上。无 system 时不打。
      const lastStable = systemParts.reduce(
        (acc, part, index) => (part.cacheSegment === "stable" ? index : acc),
        -1,
      );
      const breakpointIndex = lastStable >= 0 ? lastStable : systemParts.length - 1;
      body.system = systemParts.map((part, index) => ({
        type: "text",
        text: part.text,
        ...(index === breakpointIndex ? { cache_control: { type: "ephemeral" } } : {}),
      }));
    }
  }
  if (options.promptCache) {
    // 历史末尾断点（与 system/tools 断点合计 ≤3，官方上限 4）。
    // 动态区块拼在断点之后（U3 C-4）：逐 step 变化不进缓存前缀。
    applyHistoryBreakpoint(messages);
    if (dynamicMessages.length) messages.push(...dynamicMessages);
  }
  if (request.tools?.length) {
    const tools: Record<string, unknown>[] = request.tools.map((tool) => ({
      name: names.encode(tool.name),
      ...(tool.description ? { description: tool.description } : {}),
      input_schema: sanitizeSchema(tool.parameters, "anthropic").schema, /* loopcont36 */
    }));
    if (options.promptCache) {
      // 断点只打在末位工具：缓存前缀以最后一个断点收尾，前面的
      // 工具定义随前缀一并入缓存，不逐个打点。
      const last = tools[tools.length - 1]!;
      tools[tools.length - 1] = { ...last, cache_control: { type: "ephemeral" } };
    }
    body.tools = tools;
  }
  if (request.toolChoice) {
    body.tool_choice =
      request.toolChoice === "auto"
        ? { type: "auto" }
        : request.toolChoice === "none"
          ? { type: "none" }
          : request.toolChoice === "required"
            ? { type: "any" }
            : { type: "tool", name: names.encode(request.toolChoice.name) };
  }
  if (request.parallelToolCalls === false && body.tool_choice && typeof body.tool_choice === "object")
    (body.tool_choice as Record<string, unknown>).disable_parallel_tool_use = true; /* loopcont36 */
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.topP !== undefined) body.top_p = request.topP;
  const thinkingConfig = anthropicThinkingConfig(model, request);
  if (thinkingConfig.thinking) body.thinking = thinkingConfig.thinking;
  const jsonFields40 = anthropicJsonFields40({
    responseFormat: request.responseFormat,
    jsonSchema: request.responseJsonSchema,
    jsonModeFact: options.jsonModeFact,
  });
  if (thinkingConfig.outputConfig || Object.keys(jsonFields40).length)
    body.output_config = { ...(thinkingConfig.outputConfig ?? {}), ...jsonFields40 };
  return body;
}

/** Messages API 回执 → 统一结果（纯函数，契约用例锁定）。 */
export function parseAnthropicResult(json: unknown, session?: WireNameSession): UnifiedResult {
  const root = (json ?? {}) as Record<string, unknown>;
  const content = Array.isArray(root.content) ? root.content : [];
  let text = "";
  let reasoning = "";
  const thinkingBlocks: UnifiedThinkingBlock[] = [];
  const toolCalls: UnifiedToolCall[] = [];
  for (const raw of content as Record<string, unknown>[]) {
    if (raw.type === "text" && typeof raw.text === "string") {
      text += raw.text;
    } else if (raw.type === "thinking") {
      // 思考块：摘要文本（可为空＝omitted）＋签名成对保存，缺一
      // 不可回送。签名非字符串时如实不记（回送时该块被略过）。
      const blockText = typeof raw.thinking === "string" ? raw.thinking : "";
      thinkingBlocks.push({
        text: blockText,
        ...(typeof raw.signature === "string" ? { signature: raw.signature } : {}),
      });
      reasoning += blockText;
    } else if (raw.type === "redacted_thinking") {
      thinkingBlocks.push({
        text: "",
        ...(typeof raw.data === "string" ? { redactedData: raw.data } : {}),
      });
    } else if (raw.type === "tool_use") {
      const input =
        raw.input && typeof raw.input === "object" && !Array.isArray(raw.input)
          ? (raw.input as Record<string, unknown>)
          : {};
      const wireName = typeof raw.name === "string" ? raw.name : "";
      toolCalls.push({
        id: typeof raw.id === "string" ? raw.id : "",
        name: wireName ? (session ? session.decode(wireName) : wireName) : "",
        arguments: input,
      });
    }
  }
  const result: UnifiedResult = {
    text,
    toolCalls,
    finishReason: typeof root.stop_reason === "string" ? root.stop_reason : "unknown",
    rawUsage: root.usage ?? null,
    citations: [],
    observations: reasoningObservations(thinkingBlocks),
  };
  if (reasoning) {
    result.reasoningContent = reasoning;
    result.reasoningSource = "anthropic/chat";
  }
  if (thinkingBlocks.length) result.thinkingBlocks = thinkingBlocks;
  if (typeof root.id === "string") result.responseId = root.id;
  return result;
}

/**
 * 从调用上下文取 promptCache 意图，成形为 buildAnthropicBody 的可选项
 * （未表态时不带该键，与 exactOptionalPropertyTypes 纪律一致）。字段
 * 由网关侧加进 AdapterCallContext（已按注册表 context-cache-managed 门控），
 * 本轨只消费。
 */
function promptCacheOption(ctx: AdapterCallContext): { promptCache?: boolean } {
  return ctx.promptCache !== undefined ? { promptCache: ctx.promptCache } : {};
}

export function createAnthropicAdapter(): VendorAdapter {
  const headers = (ctx: AdapterCallContext): Record<string, string> => ({
    ...(ctx.apiKey ? { "x-api-key": ctx.apiKey } : {}),
    "anthropic-version": ANTHROPIC_VERSION,
    ...(ctx.extraHeaders ?? {}),
  });
  return {
    vendor: "anthropic",
    track: "chat",
    officialBaseUrl: ANTHROPIC_BASE_URL,

    async complete(model, request, ctx, transport, baseUrl) {
      const names = createWireNameSession(collectRequestToolNames(request));
      const { json } = await transport.postJson(`${baseUrl}/messages`, transportInit(headers(ctx), buildAnthropicBody(model, request, false, {
        session: names,
        ...promptCacheOption(ctx),
        jsonModeFact: getCompatFacts(factsKey({ baseUrl, model, apiKey: ctx.apiKey }))?.jsonMode === true,
      }), ctx));
      return parseAnthropicResult(json, names);
    },

    async *stream(model, request, ctx, transport, baseUrl) {
      const names = createWireNameSession(collectRequestToolNames(request));
      const body = buildAnthropicBody(model, request, true, {
        session: names,
        ...promptCacheOption(ctx),
        jsonModeFact: getCompatFacts(factsKey({ baseUrl, model, apiKey: ctx.apiKey }))?.jsonMode === true,
      });
      let text = "";
      let reasoning = "";
      let finishReason = "unknown";
      let rawUsage: unknown = null;
      let responseId: string | undefined;
      // 工具调用按 content block index 分槽累积 input_json_delta，
      // 与其他轨一致：只在 done 结果里以完整调用出现。
      interface PartialCall {
        id: string;
        name: string;
        argsText: string;
      }
      const partials = new Map<number, PartialCall>();
      // 思考块按 content block index 分槽累积：thinking_delta 拼
      // 摘要文本、signature_delta 在块收尾前单独到达签名（官方流式
      // 序列），redacted_thinking 块在 content_block_start 即整块
      // 到达（只有 data、无增量）。
      const thinkSlots = new Map<number, UnifiedThinkingBlock>();
      for await (const line of transport.postLines(`${baseUrl}/messages`, transportInit(headers(ctx), body, ctx))) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice("data:".length).trim();
        if (!payload || payload === "[DONE]") continue;
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (event.type === "message_start") {
          const message = (event.message ?? {}) as Record<string, unknown>;
          if (typeof message.id === "string") responseId = message.id;
          if (message.usage) rawUsage = message.usage;
        } else if (event.type === "content_block_start") {
          const index = typeof event.index === "number" ? event.index : 0;
          const block = (event.content_block ?? {}) as Record<string, unknown>;
          if (block.type === "tool_use") {
            partials.set(index, {
              id: typeof block.id === "string" ? block.id : "",
              name: typeof block.name === "string" ? block.name : "",
              argsText: "",
            });
          } else if (block.type === "thinking") {
            thinkSlots.set(index, {
              text: typeof block.thinking === "string" ? block.thinking : "",
              ...(typeof block.signature === "string" ? { signature: block.signature } : {}),
            });
          } else if (block.type === "redacted_thinking") {
            thinkSlots.set(index, {
              text: "",
              ...(typeof block.data === "string" ? { redactedData: block.data } : {}),
            });
          }
        } else if (event.type === "content_block_delta") {
          const index = typeof event.index === "number" ? event.index : 0;
          const delta = (event.delta ?? {}) as Record<string, unknown>;
          if (delta.type === "text_delta" && typeof delta.text === "string" && delta.text) {
            text += delta.text;
            yield { type: "text-delta", text: delta.text };
          } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string" && delta.thinking) {
            reasoning += delta.thinking;
            const slot = thinkSlots.get(index);
            if (slot && slot.redactedData === undefined) slot.text += delta.thinking;
            yield { type: "reasoning-delta", text: delta.thinking };
          } else if (delta.type === "signature_delta" && typeof delta.signature === "string") {
            const slot = thinkSlots.get(index);
            if (slot && slot.redactedData === undefined) slot.signature = delta.signature;
          } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
            const slot = partials.get(index);
            if (slot) slot.argsText += delta.partial_json;
          }
        } else if (event.type === "message_delta") {
          const delta = (event.delta ?? {}) as Record<string, unknown>;
          if (typeof delta.stop_reason === "string") finishReason = delta.stop_reason;
          if (event.usage) {
            const prior = (rawUsage ?? {}) as Record<string, unknown>;
            rawUsage = { ...prior, ...(event.usage as Record<string, unknown>) };
          }
        } else if (event.type === "error") {
          const error = (event.error ?? {}) as Record<string, unknown>;
          throw new AccessError(
            "upstream-stream-error",
            `anthropic stream error: ${typeof error.message === "string" ? error.message : "unknown"}`,
            { retryable: error.type === "overloaded_error" },
          );
        }
      }
      const thinkingBlocks: UnifiedThinkingBlock[] = [...thinkSlots.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, block]) => block);
      const observations: UnifiedResult["observations"] = reasoningObservations(thinkingBlocks);
      const toolCalls: UnifiedToolCall[] = [];
      for (const slot of partials.values()) {
        let args: Record<string, unknown> = {};
        if (slot.argsText.trim()) {
          const fixed39 = repairToolArgs39(slot.argsText); /* loopcont39 */
          if (fixed39) {
            args = fixed39.args;
            if (fixed39.repaired) observations.push({ kind: "tool-args-normalized", detail: `tool ${slot.name} arguments repaired` });
          } else {
            observations.push({ kind: "tool-args-unparseable", detail: `tool ${slot.name}` });
          }
        }
        toolCalls.push({
          id: slot.id,
          name: slot.name ? names.decode(slot.name) : "",
          arguments: args,
        });
      }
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
        result.reasoningSource = "anthropic/chat";
      }
      if (thinkingBlocks.length) result.thinkingBlocks = thinkingBlocks;
      if (responseId) result.responseId = responseId;
      yield { type: "done", result };
    },
  };
}
