// 协议桥（批 5）：把内核事件日志翻译成 AG-UI 线协议事件流。
// 两条不变量：
//  1. 确定性——协议事件是内核事件的纯函数（时间戳取内核事件时间、
//     id 由序号派生、STATE_DELTA 由确定性 diff 生成），断开重建必得
//     同一日志；序号（自补件 ①）据此按号补发。
//  2. 状态单源——桥内投影器与前端拿到的是同一份共享状态语义；
//     STATE_SNAPSHOT/DELTA 都从投影器产生，不另起炉灶。
import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import {
  PROTOCOL_VERSION,
  ProtocolEventTypes,
  deductionFromFinished,
  mcpRunHealthFromFinished,
  suggestionsFromFinished,
  runUsageFromFinished,
  type ProtocolEvent,
  type RunFinishedOutcome,
} from "./events.js";
import { deepClone, diffPatch } from "./jsonpatch.js";
import { subscribeListener } from "../runtime/listener-set.js"; /* D148 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import {
  SessionProjector,
  projectorTouchedPartitions,
  type ProjectorOptions,
  type SharedState,
} from "./state.js";
import { toolCallDisplaySummary, toolDisplayLabel } from "../tools/pipeline.js";
import type { BrowserActivityContent } from "../browser/activity.js";

export type ProtocolListener = (event: ProtocolEvent) => void;

interface SessionBridge {
  projector: SessionProjector;
  journal: ProtocolEvent[];
  processedSessionSeq: number;
  currentRunId: string | undefined;
  openStep: string | undefined;
  /** 流式在途的消息 id（批 5 修复批）：loop/stream-delta 打开、loop/message 落账时关闭。 */
  openTextStream: string | undefined;
  openReasoningStream: string | undefined;
  /** 批 6：已发出的活动内容（ACTIVITY 首现快照后续传增量的对平基线）。 */
  lastBrowserActivity: Map<string, BrowserActivityContent>;
  /**
   * 用户面工具载荷待配队列（2026-11-23 回复呈现批）：内核
   * tool/result 事件先于对应的 loop/message（tool）到达桥，二者
   * 在内核日志里严格交替（管线入账→循环落消息），故以 FIFO 暂存
   * clientDetails/clientSummary，翻译 TOOL_CALL_RESULT 时配对取
   * 出。确定性不变：队列内容是内核事件的纯函数。
   */
  pendingToolClient: { clientDetails?: unknown; clientSummary?: string; modelToolCallId?: string }[];
  listeners: Set<ProtocolListener>;
}

export class ProtocolBridge {
  private readonly log: EventLog;
  private readonly projectorOptions: ProjectorOptions;
  private readonly sessions = new Map<string, SessionBridge>();
  private readonly detach: () => void;

  constructor(log: EventLog, projectorOptions: ProjectorOptions) {
    this.log = log;
    this.projectorOptions = projectorOptions;
    this.detach = log.subscribe((event) => {
      const session = this.ensureSession(event.sessionId);
      if (event.sessionSeq <= session.processedSessionSeq) return; // ensure 已折叠
      if (event.sessionSeq !== session.processedSessionSeq + 1) {
        this.resync(event.sessionId);
        return;
      }
      this.processEvent(session, event);
    });
  }

  close(): void {
    this.detach();
  }

  /** 确保某会话的桥已建（按日志全量折叠出投影与协议日志）。 */
  ensureSession(sessionId: string): SessionBridge {
    let session = this.sessions.get(sessionId);
    if (session) return session;
    session = {
      projector: new SessionProjector(sessionId, this.projectorOptions),
      journal: [],
      processedSessionSeq: 0,
      currentRunId: undefined,
      openStep: undefined,
      openTextStream: undefined,
      openReasoningStream: undefined,
      lastBrowserActivity: new Map(),
      pendingToolClient: [],
      listeners: new Set(),
    };
    this.sessions.set(sessionId, session);
    for (const event of this.log.readSessionFromIndex(sessionId)) {
      this.processEvent(session, event);
    }
    return session;
  }

  /** 序号缺口时的防御性重建（正常路径不触发；触发即全量重折叠）。 */
  private resync(sessionId: string): void {
    this.sessions.delete(sessionId);
    this.ensureSession(sessionId);
  }

  /** 某会话的完整协议日志（按序号）。 */
  journal(sessionId: string): readonly ProtocolEvent[] {
    return this.ensureSession(sessionId).journal;
  }

  /** 某会话当前共享状态（投影器活引用——调用方只读，需要副本自行克隆）。 */
  state(sessionId: string): SharedState {
    return this.ensureSession(sessionId).projector.state;
  }

  /** 已知会话 id（桥已见过的）。 */
  knownSessionIds(): string[] {
    return [...this.sessions.keys()];
  }

  /** 订阅某会话的后续协议事件；返回退订函数。 */
  subscribe(sessionId: string, listener: ProtocolListener): () => void {
    const session = this.ensureSession(sessionId);
    return subscribeListener(session.listeners, listener); /* D148 */
  }

  /**
   * 连接时快照事件对（不入协议日志）：STATE_SNAPSHOT＋MESSAGES_SNAPSHOT，
   * seq 均标为当前日志尖端——客户端据此设基线序号，后续按号续传。
   */
  snapshotEvents(sessionId: string): ProtocolEvent[] {
    const session = this.ensureSession(sessionId);
    const tip = session.journal.length ? session.journal[session.journal.length - 1]!.seq : 0;
    const state = deepClone(session.projector.state);
    const base = {
      v: PROTOCOL_VERSION,
      seq: tip,
      sessionId,
      timestamp: Date.now(),
      ...(session.currentRunId ? { runId: session.currentRunId } : {}),
    };
    const events: ProtocolEvent[] = [
      { ...base, type: ProtocolEventTypes.StateSnapshot, snapshot: state },
      { ...base, type: ProtocolEventTypes.MessagesSnapshot, messages: state.messages },
    ];
    // 批 6：连接补发各活动的全量快照（客户端据此重建卡面，不依赖 DELTA 历史）。
    // 线形状 T-31 F3 对齐 AG-UI 1.0：{ messageId, activityType, content }。
    for (const activity of objectValues(state.browsers)) {
      events.push({
        ...base,
        type: ProtocolEventTypes.ActivitySnapshot,
        messageId: activity.activityId,
        activityType: activity.activityType,
        content: deepClone(activity),
      });
      session.lastBrowserActivity.set(activity.activityId, deepClone(activity));
    }
    return events;
  }

  /**
   * viewer 一次性链接的活体登记（批 6，架构 §2.8.1 协商下发）：链接
   * token 明文永不入内核日志（browser/viewer-link 只记哈希），桥在签发
   * 时经此登记 linkId→明文 URL 的活体映射，随后的入账事件翻译为带
   * URL 的 CUSTOM browser.viewer；进程重启/重放时映射不存在，同一
   * 事件只出墓碑形状 {expired:true}——链接本就短 TTL，语义等价。
   */
  noteViewerLink(linkId: string, url: string, expiresAt: number): void {
    this.viewerLinkNotes.set(linkId, { url, expiresAt });
  }

  private readonly viewerLinkNotes = new Map<string, { url: string; expiresAt: number }>();

  private emit(
    session: SessionBridge,
    kernelEvent: SessionEvent,
    type: string,
    fields: Record<string, unknown>,
  ): void {
    const event: ProtocolEvent = {
      v: PROTOCOL_VERSION,
      seq: session.journal.length + 1,
      sessionId: kernelEvent.sessionId,
      timestamp: kernelEvent.time,
      type,
      ...(session.currentRunId ? { runId: session.currentRunId } : {}),
      ...fields,
    };
    session.journal.push(event);
    for (const listener of [...session.listeners]) {
      try {
        listener(event);
      } catch {
        // 订阅者故障不回滚协议日志（与 EventLog 监听纪律同款）。
      }
    }
  }

  private processEvent(session: SessionBridge, kernelEvent: SessionEvent): void {
    const data = (kernelEvent.data ?? {}) as Record<string, unknown>;
    // perf1：只快照投影可能触及的分区（见 state.ts
    // projectorTouchedPartitions）。无触及的事件（stream-delta 等
    // 占多数）零 clone 零 diff；delta ops 与全量 diff 逐字相同。
    const touched = projectorTouchedPartitions(kernelEvent.type);
    const beforeAll =
      touched === "all" ? deepClone(session.projector.state) : undefined;
    const beforeParts =
      touched === "all"
        ? undefined
        : touched.map(
            (key) => [key, deepClone(session.projector.state[key])] as const,
          );
    session.projector.apply(kernelEvent);
    session.processedSessionSeq = kernelEvent.sessionSeq;
    const T = ProtocolEventTypes;

    switch (kernelEvent.type) {
      case EventTypes.TurnStart: {
        session.openTextStream = undefined;
        session.openReasoningStream = undefined;
        session.currentRunId = `run-${kernelEvent.seq}`;
        this.emit(session, kernelEvent, T.RunStarted, {
          runId: session.currentRunId,
          input: { taskKind: data.taskKind ?? "general" },
        });
        break;
      }
      case EventTypes.LoopStep: {
        if (session.openStep) {
          this.emit(session, kernelEvent, T.StepFinished, { stepName: session.openStep });
        }
        session.openStep = `step-${String(data.step ?? "")}`;
        this.emit(session, kernelEvent, T.StepStarted, { stepName: session.openStep });
        break;
      }
      case EventTypes.LoopPaused:
      case EventTypes.LoopResumed: {
        // 批四（执行舱）：暂停态双通道同源——常驻视图走 STATE
        // /session 分区（投影折叠同一事件），此处 CUSTOM 只作
        // 时间线注记（与 gateway.notice 同款透传纪律）。
        this.emit(session, kernelEvent, T.Custom, {
          name: "run.pause-state",
          value: {
            paused: kernelEvent.type === EventTypes.LoopPaused,
            step: typeof data.step === "number" ? data.step : 0,
            ...(kernelEvent.type === EventTypes.LoopResumed &&
            typeof data.pausedMs === "number"
              ? { pausedMs: data.pausedMs }
              : {}),
          },
        });
        break;
      }
      case EventTypes.LoopStreamDelta: {
        // 流式增量（批 5 修复批）：按 step 派生在途消息 id，首块补 START、
        // 逐块 CONTENT；END 由随后的 loop/message 落账关闭（或 LoopFinished
        // 兜底关闭）。增量文本不在此入投影——状态真源仍是 loop/message。
        const streamId = `m-stream-${String(data.step ?? "")}`;
        if (typeof data.text !== "string" || !data.text) break;
        if (data.kind === "reasoning") {
          if (session.openReasoningStream !== streamId) {
            this.emit(session, kernelEvent, T.ReasoningMessageStart, { messageId: streamId });
            session.openReasoningStream = streamId;
          }
          this.emit(session, kernelEvent, T.ReasoningMessageContent, {
            messageId: streamId,
            delta: data.text,
          });
        } else {
          if (session.openTextStream !== streamId) {
            this.emit(session, kernelEvent, T.TextMessageStart, {
              messageId: streamId,
              role: "assistant",
            });
            session.openTextStream = streamId;
          }
          this.emit(session, kernelEvent, T.TextMessageContent, {
            messageId: streamId,
            delta: data.text,
          });
        }
        break;
      }
      case EventTypes.GatewayFailover: {
        // failover 用户可见注记（批 5 修复批步 3）：经 CUSTOM 透传到壳层
        // 系统注记行（机器可读字段与网关入账逐项对平：reason/scope/from/to）。
        this.emit(session, kernelEvent, T.Custom, {
          name: "gateway.notice",
          value: {
            kind: "failover",
            scope: data.scope,
            reason: data.reason,
            from: data.from,
            to: data.to,
          },
        });
        break;
      }
      case EventTypes.GatewayDegraded: {
        // applied 口径（T-230 U4 第三段 R9）：runtime-readback 单次
        // 观测只是修正建议（applied=false），注记文案不许读成已
        // 降级；count>=2 已生效与即时降级（tool 图）applied=true。
        // 存量事件无 applied 字段按已生效读（旧口径即时降级）。
        this.emit(session, kernelEvent, T.Custom, {
          name: "gateway.notice",
          value: {
            kind: "degraded",
            capability: data.capability,
            from: data.from,
            to: data.to,
            reason: data.reason,
            applied: data.applied !== false,
            ...(typeof data.count === "number" ? { count: data.count } : {}),
          },
        });
        break;
      }
      case EventTypes.EmotionPresentation: {
        // T-37：情绪呈现注记——与意图行同呈现层级（设计 §8）：经
        // CUSTOM 透传到壳层系统行；常驻视图另有 STATE /emotion
        // 分区（SessionProjector 折叠同一事件），双通道同源。
        this.emit(session, kernelEvent, T.Custom, {
          name: "emotion.presentation",
          value: {
            kind: data.kind,
            label: data.label,
            moodScore: data.moodScore,
            ...(typeof data.automationRunsDuringStrike === "number"
              ? { automationRunsDuringStrike: data.automationRunsDuringStrike }
              : {}),
          },
        });
        break;
      }
      case EventTypes.LoopMessage: {
        const messageId = `m${kernelEvent.sessionSeq}`;
        if (data.role === "assistant") {
          // 旁白判定（T-131）：本条消息带工具调用时，它携带的文本
          // 位于工具调用之前——是模型的工作旁白（「I'll use the …
          // tool …」类），不是答复正文。文本消息 id 与是否有正文
          // 文本须在下方关流前捕获（关流会清 openTextStream）。
          const stepToolCalls = Array.isArray(data.toolCalls) ? data.toolCalls : [];
          const textMessageId = session.openTextStream ?? messageId;
          const textWasStreamed = session.openTextStream !== undefined;
          const hasStepText =
            session.openTextStream !== undefined ||
            (typeof data.content === "string" && data.content.length > 0);
          if (session.openReasoningStream !== undefined) {
            // 已流式交付：只补 END（正文不再整段重发，避免双倍上屏）。
            this.emit(session, kernelEvent, T.ReasoningMessageEnd, {
              messageId: session.openReasoningStream,
            });
            session.openReasoningStream = undefined;
          } else if (typeof data.reasoningContent === "string" && data.reasoningContent) {
            this.emit(session, kernelEvent, T.ReasoningMessageStart, { messageId });
            this.emit(session, kernelEvent, T.ReasoningMessageContent, {
              messageId,
              delta: data.reasoningContent,
            });
            this.emit(session, kernelEvent, T.ReasoningMessageEnd, { messageId });
          } else if (
            Array.isArray(data.thinkingBlocks) &&
            (data.thinkingBlocks as { redactedData?: unknown }[]).some(
              (block) => typeof block?.redactedData === "string",
            )
          ) {
            // redacted 态（批十八 R-9／MF-17 呈现四态之一）：思考
            // 发生过但内容被厂商安全隐去——只开/关推理区标明状态，
            // 不编造内容、不按异常处理。omitted 态（块在、文本空、
            // 无 redacted）与无思考块态同走静默收行：合法常态，
            // 无可呈内容即不发推理事件。
            this.emit(session, kernelEvent, T.ReasoningMessageStart, { messageId });
            this.emit(session, kernelEvent, T.ReasoningMessageEnd, { messageId });
          }
          if (session.openTextStream !== undefined) {
            this.emit(session, kernelEvent, T.TextMessageEnd, {
              messageId: session.openTextStream,
            });
            session.openTextStream = undefined;
          } else {
            this.emit(session, kernelEvent, T.TextMessageStart, { messageId, role: "assistant" });
            if (typeof data.content === "string" && data.content) {
              this.emit(session, kernelEvent, T.TextMessageContent, {
                messageId,
                delta: data.content,
              });
            }
            this.emit(session, kernelEvent, T.TextMessageEnd, { messageId });
          }
          if (data.thinkFolded === true && textWasStreamed) {
            // 思考残签校正（T-136）：本步落账正文已在 loop 侧折掉思考
            // 块（data.content 即净正文、思考已并入 reasoningContent，
            // 上方推理段已发），但流式增量先行上屏的是带独白＋</think>
            // 残签的原文——补发校正事件，各面把该文本段整段替换为落
            // 账正文（TG 面重推草稿、网页面替换该段并重绘）。非流式
            // 落账不发：正文增量本身即净文本，无可校正。标记是内核
            // 事件的纯函数（断线重放同序同形）。
            this.emit(session, kernelEvent, T.Custom, {
              name: "loop.thinkfold",
              value: {
                messageId: textMessageId,
                content: typeof data.content === "string" ? data.content : "",
              },
            });
          }
          if (stepToolCalls.length && hasStepText) {
            // 旁白标记（T-131）：把上面刚关闭的那条文本消息标记为
            // 工具调用前旁白。各面据此处置——无旁白呈现位的面
            // （TG 网关各面）从用户可见正文剔除；有思考/过程区的
            // 面（网页对话面）转入该区呈现（仍受会话语言锚约束）。
            // 标记是内核事件的纯函数（断线重放同序同形）；历史
            // 真源仍是本条 loop/message，模型上下文与历史折叠
            // 逐字不变。固定模板行（如转写呈现）不走模型文本段，
            // 不受本标记影响。
            this.emit(session, kernelEvent, T.Custom, {
              name: "loop.narration",
              value: { messageId: textMessageId },
            });
          }
          if (Array.isArray(data.toolCalls)) {
            for (const call of data.toolCalls as {
              id: string;
              name: string;
              arguments: Record<string, unknown>;
            }[]) {
              // 用户面展示契约（2026-11-23 回复呈现批）：START 携
              // label（人话工具名）＋summary（人话一句，含关键参数
              // 的可读形态）——过程面板的标题行只许用这两个字段，
              // 不许把注册名与原始参数 JSON 摆给用户。ARGS 事件保
              // 留词汇与时序，但 delta 不再下发原始参数 JSON（恒
              // 空串）：参数原文只存内核日志（审计/重放面），不进
              // 用户可见字段。
              this.emit(session, kernelEvent, T.ToolCallStart, {
                toolCallId: call.id,
                toolCallName: call.name,
                label: toolDisplayLabel(call.name),
                summary: toolCallDisplaySummary(call.name, call.arguments ?? {}),
                parentMessageId: messageId,
              });
              this.emit(session, kernelEvent, T.ToolCallArgs, {
                toolCallId: call.id,
                delta: "",
              });
              this.emit(session, kernelEvent, T.ToolCallEnd, { toolCallId: call.id });
            }
          }
        } else if (data.role === "tool") {
          // 结果的用户面形状（2026-11-23 回复呈现批）：summary＝
          // 一句人话结果（执行器自报优先，缺省按状态兜底）；
          // details＝执行器声明的用户面结构化载荷（已剥离内部
          // 指引，渲卡等呈现从这里取数）。content 保留为**内部
          // 转录字段**（模型正文的协议面镜像，供尚未迁移的消费
          // 方过渡）——它不是展示字段：客户端过程面板/工具卡只
          // 许渲染 label/summary/details，把 content 或参数原文
          // 摆上屏即是把内部指引漏给用户（本批的起因投诉）。
          // Pair by modelToolCallId when known (async detach breaks
          // FIFO order); fall back to FIFO for legacy events.
          const pendingIdx = session.pendingToolClient.findIndex(
            (p) => p.modelToolCallId !== undefined && p.modelToolCallId === data.toolCallId,
          );
          const pending =
            pendingIdx >= 0
              ? session.pendingToolClient.splice(pendingIdx, 1)[0]
              : session.pendingToolClient.shift();
          this.emit(session, kernelEvent, T.ToolCallResult, {
            messageId,
            toolCallId: data.toolCallId,
            content: data.content,
            role: "tool",
            // U4：失败标记与块计数随行（用户面标失败/带图），
            // 图片本体与 ref 不进协议面。
            ...(data.isError === true ? { isError: true } : {}),
            ...(Array.isArray(data.contentBlocks)
              ? {
                  blockCount: data.contentBlocks.length,
                  imageCount: data.contentBlocks.filter(
                    (block: { type?: unknown }) => block?.type === "image-ref",
                  ).length,
                }
              : {}),
            ...(pending?.clientSummary !== undefined
              ? { summary: pending.clientSummary }
              : {}),
            ...(pending?.clientDetails !== undefined
              ? { details: pending.clientDetails }
              : {}),
          });
        }
        break;
      }
      case EventTypes.ToolResult: {
        // 只暂存用户面载荷供随后 TOOL_CALL_RESULT 配对（见
        // SessionBridge.pendingToolClient）；本事件本身不产协议
        // 事件（结果的协议面出口只有 TOOL_CALL_RESULT 一处）。
        if (data.clientDetails !== undefined || typeof data.clientSummary === "string") {
          session.pendingToolClient.push({
            ...(data.clientDetails !== undefined ? { clientDetails: data.clientDetails } : {}),
            ...(typeof data.clientSummary === "string" ? { clientSummary: data.clientSummary } : {}),
            ...(typeof data.modelToolCallId === "string"
              ? { modelToolCallId: data.modelToolCallId }
              : {}),
          });
        }
        break;
      }
      case EventTypes.ToolAsyncTask: {
        // UI/status surface: card for toolCallId shows running ->
        // phase -> settled/cancelled/timed-out without a new
        // TOOL_CALL_RESULT (the running receipt already occupied it).
        this.emit(session, kernelEvent, T.Custom, {
          name: "tool.task",
          value: {
            kind: data.kind,
            taskId: data.taskId,
            tool: data.tool,
            state: data.state,
            phase: data.phase,
            ...(typeof data.modelToolCallId === "string"
              ? { toolCallId: data.modelToolCallId }
              : {}),
          },
        });
        break;
      }
      case EventTypes.ProtocolInterrupt: {
        this.emit(session, kernelEvent, T.InterruptOpened, {
          interrupt: {
            interruptId: data.interruptId,
            kind: data.kind,
            openedAt: data.openedAt,
            deadline: data.deadline,
            detail: data.detail ?? {},
          },
        });
        break;
      }
      case EventTypes.ProtocolResume: {
        this.emit(session, kernelEvent, T.InterruptResolved, {
          interruptId: data.interruptId,
          resolution: {
            decision: data.decision,
            ...(data.reason !== undefined ? { reason: data.reason } : {}),
            ...(data.editedArgs !== undefined ? { editedArgs: data.editedArgs } : {}),
            ...(data.userSummary !== undefined ? { userSummary: data.userSummary } : {}),
            ...(data.choiceId !== undefined ? { choiceId: data.choiceId } : {}),
            ...(data.approver !== undefined ? { approver: data.approver } : {}),
            ...(data.detached !== undefined ? { detached: data.detached } : {}),
            ...(data.timeoutRejected !== undefined
              ? { timeoutRejected: data.timeoutRejected }
              : {}),
            via: data.via ?? "human",
          },
        });
        break;
      }
      case EventTypes.ProtocolRender: {
        this.emit(session, kernelEvent, T.Custom, {
          name: "ui.render",
          value: { component: data.component, props: data.props, callId: data.callId },
        });
        break;
      }
      case EventTypes.ProtocolStateWrite: {
        if (data.accepted === false) {
          this.emit(session, kernelEvent, T.Custom, {
            name: "state.rejected",
            value: { reason: data.reason ?? "rejected", path: data.path ?? "" },
          });
          // 拒绝后补一份权威快照（入日志）：所有客户端据此回滚乐观更新。
          this.emit(session, kernelEvent, T.StateSnapshot, {
            snapshot: deepClone(session.projector.state),
          });
        } else if (data.accepted === true) {
          this.emit(session, kernelEvent, T.Custom, {
            name: "state.confirmed",
            value: { paths: (data.patch as { path: string }[]).map((op) => op.path) },
          });
        }
        break;
      }
      case EventTypes.BrowserActivity: {
        // 浏览器卡（批 6；线形状 T-31 F3 对齐 AG-UI 1.0）：首现全量
        // 快照 { messageId, activityType, content }、后续 RFC 6902
        // 增量 { messageId, activityType, patch }，patch 直接作用于
        // content 本体（不再裹 {activity} 包装、不带 /activity 前缀）；
        // 内容与投影 /browsers 分区逐字段一致（单源：内核事件载荷
        // 即投影输入）。
        const content = data.content as BrowserActivityContent | undefined;
        if (content && typeof content.activityId === "string") {
          const last = session.lastBrowserActivity.get(content.activityId);
          if (!last) {
            this.emit(session, kernelEvent, T.ActivitySnapshot, {
              messageId: content.activityId,
              activityType: content.activityType,
              content: deepClone(content),
            });
          } else {
            const patch = diffPatch(last, content);
            if (patch.length) {
              this.emit(session, kernelEvent, T.ActivityDelta, {
                messageId: content.activityId,
                activityType: content.activityType,
                patch,
              });
            }
          }
          session.lastBrowserActivity.set(content.activityId, deepClone(content));
        }
        break;
      }
      case EventTypes.BrowserViewerLink: {
        // viewer 链接协商下发：活体映射在→带 URL；不在（重放/过期）→墓碑。
        const linkId = String(data.linkId ?? "");
        const note = this.viewerLinkNotes.get(linkId);
        const alive = note && note.expiresAt > kernelEvent.time;
        this.emit(session, kernelEvent, T.Custom, {
          name: "browser.viewer",
          value: alive
            ? {
                v: 1,
                linkId,
                activityId: data.activityId,
                url: note.url,
                expiresAt: note.expiresAt,
              }
            : { v: 1, linkId, activityId: data.activityId, expired: true },
        });
        break;
      }
      case EventTypes.LoopFinished: {
        // 流式兜底关闭：中途失败时 loop/message 不会落账，在途消息在此收口。
        if (session.openReasoningStream !== undefined) {
          this.emit(session, kernelEvent, T.ReasoningMessageEnd, {
            messageId: session.openReasoningStream,
          });
          session.openReasoningStream = undefined;
        }
        if (session.openTextStream !== undefined) {
          this.emit(session, kernelEvent, T.TextMessageEnd, {
            messageId: session.openTextStream,
          });
          session.openTextStream = undefined;
        }
        if (session.openStep) {
          this.emit(session, kernelEvent, T.StepFinished, { stepName: session.openStep });
          session.openStep = undefined;
        }
        // 终局口径（T-31 F3）：失败走 RUN_ERROR（可带规范 usage）；
        // 其余走 RUN_FINISHED 并带 outcome 判别——cancelled 是有意
        // 取消的独立终局（T-29 G-7 在内核成形，此处对齐线形状），
        // 不再混进普通完成；usage 一律经 runUsageFromFinished 归
        // 一（总量/子集/分列口径见 events.ts RunUsage），并带 F1
        // 归因四字段（servedUsageAttribution 白名单派生；servedBy
        // 原文不出本面）。
        const usage = runUsageFromFinished(data);
        // run 级 MCP 连接健康（T-170 一期，F-6）：随完成载荷同道
        // 出面（白名单派生，见 events.ts mcpRunHealthFromFinished
        // 边界注）——站点回写连接状态徽的唯一通道，不另开事件。
        // 无 run 连接的 run 整体缺省、载荷与此前逐字一致。
        const mcpServers = mcpRunHealthFromFinished(data);
        // 推演摘要（T-234 D3）：随完成载荷同道出面（白名单派生，
        // 见 events.ts deductionFromFinished 边界注）——计划卡判
        // 形/验证两栏的数据通道。无 record 的 run 整体缺省。
        const deduction = deductionFromFinished(data);
        // 追问建议筹码（T-231 B1）：随 RUN_FINISHED 同道出面
        // （白名单派生，见 events.ts suggestionsFromFinished）——
        // 终答先行、筹码随完成载荷后到；无筹码整体缺省，
        // RUN_ERROR 不带。
        const suggestions = suggestionsFromFinished(data);
        // 备用通道完成注记（503 真兜底批）：唯一触发条件＝本 run
        // fallbackUsed=true（判定式在引擎层：served 条目≠链首条
        // 目）——经既有 gateway.notice CUSTOM 通道补一条系统行，
        // 文案为框架 i18n 固定句（gateway.fallbackCompleted），
        // 不带任何厂商/模型名。
        if (data.fallbackUsed === true) {
          this.emit(session, kernelEvent, T.Custom, {
            name: "gateway.notice",
            value: { kind: "fallback-completed" },
          });
        }
        if (data.status === "failed") {
          this.emit(session, kernelEvent, T.RunError, {
            message: data.summary ?? "run failed",
            code: "run-failed",
            ...(usage ? { usage } : {}),
            ...(mcpServers ? { mcpServers } : {}),
            ...(deduction ? { deduction } : {}),
          });
        } else {
          const outcome: RunFinishedOutcome =
            data.status === "cancelled" ? { type: "cancelled" } : { type: "success" };
          this.emit(session, kernelEvent, T.RunFinished, {
            result: { status: data.status, summary: data.summary },
            outcome,
            ...(usage ? { usage } : {}),
            ...(mcpServers ? { mcpServers } : {}),
            ...(deduction ? { deduction } : {}),
            ...(suggestions ? { suggestions } : {}),
          });
        }
        session.currentRunId = undefined;
        break;
      }
      default:
        break;
    }

    // 状态增量：本条内核事件引起的投影变化（确定性 diff），恒在语义事件之后。
    const delta =
      touched === "all"
        ? diffPatch(beforeAll, session.projector.state)
        : (beforeParts ?? []).flatMap(([key, before]) =>
            diffPatch(before, session.projector.state[key], `/${key}`),
          );
    if (delta.length) {
      this.emit(session, kernelEvent, T.StateDelta, { delta });
    }
  }
}
