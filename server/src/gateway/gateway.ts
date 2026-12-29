// 自研轻网关（定版裁决 3，与内核同进程）：上层唯一出网面。
// 职责：路由、failover（同模型重试耗尽→换 key→有序链切换，轮次内整请求
// 重发；吸收 FCC 语义的设计、独立实现）、限流预算闸、计费信号归一、
// 直连兜底；一切尝试/切换/降级/拒绝/计费入事件日志且只记元数据
// （威胁面 T-2-03/T-2-05/T-2-12：凭据与正文永不入日志）。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { verifyRuntime } from "../access/probing.js";
import { ensureCapabilityEvidence } from "../access/capability-runtime.js";
import {
  AccessError,
  type HttpTransport,
  type UnifiedChunk,
  type UnifiedContentBlock,
  type UnifiedMessage,
  type UnifiedRequest,
  type UnifiedResult,
  type VendorAdapter,
} from "../access/types.js";
import { attachedImageNote } from "../access/image-refs.js";
import type { CapabilityRegistry } from "../access/capabilities.js";
import { countApiKeys, keyRef, resolveApiKey, VENDOR_SPECS } from "../access/vendors.js";
import { runWithCredEndpoints } from "../access/domain-allowlist.js";
import { RATE_LIMIT_WAIT_CAP_MS } from "../access/http.js";
import {
  isAuthError,
  isQuotaError,
  keyFingerprint,
  type KeyQuotaLedger,
  type KeyQuotaLimits,
} from "../access/key-ledger.js";
import { normalizeUsage, BillingLedger, type UsageDialect } from "./billing.js";
import { BudgetGate, GatewayDeniedError, type BudgetLimits } from "./budget.js";
// Token 估算真尺（T-230 U3）：口径真源 access/token-estimate.ts，
// 预算预检与循环压缩/Ollama 预检同源，不许再分叉一把尺。
export { estimateRequestTokens } from "../access/token-estimate.js";
import { estimateRequestTokens } from "../access/token-estimate.js";

export interface CallContext {
  userId: string;
  botId: string;
  runId: string;
  /** 事件日志分片键；缺省用 "gateway"。 */
  sessionId?: string;
}

export interface ChainEntry {
  /**
   * 条目 id（503 真兜底批，装配侧可选）：链内唯一标识，servedBy
   * 归因与 fallbackUsed 判定（served 条目 id ≠ 链首条目 id）以此
   * 为准；缺省时网关/引擎按链下标派生 `entry-<index>`。
   */
  id?: string;
  vendor: string;
  track: string;
  model: string;
  /** 起始 key 序号（缺省 0）；换 key 在同型号内先于跨型号切换。 */
  keyIndex?: number;
  /** 同 key 重试次数（不含首次），缺省 2。 */
  maxRetries?: number;
  /**
   * 实例级附加请求头（非敏感标识，如千帆 appid）：随调用穿入
   * AdapterCallContext.extraHeaders，由适配器合并出网。
   */
  headers?: Record<string, string>;
  /**
   * run 级凭据覆盖（T-108 托管结合批，见 access/model-cred.ts）：
   * 本条目自带 key 时，网关只用它出网——不查 credentialResolver、
   * 不查 env、不进 key 账本（账本是平台钥池的账，不记用户钥的
   * 指纹）。值只随链在进程内传递，永不入日志/事件：日志与计费
   * 只记 ref＝`<vendor>#run-cred`。缺省＝现行 env/解析器路径，
   * 行为逐字不变。
   */
  apiKey?: string;
  /**
   * run 级端点覆盖：优先于 baseUrlOverrides 与适配器官方端点
   * （openai-compatible 凭据与 anthropic 凭据的 baseUrl 由此入网关）。
   */
  baseUrl?: string;
  /**
   * 用量方言（用量口径批）：本条目凭据的 usage 口径标记，随
   * servedBy 与计费条目入账——归一与对账都按它走（见 billing.ts
   * 的 UsageDialect 注记）。缺省缺席＝官方口径，行为逐字不变。
   */
  usageDialect?: UsageDialect;
}

export type RouteConfig =
  | ChainEntry[]
  | ((ctx: CallContext, request: UnifiedRequest) => ChainEntry[]);

/** U4 工具结果图解析面：att-* 引用→字节（装配侧接 AttachmentStore
 * 读面）。返回 undefined＝引用已失效（LRU 清理等），网关降级注记。 */
export type ToolImageResolver = (
  ref: string,
) => { bytes: Uint8Array; mediaType?: string } | undefined;

export interface GatewayConfig {
  log: EventLog;
  adapters: ReadonlyMap<string, VendorAdapter>;
  transport: HttpTransport;
  routes: RouteConfig;
  budgetLimits?: BudgetLimits;
  registry?: CapabilityRegistry;
  /** vendor/track → base 改写（自托管/测试）：装配期应已过 launcher 校验。 */
  baseUrlOverrides?: Readonly<Record<string, string>>;
  /** 每尝试超时（毫秒），缺省 60000。 */
  timeoutMs?: number;
  /**
   * 首 token 截止（毫秒），缺省 12000；<=0 或非有限数＝禁用。
   * 仅流式尝试且其后还有替代（下一 key plan 或下一 chain entry）
   * 时武装：截止内无首块则中止本次尝试并切下一替代，不走同 key
   * 重试；无替代时不武装（让原传输超时口径走完）。
   */
  firstTokenDeadlineMs?: number;
  /** 直连兜底预设：路由层故障时直连该条目（仍过预算/计费/日志）。 */
  directFallback?: ChainEntry;
  env?: NodeJS.ProcessEnv;
  /**
   * 宿主凭据解析缝（批 7）：对给定 vendor 返回权威密钥集时（插件供应商），
   * 网关以此为准、不再查 VENDOR_SPECS/env；返回 undefined 表示该 vendor
   * 不归解析器管（内置六家走原路径，行为不变）。密钥值只在调用上下文
   * 短暂出现并纳入错误文本脱敏集，永不入日志。
   */
  credentialResolver?: (vendor: string) => readonly string[] | undefined;
  /**
   * key 级额度账本＋冷却（T-84）：注入则每条目出网前按账本过滤
   * key（冷却/停用/四维无余量者跳过、全灭响亮报错不裸发），分发/
   * 撞限/成功三点记账并产出 per-key 归因。缺省不启用（既有装配
   * 行为不变）。账本只认 key 指纹，明文永不入账本。
   */
  keyLedger?: KeyQuotaLedger;
  /** 各 vendor 的四维上限声明（喂账本 register；未声明的维度不记）。 */
  keyQuotas?: Readonly<Record<string, KeyQuotaLimits>>;
  /**
   * U4 工具结果图解析缝：出网前按链能力（tool-result-image）把
   * att-* 图片块解析成 data URL 注入副本。缺席＝注记降级（降级
   * 必留痕 gateway/degraded）。装配序上附件面晚于网关建成时用
   * attachToolImageResolver 晚绑定（与 attachMediaPublisher 同例）。
   */
  toolImageResolver?: ToolImageResolver;
  /** 退避函数（可注入，测试置零）。 */
  backoffMs?: (attempt: number) => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ServedBy {
  vendor: string;
  track: string;
  model: string;
  keyRef: string;
  chainIndex: number;
  attempts: number;
  direct: boolean;
  /** 实际 served 的条目 id（ChainEntry.id，缺省按下标派生）。 */
  entryId: string;
  /**
   * 本条目 served 之前最近一次失败的结构化留痕（503 真兜底批）：
   * 仅当本次成功之前发生过失败尝试时带——供上层派生
   * fallbackReason（主通道失败的 failureClass），不含任何文本。
   */
  priorError?: { code: string; status?: number };
  /**
   * 实际 served 条目的用量方言（用量口径批）：自 ChainEntry 透传，
   * 供引擎层把口径盖到 result 上、循环侧归一同口径（见
   * gateway-engine.ts）。缺席＝官方口径。
   */
  usageDialect?: UsageDialect;
  /**
   * 实际 served 条目的执行形态（T-230 U2，R3 收口）：网关逐条目
   * ensure 证据后派生，随 servedBy 回传引擎层盖到 result 上——
   * 循环据此发现 failover 异形态并在下一步切换消费口径。无注册
   * 表时缺席（形态未知，循环维持装配形态）。
   */
  executionForm?: "tools" | "text-protocol" | "chat-only" | "codeagent" | "fim-only";
  /**
   * 实际 served 条目的已登记上下文窗口（T-230 U3 双家复核采纳）：
   * 仅 context-window 能力为 supported（明示窗口）时带——partial
   * 的实证下限不带，防把探针下限当全窗收紧阈值。循环据此在
   * failover 到小窗口模型时收紧压缩阈值（只收紧不放宽）。
   */
  contextWindowTokens?: number;
}

/** 条目 id 的唯一派生口：装配侧 id 优先，缺省按链下标。 */
export function chainEntryId(entry: ChainEntry, index: number): string {
  return entry.id ?? `entry-${index}`;
}

export interface GatewayResult {
  result: UnifiedResult;
  servedBy: ServedBy;
}

/** 一把 key 的出网计划（值只在 execute 栈内短暂存在；账本与日志只见 ref/指纹）。 */
interface KeyPlan {
  index: number;
  apiKey: string | undefined;
  ref: string;
  keyId: string;
  /** run 级凭据（ChainEntry.apiKey）：不进 key 账本的任何记账面。 */
  cred: boolean;
}

// loopcont31: transient (503/429/5xx/network) retry spacing. The old
// 100/200ms ladder burned all attempts inside ~2s of an overloaded
// provider, so a brief overload always became a terminal RUN_ERROR.
// 800ms -> 1.6s -> 3.2s (cap 8s) + jitter gives the provider room;
// attempt count is unchanged (entry.maxRetries, default 2).
export const transientBackoffMs = (attempt: number, rand: () => number = Math.random): number =>
  Math.min(8000, 800 * 2 ** Math.max(0, attempt)) + Math.floor(rand() * 250);
const defaultBackoff = (attempt: number): number => transientBackoffMs(attempt);
const defaultSleep = (ms: number): Promise<void> =>
  ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

export class Gateway {
  readonly ledger = new BillingLedger();
  private readonly config: GatewayConfig;
  private readonly budget: BudgetGate;
  private toolImageResolver: ToolImageResolver | undefined;

  constructor(config: GatewayConfig) {
    this.config = config;
    this.budget = new BudgetGate(config.budgetLimits ?? {});
    this.toolImageResolver = config.toolImageResolver;
  }

  /** U4 解析面晚绑定（附件面在装配序上后于网关建成时用）。 */
  attachToolImageResolver(resolver: ToolImageResolver): void {
    this.toolImageResolver = resolver;
  }

  /**
   * U4 工具结果图解析缝（每条链出网前执行，failover 换链按新链
   * 能力重判，不在 loop 预解析）：tool 消息的图片块按本条目
   * tool-result-image 能力判定——usable 才把 att-* 经解析面转
   * data URL 注入副本（copy-on-write，历史消息不改）；不可用/
   * 解析面缺席/引用失效（LRU 已清）→ 图片块从副本剥除、正文
   * 补注记（已有 ref 注记行不重复拼）＋ gateway/degraded 留痕
   * （reason 扩：tool-result-image-unsupported /
   * tool-image-resolver-unavailable / tool-image-attachment-missing）。
   * 已解析形态（data URL/URL）同样过能力门：不可用一律降级，
   * 不许绕过注册表裸发。无图片块时原样返回（零字节变化）。
   */
  private resolveToolResultImages(
    ctx: CallContext,
    entry: ChainEntry,
    request: UnifiedRequest,
  ): UnifiedRequest {
    const hasToolImages = request.messages.some(
      (message) =>
        message.role === "tool" &&
        message.contentBlocks?.some((block) => block.type === "image-ref"),
    );
    if (!hasToolImages) return request;
    const verdict = this.config.registry?.lookup(
      entry.vendor,
      entry.track,
      entry.model,
      "tool-result-image",
    );
    const usable = verdict?.usable ?? false;
    const degraded = new Map<string, number>();
    const noteDegraded = (reason: string) =>
      degraded.set(reason, (degraded.get(reason) ?? 0) + 1);
    const messages = request.messages.map((message): UnifiedMessage => {
      if (
        message.role !== "tool" ||
        !message.contentBlocks?.some((block) => block.type === "image-ref")
      ) {
        return message;
      }
      const blocks: UnifiedContentBlock[] = [];
      const notes: string[] = [];
      for (const block of message.contentBlocks) {
        if (block.type !== "image-ref") {
          blocks.push(block);
          continue;
        }
        if (!usable) {
          noteDegraded("tool-result-image-unsupported");
          if (!message.content.includes(block.ref)) notes.push(attachedImageNote(block.ref));
          continue;
        }
        if (!block.ref.startsWith("att-")) {
          // 已解析形态（data URL/URL）：能力已放行，原样随行。
          blocks.push(block);
          continue;
        }
        if (!this.toolImageResolver) {
          noteDegraded("tool-image-resolver-unavailable");
          if (!message.content.includes(block.ref)) notes.push(attachedImageNote(block.ref));
          continue;
        }
        let resolved: ReturnType<ToolImageResolver>;
        try {
          resolved = this.toolImageResolver(block.ref);
        } catch {
          resolved = undefined;
        }
        if (!resolved) {
          noteDegraded("tool-image-attachment-missing");
          if (!message.content.includes(block.ref)) notes.push(attachedImageNote(block.ref));
          continue;
        }
        const mediaType = resolved.mediaType ?? block.mediaType ?? "image/png";
        blocks.push({
          ...block,
          ref: `data:${mediaType};base64,${Buffer.from(resolved.bytes).toString("base64")}`,
          mediaType,
        });
      }
      const content = notes.length ? `${message.content}\n${notes.join("\n")}` : message.content;
      // text 块与正文同源：注记补进正文时同步首个 text 块投影。
      const synced = blocks.map((block, index) =>
        index === 0 && block.type === "text" ? { ...block, text: content } : block,
      );
      return { ...message, content, contentBlocks: synced };
    });
    for (const [reason, imageCount] of degraded) {
      this.append(ctx, EventTypes.GatewayDegraded, {
        vendor: entry.vendor,
        track: entry.track,
        model: entry.model,
        capability: "tool-result-image",
        reason,
        // 即时降级（本次请求已按降级形出网）：applied 恒 true，
        // 与 runtime-readback 的「建议/已生效」口径统一。
        applied: true,
        imageCount,
        ...(verdict ? { state: verdict.state } : {}),
        ...(verdict?.reason ? { verdictReason: verdict.reason } : {}),
      });
    }
    return { ...request, messages };
  }

  private sessionOf(ctx: CallContext): string {
    return ctx.sessionId ?? "gateway";
  }

  private actorOf(ctx: CallContext): { userId: string; botId: string } {
    return { userId: ctx.userId, botId: ctx.botId };
  }

  private append(ctx: CallContext, type: string, data: Record<string, unknown>): void {
    this.config.log.append(this.sessionOf(ctx), type, data, this.actorOf(ctx));
  }

  /** 已知 key 值集合（脱敏用）：本次调用解析过的全部 key。 */
  private scrub(text: string, secrets: ReadonlySet<string>): string {
    let out = text;
    for (const secret of secrets) {
      if (secret) out = out.split(secret).join("***");
    }
    return out;
  }

  private resolveChain(ctx: CallContext, request: UnifiedRequest): ChainEntry[] {
    const routes = this.config.routes;
    const chain = typeof routes === "function" ? routes(ctx, request) : routes;
    if (!chain?.length) throw new AccessError("route-empty", "gateway: route resolved to an empty chain");
    return chain;
  }

  private baseFor(entry: ChainEntry, adapter: VendorAdapter): string {
    // run 级端点覆盖最优先（openai-compatible 凭据的 baseUrl）。
    if (entry.baseUrl) return entry.baseUrl;
    return this.config.baseUrlOverrides?.[`${entry.vendor}/${entry.track}`] ?? adapter.officialBaseUrl;
  }

  /** 入站门鉴权拒绝的入账面（inbound.ts 调用；拒绝本身不触达上游）。 */
  recordDoorDenial(door: string, reason: string, principal?: { userId?: string; botId?: string }): void {
    this.config.log.append(
      "gateway",
      EventTypes.GatewayDenied,
      { door, reason, at: "inbound-auth" },
      { userId: principal?.userId ?? "anonymous", botId: principal?.botId ?? "anonymous" },
    );
  }

  /**
   * 入站客户端 tools 子集整形降级的入账面（T-230 U4 第三段，
   * inbound.ts 调用）：降级逐条落 mcp/schema-subset（door 标
   * 来源门），与 MCP/插件注册期整形同一事件同一形状。
   */
  recordSchemaSubset(
    door: string,
    degradations: readonly { tool: string; path: string; keyword: string; action: string }[],
    principal: { userId: string; botId: string },
    sessionId: string,
  ): void {
    if (!degradations.length) return;
    this.config.log.append(
      sessionId,
      EventTypes.McpSchemaSubset,
      { door, degradations: degradations.map((d) => ({ ...d, schema: "input" })) },
      { userId: principal.userId, botId: principal.botId },
    );
  }

  async chat(request: UnifiedRequest, ctx: CallContext): Promise<GatewayResult> {
    const outcome = await this.execute(request, ctx, false);
    if (outcome.kind !== "done") throw new Error("gateway: unexpected stream outcome for chat()");
    return outcome.value;
  }

  /** 入站门专用：链由 model 引用逐请求决定（覆写构造期路由）。 */
  async chatWithChain(
    request: UnifiedRequest,
    ctx: CallContext,
    chain: ChainEntry[],
  ): Promise<GatewayResult> {
    const outcome = await this.execute(request, ctx, false, chain);
    if (outcome.kind !== "done") throw new Error("gateway: unexpected stream outcome for chat()");
    return outcome.value;
  }

  /** 入站门专用流式（批 5 修复批补）：链由 model 引用逐请求决定。 */
  async *chatStreamWithChain(
    request: UnifiedRequest,
    ctx: CallContext,
    chain: ChainEntry[],
  ): AsyncIterable<UnifiedChunk> {
    const outcome = await this.execute(request, ctx, true, chain);
    if (outcome.kind !== "stream") throw new Error("gateway: unexpected outcome for chatStream()");
    yield* outcome.iterable;
  }

  /**
   * 流式：首块到达前的可重试失败可切换（轮次内整请求重发）；已出流后的
   * 失败不切换、整轮报错（FCC 亦未文档化流式续流，本批不冒充，见威胁面
   * 遗留风险 2）。
   */
  async *chatStream(request: UnifiedRequest, ctx: CallContext): AsyncIterable<UnifiedChunk> {
    const outcome = await this.execute(request, ctx, true);
    if (outcome.kind !== "stream") throw new Error("gateway: unexpected outcome");
    yield* outcome.iterable;
  }

  private async execute(
    request: UnifiedRequest,
    ctx: CallContext,
    streaming: boolean,
    chainOverride?: ChainEntry[],
  ): Promise<
    | { kind: "done"; value: GatewayResult }
    | { kind: "stream"; iterable: AsyncIterable<UnifiedChunk> }
  > {
    if (!ctx.userId || !ctx.botId || !ctx.runId) {
      throw new GatewayDeniedError(
        "missing-attribution",
        "gateway: userId/botId/runId are all required (fail-closed)",
      );
    }
    const estimated = estimateRequestTokens(request);
    try {
      this.budget.preCheck(ctx, estimated);
    } catch (error) {
      if (error instanceof GatewayDeniedError) {
        this.append(ctx, EventTypes.GatewayDenied, { code: error.code, at: "budget-precheck" });
      }
      throw error;
    }

    const secrets = new Set<string>();
    let direct = false;
    let chain: ChainEntry[] | undefined;
    if (chainOverride?.length) {
      chain = chainOverride;
    }
    try {
      chain ??= this.resolveChain(ctx, request);
    } catch (error) {
      if (!this.config.directFallback) {
        this.budget.release(ctx, estimated);
        throw error;
      }
      direct = true;
      chain = [this.config.directFallback];
      this.append(ctx, EventTypes.GatewayDirectFallback, {
        reason: "route-resolution-failed",
        detail: this.scrub(error instanceof Error ? error.message : String(error), secrets),
      });
    }

    let lastError: unknown;
    let totalAttempts = 0;
    try {
      for (let chainIndex = 0; chainIndex < chain.length; chainIndex++) {
        const entry = chain[chainIndex]!;
        const adapter = this.config.adapters.get(`${entry.vendor}/${entry.track}`);
        if (!adapter) {
          if (!direct && this.config.directFallback) {
            direct = true;
            const fallback = this.config.directFallback;
            this.append(ctx, EventTypes.GatewayDirectFallback, {
              reason: "adapter-missing",
              vendor: entry.vendor,
              track: entry.track,
            });
            chain = [...chain.slice(0, chainIndex), fallback, ...chain.slice(chainIndex + 1)];
            chainIndex--;
            continue;
          }
          throw new AccessError("adapter-missing", `gateway: no adapter for ${entry.vendor}/${entry.track}`);
        }
        const spec = VENDOR_SPECS[entry.vendor];
        // run 级凭据（托管结合批）：条目自带 key 时整段 env/解析器
        // 解析跳过——只用这把钥出网，且平台钥连查都不查（不进本次
        // 调用的 secrets/计划，防串钥的第一道闸）。缺省路径逐字不变。
        const credKey = entry.apiKey;
        const resolvedKeys =
          credKey === undefined ? this.config.credentialResolver?.(entry.vendor) : undefined;
        const keyCount =
          credKey !== undefined
            ? 1
            : resolvedKeys !== undefined
              ? resolvedKeys.length
              : spec?.local
                ? 1
                : Math.max(0, countApiKeys(entry.vendor, this.config.env));
        const startKey = entry.keyIndex ?? 0;
        if (credKey === undefined && !spec?.local && keyCount === 0) {
          this.append(ctx, EventTypes.GatewayRequest, {
            vendor: entry.vendor,
            track: entry.track,
            model: entry.model,
            chainIndex,
            outcome: "missing-credential",
          });
          lastError = new AccessError(
            "missing-credential",
            resolvedKeys !== undefined
              ? `gateway: host credential resolver returned no key for vendor "${entry.vendor}" (fail-closed)`
              : `gateway: no credential in env for vendor "${entry.vendor}" (fail-closed)`,
          );
          continue;
        }
        const keyIndexes: number[] = [];
        if (credKey !== undefined) keyIndexes.push(0);
        else for (let k = startKey; k < Math.max(keyCount, startKey + 1); k++) keyIndexes.push(k);

        // —— key 账本过滤（T-84）：先把每把 key 解析成计划（值只在
        // 本地短暂出现），账本按指纹判可用性；冷却/停用/无余量的
        // key 不进尝试循环。全灭＝响亮报错（keys-unavailable），
        // 绝不静默降级成无 key 直发。run 级凭据不走本段（见下）。
        const allPlans: KeyPlan[] = keyIndexes.map((keyIndex) => {
          if (credKey !== undefined) {
            secrets.add(credKey);
            return {
              index: 0,
              apiKey: credKey,
              ref: `${entry.vendor}#run-cred`,
              keyId: keyFingerprint(credKey),
              cred: true,
            };
          }
          const apiKey =
            resolvedKeys !== undefined
              ? resolvedKeys[keyIndex]
              : spec?.local
                ? resolveApiKey(entry.vendor, 0, this.config.env)
                : resolveApiKey(entry.vendor, keyIndex, this.config.env);
          if (apiKey) secrets.add(apiKey);
          return {
            index: keyIndex,
            apiKey,
            ref: keyRef(entry.vendor, keyIndex),
            keyId: apiKey ? keyFingerprint(apiKey) : keyRef(entry.vendor, keyIndex),
            cred: false,
          };
        });
        let keyPlans = allPlans;
        const keyLedger = this.config.keyLedger;
        if (keyLedger && !spec?.local && credKey === undefined) {
          const quotas = this.config.keyQuotas?.[entry.vendor] ?? {};
          for (const plan of allPlans) keyLedger.register(plan.keyId, quotas);
          keyPlans = allPlans.filter((plan) => keyLedger.canServe(plan.keyId, estimated));
          if (keyPlans.length === 0) {
            this.append(ctx, EventTypes.GatewayRequest, {
              vendor: entry.vendor,
              track: entry.track,
              model: entry.model,
              chainIndex,
              outcome: "keys-unavailable",
            });
            lastError = new AccessError(
              "keys-unavailable",
              `gateway: all ${allPlans.length} key(s) for vendor "${entry.vendor}" are in cooldown, disabled, or out of quota (fail-closed; no keyless fallback)`,
              { retryable: false },
            );
            continue;
          }
        }

        // 缓存意图（TTFT 批 B）：registry 在场时按
        // context-cache-managed 门控计算本 entry 的提示缓存意图
        // （U4 第二段拆形：只托管断点家下发，auto 家自动前缀
        // 无消费面不下发）；可用才下发，不可用/无 registry 则
        // 不带（行为逐字不变）。
        // T-230 U1 能力证据懒触发：条目缺失/过期/tool-calling
        // unknown 时先跑探针组定级（探测优先、先验兜底），新鲜
        // 先验零探针直用——生产当红路径不发额外调用。探测失败
        // 不落账、能力保持 fail-closed，本次请求照常尝试（形态
        // 按现证据派生）。cred 条目包端点作用域探（同尝试口径）。
        let executionForm: string | undefined;
        let servedContextWindowTokens: number | undefined;
        if (this.config.registry !== undefined) {
          const firstPlan = keyPlans[0];
          const runEnsure = () =>
            ensureCapabilityEvidence({
              registry: this.config.registry!,
              adapter,
              transport: this.config.transport,
              target: { vendor: entry.vendor, track: entry.track, model: entry.model },
              baseUrl: this.baseFor(entry, adapter),
              ...(firstPlan?.apiKey ? { apiKey: firstPlan.apiKey } : {}),
              ...(entry.headers ? { headers: entry.headers } : {}),
            });
          const ensured = firstPlan?.cred
            ? await runWithCredEndpoints([this.baseFor(entry, adapter)], runEnsure)
            : await runEnsure();
          executionForm = ensured.form;
          if (
            ensured.entry?.capabilities["context-window"] === "supported" &&
            ensured.entry.contextWindowTokens !== undefined
          ) {
            servedContextWindowTokens = ensured.entry.contextWindowTokens;
          }
          if (ensured.status === "probed" || ensured.status === "probe-failed") {
            this.append(ctx, EventTypes.CapabilityProbe, {
              vendor: entry.vendor,
              track: entry.track,
              model: entry.model,
              status: ensured.status,
              form: ensured.form,
              ...(ensured.detail
                ? { detail: this.scrub(ensured.detail, secrets).slice(0, 200) }
                : {}),
            });
          }
          if (ensured.form === "fim-only") {
            lastError = new AccessError(
              "capability-unsupported",
              `gateway: ${entry.vendor}/${entry.track}/${entry.model} is completion-only (fim-only); it cannot serve chat requests`,
              { retryable: false },
            );
            continue;
          }
        }
        // T-230 U1/U2 形态整形：非 tools 形态不许带原生工具定义出门
        // （chat-only/codeagent/text-protocol 档剥 tools/toolChoice/
        // hostedTools；text-protocol 的工具面由循环以文本协议段呈现、
        // 调用由循环侧解析器接住走同一管线，网关只保证原生面不误发）。
        let shapedRequest = request;
        if (executionForm !== undefined && executionForm !== "tools") {
          const {
            tools: _tools,
            toolChoice: _toolChoice,
            hostedTools: _hostedTools,
            ...rest
          } = request;
          // 历史里的 tool 轮一并中和为 user 文本：剥了工具定义却
          // 留 tool 角色块，厂商对称校验会整轮 400（双家复核）。
          // text-protocol 形态的结果本就是 tool_result 文本块，原样
          // 作 user 消息即协议回读形，不再叠 [tool result] 前缀。
          // assistant 的结构化 toolCalls 同步剥除（U2 双家复核
          // E-1）：适配器会把它们渲染成 tool_use/tool_calls 块，
          // 无工具定义时厂商对称校验同样 400；调用意图已在
          // assistant prose 与 tool_result 回读里成对呈现。
          shapedRequest = {
            ...rest,
            messages: rest.messages.map((message) => {
              if (message.role === "tool") {
                const { toolCallId: _toolCallId, ...toolRest } = message;
                return {
                  ...toolRest,
                  role: "user" as const,
                  content:
                    executionForm === "text-protocol"
                      ? message.content
                      : `[tool result] ${message.content}`,
                };
              }
              if (message.toolCalls?.length) {
                const { toolCalls: _toolCalls, ...assistantRest } = message;
                return assistantRest;
              }
              return message;
            }),
          };
        }

        // U4 解析缝：整形之后、尝试之前，按本条目能力判定（换链
        // 重判；同条目重试不重复解析/留痕）。
        shapedRequest = this.resolveToolResultImages(ctx, entry, shapedRequest);

        const promptCache =
          this.config.registry !== undefined
            ? this.config.registry.lookup(entry.vendor, entry.track, entry.model, "context-cache-managed").usable
            : false;

        for (const plan of keyPlans) {
          const keyIndex = plan.index;
          const apiKey = plan.apiKey;
          const ref = plan.ref;
          const keyId = plan.keyId;
          const maxRetries = entry.maxRetries ?? 2;
          let authRetried35 = false; /* loopcont35: one same-key 401 retry per plan */
          let unknownRetried36 = false; /* loopcont36: unknown class one backoff retry, no budget */
          for (let attempt = 0; attempt <= maxRetries; attempt++) {
            totalAttempts++;
            this.append(ctx, EventTypes.GatewayRequest, {
              vendor: entry.vendor,
              track: entry.track,
              model: entry.model,
              keyRef: ref,
              chainIndex,
              attempt,
              streaming,
            });
            // run 级凭据不记账本（平台钥池的账不碰用户钥指纹）。
            if (!plan.cred) {
              keyLedger?.noteDispatch(keyId, estimated, {
                sessionId: this.sessionOf(ctx),
                runId: ctx.runId,
              });
            }
            // 首 token 截止武装判定（TTFT 批 B）：仅流式、截止
            // 有效、且本 plan 之后还有替代（下一 key plan 或下一
            // chain entry）时才武装；无替代不武装。
            const deadlineRaw = this.config.firstTokenDeadlineMs ?? 12000;
            const deadlineEnabled = Number.isFinite(deadlineRaw) && deadlineRaw > 0;
            const planPos = keyPlans.indexOf(plan);
            const hasAlternative =
              planPos >= 0 && (planPos + 1 < keyPlans.length || chainIndex + 1 < chain.length);
            const firstTokenDeadlineMs =
              streaming && deadlineEnabled && hasAlternative ? deadlineRaw : undefined;
            const firstTokenAbort = firstTokenDeadlineMs !== undefined ? new AbortController() : undefined;
            // 调用方取消信号（T-147）：与首 token 截止信号合并下发
            // ——任一触发都中止出网请求。请求未带信号时与此前逐字
            // 一致（只有截止信号或无信号）。
            const mergedSignal =
              request.signal && firstTokenAbort
                ? AbortSignal.any([request.signal, firstTokenAbort.signal])
                : (request.signal ?? firstTokenAbort?.signal);
            const callCtx = {
              ...(apiKey ? { apiKey } : {}),
              ...(entry.headers ? { extraHeaders: entry.headers } : {}),
              ...(promptCache ? { promptCache: true } : {}),
              timeoutMs: this.config.timeoutMs ?? 60000,
              ...(mergedSignal ? { signal: mergedSignal } : {}),
            };
            // 尝试体抽闭包：cred 尝试要在凭据端点作用域内执行（见下）。
            const attemptBody = async () => {
              /* D58: ServedBy 构造原非流式/流式逐字双副本（各 27 行），
                 收口为尝试内闭包——只在原构造点调用（非流式 complete
                 后、流式首块后），捕获变量在尝试内不被改写，字段/
                 键序/条件展开逐字不变。 */
              const servedByOf = (): ServedBy => ({
                vendor: entry.vendor,
                track: entry.track,
                model: entry.model,
                keyRef: ref,
                chainIndex,
                attempts: totalAttempts,
                direct,
                entryId: chainEntryId(entry, chainIndex),
                ...(entry.usageDialect ? { usageDialect: entry.usageDialect } : {}),
                ...(executionForm !== undefined
                  ? { executionForm: executionForm as NonNullable<ServedBy["executionForm"]> }
                  : {}),
                ...(servedContextWindowTokens !== undefined
                  ? { contextWindowTokens: servedContextWindowTokens }
                  : {}),
                ...(lastError instanceof AccessError
                  ? {
                      priorError: {
                        code: lastError.code,
                        ...(lastError.status !== undefined
                          ? { status: lastError.status }
                          : {}),
                      },
                    }
                  : {}),
              });
              if (!streaming) {
                const result = await adapter.complete(
                  entry.model,
                  shapedRequest,
                  callCtx,
                  this.config.transport,
                  this.baseFor(entry, adapter),
                );
                const servedBy = servedByOf();
                this.settleSuccess(ctx, entry, ref, result, estimated, request, plan.cred ? undefined : keyId);
                return { kind: "done", value: { result, servedBy } } as const;
              }
              // 流式：急切拉取首块——首块到达前的失败仍在本尝试的 catch 内，
              // 可按同一链逻辑重试/切换；首块之后失败不切换（整轮报错）。
              // 传输守卫的出网校验发生在首拉时，仍在本次尝试的作用域内。
              const iterator = adapter
                .stream(entry.model, shapedRequest, callCtx, this.config.transport, this.baseFor(entry, adapter))
                [Symbol.asyncIterator]();
              let first: IteratorResult<UnifiedChunk>;
              if (firstTokenDeadlineMs !== undefined && firstTokenAbort) {
                const firstPromise = iterator.next();
                let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                  first = await Promise.race([
                    firstPromise,
                    new Promise<never>((_resolve, reject) => {
                      timer = setTimeout(() => {
                        firstTokenAbort.abort();
                        // 吞掉首拉迟到的 settle，避免未处理拒绝。
                        void firstPromise.then(
                          () => {},
                          () => {},
                        );
                        reject(
                          new AccessError(
                            "first-token-timeout",
                            `gateway: no first token within ${firstTokenDeadlineMs}ms`,
                            { retryable: true },
                          ),
                        );
                      }, firstTokenDeadlineMs);
                    }),
                  ]);
                } finally {
                  if (timer !== undefined) clearTimeout(timer);
                }
              } else {
                first = await iterator.next();
              }
              const streamServedBy = servedByOf();
              const wrapped = this.wrapStream(
                iterator,
                first,
                ctx,
                entry,
                ref,
                estimated,
                request,
                plan.cred ? undefined : keyId,
                plan.cred ? secrets : undefined,
                streamServedBy,
              );
              return { kind: "stream", iterable: wrapped } as const;
            };
            try {
              // 凭据端点定向放行（2026-11-18 政策定版）：cred 尝试把
              // 本条目的端点（baseFor 口径）声明给传输守卫——守卫在
              // 静态名单之外只认这个精确公网主机，私网/回环/链路
              // 本地恒拦（见 access/domain-allowlist.ts 文件头）。
              // env 尝试不设作用域，出网行为逐字不变。
              return await (plan.cred
                ? runWithCredEndpoints([this.baseFor(entry, adapter)], attemptBody)
                : attemptBody());
            } catch (error) {
              // 调用方取消（T-147）：请求信号已 abort＝调用方明确
              // 弃单——不重试、不换 key/链、不记撞限/鉴权账，直接
              // 以 caller-aborted 收口（外层 catch 释放预算预留后
              // 原样上抛）。本次尝试没有产出结果，自然不落 usage：
              // 「超时即弃」的调用方（如意图结构化）不再为丢弃的
              // 结果付费。
              if (request.signal?.aborted) {
                throw new AccessError("caller-aborted", "gateway: caller aborted the request", {
                  retryable: false,
                });
              }
              lastError = error;
              const accessError =
                error instanceof AccessError
                  ? error
                  : new AccessError("upstream-network", error instanceof Error ? error.message : String(error), { retryable: true });
              // 撞限记账（T-84）：额度类错误让该 key 进冷却，后续请求
              // 的账本过滤会自动跳过它换下一把；普通错误不连坐。
              if (keyLedger && !plan.cred && isQuotaError(accessError)) {
                keyLedger.noteRateLimited(keyId, {
                  sessionId: this.sessionOf(ctx),
                  runId: ctx.runId,
                });
              }
              // 鉴权失败记账（批二十 MF-10）：401 是凭据级事实不是请求
              // 级事实——账本停用该 key 待凭据变更；凭据不对、拿同一
              // 把 key 重试必然再 401，故不走重试：有下一把 key 就记
              // failover 后 break 换 key，有下一链条目就换链；都没有
              // 则落到下面的原语义抛错（key 已停用，后续请求会在递交
              // 前被账本过滤挡下）。**400 类不在此列**：普通 4xx 不
              // 连坐、不冷却、不停用（核销裁定明文不采 400 计冷却）。
              // T-194（2026-12-02）：换钥/换链的推进不再被 !plan.cred
              // 挡住——run 级凭据组（站点逐 run 下发）首条 401 时旧代码
              // 直接落到下方 throw、整组陪葬，「单钥失效不死轮」对托管
              // 面不成立。账本停用仍只管 env 池钥（凭据组是一次性下发
              // 集合，停用记账在站点侧）；推进本身与凭据来源无关。
              if (isAuthError(accessError)) {
                if (keyLedger && !plan.cred) {
                  keyLedger.noteAuthFailure(keyId, {
                    sessionId: this.sessionOf(ctx),
                    runId: ctx.runId,
                  });
                }
                const authNextPlan = keyPlans[keyPlans.indexOf(plan) + 1];
                const authNextKey = authNextPlan?.index;
                if (authNextKey !== undefined) {
                  this.append(ctx, EventTypes.GatewayFailover, {
                    reason: this.scrub(accessError.code, secrets),
                    from: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: ref },
                    to: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: keyRef(entry.vendor, authNextKey) },
                    scope: "key",
                  });
                  break;
                }
                if (chainIndex + 1 < chain.length) {
                  const next = chain[chainIndex + 1]!;
                  this.append(ctx, EventTypes.GatewayFailover, {
                    reason: this.scrub(accessError.code, secrets),
                    from: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: ref },
                    to: { vendor: next.vendor, track: next.track, model: next.model },
                    scope: "chain",
                  });
                  break;
                }
                /* loopcont34: a single own-key 401 can be a transient
                   upstream auth flake (same key worked minutes before
                   and after) — retry the SAME key once after a short
                   backoff before declaring the key rejected. A second
                   401 is the explicit auth failure. Env pool keys keep
                   the ledger semantics above (no same-key retry). */
                /* loopcont35: loop34 gated on attempt===0, so a 401 that
                   arrived AFTER a 503/rate/network retry (the queue-resend
                   shape) never retried and判死 a working key. One retry
                   per plan at any attempt, not consuming retry budget. */
                if (plan.cred && !authRetried35 && !request.signal?.aborted) {
                  authRetried35 = true;
                  attempt = Math.max(-1, attempt - 1);
                  await Promise.race([
                    (this.config.sleep ?? defaultSleep)(1200),
                    ...(request.signal ? [new Promise<void>((resolve) => {
                      if (request.signal!.aborted) resolve();
                      else request.signal!.addEventListener("abort", () => resolve(), { once: true });
                    })] : []),
                  ]);
                  if (request.signal?.aborted) throw new AccessError("caller-aborted", "gateway: caller aborted the request", { retryable: false });
                  continue;
                }
              }
              /* loopcont36: unknown 类（无明示信号）瞬时优先——同钥匙
                 退避重试一次不吃预算，仍败才落终局；不默认怪钥匙。 */
              if (!accessError.retryable && accessError.providerClass === "unknown"
                  && !unknownRetried36 && !request.signal?.aborted) {
                unknownRetried36 = true;
                attempt = Math.max(-1, attempt - 1);
                await Promise.race([
                  (this.config.sleep ?? defaultSleep)(1200),
                  ...(request.signal ? [new Promise<void>((resolve) => {
                    if (request.signal!.aborted) resolve();
                    else request.signal!.addEventListener("abort", () => resolve(), { once: true });
                  })] : []),
                ]);
                if (request.signal?.aborted) throw new AccessError("caller-aborted", "gateway: caller aborted the request", { retryable: false });
                continue;
              }
              if (!accessError.retryable) {
                // run 级凭据：直抛的错误文本先过脱敏集再出网关——
                // 上游错误体可能回显凭据，本路径按红线在此收口
                // （env 路径维持原样：其错误语义由既有面负责）。
                if (plan.cred) {
                  throw new AccessError(accessError.code, this.scrub(accessError.message, secrets), {
                    ...(accessError.status !== undefined ? { status: accessError.status } : {}),
                    retryable: false,
                    ...(accessError.providerClass ? { providerClass: accessError.providerClass } : {}),
                    ...(accessError.repairAction ? { repairAction: accessError.repairAction } : {}),
                    ...(accessError.repairParam ? { repairParam: accessError.repairParam } : {}),
                  });
                }
                throw accessError;
              }
              // 首 token 截止（TTFT 批 B）：不走同 key 重试，直接
              // break 换下一 key/下一 chain entry（与重试耗尽同路），
              // failover 事件带 abandoned 标记。
              const isFirstTokenTimeout = accessError.code === "first-token-timeout";
              if (!isFirstTokenTimeout && attempt < maxRetries) {
                // 限流等待（稳定性修复批，2026-11-23）：错误带上游
                // 明示的 retryAfterMs 时按它等（封顶 30s），不许用
                // 亚秒退避在上游窗口内连试——Fable 限流回 403＋
                // 「19 秒后重试」，旧口径 2 秒烧完三次重试整单死。
                const backoff = (this.config.backoffMs ?? defaultBackoff)(attempt);
                const hinted = accessError.retryAfterMs;
                const delay =
                  hinted !== undefined
                    ? Math.max(backoff, Math.min(hinted, RATE_LIMIT_WAIT_CAP_MS))
                    : backoff;
                await Promise.race([
                  (this.config.sleep ?? defaultSleep)(delay),
                  ...(request.signal ? [new Promise<void>((resolve) => {
                    if (request.signal!.aborted) resolve();
                    else request.signal!.addEventListener("abort", () => resolve(), { once: true });
                  })] : []),
                ]); /* loopcont31: stop interrupts the backoff wait */
                if (request.signal?.aborted) throw new AccessError("caller-aborted", "gateway: caller aborted the request", { retryable: false });
                continue;
              }
              // 当前 key 重试耗尽（或首 token 截止）：先换 key（同型号），再换链条目。
              const nextPlan = keyPlans[keyPlans.indexOf(plan) + 1];
              const nextKey = nextPlan?.index;
              if (nextKey !== undefined) {
                this.append(ctx, EventTypes.GatewayFailover, {
                  reason: this.scrub(accessError.code, secrets),
                  ...(isFirstTokenTimeout ? { abandoned: "first-token-timeout" } : {}),
                  from: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: ref },
                  to: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: keyRef(entry.vendor, nextKey) },
                  scope: "key",
                });
              } else if (chainIndex + 1 < chain.length) {
                const next = chain[chainIndex + 1]!;
                this.append(ctx, EventTypes.GatewayFailover, {
                  reason: this.scrub(accessError.code, secrets),
                  ...(isFirstTokenTimeout ? { abandoned: "first-token-timeout" } : {}),
                  from: { vendor: entry.vendor, track: entry.track, model: entry.model, keyRef: ref },
                  to: { vendor: next.vendor, track: next.track, model: next.model },
                  scope: "chain",
                });
              }
              break; // 出 key 循环，进下一 key/下一条目
            }
          }
        }
      }
    } catch (error) {
      this.budget.release(ctx, estimated);
      throw error;
    }
    this.budget.release(ctx, estimated);
    throw new AccessError(
      "failover-exhausted",
      `gateway: failover chain exhausted (last error: ${
        lastError instanceof Error ? this.scrub(lastError.message, secrets) : String(lastError)
      })`,
      { retryable: false },
    );
  }

  /** 流式续接：透传剩余块；done 时结算，中途失败/放弃时释放预留。 */
  private wrapStream(
    iterator: AsyncIterator<UnifiedChunk>,
    first: IteratorResult<UnifiedChunk>,
    ctx: CallContext,
    entry: ChainEntry,
    ref: string,
    estimated: number,
    request: UnifiedRequest,
    keyId?: string,
    // run 级凭据时传入本次调用的脱敏集：流中途错误（含上游回显
    // 凭据的错误帧）出网关前先脱敏，与非流式直抛路径同口径。
    scrubSecrets?: ReadonlySet<string>,
    // 本条目的 servedBy 归因（503 真兜底批）：done 块出网关时挂
    // 上——流式路径没有 GatewayResult 容器，归因只能随 done 块走。
    servedBy?: ServedBy,
  ): AsyncIterable<UnifiedChunk> {
    const gateway = this;
    return {
      async *[Symbol.asyncIterator]() {
        let settled = false;
        /* loopcont32: race each next() against caller abort — a
           transport/provider that ignores abort (batched chunks)
           must not hold the run's terminal for seconds after stop. */
        const next32 = async (): Promise<IteratorResult<UnifiedChunk>> => {
          if (!request.signal) return iterator.next();
          if (request.signal.aborted) {
            void iterator.return?.().catch(() => {});
            throw new AccessError("caller-aborted", "gateway: caller aborted the request", { retryable: false });
          }
          let onAbort: (() => void) | undefined;
          try {
            return await Promise.race([
              iterator.next(),
              new Promise<never>((_resolve, reject) => {
                onAbort = () => {
                  void iterator.return?.().catch(() => {});
                  reject(new AccessError("caller-aborted", "gateway: caller aborted the request", { retryable: false }));
                };
                request.signal!.addEventListener("abort", onAbort, { once: true });
              }),
            ]);
          } finally {
            if (onAbort) request.signal.removeEventListener("abort", onAbort);
          }
        };
        try {
          let current = first;
          while (!current.done) {
            const chunk = current.value;
            if (chunk.type === "done") {
              gateway.settleSuccess(ctx, entry, ref, chunk.result, estimated, request, keyId);
              settled = true;
              yield servedBy ? { ...chunk, servedBy } : chunk;
              current = await next32();
              continue;
            }
            yield chunk;
            current = await next32();
          }
        } catch (error) {
          if (scrubSecrets) {
            throw new AccessError(
              error instanceof AccessError ? error.code : "upstream-network",
              gateway.scrub(error instanceof Error ? error.message : String(error), scrubSecrets),
              { retryable: false },
            );
          }
          throw error;
        } finally {
          if (!settled) gateway.budget.release(ctx, estimated);
        }
      },
    };
  }

  /** 成功结算：计费入账（raw 原样＋归一）＋预算结算＋回读校验钩子。 */
  private settleSuccess(
    ctx: CallContext,
    entry: ChainEntry,
    ref: string,
    result: UnifiedResult,
    estimated: number,
    request: UnifiedRequest,
    keyId?: string,
  ): void {
    const normalized = normalizeUsage(entry.vendor, result.rawUsage, entry.usageDialect);
    // key 账本成功记账（T-84）：清撞限连击＋归因记真实用量。
    if (keyId !== undefined) {
      this.config.keyLedger?.noteSuccess(keyId, normalized.totalTokens, {
        sessionId: this.sessionOf(ctx),
        runId: ctx.runId,
      });
    }
    // 掩盖型失败检测（T-31 F9）：云端厂商回了 200＋正文（或工具
    // 调用），归一 usage 却全 0——T-31 §8.3 实测的 MWAPI 形态即
    // 上游拒收请求（工具名非法）后以罐头文本冒充成功、状态码与
    // 正文都看不出问题。这类「成功」不许静默入账：落独立告警
    // 事件＋给结果挂观测＋usage 事件带 warning。本地厂商（Ollama
    // 计数形态不同）与真正空回复（无正文无调用）不在此列。
    const suspectMasked =
      !VENDOR_SPECS[entry.vendor]?.local &&
      normalized.totalTokens === 0 &&
      (result.text.trim().length > 0 || result.toolCalls.length > 0);
    if (suspectMasked) {
      if (!result.observations.some((o) => o.kind === "suspect-masked-failure")) {
        result.observations.push({
          kind: "suspect-masked-failure",
          detail: `vendor ${entry.vendor} returned content with zero usage`,
        });
      }
      this.append(ctx, EventTypes.GatewaySuspectMaskedFailure, {
        vendor: entry.vendor,
        track: entry.track,
        model: entry.model,
        keyRef: ref,
        finishReason: result.finishReason,
        textChars: result.text.length,
        toolCalls: result.toolCalls.length,
        hadTools: (request.tools?.length ?? 0) > 0,
      });
    }
    const billingEntry = {
      userId: ctx.userId,
      botId: ctx.botId,
      runId: ctx.runId,
      vendor: entry.vendor,
      track: entry.track,
      model: entry.model,
      keyRef: ref,
      raw: result.rawUsage,
      normalized,
      ...(entry.usageDialect ? { usageDialect: entry.usageDialect } : {}),
      time: Date.now(),
    };
    this.ledger.record(billingEntry);
    this.append(ctx, EventTypes.GatewayUsage, {
      vendor: entry.vendor,
      track: entry.track,
      model: entry.model,
      keyRef: ref,
      raw: result.rawUsage,
      normalized,
      ...(entry.usageDialect ? { usageDialect: entry.usageDialect } : {}),
      ...(suspectMasked
        ? { warning: "suspect-masked-failure" }
        : normalized.malformed
          ? { warning: "malformed-usage" }
          : {}),
    });
    this.budget.settle(ctx, estimated, normalized.totalTokens);
    // 运行时回读校验（探测第三层）：不符产出降级方向修正建议并
    // 入账（R9 接线后建议会被 lookup 消费：同键 count>=2 才
    // 生效）。事件载荷带 count/applied 标明「建议」还是「已
    // 生效」——单次观测的 gateway/degraded 是预告不是既成降级，
    // 消费面（bridge 注记）据 applied 区分文案口径。
    if (this.config.registry) {
      // 端点作用域：run 级凭据端点（entry.baseUrl，BYOK/中转）
      // 观测只留痕不登记共享注册表，防一家中转污染全租户能力
      // 判定（U1 R1 同族）；官方端点与运营者部署级覆盖
      // （baseUrlOverrides，运营者自选可信）照常登记。
      const adapter = this.config.adapters.get(`${entry.vendor}/${entry.track}`);
      const officialEndpoint = adapter !== undefined && !entry.baseUrl;
      const suggestions = verifyRuntime(this.config.registry, {
        vendor: entry.vendor,
        track: entry.track,
        model: entry.model,
        request,
        result,
        record: officialEndpoint,
      });
      for (const suggestion of suggestions) {
        this.append(ctx, EventTypes.AccessCorrection, {
          vendor: suggestion.vendor,
          track: suggestion.track,
          model: suggestion.model,
          capability: suggestion.capability,
          registered: suggestion.registered,
          observed: suggestion.observed,
          suggested: suggestion.suggested,
          count: suggestion.count ?? 1,
          applied: suggestion.applied ?? false,
          recorded: officialEndpoint,
        });
        this.append(ctx, EventTypes.GatewayDegraded, {
          vendor: entry.vendor,
          track: entry.track,
          model: entry.model,
          capability: suggestion.capability,
          from: suggestion.registered,
          to: suggestion.suggested,
          reason: "runtime-readback",
          count: suggestion.count ?? 1,
          applied: suggestion.applied ?? false,
          recorded: officialEndpoint,
        });
      }
    }
  }
}
