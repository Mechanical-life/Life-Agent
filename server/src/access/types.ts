// access 层统一线内模型：上层（网关/编排）只认这套形状，各家线协议差异
// 由 adapters 收敛。设计依据：定版 v2 §2.5、调研 R6 §⑤（能力挂在轨上、
// 协议细节接入层吸收）。实现自研。
import type { UsageDialect } from "../gateway/billing.js";

/**
 * 图片输入模式（T-29 B7，源 Aru 请求档案「图片输入四模式」）：
 * - inline：图片引用直接随消息发给模型（缺省口径）；
 * - vision-first：先经看图/OCR 槽位转成文本，模型只收文本
 *   （组装层变换，见循环的 ImageDescriber 缝）；
 * - both：转文本＋原图都给；
 * - mention-only：只告知模型有图（引用以文本注记出现），不发图。
 */
export type ImageInputMode = "inline" | "vision-first" | "both" | "mention-only";

/**
 * 统一思考块（批十八 R-9，源 MF-16）：Anthropic thinking 块的框架内
 * 载体。text 是厂商返回的**思考摘要**（display=summarized 的产物，
 * 永远不是原始思维链，呈现文案只许称「思考摘要」）；signature 是
 * 厂商签发的加密原文——只原样保存、只在历史回送时原样带回，不渲
 * 染、不改写、不入记忆正文（缺失或被改写会让多轮/工具续接 400 或
 * 断链，见 anthropic.ts 文件头纪律）；redactedData 是
 * redacted_thinking 块的不透明 data，同样只原样回传。其他轨只产
 * reasoningContent 字符串、不产本结构（无签名可回传，不编造）。
 */
export interface UnifiedThinkingBlock {
  /** 思考摘要文本（display=omitted 时为空串，块与签名仍在）。 */
  text: string;
  /** 厂商签名：只保存只回传，永不渲染/改写。 */
  signature?: string;
  /** redacted_thinking 的不透明数据：有此字段时 text 无意义。 */
  redactedData?: string;
}

/**
 * 统一内容块（T-230 U4 工具结果面结构化）：工具结果（及入站等价
 * 翻译）的结构化载体。text 块是正文片段；image-ref 块只带引用
 * （att-* 附件引用 / data URL / http(s) URL），像素本体永不进
 * 消息——att 引用在网关出网前按链能力解析成 data URL 注入副本，
 * 历史消息本身不改。untrusted＝内容来自外部工具（MCP/插件），
 * 与 ToolOutcome.untrusted 同源。
 */
export type UnifiedContentBlock =
  | { type: "text"; text: string }
  | { type: "image-ref"; ref: string; mediaType?: string; untrusted?: boolean };

/** 统一消息（框架内部形态，非任何一家的线协议）。 */
export interface UnifiedMessage {
  role: "system" | "user" | "assistant" | "tool";
  /**
   * 文本内容。不变量（U4 钉死）：content 恒为文本投影——有
   * contentBlocks 时等于全部 text 块拼接（现行正文，含 ref 注记
   * 行）；旧消费面只读 content 不受影响，块只作适配器增量信息。
   * 写入点必须同源生成 content 与块，不许双写漂移。
   */
  content: string;
  /**
   * tool 角色消息的失败标记（U4）：由 loop 按
   * outcome.status!=="ok" 派生（denied/error=true，ok 含
   * output-withheld=false）；不进 ToolOutcome（status 已是真源）。
   * 有线位的轨（Anthropic is_error）据此渲染，无线位的轨靠正文
   * 前缀保留。缺省＝未标记（存量历史/非 tool 消息）。
   */
  isError?: boolean;
  /**
   * 结构化内容块（U4）：主要挂 tool 消息（产图工具的图片块）。
   * 与 content 同源（见 content 不变量）；跨回合种子剥除本字段
   * 防陈图重送（seedHistoryFromEvents），isError 则保留。
   */
  contentBlocks?: UnifiedContentBlock[];
  /** 助手轮的思考内容（DeepSeek reasoning_content 等）：回送时必须原样带回。 */
  reasoningContent?: string;
  /**
   * reasoningContent 的来源轨（T-230 U3，C-8 收口）：产出该思考的
   * 适配器盖入，形如 "vendor/track"。回送门据此判定——只许把本
   * 轨自产的 reasoning 回送本轨；run 内跨轨 failover 时他轨思考
   * 摘要不得冒充本轨 reasoning_content 发出。缺席＝来源未知
   * （存量历史/入站客户端自带），按旧口径放行回送。
   */
  reasoningSource?: string;
  /**
   * 思考残签折叠标记（T-136）：本条 content 曾被 foldThinkResidue 折
   * 过（思考块已移入 reasoningContent）。仅供协议桥判断是否为流式
   * 已上屏文本补发 loop.thinkfold 校正事件，不回送厂商、不进线协议。
   */
  thinkFolded?: boolean;
  /** 助手轮的结构化思考块（Anthropic 轨）：回送时逐块原样带回。 */
  thinkingBlocks?: UnifiedThinkingBlock[];
  /**
   * 缓存分界标记（提示缓存阶段 1；T-230 U3 扩到动态区块，U4
   * 第三段收尾）：只是组装提示，不是语义字段。system 消息上
   * "stable"＝跨回合字节稳定的段（指纹与缓存断点只吃它）、
   * "dynamic"＝逐 run 可变的段。user 消息上 "dynamic"＝动态
   * 区块（槽位逐 step 重渲染；resident/turn/project/research/
   * social 跨 run 可变）。消费口径：仅 Anthropic promptCache
   * 路径据此把 dynamic 内容（system 动态段＋动态区块）挪到
   * 历史之后、断点之外；其余轨与关缓存路径忽略本字段（内容、
   * 角色与顺序逐字不变）。缺省＝未分段（断点口径与拆分前一致）。
   */
  cacheSegment?: "stable" | "dynamic";
  /** 助手轮发出的工具调用。 */
  toolCalls?: UnifiedToolCall[];
  /** tool 角色消息对应的调用 id。 */
  toolCallId?: string;
  /** 图片输入引用（托管文件 id 或数据引用，接入层按轨翻译）。 */
  imageRefs?: string[];
  /** 图片输入模式（缺省 inline；仅在 imageRefs 非空时有意义）。 */
  imageInputMode?: ImageInputMode;
}

export interface UnifiedToolCall {
  id: string;
  name: string;
  /** 已解析为对象的参数（Ollama 字符串形态在适配器内归一）。 */
  arguments: Record<string, unknown>;
  /** loopcont36: Gemini 3 thoughtSignature——只保存只回传，不渲染。 */
  thoughtSignature?: string;
}

export interface UnifiedToolDef {
  name: string;
  description?: string;
  /** JSON Schema（对象型）。 */
  parameters: Record<string, unknown>;
}

/**
 * 思考预算档位（T-29 B5，源 Aru 请求档案「思考预算分档」）：
 * 关/轻/中/高/极高五档，由各适配器映射到该家的原生参数——
 * 映射表在适配器内（openai-compatible 的 reasoning_effort/
 * thinking/enable_thinking、ollama 的 think），契约测试钉死。
 * 与 thinking 布尔的关系：reasoningEffort 出现时以它为准，
 * thinking 只作旧调用方的兼容回落。
 */
export type ReasoningEffort = "off" | "light" | "medium" | "high" | "max";

export interface UnifiedRequest {
  /** 框架会话 id（服务端会话轨的链键、日志分片键）。 */
  sessionId: string;
  messages: UnifiedMessage[];
  tools?: UnifiedToolDef[];
  toolChoice?: "auto" | "none" | "required" | { name: string };
  /** loopcont36: false 时串行工具调用（审批工具在场/已学不支持）。 */
  parallelToolCalls?: boolean;
  temperature?: number;
  /** 采样 top-p（T-84 批四十二，只增）：与 temperature 同纪律——
   * 出现才写进厂商 body（各轨字段名见各适配器），缺省不带。 */
  topP?: number;
  maxOutputTokens?: number;
  /** 是否要思考/推理内容（各轨按能力翻译，不支持时由注册表先行拒绝）。 */
  thinking?: boolean;
  /** 思考预算档位（T-29 B5）：出现时优先于 thinking 布尔。 */
  reasoningEffort?: ReasoningEffort;
  /** 要求 strict 工具 schema（DeepSeek 走 /beta 且全字段 required 改写）。 */
  strictTools?: boolean;
  /** loopcont38 JSON mode: structured sub-flows ask for a JSON object;
      adapters map to response_format / responseMimeType where the
      vendor supports it, tolerant parsing remains the fallback. */
  responseFormat?: "json";
  /** loopcont40: JSON schema for structured sub-flows. Only sent on
      tracks/facts that prove support (Anthropic facts-gated). */
  responseJsonSchema?: Record<string, unknown>;
  /** 托管内置工具（如 Qwen Responses 的 web_search）：与 tools 分开声明，便于互斥校验。 */
  hostedTools?: string[];
  /** 续聊提示：框架已维护全量历史；服务端会话轨可用此优化（见 session.ts）。 */
  serverSession?: { previousResponseId?: string };
  /** 调用方透传的请求指纹（前缀稳定性观测用，非必填）。 */
  prefixFingerprint?: string;
  /**
   * 调用方取消信号（T-147，只增）：网关把它与自身的首 token 截止
   * 信号合并后下发适配器 ctx.signal，出网请求随之中止；信号已
   * abort 时网关以 caller-aborted 短路收口——不重试、不换 key、
   * 不换链、不落 usage。供「调用方有明确时限、超时即弃」的场景
   * 使用（意图结构化超时取消）；缺省不带＝行为逐字不变。
   */
  signal?: AbortSignal;
}

export interface UnifiedCitation {
  title?: string;
  url: string;
  snippet?: string;
  /** native＝厂商原生引用；metadata＝搜索元数据转换；framework＝框架自拼（标注等级，不冒充原生）。 */
  level: "native" | "metadata" | "framework";
}

export interface UnifiedResult {
  text: string;
  reasoningContent?: string;
  /** reasoningContent 来源轨 "vendor/track"（T-230 U3）：适配器
   * parse 时盖入，随历史入账供回送门判定（见 UnifiedMessage）。 */
  reasoningSource?: string;
  /** 结构化思考块（Anthropic 轨）：随结果入历史，供下轮原样回送。 */
  thinkingBlocks?: UnifiedThinkingBlock[];
  toolCalls: UnifiedToolCall[];
  finishReason: string;
  /** 厂商原始 usage 原样保留（计费对账的真源），形状随厂商。 */
  rawUsage: unknown;
  /**
   * 本次调用实际 served 凭据的用量方言（用量口径批）：只有经网关
   * 出网的结果由引擎层据 servedBy 盖入（gateway-engine.ts），适配
   * 器直产的结果永不带。循环侧归一据此同口径，缺席＝官方口径。
   */
  usageDialect?: UsageDialect;
  /**
   * 本次调用实际 served 条目的执行形态（T-230 U2，R3 收口）：只有
   * 经网关出网的结果由引擎层据 servedBy 盖入。循环装配期烘焙的
   * 形态只对链首条目成立；failover 到异形态条目时，循环据此在
   * 下一步切换工具面/解析口径，不再拿旧形态消费新模型的输出。
   * 缺席＝未知（适配器直产/无注册表），循环维持装配形态。
   */
  executionForm?: "tools" | "text-protocol" | "chat-only" | "codeagent" | "fim-only";
  /**
   * 本次调用实际 served 条目的模型键 "vendor/track/model"（T-230
   * U3）：引擎层据 servedBy 盖入。循环估算锚定校准按模型族维护，
   * served 模型变化时重置乘子。缺席＝未知（适配器直产）。
   */
  servedModelKey?: string;
  /**
   * 本次调用实际 served 条目的已登记上下文窗口（T-230 U3）：
   * 引擎层据 servedBy 盖入，仅明示窗口（supported）时有值。
   * 循环据此在 failover 到小窗口模型时只收紧压缩阈值。
   */
  servedContextWindowTokens?: number;
  citations: UnifiedCitation[];
  /** 服务端会话轨返回的 response id（供 session.ts 续链）。 */
  responseId?: string;
  /** 适配器运行时观测（回读校验的输入：见 probing.ts）。 */
  observations: RuntimeObservation[];
}

export interface RuntimeObservation {
  kind:
    | "reasoning-present"
    | "reasoning-absent"
    /**
     * 思考块在、但摘要文本为空（display=omitted，批十八 R-9/MF-16）：
     * 合法常态不是故障——签名在、计费照常，呈现层收行即可，
     * 不得按 reasoning-absent 误报为「要求了思考却没思考」。
     */
    | "reasoning-omitted"
    /**
     * 本轮含 redacted_thinking 块（批十八 R-9/MF-17 四态之一）：
     * 内容被厂商安全隐去、只有不透明 data，呈现层只标状态不编造内容。
     */
    | "reasoning-redacted"
    | "tool-args-normalized"
    | "tool-args-unparseable"
    | "strict-echo"
    | "response-id-present"
    /**
     * 疑似掩盖型失败（T-31 F9）：云端回了 200＋正文，usage 却全 0
     * ——上游拒收请求（如工具名非法）后拿罐头文本冒充成功的签名。
     * 由网关结算面标记（见 gateway.ts），适配器本身不产此观测。
     */
    | "suspect-masked-failure"
    /** limits1: max 思考档（xhigh）被供应商拒绝、已诚实回落 high 重试。 */
    | "effort-fallback";
  detail?: string;
}

/** 流式增量块（统一形态）。 */
export type UnifiedChunk =
  | { type: "text-delta"; text: string }
  | { type: "reasoning-delta"; text: string }
  | { type: "tool-call"; call: UnifiedToolCall }
  | {
      type: "done";
      result: UnifiedResult;
      /**
       * 网关归因（503 真兜底批）：只有经网关出网的 done 块带
       * （适配器直产的块永不带）——流式路径无 GatewayResult 容
       * 器，servedBy 随 done 块回传引擎层。形状与 gateway 的
       * ServedBy 同构（结构化内联，避免类型循环）。
       */
      servedBy?: {
        vendor: string;
        track: string;
        model: string;
        keyRef: string;
        chainIndex: number;
        attempts: number;
        direct: boolean;
        entryId: string;
        priorError?: { code: string; status?: number };
        /** served 条目的用量方言（与 gateway 的 ServedBy 同构透传）。 */
        usageDialect?: UsageDialect;
        /** served 条目的执行形态（T-230 U2，与 ServedBy 同构透传）。 */
        executionForm?: "tools" | "text-protocol" | "chat-only" | "codeagent" | "fim-only";
        /** served 条目的已登记窗口（T-230 U3，与 ServedBy 同构透传）。 */
        contextWindowTokens?: number;
      };
    };

/** 适配器调用上下文：凭据按引用解析后的明文只在此短暂出现，永不入日志。 */
export interface AdapterCallContext {
  apiKey?: string;
  /**
   * 按调用注入的附加请求头（供应商实例级，如百度千帆的 appid 头）：
   * 由网关从 ChainEntry.headers 穿入，适配器合并进出网请求头；
   * 只放非敏感的实例标识，密钥永远只走 apiKey 通道。
   */
  extraHeaders?: Record<string, string>;
  /**
   * 提示缓存意图：网关按能力注册表 context-cache-managed 门控后
   * 下发的提示缓存意图（U4 第二段拆形，auto 家不下发），适配器
   * 按本轨形态渲染（Anthropic 轨打 cache_control 断点）；缺省
   * 不带＝行为不变。
   */
  promptCache?: boolean;
  /** 每次尝试的超时（毫秒）。 */
  timeoutMs: number;
  signal?: AbortSignal;
}

/** 出网传输请求 init（postJson/postLines 共用一形）。 */
export interface HttpTransportInit {
  headers: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
}

/**
 * 适配器出网 init 装配（D96 内部接缝，不进 access/index 公共面）：
 * 五轨十一站原逐字同形收口一份。headers/body 由调用方按原序求值后
 * 传入；此处只读 ctx.timeoutMs/signal，signal 缺省时不带键（与原
 * 条件展开逐字同），不读 apiKey 等其余字段。
 */
export function transportInit(
  headers: Record<string, string>,
  body: unknown,
  ctx: Pick<AdapterCallContext, "timeoutMs" | "signal">,
): HttpTransportInit {
  return {
    headers,
    body,
    timeoutMs: ctx.timeoutMs,
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  };
}

/** 出网传输抽象（可注入：测试以假传输/本地 mock server 驱动）。 */
export interface HttpTransport {
  postJson(
    url: string,
    init: HttpTransportInit,
  ): Promise<{ status: number; json: unknown; headers: Record<string, string> }>;
  /** 流式 POST：逐行产出（SSE 的 data 行或 NDJSON 行由适配器解释）。 */
  postLines(
    url: string,
    init: HttpTransportInit,
  ): AsyncIterable<string>;
}

/** 供应商适配器：一个（厂商×轨道）一个实现。 */
export interface VendorAdapter {
  readonly vendor: string;
  readonly track: string;
  /** 该轨的官方端点（允许清单校验与默认 base）。 */
  readonly officialBaseUrl: string;
  complete(
    model: string,
    request: UnifiedRequest,
    ctx: AdapterCallContext,
    transport: HttpTransport,
    baseUrl: string,
  ): Promise<UnifiedResult>;
  stream(
    model: string,
    request: UnifiedRequest,
    ctx: AdapterCallContext,
    transport: HttpTransport,
    baseUrl: string,
  ): AsyncIterable<UnifiedChunk>;
}

/** 网关/接入错误：带可分类的 code（failover 判定与日志原因码共用）。 */
export class AccessError extends Error {
  readonly code: string;
  readonly status?: number;
  /** 是否可重试/可切换（由 errors 分类给出，不由抛出点随意标）。 */
  retryable: boolean;
  /**
   * 上游明示的限流等待（毫秒，传输层按 Retry-After 头/错误体解析、
   * 已封顶，见 access/http.ts）：网关重试间隔据此等待，不许亚秒
   * 连试把上游给的窗口烧完。仅限流类错误携带，其余恒缺省。
   */
  readonly retryAfterMs?: number;
  /** loopcont36: compat 统一分类（compat.ts classifyProviderError）。 */
  readonly providerClass?: string;
  readonly repairAction?: string;
  readonly repairParam?: string;
  readonly repairRenameTo?: string;
  constructor(
    code: string,
    message: string,
    options: { status?: number; retryable?: boolean; retryAfterMs?: number; providerClass?: string; repairAction?: string; repairParam?: string; repairRenameTo?: string } = {},
  ) {
    super(message);
    this.name = "AccessError";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    this.retryable = options.retryable ?? false;
    if (options.retryAfterMs !== undefined) this.retryAfterMs = options.retryAfterMs;
    if (options.providerClass !== undefined) this.providerClass = options.providerClass;
    if (options.repairAction !== undefined) this.repairAction = options.repairAction;
    if (options.repairParam !== undefined) this.repairParam = options.repairParam;
    if (options.repairRenameTo !== undefined) this.repairRenameTo = options.repairRenameTo;
  }
}
