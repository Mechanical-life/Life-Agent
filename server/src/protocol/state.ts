// 共享状态（批 5）：服务端从事件日志投影出的会话文档——前端的一切
// 渲染都以它为准（STATE_SNAPSHOT 打底、STATE_DELTA 续传）。
// 纪律：投影是内核事件的纯折叠——同一日志在任何进程折叠出同一状态
// （断线重放与状态对平的根基）；投影只读日志、从不反写。
// 数据来源逐项可对平：消息出自 loop/message，工具状态/耗时/用户
// 面摘要与载荷出自 tool/*，计费出自 gateway/usage（经循环同款
// PriceBook 折算），终局用量以 loop/finished 的权威账面为准。工具
// 的原始参数与结果正文**不进投影**（2026-11-23 回复呈现批）：它
// 们是模型转录与内部细节，只存内核日志；投影只带人话摘要
// （argsSummary/summary）与剥离内部指引的结构化载荷（details）。
import type { SessionEvent } from "../kernel/events.js";
import { EventTypes } from "../kernel/events.js";
import { toolCallDisplaySummary } from "../tools/pipeline.js";
import type { NormalizedUsage } from "../gateway/billing.js";
import { costUsd, DEFAULT_PRICE_BOOK, type PriceBook } from "../kernel/loop/pricing.js";
import { applyPatch, type PatchOp } from "./jsonpatch.js";
import { marathonUsageFromFinished, mcpRunHealthFromFinished, servedUsageAttribution, type InterruptKind, type InterruptResolution } from "./events.js";
import type { BrowserActivityContent } from "../browser/activity.js";
import { zeroUsageTotals } from "../runtime/value-checks.js"; /* D169 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */

export interface MessageView {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  /** 答复缓存标记（T-84 第二波批十四，W2-14）：本条 assistant
   * 消息是缓存回放时带——answeredAt 为原答时刻，面板据此渲染
   * 「缓存答复·原答于…」标记行。出自 loop/cache-hit 投影。 */
  cacheNote?: { answeredAt: number };
  reasoningContent?: string;
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  toolCallId?: string;
  /** 随消息的图片引用与输入模式（T-29 B7；出自 loop/message 投影）。 */
  imageRefs?: string[];
  imageInputMode?: string;
  /** U4：tool 消息失败标记（用户面标失败；出自 loop/message）。 */
  isError?: boolean;
  /** U4：内容块计数（用户面标带图；只带计数不带图片本体/ref）。 */
  blockCount?: number;
  imageCount?: number;
}

export interface ToolCardBilling {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUsd: number;
}

export type ToolCardStatus =
  | "called"
  | "awaiting-approval"
  | "running"
  | "completed"
  | "denied"
  | "failed";

export interface ToolCardView {
  /** 模型侧工具调用 id（与 loop/message 的 toolCalls 对齐）。 */
  id: string;
  /** 管线侧调用 id（tool/* 事件的对齐键；绑定后出现）。 */
  pipelineCallId?: string;
  messageId: string;
  tool: string;
  source: "builtin" | "mcp" | "plugin" | "unknown";
  /**
   * 调用的人话摘要（2026-11-23 回复呈现批）：与审批卡同源的
   * summarize() 形态（工具名＋关键参数的可读形，shell/代码走人话
   * 分类短语）。**原始参数对象不再进投影**——状态快照是下发给客
   * 户端的用户面，原样参数 JSON 摆在里面就是把内部细节漏给用户
   * （本批起因投诉）；参数原文只存内核日志（审计/重放面）。
   */
  argsSummary: string;
  status: ToolCardStatus;
  approval?: {
    decision: string;
    by?: string;
    code?: string;
    reason?: string;
    approver?: string;
    edited?: boolean;
  };
  result?: {
    status: string;
    code?: string;
    durationMs?: number;
    outputChars?: number;
    truncated?: boolean;
    filtered?: boolean;
    /** U4 块计数（出自 tool/result 事件，只计数不带本体）。 */
    blockCount?: number;
    imageCount?: number;
  };
  /**
   * 结果的一句人话摘要（执行器 clientSummary，2026-11-23）：工具
   * 卡结果行只许显示它。**结果正文不再进投影**（旧 resultText 已
   * 退场）——正文是给模型的转录（含内部指引），只存内核日志；
   * 用户面要的结构化数据走 details。
   */
  summary?: string;
  /**
   * 用户面结构化载荷（执行器 clientDetails，2026-11-23）：已剥离
   * 内部指引的数据（如商品卡数据），客户端据此渲染；未声明用户
   * 面载荷的工具此字段缺省。
   */
  details?: unknown;
  /** 发起本调用的那次模型调用的计费（gateway/usage 折算；无回执时 null）。 */
  billing: ToolCardBilling | null;
}

export interface InterruptStateView {
  interruptId: string;
  kind: InterruptKind;
  openedAt: number;
  deadline: number;
  detail: Record<string, unknown>;
  status: "pending" | "resolved";
  resolution?: InterruptResolution;
}

export interface UsageView {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** 缓存写入输入 token（提示缓存阶段 0 起贯通，见 LoopUsageTotals）。 */
  cacheWriteInputTokens: number;
  costUsd: number;
  /** 本 run 内 video_parse 成功次数（解析按次计费的记数，见 LoopUsageTotals）。 */
  videoParseCount: number;
  /**
   * F1 归因四字段（T-169 F1，2026-12-02）：终局时经
   * servedUsageAttribution 自 loop/finished 内部字段白名单派生
   * （见 events.ts 的新旧边界注）——投影只带这四个标量，servedBy
   * 原文（keyRef 等）永不进投影。站点对账路（fwSessionUsage）据
   * 此与事件管道同口径结算/归因；旧日志无归因时整体缺省。
   */
  servedEntryId?: string;
  servedModel?: string;
  fallbackReason?: string;
  servedPriorStatus?: number;
  /**
   * 马拉松明细（T-169 二期）：终局时经 marathonUsageFromFinished
   * 自 loop/finished 内部 marathon 块白名单派生（见 events.ts 边
   * 界注）——与 bridge 完成载荷同一派生函数、同一形状，站点对
   * 账路据此逐参赛者计价/记健康；非马拉松 run 整体缺省。
   */
  marathon?: import("./events.js").MarathonUsageView;
}

/**
 * 意图行投影（T-33 N1）：intent/structured 与 intent/degraded 内核
 * 事件折叠到「产生它的那条用户消息」名下（键＝MessageView.id）。
 * 走 STATE 分区而非事件透传：快照自带、断线重连不丢、与状态单源
 * 纪律一致（网关 CUSTOM 透传只适合一次性注记，意图行要常驻轮次头）。
 */
export interface IntentNoteView {
  kind: "structured" | "revised" | "degraded";
  /** 「我的理解」一行（结构化时来自 understandingLine）。 */
  understanding?: string;
  intent?: string;
  goal?: string;
  missing?: string[];
  /** 边界分级（批四十四）：B＝多解已选定解读、C＝先回问；A/缺省不呈现。 */
  tier?: "B" | "C";
  /** 指代绑定的人话标签（批四十四）：「指的是：…」呈现取此。 */
  referenceLabel?: string;
  /** C 档回问（批四十四）：一句问题＋候选选项，呈现层原样展示。 */
  clarify?: { question: string; options: string[] };
  /** 降级时的人话外原因码（model-error/timeout/bad-shape/weak-output）。 */
  reason?: string;
  at: number;
}

/**
 * 情绪呈现视图（T-37 设计 §8）：emotion/presentation 内核事件的
 * 投影——label 为稳定 key（客户端按 key 本地化显示名），strike 非
 * null 即罢工中。形状与引擎 EmotionView 同构，协议层只做值传递。
 */
export interface EmotionPartitionView {
  botId: string;
  label: string;
  moodScore: number;
  valence: number;
  arousal: number;
  strike: { since: number; until: number; reason: string } | null;
  lastTrigger: { kind: string; at: number } | null;
}

export interface SharedState {
  session: {
    id: string;
    status: "idle" | "running" | "waiting" | "paused" | "finished";
    taskKind?: string;
    runStatus?: string;
    summary?: string;
    cap?: string;
    disposition?: string;
  };
  messages: MessageView[];
  toolCards: Record<string, ToolCardView>;
  run: {
    steps: number;
    usage: UsageView;
    /**
     * run 级 MCP 连接健康（T-170 一期）：终局时经
     * mcpRunHealthFromFinished 自 loop/finished 内部字段白名单
     * 派生（见 events.ts 边界注）——只带 id/status/errorClass/
     * toolCount 四标量，连接名/端点/凭据永不进投影。无 run 连接
     * 的 run 整体缺省。
     */
    mcpServers?: import("./events.js").McpRunServerHealthView[];
  };
  interrupts: Record<string, InterruptStateView>;
  /** 批 6：浏览器活动（卡面）——browser/activity 内核事件的投影（服务端所有）。 */
  browsers: Record<string, BrowserActivityContent>;
  /** T-33 N1：意图行——intent/* 内核事件按用户消息 id 的投影（服务端所有）。 */
  intents: Record<string, IntentNoteView>;
  /** T-37：情绪分区——emotion/presentation 事件的最新视图（服务端所有，
   * null＝本会话尚无情绪呈现：未装/未启用或引擎沉默）。 */
  emotion: EmotionPartitionView | null;
  /** —— 以下为客户端所有分区（前端可写，见所有权表） —— */
  ui: { draft: string; panel: "chat" | "bots" | "workspace" | "tasks" | "settings" };
  settings: { theme: "light" | "dark"; compact: boolean; lang?: string };
  /** —— 服务端所有：组件目录的只读视图 —— */
  catalog: { components: string[] };
}

export function emptyUsage(): UsageView {
  return zeroUsageTotals(); /* D169 */
}

export function initialSharedState(sessionId: string, catalogComponents: string[]): SharedState {
  return {
    session: { id: sessionId, status: "idle" },
    messages: [],
    toolCards: {},
    run: { steps: 0, usage: emptyUsage() },
    interrupts: {},
    browsers: {},
    intents: {},
    emotion: null,
    ui: { draft: "", panel: "chat" },
    settings: { theme: "light", compact: false },
    catalog: { components: [...catalogComponents] },
  };
}

/* —— 状态所有权分区（自补件 ②）：逐域标明写方，白纸黑字划界 —— */

export interface StatePartition {
  /** JSON Pointer 前缀（如 "/ui"）。 */
  prefix: string;
  owner: "server" | "client";
  note: string;
}

export const STATE_PARTITIONS: readonly StatePartition[] = [
  { prefix: "/session", owner: "server", note: "会话与 run 生命周期：只由服务端投影写入" },
  { prefix: "/messages", owner: "server", note: "对话历史：事件日志 loop/message 的投影" },
  { prefix: "/toolCards", owner: "server", note: "工具卡：tool/* 与审批事件的投影" },
  { prefix: "/run", owner: "server", note: "步数与用量账：网关/循环事件的投影" },
  { prefix: "/interrupts", owner: "server", note: "中断：只经 resume 通道裁决，不经状态写入" },
  { prefix: "/browsers", owner: "server", note: "浏览器活动卡：browser/activity 事件投影，客户端只读" },
  { prefix: "/intents", owner: "server", note: "意图行：intent/* 事件按用户消息投影，客户端只读" },
  { prefix: "/emotion", owner: "server", note: "情绪分区：emotion/presentation 事件投影，心情只经引擎与重置端点变更，客户端只读" },
  { prefix: "/catalog", owner: "server", note: "组件目录：服务端注册表只读视图" },
  { prefix: "/ui", owner: "client", note: "界面临时态：草稿、当前面板" },
  { prefix: "/settings", owner: "client", note: "用户偏好：主题、密度（壳级设置）" },
] as const;

/** 某 JSON Pointer 的写方；不在任何分区内（或根路径）返回 null（＝拒绝）。 */
export function partitionOwnerForPath(path: string): "server" | "client" | null {
  if (!path.startsWith("/")) return null;
  let best: StatePartition | undefined;
  for (const partition of STATE_PARTITIONS) {
    if (path === partition.prefix || path.startsWith(`${partition.prefix}/`)) {
      if (!best || partition.prefix.length > best.prefix.length) best = partition;
    }
  }
  return best?.owner ?? null;
}

const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

export type ClientPatchVerdict =
  | { ok: true }
  | { ok: false; path: string; reason: string };

/**
 * 客户端预测式写入的准入校验：整组 patch 原子判定——任一操作越权
 * （写服务端分区/根路径/未知分区/原型污染段）整组拒绝，不部分执行。
 */
export function checkClientPatch(patch: readonly PatchOp[]): ClientPatchVerdict {
  if (!patch.length) return { ok: false, path: "", reason: "patch is empty" };
  for (const op of patch) {
    const segments = op.path.split("/").slice(1);
    if (segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment))) {
      return { ok: false, path: op.path, reason: "patch path contains a forbidden segment" };
    }
    const owner = partitionOwnerForPath(op.path);
    if (owner === null) {
      return { ok: false, path: op.path, reason: "patch path is outside every declared partition" };
    }
    if (owner !== "client") {
      return {
        ok: false,
        path: op.path,
        reason: `partition "${op.path.split("/")[1]}" is server-owned; clients may not write it`,
      };
    }
  }
  return { ok: true };
}

/* —— 投影器：内核事件 → 共享状态 —— */

export interface ProjectorOptions {
  /** "vendor/track/model"——计费折算键（与循环同口径）。 */
  modelKey: string;
  priceBook?: PriceBook;
  catalogComponents: string[];
}

interface UsageEventData {
  vendor: string;
  model: string;
  normalized: NormalizedUsage;
}

export class SessionProjector {
  state: SharedState;
  private readonly options: ProjectorOptions;
  private pendingCards: ToolCardView[] = [];
  private cardsByPipelineId = new Map<string, ToolCardView>();
  private lastUsage: UsageEventData | null = null;
  /** 最近一条用户消息的视图 id（意图事件挂靠目标）。 */
  private lastUserMessageId: string | undefined;

  constructor(sessionId: string, options: ProjectorOptions) {
    this.options = options;
    this.state = initialSharedState(sessionId, options.catalogComponents);
  }

  private billingForLastUsage(): ToolCardBilling | null {
    if (!this.lastUsage) return null;
    const normalized = this.lastUsage.normalized;
    return {
      inputTokens: normalized.inputTokens,
      outputTokens: normalized.outputTokens,
      cachedInputTokens: normalized.cachedInputTokens,
      costUsd: costUsd(this.options.priceBook ?? DEFAULT_PRICE_BOOK, this.options.modelKey, normalized),
    };
  }

  private reindexCards(): void {
    this.pendingCards = [];
    this.cardsByPipelineId.clear();
    for (const card of objectValues(this.state.toolCards)) {
      if (card.pipelineCallId) this.cardsByPipelineId.set(card.pipelineCallId, card);
      else if (card.status === "called") this.pendingCards.push(card);
    }
  }

  /** 折叠一条内核事件（纯函数式推进：同序输入必得同状态）。 */
  apply(event: SessionEvent): void {
    const data = (event.data ?? {}) as Record<string, unknown>;
    switch (event.type) {
      case EventTypes.TurnStart: {
        this.state.session.status = "running";
        if (typeof data.taskKind === "string") this.state.session.taskKind = data.taskKind;
        delete this.state.session.runStatus;
        delete this.state.session.summary;
        delete this.state.session.cap;
        delete this.state.session.disposition;
        this.state.run = { steps: 0, usage: emptyUsage() };
        this.lastUsage = null;
        break;
      }
      case EventTypes.GatewayUsage: {
        const usage = data as unknown as UsageEventData;
        if (usage.normalized) {
          this.lastUsage = usage;
          const usageView = this.state.run.usage;
          usageView.modelCalls++;
          // perf1: 旧日志的 normalized 缺 cacheWriteInputTokens 等后加
          // 字段，裸 += 得 NaN，之后每条事件的 diff 都多两条 value=null
          // 的伪 replace（JSON clone 把 NaN 变 null、与状态 NaN 永不相等）。
          // 与 LoopFinished 终局账同口径：非有限数按 0。
          const fin = (v: number): number => (Number.isFinite(v) ? v : 0);
          usageView.inputTokens += fin(usage.normalized.inputTokens);
          usageView.outputTokens += fin(usage.normalized.outputTokens);
          usageView.cachedInputTokens += fin(usage.normalized.cachedInputTokens);
          usageView.cacheWriteInputTokens += fin(usage.normalized.cacheWriteInputTokens);
          usageView.costUsd += fin(costUsd(
            this.options.priceBook ?? DEFAULT_PRICE_BOOK,
            this.options.modelKey,
            usage.normalized,
          ));
        }
        break;
      }
      case EventTypes.LoopMessage: {
        const view: MessageView = {
          id: `m${event.sessionSeq}`,
          role: data.role as MessageView["role"],
          content: typeof data.content === "string" ? data.content : "",
          ...(typeof data.reasoningContent === "string"
            ? { reasoningContent: data.reasoningContent }
            : {}),
          ...(Array.isArray(data.toolCalls)
            ? { toolCalls: data.toolCalls as NonNullable<MessageView["toolCalls"]> }
            : {}),
          ...(typeof data.toolCallId === "string" ? { toolCallId: data.toolCallId } : {}),
          ...(Array.isArray(data.imageRefs)
            ? { imageRefs: data.imageRefs as string[] }
            : {}),
          ...(typeof data.imageInputMode === "string"
            ? { imageInputMode: data.imageInputMode }
            : {}),
          ...(data.isError === true ? { isError: true } : {}),
          ...(Array.isArray(data.contentBlocks)
            ? {
                blockCount: data.contentBlocks.length,
                imageCount: data.contentBlocks.filter(
                  (block: { type?: unknown }) => block?.type === "image-ref",
                ).length,
              }
            : {}),
        };
        this.state.messages.push(view);
        if (view.role === "user") this.lastUserMessageId = view.id;
        if (view.role === "assistant" && view.toolCalls) {
          for (const call of view.toolCalls) {
            const card: ToolCardView = {
              id: call.id,
              messageId: view.id,
              tool: call.name,
              source: "builtin",
              argsSummary: toolCallDisplaySummary(call.name, call.arguments ?? {}),
              status: "called",
              billing: this.billingForLastUsage(),
            };
            this.state.toolCards[call.id] = card;
            this.pendingCards.push(card);
          }
        }
        // tool 消息正文不再折叠进工具卡（2026-11-23）：正文是模型
        // 转录（含内部指引），卡面结果改由 tool/result 事件的
        // clientSummary/clientDetails 折叠（见下方 ToolResult 分支）。
        break;
      }
      case EventTypes.LoopCacheHit: {
        // 答复缓存标记（W2-14）：按原答消息的 sessionSeq 对位挂到
        // 那条 assistant 消息上（id 口径与 LoopMessage 折叠一致）。
        const seq = typeof data.answerSessionSeq === "number" ? data.answerSessionSeq : undefined;
        const answeredAt = typeof data.answeredAt === "number" ? data.answeredAt : undefined;
        if (seq !== undefined && answeredAt !== undefined) {
          const message = this.state.messages.find((item) => item.id === `m${seq}`);
          if (message) message.cacheNote = { answeredAt };
        }
        break;
      }
      case EventTypes.ToolInvoke: {
        const callId = String(data.callId ?? "");
        let card = this.pendingCards.shift();
        if (!card) {
          // 日志里有调用但消息面没有对应卡（异常路径）：显式建孤儿卡，不静默丢弃。
          card = {
            id: callId,
            messageId: "",
            tool: String(data.tool ?? "unknown"),
            source: (data.source as ToolCardView["source"]) ?? "unknown",
            argsSummary: String(data.tool ?? "unknown"),
            status: "called",
            billing: null,
          };
          this.state.toolCards[callId] = card;
        }
        card.pipelineCallId = callId;
        if (data.source === "builtin" || data.source === "mcp" || data.source === "plugin") {
          card.source = data.source;
        }
        this.cardsByPipelineId.set(callId, card);
        break;
      }
      case EventTypes.ToolApproval: {
        const card = this.cardsByPipelineId.get(String(data.callId ?? ""));
        if (card) {
          card.approval = {
            decision: String(data.decision ?? ""),
            ...(typeof data.by === "string" ? { by: data.by } : {}),
            ...(typeof data.code === "string" ? { code: data.code } : {}),
            ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
            ...(typeof data.approver === "string" ? { approver: data.approver } : {}),
            ...(data.editedDigest !== undefined ? { edited: true } : {}),
          };
          if (data.decision === "deny") card.status = "denied";
          else if (data.decision === "allow" && card.status !== "completed") card.status = "running";
        }
        break;
      }
      case EventTypes.ToolResult: {
        const card = this.cardsByPipelineId.get(String(data.callId ?? ""));
        if (card) {
          card.result = {
            status: String(data.status ?? ""),
            ...(typeof data.code === "string" ? { code: data.code } : {}),
            ...(typeof data.durationMs === "number" ? { durationMs: data.durationMs } : {}),
            ...(typeof data.outputChars === "number" ? { outputChars: data.outputChars } : {}),
            ...(typeof data.truncated === "boolean" ? { truncated: data.truncated } : {}),
            ...(typeof data.filtered === "boolean" ? { filtered: data.filtered } : {}),
            ...(typeof data.blockCount === "number" ? { blockCount: data.blockCount } : {}),
            ...(typeof data.imageCount === "number" ? { imageCount: data.imageCount } : {}),
          };
          card.status =
            data.status === "ok" ? "completed" : data.status === "denied" ? "denied" : "failed";
          // 用户面结果（2026-11-23）：一句摘要＋结构化载荷只从本
          // 事件的 client* 字段折叠——正文（loop/message）永不进卡。
          if (typeof data.clientSummary === "string") card.summary = data.clientSummary;
          if (data.clientDetails !== undefined) card.details = data.clientDetails;
        }
        break;
      }
      case EventTypes.LoopStep: {
        if (typeof data.step === "number") this.state.run.steps = data.step;
        break;
      }
      case EventTypes.LoopCap: {
        if (typeof data.cap === "string") this.state.session.cap = data.cap;
        break;
      }
      case EventTypes.LoopPaused: {
        // 批四：暂停只在步/工具边界落账，此刻状态必为 running
        // （审批等待在工具调用内、与暂停互斥）；守卫防日志异常
        // 序把 waiting 压成 paused 后无人恢复。
        if (this.state.session.status === "running") this.state.session.status = "paused";
        break;
      }
      case EventTypes.LoopResumed: {
        if (this.state.session.status === "paused") this.state.session.status = "running";
        break;
      }
      case EventTypes.LoopFinished: {
        this.state.session.status = "finished";
        if (typeof data.status === "string") this.state.session.runStatus = data.status;
        if (typeof data.summary === "string") this.state.session.summary = data.summary;
        if (typeof data.steps === "number") this.state.run.steps = data.steps;
        // T-170 一期：run 连接健康与 usage 无关地单独派生（连接全
        // 失败的 run 也可能无 usage 账面，健康回写不许跟着丢）。
        const mcpHealth = mcpRunHealthFromFinished(data);
        if (mcpHealth) this.state.run.mcpServers = mcpHealth;
        const usage = data.usage as UsageView | undefined;
        if (usage) {
          // 终局账面是权威值（循环口径含法官/压缩调用），整表替换实时累计。
          // F1：归因四字段自事件顶层内部字段派生（白名单标量，见
          // UsageView 注）；servedBy 原文不进投影，纪律不变。
          // T-169 二期：马拉松明细同路派生（marathonUsageFromFinished，
          // 与 bridge 完成载荷同一函数同一形状，双路不可能漂移）。
          const attribution = servedUsageAttribution(data);
          const marathon = marathonUsageFromFinished(data);
          this.state.run.usage = {
            modelCalls: usage.modelCalls,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            cachedInputTokens: usage.cachedInputTokens,
            // 旧日志的终局账无此字段（提示缓存阶段 0 引入前落的账）：缺省 0，不编数。
            cacheWriteInputTokens: typeof usage.cacheWriteInputTokens === "number" ? usage.cacheWriteInputTokens : 0,
            costUsd: usage.costUsd,
            // 旧日志的终局账无此字段（本字段引入前落的账）：缺省 0，不编数。
            videoParseCount: typeof usage.videoParseCount === "number" ? usage.videoParseCount : 0,
            ...(attribution ?? {}),
            ...(marathon ? { marathon } : {}),
          };
        }
        break;
      }
      case EventTypes.ProtocolInterrupt: {
        const interruptId = String(data.interruptId ?? "");
        if (interruptId) {
          this.state.interrupts[interruptId] = {
            interruptId,
            kind: data.kind as InterruptKind,
            openedAt: typeof data.openedAt === "number" ? data.openedAt : event.time,
            deadline: typeof data.deadline === "number" ? data.deadline : event.time,
            detail: (data.detail as Record<string, unknown>) ?? {},
            status: "pending",
          };
          if (
            data.kind === "approval" ||
            data.kind === "login" ||
            data.kind === "takeover" ||
            data.kind === "choice"
          ) {
            // choice 同列（2026-11-22 选项按钮化批）：run 同样停住
            // 等人作答，会话状态口径与审批/接管一致。
            this.state.session.status = "waiting";
          }
          if (data.kind === "approval") {
            const pipelineCallId = (data.detail as Record<string, unknown> | undefined)
              ?.pipelineCallId;
            if (typeof pipelineCallId === "string") {
              const card = this.cardsByPipelineId.get(pipelineCallId);
              if (card && card.status === "called") card.status = "awaiting-approval";
            }
          }
        }
        break;
      }
      case EventTypes.ProtocolResume: {
        const interruptId = String(data.interruptId ?? "");
        const view = this.state.interrupts[interruptId];
        if (view) {
          view.status = "resolved";
          view.resolution = {
            decision: data.decision as InterruptResolution["decision"],
            ...(data.timeoutRejected === true ? { timeoutRejected: true } : {}),
            ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
            ...(data.editedArgs !== undefined
              ? { editedArgs: data.editedArgs as Record<string, unknown> }
              : {}),
            ...(typeof data.userSummary === "string" ? { userSummary: data.userSummary } : {}),
            ...(typeof data.choiceId === "string" ? { choiceId: data.choiceId } : {}),
            ...(typeof data.approver === "string" ? { approver: data.approver } : {}),
            resolvedAt: event.time,
          };
        }
        const stillPending = objectValues(this.state.interrupts).some(
          (item) => item.status === "pending",
        );
        if (!stillPending && this.state.session.status === "waiting") {
          this.state.session.status = "running";
        }
        break;
      }
      case EventTypes.IntentStructured: {
        // 批四十四：kind "light"（闲聊轻理解）不产生意图行，直接跳过。
        if (this.lastUserMessageId && data.kind !== "light") {
          const task = (data.task ?? {}) as {
            intent?: unknown;
            goal?: unknown;
            missing?: unknown;
          };
          const reference = data.reference as { candidateLabel?: unknown } | undefined;
          const clarify = data.clarify as { question?: unknown; options?: unknown } | undefined;
          this.state.intents[this.lastUserMessageId] = {
            kind: data.kind === "revised" ? "revised" : "structured",
            ...(typeof data.understanding === "string" ? { understanding: data.understanding } : {}),
            ...(typeof task.intent === "string" ? { intent: task.intent } : {}),
            ...(typeof task.goal === "string" ? { goal: task.goal } : {}),
            ...(Array.isArray(task.missing)
              ? { missing: task.missing.filter((item): item is string => typeof item === "string") }
              : {}),
            ...(data.tier === "B" || data.tier === "C" ? { tier: data.tier } : {}),
            ...(reference && typeof reference.candidateLabel === "string"
              ? { referenceLabel: reference.candidateLabel }
              : {}),
            ...(clarify && typeof clarify.question === "string"
              ? {
                  clarify: {
                    question: clarify.question,
                    options: Array.isArray(clarify.options)
                      ? clarify.options.filter((item): item is string => typeof item === "string")
                      : [],
                  },
                }
              : {}),
            at: event.time,
          };
        }
        break;
      }
      case EventTypes.IntentDegraded: {
        if (this.lastUserMessageId) {
          this.state.intents[this.lastUserMessageId] = {
            kind: "degraded",
            ...(typeof data.reason === "string" ? { reason: data.reason } : {}),
            at: event.time,
          };
        }
        break;
      }
      case EventTypes.EmotionPresentation: {
        // T-37：情绪呈现——引擎每次落全量视图，投影取最新一份。
        const view = data.view as EmotionPartitionView | undefined;
        if (view && typeof view.botId === "string") {
          this.state.emotion = {
            botId: view.botId,
            label: typeof view.label === "string" ? view.label : "calm",
            moodScore: typeof view.moodScore === "number" ? view.moodScore : 50,
            valence: typeof view.valence === "number" ? view.valence : 0,
            arousal: typeof view.arousal === "number" ? view.arousal : 40,
            strike:
              view.strike && typeof view.strike.until === "number"
                ? {
                    since: view.strike.since,
                    until: view.strike.until,
                    reason: typeof view.strike.reason === "string" ? view.strike.reason : "mood-threshold",
                  }
                : null,
            lastTrigger:
              view.lastTrigger && typeof view.lastTrigger.kind === "string"
                ? { kind: view.lastTrigger.kind, at: view.lastTrigger.at }
                : null,
          };
        }
        break;
      }
      case EventTypes.BrowserActivity: {
        const content = data.content as BrowserActivityContent | undefined;
        if (content && typeof content.activityId === "string") {
          this.state.browsers[content.activityId] = content;
        }
        break;
      }
      case EventTypes.ProtocolStateWrite: {
        if (data.accepted === true && Array.isArray(data.patch)) {
          this.state = applyPatch(this.state, data.patch as PatchOp[]);
          this.reindexCards();
        }
        break;
      }
      default:
        break;
    }
  }
}

/**
 * 投影器对每类内核事件可能触及的状态分区（perf1，2026-12-19）。
 * 桥据此只对触及分区做 before 深拷贝＋diff——此前每条事件（含占
 * 54% 的 loop/stream-delta，投影恒无变化）都全量 clone+diff 整个
 * SharedState，长会话重放单会话 78s、全部会话 134s 同步堵死事件
 * 循环（重启后首个会话列表请求即触发，8787 约 87s 不响应）。
 * 纪律：与上方 SessionProjector.apply 的 case 一一对应，新增 case
 * 必须同步登记；未登记类型＝投影无变化（apply 的 default）。
 * 分区顺序须与 SharedState 键序一致，delta ops 顺序才与全量 diff
 * 逐字相同。ProtocolStateWrite 走 applyPatch 整表替换，返回 "all"。
 */
export type ProjectorTouchedPartitions =
  | readonly (keyof SharedState)[]
  | "all";

export function projectorTouchedPartitions(
  eventType: string,
): ProjectorTouchedPartitions {
  switch (eventType) {
    case EventTypes.TurnStart:
    case EventTypes.LoopFinished:
      return ["session", "run"];
    case EventTypes.GatewayUsage:
    case EventTypes.LoopStep:
      return ["run"];
    case EventTypes.LoopMessage:
      return ["messages", "toolCards"];
    case EventTypes.LoopCacheHit:
      return ["messages"];
    case EventTypes.ToolInvoke:
    case EventTypes.ToolApproval:
    case EventTypes.ToolResult:
      return ["toolCards"];
    case EventTypes.LoopCap:
    case EventTypes.LoopPaused:
    case EventTypes.LoopResumed:
      return ["session"];
    case EventTypes.ProtocolInterrupt:
      return ["session", "toolCards", "interrupts"];
    case EventTypes.ProtocolResume:
      return ["session", "interrupts"];
    case EventTypes.IntentStructured:
    case EventTypes.IntentDegraded:
      return ["intents"];
    case EventTypes.EmotionPresentation:
      return ["emotion"];
    case EventTypes.BrowserActivity:
      return ["browsers"];
    case EventTypes.ProtocolStateWrite:
      return "all";
    default:
      return [];
  }
}

/** 纯折叠：从零按序投影一个会话的全部内核事件（重建/测试/对平共用）。 */
export function projectSession(
  sessionId: string,
  events: readonly SessionEvent[],
  options: ProjectorOptions,
): SharedState {
  const projector = new SessionProjector(sessionId, options);
  for (const event of events) projector.apply(event);
  return projector.state;
}

/** 会话列表摘要（列表面渲染所需最小集）。 */
export interface SessionSummary {
  id: string;
  status: SharedState["session"]["status"];
  runStatus?: string;
  summary?: string;
  messageCount: number;
  toolCallCount: number;
  updatedAt: number;
  /** 分支来源（P-马04）：本会话由 fork 自该源会话岔出时才有（列表面据 session/forked 事件补入）。 */
  forkedFrom?: string;
}

export function summarizeSession(state: SharedState, updatedAt: number): SessionSummary {
  return {
    id: state.session.id,
    status: state.session.status,
    ...(state.session.runStatus ? { runStatus: state.session.runStatus } : {}),
    ...(state.session.summary ? { summary: state.session.summary } : {}),
    messageCount: state.messages.length,
    toolCallCount: objectKeyCount(state.toolCards),
    updatedAt,
  };
}
