// 协议服务器（批 5）：原生 node:http，零依赖。
// 面：PWA 静态壳（public/，版本参数纪律）＋会话/run/中断/状态 API＋
// AG-UI 事件 SSE（序号＋Last-Event-ID 按号补发，自补件 ①）。
// 服务端是 run 的唯一驱动者：run 请求经 loopFactory 拿到该会话的
// AgentLoop 后台执行，事件经事件日志→协议桥→SSE 到达前端。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib"; /* loopcont35 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { assertSessionId, type EventLog } from "../kernel/event-log.js";
import {
  answersDigest,
  InterviewProposalError,
  interviewBriefText,
  validateInterviewAnswers,
  type Interview,
  type InterviewMode,
} from "../kernel/loop/interview.js";
import {
  assemblyThresholdOf,
  deriveContextHealth,
  deriveContextInsight,
  sealedTo,
} from "../kernel/loop/context-health.js";
import { CanvasError } from "../kernel/loop/canvas.js";
import {
  DEFAULT_DEDUCTION_BUDGET,
  LOOP_DEDUCTION_EVENT,
  sanitizeDeductionBudget,
  type DeductionBudget,
} from "../kernel/loop/deduction.js";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import {
  HANDOFF_INSTRUCTION_HASH,
  HandoffSummaryError,
  handoffDigest,
  pendingDelta,
  renderHandoffBrief,
  slotSnapshotSize,
  type HandoffCarryOver,
  type HandoffPendingRef,
} from "../kernel/loop/handoff.js";
import { EGRESS_LOG_SESSION, summarizeEgress } from "../kernel/egress.js";
import {
  PlanProposalError,
  planDigest,
  planMaxVerifyTier,
  reconcilePlanDeductionAfterEdit,
  validatePlanDeduction,
  validatePlanSteps,
  type ApprovedPlanSnapshot,
  type PlanCard,
  type PlanCardStatus,
} from "../kernel/loop/plan.js";
import {
  PromptVersionError,
  type PromptEvalBinding,
  type PromptVersionRecord,
  type PromptVersionStore,
} from "../kernel/loop/prompt-versions.js";
import { rebuildHistoryFromEvents } from "../kernel/loop/history.js";
import { type ReasoningEffort } from "../kernel/loop/types.js";
import { maskOutboundText } from "../kernel/outbound-guard.js";
import { isImageGenIntent, imageBackendMissingText, admissionStoppedText59, admissionFailedText59 } from "../kernel/loop/image-precheck.js"; /* loopcont47 P0-3; loop59 */
import type { ChainHopRecord, DelegationAttribution } from "../kernel/team-dispatch.js";
import {
  sanitizeComposerSegments,
  sanitizeStandingDelegationGrants,
  type ComposerSegment,
  type StandingDelegationGrant,
} from "../kernel/composer-segments.js";
import { EXPOSURE_LOG_SESSION, ExposureChangeService } from "./exposure-changes.js";
import type { AgentLoop } from "../kernel/loop/agent-loop.js";
import type { ProtocolBridge } from "./bridge.js";
import {
  PROTOCOL_VERSION,
  validateResumeRequest,
  validateStateWriteRequest,
  type ProtocolEvent,
} from "./events.js";
import { InterruptError, type InterruptHub } from "./interrupts.js";
import { PushValidationError } from "./push.js";
import {
  HOSTED_TICKET_HEADER,
  hostedSessionPrefix,
  isHostedIdSegment,
  isHostedUserId,
  verifyHostedTicket,
} from "./hosted-ticket.js";
import {
  BYOK_REQUIRED,
  modelCredFingerprint,
  modelCredGroupFingerprint,
  validateModelCred,
  validateModelCreds,
  validateAuxCreds,
  type AuxCreds,
  type RunModelCred,
} from "../access/model-cred.js";
import {
  MCP_SERVERS_INVALID,
  mcpServersFingerprint,
  validateMcpServers,
  type RunMcpServersPayload,
} from "../access/mcp-servers.js";
import {
  MARATHON_MAX_RACERS,
  MARATHON_UNAVAILABLE,
  buildMarathonJudgeTask,
  emptyUsageTotals,
  isMarathonShadowSessionId,
  isMarathonWinningResult,
  lastAssistantText,
  marathonCandidateRejection,
  marathonShadowSessionId,
  parseMarathonJudgeVerdict,
  runMarathonRace,
  selectMarathonWinner,
  sumUsageTotals,
  validateMarathon,
  type MarathonBlock,
  type MarathonCandidate,
  type MarathonOptions,
  type MarathonRacerLine,
  type MarathonVerification,
} from "./marathon.js";
import type { LoopRunOptions, LoopRunResult, LoopUsageTotals, RunImageCred } from "../kernel/loop/types.js";
import { elicitationPresentVault } from "../tools/mcp-elicitation.js";
import { sanitizeDisabledToolNames } from "../tools/registry-meta.js";
import { McpTaskError } from "../tools/mcp-tasks.js";
import { blastRadiusTier } from "./audit.js";
import {
  derivePendingStack,
  presentPendingStack,
  type PendingStackItem,
} from "./pending-stack.js";
import type { ApprovalEffect } from "../tools/types.js";
import { applyPatch, deepClone, isPatchArray, PatchError } from "./jsonpatch.js";
import {
  checkClientPatch,
  summarizeSession,
  type InterruptStateView,
  type SharedState,
} from "./state.js";
import type { ComponentCatalog } from "./catalog.js";
import type { AttachmentStore } from "../browser/attachments.js";
import { ControlError, type BrowserManager } from "../browser/manager.js";
import { DesktopControlError } from "../runtime/desktop-control.js";
import { RfbServerSession } from "../browser/rfb.js";
import { keysymToKey } from "../browser/session.js";
import { acceptWsUpgrade, attachWsChannel } from "../browser/ws.js";
import { PluginError, type PluginHost } from "../plugins/host.js";
import { PluginStateError } from "../plugins/store.js";
import { type HostedPluginActions } from "../plugins/hosted-actions.js";
import { type PluginGrants } from "../plugins/permissions.js";
import { MirrorError, type MemoryService } from "../memory/index.js";
import type { MemoryDocumentRecord } from "../memory/index.js";
import { DocumentIngestError, type DocumentIngestionService } from "../memory/document-ingest.js";
import { DocParseError } from "../runtime/document-parse.js";
import {
  UPLOAD_MAX_BYTES,
  downloadContentType,
  inlineImageMime,
  isAudioAttachment,
  type UploadStore,
} from "../runtime/uploads.js";
import type { DictationService } from "../runtime/dictation.js";
import { imageFormatLabel, normalizeInlineImage } from "../runtime/image-normalize.js";
import { MODEL_VIEWABLE_IMAGE_MEDIA_TYPES } from "../access/image-refs.js";
import { createT33FaceRouter, isT33FacePath, type T33FacesOptions } from "./faces.js";
import { MAX_BODY_BYTES, readJsonBody, readRawBody, send400Issues, sendCaughtError, sendJson } from "./http-body.js"; /* D31+D35+D43 */
import { rejectKnownSessionGate, rejectSessionGate, rejectUnknownSession } from "./session-gate.js"; /* D34+D36+D38 */
import { rejectVersionRestricted, type ExecutionGate } from "./execution-gate.js"; /* D37 */
import { zipEntries40 } from "../runtime/zip-entries.js"; /* D32 */
import { pdfLiteralEscapeChar, xmlTexts as xmlTextsShared } from "../runtime/xml-texts.js"; /* D144+D166 */
import { errorMessage, nonNegativeFiniteOrZero } from "../runtime/value-checks.js"; /* D164+D178 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D195 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { mathRandom } from "../runtime/math-random.js"; /* D219 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { encodeUriComponent } from "../runtime/encode-uri-component.js"; /* D212 */
import { parseIntValue } from "../runtime/parse-int-value.js"; /* D213 */
import { stringFromCodePoint } from "../runtime/string-from-code-point.js"; /* D214 */
import { promiseAllSettled } from "../runtime/promise-all-settled.js"; /* D226 */
import { newAbortController } from "../runtime/abort-controller.js"; /* D247 */
import { newURL } from "../runtime/new-url.js"; /* D249 */
import { clearIntervalValue } from "../runtime/clear-interval-value.js"; /* D250 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setIntervalValue } from "../runtime/set-interval-value.js"; /* D252 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { decodeUriComponent } from "../runtime/decode-uri-component.js"; /* D256 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { factView, pluginView } from "./server-views.js";
import type { EmotionView } from "../kernel/loop/emotion.js";
import { RunPauseGate } from "./run-control.js";
import {
  assembleRunSnapshot,
  foldRunResult,
  foldRunTimeline,
  type RunSnapshotView,
} from "./run-view.js";
import {
  ToolInvocationError,
  TOOL_INVOCATION_SESSION_PREFIX,
  type ToolInvocationService,
} from "./tool-invocations.js";
import {
  handleA2aJsonRpc,
  handleAgentCardRequest,
  type A2aServerDeps,
} from "../dispatch/server.js";
import {
  ExternalAgentError,
  type ExternalAgentRegistry,
} from "../dispatch/external-agents.js";
import { foldCostLedger, foldRunReview } from "./run-review.js";
import { deriveDecisionMap } from "./decision-map.js";
import {
  BriefingService,
  BriefingStore,
  briefingEnabledFor,
  briefingTimeMinFor,
  localDateString,
  BRIEFING_DREAMING_RUNS_LIMIT,
  type BriefingDelivery,
  type BriefingSourceBundle,
} from "./briefing.js";
import type { BotProfile, ExposureList } from "../runtime/bot-profiles.js";
import {
  buildReviewPrompt,
  parseReviewReply,
  reviewInputHash,
  ReviewReplyError,
  REVIEW_NOTE_TEMPLATE_VERSION,
  type RunReviewFace,
} from "./review-notes.js";
import type { EvalStore } from "../runtime/evals.js";
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */
import { sliceZeroFortyEight } from "../runtime/slice-zero-forty-eight.js"; /* D304 */
import { toStringThirtySix } from "../runtime/to-string-thirty-six.js"; /* D309 */
import { toFixedOne } from "../runtime/to-fixed-one.js"; /* D310 */
import {
  buildRelayChangeLog,
  relayChangeLogDigest,
  relayResumable,
  renderRelayBrief,
  wasRelayDispatched,
} from "../kernel/loop/relay.js";
import { evaluateRelay, type RelayDispatcher } from "./relay-dispatch.js";

/** 静态资源版本参数（PWA 纪律：壳内引用全带 ?v=，升版即换缓存代）。 */
export const ASSET_VERSION = "13";

/**
 * 浏览器面（批 6，可选注入）：附件取件、viewer 一次性链接与 RFB
 * 通道、接管/停止端点。未注入时相关路径一律 404（面不存在不假装）。
 */
export interface BrowserServerFace {
  manager: BrowserManager;
  attachments: AttachmentStore;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/**
 * run 级账号上下文（互派一期，站点在 run 发起时随体附带、与
 * accountFacts 同一条载荷通道）：名册快照（M5，只三字段）、按
 * bot 解析的模型凭据映射（M3——站点按各 bot 自身档位链＋订阅
 * clamp 组装；框架只登记、按目标 bot 取用，永不落盘/入事件/
 * 进分派单）、链预算积分档（M4——按根上下文定档：群链＝群设
 * 置、其余＝账号设置）、链标签（M2 群链归属标注，如 "BW 群"）。
 * 全部可选：缺席＝发送方没报，对应机制回落既有兜底口径。
 */
export interface RunAccountRosterEntry {
  botId: string;
  name: string;
  status: "active" | "disabled";
}

export interface RunAccountContext {
  roster?: RunAccountRosterEntry[];
  modelCredsByBot?: Record<string, RunModelCred>;
  chainBudgetCredits?: number;
  chainLabel?: string;
  /**
   * 主人亲笔提及段（T-166 一期）：发送面选择器/解析器铸造、随
   * run 载荷附带——经 onRunComposer 交装配登记（发起门档一核对
   * 底本），并经 loop 选项进事实段渲染为执行指令。形状卫生在
   * 受理点定死（sanitizeComposerSegments），坏段丢弃不打回 run。
   */
  composerSegments?: ComposerSegment[];
  /** 常设授权快照（T-166 一期，发起门档三）：设置面建/撤、随 run 喂入。 */
  delegationGrants?: StandingDelegationGrant[];
  /**
   * 账号内各助手被关掉的内置工具（tool-wiring slice 1）：站点按
   * fw_bot_id 组装随根 run 下发，装配登记后委派子 run 按目标
   * bot 取用——被派助手自己的开关不许被委派绕过。只含工具名，
   * 无凭据；缺席＝无任何助手关工具。
   */
  disabledToolsByBot?: Record<string, string[]>;
}

/** 中断归属呈现形（互派一期 M2）：DelegationAttribution 的 id
 * 经装配侧名册解析出显示名后的卡面形状。 */
export interface InterruptAttributionView extends DelegationAttribution {
  fromName?: string;
  targetName?: string;
}

export interface ProtocolServerOptions {
  log: EventLog;
  /** 事件日志根目录（扫 sessions/ 列会话用；与 log 的落盘位置一致）。 */
  logDir: string;
  bridge: ProtocolBridge;
  hub: InterruptHub;
  catalog: ComponentCatalog;
  publicDir: string;
  /**
   * 每会话循环工厂：服务端据此驱动 run；可抛错表示引擎未装配。
   * T-108 批三十起第二参为该会话的归属 actor（逐请求验票解析，
   * 本地形态恒装配 actor）——工厂据此按 bot/user 取值建 loop
   * （skills/memory/attribution/工作区根），不许再写死单一 bot。
   * 托管结合批起第三参为该 run 的已校验模型凭据（请求带
   * modelCred 且合法时才有）：工厂据此建绑定该凭据的 loop；
   * 服务端按（会话, 凭据指纹）分缓存，同会话换钥不串 loop。
   * 503 真兜底批起第五参为凭据组（请求带 modelCreds 时才有，
   * 与第三参互斥）：工厂据此建多条目链的 loop，缓存按组指纹分。
   * T-170 链接器一期起第六参为 run 级 MCP 连接集（请求带
   * mcpServers 且合法时才有）：工厂据此把连接工具只装进本 loop
   * 的工具视图（绝不进进程级全局 registry），缓存按连接集指纹
   * 分（指纹含凭据哈希，换凭据不串 loop）。
   */
  /* loopcont47 P0-3: deployment image backend presence, for the
     admission-layer image precheck (before loop assembly). */
  imageBackendConfigured?: boolean;
  loopFactory: (
    sessionId: string,
    actor: ActorRef,
    modelCred?: RunModelCred,
    modelKeyOverride?: string,
    modelCreds?: RunModelCred[],
    mcpServers?: RunMcpServersPayload,
  ) => Promise<AgentLoop>;
  /** run 与状态写入的归属 actor（缺省 web 用户面）。 */
  actor?: ActorRef;
  /**
   * 托管验票（T-108 批三十，H-2）：注入 ticketKey 后，请求带
   * x-bw-hosted-ticket 头时逐请求验票取 actor（HMAC，见
   * hosted-ticket.ts）；验不过一律 401 fail-closed，绝不回落装配
   * actor。未注入时带票请求同样 401（无钥可验不许放行）；无票
   * 请求走装配 actor（本地自用形态，本机受信面口径不变）。
   */
  hosted?: {
    ticketKey: string | Buffer;
    /**
     * 托管 run 兜底计数上限（T-108 批三十一）：正闸在 sites 网关
     * （每人并发 1／全局 3），本计数是框架侧硬顶兜底——网关计数
     * 丢失（进程重启等）时托管 run 仍有上限，超限 429。缺省
     * 每人 2／全局 6（网关数字之上留一格余量，防正常排队误伤）；
     * 只计带票请求，本地无票请求不计不受影响。
     */
    maxActiveRunsPerUser?: number;
    maxActiveRunsGlobal?: number;
  };
  /**
   * 在飞 run 数变化通知（W2-08 睡眠巩固闲时门装配钩子）：runs 集
   * 合每次增删后以最新计数回调；装配据此给记忆巩固提供「前台
   * 是否忙」的信号。缺省不通知、行为不变。
   */
  onRunActivityChange?: (activeRuns: number) => void;
  /** Phase 2 durable: action-ledger manual queue (unknown outcomes
   * after crash/restart). Read-only; never re-runs anything. */
  actionLedger?: import("./action-ledger.js").ActionLedger;
  /**
   * run 受理通知（互派一期，2026-11-28）：run 被受理（202 已定）
   * 后以本次 run 的账号上下文回调装配——名册快照、按 bot 解析
   * 的凭据映射、链预算积分档、链标签与本 run 自身凭据（组）。
   * 装配据此登记「根会话 → 账务上下文」供子 run 解析（M3/M4/
   * M5）。凭据只经本回调进装配的进程内登记表：永不落盘、不入
   * 事件、不进分派单。未注入＝不登记，子 run 行为与既往一致。
   */
  onRunAccepted?: (info: {
    sessionId: string;
    actor: ActorRef;
    runId: string;
    modelCred?: RunModelCred;
    modelCreds?: RunModelCred[];
    account: RunAccountContext;
    /** 本 run 的推演预算（T-234 D5）：装配登记供子 run 继承不升档。 */
    deductionBudget?: DeductionBudget;
  }) => void;
  /**
   * run 提及段登记（T-166 一期）：每个被受理的 run 都回调一次
   * （与 onRunAccepted 的条件触发不同——发起门登记必须按 run
   * 整条覆盖，缺席字段即「本 run 无段/无授权」，不许上一 run 的
   * 段在本 run 被重放冒用）。装配据此登记发起门核对底本（段、
   * 常设授权快照、本 run 主人消息原文）。未注入＝不登记，发起
   * 门档一/档三无据可依、恒落档二（行为与既往一致）。
   */
  onRunComposer?: (info: {
    sessionId: string;
    actor: ActorRef;
    runId: string;
    task: string;
    composerSegments?: ComposerSegment[];
    delegationGrants?: StandingDelegationGrant[];
  }) => void;
  /**
   * 全链账面读面（互派一期 M3）：按会话 id 回其根链的逐跳账面
   * （站点结算据此按 chainId 结全链）。未注入/无链回 undefined，
   * 路由如实 404 chain-not-found。
   */
  chainUsageOf?: (sessionId: string) =>
    | { chainId: string; hops: ChainHopRecord[]; spentUsd: number }
    | undefined;
  /**
   * 中断链归属（互派一期 M2）：子 run 会话 → 归属呈现形（发起/
   * 执行机器人 id＋显示名、任务摘要、跳数、链标签）。/api/
   * interrupts 据此给子 run 的卡附归属块；非子 run 会话回
   * undefined（不带归属块）。未注入＝卡面与既往逐字一致。
   */
  interruptAttribution?: (sessionId: string) => InterruptAttributionView | undefined;
  /**
   * 委派链根（互派一期 M2 补件）：子 run 会话 → 其链根会话 id。
   * 子 run 会话 id（dispatch-…）不带托管归属前缀，单靠
   * sessionAccessAllowed 永远过不了托管闸——它的审批卡会既不
   * 进主人收件箱、主人也批不了（盒测 bw53 实锤）。中断三面
   * （interrupts 列表/resume/待批堆）据此按链根会话的归属判
   * 子 run 会话：根归属过闸，子 run 的卡才可见可批；其余会话
   * 面（state/runs/events 等）不走本通道、口径不变。未注入＝
   * 子 run 的卡对托管面不可见（与注入前的行为一致）。
   */
  delegationRootOf?: (sessionId: string) => string | undefined;
  /**
   * 限额接力派发面（T-84 第二波批二十八，W2-28，装配层注入）：
   * 名单现读＋目标可用性预检（protocol/relay-dispatch.ts）。未注
   * 入＝接力整段不存在，run 收尾行为与未接线逐字一致。注入后：
   * run 以 failed＋wallSignal 终局时，协议层按冻结判定序咨询本
   * 面，通过则同会话派发续跑（深度封顶 1），结论必落
   * loop/relay-dispatched 或 loop/relay-refused（名单非空时）。
   */
  relayDispatcher?: RelayDispatcher;
  /**
   * 版本线执行闸（T-84 批四十三，收普查 G-07）：装配注入的判定
   * 回调，与 runtime 的 assessFloor 同源（server-main 以
   * assessVersionFloor＋readVersionFloorFile 现读现判接线）。
   * restricted 为真时拒新协议任务——建会话与提交 run 回 403
   * version-restricted（带 running/floor）；只读面（会话列表/
   * 事件/状态/health）与在飞 run 的生命周期面（resume/cancel/
   * stop）不受限，口径＝规划 §9「可看、不可执行新协议任务」。
   * 未注入＝不设闸，与此前行为逐字一致。回调抛错（版本线文件
   * 损坏等）时 fail-closed 按受限拒，不放行新任务。
   */
  executionGate?: ExecutionGate;
  /**
   * 审批者身份（T-84 批二，规格稿 §3.2）：resume 裁决落账的
   * approver 只认这个服务端配置身份——请求体自报的 approver
   * 一律丢弃（与注入值不一致时另入一条 identity-note 审计账）。
   * 缺省取 actor.userId（再缺省 "web"）。本产品面是本机单用户
   * 装配，统一认证层即装配身份本身；将来多用户装配换认证层时，
   * 注入点就是这一处。
   */
  approverIdentity?: string;
  /** 批 6 浏览器面（装配层注入）。 */
  browser?: BrowserServerFace;
  /** 桌面接管面（身体 B3，装配层注入）：未注入一律 404。 */
  desktop?: { control: import("../runtime/desktop-control.js").DesktopControl };
  /** 批 7 插件面（装配层注入）。 */
  plugins?: PluginsServerFace;
  /** 批 8 记忆面（装配层注入）：只读状态/块/事实面，未注入一律 404。 */
  memory?: MemoryServerFace;
  /** 上传面（补迁接线，装配层注入）：附件暂存/读回，未注入一律 404。 */
  uploads?: UploadsServerFace;
  /**
   * 语音转写预处理（语音输入批，2026-11-22，装配层注入）：与
   * faces G14 听写面同一 DictationService 实例。run 入口消费
   * 附件引用时，音频附件先经本服务转写、文本带来源标记进上下
   * 文（consumeUploadRefs 的音频分支）；未注入时音频回落诚实
   * 注记（模型听不了、不许假装听见）。本面不开新 HTTP 路由，
   * 托管分级闸不受影响——转写发生在服务端管线内部，不是给
   * 托管 actor 的新可达面。
   */
  transcription?: { service: DictationService };
  /** T-33 剩余面（G1–G7，装配层注入）：供应商/用量/Bots/工作区/
   * 技能/委托链/权限面，未注入的路径一律 404。 */
  faces?: T33FacesOptions;
  /** T-37 情绪面（装配层注入）：心情读取/一键重置＋插件 L0 回环
   * 适配面（工具/事件投递 ack）。未注入一律 404。引擎本体在进程
   * 内，本面只是它的 HTTP 视图——插件未在活时 view/reset 回
   * undefined，路由如实回 {emotion:null}，不假装有心情。 */
  emotion?: EmotionServerFace;
  /** T-84 批三 审批推送面（装配层注入）：VAPID 公钥下发＋本请求
   * actor 名下订阅的增删查。未注入一律 404。投影只含订阅 id 与
   * 时间——endpoint/keys 是隐私数据，永不经面回流。 */
  push?: PushServerFace;
  /**
   * 提示词版本面（T-84 第二波批六，W2-06，装配层注入）：组装源
   * 登记/版本链/草稿/测评/激活。未注入整组 404；托管 actor 整组
   * 不可达（管理面只对本地装配身份开放，与 skills 组同口径）。
   * runEval 由装配侧以平台引擎构造被测对象——会产生真实模型
   * 花费，端点是显式管理动作、不走 run 预算账（协议 §19）。
   */
  promptVersions?: PromptVersionsServerFace;
  /**
   * 答复缓存管理面（T-84 第二波批十四，W2-14，装配层注入）：状态
   * 与人工失效。未注入整组 404（面不存在不假装）；隔离在面内按
   * actor 折算（托管只见/只清自己属主，all 仅本地装配身份）。
   */
  answerCacheAdmin?: AnswerCacheAdminFace;
  /**
   * 异构复核注记面（T-84 第二波批十七，W2-17，装配层注入）：第二
   * 模型审查员＋注记店。未注入整组 404；托管整组不可达（审查员
   * 是本地第二模型）。回放/成本台是纯日志读面、不经本面。
   */
  runReview?: RunReviewFace;
  /**
   * 评测台面（T-84 第二波批十七，W2-17，装配层注入）：只读聚合
   * PromptVersionStore 的 eval 绑定与 EvalStore results（唯一数
   * 据源，不重算）。未注入 404；托管不可达（与提示词版本面同组）。
   */
  evalLedger?: { store: PromptVersionStore; evals: EvalStore };
  /**
   * 一次性工具执行面（MCP 二期 2C，装配层注入）：服务本体在
   * tool-invocations.ts（受理/存档/等待态合成），本面只是其
   * HTTP 视图——POST /api/tool-invocations、GET …/:id、
   * POST …/:id/cancel、GET /api/tools/directory。未注入整组
   * 404。归属＝逐请求 actor（托管票或本地装配身份），他人
   * invocation 同形 404（服务层校验）。
   */
  toolExec?: ToolInvocationService;
  /**
   * 工具可用性探活面（probe1，装配层注入）：GET /api/tools/probe
   * 只读回平台级前提探活快照（tools/tool-probe.ts 生产，喂
   * deriveToolAvailability 的 probes 语义）。逐请求 actor 传入，
   * 托管票与本地受信面同路（站点网关以托管票按助手取逐用户
   * 前提，或回环无票取平台级）；探活绝不真调用任何工具。
   * 未注入整组 404，站点据此降级 needs_probe，不假 ready。
   */
  toolProbe?: {
    probe: (
      actor: { userId?: string; botId?: string; hosted: boolean },
    ) => Promise<unknown>;
  };
  /**
   * 外部 agent 注册表管理面（A2A 出站协作批，装配层注入）：服务
   * 本体在 dispatch/external-agents.ts（ExternalAgentRegistry），
   * 本面只是其 HTTP 视图——GET/POST /api/external-agents、
   * GET/PATCH/DELETE /api/external-agents/:ref、
   * POST /api/external-agents/:ref/refresh。未注入整组 404；
   * 托管 actor 整组不可达（管理面只对本地装配身份开放，与
   * promptVersions/runReview 同纪律）。视图只含记录本体（名字/
   * 地址/凭据引用名/卡面摘要）——凭据值从不存在于注册表里，
   * 本面无从泄露。
   */
  externalAgents?: ExternalAgentRegistry;
  /**
   * 外部 agent 凭据写入缝（注册表接线批，装配层注入）：管理面的
   * PUT/DELETE /api/external-agents/:ref/credential 经此把凭据值
   * 写进 providerVault（托管命名空间 "a2a-ext:<名>"）——协议服务
   * 本体不持保险库，只持这对写/删函数。未注入时凭据端点回 503
   * vault-unavailable；注入实现在保险库锁定/未配时抛错，路由同
   * 样映射 503。凭据值只从请求体流向本缝，不入任何回执/日志。
   */
  externalAgentCredentials?: {
    set(vaultRef: string, secret: string): void;
    remove(vaultRef: string): void;
  };
  /**
   * A2A 服务端面（A2A P2，装配层注入）：per-bot 组装口——
   * GET /a2a/:botId/.well-known/agent-card.json 与
   * POST /a2a/:botId/a2a（JSON-RPC）两个挂载点，纯函数面在
   * dispatch/server.ts。未注入整组 404（缺省关口径：装配侧
   * 开关关时不注入本面）。authorize 缺省＝本地受信面主体
   * "local"；装配侧给了校验回调时回 undefined 即 401。
   */
  a2a?: {
    /** 按 bot＋请求主体组装 deps（任务门面按主体绑定归属）；未知 bot 返回 undefined → 404。 */
    depsFor: (botId: string, subject: string) => A2aServerDeps | undefined;
    authorize?: (req: IncomingMessage) => string | undefined;
  };
  /**
   * 晨间简报面（T-84 第二波批十九，W2-19，装配层注入）：落盘店
   * 路径＋已解析档案口＋名册口＋送达编排（server-main 以 W2-18
   * outbox＋绑定实现）。未注入时简报服务不存在、三端点 404、调
   * 度不武装。服务本体在 server 闭包内组装（源素材 log/plans/
   * faces/memory 同在手边）。
   */
  briefing?: {
    storePath: string;
    profileOf: (botId: string) => BotProfile | undefined;
    bots: () => string[];
    deliver: (botId: string, input: { text: string; localDate: string }) => BriefingDelivery[];
    langOf?: (botId: string) => string | undefined;
    now?: () => number;
    onError?: (error: unknown, context: string) => void;
  };
}

/** 答复缓存管理面（W2-14）：实现在 server-main（store 与作用域解析同源）。 */
export interface AnswerCacheAdminFace {
  statusFor(
    actor: ActorRef,
    hosted: boolean,
  ): {
    installed: boolean;
    totalEntries: number;
    scopes: { scopeHash: string; entries: number; hits: number; epoch: number }[];
    recoveredFromCorruption: { count: number; lastAt: number } | null;
  };
  flushFor(
    actor: ActorRef,
    hosted: boolean,
    scope: "mine" | "all",
  ): { ok: true; epoch?: number } | { ok: false; code: string };
}

/** 提示词版本面（W2-06）：store 为事实源，runEval 是唯一绑账入口。 */
export interface PromptVersionsServerFace {
  readonly store: PromptVersionStore;
  runEval(sourceId: string, seq: number): Promise<PromptEvalBinding>;
}

/**
 * 审批推送面（T-84 批三）：订阅归属＝逐请求 actor（本地装配身份
 * 或托管票据身份），隔离在面内按 actor 折算，路由不另判。
 * subscribe 的校验错误（PushValidationError）由路由映射 400。
 */
export interface PushServerFace {
  readonly publicKey: string;
  list(actor: ActorRef): { id: string; createdAt: number }[];
  subscribe(
    actor: ActorRef,
    input: { endpoint: unknown; keys: unknown; lang?: string },
  ): { id: string; createdAt: number; created: boolean };
  unsubscribe(actor: ActorRef, id: string): boolean;
  stats(): { sent: number; failed: number; removed: number };
}

export interface EmotionServerFace {
  view(botId: string): EmotionView | undefined;
  reset(botId: string, actor?: ActorRef): EmotionView | undefined;
  toolCall(botId: string, toolName: string): { text: string } | { error: string };
}

/**
 * 上传面（全量补迁接线，T-22）：UploadStore 的 HTTP 路由。
 * POST /api/uploads 收原始字节（文件名走 x-file-name 头、mime 走
 * content-type），按装配 actor 绑定暂存；GET /api/uploads/<id>
 * 按同一绑定读回——绑定不符与未知 id 同形态 404，不泄露存在性。
 * 活动格式（HTML/SVG 等）与可执行体强制 attachment 下载，永不
 * 在本站内联打开（条 148 安全边界）；图片/文本才可内联。
 */
export interface UploadsServerFace {
  store: UploadStore;
  /**
   * 附件物化（T-108 批三十一，设计 §3.2／H-4）：run 消费引用时
   * 把字节落进该 actor 的工作区，返回工作区相对路径（形如
   * `inbox/<name>`）。zip 等「只存不读」类附件由此可被 Agent 用
   * 文件/zip 工具在工作区内打开——物化只落盘、不预解压。未注入
   * 或落盘失败回 undefined，消费回落到旧「只存不读」注记。
   */
  materialize?: (actor: ActorRef, upload: { name: string; bytes: Buffer }) => string | undefined;
}

/**
 * 记忆面（批 8，可选注入）：面板与外部消费者读记忆状态、块与事实
 * （含时点回溯）。T-84 批一修订 T-8-09 口径：本面＝读＋管理面写——
 * 事实的列/查/改/删与块编辑经 MemoryService 管理面收口（唯一写入口）
 * 并入审计；botId 缺省取装配 actor 的 botId（本机受信面）；托管
 * actor 仍只许自家 bot（分级见路由内注释）。
 */
export interface MemoryServerFace {
  service: MemoryService;
  defaultBotId?: string;
  /** 文档摄入面（W2-16）：未注入时 /api/memory/documents* 整组 404。 */
  documents?: DocumentIngestionService;
}

/**
 * 插件面（批 7，可选注入）：安装/授权/启停/更新裁决/设置/卸载的 REST
 * 面。未注入时 /api/plugins* 一律 404。视图投影只含公开描述与授予
 * 摘要——签名值与密钥值永不经此面流出（记录里本来也不存）。
 */
export interface PluginsServerFace {
  host: PluginHost;
  /**
   * 托管票四动作面（窄口批 A）：在场时托管票仅放行 install/
   * uninstall/disable/enable 四动作（handler 内归属＋策略复核）；
   * 缺省不在场＝托管票插件面整组 404（与 1.8.0 逐字一致）。
   */
  hostedActions?: HostedPluginActions;
}

export interface ProtocolServerHandle {
  server: Server;
  listen(port: number, host: string): Promise<{ port: number; host: string }>;
  close(): Promise<void>;
  activeRun(sessionId: string): boolean;
  /**
   * 手机长程面控制缝（身体 B5 合并批）：把在飞 run 的暂停闸/
   * 取消柄以会话为键暴露给装配侧的 PhoneRunControl 适配——与
   * HTTP 控制端点共用同一张 runControls 表、同一套语义（暂停只
   * 置闸、恢复须先有暂停请求、取消走 AbortController），审计事
   * 件同为 LoopPauseRequested/LoopResumeRequested/
   * LoopCancelRequested 并带 via:"phone-channel" 标明来源面。
   * 无在飞 run 回 run-not-found；resume 时闸未置位回
   * run-not-active（与端点 409 not-paused 同义、按桥错误码词
   * 汇映射）。授权不在此面：调用方（设备通道）已以配对设备签
   * 名认证调用者＝主人本人，此缝只转手活控制柄。
   */
  controlActiveRun(
    sessionId: string,
    action: "pause" | "resume" | "cancel",
  ): { ok: true } | { ok: false; code: "run-not-found" | "run-not-active" };
  /** 在飞 run 的活控制事实（手机长程面 run 视图的 pausing 判定源）；无在飞 run 时 active=false。 */
  activeRunFacts(sessionId: string): { active: boolean; pauseRequested?: boolean };
}

/** 每会话 run 幂等键保留上限（超限按插入序淘汰最旧，见 T-25 A1）。 */
const RUN_MSG_ID_LIMIT = 256;

/**
 * 外部 agent 凭据的保险库托管命名空间（注册表接线批）：经管理面
 * 写入的凭据一律落 "a2a-ext:<名>"，与 provider 键的 "provider:"
 * 命名空间分开——用户起的凭据名永远撞不到供应商键，删除/解绑
 * 的连带清理也只认这个前缀，命名空间外一律不碰。
 */
export const EXTERNAL_AGENT_CREDENTIAL_PREFIX = "a2a-ext:";

/** 凭据名净化：小写＋只留 [a-z0-9._-]＋≤48 字；净化后为空回落按 agent ref 派生。 */
export function sanitizeExternalCredentialName(name: string | undefined, ref: string): string {
  const cleaned = sliceZeroFortyEight(
    (name ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, ""),
    0,
    48,
  );
  if (cleaned) return cleaned;
  return `agent-${ref.replace(/^ext_/, "").slice(0, 12).toLowerCase()}`;
}

export function createProtocolServer(options: ProtocolServerOptions): ProtocolServerHandle {
  const assemblyActor: ActorRef = options.actor ?? { userId: "web" };
  const assemblyApprover = options.approverIdentity ?? assemblyActor.userId ?? "web";
  // W2-19：简报服务在源素材（plans/botOf/listSessionIds）就绪后
  // 组装（下方），此处先留迟绑定引用——档案 PUT 写后经 faces 的
  // onBotProfileUpdated 钩子回调 syncBot 重武装（钩子只在请求期
  // 触发，届时服务已组装完毕）。
  let briefingService: BriefingService | undefined;
  // —— 暴露清单变更审批（T-84 第二波批二十，W2-20）：档案店随
  // faces.bots 注入时组装服务并 start() 对账（补应用上次进程已
  // 批未应用的变更）；gate 经 faceRouter 注入 faces 的 PUT
  // profile 拦截。无 bots 档案面则整组缺省（无从变更清单）。
  const exposureChanges = options.faces?.bots
    ? new ExposureChangeService({
        log: options.log,
        hub: options.hub,
        profiles: options.faces.bots.profiles,
      })
    : undefined;
  exposureChanges?.start();
  const faceRouter = options.faces
    ? createT33FaceRouter({
        ...options.faces,
        onBotProfileUpdated: (botId) => briefingService?.syncBot(botId),
        ...(exposureChanges
          ? {
              exposureGate: {
                propose: (botId: string, proposed: ExposureList, actor?: ActorRef) =>
                  exposureChanges.propose(botId, proposed, actor),
              },
            }
          : {}),
      })
    : undefined;
  const loops = new Map<string, Promise<AgentLoop>>();
  const runs = new Map<string, Promise<unknown>>();
  const createdSessions = new Set<string>();
  // run 幂等表（审计跟进批 T-25）：(会话, clientMsgId) → 提交状态。
  // 客户端超时重试/终局后重发同一键，一律去重——不开第二轮、不重复
  // 计费（SA 审计第 2 条：SA 有 clientMsgId 幂等，框架协议面此前缺）。
  // 与 runs 同生命周期：进程内保存、重启即清（不假装持久）。
  const runMsgIds = new Map<string, Map<string, { state: "active" | "finished"; runId?: string; outcome?: string }>>();
  // loopcont32: admission-in-flight sessions. The dedupe/session
  // checks used to be separated from registration by awaits
  // (loopFor, attachment consume), so two concurrent same-
  // clientMsgId POSTs both passed and opened two runs (double
  // charge/duplicate bubble; sites activeRuns vs session gate
  // disagreed). Reserve synchronously in the check tick.
  const admittingRuns32 = new Set<string>();
  /* loopcont48: admitting projection registry — assembly phase is
     visible in /state (status admitting + compat running) instead of
     masquerading as idle/finished-old-answer. */
  const admittingInfo48 = new Map<string, { runId: string; clientMsgId?: string; startedAt: number; phase: string }>();
  // run 级取消（T-32 G-7）：在飞 run 的控制柄（runId＋AbortController）。
  // 协议面此前只有「整条 run 承诺」没有把手——Mini App/客户端要停
  // 一次运行只能断连等它自己结束；本表与 runs 同生命周期。
  // 批四追加 gate：执行舱暂停闸（RunPauseGate），同条目同生命周期。
  const runControls = new Map<
    string,
    { runId: string; controller: AbortController; gate: RunPauseGate }
  >();
  // 托管 run 兜底计数（T-108 批三十一）：正闸在 sites 网关，本处
  // 只给带票请求留硬顶；缺省与 runiso2 站点闸对齐（每账号 4／
  // 全局 12，2026-12-19 无硬限制批由 2/6 抬齐——兜底不许比正闸
  // 更紧）；受理时预订、run 终局或建 loop 失败时释放。本地无票
  // 请求不计。
  const hostedRunCaps = {
    perUser: options.hosted?.maxActiveRunsPerUser ?? 4,
    global: options.hosted?.maxActiveRunsGlobal ?? 12,
  };
  const hostedActiveByUser = new Map<string, number>();
  let hostedActiveTotal = 0;
  let runSeq = 0;

  // —— 计划卡表（T-84 第二波批三，W2-03）：进程内态，与 runs 表
  // 同寿命（重启即失，未批准的卡须重新生成；审计痕迹在事件日志
  // 里不丢）。卡状态回填两路同映射：run 收尾链主回填＋GET 时按
  // finished 事件对账（防「run 已终局、卡永停 approved」窗口）。
  const plans = new Map<string, PlanCard>();
  // 计划卡推演预算暂存（T-234 D5）：建卡时下发的档位参数随卡
  // 暂存，批准执行 run 按同档跑（此前批准 run 走自托管 Pro 缺
  // 省，free 建的卡批准后反而更宽）。不入卡形状（卡面只带
  // ceiling 派生块），与 plans 同寿命。
  const planDeductionBudgets = new Map<string, DeductionBudget>();
  let planSeq = 0;

  // —— 交接草稿表（T-84 第二波批十三，W2-13）：进程内态，与计划
  // 卡表同寿命纪律（重启即失，须重新 prepare；审计痕迹在事件
  // 日志）。草稿是唯一可编辑面：摘要经用户确认才落新会话。
  interface HandoffDraftRecord {
    draftId: string;
    sessionId: string;
    createdAt: number;
    /** prepare 时点已过遮盖闸的草稿正文（遮盖标记对用户可见）。 */
    summaryText: string;
    carryOver: HandoffCarryOver;
    digest: string;
    instructionHash: string;
    /** prepared 事件落账后的会话 sessionSeq：commit 新鲜度闸的起点。 */
    watchSeq: number;
    redactions: { type: string; count: number }[];
    status: "proposed" | "committing" | "committed" | "discarded" | "superseded";
  }
  const handoffDrafts = new Map<string, HandoffDraftRecord>();
  let handoffSeq = 0;
  const planStatusForRun = (status: string): PlanCardStatus =>
    status === "completed" ? "completed" : status === "cancelled" ? "aborted" : "failed";
  const applyPlanRunOutcome = (card: PlanCard, status: string, reasonCode?: string): void => {
    card.status = planStatusForRun(status);
    card.outcome = `${status}/${reasonCode ?? "failed"}`;
    card.updatedAt = Date.now();
  };
  const reconcilePlanCard = (card: PlanCard): void => {
    if (card.status !== "approved" || !card.runId) return;
    const events = options.log.readSession(card.sessionId);
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]!;
      if (event.type !== EventTypes.LoopFinished) continue;
      const data = (event.data ?? {}) as {
        status?: unknown;
        reasonCode?: unknown;
        plan?: { planId?: unknown };
      };
      if (data.plan?.planId !== card.planId) continue;
      applyPlanRunOutcome(
        card,
        typeof data.status === "string" ? data.status : "failed",
        typeof data.reasonCode === "string" ? data.reasonCode : undefined,
      );
      return;
    }
  };

  // —— 计划卡组装共用段（W2-03 提卡与 W2-04 盘问交棒共用同一组
  // 装，不许出第二套卡语义）：proposePlan 成功前不落卡（失败点
  // 只在提案段——无半卡），成功后同步组装入卡表。
  const buildPlanCard = async (
    loop: AgentLoop,
    info: {
      sessionId: string;
      actor: ActorRef;
      task: string;
      taskKind: "coding" | "general";
      frugal: boolean;
      deductionBudget?: DeductionBudget;
    },
  ): Promise<PlanCard> => {
    const planId = `plan-${++planSeq}`;
    const proposal = await loop.proposePlan({
      sessionId: info.sessionId,
      actor: info.actor,
      task: info.task,
      taskKind: info.taskKind,
      frugal: info.frugal,
      planId,
      ...(info.deductionBudget ? { deductionBudget: info.deductionBudget } : {}),
    });
    const now = Date.now();
    const card: PlanCard = {
      planId,
      sessionId: info.sessionId,
      task: info.task,
      taskKind: info.taskKind,
      frugal: info.frugal,
      steps: proposal.steps,
      deduction: proposal.deduction,
      estimate: proposal.estimate,
      planningCostUsd: proposal.planningCostUsd,
      status: "proposed",
      version: 1,
      digest: proposal.digest,
      createdAt: now,
      updatedAt: now,
    };
    plans.set(planId, card);
    if (info.deductionBudget) {
      planDeductionBudgets.set(planId, info.deductionBudget);
    }
    return card;
  };

  // —— 计划拒绝共用段（W2-07）：专用 reject 端点与统一待批堆的
  // 顺序裁决共用同一落账路径——状态翻转＋loop/plan-rejected 事
  // 件只此一处，不许出第二套拒绝语义。调用方先行校验卡存在且
  // status==="proposed"（各自的错误口径在调用方）。
  const rejectPlanCard = (card: PlanCard, by: ActorRef): void => {
    card.status = "rejected";
    card.updatedAt = Date.now();
    options.log.append(
      card.sessionId,
      EventTypes.LoopPlanRejected,
      { planId: card.planId, version: card.version },
      by,
    );
  };

  // —— 盘问记录表（T-84 第二波批四，W2-04）：进程内态，与 plans
  // 卡表同寿命（重启即失，未完成的盘问须重新发起；审计痕迹在事
  // 件日志里不丢）。在飞集防 complete/skip 建卡 await 段的并发
  // 双建卡（进程内辅助态，不入记录形状）。
  const interviews = new Map<string, Interview>();
  // 盘问推演预算暂存（T-234 D5）：创建时下发的档位参数随盘问
  // 暂存，complete/skip 交棒建卡时带给 buildPlanCard（此前创建
  // 面解析了预算却没人用，交棒卡恒走缺省 ceiling）。
  const interviewDeductionBudgets = new Map<string, DeductionBudget>();
  const interviewsInFlight = new Set<string>();
  let interviewSeq = 0;

  // —— 执行舱读面（T-84 批四）：快照组装与控制柄解析 ——
  // 快照数据源三处既有事实：投影状态（bridge.state）、内核日志
  // （log）、在飞控制柄（runControls）；组装本身在 run-view.ts 纯
  // 折叠，本处只负责取数与归属过滤。
  const runSnapshotFor = (sessionId: string): RunSnapshotView => {
    const control = runControls.get(sessionId);
    return assembleRunSnapshot({
      sessionId,
      state: options.bridge.state(sessionId),
      events: options.log.readSessionFromIndex(sessionId),
      control: control
        ? {
            active: true,
            runId: control.runId,
            pauseRequested: control.gate.isPauseRequested(),
          }
        : { active: false },
    });
  };

  // 控制端点共用解析（批四裁定 D5）：路径 runId 等于在飞 control
  // 的服务端 runId、或等于在飞 turn 的桥 runId（run-<turn/start
  // 全局 seq>）均认——同会话同时只有一个在飞 run，无歧义；其余
  // 404。无在飞 control 时 409（与既有 cancel 口径一致）。
  const resolveRunControl = (
    sessionId: string,
    runId: string,
  ):
    | { ok: true; control: { runId: string; controller: AbortController; gate: RunPauseGate } }
    | { ok: false; status: number; error: string } => {
    const control = runControls.get(sessionId);
    if (!control) return { ok: false, status: 409, error: "no-active-run" };
    if (control.runId === runId) return { ok: true, control };
    const events = options.log.readSession(sessionId);
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]!.type === EventTypes.TurnStart) {
        if (runId === `run-${events[i]!.seq}`) return { ok: true, control };
        break;
      }
    }
    return { ok: false, status: 404, error: "run-not-found" };
  };
  // D50 巨石净减第二十片：cancel/pause/resume 三站解析失败
  // 应答收口（404 才带 runId、键序不变）；失败已应答回 undefined。
  const resolveRunControlOrReply = (
    res: ServerResponse, sessionId: string, runId: string,
  ): { runId: string; controller: AbortController; gate: RunPauseGate } | undefined => {
    const resolved = resolveRunControl(sessionId, runId);
    if (resolved.ok) return resolved.control;
    sendJson(res, resolved.status, {
      error: resolved.error,
      sessionId,
      ...(resolved.status === 404 ? { runId } : {}),
    });
    return undefined;
  };

  // 读面共用解析（全量能力执行线第一波，O-01）：timeline/review/
  // review-notes 三个读面与控制端点同口径认两形 id。注意两形同
  // 形——服务端 runId 是 run-<进程内 run 计数>（POST /runs 返回
  // 值），桥形 turnRunId 是 run-<turn/start 全局 seq>，数字域不同
  // 但形状相同。故解析序与 resolveRunControl（D5）逐字一致：先认
  // 在飞快照的服务端 runId（命中即归一为该轮 turnRunId），其余
  // run-<数字> 按桥形解释。旧轮的服务端 id 不落盘、无从解析，仍
  // 404（与控制端点无在飞 run 时不可解析同界）；未知 id 仍 404。
  const resolveReadTurnRunId = (sessionId: string, requested: string): string | undefined => {
    const snapshot = runSnapshotFor(sessionId);
    if (snapshot.runId && snapshot.runId === requested) return snapshot.turnRunId;
    if (/^run-\d+$/.test(requested)) return requested;
    return undefined;
  };

  // 停托管批：非 run 入口（计划建卡/批准、handoff 摘要）共用的
  // 自有凭据解析——形状校验与 runs 同契约；托管租户无凭据由
  // 调用方以 402 byok-required 拒绝（本 helper 只解析不判定）。
  const parseCredBody = (
    body: Record<string, unknown>,
  ):
    | { ok: true; modelCred?: RunModelCred; modelCreds?: RunModelCred[] }
    | { ok: false; issues: string[] } => {
    if (body.modelCred !== undefined && body.modelCreds !== undefined) {
      return { ok: false, issues: ["modelCred and modelCreds are mutually exclusive"] };
    }
    if (body.modelCred !== undefined) {
      const verdict = validateModelCred(body.modelCred);
      return verdict.ok ? { ok: true, modelCred: verdict.cred } : { ok: false, issues: verdict.issues };
    }
    if (body.modelCreds !== undefined) {
      const verdict = validateModelCreds(body.modelCreds);
      return verdict.ok ? { ok: true, modelCreds: verdict.creds } : { ok: false, issues: verdict.issues };
    }
    return { ok: true };
  };
  const byokRequiredBody = {
    error: BYOK_REQUIRED,
    issues: [
      "hosted runs require the user's own API credential (modelCred or modelCreds); platform models are retired",
    ],
  };

  const loopFor = (
    sessionId: string,
    forActor: ActorRef,
    modelCred?: RunModelCred,
    modelKeyOverride?: string,
    modelCreds?: RunModelCred[],
    mcpServers?: RunMcpServersPayload,
  ): Promise<AgentLoop> => {
    // 缓存键：无凭据＝会话本身（与此前逐字一致）；带凭据＝会话＋
    // 凭据指纹——同会话先后用两把钥必须是两个 loop（引擎在建
    // loop 时绑定凭据），指纹不可逆推 key（见 model-cred.ts）。
    // 模型覆盖（W2-28 接力续跑）同理分键：覆盖值进键，同会话原
    // 模型 loop 与接力目标 loop 互不串。凭据组（503 真兜底批）
    // 按组指纹分键，与单条指纹不同域（前缀 group:）。run 级
    // MCP 连接集（T-170 一期）同理在基础键后追一节指纹：同会话
    // 不同连接集（尤其删除连接后）必须是不同 loop——grant 与工
    // 具视图随 loop 同寿，不继承是构造性的。
    const baseKey = modelCreds
      ? `${sessionId}\ngroup:${modelCredGroupFingerprint(modelCreds)}`
      : modelCred
        ? `${sessionId}\n${modelCredFingerprint(modelCred)}`
        : modelKeyOverride
          ? `${sessionId}\nrelay:${modelKeyOverride}`
          : sessionId;
    const cacheKey = mcpServers
      ? `${baseKey}\nmcp:${mcpServersFingerprint(mcpServers)}`
      : baseKey;
    let loop = loops.get(cacheKey);
    if (!loop) {
      loop = options.loopFactory(sessionId, forActor, modelCred, modelKeyOverride, modelCreds, mcpServers);
      loops.set(cacheKey, loop);
      /* loopcont48 P1-2: a rejected factory promise used to be cached
         for the session's whole life (permanent 503). Evict on reject
         so the next run retries assembly. */
      loop.catch(() => { if (loops.get(cacheKey) === loop) loops.delete(cacheKey); });
    }
    return loop;
  };

  // D47+D48 巨石净减：十一站「建 loop 失败即 503 engine-
  // unavailable」同形收口。thunk 传入使参数求值与 loopFor 同步
  // 抛仍在 try 内；失败回 null 哨兵（sendCaughtError 为 void，
  // 原 return 其值即 return undefined）；清理动作经 onError 在
  // send 前执行，与原 catch 内序逐字一致（清理抛则不发 503）。
  const loopOr503 = async (
    res: ServerResponse,
    make: () => Promise<AgentLoop>,
    onError?: () => void,
  ): Promise<AgentLoop | null> => {
    try {
      return await make();
    } catch (error) {
      onError?.();
      sendCaughtError(res, 503, "engine-unavailable", error);
      return null;
    }
  };

  // —— 马拉松执行面（T-169 二期）：凭据组拆 N 个单条 loop 在影子
  // 会话上并行赛跑（隔离模型见 protocol/marathon.ts 文件头），
  // 胜者整轮事件按序回灌真实会话账、终局事件的 usage 改写为全
  // 场守恒总账＋marathon 明细块。回灌完成后本 run 在真实账上与
  // 单跑逐字同构（RunReceived→TurnStart→…→LoopFinished→TurnEnd），
  // bridge 投影/站点结算/接力钩子全部按既有路径消费，零新面。
  interface MarathonRunRequest {
    sessionId: string;
    runId: string;
    actor: ActorRef;
    creds: RunModelCred[];
    groupLoop: AgentLoop;
    mcpServers?: RunMcpServersPayload;
    /** 与普通 run 完全同一份 LoopRunOptions（sessionId/signal/pauseControl 由本面逐参赛者覆写）。 */
    baseOptions: LoopRunOptions & { deductionBudget?: DeductionBudget };
    parentSignal: AbortSignal;
    options: MarathonOptions;
  }

  /** 组内位置标签（与 buildLoop 链装配同词表：组首 primary、第 N 条 site-N）。 */
  const marathonEntryLabel = (index: number): string =>
    index === 0 ? "primary" : `site-${index}`;

  /**
   * 未落定参赛者的用量恢复：影子账里有 LoopFinished 就用它的终
   * 局账；否则逐条 gateway/usage 的 normalized 求和（token 精确
   * ——与 loop 终局账同源数据；costUsd 无从定价记 0 并以
   * usageRecovered 标记，绝不编数）。span 外（fork 种子段）的账
   * 不计（那是先前回合的）。
   */
  const marathonRecoveredUsage = (
    shadowId: string,
    spanStart: number,
  ): { usage: LoopUsageTotals; recovered: boolean } => {
    const events = options.log.readSession(shadowId);
    for (let i = events.length - 1; i >= spanStart; i--) {
      if (events[i]!.type === EventTypes.LoopFinished) {
        const usage = (events[i]!.data as { usage?: LoopUsageTotals } | undefined)?.usage;
        if (usage) return { usage: { ...emptyUsageTotals(), ...usage }, recovered: true };
      }
    }
    const usage = emptyUsageTotals();
    let seen = false;
    for (let i = spanStart; i < events.length; i++) {
      const event = events[i]!;
      if (event.type !== EventTypes.GatewayUsage) continue;
      const normalized = (event.data as { normalized?: Record<string, unknown> } | undefined)
        ?.normalized;
      if (!normalized) continue;
      seen = true;
      const num = nonNegativeFiniteOrZero; /* D164 */
      usage.modelCalls += 1;
      usage.inputTokens += num(normalized.inputTokens);
      usage.outputTokens += num(normalized.outputTokens);
      usage.cachedInputTokens += num(normalized.cachedInputTokens);
      usage.cacheWriteInputTokens += num(normalized.cacheWriteInputTokens);
    }
    return { usage, recovered: seen };
  };

  const executeMarathonRun = async (
    request: MarathonRunRequest,
  ): Promise<LoopRunResult | undefined> => {
    const { sessionId, actor, creds, groupLoop } = request;
    const log = options.log;
    const raceTag = request.runId.replace(/^run-/, "");
    // 推演预算（T-234 D4）：缺席＝自托管 Pro 缺省。parallelism
    // 硬闸封顶参赛数（受理面已拒 parallelism<2，此处再设防：
    // 执行面被别的入口直调时闸仍在）；超帽凭据不跑不计费，封
    // 顶数入 verification 块留痕。回落程仍用完整凭据组顺序链。
    const budget = request.baseOptions.deductionBudget ?? DEFAULT_DEDUCTION_BUDGET;
    const parallelismCap =
      budget.parallelism === null
        ? MARATHON_MAX_RACERS
        : clampOneCap(MARATHON_MAX_RACERS, budget.parallelism);
    const distinctCreds = new Set(creds.map((c) => modelCredFingerprint(c))).size;
    const capApplied = distinctCreds > parallelismCap ? parallelismCap : undefined;
    // 参赛者集合：组内前 parallelismCap 条（组序＝优先级序）；
    // 同指纹的重复条目合并为一名参赛者（同一把钥和自己赛跑没
    // 有意义，位置标签取其首现位置——站点组内本不应有逐字重
    // 复条目）。
    interface Racer {
      groupIndex: number;
      cred: RunModelCred;
      shadowId: string;
      seedLength: number;
      loop?: AgentLoop;
      buildFailed: boolean;
    }
    const racers: Racer[] = [];
    const seenFingerprints = new Set<string>();
    for (let i = 0; i < Math.min(creds.length, parallelismCap); i++) {
      const fingerprint = modelCredFingerprint(creds[i]!);
      if (seenFingerprints.has(fingerprint)) continue;
      seenFingerprints.add(fingerprint);
      racers.push({
        groupIndex: i,
        cred: creds[i]!,
        shadowId: "",
        seedLength: 0,
        buildFailed: false,
      });
    }
    // 影子会话：fork 真实会话的已完成回合前缀作历史种子（参赛者
    // 以 seedHistory 从自己影子账回灌，与真实 run 同口径）；id
    // 冲突（进程重启后场次号复用）时追加后缀直到可用。
    const forkShadow = (index: number): { shadowId: string; seedLength: number } => {
      let shadowId = marathonShadowSessionId(sessionId, raceTag, index);
      let suffix = 0;
      while (log.hasSession(shadowId)) {
        suffix++;
        shadowId = `${marathonShadowSessionId(sessionId, raceTag, index)}-${suffix}`;
      }
      log.fork(sessionId, shadowId, actor);
      return { shadowId, seedLength: log.readSession(shadowId).length };
    };
    for (const racer of racers) {
      const forked = forkShadow(racer.groupIndex);
      racer.shadowId = forked.shadowId;
      racer.seedLength = forked.seedLength;
      try {
        racer.loop = await loopFor(sessionId, actor, racer.cred, undefined, undefined, request.mcpServers);
      } catch {
        // 建 loop 失败（装配漂移）：该名按真失败记账、用量零，不
        // 许拖垮整场；全员如此时下方回落程同样建不出 loop——回
        // 落改走「整场失败合成终局」路径（见文末）。
        racer.buildFailed = true;
      }
    }
    const runnable = racers.filter((racer) => !racer.buildFailed && racer.loop);
    const race = await runMarathonRace({
      racers: runnable.map((racer) => ({
        start: (signal: AbortSignal) =>
          racer.loop!.run({
            ...request.baseOptions,
            sessionId: racer.shadowId,
            signal,
            pauseControl: new RunPauseGate(),
          }),
      })),
      maxMs: request.options.maxMs,
      parentSignal: request.parentSignal,
    });
    const resultOf = new Map<Racer, LoopRunResult | undefined>();
    runnable.forEach((racer, index) => resultOf.set(racer, race.results[index]));

    // —— 终局选择（T-234 D4 去伪层）：全部落定/硬截止后先过去
    // 伪再定卦，先跑完≠对。
    // 1) 二档候选（completed＋非空）进 V1 确定性筛（伪工具调
    //    用淘汰）；恰一过者胜、多过者查共识、无共识盲裁判、
    //    裁判不可用如实未定（selectMarathonWinner 纯判定）；
    // 2) 无候选过验且硬截止：交卷最完整已产出文本（未验证，
    //    如实标注 cutoff-unverified）；
    // 3) 以上皆无（全员失败/全被淘汰/整场取消无落定）→ 回落
    //    或整场取消终局。裁判程的消耗走 verification 账面行，
    //    计入守恒总账（去伪消耗计入预算与留痕）。
    interface Selection {
      racer?: Racer;
      result: LoopRunResult | undefined;
      outcome: "winner" | "cutoff" | "fallback" | "cancelled";
    }
    let selection: Selection | undefined;
    let verification: MarathonVerification = {
      tier: "V1",
      method: "none",
      disposition: "none",
      candidateEntryIds: [],
      rejected: [],
      ...(capApplied !== undefined ? { parallelismCap: capApplied } : {}),
    };
    let judgeLine: MarathonRacerLine | undefined;
    if (!race.parentAborted) {
      // 候选组装：落定名次按 settleOrder；survivors 签名与自报
      // 未定自各路影子账最后一条 accepted 推演记录读（切种子
      // 段，先前回合记录不污染本场）。
      const settleRank = new Map<number, number>();
      race.settleOrder.forEach((runnableIndex, rank) => settleRank.set(runnableIndex, rank));
      const candidates: MarathonCandidate[] = [];
      runnable.forEach((racer, runnableIndex) => {
        const result = resultOf.get(racer);
        if (!isMarathonWinningResult(result)) return;
        let survivorsSignature: string | undefined;
        let unsettledRecord = false;
        const span = log.readSession(racer.shadowId).slice(racer.seedLength);
        for (let i = span.length - 1; i >= 0; i--) {
          const event = span[i]!;
          if (event.type !== LOOP_DEDUCTION_EVENT) continue;
          const data = event.data as {
            disposition?: unknown;
            record?: {
              decider?: unknown;
              survivors?: unknown;
              candidates?: { id?: unknown; label?: unknown }[];
            };
          };
          if (data.disposition !== "accepted" || !data.record) continue;
          unsettledRecord = data.record.decider === "unsettled";
          if (Array.isArray(data.record.survivors) && data.record.survivors.length) {
            const labelOf = new Map<string, string>();
            for (const c of data.record.candidates ?? []) {
              if (typeof c.id === "string" && typeof c.label === "string") {
                labelOf.set(c.id, trimLowerCase(c.label));
              }
            }
            const labels = data.record.survivors
              .filter((id): id is string => typeof id === "string")
              .map((id) => labelOf.get(id) ?? id)
              .sort();
            if (labels.length) survivorsSignature = labels.join("\u0001");
          }
          break;
        }
        candidates.push({
          index: racers.indexOf(racer),
          entryId: marathonEntryLabel(racer.groupIndex),
          text: result!.finalText!,
          settleRank: settleRank.get(runnableIndex) ?? runnableIndex,
          ...(survivorsSignature ? { survivorsSignature } : {}),
          ...(unsettledRecord ? { unsettledRecord: true } : {}),
        });
      });
      const verdict = selectMarathonWinner(candidates, budget);
      const rejectedView = verdict.rejected.map((r) => ({
        entryId: r.entryId,
        reason: r.reason,
      }));
      const candidateEntryIds = verdict.candidateIndexes.map(
        (index) => marathonEntryLabel(racers[index]!.groupIndex),
      );
      if (verdict.kind === "winner") {
        const racer = racers[verdict.index]!;
        selection = { racer, result: resultOf.get(racer), outcome: "winner" };
        verification = {
          tier: verdict.tier,
          method: verdict.method,
          disposition: verdict.disposition,
          candidateEntryIds,
          rejected: rejectedView,
          ...(capApplied !== undefined ? { parallelismCap: capApplied } : {}),
        };
      } else if (verdict.kind === "judge") {
        // 盲裁判（V2/V3，ceiling 定档）：组首凭据 loop 在新影
        // 子会话跑一程 tool-less 裁判，候选匿名、判据明示、只
        // 认 JSON 裁决。裁判超时封顶（硬截止后额外耗时有界且
        // 如实入账）；裁判失败/裁决非法 → 未定处置交付最早过
        // V1 者，绝不猜。裁判消耗单列 verification 行。
        const judgeTier = budget.verificationCeiling === "V3" ? "V3" : "V2";
        const judgeCandidates = verdict.candidateIndexes.map(
          (index) => candidates.find((c) => c.index === index)!,
        );
        const judgeRacer = runnable[0] ?? racers[0]!;
        const forked = forkShadow(creds.length + 1);
        const judgeController = newAbortController();
        const judgeTimeoutMs = Math.min(
          120_000,
          Math.max(30_000, Math.floor(request.options.maxMs / 5)),
        );
        const judgeTimer = setTimeoutValue(() => judgeController.abort(), judgeTimeoutMs);
        judgeTimer.unref?.();
        const onParentAbortJudge = (): void => judgeController.abort();
        if (request.parentSignal.aborted) judgeController.abort();
        else {
          request.parentSignal.addEventListener("abort", onParentAbortJudge, {
            once: true,
          });
        }
        let judgeResult: LoopRunResult | undefined;
        try {
          const judgeLoop =
            judgeRacer.loop ??
            (await loopFor(sessionId, actor, judgeRacer.cred, undefined, undefined, request.mcpServers));
          judgeResult = await judgeLoop.run({
            ...request.baseOptions,
            sessionId: forked.shadowId,
            task: buildMarathonJudgeTask(
              request.baseOptions.task,
              judgeCandidates.map((c) => ({ text: c.text })),
            ),
            toolAccess: "none",
            seedHistory: false,
            signal: judgeController.signal,
            pauseControl: new RunPauseGate(),
          });
        } catch {
          judgeResult = undefined;
        } finally {
          clearTimeoutValue(judgeTimer);
          request.parentSignal.removeEventListener("abort", onParentAbortJudge);
        }
        if (judgeResult) {
          judgeLine = {
            entryId: marathonEntryLabel(judgeRacer.groupIndex),
            model: judgeResult.servedBy?.model ?? judgeRacer.cred.model,
            outcome: "verification",
            usage: { ...emptyUsageTotals(), ...judgeResult.usage },
          };
        } else {
          const recovered = marathonRecoveredUsage(forked.shadowId, forked.seedLength);
          if (recovered.recovered) {
            judgeLine = {
              entryId: marathonEntryLabel(judgeRacer.groupIndex),
              model: judgeRacer.cred.model,
              outcome: "verification",
              usage: recovered.usage,
              usageRecovered: true,
            };
          }
        }
        const judged =
          judgeResult && judgeResult.status === "completed" && judgeResult.finalText
            ? parseMarathonJudgeVerdict(judgeResult.finalText, judgeCandidates.length)
            : undefined;
        if (judged) {
          const winnerCandidate = judgeCandidates[judged.winnerOffset]!;
          const racer = racers[winnerCandidate.index]!;
          selection = { racer, result: resultOf.get(racer), outcome: "winner" };
          verification = {
            tier: judgeTier,
            method: "judge",
            disposition: winnerCandidate.unsettledRecord ? "unsettled" : "settled",
            candidateEntryIds,
            rejected: rejectedView,
            judgeEntryId: marathonEntryLabel(judgeRacer.groupIndex),
            ...(capApplied !== undefined ? { parallelismCap: capApplied } : {}),
          };
        } else {
          const winnerCandidate = judgeCandidates[0]!;
          const racer = racers[winnerCandidate.index]!;
          selection = { racer, result: resultOf.get(racer), outcome: "winner" };
          verification = {
            tier: judgeTier,
            method: "unsettled",
            disposition: "unsettled",
            candidateEntryIds,
            rejected: rejectedView,
            judgeEntryId: marathonEntryLabel(judgeRacer.groupIndex),
            ...(capApplied !== undefined ? { parallelismCap: capApplied } : {}),
          };
        }
      } else {
        verification = {
          tier: "V1",
          method: "none",
          disposition: "none",
          candidateEntryIds,
          rejected: rejectedView,
          ...(capApplied !== undefined ? { parallelismCap: capApplied } : {}),
        };
        if (race.hardCutoff) {
          // 硬截止交卷：各参赛者影子账里最完整的已产出文本
          // （最长者）；未经验证，如实标注。伪调用形文本不交
          // 卷（与 V1 同筛，宁回落不交付伪调用）。
          let best: { racer: Racer; text: string } | undefined;
          for (const racer of runnable) {
            const span = log.readSession(racer.shadowId).slice(racer.seedLength);
            const text = lastAssistantText(span);
            if (!text) continue;
            if (marathonCandidateRejection(text)) continue;
            if (!best || text.length > best.text.length) best = { racer, text };
          }
          if (best) {
            selection = { racer: best.racer, result: resultOf.get(best.racer), outcome: "cutoff" };
            verification = {
              ...verification,
              method: "cutoff-unverified",
              disposition: "unsettled",
            };
          }
        }
      }
    }
    if (!selection && race.parentAborted) {
      // 整场取消：任一已落定参赛者的终局即本场终局（其账回灌后
      // 与用户手动取消单跑同构；不称胜者，账面行按 aborted 记）；
      // 全未落定走合成终局。取消不验证（verification=none）。
      for (const racer of runnable) {
        const result = resultOf.get(racer);
        if (result) {
          selection = { racer, result, outcome: "cancelled" };
          break;
        }
      }
    }

    // —— 回落一期（全员未达二档）：组 loop 在新影子会话上按一期
    // 顺序链整程跑（平台兜底在链内），其终局即本 run 终局；马拉
    // 松硬截止不再叠加到回落程上（回落是保底，loop 自有限额）。
    let fallbackRacer: Racer | undefined;
    let fallbackResult: LoopRunResult | undefined;
    if (!selection && !race.parentAborted) {
      const forked = forkShadow(creds.length);
      fallbackRacer = {
        groupIndex: creds.length,
        cred: creds[0]!,
        shadowId: forked.shadowId,
        seedLength: forked.seedLength,
        buildFailed: false,
      };
      try {
        fallbackResult = await groupLoop.run({
          ...request.baseOptions,
          sessionId: forked.shadowId,
          signal: request.parentSignal,
          pauseControl: new RunPauseGate(),
        });
      } catch {
        fallbackResult = undefined;
      }
      if (fallbackResult) {
        selection = { racer: fallbackRacer, result: fallbackResult, outcome: "fallback" };
      }
    }
    const fellBack = selection?.outcome === "fallback";

    // —— 逐参赛者账面行（守恒：完成载荷总 usage＝各行之和）：
    const lines: MarathonRacerLine[] = [];
    for (const racer of racers) {
      const isSelected = selection?.racer === racer;
      const result = resultOf.get(racer);
      let outcome: MarathonRacerLine["outcome"];
      if (isSelected && selection!.outcome === "cutoff") outcome = "cutoff";
      else if (isSelected && selection!.outcome === "winner") outcome = "winner";
      else if (isSelected) outcome = "aborted";
      else if (racer.buildFailed) outcome = "failed";
      else if (!result) outcome = "aborted";
      else if (result.status === "completed") outcome = "superseded";
      else if (result.status === "cancelled") outcome = "aborted";
      else outcome = "failed";
      let usage: LoopUsageTotals;
      let usageRecovered = false;
      if (result) {
        usage = { ...emptyUsageTotals(), ...result.usage };
      } else {
        const recovered = marathonRecoveredUsage(racer.shadowId, racer.seedLength);
        usage = recovered.usage;
        usageRecovered = recovered.recovered;
      }
      lines.push({
        entryId: marathonEntryLabel(racer.groupIndex),
        model: racer.cred.model,
        outcome,
        usage,
        ...(usageRecovered ? { usageRecovered: true } : {}),
      });
    }
    if (fellBack && fallbackRacer && fallbackResult) {
      lines.push({
        entryId: "phase1-fallback",
        model: fallbackResult.servedBy?.model ?? creds[0]!.model,
        outcome: "fallback",
        usage: { ...emptyUsageTotals(), ...fallbackResult.usage },
      });
    }
    // 去伪裁判行（D4）：与回落行互斥（裁判只在有候选过验时
    // 跑，回落只在无候选定胜时跑），行数仍封顶 8（7 参赛＋1）。
    if (judgeLine) lines.push(judgeLine);
    const totalUsage = sumUsageTotals(lines);
    // 胜者标签：定胜/交卷者＝其账面行标签；回落定胜＝回落程实际
    // served 的组内位置（其终局账自带）；回落失败或整场取消无胜
    // 者——缺省不冒称（站点据缺省知本场无 served 胜者）。
    let winnerEntryId: string | undefined;
    if (selection?.outcome === "winner" || selection?.outcome === "cutoff") {
      winnerEntryId = marathonEntryLabel(selection.racer!.groupIndex);
    } else if (
      selection?.outcome === "fallback" &&
      fallbackResult?.status === "completed" &&
      fallbackResult.servedBy?.entryId
    ) {
      winnerEntryId = fallbackResult.servedBy.entryId;
    }
    const marathonBlock: MarathonBlock = {
      ...(winnerEntryId ? { winnerEntryId } : {}),
      hardCutoff: race.hardCutoff,
      fellBack,
      racers: lines,
      verification,
    };

    // —— 回灌：被选中者整轮事件按序进真实会话账；终局事件改写
    // usage 为全场总账并挂 marathon 块；参赛者（非回落程）的
    // servedBy.entryId 重标为组内位置（单条钉链下 loop 只知
    // "primary"，站点按组序映射必须拿到组内位置）。cutoff 交卷
    // 的取消轮里，未落定的 protocol/interrupt 不回灌（其 hub 条
    // 目在影子名下、真实会话无从裁决，留在真实账上只会成僵尸
    // 待批；已落定的中断/恢复成对回灌、与正常轮同构）。
    if (selection?.racer) {
      const shadow = selection.racer;
      const span = log.readSession(shadow.shadowId).slice(shadow.seedLength);
      const resolvedInterrupts = new Set<string>();
      if (selection.outcome === "cutoff") {
        for (const event of span) {
          if (event.type === EventTypes.ProtocolResume) {
            const id = (event.data as { interruptId?: unknown })?.interruptId;
            if (typeof id === "string") resolvedInterrupts.add(id);
          }
        }
      }
      for (const event of span) {
        if (selection.outcome === "cutoff" && event.type === EventTypes.ProtocolInterrupt) {
          const id = (event.data as { interruptId?: unknown })?.interruptId;
          if (typeof id === "string" && !resolvedInterrupts.has(id)) continue;
        }
        if (event.type === EventTypes.LoopFinished) {
          const data = { ...(event.data as Record<string, unknown>) };
          data.usage = totalUsage;
          data.marathon = marathonBlock;
          if (selection.outcome !== "fallback") {
            const servedBy = data.servedBy as { entryId?: string } | undefined;
            if (servedBy && typeof servedBy === "object") {
              data.servedBy = {
                ...servedBy,
                entryId: marathonEntryLabel(shadow.groupIndex),
              };
            }
          }
          log.append(sessionId, event.type, data, event.actor, event.time);
        } else {
          log.append(sessionId, event.type, event.data, event.actor, event.time);
        }
      }
      return selection.result;
    }

    // —— 合成终局（整场取消且无任一参赛者落定、或全员建 loop 失
    // 败）：真实账上必须有一轮可结算的终局，否则会话永远停在
    // running、站点结算永不触发。形状与 loop 取消终局同构
    // （TurnStart→LoopFinished(cancelled)→TurnEnd），usage 为已
    // 恢复的全场账，marathon 块如实标注无胜者。
    log.append(sessionId, EventTypes.TurnStart, { taskKind: request.baseOptions.taskKind ?? "general" }, actor);
    log.append(
      sessionId,
      EventTypes.LoopFinished,
      {
        status: "cancelled",
        summary: "marathon run cancelled before any racer settled",
        steps: 0,
        usage: totalUsage,
        checkpointIds: [],
        marathon: marathonBlock,
      },
      actor,
    );
    log.append(sessionId, EventTypes.TurnEnd, { status: "cancelled" }, actor);
    return {
      status: "cancelled",
      sessionId,
      summary: "marathon run cancelled before any racer settled",
      steps: 0,
      usage: totalUsage,
      checkpointIds: [],
    };
  };

  // —— 限额接力（T-84 第二波批二十八，W2-28）：run 以 failed＋
  // wallSignal 终局时，按冻结判定序（relay-dispatch.ts）咨询装配
  // 派发面：通过则同会话以目标模型派发续跑（简报＝机械变更日志），
  // 结论必落 loop/relay-dispatched 或 loop/relay-refused（名单非
  // 空时）；未注入派发面时本段整体不存在。钩子挂在带 finally 清
  // 理的 tracked 承诺上——清理先行、钩子后行，runs 表状态如实。
  interface RelayRunMeta {
    actor: ActorRef;
    hosted: boolean;
    credPinned: boolean;
    modeRun: boolean;
    taskKind: "coding" | "general";
    fromModelKey: string;
  }
  const attachRelayHook = (
    tracked: Promise<import("../kernel/loop/types.js").LoopRunResult | undefined>,
    sessionId: string,
    meta: RelayRunMeta,
  ): void => {
    const dispatcher = options.relayDispatcher;
    if (!dispatcher) return;
    void tracked
      .then(async (settled) => {
        if (!settled || settled.status !== "failed" || !settled.wallSignal) return;
        const signal = settled.wallSignal;
        const events = options.log.readSession(sessionId);
        // 定位刚终局 run 的跨度：末条 loop/finished 向前找其 turn/start。
        let finishedIdx = -1;
        for (let i = events.length - 1; i >= 0; i--) {
          if (events[i]!.type === EventTypes.LoopFinished) {
            finishedIdx = i;
            break;
          }
        }
        if (finishedIdx < 0) return;
        let turnStartIdx = -1;
        for (let i = finishedIdx; i >= 0; i--) {
          if (events[i]!.type === EventTypes.TurnStart) {
            turnStartIdx = i;
            break;
          }
        }
        if (turnStartIdx < 0) return;
        const span = events.slice(turnStartIdx, finishedIdx + 1);
        const evaluation = evaluateRelay({
          targets: dispatcher.targetsFor(meta.actor.botId),
          fromModelKey: meta.fromModelKey,
          hosted: meta.hosted,
          credPinned: meta.credPinned,
          modeRun: meta.modeRun,
          resumable: relayResumable(span),
          depthUsed: wasRelayDispatched(events, turnStartIdx),
          sessionBusy: runs.has(sessionId),
          targetAvailable: (target) => dispatcher.targetAvailable(target),
        });
        if (evaluation.kind === "not-configured") return;
        if (evaluation.kind === "refused") {
          options.log.append(
            sessionId,
            EventTypes.LoopRelayRefused,
            { fromModelKey: meta.fromModelKey, signal, reason: evaluation.reason },
            meta.actor,
          );
          return;
        }
        // 目标 loop 先建后落 dispatched 账：构建失败改落 refused
        // （target-unavailable），不许先记派发再失败成无头账。
        let targetLoop: AgentLoop;
        try {
          targetLoop = await loopFor(sessionId, meta.actor, undefined, evaluation.targetModelKey);
        } catch {
          options.log.append(
            sessionId,
            EventTypes.LoopRelayRefused,
            { fromModelKey: meta.fromModelKey, signal, reason: "target-unavailable" },
            meta.actor,
          );
          return;
        }
        const changeLog = buildRelayChangeLog(span, (tool) => dispatcher.classifyTool(tool));
        const brief = renderRelayBrief({
          changeLog,
          fromModelKey: meta.fromModelKey,
          toModelKey: evaluation.targetModelKey,
          signal,
        });
        options.log.append(
          sessionId,
          EventTypes.LoopRelayDispatched,
          {
            fromModelKey: meta.fromModelKey,
            toModelKey: evaluation.targetModelKey,
            signal,
            depth: 1,
            changeLogDigest: relayChangeLogDigest(changeLog),
            counts: changeLog.counts,
            briefChars: brief.length,
          },
          meta.actor,
        );
        // 续跑登记与普通 run 同式（新 runId/AbortController/暂停
        // 闸/runs 表/活动计数）；续跑自身再撞墙时由同一钩子按深
        // 度判定落 refused（depth-exceeded），绝不三度派发。
        const contRunId = `run-${++runSeq}`;
        const controller = newAbortController();
        const gate = new RunPauseGate();
        runControls.set(sessionId, { runId: contRunId, controller, gate });
        const contBase = targetLoop
          .run({
            sessionId,
            actor: meta.actor,
            task: brief,
            taskKind: meta.taskKind,
            signal: controller.signal,
            pauseControl: gate,
          })
          .catch(() => undefined);
        const contTracked = contBase.finally(() => {
          runs.delete(sessionId);
          options.onRunActivityChange?.(runs.size);
          if (runControls.get(sessionId)?.runId === contRunId) {
            gate.dispose();
            runControls.delete(sessionId);
          }
        });
        runs.set(sessionId, contTracked);
        options.onRunActivityChange?.(runs.size);
        attachRelayHook(contTracked, sessionId, {
          ...meta,
          fromModelKey: evaluation.targetModelKey,
        });
      })
      .catch(() => undefined);
  };

  // —— T-108 批三十：逐请求身份解析与会话归属 ——
  // 托管请求（带票且验过）的 actor 只来自票据；无票请求用装配
  // actor（本地受信面）。会话归属在创建/run 时记录，进程重启后
  // 从日志首个带 actor 的事件派生（信封 actor 落盘，见 event-log）。
  const sessionOwners = new Map<string, string>();
  const sessionBots = new Map<string, string>();
  // loop115: derive from the in-memory index, not a full disk re-read +
  // re-parse per call (an ownerless session re-read its whole shard on
  // every list), and never throw out of the gate — a quarantined/corrupt
  // shard derives nothing and the access gate below fails closed.
  const deriveFromIndex115 = (
    sessionId: string,
    pick: (event: { actor?: ActorRef }) => string | undefined,
  ): string | undefined => {
    try {
      for (const event of options.log.readSessionFromIndex(sessionId)) {
        const value = pick(event);
        if (value) return value;
      }
    } catch {
      return undefined;
    }
    return undefined;
  };
  const ownerOf = (sessionId: string): string | undefined => {
    const known = sessionOwners.get(sessionId);
    if (known !== undefined) return known;
    const derived = deriveFromIndex115(sessionId, (event) => event.actor?.userId);
    if (derived) sessionOwners.set(sessionId, derived);
    return derived;
  };
  const botOf = (sessionId: string): string | undefined => {
    const known = sessionBots.get(sessionId);
    if (known !== undefined) return known;
    const derived = deriveFromIndex115(sessionId, (event) => event.actor?.botId);
    if (derived) sessionBots.set(sessionId, derived);
    return derived;
  };
  // D49 巨石净减第十九片：六站有效 actor 拼装收口（run/计划
  // 建卡/访谈闸带归属落记，批准/完成/跳过只拼）。取值序逐字
  // actor.botId＞bodyBot（仅 run 传）＞botOf，botOf 仅前两者
  // 皆 nullish 时求值；falsy 省略键、键序与落记条件不变。
  const sessionActorFor = (
    actor: ActorRef,
    sessionId: string,
    opts?: { bodyBot?: string | undefined; register?: boolean },
  ): ActorRef => {
    const effectiveBot = actor.botId ?? opts?.bodyBot ?? botOf(sessionId);
    const sessionActor: ActorRef = {
      ...(actor.userId ? { userId: actor.userId } : {}),
      ...(effectiveBot ? { botId: effectiveBot } : {}),
    };
    if (opts?.register) {
      if (actor.userId && ownerOf(sessionId) === undefined) {
        sessionOwners.set(sessionId, actor.userId);
      }
      if (effectiveBot) sessionBots.set(sessionId, effectiveBot);
    }
    return sessionActor;
  };
  type RequestAuth =
    | { ok: true; actor: ActorRef; hosted: boolean }
    | { ok: false; code: string };
  const resolveRequestActor = (req: IncomingMessage): RequestAuth => {
    const raw = req.headers[HOSTED_TICKET_HEADER];
    // loop115: duplicate ticket headers are ambiguous identity — reject
    // instead of silently taking the first.
    if (Array.isArray(raw)) return { ok: false, code: "ticket-malformed" };
    const token = raw;
    if (token === undefined) return { ok: true, actor: assemblyActor, hosted: false };
    // 带票而本装配无钥可验：fail-closed，不许静默回落装配身份。
    if (!options.hosted) return { ok: false, code: "ticket-unexpected" };
    const verdict = verifyHostedTicket(token, options.hosted.ticketKey);
    if (!verdict.ok) return { ok: false, code: verdict.code };
    return { ok: true, actor: verdict.actor, hosted: true };
  };
  /**
   * 托管请求的会话访问闸（设计 §3.1 落框架侧）：sessionId 必须带
   * 本人钉前缀 bw<uid>-，且归属（已知时）必须是本人。本地装配身份
   * 不受此闸（本机受信面口径不变）。
   */
  const sessionAccessAllowed = (
    sessionId: string,
    reqActor: ActorRef,
    hosted: boolean,
  ): boolean => {
    if (!hosted) return true;
    const userId = reqActor.userId ?? "";
    if (!isHostedUserId(userId)) return false;
    if (!sessionId.startsWith(hostedSessionPrefix(userId))) return false;
    const owner = ownerOf(sessionId);
    if (owner !== undefined) return owner === userId;
    // loop115: ownerless-but-existing sessions are NOT prefix-claimable.
    // uid may contain "-" (segment shape), so bw<uid>- prefixes nest
    // (uid "1" prefix matches uid "1-2" sessions); prefix alone let a
    // colliding uid list/read/claim an ownerless session and lock the
    // namespace owner out. Unknown owner is allowed only for a session
    // that does not exist yet (the create/implicit-create path, which
    // registers ownership immediately).
    let exists = createdSessions.has(sessionId);
    if (!exists) {
      try {
        exists = options.log.readSessionFromIndex(sessionId).length > 0;
      } catch {
        exists = true;
      }
    }
    return !exists;
  };

  // 中断面的归属判（互派一期 M2）：普通会话走 sessionAccessAllowed
  // 本判；委派子 run 会话（dispatch-…，无托管前缀）按其链根会话
  // 的归属判——卡只落链根主人的收件箱、也只有链根主人能批。
  // 只有中断三面（列表/resume/待批堆）用本判，其余会话面仍走
  // sessionAccessAllowed 本判（主人读子 run 内容走 peer_fetch
  // 深读，不开原始会话面）。
  const interruptSessionAllowed = (
    sessionId: string,
    reqActor: ActorRef,
    hosted: boolean,
  ): boolean => {
    if (sessionAccessAllowed(sessionId, reqActor, hosted)) return true;
    if (!hosted) return false;
    const root = options.delegationRootOf?.(sessionId);
    return (
      root !== undefined &&
      root !== sessionId &&
      sessionAccessAllowed(root, reqActor, hosted)
    );
  };

  // —— N2：附件引用消费（T-33）——
  // 客户端发送时把引用行拼进任务文本（upload:<id> (name)），本函数
  // 在开 run 前逐个解析：文本类读回拼块、图片类转 data URL 进
  // imageRefs、只存不读类加诚实注记行、引用未解析只记账不改文本。
  // 消费结果经 uploads/consumed 事件入账（模型实际拿到什么可查）。
  // 语音输入批（2026-11-22）：音频附件在拼块前先过转写预处理
  // （options.transcription）——本函数因此改异步；转写是入口工
  // 序不是工具调用，模型只见到转写文本与成败注记，音频本体照
  // 旧物化进工作区留存。
  /* loopcont32: bare uploadId (no upload: prefix) also resolves —
     a user/model mentioning just the id used to leave the model
     blind-searching tools for 10 calls. Exact staged-id shape
     (up- + 16 hex) only; lookup still binds bot+user. */
  const UPLOAD_REF_RE = /(?:upload:)?\b(up-[0-9a-f]{16})\b/g;
  // limits1: 附件文本内联帽随用户窗口派生（字符口径约 1.5×窗口，
  // 中文 ~0.7 tok/字、英文 ~0.28，1.5 字符/token 仍在窗口内）；
  // 窗口未知抬至 200k 字（旧 32,768 远低于任何现行窗口）。
  // 截断注记带总量/已示量/工作区路径/分段读指引，不静默掐。
  const uploadTextCap = (contextWindowTokens?: number): number =>
    contextWindowTokens && Number.isFinite(contextWindowTokens) && contextWindowTokens > 0
      ? clampRange(32_768, 2_000_000, Math.floor(contextWindowTokens * 1.5))
      : 200_000;
  const UPLOAD_IMAGE_CAP = 4 * 1024 * 1024;
  /* loopcont35: deterministic document text extraction. PDF/docx/xlsx
     used to fall to stored-only ("open it with your file tools"), so
     the model burned tool_search/read_pdf/shell-approval rounds and
     still answered "不知道". Extract here, inline like readable-text;
     failure is an honest do-not-shell note, zero extra burn. */
  const extractDocText35 = (name: string, mime: string | undefined, bytes: Buffer): string => {
    const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
    const isPdf = ext === "pdf" || mime === "application/pdf";
    const isZipDoc = ["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(ext);
    if (!isPdf && !isZipDoc) return "";
    const decodeEnt = (s: string): string => s
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => stringFromCodePoint(parseIntValue(h, 16)))
      .replace(/&#(\d+);/g, (_m, d) => stringFromCodePoint(Number(d)))
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    const xmlTexts = (xml: string, tag: string): string[] =>
      xmlTextsShared(xml, tag, decodeEnt); /* D144 */
    try {
      if (isPdf) {
        const raw = bytes.toString("latin1");
        const parts: string[] = [];
        const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
        let sm: RegExpExecArray | null;
        let streams = 0;
        while ((sm = streamRe.exec(raw)) && streams < 200) {
          streams++;
          let content = sm[1]!;
          try { content = inflateRawSync(bufferFrom(content, "latin1")).toString("latin1"); } catch { /* uncompressed stream */ }
          const litRe = /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]])*\]\s*TJ|<([0-9a-fA-F\s]+)>\s*Tj/g;
          let lm: RegExpExecArray | null;
          while ((lm = litRe.exec(content))) {
            const tok = lm[0];
            if (lm[1] !== undefined) {
              const hex = lm[1].replace(/\s+/g, "");
              const buf = bufferFrom(hex.length % 2 ? hex + "0" : hex, "hex");
              parts.push(buf.length > 1 && buf[0] === 0xfe && buf[1] === 0xff
                ? buf.subarray(2).swap16().toString("utf16le") : buf.toString("latin1"));
              continue;
            }
            const strs = tok.match(/\((?:\\.|[^\\()])*\)/g) || [];
            for (const st of strs) {
              parts.push(st.slice(1, -1).replace(/\\([nrtbf()\\])/g, (_m, c) =>
                pdfLiteralEscapeChar(c) /* D166 */));
            }
            parts.push(" ");
          }
          if (parts.join("").length > 2_000_000) break;
        }
        return parts.join("").replace(/[ \t]+\n/g, "\n").trim();
      }
      const entries = zipEntries40(bytes); /* D32 */
      if (!entries) return "";
      const get = (n: string): string => entries.get(n)?.toString("utf8") || "";
      if (ext === "docx") {
        const xml = get("word/document.xml");
        if (!xml) return "";
        return xml.split(/<\/w:p>/).map((p) => xmlTexts(p, "w:t").join("")).join("\n").trim();
      }
      if (ext === "pptx") {
        const slides = [...entries.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort();
        return slides.map((k) => xmlTexts(get(k), "a:t").join(" ")).join("\n").trim();
      }
      if (ext === "xlsx") {
        const shared = get("xl/sharedStrings.xml")
          .split(/<\/si>/).map((si) => xmlTexts(si, "t").join(""));
        const sheets = [...entries.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
        const rows: string[] = [];
        for (const k of sheets) {
          for (const row of get(k).split(/<\/row>/)) {
            const cells: string[] = [];
            const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
            let cm: RegExpExecArray | null;
            while ((cm = cellRe.exec(row))) {
              const attrs = cm[1]!; const inner = cm[2]!;
              const inline = xmlTexts(inner, "t").join("");
              const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "";
              if (inline) cells.push(inline);
              else if (/\bt="s"/.test(attrs)) cells.push(shared[Number(v)] || "");
              else if (v) cells.push(decodeEnt(v));
            }
            if (cells.length) rows.push(cells.join("\t"));
          }
        }
        return rows.join("\n").trim();
      }
      const content = get("content.xml");
      if (!content) return "";
      return decodeEnt(content.replace(/<\/text:(p|h)>/g, "\n").replace(/<[^>]+>/g, " "))
        .replace(/[ \t]+/g, " ").trim();
    } catch {
      return "";
    }
  };
  const consumeUploadRefs = async (
    task: string,
    forActor: ActorRef,
    contextWindowTokens?: number,
  ): Promise<{
    task: string;
    imageRefs: string[];
    items: {
      uploadId: string;
      name?: string;
      disposition?: string;
      outcome: string;
      workspacePath?: string;
    }[];
  }> => {
    const items: {
      uploadId: string;
      name?: string;
      disposition?: string;
      outcome: string;
      workspacePath?: string;
    }[] = [];
    const imageRefs: string[] = [];
    if (!options.uploads || !/(?:upload:)?\bup-[0-9a-f]{16}\b/.test(task)) return { task, imageRefs, items }; /* loopcont32 */
    const store = options.uploads.store;
    const binding = { botId: forActor.botId ?? "web", userId: forActor.userId ?? null };
    const seen = new Set<string>();
    const blocks: string[] = [];
    const materialized: string[] = [];
    for (const match of task.matchAll(UPLOAD_REF_RE)) {
      const uploadId = match[1]!;
      if (seen.has(uploadId)) continue;
      seen.add(uploadId);
      const found = store.lookup(uploadId, binding);
      if (!found) {
        items.push({ uploadId, outcome: "unresolved" });
        continue;
      }
      const disposition = found.classification.disposition;
      const bytes = store.read(uploadId, binding);
      if (!bytes) {
        items.push({ uploadId, name: found.name, disposition, outcome: "unresolved" });
        continue;
      }
      // 物化（批三十一）：字节先落进该 actor 的工作区，路径随
      // item 入账（UploadsConsumed.workspacePath 可查）；装配未
      // 注入 materialize 或落盘失败时 workspacePath 缺省，注记
      // 回落旧口径，不假装文件可读。
      let workspacePath: string | undefined;
      if (options.uploads.materialize) {
        try {
          workspacePath = options.uploads.materialize(forActor, { name: found.name, bytes });
        } catch {
          workspacePath = undefined;
        }
      }
      if (workspacePath) materialized.push(workspacePath);
      const item: (typeof items)[number] = {
        uploadId,
        name: found.name,
        disposition,
        outcome: "unresolved",
        ...(workspacePath ? { workspacePath } : {}),
      };
      if (disposition === "readable-text") {
        const fullText = bytes.toString("utf8");
        const cap = uploadTextCap(contextWindowTokens);
        const truncated = fullText.length > cap;
        const text = truncated ? fullText.slice(0, cap) : fullText;
        blocks.push(`\n\n--- attached file: ${found.name} (${truncated ? "content inlined below, truncated — the inlined part is authoritative, do not call tools to verify it; read only the remainder from the workspace copy if you need it" : "full content inlined below — answer from it directly, do not call tools to re-read or verify this file"}) ---\n${text}${truncated
          ? `\n[truncated: showing the first ${cap} of ${fullText.length} characters${workspacePath ? `; the full file is saved in your workspace at ${workspacePath} — read the rest in segments with your file tools (offset/limit) instead of guessing` : "; the rest was not inlined"}]`
          : ""}`);
        item.outcome = truncated ? "inlined-text-truncated" : "inlined-text";
      } else if (disposition === "inline-image") {
        if (bytes.length > UPLOAD_IMAGE_CAP) {
          // limits1: >4MB 图片不内联必须有注记——模型要知道图存在、
          // 自己没看见、文件在哪，绝不静默丢。
          blocks.push(
            workspacePath
              ? `\n\n[attached image: ${found.name} — ${toFixedOne(bytes.length / 1048576, 1)}MB, too large to inline for the model (4MB inline limit), so you cannot see it; the file is saved in your workspace at ${workspacePath}. Tell the user honestly you cannot view it at this size and ask for a smaller copy if they need you to look at it]`
              : `\n\n[attached image: ${found.name} — ${toFixedOne(bytes.length / 1048576, 1)}MB, too large to inline for the model (4MB inline limit), so you cannot see it; the file is stored on the server. Tell the user honestly you cannot view it at this size]`,
          );
          item.outcome = "image-too-large-inline";
          items.push(item);
          continue;
        }
        // 两段口径（1.6.3）：扩展名给出的 media_type 若是可视
        // 四格式，按 1.5.1 钉死的口径直接入链（声明 mime 不信、
        // 扩展名算数——回归用例 protocol-upload-image-mime 钉
        // 着，不许回退）；扩展名是 avif/bmp/ico（上游必 400 的
        // 三种）才走内容归一化：bmp/ico 转码 PNG、内容实为可视
        // 格式的按内容入链、avif 等不可转码的不内联——加诚实
        // 注记让模型知道图没看成＋文件在哪，绝不静默整轮失败。
        const declaredMedia = inlineImageMime(found.name, found.mime);
        if (MODEL_VIEWABLE_IMAGE_MEDIA_TYPES.has(declaredMedia)) {
          imageRefs.push(`data:${declaredMedia};base64,${bytes.toString("base64")}`);
          item.outcome = "inline-image";
          blocks.push(`\n\n[attached image: ${found.name} — the image itself is inlined in this turn for you to view; do not call tools to look for or verify it]`);
        } else {
          const normalized = normalizeInlineImage(bytes);
          if (normalized.ok) {
            imageRefs.push(
              `data:${normalized.mediaType};base64,${normalized.bytes.toString("base64")}`,
            );
            item.outcome = normalized.transcoded ? "inline-image-transcoded" : "inline-image";
            blocks.push(`\n\n[attached image: ${found.name} — the image itself is inlined in this turn for you to view; do not call tools to look for or verify it]`);
          } else {
            const label = imageFormatLabel(normalized.sourceFormat);
            blocks.push(
              workspacePath
                ? `\n\n[attached image: ${found.name} — this image is in ${label} format, which cannot be displayed to the model, so you cannot see it; the file is saved in your workspace at ${workspacePath}]`
                : `\n\n[attached image: ${found.name} — this image is in ${label} format, which cannot be displayed to the model, so you cannot see it; the file is stored on the server]`,
            );
            item.outcome = "image-not-viewable";
          }
        }
      } else if (isAudioAttachment(found.name, found.mime)) {
        // 语音输入预处理（2026-11-22）：音频内容主模型听不了，
        // 进上下文前先经转写工序（与 faces 听写面同一服务）。
        // 成功：转写文本带来源标记作为用户这句话拼入（与文本类
        // 同帽封顶）；空转写（纯静音等）：如实注记听不到内容；
        // 未注入服务/引擎未就绪/转写失败：注记行写明成因并要
        // 模型如实告诉用户听不了——绝不许走「用文件工具打开」
        // 的旧话术让模型假装能处理音频。原音频已在上方物化进
        // 工作区留存，注记里给路径。
        const svc = options.transcription?.service;
        if (!svc) {
          blocks.push(
            workspacePath
              ? `\n\n[attached audio: ${found.name} — saved to your workspace at ${workspacePath}; note: you cannot listen to audio and no transcription service is configured on this deployment, so you do not know what it says — say so honestly if the user asks about it]`
              : `\n\n[attached audio: ${found.name} — stored on the server; note: you cannot listen to audio and no transcription service is configured on this deployment, so you do not know what it says — say so honestly if the user asks about it]`,
          );
          item.outcome = "audio-no-transcription";
        } else {
          try {
            const result = await svc.transcribe({ bytes, name: found.name });
            if (result.text) {
              const cap = uploadTextCap(contextWindowTokens);
              const truncated = result.text.length > cap;
              const text = truncated ? result.text.slice(0, cap) : result.text;
              blocks.push(
                `\n\n--- attached audio: ${found.name} (voice transcription: the user sent this as an audio message; the text below is what they said, transcribed by the speech-to-text service) ---\n${text}${truncated ? `\n[truncated: showing the first ${cap} of ${result.text.length} characters of the transcription]` : ""}`,
              );
              item.outcome = "transcribed";
            } else {
              blocks.push(
                workspacePath
                  ? `\n\n[attached audio: ${found.name} — it was transcribed but no speech was heard in it; the file is saved in your workspace at ${workspacePath}]`
                  : `\n\n[attached audio: ${found.name} — it was transcribed but no speech was heard in it]`,
              );
              item.outcome = "transcribed-empty";
            }
          } catch (error) {
            const reason = errorMessage(error);
            blocks.push(
              workspacePath
                ? `\n\n[attached audio: ${found.name} — automatic transcription is unavailable (${reason}); you cannot listen to audio, so you do not know what it says — tell the user honestly and ask them to type it; the file is saved in your workspace at ${workspacePath}]`
                : `\n\n[attached audio: ${found.name} — automatic transcription is unavailable (${reason}); you cannot listen to audio, so you do not know what it says — tell the user honestly and ask them to type it]`,
            );
            item.outcome = "transcription-failed";
          }
        }
      } else {
        /* loopcont35: document extraction inline; honest no-shell
           failure for document-like files we cannot extract. */
        const extracted35 = extractDocText35(found.name, found.mime, bytes);
        const docLike35 = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf)$/i.test(found.name);
        if (extracted35) {
          const cap = uploadTextCap(contextWindowTokens);
          const truncated = extracted35.length > cap;
          blocks.push(`\n\n--- attached file: ${found.name} (${truncated ? "extracted text inlined below, truncated — answer from the inlined part, do not call tools or shell to re-read this file" : "extracted text inlined below in full — answer from it directly, do not call tools or shell to re-read this file"}) ---\n${truncated ? extracted35.slice(0, cap) : extracted35}${truncated ? `\n[truncated: showing the first ${cap} of ${extracted35.length} extracted characters]` : ""}`);
          item.outcome = truncated ? "inlined-extracted-truncated" : "inlined-extracted-text";
        } else if (docLike35) {
          blocks.push(`\n\n[attached file: ${found.name} — its text could not be extracted automatically in this turn, so you do not know what it says. Do not call shell, file tools, or search the workspace trying to read it; tell the user honestly it could not be read here and ask them to paste the relevant text or re-attach it in a readable format${workspacePath ? `; a copy is saved in your workspace at ${workspacePath}` : ""}]`);
          item.outcome = "extract-failed";
        } else {
          blocks.push(
            workspacePath
              ? `\n\n[attached file: ${found.name} — saved to your workspace at ${workspacePath}; open it with your file tools]`
              : `\n\n[attached file: ${found.name} — stored on the server; its content is not readable in this turn]`,
          );
          item.outcome = "stored-only";
        }
      }
      items.push(item);
    }
    if (materialized.length) {
      blocks.push(
        `\n\n[attached files saved into your workspace: ${materialized.join(", ")} — saved copies for reference; content already inlined above is complete unless a truncation or stored-only note says otherwise, so do not re-read them to verify]`,
      );
    }
    /* loopcont32: unresolved refs get an explicit do-not-search
       note — silence here is what sent the model tool-hunting. */
    for (const item of items) {
      if (item.outcome === "unresolved") {
        blocks.push(
          `\n\n[attachment reference ${item.uploadId} could not be resolved (expired, already consumed, or not found for this assistant). Do not search the workspace or call tools looking for it; tell the user honestly it is unavailable and ask them to re-attach the file if they still need it read]`,
        );
      }
    }
    return { task: blocks.length ? task + blocks.join("") : task, imageRefs, items };
  };

  const listSessionIds = (): string[] => {
    // N3 护栏：桥的 knownSessionIds 只收「日志里真有事件」的会话——
    // bridge.state() 对任意 id 都会物化空壳投影器，空壳 id 不许混进
    // 会话清单（T-33 首批在客户端打过护栏，服务端在此补齐）。
    const bridged = options.bridge
      .knownSessionIds()
      .filter((id) => options.log.readSessionFromIndex(id).length > 0);
    const ids = new Set<string>([...createdSessions, ...bridged]);
    const sessionsDir = join(options.logDir, "sessions");
    if (existsSync(sessionsDir)) {
      for (const file of readdirSync(sessionsDir)) {
        if (file.endsWith(".jsonl")) ids.add(file.slice(0, -".jsonl".length));
      }
    }
    // 马拉松影子会话（T-169 二期）是内部审计账：不进会话清单，
    // 各端点的存在性守卫（listSessionIds().includes）也据此对
    // 影子 id 一律按不存在处理——影子 id 从不向任何消费面下发。
    return [...ids].filter((id) => !isMarathonShadowSessionId(id)).sort();
  };

  /** 系统会话（名册等运行时账本借住的会话 id）：不进用户会话清单。 */
  const SYSTEM_SESSION_IDS = new Set(["runtime", EXPOSURE_LOG_SESSION, EGRESS_LOG_SESSION]);

  /* —— 晨间简报服务（T-84 第二波批十九，W2-19）：options.briefing
   * 注入才组装。源组装在此闭包内现取：待批＝derivePendingStack
   * 全量派生后按 botOf 归属切片（不另派生第二套口径）；巩固＝
   * memory 服务的变更单读面；失败/裁决＝faces 自动化 Router 记
   * 录（record.botId 直配、无 botId 的经 automationId 回名册
   * 配）；成本＝queryAudit 按 bot 取事件、逐会话分组后
   * foldCostLedger 窗口折叠（W2-17 同一折叠，不重算）。面未注
   * 入时对应板块以 available=false 空账呈现，不冒充无事。 */
  const gatherBriefingSources = (
    botId: string,
    window: { windowStart: number; now: number },
  ): BriefingSourceBundle => {
    const pending = derivePendingStack(
      { log: options.log, plans: [...plans.values()] },
      { now: window.now },
    ).filter((item) => botOf(item.sessionId) === botId);
    const svc = options.memory?.service;
    const auto = options.faces?.automations;
    const allAutomations = auto?.store.list() ?? [];
    const autoById = newMap(allAutomations.map((a) => [a.id, a]));
    const routerRecords = (auto?.router.listRecords() ?? []).filter(
      (record) =>
        record.botId === botId ||
        (record.botId === undefined &&
          record.automationId !== undefined &&
          autoById.get(record.automationId)?.botId === botId),
    );
    const bySession = new Map<string, import("../kernel/events.js").SessionEvent[]>();
    for (const event of options.log.queryAudit({ botId })) {
      const list = bySession.get(event.sessionId) ?? [];
      list.push(event);
      bySession.set(event.sessionId, list);
    }
    return {
      pending,
      memoryAvailable: svc !== undefined,
      dreamingRuns: svc ? svc.listDreamingRuns(botId, BRIEFING_DREAMING_RUNS_LIMIT) : [],
      routerRecords,
      automationsAvailable: auto !== undefined,
      automations: allAutomations.filter((a) => a.botId === botId),
      cost: foldCostLedger([...bySession.values()], {
        sinceMs: window.windowStart,
        untilMs: window.now,
      }),
    };
  };
  if (options.briefing) {
    briefingService = new BriefingService({
      store: new BriefingStore(options.briefing.storePath),
      log: options.log,
      ...(options.briefing.now ? { now: options.briefing.now } : {}),
      profileOf: options.briefing.profileOf,
      bots: options.briefing.bots,
      gather: gatherBriefingSources,
      deliver: options.briefing.deliver,
      ...(options.briefing.langOf ? { langOf: options.briefing.langOf } : {}),
      ...(options.briefing.onError ? { onError: options.briefing.onError } : {}),
    });
    briefingService.start();
  }

  const serveStatic = (req: IncomingMessage, res: ServerResponse, pathname: string): boolean => {
    const rel = pathname === "/" ? "index.html" : pathname.slice(1);
    const path = normalize(join(options.publicDir, rel));
    if (!path.startsWith(normalize(options.publicDir)) || !existsSync(path)) return false;
    // 目录（及任何非普通文件）不接：readFileSync 对目录抛 EISDIR、
    // 会被外层 catch 冒成 500——此处返回 false 落到 404（审计核实
    // 小修，2026-11-23 合并发版批）。
    try {
      if (!statSync(path).isFile()) return false;
    } catch {
      return false;
    }
    const type = CONTENT_TYPES[extname(path)] ?? "application/octet-stream";
    const noCache = rel === "index.html" || rel === "sw.js";
    res.writeHead(200, {
      "content-type": type,
      "cache-control": noCache ? "no-cache" : "public, max-age=3600",
    });
    res.end(readFileSync(path));
    return true;
  };

  // 在册 SSE 连接：关服时先断流，否则 server.close 会被长连接挂住。
  const sseClients = new Set<ServerResponse>();

  const handleSse = (req: IncomingMessage, res: ServerResponse, sessionId: string): void => {
    const url = newURL(req.url ?? "/", "http://localhost");
    const headerLei = req.headers["last-event-id"];
    const fromSeqRaw =
      (Array.isArray(headerLei) ? headerLei[0] : headerLei) ?? url.searchParams.get("fromSeq");
    const fromSeq = fromSeqRaw !== undefined && fromSeqRaw !== null && fromSeqRaw !== ""
      ? Number(fromSeqRaw)
      : undefined;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    const writeEvent = (event: ProtocolEvent): void => {
      res.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    let live = false;
    const buffered: ProtocolEvent[] = [];
    const detach = options.bridge.subscribe(sessionId, (event) => {
      if (!live) {
        buffered.push(event);
        return;
      }
      writeEvent(event);
    });
    if (fromSeq !== undefined && Number.isInteger(fromSeq) && fromSeq >= 0) {
      // 按号补发：日志中 seq>fromSeq 的先行补齐，其后转直播。
      // dupring1: buffered 里可能已有日志补发覆盖的同一事件（订阅后、
      // 补发前到达），只补发超过已发尖端的，避免 TEXT delta 重复下发
      // 造成回复整段重复。客户端另有 seq 去重作第二道防线。
      let maxSent = fromSeq;
      for (const event of options.bridge.journal(sessionId)) {
        if (event.seq > fromSeq) { writeEvent(event); if (event.seq > maxSent) maxSent = event.seq; }
      }
      live = true;
      for (const event of buffered) if (event.seq > maxSent) writeEvent(event);
    } else {
      // 新连接：快照打底（seq＝尖端），其后只收新事件。
      const snapshots = options.bridge.snapshotEvents(sessionId);
      const tip = snapshots[0]?.seq ?? 0;
      for (const event of snapshots) writeEvent(event);
      live = true;
      for (const event of buffered) if (event.seq > tip) writeEvent(event);
    }
    buffered.length = 0;
    sseClients.add(res);
    const heartbeat = setIntervalValue(() => {
      res.write(`: hb ${Date.now()}\n\n`);
    }, 15_000);
    heartbeat.unref?.();
    req.on("close", () => {
      clearIntervalValue(heartbeat);
      sseClients.delete(res);
      detach();
    });
  };

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = newURL(req.url ?? "/", "http://localhost");
        const pathname = url.pathname;
        const method = req.method ?? "GET";

        // 逐请求身份（T-108 批三十）：/api/* 先验票定 actor 再进
        // 路由；验票失败在此 401 fail-closed。本作用域的 actor /
        // approverIdentity 恒为本请求身份——无票（本地自用）即装配
        // 身份，与此前行为一致；托管请求的审批者身份即票据本人
        // （用户批自己的 run，与 SA 流内审批同义）。
        let actor: ActorRef = assemblyActor;
        let approverIdentity: string = assemblyApprover;
        let hostedRequest = false;
        if (pathname.startsWith("/api/") && pathname !== "/api/health") {
          const auth = resolveRequestActor(req);
          if (!auth.ok) return sendJson(res, 401, { error: auth.code });
          actor = auth.actor;
          hostedRequest = auth.hosted;
          if (auth.hosted) approverIdentity = actor.userId ?? assemblyApprover;
        }

        if (method === "GET" && pathname === "/api/health") {
          return sendJson(res, 200, {
            status: "ok",
            protocol: PROTOCOL_VERSION,
            sessions: listSessionIds().length,
          });
        }

        // A2A 服务端面（A2A P2）：不在 /api/* 验票作用域内——
        // 鉴权走面自己的 authorize（装配侧注入；缺省本地受信）。
        // 面未注入（开关关）时整组 404，与公网 a2a 子域未挂载
        // 时的既定口径一致。
        const a2aCardMatch = pathname.match(
          /^\/a2a\/([^/]+)\/\.well-known\/agent-card\.json$/,
        );
        const a2aRpcMatch = pathname.match(/^\/a2a\/([^/]+)\/a2a$/);
        if (a2aCardMatch || a2aRpcMatch) {
          if (!options.a2a) return sendJson(res, 404, { error: "not-found", path: pathname });
          const botId = decodeUriComponent((a2aCardMatch ?? a2aRpcMatch)![1]!);
          if (a2aCardMatch && method === "GET") {
            // Card 是公开发现面，不走 authorize（主体记 anonymous）。
            const deps = options.a2a.depsFor(botId, "anonymous");
            if (!deps) return sendJson(res, 404, { error: "agent-not-found", botId });
            const card = handleAgentCardRequest(deps);
            return sendJson(res, card.status, card.body);
          }
          if (a2aRpcMatch && method === "POST") {
            const subject = options.a2a.authorize ? options.a2a.authorize(req) : "local";
            if (subject === undefined) {
              return sendJson(res, 401, { error: "a2a-unauthorized" });
            }
            const deps = options.a2a.depsFor(botId, subject);
            if (!deps) return sendJson(res, 404, { error: "agent-not-found", botId });
            const raw = await readRawBody(req, MAX_BODY_BYTES);
            const response = await handleA2aJsonRpc(
              raw.toString("utf8"),
              { "a2a-version": req.headers["a2a-version"] as string | undefined },
              { ...deps, subject },
            );
            return sendJson(res, response.status, response.body);
          }
          return sendJson(res, 404, { error: "not-found", path: pathname });
        }

        if (method === "GET" && pathname === "/api/sessions") {
          const summaries = listSessionIds()
            .filter((id) => !SYSTEM_SESSION_IDS.has(id))
            // 一次性工具执行的专属会话是执行账本、不是用户会话，
            // 不进会话清单（MCP 二期 2C）。
            .filter((id) => !id.startsWith(TOOL_INVOCATION_SESSION_PREFIX))
            // 托管请求只见自己的会话（前缀＋归属，批三十）。
            .filter((id) => sessionAccessAllowed(id, actor, hostedRequest))
            .map((id) => {
              const state = options.bridge.state(id);
              const events = options.log.readSessionFromIndex(id);
              const summary = summarizeSession(state, events[events.length - 1]?.time ?? 0);
              // 分支来源标记（P-马04）：日志里有 session/forked 就把
              // 源会话 id 带进摘要，列表面据此打标。
              const forkEvent = events.find((e) => e.type === EventTypes.SessionForked);
              const from = (forkEvent?.data as { from?: unknown } | undefined)?.from;
              if (typeof from === "string" && from) summary.forkedFrom = from;
              return summary;
            });
          return sendJson(res, 200, { sessions: summaries });
        }

        if (method === "POST" && pathname === "/api/sessions") {
          // 受限模式（批四十三）：建会话即新任务入口，受限先拒——
          // 先于一切建会话副作用（归属落记/ensureSession）。
          if (rejectVersionRestricted(res, options)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          // 会话的 bot 归属（批三十）：票据 bot 优先、请求体次之；
          // 两者都在且不一致＝越界，403。botId 形状不合 400。
          if (body.botId !== undefined && (typeof body.botId !== "string" || !isHostedIdSegment(body.botId))) {
            return sendJson(res, 400, { error: "invalid-bot-id" });
          }
          const bodyBot = typeof body.botId === "string" ? body.botId : undefined;
          if (hostedRequest && actor.botId && bodyBot && actor.botId !== bodyBot) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const sessionBot = actor.botId ?? bodyBot;
          const id =
            typeof body.id === "string" && body.id
              ? body.id
              : hostedRequest
                ? `${hostedSessionPrefix(actor.userId ?? "")}s-${toStringThirtySix(Date.now(), 36)}-${toStringThirtySix(mathRandom(), 36).slice(2, 8)}`
                : `s-${toStringThirtySix(Date.now(), 36)}-${toStringThirtySix(mathRandom(), 36).slice(2, 8)}`;
          if (rejectSessionGate(res, id, () => sessionAccessAllowed(id, actor, hostedRequest))) return;
          createdSessions.add(id);
          // loop115: never overwrite a known owner on re-create (a local
          // re-create of a hosted session used to steal ownership and
          // lock the hosted owner out; same-owner re-create stays 201).
          if (actor.userId && ownerOf(id) === undefined) sessionOwners.set(id, actor.userId);
          if (sessionBot) sessionBots.set(id, sessionBot);
          options.bridge.ensureSession(id);
          return sendJson(res, 201, { id });
        }

        // 会话分支（P-马04）：从源会话某个已完成轮次处岔开一条新线。
        // 种子＝源日志切点前的连续前缀（EventLog.fork 重戳＋session/forked
        // 标记，actor 可归属）；源会话只读、不受影响（源在跑也允许——
        // 切点恒在已完成轮边界，未完成轮不进种子）。新会话继承源的
        // bot 归属；托管请求不得跨 bot 分支。
        const forkMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/fork$/);
        if (method === "POST" && forkMatch) {
          const sessionId = decodeUriComponent(forkMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          let turnIndex: number | undefined;
          if (body.turnIndex !== undefined) {
            if (typeof body.turnIndex !== "number" || !Number.isInteger(body.turnIndex) || body.turnIndex < 0) {
              return sendJson(res, 400, { error: "invalid-turn-index" });
            }
            turnIndex = body.turnIndex;
          }
          const sourceBot = sessionBots.get(sessionId);
          if (hostedRequest && actor.botId && sourceBot && actor.botId !== sourceBot) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const id =
            typeof body.id === "string" && body.id
              ? body.id
              : hostedRequest
                ? `${hostedSessionPrefix(actor.userId ?? "")}s-${toStringThirtySix(Date.now(), 36)}-${toStringThirtySix(mathRandom(), 36).slice(2, 8)}`
                : `s-${toStringThirtySix(Date.now(), 36)}-${toStringThirtySix(mathRandom(), 36).slice(2, 8)}`;
          if (rejectSessionGate(res, id, () => sessionAccessAllowed(id, actor, hostedRequest))) return;
          if (listSessionIds().includes(id)) {
            return sendJson(res, 409, { error: "session-exists" });
          }
          const result = options.log.fork(sessionId, id, actor, turnIndex);
          createdSessions.add(id);
          if (actor.userId) sessionOwners.set(id, actor.userId);
          if (sourceBot) sessionBots.set(id, sourceBot);
          options.bridge.ensureSession(id);
          return sendJson(res, 201, {
            id,
            from: sessionId,
            seedCount: result.events.length,
            cutSeq: result.cutSeq,
          });
        }

        const runMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/runs$/);
        if (method === "POST" && runMatch) {
          const sessionId = decodeUriComponent(runMatch[1]!);
          // 请求到达打点（T-147 观测点）：受理第一时间取戳，runId
          // 铸造后随 run/received 事件落账——「站点→框架」一段将
          // 来可计时。纯打点，不改受理/执行行为。
          const receivedAtMs = Date.now();
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          // 受限模式（批四十三）：提交 run 即执行新协议任务，受限
          // 先拒——先于幂等/串行/计数一切受理副作用，被拒不占名额、
          // 不落归属记。归属闸在前：外人会话仍回 session-forbidden
          // 不泄露受限状态。
          if (rejectVersionRestricted(res, options)) return;
          // 封存闸（W2-13）：已交接封存的会话不再接新 run——响亮
          // 409 带后继 id 供面板跳转，先于一切受理副作用。loop
          // 入口另有兜底闸拦不经本端点的入口（自动化/委派）。
          {
            const toSessionId = sealedTo(options.log.readSession(sessionId));
            if (toSessionId !== null) {
              return sendJson(res, 409, { error: "session-sealed", sessionId, toSessionId });
            }
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          // run 的有效 actor（批三十）：bot 取值序＝票据 bot＞请求体
          // bot＞会话既记 bot＞请求 actor 自带；票据与请求体冲突＝
          // 越界 403。归属/bot 在此落记（run 可隐式建会话）。
          if (body.botId !== undefined && (typeof body.botId !== "string" || !isHostedIdSegment(body.botId))) {
            return sendJson(res, 400, { error: "invalid-bot-id" });
          }
          const bodyBot = typeof body.botId === "string" ? body.botId : undefined;
          if (hostedRequest && actor.botId && bodyBot && actor.botId !== bodyBot) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          // run 级模型凭据（托管结合批）：出现即校验，非法以契约码
          // model-cred-invalid 回绝——先于归属落记/幂等/名额/建 loop
          // 一切受理副作用（被拒的 run 不占名额、不建 loop、不落
          // 幂等键），且绝不回退平台钥（防串钥烧错账）。合法凭据
          // 随 loopFactory 逐 run 注入；不带＝平台 env/配置路径，
          // 行为逐字不变。校验问题串只描述字段，不回显 key 值。
          let modelCred: RunModelCred | undefined;
          if (body.modelCred !== undefined) {
            const verdict = validateModelCred(body.modelCred);
            if (!verdict.ok) {
              return send400Issues(res, verdict.code, verdict.issues);
            }
            modelCred = verdict.cred;
          }
          // 凭据组（503 真兜底批）：body.modelCreds 为有序凭据组
          // （首条＝主条目）——与单条 modelCred 互斥（同发以契约
          // 码回绝，不许猜哪份为准）；逐条校验、任一条非法整组
          // 拒绝（同段同序、先于一切受理副作用）。不带组＝单条
          // 老下发行为逐字不变。
          let modelCreds: RunModelCred[] | undefined;
          if (body.modelCreds !== undefined) {
            if (body.modelCred !== undefined) {
              return send400Issues(res, "model-cred-invalid", ["modelCred and modelCreds are mutually exclusive"]);
            }
            const verdict = validateModelCreds(body.modelCreds);
            if (!verdict.ok) {
              return send400Issues(res, verdict.code, verdict.issues);
            }
            modelCreds = verdict.creds;
          }
          // run 级用户生图凭据（2026-12-14 图片直通批）：与
          // modelCred 同纪律——出现即校验，非法以 image-cred-
          // invalid 整 run 拒绝（先于一切受理副作用），绝不静默
          // 丢弃或换部署钥；合法凭据只随本 run 进内存，永不
          // 落盘/入日志/进事件。问题串只描述字段，不回显 key。
          let imageCred: RunImageCred | undefined;
          if (body.imageCred !== undefined) {
            const raw = body.imageCred as Record<string, unknown> | null;
            const issues: string[] = [];
            let baseUrl = "";
            let key = "";
            let model = "";
            let size = ""; /* loop178 */
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
              issues.push("imageCred must be an object");
            } else {
              baseUrl = typeof raw.baseUrl === "string" ? stripTrailingSlashes(raw.baseUrl.trim()) /* D191 */ : "";
              key = typeof raw.key === "string" ? raw.key.trim() : "";
              model = typeof raw.model === "string" ? raw.model.trim() : "";
              /* loop178: 默认尺寸与凭据同纪律——出现即校验，形状
                 非法整 run 拒绝，绝不静默丢弃让用户以为竖版生效；
                 缺省/空串＝不带 size（端点自定，旧行为不变）。 */
              size = typeof raw.size === "string" ? raw.size.trim() : "";
              if (raw.size !== undefined && raw.size !== null && raw.size !== "" && !/^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/.test(size)) {
                issues.push("imageCred.size must look like 1024x1536");
              }
              if (!baseUrl || baseUrl.length > 500) issues.push("imageCred.baseUrl is required (max 500 chars)");
              if (!key || key.length > 512) issues.push("imageCred.key is required (max 512 chars)");
              if (!model || model.length > 200) issues.push("imageCred.model is required (max 200 chars)");
              if (baseUrl) {
                try {
                  const u = new URL(baseUrl);
                  if (u.protocol !== "https:") issues.push("imageCred.baseUrl must be https");
                  if (u.username || u.password) issues.push("imageCred.baseUrl must not embed credentials");
                  if (!u.hostname) issues.push("imageCred.baseUrl has no host");
                } catch {
                  issues.push("imageCred.baseUrl is not a valid URL");
                }
              }
            }
            if (issues.length > 0) {
              return send400Issues(res, "image-cred-invalid", issues);
            }
            imageCred = { baseUrl, key, model, ...(size ? { size } : {}) }; /* loop178 */
          }
          // 功能分槽凭据（model-slots batch1）：auxCreds 按功能名
          // （fast/memory/translate/ocr）下发副调用钥——出现即校验
          // （槽名白名单＋逐槽 modelCred 同契约），任一非法整 run
          // 以 model-cred-invalid 拒绝（先于一切受理副作用），绝不
          // 静默丢槽或回落平台钥。回落链发送方已解析；缺席＝未配
          // 置/已关闭，消费者诚实停用。只活内存。
          let auxCreds: AuxCreds | undefined;
          if (body.auxCreds !== undefined) {
            const verdict = validateAuxCreds(body.auxCreds);
            if (!verdict.ok) {
              return send400Issues(res, verdict.code, verdict.issues);
            }
            if (objectKeyCount(verdict.creds)) auxCreds = verdict.creds;
          }
          // 马拉松模式（T-169 二期）：body.marathon 为显式选用标
          // 记——出现即校验，形状非法以 marathon-invalid 回绝；
          // 开启但无可赛跑的凭据组（未下发 modelCreds 组或组内
          // 不足两条）以 marathon-unavailable 回绝——如实报不可
          // 用，绝不静默降级成单跑让调用方以为在赛跑（钱面机制
          // 不许有假象）。两拒都先于归属落记/幂等/名额/建 loop
          // 一切受理副作用（与 modelCred 非法同段同序）。缺省
          // （不带 marathon）＝一期口径逐字不变。
          let marathon: MarathonOptions | undefined;
          if (body.marathon !== undefined) {
            const verdict = validateMarathon(body.marathon);
            if (!verdict.ok) {
              return send400Issues(res, verdict.code, verdict.issues);
            }
            if (!modelCreds || modelCreds.length < 2) {
              return send400Issues(res, MARATHON_UNAVAILABLE, ["marathon requires a modelCreds group of at least two entries"]);
            }
            marathon = verdict.options;
          }
          // run 级 MCP 连接集（T-170 链接器一期，F-1）：站点按
          // 属主登记逐 run 下发用户自带 MCP 连接（凭据只随 run
          // 本体传输、永不落盘，与 modelCred 同纪律）——出现即
          // 校验，任一条非法整组以 mcp-servers-invalid 回绝（与
          // 凭据组同序：先于归属落记/幂等/名额/建 loop 一切受理
          // 副作用），绝不静默忽略（站点以为连接生效、框架却没
          // 装＝最难查的假象）。合法连接集随 loopFactory 逐 run
          // 注入；不带＝行为逐字不变。校验问题串只描述字段，
          // 绝不回显凭据值。
          let mcpServers: RunMcpServersPayload | undefined;
          if (body.mcpServers !== undefined) {
            const verdict = validateMcpServers(body.mcpServers);
            if (!verdict.ok) {
              return send400Issues(res, MCP_SERVERS_INVALID, verdict.issues);
            }
            mcpServers = verdict.servers;
          }
          // run 级账号上下文（互派一期，2026-11-28）：与 accountFacts
          // 同一条 run 发起载荷通道，四件各自独立可选——
          // · accountModelCreds（按 bot 的凭据映射，M3）：出现即逐
          //   条按 modelCred 同契约校验，任一非法整份以 model-cred-
          //   invalid 回绝（与凭据组同纪律、先于一切受理副作用）；
          //   校验问题串只描述字段与 bot 键，不回显 key 值。映射只
          //   经 onRunAccepted 进装配的进程内登记，永不落盘。
          // · accountRoster（名册快照，M5）：形状卫生——数组、上限
          //   64 条、每条 botId/显示名/状态三字段齐备才收，坏条目
          //   丢弃（名册缺一条只是该 bot 本 run 不可达，不许整 run
          //   打回）；整体非数组按未传处理。
          // · chainBudgetCredits（链预算积分档，M4）：正数才收，
          //   其余按未传处理（框架兜底顶接管）。
          // · chainLabel（链标签，M2）：短字符串才收（群链归属标
          //   注用），其余按未传处理。
          const runAccount: RunAccountContext = {};
          if (body.accountModelCreds !== undefined) {
            if (
              typeof body.accountModelCreds !== "object" ||
              body.accountModelCreds === null ||
              Array.isArray(body.accountModelCreds)
            ) {
              return send400Issues(res, "model-cred-invalid", ["accountModelCreds must be an object keyed by bot id"]);
            }
            const byBot: Record<string, RunModelCred> = {};
            for (const [botId, rawCred] of Object.entries(
              body.accountModelCreds as Record<string, unknown>,
            )) {
              const verdict = validateModelCred(rawCred);
              if (!verdict.ok) {
                return send400Issues(res, verdict.code, verdict.issues.map((issue) => `accountModelCreds[${botId}]: ${issue}`));
              }
              byBot[botId] = verdict.cred;
            }
            runAccount.modelCredsByBot = byBot;
          }
          if (Array.isArray(body.accountRoster)) {
            const roster: RunAccountRosterEntry[] = [];
            for (const raw of body.accountRoster.slice(0, 64)) {
              if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
              const entry = raw as { botId?: unknown; name?: unknown; status?: unknown };
              if (typeof entry.botId !== "string" || !entry.botId || entry.botId.length > 128) continue;
              if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 120) continue;
              if (entry.status !== "active" && entry.status !== "disabled") continue;
              roster.push({ botId: entry.botId, name: entry.name.trim(), status: entry.status });
            }
            runAccount.roster = roster;
          }
          if (
            typeof body.chainBudgetCredits === "number" &&
            Number.isFinite(body.chainBudgetCredits) &&
            body.chainBudgetCredits > 0 &&
            body.chainBudgetCredits <= 100_000
          ) {
            runAccount.chainBudgetCredits = body.chainBudgetCredits;
          }
          if (
            typeof body.chainLabel === "string" &&
            body.chainLabel.trim() &&
            body.chainLabel.length <= 120 &&
            !/[\u0000-\u001f\u007f]/.test(body.chainLabel)
          ) {
            runAccount.chainLabel = body.chainLabel.trim();
          }
          // 提及段与常设授权快照（T-166 一期）：与名册同纪律——
          // 形状卫生在 kernel/composer-segments 定死，坏条目丢弃、
          // 整体非法按未传处理，永不因段/授权形状把 run 打回
          // （段缺失只是本 run 无亲笔段，档一/档三自然无据）。
          const composerSegments = sanitizeComposerSegments(body.composerSegments);
          if (composerSegments !== undefined) runAccount.composerSegments = composerSegments;
          const delegationGrants = sanitizeStandingDelegationGrants(body.delegationGrants);
          if (delegationGrants !== undefined) runAccount.delegationGrants = delegationGrants;
          // 深度研究模式（T-84 特色批八）：body.research===true 开
          // 本轮研究流程（透传 LoopRunOptions.researchMode）。托
          // 管请求一律 400 响亮拒绝——研究报告落用户本机工作区
          // 是本地形态能力，托管租户工作区是暂存面，v1 不开口；
          // 拒绝置于归属落记/幂等/名额/建 loop 一切受理副作用之
          // 前（与 modelCred 非法同段同序）。
          const researchMode = body.research === true;
          if (researchMode && hostedRequest) {
            return sendJson(res, 400, { error: "research-unavailable-hosted" });
          }
          // 社会信号研究模式（T-84 第二波批二十七，W2-27）：body.
          // social===true 开本轮社会研究流程（透传 LoopRunOptions.
          // socialMode）。与深度研究互斥——双开 400 research-mode-
          // conflict（两台账的限流/活动账靠互斥天然分开，计划推演
          // ⑦）；托管请求一律 400 social-unavailable-hosted（简报
          // 落本机工作区，与 research 同裁定）。两拒都置于受理副
          // 作用之前（与 research/modelCred 同段同序）。
          const socialMode = body.social === true;
          if (socialMode && researchMode) {
            return sendJson(res, 400, { error: "research-mode-conflict" });
          }
          // 计划模式（T-216）：body.planOnly===true 开本轮只产计划
          // 不执行（透传 LoopRunOptions.planOnly）。与马拉松互斥
          // ——双开 400 invalid-run-options（马拉松是并行真跑，与
          // 只产计划语义相冲；与 research/social 双开先例同段同
          // 序，置于受理副作用之前）。已批准计划（plan）受理面与
          // planOnly 的互斥在计划卡受理段既有口径内，不在此重复。
          const planOnly = body.planOnly === true;
          if (planOnly && marathon) {
            return sendJson(res, 400, { error: "invalid-run-options" });
          }
          if (socialMode && hostedRequest) {
            return sendJson(res, 400, { error: "social-unavailable-hosted" });
          }
          // run 级预算（T-84 第二波批二，W2-02）：body.budget 出现
          // 即校验——托管请求一律 400 budget-unavailable-hosted
          // （托管计价口径在网关额度侧，本机 PriceBook 估算只会
          // 给假数，响亮拒绝不给假数；与 research 同先例）；形状
          // 非法 400 invalid-budget。均置于归属落记/幂等/名额/建
          // loop 之前（与 modelCred 同段同序）。estimate 不接受
          // 请求体自带（预估必须出自框架，防自报低预估绕报价
          // 门）——budget 只许 reservationUsd/frugal 两键。
          let runBudget: { reservationUsd?: number; frugal?: boolean } | undefined;
          if (body.budget !== undefined) {
            if (hostedRequest) {
              return sendJson(res, 400, { error: "budget-unavailable-hosted" });
            }
            const raw = body.budget as Record<string, unknown> | null;
            const badBudget =
              !raw ||
              typeof raw !== "object" ||
              Array.isArray(raw) ||
              Object.keys(raw).some((key) => key !== "reservationUsd" && key !== "frugal") ||
              (raw.reservationUsd !== undefined &&
                (typeof raw.reservationUsd !== "number" ||
                  !Number.isFinite(raw.reservationUsd) ||
                  raw.reservationUsd <= 0)) ||
              (raw.frugal !== undefined && typeof raw.frugal !== "boolean");
            if (badBudget) {
              return sendJson(res, 400, { error: "invalid-budget" });
            }
            runBudget = raw as { reservationUsd?: number; frugal?: boolean };
          }
          // run 级 tool-less（待框架清单 #1，MCP 二期 2C）：body.
          // tools 只认 "none"（本 run 工具集构造性为空，供 ask 类
          // 「只问不做」调用）；其余任何值（含 "all"）一律 400
          // invalid-tools-mode 响亮拒绝，不静默降级——调用方以为
          // 关掉了工具却没关掉是最坏的假象。拒绝置于受理副作用
          // 之前（与 budget 同段同序）。托管面同样可用：ask 本就
          // 是托管外部面（ext ask_agent）的核心用法，不设托管拒。
          let toolAccess: "none" | undefined;
          if (body.tools !== undefined) {
            if (body.tools !== "none") {
              return sendJson(res, 400, { error: "invalid-tools-mode" });
            }
            toolAccess = "none";
          }
          // 逐助手内置工具禁用（tool-wiring slice 1）：body.
          // disabledTools 为站点按本助手存储组装的关名单；
          // body.accountDisabledToolsByBot 为账号内各助手的关
          // 名单映射（委派子 run 按目标 bot 取用）。形状非法
          // 一律 400 invalid-disabled-tools 响亮拒绝（与
          // tools:"none" 同纪律：发送方以为关了却没关是最坏
          // 假象）；未知但形状合法的名字保留（工具下线后存量
          // 选择降级为 no-op，不打回 run）。拒绝置于受理副作
          // 用之前。缺席＝全开，行为逐字不变。
          let disabledTools: string[] | undefined;
          if (body.disabledTools !== undefined) {
            disabledTools = sanitizeDisabledToolNames(body.disabledTools);
            if (!disabledTools) {
              return sendJson(res, 400, { error: "invalid-disabled-tools" });
            }
          }
          if (body.accountDisabledToolsByBot !== undefined) {
            const rawMap = body.accountDisabledToolsByBot;
            if (
              typeof rawMap !== "object" ||
              rawMap === null ||
              Array.isArray(rawMap) ||
              objectKeyCount(rawMap) > 64
            ) {
              return sendJson(res, 400, { error: "invalid-disabled-tools" });
            }
            const byBot: Record<string, string[]> = {};
            for (const [botId, rawList] of Object.entries(rawMap)) {
              const list = sanitizeDisabledToolNames(rawList);
              if (!botId || botId.length > 128 || !list) {
                return sendJson(res, 400, { error: "invalid-disabled-tools" });
              }
              if (list.length) byBot[botId] = list;
            }
            if (objectKeyCount(byBot)) runAccount.disabledToolsByBot = byBot;
          }
          // 推演预算（T-234 D1）：body.deductionBudget 为托管面按
          // 订阅档位查表下发的推演参数包，run 起始注入循环规程
          // 段。形状非法一律 400 响亮拒绝（与 budget 同纪律：发
          // 送方以为节流生效却没生效是最坏假象）；缺席＝框架缺
          // 省自托管 Pro 口径（旧发送方/本地面）。拒绝置于受理副
          // 作用之前。
          let deductionBudget: DeductionBudget | undefined;
          if (body.deductionBudget !== undefined) {
            deductionBudget = sanitizeDeductionBudget(body.deductionBudget);
            if (!deductionBudget) {
              return sendJson(res, 400, { error: "invalid-deduction-budget" });
            }
          }
          // 思考强度（T-231 B2）：body.effort 为用户在模型弹层选
          // 的统一思考档（off/light/medium/high/max，语义模型无
          // 关，各适配器映射自家参数——Anthropic thinking 预算/
          // effort、兼容轨 reasoning_effort、开关轨收敛开/关）。
          // 缺席＝不指定（厂商缺省，现行行为逐字不变）；非法值
          // 一律 400 响亮拒绝（与 deductionBudget 同纪律：用户以
          // 为选了强度却没生效是最坏假象）。与推演预算是两套参
          // 数：effort 管单次模型思考深度，节流仍按订阅档位，
          // 不许互相冒充。拒绝置于受理副作用之前。
          let runEffort: ReasoningEffort | undefined;
          if (body.effort !== undefined) {
            if (
              body.effort !== "off" &&
              body.effort !== "light" &&
              body.effort !== "medium" &&
              body.effort !== "high" &&
              body.effort !== "max"
            ) {
              return sendJson(res, 400, { error: "invalid-effort" });
            }
            runEffort = body.effort;
          }
          // loop179: 用户生成参数（温度/top-p/最大回复 token）。
          // 与 effort 同纪律：出现即校验、非法 400 响亮拒绝，绝不
          // 静默丢弃让用户以为设置生效；缺席/空对象＝不指定。
          let runGenParams: { temperature?: number; topP?: number; maxOutputTokens?: number } | undefined;
          if (body.genParams !== undefined && body.genParams !== null) {
            const raw179 = body.genParams as Record<string, unknown>;
            if (typeof raw179 !== "object" || Array.isArray(raw179)) {
              return sendJson(res, 400, { error: "invalid-gen-params" });
            }
            const gp179: { temperature?: number; topP?: number; maxOutputTokens?: number } = {};
            for (const [k179, v179] of Object.entries(raw179)) {
              if (k179 === "temperature" && typeof v179 === "number" && Number.isFinite(v179) && v179 >= 0 && v179 <= 2) gp179.temperature = v179;
              else if (k179 === "topP" && typeof v179 === "number" && Number.isFinite(v179) && v179 >= 0 && v179 <= 1) gp179.topP = v179;
              else if (k179 === "maxOutputTokens" && typeof v179 === "number" && Number.isInteger(v179) && v179 >= 1 && v179 <= 2147483647) gp179.maxOutputTokens = v179;
              else return sendJson(res, 400, { error: "invalid-gen-params" });
            }
            if (objectKeyCount(gp179)) runGenParams = gp179;
          }
          // limits1 生成参数/窗口/压缩偏好/步数（run 级用户设置）：
          // 缺席＝跟随供应商/装配口径；出现即校验合法域，非法整
          // run 400 响亮拒绝（与 effort 同纪律：用户以为设了却没
          // 生效是最坏假象）。校验在一切受理副作用之前。
          let runGeneration: LoopRunOptions["generation"];
          let runCondenser: LoopRunOptions["condenser"];
          let runLimits: LoopRunOptions["limits"];
          {
            const badGen = () => sendJson(res, 400, { error: "invalid-generation" });
            if (body.generation !== undefined && body.generation !== null) {
              const g = body.generation as Record<string, unknown>;
              if (typeof g !== "object" || Array.isArray(g)) return badGen();
              const gen: NonNullable<LoopRunOptions["generation"]> = {};
              if (g.temperature !== undefined && g.temperature !== null) {
                if (typeof g.temperature !== "number" || !Number.isFinite(g.temperature) || g.temperature < 0 || g.temperature > 2) return badGen();
                gen.temperature = g.temperature;
              }
              if (g.topP !== undefined && g.topP !== null) {
                if (typeof g.topP !== "number" || !Number.isFinite(g.topP) || g.topP < 0 || g.topP > 1) return badGen();
                gen.topP = g.topP;
              }
              if (g.maxOutputTokens !== undefined && g.maxOutputTokens !== null) {
                if (!Number.isInteger(g.maxOutputTokens) || (g.maxOutputTokens as number) < 1 || (g.maxOutputTokens as number) > 16_777_216) return badGen();
                gen.maxOutputTokens = g.maxOutputTokens as number;
              }
              if (g.contextWindowTokens !== undefined && g.contextWindowTokens !== null) {
                if (!Number.isInteger(g.contextWindowTokens) || (g.contextWindowTokens as number) < 1024 || (g.contextWindowTokens as number) > 16_777_216) return badGen();
                gen.contextWindowTokens = g.contextWindowTokens as number;
              }
              if (objectKeyCount(gen)) runGeneration = gen;
            }
            if (body.condenser !== undefined && body.condenser !== null) {
              const c = body.condenser as Record<string, unknown>;
              if (typeof c !== "object" || Array.isArray(c)) return badGen();
              const cond: NonNullable<LoopRunOptions["condenser"]> = {};
              if (c.enabled !== undefined) {
                if (typeof c.enabled !== "boolean") return badGen();
                cond.enabled = c.enabled;
              }
              if (c.pct !== undefined && c.pct !== null) {
                if (typeof c.pct !== "number" || !Number.isFinite(c.pct) || c.pct < 50 || c.pct > 95) return badGen();
                cond.pct = Math.round(c.pct);
              }
              if (c.maxHistoryTokens !== undefined && c.maxHistoryTokens !== null) {
                if (!Number.isInteger(c.maxHistoryTokens) || (c.maxHistoryTokens as number) < 2000 || (c.maxHistoryTokens as number) > 16_777_216) return badGen();
                cond.maxHistoryTokens = c.maxHistoryTokens as number;
              }
              if (objectKeyCount(cond)) runCondenser = cond;
            }
            if (body.limits !== undefined && body.limits !== null) {
              const l = body.limits as Record<string, unknown>;
              if (typeof l !== "object" || Array.isArray(l)) return badGen();
              if (l.maxSteps !== undefined && l.maxSteps !== null) {
                if (!Number.isInteger(l.maxSteps) || (l.maxSteps as number) < 1 || (l.maxSteps as number) > 100_000) return badGen();
                runLimits = { maxSteps: l.maxSteps as number };
              }
            }
          }
          // 马拉松硬闸（T-234 D4，§6.5 节流）：并行路数受预算
          // parallelism 硬限——parallelism<2（free 档）不可赛跑，
          // 与无可赛跑凭据组同码响亮拒绝（站点侧预判走 notice
          // 单跑回落，框架侧是最后一道闸，绝不静默降级假赛跑）。
          // 参赛数封顶在执行面（组序取前 N，超帽不跑不计费）。
          // 缺席预算＝自托管 Pro 口径 parallelism=3，可赛。
          if (
            marathon &&
            deductionBudget &&
            deductionBudget.parallelism !== null &&
            deductionBudget.parallelism < 2
          ) {
            return send400Issues(res, MARATHON_UNAVAILABLE, ["marathon requires a deduction budget parallelism of at least 2"]);
          }
          // 档位显示名（白标身份补强批）：body.modelDisplayName 为
          // 发送方自报的本 run 档位显示名，只作字符串原样透传给
          // 循环（经 LoopRunOptions→memoryContext 钩子 info→事实
          // 段）；合法性校验（严格三名、非法静默忽略）在事实段侧
          // 定死，本处不拒不改——非字符串按未传处理。
          const modelDisplayName =
            typeof body.modelDisplayName === "string" ? body.modelDisplayName : undefined;
          // Own-API identity: shape-only here; strict provider/model
          // sanitization happens in platform facts before prompt use.
          const ownModelIdentity =
            body.ownModelIdentity !== null &&
            typeof body.ownModelIdentity === "object" &&
            !Array.isArray(body.ownModelIdentity)
              ? {
                  ...(typeof (body.ownModelIdentity as { provider?: unknown }).provider === "string"
                    ? { provider: (body.ownModelIdentity as { provider: string }).provider }
                    : {}),
                  ...(typeof (body.ownModelIdentity as { model?: unknown }).model === "string"
                    ? { model: (body.ownModelIdentity as { model: string }).model }
                    : {}),
                }
              : undefined;
          // 会话语言锚（语言锚定批）：body.language 为发送方自报的
          // 用户已知语言，与 modelDisplayName 同纪律——只作字符串
          // 原样透传给循环（经 LoopRunOptions→memoryContext 钩子
          // info→事实段锚句）；合法性校验（严格 15 语 canonical
          // 代码、非法静默忽略）在事实段侧定死，本处不拒不改——
          // 非字符串按未传处理。
          const runLanguage =
            typeof body.language === "string" ? body.language : undefined;
          /* loopcont39: UI time zone passthrough (validated in loop). */
          const runTimeZone =
            typeof body.timeZone === "string" && body.timeZone.length <= 64 ? body.timeZone : undefined;
          // 驱动面自报（2026-11-23 回复呈现批）：与 modelDisplayName
          // 同纪律——发送方自报本 run 的驱动面（如网关报
          // "telegram"），只透传给循环作呈现分流，不拒不改；非字符
          // 串/超长按未传处理。面值的呈现效力由工具侧名单定死
          // （如 shop 的 CARD_RENDERING_SURFACES），自报本身不产生
          // 任何权限或计费后果。
          const runSurface =
            typeof body.surface === "string" && body.surface.length > 0 && body.surface.length <= 32
              ? body.surface
              : undefined;
          // 账号事实（账号事实喂给批，2026-11-28）：body.account
          // Facts 为发送方（站点）按本账号实时组装的两份名单（已
          // 连接外部应用显示名＋可委派外部 agent 显示名），与
          // modelDisplayName 同纪律——本处只做形状卫生（须为普通
          // 对象、名单须为数组、元素只收字符串），原样透传给循
          // 环（经 LoopRunOptions→memoryContext 钩子 info→事实
          // 段）；语义清洗（去控制字符/截断/去重/限量）在事实段
          // 侧定死，非法内容永不进提示文本。形状不合按未传处理
          // ——不拒不改：名单缺席只是模型没有连接事实可述，事实
          // 段禁猜句覆盖，绝不因名单形状把 run 打回去。
          let runAccountFacts:
            | { connectedApps?: string[]; delegableAgents?: string[]; bots?: string[] }
            | undefined;
          if (
            body.accountFacts !== undefined &&
            typeof body.accountFacts === "object" &&
            body.accountFacts !== null &&
            !Array.isArray(body.accountFacts)
          ) {
            const rawFacts = body.accountFacts as {
              connectedApps?: unknown;
              delegableAgents?: unknown;
              bots?: unknown;
            };
            const facts: { connectedApps?: string[]; delegableAgents?: string[]; bots?: string[] } = {};
            if (Array.isArray(rawFacts.connectedApps)) {
              facts.connectedApps = rawFacts.connectedApps.filter(
                (x): x is string => typeof x === "string",
              );
            }
            if (Array.isArray(rawFacts.delegableAgents)) {
              facts.delegableAgents = rawFacts.delegableAgents.filter(
                (x): x is string => typeof x === "string",
              );
            }
            if (Array.isArray(rawFacts.bots)) {
              facts.bots = rawFacts.bots.filter((x): x is string => typeof x === "string");
            }
            if (
              facts.connectedApps !== undefined ||
              facts.delegableAgents !== undefined ||
              facts.bots !== undefined
            ) {
              runAccountFacts = facts;
            }
          }
          // 停托管闸（2026-12-19）：托管租户 run 必须自带凭据
          // （modelCred 单条或 modelCreds 组；账号钥由发送方以
          // 同形态注入，框架不区分来源）。无凭据＝402
          // byok-required，先于归属落记/幂等/名额/建 loop 一切
          // 受理副作用，绝不回落 env/vault 平台钥。本地/自托管
          // actor 不受此闸（运营者自己的钥照常）。注意
          // accountModelCreds 只是委派目标映射、不供根 run 用，
          // 不能替代根凭据。TG 网关历来不发 modelCred——本闸即
          // 其暗路封口，复活路径＝TG 注入绑定用户账号钥。
          /* loopcont48 P1-5: no-key image request must reach the
             admission precheck (honest bubble, zero model calls), not
             die at the BYOK 402 gate. Attachments/segments/marathon
             keep the normal gate (precheck must not swallow them). */
          const imagePrecheck48 = options.imageBackendConfigured === false && !imageCred
            && !marathon && typeof body.task === "string" && isImageGenIntent(body.task)
            && !/(?:upload:)?\bup-[0-9a-f]{16}\b/.test(body.task)
            && !(composerSegments && composerSegments.length)
            && body.intentCorrection !== true;
          if (hostedRequest && modelCred === undefined && modelCreds === undefined && !imagePrecheck48) {
            return sendJson(res, 402, {
              error: BYOK_REQUIRED,
              issues: [
                "hosted runs require the user's own API credential (modelCred or modelCreds); platform models are retired",
              ],
            });
          }
          const runActor = sessionActorFor(actor, sessionId, { bodyBot, register: true });
          // 幂等键（T-25）：可选；出现则形状必须合法（响亮拒绝），
          // 命中既有键（在飞或已终局）直接回执去重，不再往下开 run。
          // 幂等以 (会话, 键) 为准、不比对 task 正文——同键即同一次
          // 提交，客户端不得复用键发新任务。
          let clientMsgId: string | undefined;
          if (body.clientMsgId !== undefined) {
            if (
              typeof body.clientMsgId !== "string" ||
              !body.clientMsgId ||
              body.clientMsgId.length > 256
            ) {
              return sendJson(res, 400, { error: "invalid-client-msg-id" });
            }
            clientMsgId = body.clientMsgId;
            const seen = runMsgIds.get(sessionId)?.get(clientMsgId);
            if (seen) {
              return sendJson(res, 202, {
                sessionId,
                accepted: true,
                deduplicated: true,
                state: seen.state === "active" && admittingInfo48.has(sessionId) ? "admitting" : seen.state,
                ...(seen.outcome ? { outcome: seen.outcome } : {}),
                ...(seen.runId ? { runId: seen.runId } : {}),
              });
            }
          }
          if (runs.has(sessionId) || admittingRuns32.has(sessionId)) {
            return sendJson(res, 409, { error: "run-active", gate: "session", sessionId });
          }
          if (typeof body.task !== "string" || !body.task.trim()) {
            return sendJson(res, 400, { error: "task-required" });
          }
          // 托管兜底计数（批三十一）：过了归属/幂等/同会话串行
          // 三道既有闸后才预订名额；超顶 429 hosted-run-limit，
          // 与网关闸同码不同层（网关先拒、本处兜底）。
          let releaseHostedSlot: (() => void) | undefined;
          if (hostedRequest) {
            const uid = actor.userId ?? "";
            const perUser = hostedActiveByUser.get(uid) ?? 0;
            if (perUser >= hostedRunCaps.perUser || hostedActiveTotal >= hostedRunCaps.global) {
              // limits1: name the gate (account vs whole-service) —
              // server-protection limit, never a reply limit.
              return sendJson(res, 429, {
                error: "hosted-run-limit",
                gate: perUser >= hostedRunCaps.perUser ? "account" : "global",
                sessionId,
              });
            }
            hostedActiveByUser.set(uid, perUser + 1);
            hostedActiveTotal += 1;
            let released = false;
            releaseHostedSlot = () => {
              if (released) return;
              released = true;
              const left = (hostedActiveByUser.get(uid) ?? 1) - 1;
              if (left > 0) hostedActiveByUser.set(uid, left);
              else hostedActiveByUser.delete(uid);
              hostedActiveTotal = Math.max(0, hostedActiveTotal - 1);
            };
          }
          const taskKind = body.taskKind === "coding" ? "coding" : "general";
          /* loopcont32: synchronous reserve — no await between the
             dedupe/session checks above and this registration, so a
             concurrent same-clientMsgId POST dedupes (active) and a
             concurrent different submission 409s, never double-runs. */
          admittingRuns32.add(sessionId);
          /* loopcont47 P0-1: mint runId at reserve time so dedupe
             receipts during assembly always carry it. */
          const runId = `run-${++runSeq}`;
          let msgEntry: { state: "active" | "finished"; runId?: string; outcome?: string } | undefined;
          if (clientMsgId) {
            msgEntry = { state: "active", runId };
            let perSession = runMsgIds.get(sessionId);
            if (!perSession) {
              perSession = new Map();
              runMsgIds.set(sessionId, perSession);
            }
            perSession.set(clientMsgId, msgEntry);
            while (perSession.size > RUN_MSG_ID_LIMIT) {
              const oldest = perSession.keys().next().value;
              if (oldest === undefined) break;
              perSession.delete(oldest);
            }
          }
          const rollbackAdmission32 = () => {
            admittingRuns32.delete(sessionId);
            if (clientMsgId && msgEntry && runMsgIds.get(sessionId)?.get(clientMsgId) === msgEntry) {
              runMsgIds.get(sessionId)?.delete(clientMsgId);
            }
          };
          createdSessions.add(sessionId); /* loopcont48: /state exists during admitting */
          admittingInfo48.set(sessionId, { runId, ...(clientMsgId ? { clientMsgId } : {}), startedAt: receivedAtMs, phase: imagePrecheck48 ? "precheck" : "queued" });
          /* loopcont47 P0-3: image precheck at admission, BEFORE
             loop assembly (MCP connect + capability probe took 58s
             on a new session; the honest bubble must land <2s).
             Ledger shape mirrors the in-loop precheck exactly. */
          if (imagePrecheck48) {
            try {
            const preText47 = imageBackendMissingText(runLanguage, body.task);
            createdSessions.add(sessionId);
            options.log.append(sessionId, EventTypes.RunReceived,
              { runId, receivedAtMs }, runActor);
            options.log.append(sessionId, EventTypes.TurnStart,
              { taskKind }, runActor);
            options.log.append(sessionId, EventTypes.LoopMessage,
              { role: "user", content: String(body.task ?? "") }, runActor);
            options.log.append(sessionId, EventTypes.LoopMessage,
              { role: "assistant", content: preText47 }, runActor);
            options.log.append(sessionId, EventTypes.LoopFinished, {
              status: "completed",
              summary: "Image generation is not configured (no user image endpoint, no deployment backend); answered honestly with zero model calls.",
              steps: 0,
              usage: { inputTokens: 0, outputTokens: 0, costUsd: 0, modelCalls: 0 },
              checkpointIds: [],
            }, runActor);
            options.log.append(sessionId, EventTypes.TurnEnd,
              { status: "completed" }, runActor);
            } catch {
              /* loopcont48 P1-5: ledger failure must not leak the
                 admission (session permanently 409). */
              rollbackAdmission32();
              admittingInfo48.delete(sessionId);
              releaseHostedSlot?.();
              return sendJson(res, 503, { error: "engine-unavailable", message: "image precheck could not be recorded; nothing was charged" });
            }
            if (msgEntry) { msgEntry.state = "finished"; msgEntry.outcome = "completed"; }
            admittingRuns32.delete(sessionId);
            admittingInfo48.delete(sessionId);
            releaseHostedSlot?.();
            return sendJson(res, 202, { sessionId, runId, accepted: true, state: "finished", outcome: "completed", precheck: "image-backend-missing" });
          }
          /* loopcont48 202 async admission (REPORT48-code admit202
             shape): receipt now, assembly (loopFor MCP/probe +
             attachment consume) inside runPromise. An accepted run
             never evaporates: assembly failure/cancel ledgers a
             terminal LoopFinished+TurnEnd; cancel during admitting
             aborts assembly via the same runControls handle. */
          const controller = newAbortController();
          const gate = new RunPauseGate();
          runControls.set(sessionId, { runId, controller, gate });
          let runStarted48 = false;
          let receivedLedger48 = false;
          const runPromise = (async (): Promise<unknown> => {
            try {
              const info48 = admittingInfo48.get(sessionId);
              if (info48) info48.phase = "assembly";
              const loop = await loopFor(sessionId, runActor, modelCred, undefined, modelCreds, mcpServers);
              if (controller.signal.aborted) throw new Error("admission-cancelled48");
              options.log.append(sessionId, EventTypes.RunReceived, { runId, receivedAtMs }, runActor);
              receivedLedger48 = true;
              if (info48) info48.phase = "attachments";
            // N2 附件消费＋N1 意图纠正透传：消费在开 run 前完成并入账，
            // 纠正标记直达循环（上一轮理解作 previous、correct 语义修正）。
            let consumed: Awaited<ReturnType<typeof consumeUploadRefs>>;
            try {
              consumed = await consumeUploadRefs(body.task as string, runActor, runGeneration?.contextWindowTokens); /* limits1: attachment cap follows user window */
            } catch (error) {
              throw error; /* loopcont48: outer assembly catch ledgers + releases */
            }
            if (msgEntry) msgEntry.runId = runId; /* loopcont32 */
            if (consumed.items.length) {
              options.log.append(
                sessionId,
                EventTypes.UploadsConsumed,
                { items: consumed.items },
                runActor,
              );
            }
              if (controller.signal.aborted) throw new Error("admission-cancelled48");
              if (info48) info48.phase = "starting";
            const intentCorrection = body.intentCorrection === true;
            /* loopcont32: msgEntry registered synchronously at
               admission (above), not here after the awaits. */
            // 本 run 的循环选项（普通路径与马拉松路径共用同一份构
            // 造：马拉松时逐参赛者只覆写 sessionId/signal/pauseControl
            // 三件，其余逐字一致——两条路径的 run 语义不许分叉）。
            const runOptions: LoopRunOptions & { deductionBudget?: DeductionBudget } = {
              sessionId,
              actor: runActor,
              task: consumed.task,
              taskKind,
              signal: controller.signal,
              pauseControl: gate,
              ...(intentCorrection ? { intentCorrection: true } : {}),
              ...(modelDisplayName !== undefined ? { modelDisplayName } : {}),
              ...(ownModelIdentity !== undefined ? { ownModelIdentity } : {}),
              ...(runLanguage !== undefined ? { language: runLanguage } : {}),
              ...(runTimeZone !== undefined ? { timeZone: runTimeZone } : {}), /* loopcont39 */
              ...(runSurface !== undefined ? { surface: runSurface } : {}),
              ...(imageCred !== undefined ? { imageCred } : {}),
              ...(auxCreds !== undefined ? { auxCreds } : {}),
              ...(runAccountFacts !== undefined ? { accountFacts: runAccountFacts } : {}),
              ...(composerSegments !== undefined ? { composerSegments } : {}),
              ...(researchMode ? { researchMode: true } : {}),
              ...(socialMode ? { socialMode: true } : {}),
              ...(planOnly ? { planOnly: true } : {}),
              ...(toolAccess ? { toolAccess } : {}),
              ...(disabledTools?.length ? { disabledTools } : {}),
              ...(deductionBudget ? { deductionBudget } : {}),
              // 思考强度（T-231 B2）：马拉松参赛者经 baseOptions
              // 同档继承（同一 run 的用户选择，不逐路分叉）。
              ...(runEffort !== undefined ? { effort: runEffort } : {}),
              ...(runGenParams !== undefined ? { genParams: runGenParams } : {}), /* loop179 */
              // limits1: user generation/window/compression/steps.
              ...(runGeneration !== undefined ? { generation: runGeneration } : {}),
              ...(runCondenser !== undefined ? { condenser: runCondenser } : {}),
              ...(runLimits !== undefined ? { limits: runLimits } : {}),
              // 跨回合历史回灌（T-147）：托管面 run 起跑回灌近回合
              // 原文（治失忆式答非所问）。覆盖面＝本端点的全部托
              // 管调用方（站点托管面对话与 TG 网关同走 /runs＋托
              // 管票据）。非托管 run 缺省关、行为逐字不变。
              ...(hostedRequest ? { seedHistory: true } : {}),
              ...(runBudget ? { budget: runBudget } : {}),
              // 指代候选透传（T-84 批四十四）：本轮成功消费的附件作
              // 为意图层指代消解候选（未解析项不入候选——指不到的
              // 对象不许假装存在）。
              ...(consumed.items.some((item) => item.outcome !== "unresolved")
                ? {
                    intentReferences: consumed.items
                      .filter((item) => item.outcome !== "unresolved")
                      .map((item) => ({
                        id: `ref:upload:${item.uploadId}`,
                        kind: "attachment" as const,
                        label: item.name ?? item.uploadId,
                      })),
                  }
                : {}),
              ...(consumed.imageRefs.length ? { imageRefs: consumed.imageRefs } : {}),
            };
              const inner48 = marathon
                ? executeMarathonRun({
                    sessionId, runId, actor: runActor, creds: modelCreds!, groupLoop: loop,
                    ...(mcpServers !== undefined ? { mcpServers } : {}),
                    baseOptions: runOptions, parentSignal: controller.signal, options: marathon,
                  })
                : loop.run(runOptions);
              runStarted48 = true;
            // 账号上下文登记（互派一期）：受理已定、回执未发——把本
            // run 的名册/凭据映射/预算档/链标签与本 run 自身凭据交
            // 装配登记（子 run 解析面）。登记是进程内 Map 写入；万一
            // 抛错只降级为「本 run 无账务上下文」（子 run 回落既有
            // 兜底），不许拖垮已受理的 run 本身。
            if (
              options.onRunAccepted &&
              (modelCred !== undefined ||
                modelCreds !== undefined ||
                runAccount.roster !== undefined ||
                runAccount.modelCredsByBot !== undefined ||
                runAccount.chainBudgetCredits !== undefined ||
                runAccount.chainLabel !== undefined ||
                runAccount.composerSegments !== undefined ||
                runAccount.delegationGrants !== undefined ||
                runAccount.disabledToolsByBot !== undefined ||
                deductionBudget !== undefined)
            ) {
              try {
                options.onRunAccepted({
                  sessionId,
                  actor: runActor,
                  runId,
                  ...(modelCred !== undefined ? { modelCred } : {}),
                  ...(modelCreds !== undefined ? { modelCreds } : {}),
                  account: runAccount,
                  ...(deductionBudget !== undefined ? { deductionBudget } : {}),
                });
              } catch {
                /* 登记失败＝本 run 无账务上下文，子 run 走兜底口径 */
              }
            }
            // 提及段登记（T-166 一期）：每个受理 run 无条件回调——
            // 发起门底本按 run 覆盖，缺席即清空（上一 run 的段不许
            // 在本 run 重放）。登记故障同 onRunAccepted 纪律：只降
            // 级为本 run 无档一/档三凭据，不许拖垮已受理的 run。
            if (options.onRunComposer) {
              try {
                options.onRunComposer({
                  sessionId,
                  actor: runActor,
                  runId,
                  task: consumed.task,
                  ...(composerSegments !== undefined ? { composerSegments } : {}),
                  ...(delegationGrants !== undefined ? { delegationGrants } : {}),
                });
              } catch {
                /* 登记失败＝本 run 发起门落档二，run 本身照常 */
              }
            }
            // 限额接力钩子（W2-28）：未注入派发面时整段不求值、零
            // 行为变化（meta 含 loop.runModelKey() 调用，测试替身
            // loop 未必有此面——注入判断必须在求值之前）；注入时在
            // run 终局后异步评估，不阻塞本回执。
            if (options.relayDispatcher) {
              attachRelayHook(inner48, sessionId, {
                actor: runActor,
                hosted: hostedRequest,
                credPinned: modelCred !== undefined || modelCreds !== undefined,
                modeRun: researchMode || socialMode,
                taskKind,
                fromModelKey: loop.runModelKey(),
              });
            }
              const result32 = await inner48;
              if (msgEntry && result32 && typeof result32 === "object" && "status" in result32) {
                msgEntry.outcome = String((result32 as { status?: unknown }).status ?? "");
              }
              return result32;
            } catch (error) {
              if (runStarted48) {
                /* loop terminal already ledgered (existing contract) */
                if (msgEntry && !msgEntry.outcome) msgEntry.outcome = "failed";
                return undefined;
              }
              const cancelled48 = controller.signal.aborted
                || (error instanceof Error && error.message === "admission-cancelled48");
              try {
                if (!receivedLedger48) {
                  options.log.append(sessionId, EventTypes.RunReceived, { runId, receivedAtMs }, runActor);
                }
                options.log.append(sessionId, EventTypes.TurnStart, { taskKind }, runActor);
                options.log.append(sessionId, EventTypes.LoopMessage, { role: "user", content: String(body.task ?? "") }, runActor);
                /* loop59 P1: assistant bubble with the stopped/failed
                   marker in the run language — no orphan user bubble,
                   and the summary localizes with it. */
                const admissionText59 = cancelled48
                  ? admissionStoppedText59(runLanguage, String(body.task ?? ""))
                  : admissionFailedText59(runLanguage, String(body.task ?? ""));
                options.log.append(sessionId, EventTypes.LoopMessage,
                  { role: "assistant", content: admissionText59 }, runActor);
                options.log.append(sessionId, EventTypes.LoopFinished, {
                  status: cancelled48 ? "cancelled" : "failed",
                  summary: admissionText59,
                  steps: 0,
                  usage: { inputTokens: 0, outputTokens: 0, costUsd: 0, modelCalls: 0 },
                  checkpointIds: [],
                }, runActor);
                options.log.append(sessionId, EventTypes.TurnEnd, { status: cancelled48 ? "cancelled" : "failed" }, runActor);
              } catch { /* ledger itself failing: finally still releases */ }
              if (msgEntry) msgEntry.outcome = cancelled48 ? "cancelled" : "failed";
              return undefined;
            }
          })().finally(() => {
            runs.delete(sessionId);
            options.onRunActivityChange?.(runs.size);
            if (runControls.get(sessionId)?.runId === runId) {
              gate.dispose();
              runControls.delete(sessionId);
            }
            if (msgEntry) {
              msgEntry.state = "finished";
              if (!msgEntry.outcome) msgEntry.outcome = "failed";
            }
            admittingInfo48.delete(sessionId);
            releaseHostedSlot?.();
          });
          runs.set(sessionId, runPromise);
          admittingRuns32.delete(sessionId); /* runs table owns it now */
          options.onRunActivityChange?.(runs.size);
          return sendJson(res, 202, { sessionId, runId, accepted: true, state: "admitting", pollAfterMs: 1000 });
        }

        // run 级取消（T-32 G-7）：对在飞 run 发取消信号——循环在最近
        // 的步/工具边界以 cancelled 落终局（loop/finished 入账），
        // 本端点只负责发信号＋把取消请求本身落事件（审计可查）。
        const cancelMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/cancel$/);
        if (method === "POST" && cancelMatch) {
          const sessionId = decodeUriComponent(cancelMatch[1]!);
          const runId = decodeUriComponent(cancelMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const control = resolveRunControlOrReply(res, sessionId, runId);
          if (!control) return;
          /* loopcont33: abort alone never wakes a run parked on
             an approval/input interrupt — cancel left pending
             >=33s and the session locked (mz2). Release this
             session's waits first (approval settles as reject,
             nothing is approved), then abort so the loop lands
             cancelled instead of continuing. */
          const releasedWaits33 = options.hub.invalidatePending(
            (p) => p.sessionId === sessionId,
            "run cancelled by the user while waiting — the wait was released and nothing was approved",
          );
          control.controller.abort();
          options.log.append(sessionId, EventTypes.LoopCancelRequested, { runId }, actor);
          return sendJson(res, 202, { sessionId, runId, cancelling: true, releasedWaits: releasedWaits33.length });
        }

        // run 级暂停/恢复（T-84 批四，执行舱）：暂停只置闸——循环在
        // 最近的步/工具边界落 loop/paused 真正停住（在飞一步不打
        // 断，与取消同语义）；受理≠已暂停，舱面以快照 status 的
        // pausing/paused 两态区分。恢复清闸唤醒。两端点与 cancel
        // 共用控制解析（D5：服务端 runId 与桥 runId 两形均认）。
        const pauseMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/pause$/);
        if (method === "POST" && pauseMatch) {
          const sessionId = decodeUriComponent(pauseMatch[1]!);
          const runId = decodeUriComponent(pauseMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const control = resolveRunControlOrReply(res, sessionId, runId);
          if (!control) return;
          control.gate.requestPause();
          options.log.append(sessionId, EventTypes.LoopPauseRequested, { runId }, actor);
          return sendJson(res, 202, { sessionId, runId, pausing: true });
        }

        const runResumeMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/resume$/);
        if (method === "POST" && runResumeMatch) {
          const sessionId = decodeUriComponent(runResumeMatch[1]!);
          const runId = decodeUriComponent(runResumeMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const control = resolveRunControlOrReply(res, sessionId, runId);
          if (!control) return;
          if (!control.gate.isPauseRequested()) {
            return sendJson(res, 409, { error: "not-paused", sessionId, runId });
          }
          control.gate.requestResume();
          options.log.append(sessionId, EventTypes.LoopResumeRequested, { runId }, actor);
          return sendJson(res, 202, { sessionId, runId, resuming: true });
        }

        // 执行舱快照（T-84 批四）：当前（在飞或最近一轮）run 的
        // 进度面——步/阶段/已用时/暂停累计/token 与成本/最近事件，
        // 全部由既有事实折叠（run-view.ts），不另起状态机。
        const runCurrentMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/runs\/current$/);
        if (method === "GET" && runCurrentMatch) {
          const sessionId = decodeUriComponent(runCurrentMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          return sendJson(res, 200, { run: runSnapshotFor(sessionId) });
        }

        // 执行舱回放（T-84 批四）：指定 turn 的时间线——按内核日志
        // 折叠轨迹条目（步/工具/审批/检查点/暂停/终局），不带参数
        // 与正文；附同 turn 快照供呈现终局摘要。
        const timelineMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/timeline$/,
        );
        if (method === "GET" && timelineMatch) {
          const sessionId = decodeUriComponent(timelineMatch[1]!);
          const turnRunId = decodeUriComponent(timelineMatch[2]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const canonical = resolveReadTurnRunId(sessionId, turnRunId);
          const seqMatch = canonical ? /^run-(\d+)$/.exec(canonical) : null;
          const entries = seqMatch
            ? foldRunTimeline(options.log.readSession(sessionId), Number(seqMatch[1]))
            : undefined;
          if (!entries) {
            return sendJson(res, 404, { error: "run-not-found", sessionId, runId: turnRunId });
          }
          // 快照只描述最近一轮：请求的正是最近一轮才附（旧轮回放
          // 只有时间线是事实，不拿新轮快照冒充旧轮摘要）。
          const snapshot = runSnapshotFor(sessionId);
          return sendJson(res, 200, {
            sessionId,
            turnRunId: canonical,
            entries,
            ...(snapshot.turnRunId === canonical ? { run: snapshot } : {}),
          });
        }

        // 逐 run 结果（待框架清单 #2，MCP 二期 2C）：按 runId 取
        // 单个 run 的结果——终局状态/收尾正文/用量/未决等待，
        // 从该 turn 的事件窗折出（foldRunResult），不读会话当前
        // 投影。支撑逐 ask 独立结果存档：每个 ask 是一次 run，
        // 结果按其 runId 单独可取、互不串扰。访问纪律与
        // timeline 端点同源（托管只见自己会话）；id 解析同
        // resolveReadTurnRunId 双形口径。
        const resultMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/result$/,
        );
        if (method === "GET" && resultMatch) {
          const sessionId = decodeUriComponent(resultMatch[1]!);
          const turnRunId = decodeUriComponent(resultMatch[2]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const canonical = resolveReadTurnRunId(sessionId, turnRunId);
          const seqMatch = canonical ? /^run-(\d+)$/.exec(canonical) : null;
          const snapshot = runSnapshotFor(sessionId);
          const result = seqMatch
            ? foldRunResult(
                options.log.readSession(sessionId),
                sessionId,
                Number(seqMatch[1]),
                runControls.has(sessionId) && snapshot.turnRunId === canonical,
              )
            : undefined;
          if (!result) {
            return sendJson(res, 404, { error: "run-not-found", sessionId, runId: turnRunId });
          }
          return sendJson(res, 200, { result });
        }

        // 一次性工具执行面（MCP 二期 2C）：目录/受理/读/取消。
        // 归属＝本请求 actor（服务层按 ownerUserId 校验，他人 id
        // 同形 404）；执行与审批全在 ToolInvocationService＋管线
        // 一侧，本段只做形状校验与状态码映射。
        if (method === "GET" && pathname === "/api/tools/directory") {
          if (!options.toolExec) return sendJson(res, 404, { error: "not-found", path: pathname });
          return sendJson(res, 200, { tools: options.toolExec.listTools() });
        }
        // 工具可用性探活（probe1）：只读快照，探活生产者在
        // tools/tool-probe.ts（stat/配置布尔/内部健康 GET/遥测
        // 时间戳，绝不真调用工具）。生产者抛错回 503，站点整面
        // 降级「没读到，请重试」，不沿用旧 ready。
        if (method === "GET" && pathname === "/api/tools/probe") {
          if (!options.toolProbe) return sendJson(res, 404, { error: "not-found", path: pathname });
          try {
            const snapshot = await options.toolProbe.probe({
              ...(actor.userId ? { userId: actor.userId } : {}),
              ...(actor.botId ? { botId: actor.botId } : {}),
              hosted: hostedRequest,
            });
            return sendJson(res, 200, snapshot);
          } catch {
            return sendJson(res, 503, { error: "tool-probe-unavailable" });
          }
        }
        if (method === "POST" && pathname === "/api/tool-invocations") {
          if (!options.toolExec) return sendJson(res, 404, { error: "not-found", path: pathname });
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.tool !== "string" || !body.tool) {
            return send400Issues(res, "invalid-tool-invocation", ["tool must be a non-empty string"]);
          }
          if (
            body.args !== undefined &&
            (typeof body.args !== "object" || body.args === null || Array.isArray(body.args))
          ) {
            return send400Issues(res, "invalid-tool-invocation", ["args must be an object when present"]);
          }
          if (body.botId !== undefined && (typeof body.botId !== "string" || !isHostedIdSegment(body.botId))) {
            return sendJson(res, 400, { error: "invalid-bot-id" });
          }
          const invocationActor: ActorRef = {
            ...actor,
            ...((typeof body.botId === "string" ? body.botId : actor.botId)
              ? { botId: (typeof body.botId === "string" ? body.botId : actor.botId)! }
              : {}),
          };
          try {
            const invocation = await options.toolExec.create({
              tool: body.tool,
              args: (body.args as Record<string, unknown> | undefined) ?? {},
              actor: invocationActor,
              ...(typeof body.origin === "string" ? { origin: body.origin } : {}),
            });
            return sendJson(res, 201, { invocation });
          } catch (error) {
            if (error instanceof ToolInvocationError) {
              return sendJson(res, error.code === "tool-not-found" ? 404 : 400, {
                error: error.code,
                message: error.message,
              });
            }
            throw error;
          }
        }
        const invocationMatch = pathname.match(/^\/api\/tool-invocations\/([^/]+)(\/cancel)?$/);
        if (invocationMatch && (method === "GET" || (method === "POST" && invocationMatch[2]))) {
          if (!options.toolExec) return sendJson(res, 404, { error: "not-found", path: pathname });
          const invocationId = decodeUriComponent(invocationMatch[1]!);
          const invocation =
            method === "POST"
              ? options.toolExec.cancel(actor, invocationId)
              : options.toolExec.view(actor, invocationId);
          if (!invocation) {
            return sendJson(res, 404, { error: "invocation-not-found", invocationId });
          }
          return sendJson(res, 200, { invocation });
        }

        // 外部 agent 注册表管理面（A2A 出站协作批）：增删改查＋
        // 刷新卡片。管理面纪律与 promptVersions/runReview 同级：
        // 未注入或托管 actor 一律 404（托管面不许碰出站名册）。
        // 形状校验在本段，SSRF 关与卡面解析在注册表本体；刷新失
        // 败回 502 并带记录现状与原因——不许装成成功。
        //
        // 归属作用域（注册表接线批）：站点网关在回环受信面（与
        // skills 网关同一接缝：无票＝本地受信、网关自做登录与
        // CSRF 校验）以 x-bw-external-owner 头断言登记账号（框架
        // actor 形 "bw:<站点uid>"，网关按当前登录用户钉入、绝不
        // 接受前端传入）。带头＝作用域模式：列表只见自家、
        // create 钉归属（body 的 ownerId 一律不读）、单条读/改/
        // 删/刷新/凭据只许自家（他人同形 404，不泄露存在性）；
        // 无头＝本地运营者模式（全量，1.8.20 语义不变）。头形状
        // 非法回 400。托管票请求在上方已整组 404，浏览器永远
        // 到不了这一跳——此头只在网关↔框架的回环内有效。
        if (pathname === "/api/external-agents" || pathname.startsWith("/api/external-agents/")) {
          const registry = options.externalAgents;
          if (!registry || hostedRequest) {
            return sendJson(res, 404, { error: "not-found", path: pathname });
          }
          const ownerHeaderRaw = req.headers["x-bw-external-owner"];
          const scopedOwner = Array.isArray(ownerHeaderRaw) ? ownerHeaderRaw[0] : ownerHeaderRaw;
          if (
            scopedOwner !== undefined &&
            !/^bw:[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(scopedOwner)
          ) {
            return sendJson(res, 400, { error: "invalid-owner-header" });
          }
          // 作用域内取条目：不存在或不属本作用域一律同形缺失。
          const loadScoped = (ref: string) => {
            const agent = registry.get(ref);
            if (!agent) return undefined;
            if (scopedOwner !== undefined && agent.ownerId !== scopedOwner) return undefined;
            return agent;
          };
          try {
            if (method === "GET" && pathname === "/api/external-agents") {
              return sendJson(res, 200, { agents: registry.list(scopedOwner) });
            }
            if (method === "POST" && pathname === "/api/external-agents/preview") {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              if (typeof body.cardUrl !== "string") {
                return send400Issues(res, "invalid-external-agent", ["cardUrl must be a string"]);
              }
              try {
                const { card, digest } = await registry.previewCard(body.cardUrl);
                return sendJson(res, 200, { card, digest });
              } catch (error) {
                if (error instanceof ExternalAgentError) {
                  return sendJson(res, 400, { error: error.code, message: error.message });
                }
                return sendCaughtError(res, 502, "card-fetch-failed", error);
              }
            }
            if (method === "POST" && pathname === "/api/external-agents") {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              if (typeof body.name !== "string" || typeof body.cardUrl !== "string") {
                return send400Issues(res, "invalid-external-agent", ["name and cardUrl must be strings"]);
              }
              if (body.authRef !== undefined && typeof body.authRef !== "string") {
                return send400Issues(res, "invalid-external-agent", ["authRef must be a string when present"]);
              }
              const agent = await registry.create({
                name: body.name,
                cardUrl: body.cardUrl,
                ...(typeof body.authRef === "string" ? { authRef: body.authRef } : {}),
                ...(scopedOwner !== undefined ? { ownerId: scopedOwner } : {}),
              });
              return sendJson(res, 201, { agent });
            }
            // 凭据写入（注册表接线批）：值只从请求体流向装配注入
            // 的保险库写入缝，落托管命名空间 "a2a-ext:<名>"，记录
            // 只存引用；回执只带引用名与 hasCredential，永不带值。
            const credMatch = pathname.match(/^\/api\/external-agents\/([^/]+)\/credential$/);
            if (credMatch && (method === "PUT" || method === "DELETE")) {
              const ref = decodeUriComponent(credMatch[1]!);
              const existing = loadScoped(ref);
              if (!existing) {
                return sendJson(res, 404, { error: "external-agent-not-found", ref });
              }
              const credentials = options.externalAgentCredentials;
              if (method === "DELETE") {
                if (
                  existing.authRef &&
                  existing.authRef.startsWith(EXTERNAL_AGENT_CREDENTIAL_PREFIX) &&
                  credentials
                ) {
                  try {
                    credentials.remove(existing.authRef);
                  } catch {
                    // 保险库条目清理失败不阻断解绑（引用先清，事实优先）。
                  }
                }
                const agent = await registry.update(ref, { authRef: null });
                return sendJson(res, 200, { agent, hasCredential: false });
              }
              if (!credentials) {
                return sendJson(res, 503, {
                  error: "vault-unavailable",
                  message: "the credential vault is not available on this server",
                });
              }
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              if (typeof body.secret !== "string" || !body.secret) {
                return send400Issues(res, "invalid-credential", ["secret must be a non-empty string"]);
              }
              if (body.name !== undefined && typeof body.name !== "string") {
                return send400Issues(res, "invalid-credential", ["name must be a string when present"]);
              }
              const credName = sanitizeExternalCredentialName(
                typeof body.name === "string" ? body.name : undefined,
                ref,
              );
              const vaultRef = `${EXTERNAL_AGENT_CREDENTIAL_PREFIX}${credName}`;
              const conflict = registry
                .list()
                .find((a) => a.ref !== ref && a.authRef === vaultRef);
              if (conflict) {
                return sendJson(res, 409, {
                  error: "credential-name-in-use",
                  message: `credential name "${credName}" is already used by another external agent`,
                });
              }
              try {
                credentials.set(vaultRef, body.secret);
              } catch (error) {
                return sendCaughtError(res, 503, "vault-unavailable", error);
              }
              const previousRef = existing.authRef;
              const agent = await registry.update(ref, { authRef: vaultRef });
              if (
                previousRef &&
                previousRef !== vaultRef &&
                previousRef.startsWith(EXTERNAL_AGENT_CREDENTIAL_PREFIX)
              ) {
                try {
                  credentials.remove(previousRef);
                } catch {
                  // 旧条目清理失败不回滚新凭据（新引用已落记录）。
                }
              }
              return sendJson(res, 200, {
                agent,
                authRef: vaultRef,
                credentialName: credName,
                hasCredential: true,
              });
            }
            const agentMatch = pathname.match(/^\/api\/external-agents\/([^/]+)(\/refresh)?$/);
            if (agentMatch) {
              const ref = decodeUriComponent(agentMatch[1]!);
              const existing = loadScoped(ref);
              if (!existing) {
                return sendJson(res, 404, { error: "external-agent-not-found", ref });
              }
              if (method === "POST" && agentMatch[2]) {
                const outcome = await registry.refresh(ref);
                if (outcome.refreshError) {
                  return sendJson(res, 502, {
                    error: "card-refresh-failed",
                    message: outcome.refreshError,
                    agent: outcome.agent,
                  });
                }
                return sendJson(res, 200, { agent: outcome.agent });
              }
              if (method === "GET") {
                return sendJson(res, 200, { agent: existing });
              }
              if (method === "PATCH") {
                const body = (await readJsonBody(req)) as Record<string, unknown>;
                const patch: {
                  name?: string;
                  cardUrl?: string;
                  authRef?: string | null;
                  enabled?: boolean;
                } = {};
                if (body.name !== undefined) {
                  if (typeof body.name !== "string") {
                    return send400Issues(res, "invalid-external-agent", ["name must be a string"]);
                  }
                  patch.name = body.name;
                }
                if (body.cardUrl !== undefined) {
                  if (typeof body.cardUrl !== "string") {
                    return send400Issues(res, "invalid-external-agent", ["cardUrl must be a string"]);
                  }
                  patch.cardUrl = body.cardUrl;
                }
                if (body.authRef !== undefined) {
                  if (body.authRef !== null && typeof body.authRef !== "string") {
                    return send400Issues(res, "invalid-external-agent", ["authRef must be a string or null"]);
                  }
                  patch.authRef = body.authRef as string | null;
                }
                if (body.enabled !== undefined) {
                  if (typeof body.enabled !== "boolean") {
                    return send400Issues(res, "invalid-external-agent", ["enabled must be a boolean"]);
                  }
                  patch.enabled = body.enabled;
                }
                const agent = await registry.update(ref, patch);
                return sendJson(res, 200, { agent });
              }
              if (method === "DELETE") {
                if (!registry.remove(ref)) {
                  return sendJson(res, 404, { error: "external-agent-not-found", ref });
                }
                // 托管命名空间内的凭据随登记一并清（防孤儿秘密）；
                // 命名空间外是运营者自有保险库条目，不归本面处置。
                if (
                  existing.authRef &&
                  existing.authRef.startsWith(EXTERNAL_AGENT_CREDENTIAL_PREFIX) &&
                  options.externalAgentCredentials
                ) {
                  try {
                    options.externalAgentCredentials.remove(existing.authRef);
                  } catch {
                    // 清理失败不回滚删除事实（登记已删，引用已断）。
                  }
                }
                return sendJson(res, 200, { deleted: true, ref });
              }
            }
            return sendJson(res, 404, { error: "not-found", path: pathname });
          } catch (error) {
            if (error instanceof ExternalAgentError) {
              return sendJson(res, error.code === "not-found" ? 404 : 400, {
                error: error.code,
                message: error.message,
              });
            }
            throw error;
          }
        }

        // —— 复盘面（T-84 第二波批十七，W2-17）：指定 turn 的全量
        // 回放＋终局同账块＋复核注记拼合。纯日志读面（不建 loop）：
        // 折叠在 run-review.ts，同账块整块透传不重算；注记索引在
        // fold 内按 turnRunId 挂回，正文在端点层与注记店拼合（店
        // 里缺失的索引条目标 missing，不静默）。访问纪律与
        // timeline 端点同源（托管只见自己会话）。
        const reviewMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/review$/,
        );
        if (method === "GET" && reviewMatch) {
          const sessionId = decodeUriComponent(reviewMatch[1]!);
          const turnRunId = decodeUriComponent(reviewMatch[2]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const canonical = resolveReadTurnRunId(sessionId, turnRunId);
          const seqMatch = canonical ? /^run-(\d+)$/.exec(canonical) : null;
          const review = seqMatch
            ? foldRunReview(options.log.readSession(sessionId), Number(seqMatch[1]))
            : undefined;
          if (!review) {
            return sendJson(res, 404, { error: "run-not-found", sessionId, runId: turnRunId });
          }
          const notes = review.reviewNotes.map((ref) => {
            const record = options.runReview?.store.get(ref.noteId);
            return record
              ? { ...ref, record }
              : { ...ref, missing: true };
          });
          return sendJson(res, 200, { sessionId, turnRunId: canonical, review: { ...review, reviewNotes: notes } });
        }

        // —— 异构复核注记（T-84 第二波批十七，W2-17）：对已被账面
        // 判定为审查类任务（behavior-applied.reviewTask）的已终局
        // run 发起一次第二模型盲审。校验序钉死：面/托管 404 → 会
        // 话/turn 404 → 未终局 409 → 资格 409 → 异构 409 → 上下文
        // 409 → 调用/解析 502（不落任何记录）→ 落店＋落事件 201。
        const reviewNoteMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/runs\/([^/]+)\/review-notes$/,
        );
        if (method === "POST" && reviewNoteMatch) {
          const face = options.runReview;
          if (!face || hostedRequest) {
            return sendJson(res, 404, { error: "review-unavailable" });
          }
          const sessionId = decodeUriComponent(reviewNoteMatch[1]!);
          const turnRunId = decodeUriComponent(reviewNoteMatch[2]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const canonical = resolveReadTurnRunId(sessionId, turnRunId);
          const seqMatch = canonical ? /^run-(\d+)$/.exec(canonical) : null;
          const sessionEvents = options.log.readSession(sessionId);
          const review = seqMatch
            ? foldRunReview(sessionEvents, Number(seqMatch[1]))
            : undefined;
          if (!review) {
            return sendJson(res, 404, { error: "run-not-found", sessionId, runId: turnRunId });
          }
          if (!review.complete || !review.terminal) {
            return sendJson(res, 409, { error: "review-run-not-finished", sessionId, runId: turnRunId });
          }
          if (review.facts.reviewTask !== true) {
            return sendJson(res, 409, {
              error: "review-not-applicable",
              message:
                "this run was not recorded as a review task (no behavior-applied reviewTask=true in its event log); heterogeneous review notes only attach to review tasks",
              sessionId,
              runId: turnRunId,
            });
          }
          let runModel = review.facts.modelKey;
          if (!runModel) {
            try {
              runModel = (await loopFor(sessionId, actor)).runModelKey();
            } catch (error) {
              return sendCaughtError(res, 503, "engine-unavailable", error);
            }
          }
          if (face.reviewerModel === runModel) {
            return sendJson(res, 409, {
              error: "review-not-heterogeneous",
              message: `reviewer model ${face.reviewerModel} is the same model that produced this run; a review by the same model is not a heterogeneous review`,
              sessionId,
              runId: turnRunId,
            });
          }
          // 盲审上下文：任务原文与终答按 turn 序位从会话消息投影
          // 取（第 k 个 turn 对第 k 条 user 消息及其后、下一条
          // user 之前的最后一条 assistant 消息）。取不到即响亮
          // 409——不许拿别轮文本冒充本轮。
          const turnOrdinal =
            sessionEvents.filter(
              (event) =>
                event.type === "turn/start" && event.seq <= Number(seqMatch![1]),
            ).length;
          const messages = options.bridge.state(sessionId).messages;
          const userIndexes = messages
            .map((message, index) => (message.role === "user" ? index : -1))
            .filter((index) => index >= 0);
          const userIndex = userIndexes[turnOrdinal - 1];
          const taskText = userIndex !== undefined ? messages[userIndex]!.content : undefined;
          let finalText: string | undefined;
          if (userIndex !== undefined) {
            const sliceEnd = userIndexes[turnOrdinal] ?? messages.length;
            for (let i = userIndex + 1; i < sliceEnd; i++) {
              if (messages[i]!.role === "assistant" && messages[i]!.content) {
                finalText = messages[i]!.content;
              }
            }
          }
          if (!taskText || !finalText) {
            return sendJson(res, 409, {
              error: "review-context-unavailable",
              message: "the run's task text or final answer is not present in the session projection; cannot assemble a blind review",
              sessionId,
              runId: turnRunId,
            });
          }
          const terminal = review.terminal;
          const usage = (terminal.usage ?? {}) as Record<string, unknown>;
          const budget = (terminal.budget ?? {}) as Record<string, unknown>;
          const checklist = (terminal.checklist ?? {}) as Record<string, unknown>;
          const countOf = (segment: unknown): string => {
            const count = (segment as { count?: unknown } | undefined)?.count;
            return typeof count === "number" ? String(count) : "n/a";
          };
          const factsText = [
            `status: ${terminal.status}`,
            `reasonCode: ${typeof terminal.reasonCode === "string" ? terminal.reasonCode : "n/a"}`,
            `steps: ${typeof terminal.steps === "number" ? terminal.steps : "n/a"}`,
            `modelCalls: ${typeof usage.modelCalls === "number" ? usage.modelCalls : "n/a"}`,
            `inputTokens: ${typeof usage.inputTokens === "number" ? usage.inputTokens : "n/a"}`,
            `outputTokens: ${typeof usage.outputTokens === "number" ? usage.outputTokens : "n/a"}`,
            `costUsd: ${typeof usage.costUsd === "number" ? usage.costUsd : "n/a"}`,
            ...(typeof budget.deviationRatio === "number"
              ? [`budgetDeviationRatio: ${budget.deviationRatio}`]
              : []),
            ...(terminal.checklist
              ? [
                  `checklist: done=${countOf(checklist.done)} answered=${countOf(checklist.answered)} toSend=${countOf(checklist.toSend)} hanging=${countOf(checklist.hanging)}`,
                ]
              : []),
          ].join("\n");
          const prompt = buildReviewPrompt({ taskText, finalText, factsText });
          let raw: string;
          try {
            raw = await face.review(prompt);
          } catch (error) {
            return sendCaughtError(res, 502, "review-unavailable-now", error);
          }
          let parsed;
          try {
            parsed = parseReviewReply(raw);
          } catch (error) {
            if (error instanceof ReviewReplyError) {
              return sendJson(res, 502, { error: error.code, message: error.message });
            }
            throw error;
          }
          const record = face.store.add({
            id: `rev-${randomUUID()}`,
            sessionId,
            turnRunId,
            runModel,
            reviewerModel: face.reviewerModel,
            sameVendor: runModel.split("/")[0] === face.reviewerModel.split("/")[0],
            verdict: parsed.verdict,
            objections: parsed.objections,
            checked: parsed.checked,
            note: parsed.note,
            inputHash: reviewInputHash(prompt),
            templateVersion: REVIEW_NOTE_TEMPLATE_VERSION,
            at: Date.now(),
          });
          options.log.append(
            sessionId,
            EventTypes.LoopReviewNote,
            {
              noteId: record.id,
              turnRunId,
              reviewerModel: record.reviewerModel,
              sameVendor: record.sameVendor,
              verdict: record.verdict,
            },
            actor,
          );
          return sendJson(res, 201, { note: record });
        }

        // —— 成本预估面（T-84 第二波批二，W2-02）：run 前先询价。
        // 只读计算（建 loop 不出网，与检查点面同级）；会话可以
        // 还不存在——新会话询价正是主用途（无历史→启发式基），
        // 故不查在册（与检查点面的有意差异）。托管一律 400（计
        // 价口径在网关额度侧，本机估算只会给假数）。
        const runEstimateMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/run-estimate$/);
        if (method === "POST" && runEstimateMatch) {
          const sessionId = decodeUriComponent(runEstimateMatch[1]!);
          try {
            assertSessionId(sessionId);
          } catch {
            return sendJson(res, 400, { error: "invalid-session-id" });
          }
          if (hostedRequest) {
            return sendJson(res, 400, { error: "budget-unavailable-hosted" });
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const loop = await loopOr503(res, () => loopFor(sessionId, actor));
          if (loop === null) return;
          const estimate = loop.estimateRunCost({
            sessionId,
            actor,
            taskKind: body.taskKind === "coding" ? "coding" : "general",
            frugal: body.frugal === true,
            ...(typeof body.task === "string" ? { task: body.task } : {}),
          });
          return sendJson(res, 200, { sessionId, estimate });
        }

        // —— 计划卡面（T-84 第二波批三，W2-03）：干跑预览——先出
        // 卡、可改可删、点头才真跑，跑的即卡上所列。托管开口
        // （M-07，2026-11-21）：建卡/批准不再对托管一律 400——
        // 托管票经 sessionAccessAllowed 钉死自家会话（bw<uid>-
        // 前缀＋归属本人）后与本地同路可用，改卡/驳回本就只过
        // 该闸；框架侧不另设托管计价，额度与扣费仍在网关侧
        // （批准即真跑的 run 与托管直跑共用 loopFor actor 路
        // 径，事件 actor 贯通）。budget/interview 两面仍对托管
        // 关闭（各自的 *-unavailable-hosted 不动）。卡本体在进
        // 程内卡表（与 runs 同寿命），审计痕迹走既有 loop/plan-* 事件。
        const planCreateMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/plans$/);
        if (method === "POST" && planCreateMatch) {
          const sessionId = decodeUriComponent(planCreateMatch[1]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          if (rejectVersionRestricted(res, options)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.task !== "string" || !body.task.trim()) {
            return sendJson(res, 400, { error: "task-required" });
          }
          // 推演预算（T-234 D3）：与 runs 同一注入面/校验口径——
          // 计划卡验证档 ceiling 来源；非法响亮 400，不静默降级。
          let planDeductionBudget: DeductionBudget | undefined;
          if (body.deductionBudget !== undefined) {
            planDeductionBudget = sanitizeDeductionBudget(body.deductionBudget);
            if (!planDeductionBudget) {
              return sendJson(res, 400, { error: "invalid-deduction-budget" });
            }
          }
          // 停托管闸（计划建卡面）：建卡即跑规划模型，托管租户
          // 须自带凭据；无凭据 402 先于归属落记/建 loop。
          const planCred = parseCredBody(body);
          if (!planCred.ok) {
            return send400Issues(res, "model-cred-invalid", planCred.issues);
          }
          if (hostedRequest && !planCred.modelCred && !planCred.modelCreds) {
            return sendJson(res, 402, byokRequiredBody);
          }
          const planActor = sessionActorFor(actor, sessionId, { register: true });
          const loop = await loopOr503(res, () => loopFor(sessionId, planActor, planCred.modelCred, undefined, planCred.modelCreds));
          if (loop === null) return;
          try {
            const card = await buildPlanCard(loop, {
              sessionId,
              actor: planActor,
              task: body.task,
              taskKind: body.taskKind === "coding" ? "coding" : "general",
              frugal: body.frugal === true,
              ...(planDeductionBudget
                ? { deductionBudget: planDeductionBudget }
                : {}),
            });
            return sendJson(res, 201, { plan: card });
          } catch (error) {
            if (error instanceof PlanProposalError) {
              return send400Issues(res, "plan-invalid", error.issues);
            }
            return sendCaughtError(res, 503, "engine-unavailable", error);
          }
        }

        const planApproveMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/plans\/([^/]+)\/approve$/,
        );
        if (method === "POST" && planApproveMatch) {
          const sessionId = decodeUriComponent(planApproveMatch[1]!);
          const planId = decodeUriComponent(planApproveMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const card = plans.get(planId);
          if (!card || card.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "plan-not-found", planId });
          }
          if (card.status !== "proposed") {
            return sendJson(res, 409, { error: "plan-consumed", planId, status: card.status });
          }
          if (rejectVersionRestricted(res, options)) return;
          if (runs.has(sessionId)) {
            return sendJson(res, 409, { error: "run-active", gate: "session", sessionId });
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          // approve 体只许 reservationUsd（预留在批准时刻绑定，
          // 校验与 runs budget 同口径；预留低于卡预估不拦截——
          // 那是用户明示的钱面决定，熔断会在执行中响亮停，回
          // 执回显两数不许静默）。
          let reservationUsd: number | undefined;
          if (body.reservationUsd !== undefined) {
            if (
              typeof body.reservationUsd !== "number" ||
              !Number.isFinite(body.reservationUsd) ||
              body.reservationUsd <= 0
            ) {
              return sendJson(res, 400, { error: "invalid-budget" });
            }
            reservationUsd = body.reservationUsd;
          }
          const runActor = sessionActorFor(actor, sessionId);
          // 停托管闸（计划批准面）：批准 run 与普通 run 同口径——
          // 托管租户须在 approve 体自带 modelCred/modelCreds
          // （计划卡不存凭据，凭据永不落盘）；无凭据 402
          // byok-required 且不消费计划卡（状态翻转在下方）。
          const planCred = parseCredBody(body);
          if (!planCred.ok) {
            return send400Issues(res, "model-cred-invalid", planCred.issues);
          }
          if (hostedRequest && !planCred.modelCred && !planCred.modelCreds) {
            return sendJson(res, 402, byokRequiredBody);
          }
          // 功能分槽凭据（2026-12-20 TG auxCreds 转发批）：计划批准
          // run 与普通 run 同契约带 auxCreds——出现即校验（任一非法
          // 整请求拒绝、先于状态翻转），缺席＝槽未配置诚实停用。
          // 只活内存，不落计划卡、不入事件。
          let planAuxCreds: AuxCreds | undefined;
          if (body.auxCreds !== undefined) {
            const verdict = validateAuxCreds(body.auxCreds);
            if (!verdict.ok) {
              return send400Issues(res, verdict.code, verdict.issues);
            }
            if (objectKeyCount(verdict.creds)) planAuxCreds = verdict.creds;
          }
          // 先同步翻状态再走 await 段：同卡并发二次 approve 在第
          // 一个 await 之前就被 plan-consumed 挡住（见设计 §2.9）。
          card.status = "approved";
          card.approver = actor.userId ?? "local";
          const loop = await loopOr503(res, () => loopFor(sessionId, runActor, planCred.modelCred, undefined, planCred.modelCreds), () => {
            card.status = "proposed";
            delete card.approver;
          });
          if (loop === null) return;
          options.log.append(
            sessionId,
            EventTypes.LoopPlanApproved,
            {
              planId,
              version: card.version,
              digest: card.digest,
              approver: card.approver,
            },
            runActor,
          );
          createdSessions.add(sessionId);
          const runId = `run-${++runSeq}`;
          const controller = newAbortController();
          const gate = new RunPauseGate();
          runControls.set(sessionId, { runId, controller, gate });
          card.runId = runId;
          card.updatedAt = Date.now();
          const snapshot: ApprovedPlanSnapshot = {
            planId: card.planId,
            version: card.version,
            digest: card.digest,
            steps: card.steps,
            estimate: card.estimate,
            ...(card.deduction ? { deduction: card.deduction } : {}),
          };
          const runPromise = loop
            .run({
              sessionId,
              actor: runActor,
              task: card.task,
              taskKind: card.taskKind,
              signal: controller.signal,
              pauseControl: gate,
              plan: snapshot,
              // 建卡档位随批准 run（消费即删暂存，不无界累积）。
              ...(() => {
                const stashed = planDeductionBudgets.get(planId);
                planDeductionBudgets.delete(planId);
                return stashed ? { deductionBudget: stashed } : {};
              })(),
              budget: {
                estimate: card.estimate,
                ...(reservationUsd !== undefined ? { reservationUsd } : {}),
                ...(card.frugal ? { frugal: true } : {}),
              },
              ...(planAuxCreds !== undefined ? { auxCreds: planAuxCreds } : {}),
            })
            .then((result) => {
              if (result) applyPlanRunOutcome(card, result.status, result.reasonCode);
            })
            .catch(() => undefined) // 终局失败已由 loop/finished 入账，不再外抛
            .finally(() => {
              runs.delete(sessionId);
              options.onRunActivityChange?.(runs.size);
              if (runControls.get(sessionId)?.runId === runId) {
                gate.dispose();
                runControls.delete(sessionId);
              }
            });
          runs.set(sessionId, runPromise);
          options.onRunActivityChange?.(runs.size);
          return sendJson(res, 202, {
            sessionId,
            runId,
            planId,
            accepted: true,
            estimate: card.estimate,
            ...(reservationUsd !== undefined ? { reservationUsd } : {}),
          });
        }

        const planRejectMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/plans\/([^/]+)\/reject$/,
        );
        if (method === "POST" && planRejectMatch) {
          const sessionId = decodeUriComponent(planRejectMatch[1]!);
          const planId = decodeUriComponent(planRejectMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const card = plans.get(planId);
          if (!card || card.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "plan-not-found", planId });
          }
          if (card.status !== "proposed") {
            return sendJson(res, 409, { error: "plan-locked", planId, status: card.status });
          }
          rejectPlanCard(card, actor);
          return sendJson(res, 200, { plan: card });
        }

        const planItemMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/plans\/([^/]+)$/);
        if ((method === "GET" || method === "PATCH") && planItemMatch) {
          const sessionId = decodeUriComponent(planItemMatch[1]!);
          const planId = decodeUriComponent(planItemMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const card = plans.get(planId);
          if (!card || card.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "plan-not-found", planId });
          }
          if (method === "GET") {
            reconcilePlanCard(card);
            return sendJson(res, 200, { plan: card });
          }
          // PATCH：整表替换 steps——与生成共用同一校验＋按新步数
          // 重估（删步必须让数字动）；批准后锁定，改卡先 reject
          // 再新提（批准绑 version＋digest，不许带批准改内容）。
          if (card.status !== "proposed") {
            return sendJson(res, 409, { error: "plan-locked", planId, status: card.status });
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const loop = await loopOr503(res, () => loopFor(sessionId, actor));
          if (loop === null) return;
          // 推演块对账（T-234 D3）：verifyTier 校验复用生成时落卡
          // 的 ceiling；编辑者明示 body.deduction 走同一校验，未
          // 明示按来源对账（derived 顺序链重算、reported 边失效
          // 整组置空）。digest 材料不含 tier/edges——改验证意图不
          // 改执行合同绑定，但 version 照常 +1、事件带新两栏。
          const patchCeiling = card.deduction?.verificationCeiling ?? null;
          const verdict = validatePlanSteps(body.steps, loop.planToolViews(), {
            verificationCeiling: patchCeiling,
          });
          if (!verdict.ok) {
            return send400Issues(res, "plan-invalid", verdict.issues);
          }
          if (body.deduction !== undefined) {
            const deductionVerdict = validatePlanDeduction(
              body.deduction,
              verdict.steps,
              patchCeiling,
            );
            if (!deductionVerdict.ok) {
              return send400Issues(res, "plan-invalid", deductionVerdict.issues);
            }
            card.deduction = deductionVerdict.deduction;
          } else {
            card.deduction = reconcilePlanDeductionAfterEdit(
              card.deduction,
              verdict.steps,
              patchCeiling,
            );
          }
          card.steps = verdict.steps;
          card.estimate = loop.estimateRunCost({
            sessionId,
            actor,
            taskKind: card.taskKind,
            frugal: card.frugal,
            task: card.task,
            planSteps: verdict.steps.length,
          });
          card.version += 1;
          card.digest = planDigest(card.task, card.steps);
          card.updatedAt = Date.now();
          options.log.append(
            sessionId,
            EventTypes.LoopPlanEdited,
            {
              planId,
              version: card.version,
              stepCount: card.steps.length,
              expectedUsd: card.estimate.expectedUsd,
              digest: card.digest,
              shape: card.deduction.shape,
              shapeSource: card.deduction.shapeSource,
              maxVerifyTier: planMaxVerifyTier(card.steps),
              edgeCount: card.deduction.edges.length,
              edgesSource: card.deduction.edgesSource,
              verificationCeiling: card.deduction.verificationCeiling,
            },
            actor,
          );
          return sendJson(res, 200, { plan: card });
        }

        // —— 盘问对齐面（T-84 第二波批四，W2-04）：复杂任务动手
        // 前逐分支盘问，问完（或跳过）生成 W2-03 计划卡交棒干跑
        // 预览。托管一律 400 interview-unavailable-hosted（盘问是
        // 本地 attended 面，要人答题；与 plan/research/budget 同
        // 先例）。判据在 loop 侧组装求值（纯函数＋可观测量，模
        // 型没有一票）；记录本体在进程内记录表（与 plans 同寿
        // 命），审计痕迹走 loop/interview-* 事件。
        const interviewCreateMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/interviews$/);
        if (method === "POST" && interviewCreateMatch) {
          const sessionId = decodeUriComponent(interviewCreateMatch[1]!);
          try {
            assertSessionId(sessionId);
          } catch {
            return sendJson(res, 400, { error: "invalid-session-id" });
          }
          if (hostedRequest) {
            return sendJson(res, 400, { error: "interview-unavailable-hosted" });
          }
          if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          if (rejectVersionRestricted(res, options)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.task !== "string" || !body.task.trim()) {
            return sendJson(res, 400, { error: "task-required" });
          }
          // 推演预算（T-234 D3）：与 runs 同一注入面/校验口径——
          // 计划卡验证档 ceiling 来源；非法响亮 400，不静默降级。
          let planDeductionBudget: DeductionBudget | undefined;
          if (body.deductionBudget !== undefined) {
            planDeductionBudget = sanitizeDeductionBudget(body.deductionBudget);
            if (!planDeductionBudget) {
              return sendJson(res, 400, { error: "invalid-deduction-budget" });
            }
          }
          // mode 是用户决定，先于一切信号：非法值在 gate 求值之
          // 前响亮拒绝（不落 gate 事件、不建记录、不静默当 auto）。
          let mode: InterviewMode = "auto";
          if (body.mode !== undefined) {
            if (body.mode !== "auto" && body.mode !== "always" && body.mode !== "never") {
              return sendJson(res, 400, { error: "interview-invalid-mode" });
            }
            mode = body.mode;
          }
          const interviewActor = sessionActorFor(actor, sessionId, { register: true });
          const loop = await loopOr503(res, () => loopFor(sessionId, interviewActor));
          if (loop === null) return;
          const verdict = loop.evaluateInterviewGateFor({
            sessionId,
            actor: interviewActor,
            task: body.task,
            taskKind: body.taskKind === "coding" ? "coding" : "general",
            frugal: body.frugal === true,
            mode,
          });
          const { needed, ...gate } = verdict;
          if (!needed) {
            return sendJson(res, 200, { needed: false, gate });
          }
          const interviewId = `interview-${++interviewSeq}`;
          try {
            const proposal = await loop.proposeInterview({
              sessionId,
              actor: interviewActor,
              task: body.task,
              interviewId,
            });
            const now = Date.now();
            const record: Interview = {
              interviewId,
              sessionId,
              task: body.task,
              taskKind: body.taskKind === "coding" ? "coding" : "general",
              frugal: body.frugal === true,
              gate,
              questions: proposal.questions,
              answers: [],
              status: "open",
              interviewCostUsd: proposal.interviewCostUsd,
              createdAt: now,
              updatedAt: now,
            };
            interviews.set(interviewId, record);
            if (planDeductionBudget) {
              interviewDeductionBudgets.set(interviewId, planDeductionBudget);
            }
            return sendJson(res, 201, { needed: true, interview: record });
          } catch (error) {
            if (error instanceof InterviewProposalError) {
              return send400Issues(res, "interview-invalid", error.issues);
            }
            return sendCaughtError(res, 503, "engine-unavailable", error);
          }
        }

        const interviewAnswersMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/interviews\/([^/]+)\/answers$/,
        );
        if (method === "POST" && interviewAnswersMatch) {
          const sessionId = decodeUriComponent(interviewAnswersMatch[1]!);
          const interviewId = decodeUriComponent(interviewAnswersMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const record = interviews.get(interviewId);
          if (!record || record.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "interview-not-found", interviewId });
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          // 读 body 后是单同步块：状态/在飞检查＋整表校验＋记录
          // 写入＋事件落账无 await 间隙（原子性依赖 Node 单线程，
          // docs §17 明写）——并发答复只会顺序覆盖，不会交错。
          if (record.status !== "open" || interviewsInFlight.has(interviewId)) {
            return sendJson(res, 409, { error: "interview-closed", interviewId, status: record.status });
          }
          const verdict = validateInterviewAnswers(record.questions, body.answers);
          if (!verdict.ok) {
            return send400Issues(res, verdict.code, verdict.issues);
          }
          record.answers = verdict.answers;
          record.updatedAt = Date.now();
          options.log.append(
            sessionId,
            EventTypes.LoopInterviewAnswered,
            {
              interviewId,
              answeredCount: verdict.answers.filter((answer) => !answer.skipped).length,
              skippedCount: verdict.answers.filter((answer) => answer.skipped).length,
              answersDigest: answersDigest(verdict.answers),
            },
            actor,
          );
          return sendJson(res, 200, { interview: record });
        }

        const interviewCompleteMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/interviews\/([^/]+)\/complete$/,
        );
        if (method === "POST" && interviewCompleteMatch) {
          const sessionId = decodeUriComponent(interviewCompleteMatch[1]!);
          const interviewId = decodeUriComponent(interviewCompleteMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const record = interviews.get(interviewId);
          if (!record || record.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "interview-not-found", interviewId });
          }
          if (record.status !== "open" || interviewsInFlight.has(interviewId)) {
            return sendJson(res, 409, { error: "interview-closed", interviewId, status: record.status });
          }
          if (!record.answers.length) {
            return sendJson(res, 400, { error: "interview-answers-required", interviewId });
          }
          // 先同步登记在飞再走 await 建卡段：并发 complete/skip/
          // answers 在第一个 await 之前就被 interview-closed 挡
          // 住，不许双建卡。建卡失败记录留 open、answers 不丢。
          interviewsInFlight.add(interviewId);
          try {
            const buildActor = sessionActorFor(actor, sessionId);
            const loop = await loopFor(sessionId, buildActor);
            const card = await buildPlanCard(loop, {
              sessionId,
              actor: buildActor,
              task: interviewBriefText({
                interviewId,
                task: record.task,
                questions: record.questions,
                answers: record.answers,
              }),
              taskKind: record.taskKind,
              frugal: record.frugal,
              ...(interviewDeductionBudgets.get(interviewId)
                ? { deductionBudget: interviewDeductionBudgets.get(interviewId)! }
                : {}),
            });
            // 交棒完成：预算已转入计划卡暂存，盘问暂存消费即删。
            interviewDeductionBudgets.delete(interviewId);
            record.status = "completed";
            record.planId = card.planId;
            record.updatedAt = Date.now();
            options.log.append(
              sessionId,
              EventTypes.LoopInterviewCompleted,
              {
                interviewId,
                planId: card.planId,
                digest: card.digest,
                answeredCount: record.answers.filter((answer) => !answer.skipped).length,
                skippedCount: record.answers.filter((answer) => answer.skipped).length,
              },
              buildActor,
            );
            return sendJson(res, 201, { interview: record, plan: card });
          } catch (error) {
            if (error instanceof PlanProposalError) {
              return send400Issues(res, "plan-invalid", error.issues);
            }
            return sendCaughtError(res, 503, "engine-unavailable", error);
          } finally {
            interviewsInFlight.delete(interviewId);
          }
        }

        const interviewSkipMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/interviews\/([^/]+)\/skip$/,
        );
        if (method === "POST" && interviewSkipMatch) {
          const sessionId = decodeUriComponent(interviewSkipMatch[1]!);
          const interviewId = decodeUriComponent(interviewSkipMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const record = interviews.get(interviewId);
          if (!record || record.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "interview-not-found", interviewId });
          }
          if (interviewsInFlight.has(interviewId)) {
            return sendJson(res, 409, { error: "interview-closed", interviewId, status: record.status });
          }
          if (record.status === "completed" || (record.status === "skipped" && record.planId)) {
            return sendJson(res, 409, { error: "interview-closed", interviewId, status: record.status });
          }
          // 先留痕后建卡（同步段）：首次 skip 翻状态＋合成全跳过
          // 答案＋落 skipped 事件，再登记在飞走 await 建卡段。
          // skipped 无 planId 不是死态：再调 skip ＝重驱建卡（同
          // 一 brief、显式动作），见设计 §2.4。
          const firstSkip = record.status === "open";
          if (firstSkip) {
            record.status = "skipped";
            record.answers = record.questions.map((question) => ({
              questionId: question.id,
              skipped: true,
            }));
            record.updatedAt = Date.now();
            options.log.append(
              sessionId,
              EventTypes.LoopInterviewSkipped,
              { interviewId, questionCount: record.questions.length },
              actor,
            );
          }
          interviewsInFlight.add(interviewId);
          try {
            const buildActor = sessionActorFor(actor, sessionId);
            const loop = await loopFor(sessionId, buildActor);
            const card = await buildPlanCard(loop, {
              sessionId,
              actor: buildActor,
              task: interviewBriefText({
                interviewId,
                task: record.task,
                questions: record.questions,
                answers: record.answers,
                wholeSkipped: true,
              }),
              taskKind: record.taskKind,
              frugal: record.frugal,
              ...(interviewDeductionBudgets.get(interviewId)
                ? { deductionBudget: interviewDeductionBudgets.get(interviewId)! }
                : {}),
            });
            interviewDeductionBudgets.delete(interviewId);
            record.planId = card.planId;
            record.updatedAt = Date.now();
            return sendJson(res, 201, { interview: record, plan: card });
          } catch (error) {
            if (error instanceof PlanProposalError) {
              return send400Issues(res, "plan-invalid", error.issues, { interview: record });
            }
            return sendJson(res, 503, {
              error: "engine-unavailable",
              message: errorMessage(error),
              interview: record,
            });
          } finally {
            interviewsInFlight.delete(interviewId);
          }
        }

        const interviewItemMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/interviews\/([^/]+)$/,
        );
        if (method === "GET" && interviewItemMatch) {
          const sessionId = decodeUriComponent(interviewItemMatch[1]!);
          const interviewId = decodeUriComponent(interviewItemMatch[2]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          const record = interviews.get(interviewId);
          if (!record || record.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "interview-not-found", interviewId });
          }
          return sendJson(res, 200, { interview: record });
        }

        // —— 提示词版本面（T-84 第二波批六，W2-06）：组装源登记
        // 表/版本链/草稿/改前测评/激活门。未注入整组 404、托管
        // actor 整组不可达（管理面口径同 skills 组）。门拒绝经
        // PromptVersionError 机器码回显（409），不静默、不假跑。
        if (pathname === "/api/prompt-versions" || pathname.startsWith("/api/prompt-versions/")) {
          const face = options.promptVersions;
          if (!face || hostedRequest) {
            return sendJson(res, 404, { error: "prompt-versions-unavailable" });
          }
          const store = face.store;
          const versionSummary = (record: PromptVersionRecord) => ({
            sourceId: record.sourceId,
            seq: record.seq,
            origin: record.origin,
            contentHash: record.contentHash,
            ...(record.label ? { label: record.label } : {}),
            createdAt: record.createdAt,
            ...(record.createdBy ? { createdBy: record.createdBy } : {}),
            eval: record.eval,
          });
          const failWith = (error: unknown) => {
            if (error instanceof PromptVersionError) {
              const status =
                error.code === "prompt-source-unknown" || error.code === "prompt-version-unknown"
                  ? 404
                  : error.code === "prompt-draft-invalid" || error.code === "prompt-source-unmanaged"
                    ? 400
                    : 409;
              return sendJson(res, status, {
                error: error.code,
                message: error.message,
                ...(error.detail ? { detail: error.detail } : {}),
              });
            }
            return sendCaughtError(res, 503, "prompt-versions-error", error);
          };
          try {
            if (method === "GET" && pathname === "/api/prompt-versions") {
              return sendJson(res, 200, {
                assemblyDigest: store.assemblyDigest(),
                sources: store.sourceSummaries().map((entry) => ({
                  id: entry.def.id,
                  title: entry.def.title,
                  wiring: entry.def.wiring,
                  managed: entry.managed,
                  position: entry.def.position,
                  assemblyKind: entry.def.assemblyKind,
                  baselineLabel: entry.def.baselineLabel,
                  slots: entry.def.slots,
                  activeSeq: entry.activeSeq,
                  versionCount: entry.versionCount,
                  activeContentHash: entry.activeContentHash,
                })),
              });
            }
            const sourceMatch = pathname.match(/^\/api\/prompt-versions\/([^/]+)$/);
            if (method === "GET" && sourceMatch) {
              const sourceId = decodeUriComponent(sourceMatch[1]!);
              const versions = store.listVersions(sourceId);
              const full = url.searchParams.get("full") === "1";
              const active = store.activeVersion(sourceId);
              const payload: Record<string, unknown> = {
                sourceId,
                activeSeq: active.seq,
                versions: versions.map((record) =>
                  full ? { ...versionSummary(record), texts: record.texts } : versionSummary(record),
                ),
              };
              const diffFromRaw = url.searchParams.get("diffFrom");
              const diffToRaw = url.searchParams.get("diffTo");
              if (diffFromRaw !== null || diffToRaw !== null) {
                const fromSeq = diffFromRaw === null ? active.seq : Number(diffFromRaw);
                const toSeq = diffToRaw === null ? active.seq : Number(diffToRaw);
                if (!Number.isInteger(fromSeq) || !Number.isInteger(toSeq)) {
                  return sendJson(res, 400, { error: "prompt-diff-invalid-seq" });
                }
                payload.diff = store.diff(sourceId, fromSeq, toSeq);
              }
              return sendJson(res, 200, payload);
            }
            const draftMatch = pathname.match(/^\/api\/prompt-versions\/([^/]+)\/drafts$/);
            if (method === "POST" && draftMatch) {
              const sourceId = decodeUriComponent(draftMatch[1]!);
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              if (!body.texts || typeof body.texts !== "object" || Array.isArray(body.texts)) {
                return sendJson(res, 400, { error: "prompt-draft-invalid", message: "texts must be an object" });
              }
              const record = store.createDraft(sourceId, body.texts as Record<string, string>, {
                ...(typeof body.label === "string" && body.label ? { label: body.label } : {}),
                createdBy: actor.userId ?? "web",
              });
              return sendJson(res, 201, { version: versionSummary(record) });
            }
            const evalMatch = pathname.match(/^\/api\/prompt-versions\/([^/]+)\/versions\/(\d+)\/eval$/);
            if (method === "POST" && evalMatch) {
              const sourceId = decodeUriComponent(evalMatch[1]!);
              const seq = Number(evalMatch[2]);
              // 端点只接受「触发真跑」：不收任何预填结果参数（设计 R-8）。
              const binding = await face.runEval(sourceId, seq);
              return sendJson(res, 200, { eval: binding });
            }
            const activateMatch = pathname.match(/^\/api\/prompt-versions\/([^/]+)\/versions\/(\d+)\/activate$/);
            if (method === "POST" && activateMatch) {
              const sourceId = decodeUriComponent(activateMatch[1]!);
              const seq = Number(activateMatch[2]);
              const record = store.activate(sourceId, seq);
              return sendJson(res, 200, { version: versionSummary(record), assemblyDigest: store.assemblyDigest() });
            }
            return sendJson(res, 404, { error: "prompt-versions-route-not-found" });
          } catch (error) {
            return failWith(error);
          }
        }

        // —— 检查点与回滚面（T-84 批二，P-马01）——
        // 分级与既有会话端点同构：验票（路由前已做）→会话 id 形状
        // →归属闸→会话在册→建 loop。回滚动作只走 loop 既有机制，
        // 审计即既有 loop/rollback 事件（零内容载荷＋信封 actor）。
        const checkpointsMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/checkpoints$/);
        if (method === "GET" && checkpointsMatch) {
          const sessionId = decodeUriComponent(checkpointsMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const loop = await loopOr503(res, () => loopFor(sessionId, actor));
          if (loop === null) return;
          return sendJson(res, 200, { checkpoints: loop.listCheckpoints(sessionId) });
        }

        const checkpointPreviewMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/checkpoints\/([^/]+)\/preview$/,
        );
        if (method === "GET" && checkpointPreviewMatch) {
          const sessionId = decodeUriComponent(checkpointPreviewMatch[1]!);
          const checkpointId = decodeUriComponent(checkpointPreviewMatch[2]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const loop = await loopOr503(res, () => loopFor(sessionId, actor));
          if (loop === null) return;
          try {
            const result = await loop.previewCheckpoint(sessionId, checkpointId);
            return sendJson(res, 200, result);
          } catch (error) {
            if ((error as { code?: string }).code === "checkpoint-not-found") {
              return sendJson(res, 404, { error: "checkpoint-not-found", sessionId, checkpointId });
            }
            throw error;
          }
        }

        const rollbackMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/rollback$/);
        if (method === "POST" && rollbackMatch) {
          const sessionId = decodeUriComponent(rollbackMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          // 在跑 run 期间回滚＝拦截（设计 §4.6 裁定）：与提交 run 的
          // 同会话串行同码同义，不排队——排队中的回滚在 run 结束后
          // 语义已变质，静默执行比拒绝更危险。等审批同样在 runs 表
          // 内，一并拦（不会出现批到一半文件被退）。
          if (runs.has(sessionId)) {
            return sendJson(res, 409, { error: "run-active", gate: "session", sessionId });
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.checkpointId !== "string" || !body.checkpointId) {
            return sendJson(res, 400, { error: "checkpoint-required" });
          }
          const checkpointId = body.checkpointId;
          const mode = body.mode ?? "both";
          if (mode !== "files" && mode !== "session" && mode !== "both") {
            return sendJson(res, 400, { error: "invalid-mode" });
          }
          const loop = await loopOr503(res, () => loopFor(sessionId, actor));
          if (loop === null) return;
          // 归属核验：检查点必须在本会话可见集内且可用——404 不区
          // 分不存在与不是你的，不泄露他人检查点的存在性。
          const view = loop
            .listCheckpoints(sessionId)
            .find((item) => item.id === checkpointId);
          if (!view || !view.available) {
            return sendJson(res, 404, { error: "checkpoint-not-found", sessionId, checkpointId });
          }
          const result = await loop.rollback(sessionId, checkpointId, mode, actor);
          return sendJson(res, 200, {
            sessionId: result.sessionId,
            checkpointId,
            mode,
            branched: result.sessionId !== sessionId,
          });
        }

        // —— 画布共编面（T-84 第二波批十二，W2-12）——
        // 分级与检查点/回滚面同构：验票（路由前已做）→会话 id 形
        // 状→归属闸→会话在册→建 loop。处置全走 loop 的画布面方
        // 法（清单/读/打开/保存），审计即 canvas/* 与带 origin 的
        // loop/checkpoint 事件（零正文载荷＋信封 actor）。
        const canvasLoop = async (sessionId: string): Promise<AgentLoop | null> => {
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return null;
          return await loopOr503(res, () => loopFor(sessionId, actor));
        };
        const canvasFail = (error: unknown): boolean => {
          if (!(error instanceof CanvasError)) return false;
          const status =
            error.code === "canvas-conflict"
              ? 409
              : error.code === "canvas-too-large"
                ? 413
                : error.code === "canvas-not-found" || error.code === "canvas-file-missing"
                  ? 404
                  : 400;
          sendJson(res, status, {
            error: error.code,
            message: error.message,
            ...(error.current ? { current: error.current } : {}),
          });
          return true;
        };

        const canvasListMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/canvas$/);
        if (method === "GET" && canvasListMatch) {
          const sessionId = decodeUriComponent(canvasListMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          return sendJson(res, 200, { documents: loop.listCanvasDocuments(sessionId) });
        }

        const canvasFileMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/canvas\/file$/);
        if (method === "GET" && canvasFileMatch) {
          const sessionId = decodeUriComponent(canvasFileMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          const path = url.searchParams.get("path") ?? "";
          try {
            return sendJson(res, 200, { file: loop.readCanvasDocument(sessionId, path) });
          } catch (error) {
            if (canvasFail(error)) return;
            throw error;
          }
        }

        const canvasOpenMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/canvas\/open$/);
        if (method === "POST" && canvasOpenMatch) {
          const sessionId = decodeUriComponent(canvasOpenMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.path !== "string" || !body.path) {
            return sendJson(res, 400, { error: "path-required" });
          }
          try {
            return sendJson(res, 200, { file: loop.openCanvasDocument(sessionId, body.path, actor) });
          } catch (error) {
            if (canvasFail(error)) return;
            throw error;
          }
        }

        if (method === "PUT" && canvasFileMatch) {
          const sessionId = decodeUriComponent(canvasFileMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          // 封存闸（W2-13）：封存会话只读——画布保存会改工作区
          // 文件，一并拦（读/打开仍许，见封存口径 protocol §26）。
          {
            const toSessionId = loop.sessionSealedTo(sessionId);
            if (toSessionId !== null) {
              return sendJson(res, 409, { error: "session-sealed", sessionId, toSessionId });
            }
          }
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.path !== "string" || !body.path || typeof body.content !== "string") {
            return sendJson(res, 400, { error: "path-and-content-required" });
          }
          if (body.baseHash !== null && typeof body.baseHash !== "string") {
            return sendJson(res, 400, { error: "base-hash-required" });
          }
          try {
            const result = await loop.saveCanvasDocument(
              sessionId,
              body.path,
              body.content,
              body.baseHash as string | null,
              actor,
            );
            return sendJson(res, 200, { saved: result });
          } catch (error) {
            if (canvasFail(error)) return;
            throw error;
          }
        }

        // —— 上下文健康度与一键交接面（T-84 第二波批十三，W2-13；
        // protocol §26）——分级与画布面同构（canvasLoop：验票在
        // 路由前、会话 id 形状、归属闸、在册、建 loop 失败 503）。
        // 健康度纯派生自事件日志（loop.contextHealth），本层不存
        // 第二状态；草稿态只经本组端点可见，不进健康面。
        const buildCarryOver = (loop: AgentLoop, sessionId: string): HandoffCarryOver => {
          const pending: HandoffPendingRef[] = derivePendingStack({
            log: options.log,
            plans: [...plans.values()],
          })
            .filter((item) => item.sessionId === sessionId)
            .map((item) => ({
              id: item.id,
              category: item.category,
              ...(item.summary ? { summary: item.summary } : {}),
              openedAt: item.openedAt,
            }));
          const slots = loop.slotSnapshotOf(sessionId);
          const health = loop.contextHealth(sessionId);
          const project = options.faces?.projects?.store.projectForSession(sessionId);
          return {
            slots,
            slotsClock: slots?.clock ?? null,
            pending,
            canvasDocs: loop.listCanvasDocuments(sessionId).map((doc) => ({
              path: doc.path,
              status: doc.deleted ? ("deleted" as const) : ("present" as const),
              updatedAt: doc.updatedAt,
            })),
            checkpoints: loop
              .listCheckpoints(sessionId)
              .map((view) => ({ checkpointId: view.id, createdAt: view.time })),
            assembly: loop.lastPromptAssembly(sessionId),
            health: {
              level: health.level,
              historyTokens: health.historyPressure.historyTokens,
              transcriptTokens: health.transcript.tokens,
            },
            project: project ? { projectId: project.id, name: project.name } : null,
          };
        };

        // —— 答复缓存管理面（T-84 第二波批十四，W2-14）：未注入
        // 整组 404；隔离在面内按本请求 actor 折算（托管只见/只清
        // 自己属主，scope=all 仅本地装配身份、托管传 all 回 403）。
        if (method === "GET" && pathname === "/api/answer-cache") {
          if (!options.answerCacheAdmin) {
            return sendJson(res, 404, { error: "answer-cache-unavailable" });
          }
          return sendJson(res, 200, options.answerCacheAdmin.statusFor(actor, hostedRequest));
        }
        if (method === "POST" && pathname === "/api/answer-cache/flush") {
          if (!options.answerCacheAdmin) {
            return sendJson(res, 404, { error: "answer-cache-unavailable" });
          }
          const body = (await readJsonBody(req).catch(() => null)) as Record<
            string,
            unknown
          > | null;
          const scope = body?.scope === "all" ? "all" : "mine";
          const flushed = options.answerCacheAdmin.flushFor(actor, hostedRequest, scope);
          if (!flushed.ok) return sendJson(res, 403, { error: flushed.code });
          return sendJson(res, 200, {
            flushed: true,
            scope,
            ...(flushed.epoch !== undefined ? { epoch: flushed.epoch } : {}),
          });
        }

        const healthMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/context-health$/);
        if (method === "GET" && healthMatch) {
          const sessionId = decodeUriComponent(healthMatch[1]!);
          // —— 无引擎只读派生路径（W2-20，protocol §33）：前置序
          // 与 canvasLoop 同序同码（id 形状 400／归属 403／在册
          // 404），但健康度本是纯日志派生——loop 建不起来（引擎
          // 不可用）时改从事件日志只读派生（同一 deriveContext-
          // Health＋同一转录折叠，阈值取组装账所记，结果带
          // derivedFrom:"log"），不再 503。其余 canvasLoop 消费
          // 方（交接／画布）真需要引擎，不在此列、逐字不动。
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          try {
            const loop = await loopFor(sessionId, actor);
            return sendJson(res, 200, { health: loop.contextHealth(sessionId) });
          } catch {
            const events = options.log.readSession(sessionId);
            const health = deriveContextHealth({
              events,
              transcript: rebuildHistoryFromEvents(events),
              threshold: assemblyThresholdOf(events),
            });
            return sendJson(res, 200, { health: { ...health, derivedFrom: "log" as const } });
          }
        }

        // 决策地图（P-马28）：会话内的拍板点时间线——纯日志派生，
        // 前置序与 context-insight 同（400/403/404），不依赖引擎。
        const decisionMapMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/decision-map$/);
        if (method === "GET" && decisionMapMatch) {
          const sessionId = decodeUriComponent(decisionMapMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const events = options.log.readSession(sessionId);
          return sendJson(res, 200, { map: deriveDecisionMap(events) });
        }

        // 上下文洞察（P-马08）：组装账逐轮的来源构成——纯日志派生，
        // 前置序与 context-health 同（400/403/404），不依赖引擎。
        const insightMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/context-insight$/);
        if (method === "GET" && insightMatch) {
          const sessionId = decodeUriComponent(insightMatch[1]!);
          if (rejectKnownSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest), listSessionIds)) return;
          const events = options.log.readSession(sessionId);
          return sendJson(res, 200, { insight: deriveContextInsight(events) });
        }

        const handoffPrepareMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/handoff\/prepare$/);
        if (method === "POST" && handoffPrepareMatch) {
          const sessionId = decodeUriComponent(handoffPrepareMatch[1]!);
          // 停托管闸（handoff 摘要面）：摘要生成跑模型，托管租户
          // 须在请求体自带凭据并以凭据 loop 生成；无凭据 402。
          const handoffBody = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
          const handoffCred = parseCredBody(handoffBody);
          if (!handoffCred.ok) {
            return send400Issues(res, "model-cred-invalid", handoffCred.issues);
          }
          if (hostedRequest && !handoffCred.modelCred && !handoffCred.modelCreds) {
            return sendJson(res, 402, byokRequiredBody);
          }
          const loop =
            handoffCred.modelCred || handoffCred.modelCreds
              ? await (async (): Promise<AgentLoop | null> => {
                  const plain = await canvasLoop(sessionId);
                  if (!plain) return null;
                  return await loopOr503(res, () => loopFor(sessionId, actor, handoffCred.modelCred, undefined, handoffCred.modelCreds));
                })()
              : await canvasLoop(sessionId);
          if (!loop) return;
          if (runs.has(sessionId)) {
            return sendJson(res, 409, { error: "run-active", gate: "session", sessionId });
          }
          const sealedToId = loop.sessionSealedTo(sessionId);
          if (sealedToId !== null) {
            return sendJson(res, 409, { error: "session-sealed", sessionId, toSessionId: sealedToId });
          }
          let rawSummary: string;
          try {
            rawSummary = await loop.generateHandoffSummary(sessionId, actor);
          } catch (error) {
            if (error instanceof HandoffSummaryError) {
              return sendJson(res, 502, {
                error: "handoff-summary-failed",
                retryable: true,
                errorKind: error.kind,
              });
            }
            throw error;
          }
          // 草稿先过遮盖闸：遮盖标记在确认面可见，用户可改——
          // 秘密不以原文进草稿表（设计 §4.5）。
          const masked = maskOutboundText(rawSummary);
          const summaryText = masked.text;
          const carryOver = buildCarryOver(loop, sessionId);
          const digest = handoffDigest(summaryText, carryOver, HANDOFF_INSTRUCTION_HASH);
          const draftId = `ho-${toStringThirtySix(Date.now(), 36)}-${toStringThirtySix(++handoffSeq, 36)}`;
          const prepared = options.log.append(
            sessionId,
            EventTypes.LoopHandoffPrepared,
            {
              draftId,
              digest,
              instructionHash: HANDOFF_INSTRUCTION_HASH,
              summaryChars: summaryText.length,
            },
            actor,
          );
          const draft: HandoffDraftRecord = {
            draftId,
            sessionId,
            createdAt: Date.now(),
            summaryText,
            carryOver,
            digest,
            instructionHash: HANDOFF_INSTRUCTION_HASH,
            watchSeq: prepared.sessionSeq,
            redactions: masked.hits,
            status: "proposed",
          };
          handoffDrafts.set(draftId, draft);
          return sendJson(res, 201, {
            draft: {
              draftId,
              sessionId,
              createdAt: draft.createdAt,
              summaryText,
              carryOver,
              digest,
              instructionHash: draft.instructionHash,
              redactions: draft.redactions,
            },
          });
        }

        const handoffCommitMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/handoff\/commit$/);
        if (method === "POST" && handoffCommitMatch) {
          const sessionId = decodeUriComponent(handoffCommitMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const draftId = typeof body.draftId === "string" ? body.draftId : "";
          const draft = handoffDrafts.get(draftId);
          if (!draft || draft.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "handoff-draft-not-found" });
          }
          if (draft.status !== "proposed") {
            return sendJson(res, 409, { error: "handoff-draft-gone", status: draft.status });
          }
          // 同步段内先占位 committing：本处理器在 loopFor 处有
          // await 间隙，同草稿/同会话的并发 commit 与 discard
          // 都会在此撞上非 proposed 而被拒（收尾复核竞态硬化）。
          draft.status = "committing";
          if (runs.has(sessionId)) {
            draft.status = "proposed";
            return sendJson(res, 409, { error: "run-active", sessionId });
          }
          // 新鲜度闸：草稿之后会话又跑过（任何入口）＝叙事摘要
          // 已过期，响亮拒绝、不搬旧账（设计 §4.5.1b）。
          const advanced = options.log
            .readSession(sessionId)
            .filter(
              (event) =>
                event.sessionSeq > draft.watchSeq &&
                (event.type === EventTypes.LoopMessage || event.type === EventTypes.LoopCondensed),
            );
          if (advanced.length > 0) {
            draft.status = "proposed";
            return sendJson(res, 409, { error: "handoff-stale", advancedEvents: advanced.length });
          }
          const finalText =
            typeof body.summaryText === "string" ? body.summaryText : draft.summaryText;
          // 遮盖闸：最终文本必须是遮盖干净的——出现新遮盖即回
          // 遮盖版让用户看过再确认（以 maskedText 重发 commit 即
          // 确认；遮盖幂等，恒一轮收敛）。秘密不静默带走、确认
          // 文本与落账文本不许不一致。
          const masked = maskOutboundText(finalText);
          if (masked.text !== finalText) {
            draft.status = "proposed";
            return sendJson(res, 409, {
              error: "handoff-redaction-review",
              maskedText: masked.text,
              hits: masked.hits,
            });
          }
          // 随行以 commit 时点现取（待批/槽位/清单都是此刻的真
          // 状态），与草稿对账出 delta——不拿 prepare 的旧清单
          // 冒充现行（设计 §4.5.3/5）。
          const carryNow = buildCarryOver(loop, sessionId);
          const delta = pendingDelta(draft.carryOver.pending, carryNow.pending);
          const edited = finalText !== draft.summaryText;
          const finalDigest = handoffDigest(finalText, carryNow, draft.instructionHash);
          let newSessionId = `${sessionId}-ho-${draftId.slice(3)}`;
          {
            const known = new Set(listSessionIds());
            let suffix = 2;
            let candidate = newSessionId;
            while (known.has(candidate)) {
              candidate = `${newSessionId}-${suffix++}`;
            }
            newSessionId = candidate;
          }
          try {
            assertSessionId(newSessionId);
          } catch {
            draft.status = "proposed";
            return sendJson(res, 400, { error: "invalid-session-id" });
          }
          const newLoop = await loopOr503(res, () => loopFor(newSessionId, actor), () => { draft.status = "proposed"; });
          if (newLoop === null) return;
          // await 间隙复检：期间起了新 run 或会话已被另一笔
          // commit 封存，本笔让路（草稿各自处置：可重试/已作废）。
          if (runs.has(sessionId)) {
            draft.status = "proposed";
            return sendJson(res, 409, { error: "run-active", sessionId });
          }
          if (sealedTo(options.log.readSession(sessionId)) !== null) {
            draft.status = "superseded";
            return sendJson(res, 409, { error: "session-sealed", sessionId });
          }
          createdSessions.add(newSessionId);
          if (actor.userId) sessionOwners.set(newSessionId, actor.userId);
          const newBot = sessionBots.get(sessionId) ?? botOf(sessionId);
          if (newBot) sessionBots.set(newSessionId, newBot);
          options.bridge.ensureSession(newSessionId);
          if (carryNow.slots) newLoop.restoreSlots(newSessionId, carryNow.slots);
          if (carryNow.project && options.faces?.projects) {
            options.faces.projects.store.assignSession(carryNow.project.projectId, newSessionId);
          }
          newLoop.seedHandoffSession({
            newSessionId,
            fromSessionId: sessionId,
            draftId,
            digest: finalDigest,
            brief: renderHandoffBrief({ summaryText: finalText, carryOver: carryNow }),
            actor,
          });
          options.log.append(
            sessionId,
            EventTypes.LoopHandoff,
            {
              toSessionId: newSessionId,
              draftId,
              digest: finalDigest,
              edited,
              instructionHash: draft.instructionHash,
              pendingCount: carryNow.pending.length,
              pendingDelta: delta,
              slotsCarried: slotSnapshotSize(carryNow.slots),
              canvasCount: carryNow.canvasDocs.length,
            },
            actor,
          );
          draft.status = "committed";
          for (const other of handoffDrafts.values()) {
            if (other.sessionId === sessionId && other.status === "proposed") {
              other.status = "superseded";
            }
          }
          return sendJson(res, 201, {
            newSessionId,
            pendingDelta: delta,
            edited,
            digest: finalDigest,
          });
        }

        const handoffDiscardMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/handoff\/discard$/);
        if (method === "POST" && handoffDiscardMatch) {
          const sessionId = decodeUriComponent(handoffDiscardMatch[1]!);
          const loop = await canvasLoop(sessionId);
          if (!loop) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const draftId = typeof body.draftId === "string" ? body.draftId : "";
          const draft = handoffDrafts.get(draftId);
          if (!draft || draft.sessionId !== sessionId) {
            return sendJson(res, 404, { error: "handoff-draft-not-found" });
          }
          if (draft.status !== "proposed") {
            return sendJson(res, 409, { error: "handoff-draft-gone", status: draft.status });
          }
          if (runs.has(sessionId)) {
            return sendJson(res, 409, { error: "run-active", gate: "session", sessionId });
          }
          draft.status = "discarded";
          options.log.append(
            sessionId,
            EventTypes.LoopHandoffDiscarded,
            { draftId },
            actor,
          );
          return sendJson(res, 200, { ok: true });
        }

        const eventsMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/events$/);
        if (method === "GET" && eventsMatch) {
          const sessionId = decodeUriComponent(eventsMatch[1]!);
          if (rejectSessionGate(res, sessionId, () => sessionAccessAllowed(sessionId, actor, hostedRequest))) return;
          return handleSse(req, res, sessionId);
        }

        const stateMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/state$/);
        if (method === "GET" && stateMatch) {
          const sessionId = decodeUriComponent(stateMatch[1]!);
          if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          // N3：未知会话不物化空壳——先查在册清单，不在册 404。
          if (rejectUnknownSession(res, sessionId, listSessionIds)) return;
          const state48 = options.bridge.state(sessionId) as unknown as Record<string, unknown>;
          const admitting48 = admittingInfo48.get(sessionId);
          const sess48 = (state48.session ?? {}) as Record<string, unknown>;
          if (admitting48 && (sess48.status === "idle" || sess48.status === "finished")) {
            /* loopcont48 admitting projection: never idle/old-finished
               while assembly is in flight. compatStatus running keeps
               old shells waiting instead of settling an empty/old bubble. */
            return sendJson(res, 200, { state: { ...state48, session: { ...sess48,
              status: "admitting", compatStatus: "running",
              admitting: { runId: admitting48.runId, phase: admitting48.phase,
                startedAt: admitting48.startedAt,
                elapsedMs: Math.max(0, Date.now() - admitting48.startedAt), pollAfterMs: 1000 },
            } } });
          }
          return sendJson(res, 200, { state: state48 });
        }
        // 全链账面（互派一期 M3）：按根链逐跳回账面（每跳的目
        // 标/状态/实耗/模型），站点结算据此结全链。归属闸与
        // /state 同口径；无链（该会话从未委派或装配未注入账面
        // 面）如实 404 chain-not-found，不编造空链。
        const chainUsageMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/chain-usage$/);
        if (method === "GET" && chainUsageMatch) {
          const sessionId = decodeUriComponent(chainUsageMatch[1]!);
          if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const view = options.chainUsageOf?.(sessionId);
          if (!view) {
            return sendJson(res, 404, { error: "chain-not-found", sessionId });
          }
          return sendJson(res, 200, view);
        }
        if (method === "POST" && stateMatch) {
          const sessionId = decodeUriComponent(stateMatch[1]!);
          if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          if (rejectUnknownSession(res, sessionId, listSessionIds)) return;
          const body = await readJsonBody(req);
          const verdict = validateStateWriteRequest(body, isPatchArray);
          if (!verdict.ok) {
            return send400Issues(res, "invalid-state-write", verdict.issues);
          }
          const patch = verdict.request.patch;
          const reject = (reason: string, path: string): void => {
            // 拒绝也入账（审计）＋经桥广播 state.rejected 与权威快照供回滚。
            options.log.append(
              sessionId,
              EventTypes.ProtocolStateWrite,
              { accepted: false, patch, reason, path },
              actor,
            );
            sendJson(res, 409, { error: "state-write-rejected", reason, path });
          };
          const check = checkClientPatch(patch);
          if (!check.ok) return reject(check.reason, check.path);
          try {
            // 先在权威状态副本上试算：应用不干净（路径不存在等）同样拒绝。
            applyPatch(deepClone(options.bridge.state(sessionId)), patch);
          } catch (error) {
            if (error instanceof PatchError) return reject(error.message, error.path);
            throw error;
          }
          options.log.append(
            sessionId,
            EventTypes.ProtocolStateWrite,
            {
              accepted: true,
              patch,
              ...(verdict.request.baseSeq !== undefined
                ? { baseSeq: verdict.request.baseSeq }
                : {}),
            },
            actor,
          );
          return sendJson(res, 200, { accepted: true });
        }

        // —— 成本台（T-84 第二波批十七，W2-17）：跨会话成本聚合，
        // 原料只有各会话事件日志里的 finished 同账块（与 W2-02 预
        // 估账同表）。纯读面：托管只聚合自己可见的会话（与
        // /api/runs 同口径）；复核调用的花费在 run 外、不入此账
        // （与 planningCostUsd 先例一致，note 明示）。
        if (method === "GET" && pathname === "/api/cost-ledger") {
          const perSession: (readonly import("../kernel/events.js").SessionEvent[])[] = [];
          let sessions = 0;
          for (const sessionId of listSessionIds()) {
            if (SYSTEM_SESSION_IDS.has(sessionId)) continue;
            if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) continue;
            perSession.push(options.log.readSessionFromIndex(sessionId));
            sessions++;
          }
          return sendJson(res, 200, {
            sessions,
            ledger: foldCostLedger(perSession),
            note: "run-external model calls (planning, heterogeneous review) are not part of any run's ledger and are excluded here",
          });
        }

        // —— 出网足迹（T-84 第二波批二十六，W2-26）：跨会话聚合
        // 真实出网通道日志（net/egress 仪器化账＋插件三类既有账＋
        // W2-10 遮盖账），纯派生不落第二本账。足迹是部署级信息
        // （连了哪些供应商即部署拓扑），托管一律 404（与评测台
        // 同纪律，不漏存在性）；本地 owner 全量。
        if (method === "GET" && pathname === "/api/egress-footprint") {
          if (hostedRequest) {
            return sendJson(res, 404, { error: "egress-footprint-unavailable" });
          }
          const events = [
            ...options.log.queryAudit({ type: EventTypes.NetEgress }),
            ...options.log.queryAudit({ type: EventTypes.PluginEgress }),
            ...options.log.queryAudit({ type: EventTypes.PluginEventDelivered }),
            ...options.log.queryAudit({ type: EventTypes.PluginPermissionDenied }),
            ...options.log.queryAudit({ type: EventTypes.ToolOutboundMasked }),
          ];
          return sendJson(res, 200, {
            footprint: summarizeEgress(events),
            derivedFrom: "log",
          });
        }

        // —— 评测台（T-84 第二波批十七，W2-17）：只读聚合提示词版
        // 本的 eval 绑定与 EvalStore results——分数全是落盘原值，
        // 本面不重算、不绑账、不激活。面未注入或托管一律 404
        // （与提示词版本面同组纪律）。
        if (method === "GET" && pathname === "/api/eval-ledger") {
          const face = options.evalLedger;
          if (!face || hostedRequest) {
            return sendJson(res, 404, { error: "eval-ledger-unavailable" });
          }
          const sources = face.store
            .sourceSummaries()
            .filter((entry) => entry.managed)
            .map((entry) => {
            const records = face.store.listVersions(entry.def.id);
            return {
              sourceId: entry.def.id,
              activeSeq: entry.activeSeq,
              versions: records.map((record) => ({
                seq: record.seq,
                origin: record.origin,
                eval: record.eval,
              })),
            };
          });
          const suites = face.evals.suiteIds().map((suiteId) => {
            const results = face.evals.listResults(suiteId);
            const latest = results[results.length - 1];
            return {
              suiteId,
              runs: results.length,
              ...(latest
                ? {
                    latest: {
                      runId: latest.runId,
                      suiteVersion: latest.suiteVersion,
                      score: latest.score,
                      passedCount: latest.passed,
                      total: latest.total,
                      startedAt: latest.startedAt,
                    },
                  }
                : {}),
              history: results.slice(-5).map((result) => ({
                runId: result.runId,
                score: result.score,
                passedCount: result.passed,
                total: result.total,
                startedAt: result.startedAt,
              })),
            };
          });
          return sendJson(res, 200, { sources, suites });
        }

        // —— 晨间简报面（T-84 第二波批十九，W2-19）：只读汇总＋
        // 手动生成。未注入整组 404；botId 分域与记忆面同口径
        // （托管显式 botId 与票据不一致 403、托管无票据 bot 不
        // 回落装配缺省、本地取值序同记忆面）。手动 generate 的
        // 幂等/开关/送达口径全在 BriefingService，本面只映射
        // 结果码。
        if (pathname === "/api/briefing" || pathname.startsWith("/api/briefing/")) {
          if (!briefingService || !options.briefing) {
            return sendJson(res, 404, { error: "not-found", path: pathname });
          }
          const postBody =
            method === "POST"
              ? ((await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>)
              : undefined;
          const requestedBotId =
            url.searchParams.get("botId") ??
            (typeof postBody?.botId === "string" ? postBody.botId : undefined);
          if (hostedRequest && requestedBotId !== undefined && requestedBotId !== actor.botId) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const botId = hostedRequest
            ? actor.botId
            : (requestedBotId ?? options.memory?.defaultBotId ?? actor.botId ?? "web");
          if (!botId) return sendJson(res, 404, { error: "not-found", path: pathname });
          const profile = options.briefing.profileOf(botId);
          if (method === "GET" && pathname === "/api/briefing/today") {
            if (!profile) return sendJson(res, 404, { error: "bot-unknown" });
            const now = (options.briefing.now ?? Date.now)();
            const localDate = localDateString(now);
            return sendJson(res, 200, {
              botId,
              localDate,
              enabled: briefingEnabledFor(profile),
              timeMin: briefingTimeMinFor(profile),
              briefing: briefingService.recordForDate(botId, localDate) ?? null,
            });
          }
          if (method === "GET" && pathname === "/api/briefing/list") {
            if (!profile) return sendJson(res, 404, { error: "bot-unknown" });
            const limitRaw = Number(url.searchParams.get("limit") ?? "30");
            const limit = Number.isFinite(limitRaw) ? clampOneCap(30, Math.floor(limitRaw)) : 30;
            return sendJson(res, 200, {
              botId,
              items: briefingService.listRecords(botId, limit).map((record) => ({
                id: record.id,
                localDate: record.localDate,
                generatedAt: record.generatedAt,
                trigger: record.trigger,
                status: record.status,
                delivery: record.delivery,
              })),
            });
          }
          if (method === "POST" && pathname === "/api/briefing/generate") {
            const result = briefingService.generate(botId, "manual", {
              ...(typeof postBody?.lang === "string" ? { lang: postBody.lang } : {}),
            });
            if (!result.ok) {
              const status =
                result.code === "bot-unknown" ? 404 : result.code === "briefing-disabled" ? 409 : 500;
              return sendJson(res, status, { error: result.code });
            }
            return sendJson(res, 200, {
              botId,
              deduped: !result.generated,
              briefing: result.record,
            });
          }
          return sendJson(res, 404, { error: "not-found", path: pathname });
        }

        // 跨会话 run 聚合（T-84 批四，执行舱）：一页看全所有会话的
        // 当前 run——只回有过 run 的会话（idle 不入列），在飞
        // （running/pausing/paused/waiting）按 startedAt 升序在前、
        // 终局按最近事件降序。只读聚合，控制仍走单会话端点。
        // 托管请求只见自己的会话（与 /api/interrupts 同口径）。
        if (method === "GET" && pathname === "/api/runs") {
          const ACTIVE_ORDER: Record<string, number> = {
            running: 0,
            pausing: 0,
            paused: 0,
            waiting: 0,
          };
          const snapshots: RunSnapshotView[] = [];
          for (const sessionId of listSessionIds()) {
            if (SYSTEM_SESSION_IDS.has(sessionId)) continue;
            if (!sessionAccessAllowed(sessionId, actor, hostedRequest)) continue;
            const snapshot = runSnapshotFor(sessionId);
            if (snapshot.status === "idle") continue;
            snapshots.push(snapshot);
          }
          snapshots.sort((a, b) => {
            const aActive = ACTIVE_ORDER[a.status] !== undefined;
            const bActive = ACTIVE_ORDER[b.status] !== undefined;
            if (aActive && bActive) return (a.startedAt ?? 0) - (b.startedAt ?? 0);
            if (aActive) return -1;
            if (bActive) return 1;
            return (b.lastEvent?.at ?? 0) - (a.lastEvent?.at ?? 0);
          });
          return sendJson(res, 200, {
            runs: snapshots,
            active: snapshots.filter((s) => ACTIVE_ORDER[s.status] !== undefined).length,
          });
        }

        // 跨会话待审批聚合（T-32 G-1）：审批收件箱要一页看全，不必
        // 逐会话拉 state。只读聚合——裁决仍走既有 resume 通道；每项
        // 带 sessionId 回指来源，按 openedAt 升序（最老的等得最久，
        // 排最前）。status 缺省 pending；resolved 只回已裁决；all 全回。
        // Phase 2 durable: unknown-outcome manual queue. Actions
        // that were executing when the process died turn unknown at
        // recovery and are NEVER auto-rerun; this read face lists
        // them for human disposition. Hosted actors only see their
        // own sessions; projection carries no args/digests.
        if (method === "GET" && pathname === "/api/action-ledger/unknown") {
          if (!options.actionLedger) {
            return sendJson(res, 404, { error: "action-ledger-unavailable" });
          }
          const items = options.actionLedger.manualQueue()
            .filter((r) => sessionAccessAllowed(r.sessionId, actor, hostedRequest))
            .slice(0, 100)
            .map((r) => ({
              actionId: r.actionId,
              sessionId: r.sessionId,
              tool: r.tool,
              source: r.source,
              state: r.state,
              intentAt: r.intentAt,
              ...(r.outcomeAt !== undefined ? { outcomeAt: r.outcomeAt } : {}),
              supportsProbe: r.supportsProbe,
              reason: typeof r.outcomeDetail?.reason === "string" ? r.outcomeDetail.reason : "unknown",
            }));
          return sendJson(res, 200, { unknown: items, count: items.length });
        }

        if (method === "GET" && pathname === "/api/interrupts") {
          const filter = url.searchParams.get("status") ?? "pending";
          if (filter !== "pending" && filter !== "resolved" && filter !== "all") {
            return sendJson(res, 400, { error: "invalid-status-filter" });
          }
          // 队列语义补件（T-84 批二，规格稿 §4）：条目带已等时长/
          // 剩余时长/效果/爆炸半径档/值守模式——队列是审批的唯一
          // 事实源，呈现面从这里读、不自带副本。排序维持 openedAt
          // 升序（高档不插队、只加强提醒，防队列饥饿）。
          const queueNow = Date.now();
          const collected: ({ sessionId: string } & InterruptStateView & {
            ageMs: number;
            remainingMs: number;
            effect?: ApprovalEffect;
            blastRadiusTier: "low" | "medium" | "high";
            assigneeMode: "attended";
            attribution?: InterruptAttributionView;
          })[] = [];
          for (const sessionId of listSessionIds()) {
            // 托管请求只聚合自己的会话（批三十：列表过滤只是呈现
            // 层，正闸在 resume 入口的归属校验）。委派子 run 会话
            // 按链根归属判（interruptSessionAllowed，M2）。
            if (!interruptSessionAllowed(sessionId, actor, hostedRequest)) continue;
            const state = options.bridge.state(sessionId);
            for (const view of objectValues(state.interrupts)) {
              if (filter === "pending" && view.status !== "pending") continue;
              if (filter === "resolved" && view.status !== "resolved") continue;
              const effect =
                view.detail && typeof view.detail === "object"
                  ? (view.detail as { effect?: ApprovalEffect }).effect
                  : undefined;
              // 链归属块（互派一期 M2）：子 run 会话的卡由装配按委
              // 派记录组装归属（谁派给谁/为哪条任务/第几跳），呈
              // 现面据此标注——不靠模型转述；非子 run 会话无此块、
              // 形状逐字不变。
              const attribution = options.interruptAttribution?.(sessionId);
              collected.push({
                sessionId,
                ...view,
                ageMs: Math.max(0, queueNow - view.openedAt),
                remainingMs: Math.max(0, view.deadline - queueNow),
                ...(effect !== undefined ? { effect } : {}),
                ...(attribution !== undefined ? { attribution } : {}),
                blastRadiusTier: blastRadiusTier(effect),
                assigneeMode: "attended",
              });
            }
          }
          // Array.sort 在现代引擎上稳定：同 openedAt 保持会话序。
          collected.sort((a, b) => a.openedAt - b.openedAt);
          return sendJson(res, 200, { interrupts: collected });
        }

        const resumeMatch = pathname.match(/^\/api\/interrupts\/([^/]+)\/resume$/);
        if (method === "POST" && resumeMatch) {
          const id = decodeUriComponent(resumeMatch[1]!);
          const body = await readJsonBody(req);
          const verdict = validateResumeRequest(body);
          if (!verdict.ok) {
            return send400Issues(res, "invalid-resume", verdict.issues);
          }
          // 归属正闸（批三十，设计 §五.3）：resume 落框架侧校验——
          // 知道 interrupt id 不等于有权裁决；所属会话不归本请求
          // actor 时 403，与网关是否过滤列表无关。
          const interruptSession = options.hub.sessionOf(id);
          if (
            interruptSession &&
            !interruptSessionAllowed(interruptSession, actor, hostedRequest)
          ) {
            return sendJson(res, 403, { error: "interrupt-forbidden" });
          }
          try {
            // 审批者身份服务端注入（T-84 批二，规格稿 §3.2）：请求
            // 体自报的 approver 一律不作数——以装配身份覆写后才交
            // hub 落账；自报值与注入值不一致时另入一条身份注记，
            // 「有人冒名批过」这件事本身必须可审计。
            const claimed = verdict.request.approver;
            if (claimed !== undefined && claimed !== approverIdentity) {
              const sessionId = options.hub.sessionOf(id);
              if (sessionId) {
                options.log.append(
                  sessionId,
                  EventTypes.ApprovalIdentityNote,
                  { interruptId: id, claimedApprover: claimed, injectedApprover: approverIdentity },
                  actor,
                );
              }
            }
            const resolution = options.hub.resume(id, {
              ...verdict.request,
              approver: approverIdentity,
            });
            return sendJson(res, 200, { resolution });
          } catch (error) {
            if (error instanceof InterruptError) {
              const status = error.code === "invalid-resolution" ? 400 : error.code === "unknown-interrupt" ? 404 : 409; /* loopcont34 */
              return sendJson(res, status, { error: error.code, message: error.message });
            }
            throw error;
          }
        }

        /* —— MCP 授权链接一次性揭示（2026-12-14 授权卡接线）：
         * 授权卡 detail 只带 host/消息/有效期；完整 presentUrl
         * （含一次性 state）只活在内存保险库里，本路由按 actor
         * 归属校验后一次性揭示并烧毁。错归属与不存在同答 404
         * （不泄露存在性），过期 410。响应 no-store；URL 永不
         * 入日志/事件（本段不写任何账）。 */
        const mcpAuthRevealMatch = pathname.match(/^\/api\/mcp-auth\/([^/]+)\/reveal$/);
        if (method === "POST" && mcpAuthRevealMatch) {
          try {
            const url = elicitationPresentVault.reveal(
              decodeUriComponent(mcpAuthRevealMatch[1]!),
              actor,
            );
            res.setHeader("cache-control", "no-store");
            return sendJson(res, 200, { url });
          } catch (error) {
            if (error instanceof McpTaskError) {
              const status = error.code === "elicitation-expired" ? 410 : 404;
              return sendJson(res, status, { error: error.code });
            }
            throw error;
          }
        }

        /* —— 统一待批堆（T-84 第二波批七，W2-07）：跨会话全量
         * 「等人拍板」一页看全——中断（全 kind）＋待批计划卡＋
         * 待确认报价，纯派生自日志＋卡表（pending-stack.ts），
         * 本面不持有任何裁决状态。归属过滤与 /api/interrupts 同
         * 口径（共用 sessionAccessAllowed）；托管请求只剔除报价
         * 一类（budget 面托管仍不可达，不呈现不可处置的项）；
         * 计划卡已随 M-07 对托管开口（自家会话可建可批），照常
         * 呈现。 */
        const visiblePendingStack = (): PendingStackItem[] => {
          // 清单变更对账触发点之一（W2-20）：读待批堆／顺序裁决
          // 前先对账——detached 恢复票据被裁决后无 promise 唤醒，
          // 靠此读路径把已批变更及时应用（见 exposure-changes.ts）。
          exposureChanges?.reconcile();
          const all = derivePendingStack({ log: options.log, plans: [...plans.values()] });
          return all.filter(
            (item) =>
              interruptSessionAllowed(item.sessionId, actor, hostedRequest) &&
              !(hostedRequest && item.category === "budget-quote"),
          );
        };
        if (method === "GET" && pathname === "/api/pending-approvals") {
          return sendJson(res, 200, {
            generatedAt: Date.now(),
            ...presentPendingStack(visiblePendingStack()),
          });
        }

        /* —— 顺序裁决（一句批，W2-07 设计 §四）：逐项标定才处
         * 理、逐项独立落定。中断项走 hub.resume（approver 服务
         * 端注入，与单件 resume 同口径同源）；计划 reject 走
         * rejectPlanCard 共用段。高风险批准与类别不可批量项逐
         * 项回 held（带 decide 指路）不报错整批；未知 id 与越界
         * 会话统一 skipped（不泄露存在性）；一件失败不连坐。 */
        if (method === "POST" && pathname === "/api/pending-approvals/decide-sequence") {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (!Array.isArray(body.items) || body.items.length === 0) {
            return sendJson(res, 400, { error: "items-required" });
          }
          if (body.items.length > 100) {
            return sendJson(res, 400, { error: "items-too-many" });
          }
          const stackById = newMap(visiblePendingStack().map((item) => [item.id, item]));
          const seen = new Set<string>();
          const results: {
            id: string;
            status: "approved" | "rejected" | "held" | "failed" | "skipped";
            code?: string;
            decide?: PendingStackItem["decide"];
          }[] = [];
          for (const raw of body.items as unknown[]) {
            const record =
              raw && typeof raw === "object" && !Array.isArray(raw)
                ? (raw as Record<string, unknown>)
                : {};
            const id = typeof record.id === "string" ? record.id : "";
            const decision = record.decision;
            if (!id || seen.has(id)) {
              results.push({ id, status: "skipped", code: "duplicate" });
              continue;
            }
            seen.add(id);
            const item = stackById.get(id);
            if (!item) {
              results.push({ id, status: "skipped", code: "not-found-or-forbidden" });
              continue;
            }
            if (decision !== "approve" && decision !== "reject") {
              results.push({ id, status: "held", code: "route-required", decide: item.decide });
              continue;
            }
            if (!item.batchable || !item.batchDecisions?.includes(decision)) {
              const code =
                (item.category === "tool-approval" || item.category === "scope-approval") &&
                item.blastRadiusTier === "high" &&
                decision === "approve"
                  ? "high-risk-individual-only"
                  : "route-required";
              results.push({ id, status: "held", code, decide: item.decide });
              continue;
            }
            if (item.decide.kind === "interrupt") {
              try {
                options.hub.resume(item.decide.interruptId, {
                  decision,
                  approver: approverIdentity,
                });
                results.push({ id, status: decision === "approve" ? "approved" : "rejected" });
              } catch (error) {
                if (error instanceof InterruptError) {
                  results.push({ id, status: "failed", code: error.code });
                  continue;
                }
                throw error;
              }
            } else if (item.decide.kind === "plan") {
              const card = plans.get(item.decide.planId);
              if (!card || card.sessionId !== item.sessionId || card.status !== "proposed") {
                results.push({ id, status: "skipped", code: "not-found-or-forbidden" });
                continue;
              }
              rejectPlanCard(card, actor);
              results.push({ id, status: "rejected" });
            } else {
              results.push({ id, status: "held", code: "route-required", decide: item.decide });
            }
          }
          return sendJson(res, 200, { items: results, stoppedEarly: false });
        }

        /* —— T-84 批三 审批推送面：订阅管理（触发在事件日志侧，
         * 见 push.ts 的 ApprovalPushNotifier；本面只管名册） —— */
        if (pathname === "/api/push" || pathname.startsWith("/api/push/")) {
          if (!options.push) return sendJson(res, 404, { error: "not-found", path: pathname });
          const face = options.push;
          if (method === "GET" && pathname === "/api/push") {
            return sendJson(res, 200, {
              publicKey: face.publicKey,
              subscriptions: face.list(actor),
              stats: face.stats(),
            });
          }
          if (method === "POST" && pathname === "/api/push/subscriptions") {
            const body = (await readJsonBody(req)) as Record<string, unknown>;
            try {
              const result = face.subscribe(actor, {
                endpoint: body.endpoint,
                keys: body.keys,
                ...(typeof body.lang === "string" ? { lang: body.lang } : {}),
              });
              return sendJson(res, result.created ? 201 : 200, {
                id: result.id,
                createdAt: result.createdAt,
              });
            } catch (error) {
              if (error instanceof PushValidationError) {
                return sendJson(res, 400, { error: error.code, message: error.message });
              }
              throw error;
            }
          }
          const unsubMatch = pathname.match(/^\/api\/push\/subscriptions\/([^/]+)$/);
          if (method === "DELETE" && unsubMatch) {
            const removed = face.unsubscribe(actor, decodeUriComponent(unsubMatch[1]!));
            if (!removed) return sendJson(res, 404, { error: "subscription-not-found" });
            return sendJson(res, 200, { removed: true });
          }
          return sendJson(res, 404, { error: "not-found", path: pathname });
        }

        if (method === "GET" && pathname === "/api/catalog") {
          return sendJson(res, 200, { components: options.catalog.list() });
        }

        /* —— 批 7 插件面 —— */

        if (pathname === "/api/plugins" || pathname.startsWith("/api/plugins/")) {
          if (!options.plugins) return sendJson(res, 404, { error: "not-found", path: pathname });
          // 托管分级（批四十三，G-05 同型面）：插件面是装配管理面
          // （安装/授权/启停/更新裁决/卸载——含装入外部代码），不属
          // 于任何既有托管链路，托管 actor 整组 404，与 faces 分级
          // 同口径。本地 actor 不受影响。
          // 窄口（批 A，2026-11-22）：hostedActions 在场时托管票仅
          // 放行四动作——POST /api/plugins/install（body
          // {pluginId, entitlement?: {exp, sig}}）、DELETE
          // /api/plugins/:id、POST /api/plugins/:id/disable|enable；
          // 归属与策略复核在 handler 内（plugins/hosted-actions.ts），
          // 其余路径与未装配时一样整组 404。
          if (hostedRequest) {
            const hostedActions = options.plugins.hostedActions;
            if (hostedActions) {
              try {
                if (method === "POST" && pathname === "/api/plugins/install") {
                  const body = (await readJsonBody(req)) as Record<string, unknown>;
                  const pluginId = typeof body.pluginId === "string" ? body.pluginId : "";
                  if (!pluginId) {
                    return sendJson(res, 400, { error: "plugin-id-required" });
                  }
                  const assertion = body.entitlement as
                    | { exp: number; sig: string }
                    | undefined;
                  const result = await hostedActions.install(
                    actor,
                    pluginId,
                    assertion ? { assertion } : {},
                  );
                  return sendJson(res, 200, { ok: true, ...result });
                }
                const hostedMatch = pathname.match(
                  /^\/api\/plugins\/([^/]+)(?:\/(disable|enable))?$/,
                );
                if (hostedMatch) {
                  const id = decodeUriComponent(hostedMatch[1]!);
                  const action = hostedMatch[2];
                  if (method === "DELETE" && !action) {
                    const result = await hostedActions.uninstall(actor, id);
                    return sendJson(res, 200, { ok: true, ...result });
                  }
                  if (method === "POST" && action === "disable") {
                    const result = await hostedActions.disable(actor, id);
                    return sendJson(res, 200, { ok: true, ...result });
                  }
                  if (method === "POST" && action === "enable") {
                    const result = await hostedActions.enable(actor, id);
                    return sendJson(res, 200, { ok: true, ...result });
                  }
                }
              } catch (error) {
                if (error instanceof PluginError) {
                  const status =
                    error.code === "plugin-not-found" || error.code === "plugin-not-in-catalog"
                      ? 404
                      : error.code === "plugin-foreign"
                        ? 403
                        : 422;
                  return sendJson(res, status, { error: error.code, message: error.message });
                }
                throw error;
              }
            }
            return sendJson(res, 404, { error: "not-found", path: pathname });
          }
          const face = options.plugins.host;
          try {
            if (method === "GET" && pathname === "/api/plugins") {
              return sendJson(res, 200, { plugins: face.list().map(pluginView) });
            }
            if (method === "POST" && pathname === "/api/plugins/install") {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              const outcome =
                typeof body.url === "string"
                  ? await face.installFromLink(body.url)
                  : typeof body.path === "string"
                    ? face.installFromLocal(body.path)
                    : body.bundle !== undefined
                      ? face.install(body.bundle, { kind: "local", path: "(inline)" })
                      : undefined;
              if (!outcome) {
                return sendJson(res, 400, {
                  error: "install-source-required",
                  message: "provide one of: url, path, bundle",
                });
              }
              if (!outcome.ok) {
                return sendJson(res, 422, {
                  error: outcome.code,
                  message: outcome.message,
                  ...(outcome.issues ? { issues: outcome.issues } : {}),
                });
              }
              return sendJson(res, 200, {
                plugin: pluginView(outcome.record),
                ...(outcome.staged ? { staged: outcome.staged } : {}),
                // 批十一钉源 warnings（第十二批呈现）：钉被丢弃/移动等
                // 必须让装的人看见——此前在 HTTP 面被丢弃。
                ...(outcome.warnings?.length ? { warnings: outcome.warnings } : {}),
              });
            }
            const pluginMatch = pathname.match(
              /^\/api\/plugins\/([^/]+)(?:\/(grant|enable|disable|deprecate|review|update|settings|shared))?$/,
            );
            if (pluginMatch) {
              const id = decodeUriComponent(pluginMatch[1]!);
              const action = pluginMatch[2];
              if (method === "GET" && !action) {
                const record = face.get(id);
                if (!record) return sendJson(res, 404, { error: "plugin-not-found" });
                return sendJson(res, 200, { plugin: pluginView(record) });
              }
              if (method === "DELETE" && !action) {
                return sendJson(res, 200, { plugin: pluginView(face.uninstall(id)) });
              }
              if (method === "POST" && action === "grant") {
                const body = (await readJsonBody(req)) as { grants?: PluginGrants };
                if (!body.grants || typeof body.grants !== "object") {
                  return sendJson(res, 400, { error: "grants-required" });
                }
                return sendJson(res, 200, { plugin: pluginView(face.grant(id, body.grants)) });
              }
              if (method === "POST" && action === "enable") {
                return sendJson(res, 200, { plugin: pluginView(face.enable(id)) });
              }
              if (method === "POST" && action === "disable") {
                return sendJson(res, 200, { plugin: pluginView(face.disable(id)) });
              }
              if (method === "POST" && action === "deprecate") {
                return sendJson(res, 200, { plugin: pluginView(face.deprecate(id)) });
              }
              if (method === "POST" && action === "review") {
                return sendJson(res, 200, { plugin: pluginView(face.review(id)) });
              }
              if (method === "POST" && action === "update") {
                const body = (await readJsonBody(req)) as Record<string, unknown>;
                return sendJson(res, 200, {
                  plugin: pluginView(face.resolveUpdate(id, body.accept === true)),
                });
              }
              if (method === "PUT" && action === "settings") {
                const body = (await readJsonBody(req)) as Record<string, unknown>;
                const values = (body.values ?? body) as Record<string, unknown>;
                return sendJson(res, 200, { plugin: pluginView(face.setSettings(id, values)) });
              }
              // 平台共享标记（窄口批 A）：只许本地面（平台）调用，
              // 托管票在本块之前已被窄口分支拦下；body {shared: bool}。
              if (method === "POST" && action === "shared") {
                const body = (await readJsonBody(req)) as Record<string, unknown>;
                return sendJson(res, 200, {
                  plugin: pluginView(face.setShared(id, body.shared === true)),
                });
              }
            }
            return sendJson(res, 404, { error: "not-found", path: pathname });
          } catch (error) {
            if (error instanceof PluginError) {
              const status =
                error.code === "plugin-not-found"
                  ? 404
                  : error.code === "grants-invalid" || error.code.startsWith("settings-")
                    ? 400
                    : 409;
              return sendJson(res, status, { error: error.code, message: error.message });
            }
            if (error instanceof PluginStateError) {
              return sendJson(res, 409, { error: error.code, message: error.message });
            }
            throw error;
          }
        }

        /* —— 记忆面（批 8 读面＋T-84 批一管理面写，T-8-09 修订） —— */

        if (pathname === "/api/memory" || pathname.startsWith("/api/memory/")) {
          if (!options.memory) return sendJson(res, 404, { error: "not-found", path: pathname });
          const svc = options.memory.service;
          // 托管分级（批四十三，G-05 同型面）：记忆按 bot 分域——
          // 托管 actor 只许读自家 bot 的记忆：显式 ?botId= 与票据
          // bot 不一致＝越界 403（与会话归属闸同码）；无 botId 的
          // 托管票据无从分域，404 不回落装配缺省 bot（防读到主人
          // 记忆）。本地取值序逐字不变。
          const requestedBotId = url.searchParams.get("botId") ?? undefined;
          if (hostedRequest && requestedBotId !== undefined && requestedBotId !== actor.botId) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const botId = hostedRequest
            ? actor.botId
            : (requestedBotId ?? options.memory.defaultBotId ?? actor.botId ?? "web");
          if (!botId) return sendJson(res, 404, { error: "not-found", path: pathname });
          if (method === "GET" && pathname === "/api/memory/status") {
            return sendJson(res, 200, { botId, status: svc.status(), counts: svc.counts(botId) });
          }
          if (method === "GET" && pathname === "/api/memory/blocks") {
            svc.ensureSeedBlocks(botId);
            return sendJson(res, 200, {
              botId,
              blocks: svc.listBlocks(botId).map((block) => ({
                label: block.label,
                description: block.description,
                value: block.value,
                chars: block.value.length,
                limit: block.limit,
                resident: block.resident,
                updatedAt: block.updatedAt,
              })),
            });
          }
          if (method === "GET" && pathname === "/api/memory/facts") {
            const atRaw = url.searchParams.get("at");
            const at = atRaw !== null && Number.isFinite(Number(atRaw)) ? Number(atRaw) : undefined;
            // T-84 批一管理面检索：带 q/lifecycle/scope/source/current/
            // page/pageSize 任一参数 → 分页形状；无新参数保持批 8 形状
            // （旧 UI/测试不破，§6-8 回归钉）。
            const managedKeys = ["q", "lifecycle", "scope", "source", "current", "page", "pageSize"];
            if (at === undefined && managedKeys.some((key) => url.searchParams.has(key))) {
              const pageRaw = Number(url.searchParams.get("page") ?? "1");
              const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
              const sizeRaw = Number(url.searchParams.get("pageSize") ?? "20");
              const pageSize = Number.isFinite(sizeRaw) ? clampOneCap(100, Math.floor(sizeRaw)) : 20;
              const currentRaw = url.searchParams.get("current");
              const { facts, total } = svc.listFactsManaged(botId, {
                ...(url.searchParams.get("q") ? { q: url.searchParams.get("q")! } : {}),
                ...(url.searchParams.get("lifecycle")
                  ? { lifecycle: url.searchParams.get("lifecycle") as never }
                  : {}),
                ...(url.searchParams.get("scope") ? { scope: url.searchParams.get("scope")! } : {}),
                ...(url.searchParams.get("source")
                  ? { sourceKind: url.searchParams.get("source") as never }
                  : {}),
                currentOnly: !(currentRaw === "0" || currentRaw === "false"),
                offset: (page - 1) * pageSize,
                limit: pageSize,
              });
              return sendJson(res, 200, {
                botId,
                facts: facts.map(factView),
                total,
                page,
                pageSize,
                historyCount: svc.allFacts(botId).length,
              });
            }
            const facts = at !== undefined ? svc.factsAt(botId, at) : svc.currentFacts(botId);
            return sendJson(res, 200, {
              botId,
              ...(at !== undefined ? { at } : {}),
              facts: facts.map(factView),
              historyCount: svc.allFacts(botId).length,
            });
          }
          // T-84 批一管理面写（分级与读面同段同序：托管锁自家 bot）。
          const factMatch = pathname.match(/^\/api\/memory\/facts\/([^/]+)(?:\/(edit|delete|confirm|reject))?$/);
          if (factMatch) {
            const factId = decodeUriComponent(factMatch[1]!);
            const action = factMatch[2];
            const manager = { kind: "human" as const, id: actor.userId ?? "web" };
            if (method === "GET" && !action) {
              const detail = svc.factDetail(botId, factId);
              if (!detail) return sendJson(res, 404, { error: "fact-not-found" });
              return sendJson(res, 200, {
                botId,
                fact: factView(detail.fact),
                refs: {
                  chunkCount: detail.chunkCount,
                  openConflictIds: detail.openConflictIds,
                  supersededByAlive: detail.supersededByAlive,
                  mergedFromAlive: detail.mergedFromAlive,
                  referencedBy: detail.referencedBy,
                },
              });
            }
            if (method === "POST" && action === "edit") {
              const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
              const patch: { subject?: string; predicate?: string; object?: string } = {};
              for (const key of ["subject", "predicate", "object"] as const) {
                const value = body[key];
                if (value !== undefined) {
                  if (typeof value !== "string" || !value.trim()) {
                    return sendJson(res, 400, { error: "invalid-field", field: key });
                  }
                  patch[key] = value;
                }
              }
              const outcome = await svc.editFact(botId, factId, patch, manager);
              if (!outcome.ok) {
                const status = outcome.reasonCode === "fact-not-found" ? 404 : outcome.reasonCode === "fact-not-current" ? 409 : 422;
                return sendJson(res, status, { error: outcome.reasonCode });
              }
              return sendJson(res, 200, { botId, fact: factView(outcome.fact!), reasonCode: outcome.reasonCode });
            }
            if (method === "POST" && (action === "confirm" || action === "reject")) {
              const outcome = await svc.decideProposal(botId, factId, manager, action);
              if (!outcome.ok) {
                const status = outcome.reasonCode === "fact-not-found" ? 404 : 409;
                return sendJson(res, status, { error: outcome.reasonCode });
              }
              return sendJson(res, 200, { botId, fact: factView(outcome.fact!), reasonCode: outcome.reasonCode });
            }
            if (method === "POST" && action === "delete") {
              const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
              if (body.confirm !== true) return sendJson(res, 400, { error: "confirm-required" });
              const outcome = svc.deleteFact(botId, factId, manager);
              if (!outcome.ok) return sendJson(res, 404, { error: outcome.reasonCode });
              return sendJson(res, 200, {
                botId,
                tombstoneId: outcome.tombstone!.id,
                deletedAt: outcome.tombstone!.deletedAt,
                category: outcome.tombstone!.categoryKey,
              });
            }
          }
          if (method === "GET" && pathname === "/api/memory/tombstones") {
            return sendJson(res, 200, {
              botId,
              tombstones: svc.listTombstones(botId).map((tomb) => ({
                id: tomb.id,
                factId: tomb.factId,
                category: tomb.categoryKey,
                actorKind: tomb.actorKind,
                deletedAt: tomb.deletedAt,
              })),
            });
          }
          /* —— 可携带包（W2-21）：导出＝开放格式全量快照（巩固
           * 进行中 409）；导入两步——dryRun 出裁决单不落库、apply
           * 须 confirm 且服务层重新分类。分级与本段同序。 —— */
          if (method === "GET" && pathname === "/api/memory/pack") {
            const outcome = svc.exportPack(botId);
            if (!outcome.ok) return sendJson(res, 409, { error: outcome.reasonCode });
            return sendJson(res, 200, outcome.pack);
          }
          if (method === "POST" && pathname === "/api/memory/pack/import") {
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            const dryRun = body.dryRun === true;
            if (!dryRun && body.confirm !== true) {
              return sendJson(res, 400, { error: "confirm-required" });
            }
            const outcome = await svc.importPack(botId, body.pack, { dryRun });
            if (!outcome.ok) {
              const status = outcome.reasonCode === "consolidation-in-flight" ? 409 : 400;
              return sendJson(res, status, {
                error: outcome.reasonCode,
                ...(outcome.reason ? { reason: outcome.reason } : {}),
              });
            }
            return sendJson(res, 200, { botId, report: outcome.report });
          }
          /* —— 记忆镜像（W2-22）：Markdown 投影双向同步。两步纪
           * 律与 pack 同构——dryRun 只分类出报告、apply 须 confirm；
           * 大批删除熔断 409（force 才放行）；巩固在飞 409；未配
           * 置镜像根 400。分级与本段同序（托管只许自家 bot）。 —— */
          if (method === "GET" && pathname === "/api/memory/mirror") {
            return sendJson(res, 200, { botId, mirror: svc.mirrorStatus(botId) });
          }
          if (method === "POST" && pathname === "/api/memory/mirror/sync") {
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            const dryRun = body.dryRun === true;
            if (!dryRun && body.confirm !== true) {
              return sendJson(res, 400, { error: "confirm-required" });
            }
            try {
              const report = await svc.syncMirror(botId, {
                dryRun,
                ...(body.force === true ? { force: true } : {}),
              });
              return sendJson(res, 200, { botId, report });
            } catch (error) {
              if (error instanceof MirrorError) {
                const status = error.code === "mirror-not-configured" ? 400 : 409;
                return sendJson(res, status, {
                  error: error.code,
                  ...(error.deletions !== undefined ? { deletions: error.deletions } : {}),
                  ...(error.ledgerItems !== undefined ? { ledgerItems: error.ledgerItems } : {}),
                });
              }
              throw error;
            }
          }
          /* —— 睡眠巩固变更单（W2-08）：与管理面同段同分级 ——
           * 读＝运行账/变更单；写＝手动触发一轮＋逐条/整轮回滚。
           * 回滚须 confirm（与真删同纪律）；拒绝按理由码映射状态。 */
          if (method === "GET" && pathname === "/api/memory/consolidations") {
            const limitRaw = Number(url.searchParams.get("limit") ?? "20");
            const limit = Number.isFinite(limitRaw) ? clampOneCap(100, Math.floor(limitRaw)) : 20;
            return sendJson(res, 200, { botId, runs: svc.listDreamingRuns(botId, limit) });
          }
          if (method === "POST" && pathname === "/api/memory/consolidations/run") {
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            const outcome = await svc.runDreaming(botId, {
              trigger: "manual",
              ...(body.force === true ? { force: true } : {}),
            });
            return sendJson(res, 200, {
              botId,
              run: outcome.run,
              entries: outcome.entries,
            });
          }
          const sheetMatch = pathname.match(/^\/api\/memory\/consolidations\/([^/]+)$/);
          if (method === "GET" && sheetMatch) {
            const sheet = svc.getDreamingSheet(botId, decodeUriComponent(sheetMatch[1]!));
            if (!sheet) return sendJson(res, 404, { error: "run-not-found" });
            return sendJson(res, 200, { botId, run: sheet.run, entries: sheet.entries });
          }
          const runRollbackMatch = pathname.match(/^\/api\/memory\/consolidations\/([^/]+)\/rollback$/);
          if (method === "POST" && runRollbackMatch) {
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            if (body.confirm !== true) return sendJson(res, 400, { error: "confirm-required" });
            const manager = { kind: "human" as const, id: actor.userId ?? "web" };
            const { run, results } = await svc.rollbackDreamingRun(
              botId, decodeUriComponent(runRollbackMatch[1]!), manager,
            );
            if (!run) return sendJson(res, 404, { error: "run-not-found" });
            return sendJson(res, 200, {
              botId,
              run,
              results: results.map((r) => ({
                entryId: r.entryId, kind: r.kind,
                ok: r.outcome.ok, reasonCode: r.outcome.reasonCode,
              })),
            });
          }
          const entryRollbackMatch = pathname.match(/^\/api\/memory\/consolidations\/entries\/([^/]+)\/rollback$/);
          if (method === "POST" && entryRollbackMatch) {
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            if (body.confirm !== true) return sendJson(res, 400, { error: "confirm-required" });
            const manager = { kind: "human" as const, id: actor.userId ?? "web" };
            const outcome = await svc.rollbackDreamingEntry(
              botId, decodeUriComponent(entryRollbackMatch[1]!), manager,
            );
            if (!outcome.ok) {
              const status =
                outcome.reasonCode === "entry-not-found" ? 404
                : outcome.reasonCode === "rollback-state-drift" || outcome.reasonCode === "rollback-fact-missing" ? 409
                : 422;
              return sendJson(res, status, { error: outcome.reasonCode });
            }
            return sendJson(res, 200, { botId, entry: outcome.entry, reasonCode: outcome.reasonCode });
          }
          /* —— 文档摄入面（W2-16）：与记忆面同托管分级（上方 botId
           * 闸已收口）；未注入 documents 服务整组 404。 —— */
          if (pathname === "/api/memory/documents" || pathname.startsWith("/api/memory/documents/")) {
            const docs = options.memory.documents;
            if (!docs) return sendJson(res, 404, { error: "not-found", path: pathname });
            const docActor = { userId: actor.userId ?? null };
            const documentView = (doc: MemoryDocumentRecord): Record<string, unknown> => ({
              id: doc.id,
              name: doc.name,
              format: doc.format,
              engine: doc.engine,
              scope: doc.scope,
              pages: doc.pages,
              chunkCount: doc.chunkCount,
              totalChars: doc.totalChars,
              sizeBytes: doc.sizeBytes,
              sourceUploadId: doc.sourceUploadId,
              status: doc.status,
              error: doc.error,
              warnings: doc.warnings,
              createdAt: doc.createdAt,
              expiresAt: doc.expiresAt ?? null,
            });
            const sendDocError = (error: unknown): boolean => {
              if (error instanceof DocumentIngestError || error instanceof DocParseError) {
                const status =
                  error.code === "document-source-not-found" || error.code === "document-not-found" || error.code === "document-scope-not-found"
                    ? 404
                    : error.code === "document-scope-invalid"
                      ? 400
                      : error.code === "document-read-denied"
                        ? 403
                        : error.code === "document-format-unsupported"
                          ? 415
                          : error.code === "document-parse-not-ready"
                            ? 503
                            : error.code === "document-parse-busy"
                              ? 429
                              : error.code === "document-parse-timeout"
                                ? 504
                                : error.code === "document-parse-failed"
                                  ? 502
                                  : 413;
                sendJson(res, status, { error: error.code, message: error.message });
                return true;
              }
              return false;
            };
            if (method === "GET" && pathname === "/api/memory/documents/status") {
              return sendJson(res, 200, { botId, parse: docs.status() });
            }
            if (method === "GET" && pathname === "/api/memory/documents") {
              return sendJson(res, 200, { botId, documents: docs.listDocuments(botId).map(documentView) });
            }
            if (method === "POST" && pathname === "/api/memory/documents/ingest") {
              const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
              if (typeof body.uploadId !== "string" || !body.uploadId) {
                return sendJson(res, 400, { error: "upload-id-required" });
              }
              try {
                const doc = await docs.ingest(botId, docActor, {
                  uploadId: body.uploadId,
                  ...(typeof body.scope === "string" ? { scope: body.scope } : {}),
                  ...(typeof body.expiresAt === "number" ? { expiresAt: body.expiresAt } : {}),
                });
                return sendJson(res, 201, { botId, document: documentView(doc) });
              } catch (error) {
                const sent = sendDocError(error);
                if (sent) return;
                throw error;
              }
            }
            const docMatch = pathname.match(/^\/api\/memory\/documents\/([^/]+)$/);
            if (docMatch && method === "GET") {
              try {
                const { document, chunks } = docs.readDocumentChunks(botId, docActor, decodeUriComponent(docMatch[1]!));
                return sendJson(res, 200, {
                  botId,
                  document: documentView(document),
                  chunks: chunks.map((chunk) => ({ text: chunk.text, locator: chunk.locator ?? null })),
                });
              } catch (error) {
                const sent = sendDocError(error);
                if (sent) return;
                throw error;
              }
            }
            if (docMatch && method === "DELETE") {
              try {
                const removed = docs.deleteDocument(botId, decodeUriComponent(docMatch[1]!));
                return sendJson(res, 200, { botId, deleted: true, chunks: removed.chunks });
              } catch (error) {
                const sent = sendDocError(error);
                if (sent) return;
                throw error;
              }
            }
            return sendJson(res, 404, { error: "not-found", path: pathname });
          }
          if (method === "POST" && pathname.startsWith("/api/memory/blocks/")) {
            // 块编辑（T-84 批一可选小件）：走服务既有 setBlockValue
            // （manual 来源），不新增服务方法。
            const label = decodeUriComponent(pathname.slice("/api/memory/blocks/".length));
            const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
            if (typeof body.value !== "string") return sendJson(res, 400, { error: "value-required" });
            const { block } = await svc.setBlockValue(botId, label, body.value, { kind: "manual" });
            return sendJson(res, 200, {
              botId,
              block: {
                label: block.label,
                description: block.description,
                value: block.value,
                chars: block.value.length,
                limit: block.limit,
                resident: block.resident,
                updatedAt: block.updatedAt,
              },
            });
          }
          return sendJson(res, 404, { error: "not-found", path: pathname });
        }

        /* —— 上传面（补迁接线）：暂存与按绑定读回 —— */

        if (pathname === "/api/uploads" || pathname.startsWith("/api/uploads/")) {
          if (!options.uploads) return sendJson(res, 404, { error: "not-found", path: pathname });
          const store = options.uploads.store;
          const binding = { botId: actor.botId ?? "web", userId: actor.userId ?? null };
          if (method === "POST" && pathname === "/api/uploads") {
            let bytes: Buffer;
            try {
              bytes = await readRawBody(req, UPLOAD_MAX_BYTES);
            } catch {
              return sendJson(res, 413, { error: "upload-too-large", cap: UPLOAD_MAX_BYTES });
            }
            const nameHeader = req.headers["x-file-name"];
            /* loop114: a malformed %-escape in x-file-name threw
               URIError out of the route (500); it is a bad upload
               name, answered 400. */
            let name = "file";
            if (typeof nameHeader === "string" && nameHeader) {
              try {
                name = decodeUriComponent(nameHeader);
              } catch {
                return sendJson(res, 400, { error: "upload-name-invalid" });
              }
            }
            const mimeHeader = req.headers["content-type"];
            try {
              const staged = store.stage({
                botId: binding.botId,
                userId: binding.userId,
                name,
                ...(typeof mimeHeader === "string" && mimeHeader
                  ? { mime: mimeHeader.split(";")[0]!.trim() }
                  : {}),
                bytes,
              });
              return sendJson(res, 201, {
                uploadId: staged.uploadId,
                name: staged.name,
                size: staged.size,
                mime: staged.mime,
                classification: staged.classification,
              });
            } catch (error) {
              return sendCaughtError(res, 413, "upload-rejected", error);
            }
          }
          if (method === "GET" && pathname === "/api/uploads") {
            /* loopcont32: staged uploads list for the file library
               (binding-scoped, same discipline as lookup). */
            return sendJson(res, 200, { uploads: store.listFor(binding) });
          }
          const uploadMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
          if (method === "GET" && uploadMatch) {
            let id: string;
            try {
              id = decodeUriComponent(uploadMatch[1]!);
            } catch {
              return sendJson(res, 404, { error: "upload-not-found" });
            }
            const found = store.lookup(id, binding);
            if (!found) return sendJson(res, 404, { error: "upload-not-found" });
            const bytes = store.read(id, binding);
            if (!bytes) return sendJson(res, 404, { error: "upload-not-found" });
            const inline =
              found.classification.disposition === "inline-image" ||
              found.classification.disposition === "readable-text";
            res.writeHead(200, {
              /* loop114: never the uploader-declared mime — a
                 .txt declared image/svg+xml/text/html was served
                 inline under that type on this origin. Type is
                 derived from name+classification; CSP sandbox
                 keeps even a sniffed document inert. */
              "content-type": downloadContentType(found.name, found.classification),
              "content-length": bytes.length,
              "x-content-type-options": "nosniff",
              "content-security-policy": "default-src 'none'; sandbox",
              "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeUriComponent(found.name)}`,
              "cache-control": "private, no-store",
            });
            return res.end(bytes);
          }
          return sendJson(res, 404, { error: "not-found", path: pathname });
        }

        /* —— T-37 情绪面 —— */

        if (pathname === "/api/emotion/state" && method === "GET") {
          if (!options.emotion) return sendJson(res, 404, { error: "not-found", path: pathname });
          // 托管分级（批四十三，G-05 同型面）：情绪按 bot 分域，
          // 托管只许自家 bot——显式 botId 与票据不一致 403。
          const requestedBotId = url.searchParams.get("botId") ?? undefined;
          if (hostedRequest && requestedBotId !== undefined && requestedBotId !== actor.botId) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const botId = hostedRequest ? (actor.botId ?? "") : (requestedBotId ?? actor.botId ?? "");
          return sendJson(res, 200, { emotion: options.emotion.view(botId) ?? null });
        }
        if (pathname === "/api/emotion/reset" && method === "POST") {
          if (!options.emotion) return sendJson(res, 404, { error: "not-found", path: pathname });
          const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
          const requestedBotId =
            typeof body.botId === "string" && body.botId ? body.botId : undefined;
          if (hostedRequest && requestedBotId !== undefined && requestedBotId !== actor.botId) {
            return sendJson(res, 403, { error: "session-forbidden" });
          }
          const botId = hostedRequest
            ? (actor.botId ?? "")
            : (requestedBotId ?? actor.botId ?? "");
          const view = options.emotion.reset(botId, actor);
          return sendJson(res, 200, { emotion: view ?? null });
        }
        const emotionToolMatch = pathname.match(/^\/internal\/emotion\/tools\/([^/]+)$/);
        if (method === "POST" && emotionToolMatch) {
          if (!options.emotion) return sendJson(res, 404, { error: "not-found", path: pathname });
          // L0 形态：{arguments, settings, context} 进、{text}/{error} 出。
          // botId 取装配 actor（本机单用户面，与记忆面同口径）。
          const result = options.emotion.toolCall(
            actor.botId ?? "",
            decodeUriComponent(emotionToolMatch[1]!),
          );
          return sendJson(res, 200, result);
        }
        if (method === "POST" && pathname === "/internal/emotion/events") {
          if (!options.emotion) return sendJson(res, 404, { error: "not-found", path: pathname });
          // 事件投递 ack：引擎直接订阅进程内日志摄入全量事件，
          // L0 投递（被裁剪的载荷）不作数据源，此处只确认收到。
          await readJsonBody(req).catch(() => undefined);
          return sendJson(res, 200, {});
        }

        /* —— T-33 剩余面（G1–G7）：faces.ts 路由 —— */

        if (isT33FacePath(pathname)) {
          if (!faceRouter) return sendJson(res, 404, { error: "not-found", path: pathname });
          if (await faceRouter({ req, res, url, pathname, method, actor })) return;
        }

        /* —— 批 6 浏览器面 —— */

        // D46 巨石净减第十六片：浏览器/桌面接管四站（viewer-link/
        // control/desktop control/stop）托管身份 userId 同形收口。
        // 托管请求身份只取票据贯通值（批四十三）：请求体自报
        // userId 对托管不生效，防冒充装配身份操作他人会话的
        // 浏览器活动；本地口径逐字不变。body 整对象传入，三元
        // 表达式文本、body.userId 读取次数与短路逐字不变。
        const requestUserId = (body: Record<string, unknown>): string =>
          hostedRequest
            ? (actor.userId ?? "web")
            : typeof body.userId === "string"
              ? body.userId
              : (actor.userId ?? "web");

        const attachmentMatch = pathname.match(/^\/api\/attachments\/([^/]+)$/);
        if (method === "GET" && attachmentMatch) {
          if (!options.browser) return sendJson(res, 404, { error: "not-found", path: pathname });
          const ref = decodeUriComponent(attachmentMatch[1]!);
          const bytes = options.browser.attachments.read(ref);
          if (!bytes) return sendJson(res, 404, { error: "attachment-not-found" });
          res.writeHead(200, {
            // 条目自带伺服类型（截图恒 png＝既有口径；view_image 发
            // 布的 jpeg/webp 按真实类型回，1.6.5）。
            "content-type": options.browser.attachments.contentType(ref) ?? "image/png",
            "content-length": bytes.length,
            "cache-control": "private, max-age=300",
          });
          return res.end(bytes);
        }

        const viewerLinkMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/browsers\/([^/]+)\/viewer-link$/,
        );
        if (method === "POST" && viewerLinkMatch) {
          if (!options.browser) return sendJson(res, 404, { error: "not-found", path: pathname });
          const sessionId = decodeUriComponent(viewerLinkMatch[1]!);
          const activityId = decodeUriComponent(viewerLinkMatch[2]!);
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const userId = requestUserId(body);
          try {
            const minted = options.browser.manager.mintViewerLink(sessionId, activityId, userId);
            return sendJson(res, 200, minted);
          } catch (error) {
            if (error instanceof ControlError) {
              const status =
                error.code === "forbidden" ? 403 : error.code === "unknown-activity" ? 404 : 409;
              return sendJson(res, status, { error: error.code, message: error.message });
            }
            throw error;
          }
        }

        const controlMatch = pathname.match(
          /^\/api\/sessions\/([^/]+)\/browsers\/([^/]+)\/control$/,
        );
        if (method === "POST" && controlMatch) {
          if (!options.browser) return sendJson(res, 404, { error: "not-found", path: pathname });
          const sessionId = decodeUriComponent(controlMatch[1]!);
          const activityId = decodeUriComponent(controlMatch[2]!);
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (body.action !== "take") {
            return sendJson(res, 400, { error: "unsupported-action", action: body.action ?? null });
          }
          const userId = requestUserId(body);
          try {
            const result = options.browser.manager.requestControl(sessionId, activityId, userId);
            return sendJson(res, 200, { ...result, controlOwner: "user" });
          } catch (error) {
            if (error instanceof ControlError) {
              const status =
                error.code === "forbidden"
                  ? 403
                  : error.code === "unknown-activity"
                    ? 404
                    : error.code === "hub-unavailable"
                      ? 503
                      : 409;
              return sendJson(res, status, { error: error.code, message: error.message });
            }
            throw error;
          }
        }

        // 桌面接管面（身体 B3）：与浏览器接管同语义——take 开
        // takeover 中断、交还经中断 resume；状态面供客户端查
        // 当前控制者。botId 缺省 "default"（与工具侧记账键同
        // 口径：actor.botId 缺省时的键）。
        if (pathname === "/api/desktop/control") {
          if (!options.desktop) return sendJson(res, 404, { error: "not-found", path: pathname });
          if (method === "GET") {
            const botId = url.searchParams.get("botId") ?? "default";
            // 托管身份只许读自己票据名下机器人的控制态（与 senses
            // 窄口同纪律：无 botId 贯通或对不上的一律 404 不泄露）。
            if (hostedRequest && actor.botId !== botId) {
              return sendJson(res, 404, { error: "not-found", path: pathname });
            }
            return sendJson(res, 200, {
              botId,
              controlOwner: options.desktop.control.controlOwner(botId),
              ...(options.desktop.control.heldBy(botId)
                ? { heldBy: options.desktop.control.heldBy(botId) }
                : {}),
            });
          }
          if (method === "POST") {
            const body = (await readJsonBody(req)) as Record<string, unknown>;
            if (body.action !== "take") {
              return sendJson(res, 400, { error: "unsupported-action", action: body.action ?? null });
            }
            // 托管请求的 botId 只取票据贯通值（与 userId 同纪律）：
            // 请求体自报 botId 对托管不生效，无贯通值直接 404。
            if (hostedRequest && !actor.botId) {
              return sendJson(res, 404, { error: "not-found", path: pathname });
            }
            const botId = hostedRequest
              ? actor.botId!
              : typeof body.botId === "string"
                ? body.botId
                : (actor.botId ?? "default");
            const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined;
            if (!sessionId) {
              return sendJson(res, 400, {
                error: "session-required",
                message: "desktop takeover needs the caller's sessionId (the takeover interrupt lives in that session)",
              });
            }
            const userId = requestUserId(body);
            try {
              const result = options.desktop.control.requestControl({ botId, sessionId, userId, actor });
              return sendJson(res, 200, { ...result, controlOwner: "user" });
            } catch (error) {
              if (error instanceof DesktopControlError) {
                const status =
                  error.code === "forbidden"
                    ? 403
                    : error.code === "hub-unavailable"
                      ? 503
                      : 409;
                return sendJson(res, status, { error: error.code, message: error.message });
              }
              throw error;
            }
          }
        }

        const stopMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/browsers\/([^/]+)\/stop$/);
        if (method === "POST" && stopMatch) {
          if (!options.browser) return sendJson(res, 404, { error: "not-found", path: pathname });
          const sessionId = decodeUriComponent(stopMatch[1]!);
          const activityId = decodeUriComponent(stopMatch[2]!);
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const userId = requestUserId(body);
          try {
            await options.browser.manager.stop(sessionId, activityId, userId);
            return sendJson(res, 200, { stopped: true });
          } catch (error) {
            if (error instanceof ControlError) {
              const status = error.code === "forbidden" ? 403 : 404;
              return sendJson(res, status, { error: error.code, message: error.message });
            }
            throw error;
          }
        }

        const viewerMatch = pathname.match(/^\/viewer\/([^/]+)$/);
        if (method === "GET" && viewerMatch) {
          if (!options.browser) return sendJson(res, 404, { error: "not-found", path: pathname });
          const verdict = options.browser.manager.links.claim(
            decodeUriComponent(viewerMatch[1]!),
          );
          if (!verdict.ok) {
            // 过期与二次使用同为 410（链接已不可用）；伪造 404（不确认存在性）。
            const status = verdict.code === "unknown" ? 404 : 410;
            return sendJson(res, status, { error: `viewer-link-${verdict.code}` });
          }
          const grant = verdict.grant;
          const templatePath = join(options.publicDir, "viewer.html");
          if (!existsSync(templatePath)) {
            return sendJson(res, 500, { error: "viewer-template-missing" });
          }
          const config = {
            wsKey: grant.wsKey,
            sessionId: grant.sessionId,
            activityId: grant.activityId,
            userId: grant.userId,
            expiresAt: grant.expiresAt,
          };
          const html = readFileSync(templatePath, "utf8").replace(
            "__AF_VIEWER_CONFIG__",
            JSON.stringify(config).replace(/</g, "\\u003c"),
          );
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-cache",
          });
          return res.end(html);
        }

        if (method === "GET" && serveStatic(req, res, pathname)) return;
        return sendJson(res, 404, { error: "not-found", path: pathname });
      } catch (error) {
        if (error instanceof Error && error.message === "body-too-large") {
          return sendJson(res, 413, { error: "body-too-large" });
        }
        if (error instanceof SyntaxError) {
          return sendJson(res, 400, { error: "invalid-json" });
        }
        return sendCaughtError(res, 500, "internal", error);
      }
    })();
  });

  /* —— viewer 带外通道：WebSocket 升级承载 RFB（批 6） —— */
  // 在册 viewer socket：server.close() 会等升级后的 socket 自然结束，
  // 关服时必须先主动断开（否则一个挂着的 viewer 能把关服挂死）。
  const viewerSockets = new Set<import("node:stream").Duplex>();
  server.on("upgrade", (req, socket) => {
    void (async () => {
      try {
        const url = newURL(req.url ?? "/", "http://localhost");
        if (url.pathname !== "/api/viewer/ws" || !options.browser) {
          socket.destroy();
          return;
        }
        const face = options.browser;
        const wsKey = url.searchParams.get("key") ?? "";
        const userId = url.searchParams.get("user") ?? "";
        const grant = face.manager.links.validateWs(wsKey, userId);
        if (!grant) {
          socket.write("HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (!face.manager.links.acquireWs(wsKey)) {
          socket.write("HTTP/1.1 409 Conflict\r\nconnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        const managed = face.manager.getManaged(grant.sessionId, grant.activityId);
        if (!managed) {
          face.manager.links.releaseWs(wsKey);
          socket.write("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (!acceptWsUpgrade(socket, req.headers)) {
          face.manager.links.releaseWs(wsKey);
          socket.destroy();
          return;
        }
        const viewport = face.manager.getViewport();
        const rfb = new RfbServerSession(
          {
            width: viewport.width,
            height: viewport.height,
            latestFrame: () => face.manager.viewerFrame(managed),
          },
          {
            key: (keysym: number, down: boolean) => {
              const keyName = keysymToKey(keysym);
              if (keyName) face.manager.viewerKey(managed, keyName, down);
            },
            pointer: (x: number, y: number, mask: number) => {
              face.manager.viewerPointer(managed, x, y, mask);
            },
          },
          { name: `agent-framework browser ${grant.activityId}` },
        );
        viewerSockets.add(socket);
        socket.on("close", () => viewerSockets.delete(socket));
        let released = false;
        const release = (): void => {
          if (released) return;
          released = true;
          clearIntervalValue(pump);
          face.manager.links.releaseWs(wsKey);
          void face.manager.viewerDetach(managed);
        };
        const channel = attachWsChannel(socket, {
          onMessage: (data: Buffer, isText: boolean) => {
            if (isText) return; // RFB 是二进制协议，文本帧忽略
            try {
              for (const chunk of rfb.feed(data)) channel.sendBinary(chunk);
            } catch {
              channel.close(); // RFB 协议违规：断开（fail-closed）
            }
          },
          onClose: release,
        });
        channel.sendBinary(rfb.start());
        // 帧泵：screencast 新帧到达时，若客户端有挂起的增量请求即回帧。
        const pump = setIntervalValue(() => {
          if (channel.closed) {
            clearIntervalValue(pump);
            return;
          }
          try {
            for (const chunk of rfb.notifyFrameAvailable()) channel.sendBinary(chunk);
          } catch {
            channel.close();
          }
        }, 120);
        pump.unref?.();
        await face.manager.viewerAttach(managed);
      } catch {
        socket.destroy();
      }
    })();
  });

  return {
    server,
    listen(port: number, host: string): Promise<{ port: number; host: string }> {
      return newPromise((resolve) => {
        server.listen(port, host, () => {
          const address = server.address() as { port: number };
          resolve({ port: address.port, host });
        });
      });
    },
    async close(): Promise<void> {
      // 先关中断通道：待裁决中断全部以 timeout 落定（审批映射为 deny），
      // 挂在审批上的 run 才能收尾——否则 close 会等一个永不落定的 run。
      options.hub.close();
      briefingService?.close();
      await promiseAllSettled([...runs.values()]);
      for (const socket of viewerSockets) socket.destroy();
      viewerSockets.clear();
      if (options.browser) {
        await options.browser.manager.closeAll().catch(() => undefined);
      }
      for (const client of sseClients) client.destroy();
      sseClients.clear();
      await newPromise<void>((resolve) => server.close(() => resolve()));
    },
    activeRun(sessionId: string): boolean {
      return runs.has(sessionId);
    },
    controlActiveRun(
      sessionId: string,
      action: "pause" | "resume" | "cancel",
    ): { ok: true } | { ok: false; code: "run-not-found" | "run-not-active" } {
      const control = runControls.get(sessionId);
      if (!control) return { ok: false, code: "run-not-found" };
      const by = { userId: "phone-channel" };
      if (action === "pause") {
        control.gate.requestPause();
        options.log.append(sessionId, EventTypes.LoopPauseRequested, { runId: control.runId, via: "phone-channel" }, by);
        return { ok: true };
      }
      if (action === "resume") {
        if (!control.gate.isPauseRequested()) return { ok: false, code: "run-not-active" };
        control.gate.requestResume();
        options.log.append(sessionId, EventTypes.LoopResumeRequested, { runId: control.runId, via: "phone-channel" }, by);
        return { ok: true };
      }
      options.hub.invalidatePending( /* loopcont33: same wait release as HTTP cancel */
        (p) => p.sessionId === sessionId,
        "run cancelled by the user while waiting — the wait was released and nothing was approved",
      );
      control.controller.abort();
      options.log.append(sessionId, EventTypes.LoopCancelRequested, { runId: control.runId, via: "phone-channel" }, by);
      return { ok: true };
    },
    activeRunFacts(sessionId: string): { active: boolean; pauseRequested?: boolean } {
      const control = runControls.get(sessionId);
      if (!control) return { active: false };
      return { active: true, pauseRequested: control.gate.isPauseRequested() };
    },
  };
}

export type { SharedState };
