// 编程循环（批 4 主件）：事件溯源的 ReAct 主循环。
// 形态（定版 §2.1＋调研 R4 §6.1）：无状态 step（读历史→调模型→分发
// 工具）＋事件日志持有全部状态——每条会话消息、每次压缩、每个检查
// 点、每次硬顶/打转处置都先落 loop/* 事件再改内存态，故任一时刻的
// 历史可由日志逐字重建（rebuildHistoryFromEvents），resume＝重放、
// 回滚＝按检查点指针分叉。
// 每次工具调用经批 3 管线三阶段（校验→审批→执行）全程，失败以
// ToolOutcome 的结构化正文回写为 tool 消息供模型自纠。
import { createHash } from "node:crypto";
import { DEFAULT_TIME_ZONE307 } from "../../tools/defaults307.js"; /* loop307 P1-10 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { UnifiedContentBlock, UnifiedMessage, UnifiedRequest, UnifiedResult, UnifiedToolDef } from "../../access/types.js";
import { normalizeUsage, type NormalizedUsage } from "../../gateway/billing.js";
import { EventTypes, type SessionEvent } from "../events.js";
import type { EventLog } from "../event-log.js";
import type { ToolsService } from "../../tools/plugin.js";
import { ToolPipeline, decideViaLoopApprover, type ApprovalGate } from "../../tools/pipeline.js";
import {
  TOOL_TASK_DEF,
  TOOL_TASK_NAME,
  handleToolTaskCall,
  renderLateResultText,
} from "../../tools/async-tool-tasks.js";
import type { ToolDef, ToolOutcome } from "../../tools/types.js";
import type { ApprovalGuard } from "../../protocol/approval-guard.js";
import { approvalTimeoutOverrideFor } from "../../protocol/approval-timeout.js";
import { isHostedUserId } from "../../protocol/hosted-ticket.js";
import type { ActorRef } from "../events.js";
import { stableStringify } from "../../tools/validate.js";
import { errorMessage, isNonEmptyString, isPositiveFinite, zeroUsageTotals } from "../../runtime/value-checks.js"; /* D169+D175+D177+D178 */
import { collapseWhitespace } from "../../runtime/collapse-whitespace.js"; /* D192 */
import { uniqueValues } from "../../runtime/unique-values.js"; /* D198 */
import { clampRange } from "../../runtime/clamp-range.js"; /* D200 */
import { utf8ByteLength } from "../../runtime/utf8-byte-length.js"; /* D203 */
import { isoFromMs } from "../../runtime/iso-from-ms.js"; /* D207 */
import { newDate } from "../../runtime/new-date.js"; /* D248 */
import { bufferFrom } from "../../runtime/buffer-from.js"; /* D257 */
import { newMap } from "../../runtime/new-map.js"; /* D258 */
import { mathCeil } from "../../runtime/math-ceil.js"; /* D263 */
import { newIntlDateTimeFormat } from "../../runtime/new-intl-date-time-format.js"; /* D265 */
import { arrayAtLast } from "../../runtime/array-at-last.js"; /* D280 */
import { includesNewline } from "../../runtime/includes-newline.js"; /* D299 */
import { sliceZeroFortyEight } from "../../runtime/slice-zero-forty-eight.js"; /* D304 */
import { sliceZeroSixteen } from "../../runtime/slice-zero-sixteen.js"; /* D308 */
import { filterDisabledToolDefs } from "../../tools/registry-meta.js";
import { LADDER312_CORE, LADDER312_DISCIPLINE } from "./ladder312.js"; /* loop312 删减阶梯 */
import { DESTRUCTIVE313_DISCIPLINE } from "./destructive313.js"; /* loop313 破坏性守卫 */
import {
  ModelAdmissionRegistry,
  runEditBenchmark,
  runEditFormatBenchmark,
  type BenchmarkResult,
  type EditFormatBenchmarkResult,
} from "./benchmark.js";
import { ShadowCheckpoints, type CheckpointPreview, type CheckpointRecord } from "./checkpoints.js";
import {
  CANVAS_MAX_BYTES,
  CanvasError,
  canvasHash,
  canvasOversizeSentinel,
  canvasWriteBlocked,
  foldCanvasDocuments,
  isCanvasText,
  resolveCanvasPath,
  type CanvasDocumentView,
  type CanvasFileView,
  type CanvasSaveResult,
} from "./canvas.js";
import {
  Condenser,
  SUMMARY_INSTRUCTION,
  applyCondensation,
} from "./condenser.js";
import {
  renderTranscriptForSummary,
  rebuildHistoryFromEvents,
  seedHistoryFromEvents,
} from "./history.js";
export {
  renderTranscriptForSummary,
  rebuildHistoryFromEvents,
  SEED_HISTORY_DEFAULT_MAX_TOKENS,
  SEED_HISTORY_DEFAULT_MAX_TURNS,
  seedHistoryFromEvents,
  trimHistoryToRecentTurns,
} from "./history.js";
import {
  CacheObserver,
  assembleContext,
  canonicalToolDefs,
  estimateCodeTokens,
  estimateMessagesTokens,
  estimateTextTokens,
  estimateToolDefsTokens,
  prefixFingerprint,
  type EstimateOptions,
} from "./context.js";
import {
  deriveMaxHistoryTokens,
  type TokenizerClass,
} from "../../access/token-estimate.js";
import {
  contextLevel,
  contextRatio,
  deriveContextHealth,
  sealedTo,
  type ContextAssemblyRecord,
  type ContextHealth,
  type ContextSourceMeasure,
} from "./context-health.js";
import {
  HANDOFF_INSTRUCTION,
  HandoffSummaryError,
} from "./handoff.js";
import { EditFormatRegistry, registerCodeEditTool } from "./edit.js";
import {
  looksLikeTextProtocolAttempt,
  parseTextProtocolCalls,
  renderTextProtocolSegment,
  renderToolResultBlock,
} from "./text-protocol.js";
import { SlotTable, type SlotTableSnapshot, type SlotWriteResult } from "./slot-table.js";
import {
  FILE_SLOT_TOOLS,
  applyFileToolToSlots,
  applyIntentToSlots,
} from "./slot-writers.js";
import { costUsd, rateFor, DEFAULT_PRICE_BOOK, type PriceBook } from "./pricing.js";
import {
  budgetOutcomeOf,
  estimateCost,
  MIN_HISTORY_SAMPLES,
  summarizeCalibration,
  type BudgetReserveSource,
  type CalibratedPriors,
  type CostEstimate,
  type CostSampleScope,
} from "./cost-estimate.js";
import {
  PLAN_INSTRUCTIONS,
  PlanProposalError,
  parsePlanProposalText,
  planDigest,
  planExecutionNote,
  planMaxVerifyTier,
  planStepMatches,
  validatePlanDeduction,
  validatePlanSteps,
  type ApprovedPlanSnapshot,
  type PlanCardDeduction,
  type PlanDeviation,
  type PlanOutcome,
  type PlanStep,
  type PlanToolView,
} from "./plan.js";
import {
  INTERVIEW_INSTRUCTIONS,
  InterviewProposalError,
  evaluateInterviewGate,
  parseInterviewProposalText,
  validateInterviewQuestions,
  type InterviewGate,
  type InterviewMode,
  type InterviewQuestion,
} from "./interview.js";
import {
  BEHAVIOR_TEMPLATE_TEXTS,
  BEHAVIOR_TEMPLATE_VERSION,
  extractTaskAnchors,
  isReviewTask,
  renderBehaviorSegment,
  resolveBehaviorSettings,
  scopeCallId,
  scopeCovers,
  scopeUnitOf,
  type BehaviorProvider,
  type ResolvedBehavior,
  type ScopeUnit,
} from "./behavior.js";
import {
  baselineAssemblyDigest,
  registerLoopPromptBaselines,
  type PromptTextsView,
} from "./prompt-versions.js";
import {
  ANSWER_CACHE_ANSWER_MAX_CHARS,
  ANSWER_CACHE_QUESTION_MAX_CHARS,
  normalizeQuestion,
  type AnswerCacheHit,
  type AnswerCacheLookupInput,
  type AnswerCacheProvider,
} from "./answer-cache.js";
import { reasonCodeForStatus } from "./run-terminal.js";
import {
  DEDUCTION_RECORD_DEF,
  DEDUCTION_RECORD_TOOL_NAME,
  DEDUCTION_SEGMENT_VERSION,
  DEFAULT_DEDUCTION_BUDGET,
  LOOP_DEDUCTION_BUDGET_EVENT,
  LOOP_DEDUCTION_CONSUMPTION_EVENT,
  LOOP_DEDUCTION_EVENT,
  candidateLabelPresence,
  countEnumerationLines,
  deductionBudgetFingerprint,
  deductionRunSummary,
  extractDeductionBlock,
  renderDeductionSegment,
  trimEnumerationPresentation,
  validateDeductionRecord,
  type DeductionBudget,
  type DeductionRecord,
  type DeductionRole,
} from "./deduction.js";
import {
  LOOP_SUGGESTIONS_EVENT,
  SUGGEST_FOLLOWUPS_DEF,
  SUGGEST_FOLLOWUPS_TOOL_NAME,
  SUGGESTIONS_SEGMENT_VERSION,
  extractSuggestionsBlock,
  renderSuggestionsSegment,
  suggestionCapForBudget,
  validateSuggestions,
  type SuggestionsChannel,
} from "./suggestions.js";
import type { PromptSiftGate } from "./prompt-sift.js";
import { classifyWallSignal, wallCodeOf } from "./relay.js";
import { classifyFailure, errorDetailOf, failureStatusOf, failureSummary } from "./failure-class.js";
import { isImageGenIntent, isDataChartIntent, imageBackendMissingText, runStoppedText59 } from "./image-precheck.js"; /* loopcont31/39; loop59 */
import { calcIntentTools299, calcSearchBoost299, isGenericCalcSearchTerm299, preloadDecision299 } from "./calc-intent.js"; /* loop299 calc 意图直达 */
import {
  WEAK_TOOL_SEARCH_DESC305,
  isWeakModel305,
  projectToolDef305,
  shortenToolDef305,
  toolSearchActive305,
  weakPrefixBudget305,
  weakSessionLoaded305,
  weakToolSearchMaxLoads305,
} from "./tool-weak305.js"; /* loop305 弱模型收窄+短描述 */
import {
  correctionNote301,
  detectCorrection301,
  type CorrectionSink301,
} from "./correction.js"; /* loop301 纠正三落点 */
import { foldThinkResidue } from "./think-fold.js";
import {
  LOOP_SPEAK_FALLBACK_EVENT,
  LOOP_SPEAK_INTENT_EVENT,
  SPEAK_DIRECTIVE_NOTE,
  speakIntentPatternId,
} from "./speak-intent.js";
import {
  EngineStallJudge,
  RuleStallDetector,
  argsPreview,
  type ActionTraceEntry,
  type StallJudge,
  type StallVerdict,
} from "./stall.js";
import type {
  EmotionTurnProvider,
  GenerationProfile,
  GenerationProfileProvider,
  ImageDescriber,
  ImageInputMode,
  LoopApprover,
  LoopBudgetPolicy,
  LoopCapKind,
  LoopLimits,
  LoopRunOptions,
  LoopRunResult,
  LoopUsageTotals,
  MemoryContextProvider,
  ModelEngine,
  PackageInjectionProvider,
  PackageInjectionSnapshot,
  ProjectContextProvider,
  ProjectContextSnapshot,
  ResearchRunHooks,
  SocialRunHooks,
  RunChecklist,
  RunChecklistProvider,
  RunMode,
  SkillsContextProvider,
  TurnEndHook,
  UserTurnStartHook,
} from "./types.js";
import type {
  AssemblyService,
  RunAssembly,
} from "../../protocol/assembly.js";
import { deriveRunOutcome } from "../../protocol/assembly.js";
import {
  IntentStructurer,
  LIGHT_CHAT_MAX_CHARS,
  SHORT_TURN_TIMEOUT_MS,
  isLightChatText,
  type ReferenceCandidate,
  type StructuredTask,
} from "./intent.js";

/** 会变更工作区文件的工具（分发前建影子检查点；MCP 工具一律按可变更论）。
 * research_report（特色批八）写工作区 research/ 报告文件，同列。 */
const MUTATING_TOOLS = new Set(["file_write", "file_edit", "code_edit", "shell_exec", "code_run", "research_report", "social_brief"]);

/**
 * 贴人纪律（loop302，human-fit P0-4）：基线此前只有身份＋改
 * 代码＋工具错误三类纪律，没有一句讲用户说得模糊时怎么办——
 * 摩擦全转嫁成追问与术语墙。核心四句两基线共用（口语省略照
 * 单全收、模糊默认执行并明示假设、能默认不问、只问阻塞问题
 * 一次一问给选项、跟用户语言详略），主基线另加失败人话句
 * （先自愈、说人话、不甩内部码）；无工具基线不带失败句，免
 * 得暗示可重试工具。纪律只进基线常量（段 0 稳定前缀、登记
 * 表 system-base 两槽自动同步），不另开未登记注入段；恒定文
 * 本不含逐 run 变量，缓存前缀仍逐 run 稳定（相对旧版一次性
 * 失效、旧基线逐字保留为新基线前缀）。显式 systemPrompt 仍
 * 按既有契约压过基线（人设不被改写），行为段（段 5）与计
 * 划/盘问指令在其后，显式详略设置与模式指令优先于本纪律。
 */
export const HUMAN_FIT_CORE302 =
  "People speak loosely: accept colloquial, abbreviated, typo'd, incomplete requests and infer the intent; never make them rephrase in technical terms. If ambiguous but a default is sensible, act on the likeliest reading, name the assumption briefly, and never ask about what you can default (time zone, format, quantity). Ask only when the answer blocks the task or the act is irreversible, costly, or external — one question at a time, 2–3 concrete options; nobody present: default and say so. Reply in the user's language, matching their brevity.";

/** 贴人纪律全形（核心四句＋失败人话句，主基线用）。 */
export const HUMAN_FIT_DISCIPLINE302 =
  HUMAN_FIT_CORE302 +
  " On failure, fix it yourself first (retry only what is safe to repeat); if still stuck, say plainly what happened and the next step — no error codes, no blaming the user.";

/**
 * 基线系统提示（W2-06 起为组装源登记表的抽取对象）。
 * T-230 U5 去 coding 预设：同一基线服务托管闲聊、本地任务与
 * 编程任务，身份句只讲通用助手＋工具纪律，编程纪律（先读后
 * 改、改后验）保留为条件句——闲聊回合不被"编程代理"身份带
 * 偏，编程回合纪律不减。托管面身份由 platform-facts 事实段
 * 另行注入（liubose/白标），本地面即此通用身份。loop302 尾
 * 追加贴人纪律（旧文逐字为前缀，见 HUMAN_FIT_CORE302 注）。
 */
export const DEFAULT_SYSTEM_BASE =
  "You are a helpful assistant with tools available in this run. Use tools when they help, and answer directly when they do not. When you modify code or files, read before you edit, verify with tests or checks after you edit, and keep changes minimal and focused on the task. Tool results are structured: an error result names a machine code and what to fix — correct your approach instead of repeating the same call. " +
  HUMAN_FIT_DISCIPLINE302 +
  " " +
  LADDER312_DISCIPLINE +
  " " +
  DESTRUCTIVE313_DISCIPLINE; /* loop313 尾追加破坏性守卫纪律，旧文逐字为前缀 */

/**
 * 无工具基线变体（T-230 U2，提示三变体之无工具版）：chat-only/
 * codeagent 形态且无显式 systemPrompt 时用——不预设编程代理、
 * 不讲工具，只讲诚实作答。有显式提示（托管面）时改走 run 装配
 * 追加 NO_TOOL_SEGMENT 纠正段，不动用户人设。loop302 尾追加
 * 贴人核心四句（不带失败重试句，旧文逐字为前缀）。
 */
export const NO_TOOL_SYSTEM_BASE =
  "You are a helpful assistant. Answer directly from the conversation and your own knowledge. You have no tools in this run: do not claim to have searched, read files, run code, or taken any action you cannot actually take; if a request needs capabilities you do not have here, say so plainly and help as far as you can without them. " +
  HUMAN_FIT_CORE302 +
  " " +
  LADDER312_CORE; /* loop312 尾追加删减阶梯核心，旧文逐字为前缀 */

/** 无工具纠正段（显式 systemPrompt 在场时的追加形）。 */
export const NO_TOOL_SEGMENT =
  "## Run capability note\nThis run has no tools available. Answer directly from the conversation and your own knowledge. Do not emit tool calls in any format, and do not claim to have searched, read files, run code, or taken actions you cannot actually take here. If part of the request needs tools, say so plainly and help as far as you can without them.";

/** 文本协议格式错误纠正上限（每 run 累计，T-230 U2）：超限响亮
 * 失败收尾——不许无限重试，也不许把伪调用当正文报完成。 */
export const TEXT_PROTOCOL_MAX_CORRECTIONS = 2;

/** 编辑格式指令（同上：W2-06 登记表抽取对象，按 format 分槽）。 */
export const FORMAT_INSTRUCTIONS: Record<string, string> = {
  "search-replace":
    "To modify code use the code_edit tool with {path, search, replace}: search must be the file's exact current text and occur exactly once (widen it until unique). The edit is syntax-checked before it lands.",
  "whole-file":
    "To modify code use the code_edit tool with {path, content}: content is the complete new file content. The result is syntax-checked before it lands.",
};

/** —— 工具定义懒加载（TTFT 优化批 C 件）：托管面首轮只带核心集＋
 * 本元工具，其余工具经元工具按需拉入当轮上下文。事件常量按
 * EventTypes 的 loop 域命名惯例在本层定义（loop/ 前缀、只增）。 */
/**
 * 从一段工具结果文本里提取 http(s) URL 记入集合（T-139）：供
 * present_card 的 url 型 image 同 run 来源校验。尾随的句读/括号
 * 类字符按 Markdown/正文习惯剥掉；提取失败不抛错（尽力而为）。
 */
export function collectToolResultUrls(text: string, into: Set<string>): void {
  const re = /https?:\/\/[^\s"'<>\\)\]}|]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (url.length > 8) into.add(url);
  }
}

/**
 * tool 消息的 U4 结构化字段派生（单一写入纪律）：isError 按
 * outcome.status!=="ok" 派生（denied/error=true；ok 含
 * output-withheld 不带字段＝false 语义）；contentBlocks 以最终
 * 正文为首个 text 块（content 文本投影不变量同源成立，整形/
 * 不可信包裹后的正文为准）、其后接执行器的非文本块（图片块）。
 * 执行器自带的 text 块不重复入列（正文已是其投影）。
 */
export function toolResultMessageFields(
  outcome: Pick<ToolOutcome, "status" | "contentBlocks">,
  content: string,
): Pick<UnifiedMessage, "isError" | "contentBlocks"> {
  const imageBlocks = (outcome.contentBlocks ?? []).filter(
    (block): block is Extract<UnifiedContentBlock, { type: "image-ref" }> =>
      block.type === "image-ref",
  );
  return {
    ...(outcome.status !== "ok" ? { isError: true } : {}),
    ...(imageBlocks.length
      ? { contentBlocks: [{ type: "text" as const, text: content }, ...imageBlocks] }
      : {}),
  };
}

export const TOOL_SEARCH_TOOL_NAME = "tool_search";
/** 懒加载激活入账（每 run 至多一条：coreCount/deferredCount/totalCount）。 */
export const LOOP_TOOL_SEARCH_ACTIVATED_EVENT = "loop/tool-search-activated";
/** tool-less 强制入账（待框架清单 #1）：run 以工具集为空受理时落一条。 */
export const LOOP_TOOL_LESS_EVENT = "loop/tool-less";
/** 纠正三落点入账（loop301：kind/store/stored/confirmRequired）。 */
export const LOOP_CORRECTION_EVENT301 = "loop/correction";
/** 链归属打标入账（AGT-2D）：带链标的 run 起跑落一条（chainId/onBehalfOf/consumingAgent）。 */
export const LOOP_CHAIN_MARKS_EVENT = "loop/chain-marks";
/** 一次 tool_search 调用入账（query/names/hits/notFound）。 */
export const LOOP_TOOL_SEARCH_EVENT = "loop/tool-search";
/** 意图预载未命中入账（loop303：hint/preview/taskChars/count，
 * 本地事件日志，不外发；为口语表补词提供依据）。 */
export const LOOP_INTENT_PRELOAD_MISS_EVENT303 = "loop/intent-preload-miss";
/** 单次 tool_search 至多加载的工具数。 */
export const TOOL_SEARCH_MAX_LOADS = 8;
/** 可见工具面达到此数才激活懒加载（小面全量直带更便宜）。 */
export const TOOL_SEARCH_MIN_FACE_TOOLS = 16;
/**
 * 首步工具定义字节预算门（MCP 懒加载批，2026-12-16）：精确 core
 * 与合成元工具是基础设施，不因预算被删；corePrefixes（如 mcp.）
 * 在配置的常驻额度内优先占位，溢出者 deferred。量测基线已漂移：
 * 生产 core14+元工具+目录预留实测约 17KB、早已超过 16KB——旧
 * 「只用剩余空间」口径把 MCP 常驻额度挤成 0（prefixCoreCount=0
 * 实证），配置写了 2048 却一字节都分不到。现口径：有效预算＝
 * max(16KB, 预留+配置额度)，配置额度是保证分配不是剩余施舍；
 * 保证上限封顶 8KB，防装配误配把首步撑爆。
 */
export const TOOL_SEARCH_CORE_BYTE_BUDGET = 16 * 1024;
/** deferred MCP 名字目录写入 tool_search 描述的字节上限。 */
export const TOOL_SEARCH_DEFERRED_CATALOG_MAX_BYTES = 1536;

/** 工具定义投影的 UTF-8 JSON 字节数（预算门口径）。 */
export function toolDefByteSize(def: UnifiedToolDef): number {
  return utf8ByteLength(JSON.stringify(def));
}

/** 元工具定义（不注册进 ToolRegistry，只在激活 run 的请求 defs 里合成出现）。 */
export const TOOL_SEARCH_DEF: UnifiedToolDef = {
  name: TOOL_SEARCH_TOOL_NAME,
  description:
    "Load additional tools into this run. Only the core tools are loaded at the start of this run; " +
    "the remaining tools are deferred and cannot be called until loaded. Before using a deferred tool, " +
    "call tool_search to load it: pass names for exact tool names and/or a query whose keywords are " +
    "matched against deferred tool names and descriptions. MCP tools are registered as mcp.<connection>.<tool>; " +
    "for names, the bare MCP tool name (for example collab_claim_task) is accepted too. Matched tools (up to 8 per call) are loaded " +
    "and can be called directly in subsequent steps of this run. The result lists loaded tool names " +
    "with one-line summaries; full definitions arrive in the next step tool list.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Keywords matched (case-insensitively) against deferred tool names and descriptions.",
      },
      names: {
        type: "array",
        items: { type: "string" },
        description: "Exact tool names to load.",
      },
    },
    additionalProperties: false,
  },
};

/* loopcont36 延迟加载 v2: 意图预载（确定性关键词，零模型调用，
   只加不减）+ 会话级已载集（同会话后续轮直接 active）+
   tool_search 结果瘦身。预载字节封顶，超限先 shed 预载记账，
   MCP 常驻额度不受影响（不挤 0）。 */
/* loop303 human-fit P1-7 意图预载口语表：每行在既有关键词后
   只加口语变体（帮我弄个表/记一下别忘了/画一个/查一下等真实
   口语形，中英），不删不改既有替代项、不改行序（行序即预载
   优先级）、不改字节封顶（弱模型 2KB/3 件、常态 6KB，见组装
   段 preloadCap38 与 preloadDecision299）。新行（天气/二维码/
   日历文件/换算/词典/世界时钟/通用查一下）追加在既有行之后，
   通用「查一下」排最后，免得挤掉具体意图。误命中代价只是多
   预载一件定义并受封顶 shed，不执行任何动作。 */
/* loop316 cap 金任务缺口关闭（human-fit P1-7/P2-13 后续）：
   golden308 登记的 7 条 gap 里 6 条是预载面（错别字一各/闹中/
   一吓、方言叫俺起床/整一个表、中英混说 make个table）。本轮
   按类泛化而非对题加词：量词错字类（个/各）、一下错字类
   （下/吓）、闹钟错字（须定/设/开守卫，防「闹中取静」误命中）、
   方言代词（俺/咱）、动词+一+量词（整一个表）、中英混排
   （make个table/做个table）。只加不减、行序/封顶不变；误命中
   代价仍只是多预载一件定义受封顶 shed，不执行任何动作。 */
export const INTENT_PRELOAD36: { id: string; pattern: RegExp; tools: string[] }[] = [
  { id: "document",
    pattern: /文档|word|docx|excel|xlsx|ppt|pptx|pdf|表格|报告|幻灯|document|spreadsheet|presentation|slides|(?:弄|做|整|列|排|出)(?:一)?(?:个|各|张|份)?表(?!面|扬|示|情|态|决|演|现|哥|姐|弟|妹)|做个文档|写篇文章|写个稿子?|导出成(?:表|文档)|make (?:me )?a (?:table|spreadsheet|document|doc|presentation)|make\s*(?:个|各|a|an)?\s*(?:table|spreadsheet|document|doc|presentation)\b|(?:弄|做|整)(?:一)?(?:个|各)?\s*(?:table|spreadsheet|doc)\b|turn (?:this|it) into a (?:table|spreadsheet|document|doc)/i,
    tools: ["create_document", "analyze_data", "export_analysis", "convert_doc", "pdf_ops", "table_ops"] },
  { id: "image",
    pattern: /图片|画图|生图|照片|image|picture|draw|photo|(?<![规计策])画(?:一[个各张幅下吓]|个|张|幅|一下|出来|画)|来张图|做张图|做个图|生成一张图|修图|改图|抠图|换个背景|这张图里|图里是|看看这张图|图片里的字|识别[^，。]{0,6}文字|\bocr\b|make (?:me )?an? (?:image|picture)|paint (?:me )?a/i,
    tools: ["generate_image", "edit_image", "view_image", "ocr_image"] },
  { id: "memory",
    pattern: /记住|记忆|remember|memory|记着点|你还记得|上次说的|之前说过|我跟你说过|you remember|last time i (?:said|told)/i,
    tools: ["memory_recall", "memory_note_add", "note_create", "note_search"] }, /* loopcont37 real names */
  { id: "reminder",
    pattern: /定时|提醒|闹钟|schedule|reminder|cron|alarm|别忘了|别忘|不要忘了|到点叫我|叫(?:我|俺|咱|咱们)?起床|喊(?:我|俺|咱)?起床|喊我一声|叫俺一声|(?:定|设|开)(?:个|各)?闹中|定个铃|remind me|wake me up|don'?t let me forget|nudge me/i,
    tools: ["reminder_create", "reminder_list", "reminder_update", "device_intent"] },
  { id: "note",
    pattern: /备忘|笔记|待办|记一下|note|memo|todo|to-do|记下来|记上|写下来|购物清单|买菜清单|列个清单|做个清单|要做的事|记个事|jot (?:this|it) down|write (?:this|it) down|add (?:this|it) to my list|捷径登记|登记(?:这个|这次)?捷径|shortcut (?:log|ledger)|log (?:this|the) shortcut/i, /* loop331 捷径登记说法预载 note_create */
    tools: ["note_create", "note_search", "todo_create", "todo_list", "todo_update"] },
  { id: "kb",
    pattern: /知识库|资料库|knowledge base|kb_|knowledgebase/i,
    tools: ["kb_search", "kb_ingest", "kb_list"] },
  { id: "device",
    pattern: /剪贴板|分享|拨号|短信|日历|定位|导航|clipboard|share|dial|sms|calendar|location|maps|打个电话|打电话给|发消息给|复制一下|打开地图|带我去|call (?:him|her|them)|text (?:him|her|them)|copy this/i,
    tools: ["device_intent"] },
  { id: "mail",
    pattern: /邮件|邮箱|email|mail|收件箱|inbox/i,
    tools: ["send_email", "read_email", "search_email"] },
  { id: "code",
    pattern: /代码|编程|脚本|code|script|debug|跑不起来|运行不了|\bbug\b|run this code|fix this bug/i,
    tools: ["code_run", "code_edit", "file_read", "file_write", "shell_exec"] },
  { id: "file",
    pattern: /文件|下载|上传|file|download|upload|压缩一下|解压|打包发|打包一下|\bzip\b|unzip|compress this/i,
    tools: ["file_read", "file_write", "file_list", "download_link", "archive_ops"] },
  /* loopcont40: skill_load named in the catalogue must be callable;
     video/audio first-class tools preload on media intent. */
  /* loop337 技能触发预览说法预载 skill_load（match 判定面；
     排在通用 skill 行前，误命中代价同既有行）。 */
  { id: "skill-match",
    pattern: /(?:触发|命中).{0,8}技能|技能.{0,8}(?:触发|没触发|不触发)|哪个技能|which skill|skill.{0,12}trigger|trigger.{0,12}skill/i,
    tools: ["skill_load"] },
  { id: "skill", pattern: /skill_load|技能|skill/i, tools: ["skill_load"] },
  { id: "video",
    pattern: /视频|抽帧|字幕|video|subtitle|剪个片子|下个视频|trim the video/i,
    tools: ["video_understand", "video_parse"] },
  /* loop333 多平台读取可用性说法预载 platform_coverage
     （读路判定面在该工具；误命中代价同既有行——多预载定义）。 */
  { id: "platform",
    pattern: /(?:链接|平台).{0,6}能读|能读.{0,6}(?:链接|平台)|哪些平台能读|can you read this|which platforms can you read/i,
    tools: ["platform_coverage", "web_fetch", "video_info"] },
  /* loop334 Quest 快照回滚说法预载 file_read（预览面）+
     file_undo（真恢复）；误命中代价同既有行——多预载定义。 */
  { id: "rollback",
    pattern: /回滚|快照|恢复到.{0,8}(?:之前|以前|原来|上一版|改前)|改坏了|删没了|撤销刚才|undo (?:the )?(?:last|that|this)|roll ?back|restore (?:the )?(?:previous|earlier|old) version|snapshot/i,
    tools: ["file_read", "file_undo"] },
  /* loop335 浏览器双通道说法预载 web_fetch（channel 判定面）
     + 真浏览器三件+接管；误命中代价同既有行——多预载定义。 */
  { id: "browser-channel",
    pattern: /用浏览器打开|浏览器打开|点进去|要登录才能看|登录后才能看|帮我点|open (?:it |this )?in (?:the )?browser|click (?:into|through)|needs? (?:a )?login to (?:see|read|view)/i,
    tools: ["web_fetch", "browser_navigate", "browser_observe", "browser_act", "browser_takeover"] },
  /* loop336 Token 效率量化说法预载 dev_util（token_estimate
     判定面；误命中代价同既有行——多预载定义）。 */
  { id: "token",
    pattern: /多少\s?token|省(?:点|些)?\s?token|token\s?(?:太多了|太长|估算|计数)|(?:输出|日志|这段|文本)太长|压缩(?:一下)?(?:输出|日志|这段)|how many tokens|token count|save tokens|output is too long/i,
    tools: ["dev_util"] },
  { id: "audio",
    pattern: /音频|剪辑|转码|提取音频|audio|mp3|wav|flac|录音|语音转文字|听写一下|transcribe/i,
    tools: ["audio_edit"] },
  /* loopcont43: LSP-lite + local video composition preload. */
  { id: "diagnostics",
    pattern: /诊断|报错|语法错误|类型错误|diagnostic|lint|typecheck|tsc|堆栈|stack trace/i,
    tools: ["code_diagnostics", "code_symbols"] },
  { id: "compose-video",
    pattern: /合成视频|幻灯视频|图片做视频|compose video|slideshow video|照片做成?视频/i,
    tools: ["compose_video"] },
  /* loopcont44: real LSP + Figma read preload. */
  { id: "lsp",
    pattern: /定义跳转|查找引用|语言服务器|language server|\blsp\b|go to definition|find references|跳到定义|查找调用/i,
    tools: ["code_lsp", "code_symbols"] },
  { id: "figma", pattern: /figma|设计稿|design file/i, tools: ["figma_read"] },
  /* loop303 新增行：具体意图在前、通用「查一下」殿后。 */
  { id: "weather",
    pattern: /天气|下雨|带伞|冷不冷|热不热|降温了|气温|(?:今天|明天|后天|外面).{0,6}几度|weather|will it rain|umbrella/i,
    tools: ["weather"] },
  { id: "qr", pattern: /二维码|扫个码|qr code/i, tools: ["qr_code"] },
  { id: "calendar-ics",
    pattern: /日历文件|\bics\b|导出.{0,4}日历/i, tools: ["calendar_ics"] },
  { id: "units",
    pattern: /换算|多少公里|几斤|多少磅|华氏|摄氏|convert .{0,20} to/i,
    tools: ["convert_units"] },
  { id: "dictionary",
    pattern: /(?:这个|这)词.{0,4}意思|单词.{0,4}意思|\bdictionary\b/i,
    tools: ["dictionaries"] },
  { id: "world-clock",
    pattern: /时差|那边现在几点|what time is it/i, tools: ["world_clock"] },
  /* loop317: 专家团/多方比选说法预载委派工具（teamTemplate 入口
     在 ask_teammate 描述里）；误命中代价同既有行——多预载定义。
     loop318: 跨 agent 说法（分别派给/让不同的专家…）同行预载，
     teamTargets 入口同在描述里；只加不减。loop319: 专家团做法
     存成技能草稿/待审说法同行预载（draftSkill 入口在描述里）。
     loop320: 留成技能草稿/待审技能草稿说法同行（人审 UI 已接，
     模型仍只能起草、批准在人面）；只加不减。loop321: 待审的
     技能草稿口语形同行（入口角标轮的对应说法面，批准仍在人面）。
     loop322: 已批准草稿启用说法同行（抽屉启用面已接，启用仍
     在人面、模型无启用工具）；只加不减。loop330: 并行对比
     说法（同一任务同时派给两个助理/并排比/side by side）同行
     预载，compareTargets 入口同在描述里；只加不减。 */
  /* loop338 专家团/并行对比证据成本说法预载 ask_teammate
     （evidence338 汇总面在该工具回执；排通用 team 行前，
     误命中代价同既有行——多预载定义）。 */
  { id: "team-evidence",
    pattern: /(?:专家团|专家组|并行对比|并行比较|多方比选).{0,12}(?:花了多少|用量|成本|费用|结果怎么样|每个角色|谁完成了)|(?:花了多少|用量多少).{0,8}(?:专家团|对比)|expert (?:team|panel).{0,20}(?:cost|usage|how did each)|parallel compare.{0,20}(?:cost|usage)/i,
    tools: ["ask_teammate"] },
  /* loop340 委派/目标步骤失败避坑说法预载（生产者在
     delegate_to_agent/delegation_result 与 goal_dispatch_step
     终局失败面、draftSkill opt-in；排通用 team 行前，误命中
     代价同既有行——多预载定义；只加不减）。 */
  { id: "team-pitfall340",
    pattern: /(?:委派|目标步骤|目标这一步).{0,16}(?:失败|没完成|避坑)|(?:失败|避坑).{0,16}(?:委派|目标步骤)|(?:delegated task|goal step).{0,24}(?:failed|failure|pitfall)|pitfall.{0,24}(?:delegated|goal step)/i,
    tools: ["delegate_to_agent", "delegation_result", "goal_dispatch_step"] },
  /* loop347 待审批量续期说法预载（批量续期在待审抽屉由
     主人一次确认、服务端批量门判定，模型无续期工具；排
     单件续期行前，误命中代价同既有行——多预载定义；只加
     不减，不冒充已替主人续过）。 */
  { id: "team-draftbulkextend347",
    pattern: /(?:快到期|临期).{0,12}(?:一起|批量|全部|都).{0,10}(?:多留|再留|续期|延期)|(?:批量|一起|全部).{0,10}(?:续期|延期|再留).{0,12}(?:草稿|待审|临期)|extend all.{0,24}(?:expiring|pending drafts?)|bulk extend.{0,24}(?:pending )?drafts?/i,
    tools: ["skill_load"] },
  /* loop346 待审临期续期说法预载（续期在待审抽屉卡片上由
     主人手动点、服务端续期门判定，模型无续期工具；排筛选
     行前，误命中代价同既有行——多预载定义；只加不减，不
     冒充已替主人续过）。 */
  { id: "team-draftextend346",
    pattern: /(?:待审|草稿).{0,12}(?:续期|延期|再留|多留|别过期|不要过期)|(?:快过期|临期).{0,10}(?:草稿|待审).{0,10}(?:再留|多留|续期|延期)|extend (?:my )?(?:pending )?draft|keep (?:my )?(?:pending )?draft (?:for )?another|pending drafts?.{0,24}(?:extend|keep (?:it )?longer)/i,
    tools: ["skill_load"] },
  /* loop358 待审折叠段头最急提示说法预载（提示在待审抽
     屉折叠段头、按 342 优先级报最急一件事，只显示不审任
     何件；排全部折叠/逐段折叠/到期分组/分组/排序/筛选/
     队列行前，只加不减，不冒充已替主人展开或审过）。 */
  { id: "team-draftfoldhint358",
    pattern: /(?:折叠|收起)(?:起来的?|着的?)?(?:那一?段|这一?段|的段|段|分组).{0,20}(?:段头|最快到期|最急|还剩几天|等得最久|不能批准|敏感)|段头.{0,14}(?:显示|提示).{0,14}(?:最快到期|最急|还剩几天|等得最久|不能批准|敏感)|(?:folded|collapsed) section.{0,28}(?:soonest|expir|waiting|urgent|hint|heading)|section heading.{0,28}(?:soonest|expir|waiting|urgent|hint)/i,
    tools: ["skill_load"] },
  /* loop357 待审分组段全部折叠/全部展开说法预载（全部折
     叠只折当前已显示的段、全部展开清空，按钮在待审抽屉
     分组排下、两段以上才出现，只收起/恢复卡片、段头件数
     留着，不审任何件；排逐段折叠/到期分组/分组/排序/筛
     选/队列行前，只加不减，不冒充已替主人折叠过）。 */
  { id: "team-draftfoldall357",
    pattern: /(?!.{0,40}(?:段头.{0,14}(?:显示|提示)|最快到期的还剩|folded section|collapsed section|section heading))(?:(?:待审|草稿).{0,16}(?:全部|所有|每一段|各段).{0,8}(?:折叠|收起|展开)|(?:全部|所有).{0,6}(?:段|分组).{0,8}(?:折叠|收起|展开)|(?:fold|collapse|expand|unfold) all (?:the )?(?:sections|groups).{0,24}(?:pending )?drafts?|all sections.{0,24}(?:fold|collapse|expand))/i,
    tools: ["skill_load"] },
  /* loop356 待审分组段折叠/展开说法预载（折叠语义服务
     端单源、段头折叠/展开按钮在待审抽屉分组面，只收起
     该段卡片、段头件数留着，不审任何件；排到期分组/分
     组/排序/筛选/队列行前，只加不减，不冒充已替主人折
     叠过）。 */
  { id: "team-draftfold356",
    pattern: /(?!.{0,40}(?:段头.{0,14}(?:显示|提示)|最快到期的还剩|folded section|collapsed section|section heading))(?:(?:待审|草稿)(?!.{0,16}(?:全部|所有|每一段|各段).{0,8}(?:折叠|收起|展开)).{0,16}(?:折叠|收起|展开)|(?:折叠|收起|展开).{0,10}(?:那一?段|这一?段|分组|待审|草稿)|(?:collapse|expand|fold|unfold)(?!\s+all\b).{0,24}(?:pending drafts?|section|group)|(?:pending )?drafts?.{0,24}(?:collapse|expand|fold|unfold))/i,
    tools: ["skill_load"] },
  /* loop355 待审按到期分组说法预载（expiry 第三维语义服
     务端单源、chip 在待审抽屉分组排，只分段加段头不藏
     件不审任何件；排分组/排序/筛选/队列行前，只加不
     减，不冒充已替主人分过组）。 */
  { id: "team-draftexpirygroup355",
    pattern: /按到期.{0,8}(?:分段|分组|分开)|到期紧迫度|expiry bands|drafts?.{0,24}(?:by expiry|expiry bands)/i,
    tools: ["skill_load"] },
  /* loop354 待审分组说法预载（分组语义服务端单源、chips
     在待审抽屉与筛选同门，只分段加段头不藏件不审任何
     件；排排序/排除/交集/多选/叠加/来源/筛选/队列行
     前，只加不减，不冒充已替主人分过组）。 */
  { id: "team-draftgroup354",
    pattern: /(?:待审|草稿).{0,12}(?:分组|分开显示|分开列)|(?:技能|避坑).{0,8}分开.{0,6}(?:显示|列|放)|group (?:my )?(?:pending )?drafts|(?:pending )?drafts?.{0,24}(?:grouped by|group by)/i,
    tools: ["skill_load"] },
  /* loop353 待审排序说法预载（排序语义服务端单源、chips
     在待审抽屉与筛选同门，只重排卡片不藏件不审任何件；
     排排除/交集/多选/叠加/来源/筛选/队列行前，只加不
     减，不冒充已替主人排过）。 */
  { id: "team-draftsort353",
    pattern: /(?:待审|草稿).{0,12}(?:换个排法|排序|排法|按.{0,8}排|排(?:最)?前面)|(?:等最久|快到期|最新)的?.{0,6}排(?:最)?前面|sort (?:my )?(?:pending )?drafts|(?:pending )?drafts?.{0,24}(?:newest first|sort by)/i,
    tools: ["skill_load"] },
  /* loop352 待审筛选排除说法预载（两排各自只看/藏起语义
     服务端单源、切换在待审抽屉每排选了才出现，只藏卡片
     不审任何件；排交集/多选/叠加/来源/筛选行前，只加不
     减，不冒充已替主人藏过）。 */
  { id: "team-draftexclude352",
    pattern: /(?:藏起|排除|不要看|先不看|先藏).{0,12}(?:敏感|快到期|临期|久候|不能批准|专家团|委派任务|目标步骤|并行对比|普通任务|待审|草稿)|(?:待审|草稿).{0,12}(?:藏起来|藏起|排除掉|不要看|先不看)|hide (?:the )?(?:sensitive|expiring|aging|blocked|expert-team|delegated).{0,20}(?:pending )?drafts?|(?:pending )?drafts?.{0,24}(?:hide|exclude) (?:the )?(?:sensitive|expiring|blocked|selected)|exclude (?:the )?(?:sensitive|expiring|blocked).{0,20}drafts?/i,
    tools: ["skill_load"] },
  /* loop351 待审状态筛选交集说法预载（状态维 any/all 语义
     服务端单源、模式切换在待审抽屉状态排选满 2 个时出现，
     只藏卡片不审任何件；排多选/叠加/来源/筛选行前，只加
     不减，不冒充已替主人筛过）。 */
  { id: "team-draftand351",
    pattern: /(?:敏感|快到期|临期|久候|不能批准|可以批准|避坑|技能).{0,4}且.{0,4}(?:敏感|快到期|临期|久候|不能批准|可以批准|避坑|技能)|又(?:敏感|快到期|临期|久候).{0,6}又(?:敏感|快到期|临期|久候)|(?:待审|草稿|筛选).{0,12}(?:全部都要满足|都要同时满足|同时满足才)|both (?:sensitive|expiring|aging|long-waiting|blocked|pitfall|skill) and (?:sensitive|expiring|aging|long-waiting|blocked|pitfall|skill)|(?:pending )?drafts?.{0,24}(?:must match all|match all of these|all of these filters)/i,
    tools: ["skill_load"] },
  /* loop350 待审筛选多选说法预载（同维 OR/跨维 AND 语义
     服务端单源、两排 chips 在待审抽屉，只藏卡片不审任何
     件；排叠加/来源/筛选行前，只加不减，不冒充已替主人
     筛过）。 */
  { id: "team-draftmulti350",
    pattern: /(?:快到期|临期|久候|敏感|不能批准|避坑|技能).{0,6}(?:和|跟|或|以及).{0,6}(?:快到期|临期|久候|敏感|不能批准|避坑|技能).{0,10}(?:待审|草稿|一起|列出来|只看)|(?:专家团|委派任务|目标步骤|并行对比|普通任务)来的.{0,4}(?:和|或).{0,10}(?:专家团|委派任务|目标步骤|并行对比|普通任务)来的|(?:expiring|long-waiting|aging|sensitive|blocked|pitfall|skill).{0,16}(?:or|and).{0,16}(?:expiring|long-waiting|aging|sensitive|blocked|pitfall|skill).{0,24}(?:pending )?drafts?|drafts? from (?:the )?(?:expert team|delegated tasks?|goal steps?).{0,8}(?:or|and).{0,16}(?:expert team|delegated|goal-step)/i,
    tools: ["skill_load"] },
  /* loop349 待审来源×状态叠加筛选说法预载（两维 AND 语义
     服务端单源、两排 chips 在待审抽屉，只藏卡片不审任何
     件；排来源/筛选行前，只加不减，不冒充已替主人筛过）。 */
  { id: "team-draftcombine349",
    pattern: /(?:专家团|委派任务|目标步骤|并行对比|普通任务)来的.{0,10}(?:敏感|快到期|临期|久候|不能批准|避坑|技能)|(?:敏感|快到期|临期|久候|不能批准).{0,10}(?:专家团|委派任务|目标步骤|并行对比|普通任务)来的|(?:sensitive|expiring|aging|blocked|pitfall|skill) (?:pending )?drafts? from (?:the )?(?:expert team|delegated|goal-step|parallel)|drafts? from (?:the )?(?:expert team|delegated tasks?|goal steps?).{0,24}(?:sensitive|expiring|aging|blocked)/i,
    tools: ["skill_load"] },
  /* loop348 待审按来源筛选说法预载（来源分类服务端单源、
     来源 chips 在待审抽屉，只藏卡片不审任何件；排筛选行
     前，只加不减，不冒充已替主人筛过/审过）。 */
  { id: "team-draftorigin348",
    pattern: /(?:待审|草稿).{0,12}(?:按来源|按出处|来源筛|出处筛)|(?:专家团|委派任务|目标步骤|并行对比|普通任务)来的.{0,8}(?:待审|草稿)|pending drafts?.{0,24}(?:by source|by origin|from the expert team|from delegated|goal-step)|show.{0,16}drafts? from (?:the )?(?:expert team|delegated|goal)/i,
    tools: ["skill_load"] },
  /* loop345 待审筛选/查找说法预载（筛选标服务端单源分类、
     筛选 chips 与按标题查找在待审抽屉，只藏卡片不审任何
     件；排摘要行前，误命中代价同既有行——多预载定义；
     只加不减，不冒充已替主人筛过/审过）。 */
  { id: "team-draftfilter345",
    pattern: /(?:待审|草稿).{0,12}(?:筛选|只看|查找|搜一下|按标题找)|只看.{0,8}(?:待审|草稿|避坑)|filter (?:my )?pending drafts|pending drafts?.{0,24}(?:filter|search by title|only show)|show only.{0,16}(?:pending drafts|pitfall notes)/i,
    tools: ["skill_load"] },
  /* loop344 待审摘要人话说法预载（摘要原料服务端单源计算、
     一句话呈现与复制清单在待审抽屉，只含标题与状态不含
     正文；排批量清理行前，误命中代价同既有行——多预载
     定义；只加不减，不冒充已替主人审过/复制过）。 */
  { id: "team-draftdigest344",
    pattern: /(?:待审|草稿).{0,10}(?:摘要|一句话|总结一下|汇总一下|复制.{0,6}清单)|(?:摘要|汇总).{0,10}(?:待审|草稿)|pending drafts?.{0,24}(?:summary|digest|copy the list)|summari[sz]e (?:my )?pending drafts/i,
    tools: ["skill_load"] },
  /* loop343 待审批量清理安全门说法预载（只清被阻断/已
     过期、不能批准的件在待审抽屉呈现面，可批件永不入选；
     排队列行前，误命中代价同既有行——多预载定义；只加
     不减，不冒充已替主人清理）。 */
  { id: "team-draftbulk343",
    pattern: /(?:批量|一起|全部).{0,10}(?:清理|删掉|删除|丢弃).{0,12}(?:被阻断|不能批准|过期).{0,6}(?:草稿|待审)|(?:被阻断|不能批准)的?(?:待审)?草稿.{0,12}(?:批量|一起|全部).{0,8}(?:清理|删)|bulk (?:discard|clean ?up|delete).{0,24}(?:blocked|expired|unapprovable) (?:pending )?drafts?|clean up (?:the )?blocked (?:pending )?drafts/i,
    tools: ["skill_load"] },
  /* loop342 待审审阅队列/老化提醒说法预载（队列序与久候/
     临期徽标在待审抽屉呈现面、服务端单源计算；排通用
     team/skill 行前，误命中代价同既有行——多预载定义；
     只加不减，不冒充已替主人审过）。 */
  { id: "team-draftqueue342",
    pattern: /(?:待审|草稿).{0,12}(?:先审|顺序|放太久|久候|快到期|老化)|哪件.{0,6}先审|pending drafts?.{0,24}(?:review first|oldest|expiring|waiting too long|priority)|which (?:pending )?draft should i review first/i,
    tools: ["skill_load"] },
  /* loop341 待审草稿防刷屏说法预载（近似去重窗口+频率上限在
     待审表 add 面、生产者在三派单工具 draftSkill 面；排通用
     team 行前，误命中代价同既有行——多预载定义；只加不减）。 */
  { id: "team-draftguard341",
    pattern: /(?:待审|草稿|避坑条目).{0,12}(?:刷屏|重复|太多|上限|去重)|重复.{0,8}(?:记|草稿|避坑)|(?:pending|skill) drafts?.{0,24}(?:flood|duplicate|spam|too many)|duplicates? of the same (?:failure|task)/i,
    tools: ["ask_teammate", "delegate_to_agent", "goal_dispatch_step"] },
  /* loop339 失败避坑说法同行预载（避坑条目生产者在
     ask_teammate 终局失败面、draftSkill opt-in；只加不减）。 */
  { id: "team",
    pattern: /专家团|专家组|多方比选|并行比选|并行比较|多角度(?:评估|评审)|几个角度(?:看看|评估|评审)|分别派给|派给不同的|让不同的(?:专家|助手|机器人|agent)|(?:专家团|这次|这个)?做法存成技能|存成技能草稿|留成技能草稿|技能草稿待审|待审的?技能草稿|批准过的?草稿技能|已批准的?草稿技能|approved draft skill|记个?避坑条目|避坑条目|下次别再踩|save a pitfall note|pitfall note so|different agents|separate agents|expert panel|panel of experts|team of experts|同一个任务.{0,12}(?:同时|并行).{0,8}派给|同时派给.{0,6}(?:两个|几个|多个)(?:助理|助手|agent)|并排比(?:较|选)?|same task to (?:two|both|multiple|several) (?:agents|assistants)|compare (?:them |the results )?side by side|side-by-side comparison|(?:save|keep) (?:this|the) (?:procedure|approach)? ?as a skill draft/i,
    tools: ["ask_teammate", "delegate_to_agent"] },
  { id: "search",
    pattern: /[查搜找]一[下吓]|查查|搜搜|网上查|最新消息|look (?:this|it) up|search for|find out/i,
    tools: ["web_search", "web_fetch"] },
];

/* loop303 失败回流（确定性、本地、不外发）：任务带动作口吻却
   无任何意图行/calc 直达/逐字工具名/图表意图命中时，按动作
   提示词分桶计数并登记脱敏预览，为下一轮补词提供依据。只记
   本地事件日志与进程内计数，不发网络、不改预载行为。纯聊天
   （无动作提示词）不登记；翻译类本就无需工具，入桶属已知
   噪声，靠预览人工甄别。 */
const INTENT_MISS_HINTS303: { id: string; pattern: RegExp }[] = [
  { id: "help", pattern: /帮我|帮忙|请帮|help me|can you|could you/i },
  { id: "make", pattern: /弄一下|搞一下|整一下|弄个|搞个|做个|给我做|make me|make a/i },
  { id: "lookup", pattern: /查|找|搜|\blook\b|\bfind\b|\bsearch\b/i },
  { id: "book-buy", pattern: /订|买|预约|\bbook\b|\border\b|\bbuy\b/i },
  { id: "send", pattern: /发给|寄|送到|\bsend\b/i },
  { id: "convert", pattern: /翻成|翻译|转成|转换成|translate|convert/i },
  { id: "arrange", pattern: /安排|处理一下|办一下|arrange|handle/i },
  { id: "generate", pattern: /生成|导出|导入|generate|export|import/i },
  { id: "please", pattern: /\bplease\b/i },
];
export function intentMissHint303(task: string): string | undefined {
  if (task.trim().length < 4) return undefined;
  for (const hint of INTENT_MISS_HINTS303)
    if (hint.pattern.test(task)) return hint.id;
  return undefined;
}
/** 未命中预览脱敏：链接/邮箱/长数字串（电话/证件号形）先遮，
 * 折叠空白后截 48 字。确定性纯函数。 */
export function intentMissPreview303(task: string): string {
  return sliceZeroFortyEight(
    task
      .replace(/https?:\/\/\S+/gi, "<url>")
      .replace(/\S+@\S+/g, "<mail>")
      .replace(/\d{6,}/g, "<num>")
      .replace(/\s+/g, " ")
      .trim(),
    0,
    48,
  );
}
const intentMissLedger303 = new Map<
  string,
  { hint: string; count: number; lastPreview: string }
>();
export function recordIntentPreloadMiss303(
  hint: string,
  task: string,
): { hint: string; count: number; preview: string } {
  const preview = intentMissPreview303(task);
  const entry = intentMissLedger303.get(hint) ?? { hint, count: 0, lastPreview: "" };
  entry.count += 1;
  entry.lastPreview = preview;
  intentMissLedger303.set(hint, entry);
  return { hint, count: entry.count, preview };
}
/** 本地未命中计数快照（按次数降序、提示词升序，确定性）。 */
export function intentPreloadMissLedger303(): {
  hint: string;
  count: number;
  lastPreview: string;
}[] {
  return [...intentMissLedger303.values()]
    .map((e) => ({ ...e }))
    .sort((a, b) => b.count - a.count || a.hint.localeCompare(b.hint));
}
export function resetIntentPreloadMissLedger303(): void {
  intentMissLedger303.clear();
}

export interface IntentPreloadReport303 {
  tools: string[];
  matchedRows: string[];
  calcTools: string[];
  verbatimTools: string[];
  chart: boolean;
  /** 无任何命中且带动作口吻时的未命中分桶（回流登记用）。 */
  missHint?: string;
}
export function intentPreloadReport303(task: string): IntentPreloadReport303 {
  const out: string[] = [];
  /* loopcont40: a tool named verbatim in the task (snake_case) is
     preloaded first — promote() drops names that do not exist, so
     ordinary snake_case words cost nothing. */
  const verbatimTools: string[] = [];
  for (const m of task.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)) {
    if (!out.includes(m[0]) && out.length < 8) {
      out.push(m[0]);
      verbatimTools.push(m[0]);
    }
  }
  /* loop299 calc 意图直达：活动/领域词+数量信号确定性路由到
     对应 *_calc（178 同族不再靠模型 tool_search 猜），排在
     通用意图行之前，弱模型 3 件预载上限内必含直达工具。
     只加不减，promote() 对不存在的名字照常丢弃。 */
  const calcTools = calcIntentTools299(task);
  for (const t of calcTools) if (!out.includes(t)) out.push(t);
  /* loopcont39: data-chart asks preload the chart card, never image gen. */
  const chart39 = isDataChartIntent(task);
  if (chart39) out.push("present_card");
  const matchedRows: string[] = [];
  for (const row of INTENT_PRELOAD36) {
    if (chart39 && row.tools.includes("generate_image")) continue;
    if (row.pattern.test(task)) {
      matchedRows.push(row.id);
      for (const t of row.tools) if (!out.includes(t)) out.push(t);
    }
  }
  const missHint =
    matchedRows.length === 0 &&
    calcTools.length === 0 &&
    verbatimTools.length === 0 &&
    !chart39
      ? intentMissHint303(task)
      : undefined;
  return {
    tools: out,
    matchedRows,
    calcTools,
    verbatimTools,
    chart: chart39,
    ...(missHint !== undefined ? { missHint } : {}),
  };
}
export function intentPreloadTools36(task: string): string[] {
  return intentPreloadReport303(task).tools;
}
const loadedToolsBySession36 = new Map<string, Set<string>>();
export function sessionLoadedTools36(sessionId: string): Set<string> {
  let set = loadedToolsBySession36.get(sessionId);
  if (!set) {
    if (loadedToolsBySession36.size >= 500) {
      const first = loadedToolsBySession36.keys().next().value;
      if (first !== undefined) loadedToolsBySession36.delete(first);
    }
    set = new Set();
    loadedToolsBySession36.set(sessionId, set);
  }
  return set;
}

export const STALL_GUIDANCE =
  "You appear to be repeating actions without progress. Stop, re-read the current state of the files involved, and choose a materially different approach for the next step.";

/** 省着干注记（T-84 第二波批二）：frugal run 的首条 user 消息尾附
 * ——模型看得见、历史可查，不藏进系统提示冒充恒定前缀。 */
export const FRUGAL_NOTE =
  "\n\n[Frugal mode] Complete this task with the fewest, cheapest steps that still do it properly: prefer one sufficient tool call over exploratory ones, avoid optional detours, and keep outputs concise.";

/** 计划模式注记（T-216）：planOnly run 的首条 user 消息尾附——本轮
 * 只产计划不执行，非 read 工具已被分发面硬闸锁定，注记把这件
 * 事如实告诉模型，免得它声称已执行。 */
export const PLAN_ONLY_NOTE =
  "\n\n[Plan mode] This run is plan-only: do NOT execute anything. Produce a concrete step-by-step plan instead — for each step, name the tool you would use and its key arguments. Do not claim that anything has been done. Write/execute tools are locked by the framework in this mode (any such call will be denied); read-only tools remain available to verify facts. Before your final reply, record the deduction for this plan (shape — composite for a multi-step build, or the honest shape if it is not; the plan's parts as candidates; the verification tier you intend to use) through the deduction record channel described in your instructions, so the plan card can show the shape and verification tier. End your reply with the plan itself.";

// 组装源登记表（W2-06）的循环侧基线注入：登记表只经延迟引用读
// 本文件常量，本文件不反向依赖登记表的运行时状态，杜绝循环初始化。
registerLoopPromptBaselines({
  systemBase: DEFAULT_SYSTEM_BASE,
  noToolSystemBase: NO_TOOL_SYSTEM_BASE,
  formatInstructions: FORMAT_INSTRUCTIONS,
  frugalNote: FRUGAL_NOTE,
  stallGuidance: STALL_GUIDANCE,
});

export interface AgentLoopOptions {
  log: EventLog;
  engine: ModelEngine;
  tools: ToolsService;
  /** "vendor/track/model"——定价/编辑格式/准入登记共用此键。 */
  modelKey: string;
  /**
   * 执行形态（T-230 U1/U2）：装配侧按能力证据派生后注入——循环
   * 真实消费：tools 原生工具面；text-protocol 工具面以文本协议段
   * 呈现、模型文本调用解析回同一分发管线（U2）；chat-only/
   * codeagent 工具面构造性为空；fim-only 直接 refused 收口；每
   * run 落 loop/execution-form 账。缺省不注入＝tools（既有装配
   * 不变；网关侧形态整形仍兜底）。run 中 failover 到异形态条目
   * 时，served 形态随结果回传、循环下一步起切换消费口径（R3）。
   */
  executionForm?: "tools" | "text-protocol" | "chat-only" | "codeagent" | "fim-only";
  /** loopcont31: deployment image backend (AF_IMAGE_*) configured. Explicit false + no per-run imageCred + clear image intent = fast honest reply, zero model calls. Undefined = unknown, never short-circuit. */
  imageBackendConfigured?: boolean;
  /** 形态证据摘要（T-230 U1）：随 execution-form 账落盘。 */
  executionEvidence?: {
    source?: string;
    contextWindowTokens?: number;
    tokenizerClass?: string;
  };
  /* loopcont48 P1-2: per-run form re-read. A loop built during a
     probe timeout froze "no form" for the session; the provider
     peeks current evidence at each run start (sync, no network). */
  executionFormProvider?: () => {
    form: NonNullable<AgentLoopOptions["executionForm"]>;
    evidence?: AgentLoopOptions["executionEvidence"];
  } | undefined;
  approver?: LoopApprover;
  /** 审批双时钟＋资源版本重验证（T-84）：透传给循环自己的工具管线；缺省不启用。 */
  approvalGuard?: ApprovalGuard;
  /**
   * 托管形态审批等待覆盖值（批三十三，毫秒）：透传给工具管线作
   * 待批 TTL 解析的配置值——托管 actor 用它（缺省 30 分钟在
   * protocol/approval-timeout.ts）、本地 actor 永不经此项。装配侧
   * 经 AF_HOSTED_APPROVAL_TIMEOUT_MS 注入；缺省不传＝解析缺省。
   */
  hostedApprovalTimeoutMs?: number;
  /** 目标资源版本探针（与 approvalGuard 配套）：透传给工具管线。 */
  resourceVersionOf?: (tool: string, args: Record<string, unknown>) => string | undefined;
  /** 已批动作防重放账本（T-84 批二）：透传给工具管线；缺省不启用。 */
  actionLedger?: import("../../protocol/action-ledger.js").ActionLedger;
  /** 挣得的自治（T-84 批六）：透传给工具管线；缺省不启用。 */
  trust?: import("../../protocol/trust.js").TrustService;
  /**
   * 无人值守装配（T-84 批七）：注入则每次 run 在装配期判定 mode
   * 并产出装配清单（run/assembled 入账）——管线经会话解析消费
   * （打标/准入/改写）、工具面按准入剔除过滤、无人值守收尾走
   * 悬挂断言（U-7）与 incomplete 派生（U-6b）。缺省不启用（既有
   * 装配行为不变）。
   */
  assembly?: AssemblyService;
  /** 审批精确名单（T-84 批八，G-58）：透传给工具管线；缺省不启用。 */
  approvalList?: import("../../protocol/lists.js").ApprovalListService;
  /** 审批预审标注（T-84 批八，G-57）：透传给工具管线；缺省不启用。 */
  preReview?: import("../../protocol/pre-review.js").PreReviewService;
  /** 任务树血缘 provider：透传给工具管线（与 faces 同一实例）。 */
  lineage?: import("../../protocol/lineage.js").LineageRootResolver;
  /** N-8 类级任务授权服务：透传给工具管线（与 faces 同一实例）。 */
  taskClassGrants?: import("../../protocol/task-class-grants.js").TaskClassGrantService;
  /** 发起门三档判定服务（T-166 一期）：透传给工具管线（与工具执行器、协议登记同一实例）。 */
  delegationGate?: import("../../protocol/delegation-gate.js").DelegationGateService;
  /** run 级 MCP 常设放行（T-170 链接器一期）：透传给循环自己的工具管线（语义见 pipeline 同名选项）；缺省不启用。 */
  runMcpGrants?: import("../../tools/pipeline.js").ToolPipelineOptions["runMcpGrants"];
  /**
   * run 级 MCP 连接健康提供者（T-170 链接器一期）：装配在建成带
   * mcpServers 的 loop 时注入——run 终局时取一次快照，随 result 与
   * loop/finished 内部字段同账（协议面出口只有 protocol 层白名单
   * 派生，见 types.ts 的 mcpServersHealth 契约注）。缺省不注入＝
   * 终局载荷与此前逐字一致。
   */
  mcpRunHealth?: () => readonly import("../../tools/mcp-run.js").RunMcpServerHealth[];
  /** 治理策略（T-84 批四十一贯通；批八原为姿态标签）：透传给工具管线，管线只读旋钮；缺省由管线回落 GOVERNED_POLICY。 */
  governancePolicy?: import("../../runtime/policy.js").GovernancePolicy;
  /**
   * 工具出参护栏（T-84 批十六，K-20 余项）：透传给循环自己的工具
   * 管线；缺省不启用。注：工具声明的 outputSchema 校验由管线自
   * 动挂（schema 级），不经此项——此项只承载装配侧注册的确定性
   * 校验器（工具级/服务器级两档）。
   */
  outputGuardrailsFor?: import("../../tools/pipeline.js").ToolPipelineOptions["outputGuardrailsFor"];
  /** 占位文案定制（RB-03）：透传给工具管线；缺省管线缺省占位。 */
  withheldMessage?: import("../../tools/pipeline.js").ToolPipelineOptions["withheldMessage"];
  /**
   * 输出整形器（W2-15）：透传给循环自己的工具管线；装配注入带
   * vault 的实例后大输出走旁路。缺省管线自建缺省整形器（无旁路，
   * 现行截断行为）。与 tools 插件服务管线共用同一实例是装配纪律
   * （vault 进程单例），本选项只负责透传。
   */
  shaper?: import("../../tools/pipeline.js").ToolPipelineOptions["shaper"];
  /** 影子检查点：传实例，或传 shadowRoot 由工厂构造（二选一，可都不传＝无检查点）。 */
  checkpoints?: ShadowCheckpoints;
  shadowRoot?: string;
  admission?: ModelAdmissionRegistry;
  formats?: EditFormatRegistry;
  /**
   * coding 准入现测回调（T-230 U5）：准入登记缺失/过期时由装配
   * 侧现跑 edit-bench 双格式对照并登记（成绩落盘＋格式裁定），
   * 返回后循环重判准入。缺省不注入＝旧行为（无记录即拒）。回调
   * 抛错/超时由装配侧收口为登记失败，循环按无记录拒绝并给理由
   * （fail-closed 可见，不静默放行未验模型动代码）。
   */
  ensureAdmission?: (modelKey: string) => Promise<void>;
  /**
   * 准入/格式登记键（T-230 U5 双家复核采纳）：缺省=modelKey；
   * 装配侧传端点作用域键（modelKey|official 或 modelKey|baseUrl）
   * ——自定义端点的 bench 成绩只对该端点生效，不许借全局登记表
   * 跨租户污染同名型号的官方/他端点准入与格式裁定。
   */
  admissionKey?: string;
  systemPrompt?: string;
  limits?: LoopLimits;
  priceBook?: PriceBook;
  /**
   * 预算策略（T-84 第二波批二，W2-02）：报价门阈值＋自动预留系数
   * （部署参数，server-main 经 AF_BUDGET_* env 录入）。缺省＝策略
   * 未装——run 只在自带 LoopRunOptions.budget 时才激活预算段，
   * 其余行为与事件与未接线时逐字一致。
   */
  budgetPolicy?: LoopBudgetPolicy;
  /**
   * 输出行为提供者（T-84 第二波批五，W2-05）：run 开始按会话解析
   * 一次该 bot 的行为设置（Bot 档案 behavior 分区，现读现算），与
   * 生效档案口同一失败纪律——抛错以未装继续并落 loop/behavior-
   * failed。缺省＝未装：run 只在自带 LoopRunOptions.behavior 时才
   * 可能装上行为段，其余行为与事件与未接线时逐字一致。
   */
  behavior?: BehaviorProvider;
  /**
   * 提示词版本视图（T-84 第二波批六，W2-06）：组装源登记表的生效
   * 文本只读口（装配侧由 PromptVersionStore 实现）。基线/格式在
   * 构造期取值（与 systemPrompt 同纪律，显式 systemPrompt 仍压
   * 过视图）；行为模板/计划/盘问/frugal/stall 在各自组装点现读。
   * 未注入＝全部回落代码常量，与未接线时逐字一致、零新事件。
   */
  promptTexts?: PromptTextsView;
  /** 压缩配置；false＝禁用压缩（不建议）。 */
  condenser?:
    | { maxHistoryTokens: number; headKeep?: number; tailKeep?: number; minMiddle?: number }
    | false;
  /** 法官层：缺省以同一引擎构造 EngineStallJudge；false＝禁用。 */
  judge?: StallJudge | false;
  judgeEverySteps?: number;
  cacheObserver?: CacheObserver;
  /** 记忆上下文口（批 8，可选）：run 开始取记忆文本拼入本轮系统提示。 */
  memoryContext?: MemoryContextProvider;
  /**
   * 纠正三落点记忆口（loop301，可选）：run 开始确定性识别用户
   * 纠正（correction.ts），长期偏好/事实经此口写入常驻记忆、
   * 撤销经此口删标记行；缺省未注入＝只落当轮注记、不入库，
   * 注记如实说未记住。抛错 fail-open（当轮重做不拦）。
   */
  correctionSink?: CorrectionSink301;
  /**
   * 插件工具可见性过滤（窄口批 A，可选）：组装期按 run actor 过
   * 滤工具面（插件归属/平台共享/per-bot 停用）——过滤点与工具数
   * 事实句同源（装配侧以同一服务取值）。缺省不传＝注册表全量，
   * 组装与未接线时逐字一致。安全面不在此层：调用期另有复核
   * （插件宿主 invokeTool），组装过滤只是呈现收敛。
   */
  pluginVisibilityFilter?: (
    defs: readonly ToolDef[],
    actor: ActorRef | undefined,
  ) => ToolDef[];
  /** 技能上下文口（补迁接线，可选）：run 开始取已启用技能文本，
   * 拼在记忆段之后、意图注记之前（常驻规程先于本轮注记）。 */
  skillsContext?: SkillsContextProvider;
  /**
   * 领域包注入口（T-84 批二十八，可选）：run 开始取一次注册快照，
   * 常驻/轮次两块只进动态区（槽位块之后、历史之前，序钉死），永不
   * 拼进有效系统提示——与技能口的落点差异是有意的（设计 §3.0）：
   * 包注入不入前缀指纹、不入历史，压缩选材碰不到。缺省＝无包注入，
   * 组装与事件与未接线时逐字一致。
   */
  packagesContext?: PackageInjectionProvider;
  /**
   * 生效档案生成参数口（T-84 批四十二，G-04，可选）：run 开始按
   * actor 的 bot 解析一次生效档案的请求级生成参数（包面 4 默认＋
   * Bot 自有档案的合成，映射在 packages/profile-defaults），步循
   * 环逐项带进引擎请求并落 loop/profile-applied 留痕。缺省＝不
   * 消费档案，引擎请求与未接线时逐字一致。提供者抛错降级为无
   * 参数继续并落 loop/profile-failed（增强面纪律，不拦 run）。
   */
  generationProfile?: GenerationProfileProvider;
  /**
   * 项目上下文口（T-84 特色批六，可选）：run 开始按会话归属取
   * 一次项目快照（项目指令＋资料的渲染块与账目），块只进动态
   * 区末位（轮次块之后、历史之前），永不拼进系统提示——与包
   * 注入口同一落点纪律（不入指纹、不入历史）。缺省＝无项目
   * 注入，组装与事件与未接线时逐字一致。
   */
  projectContext?: ProjectContextProvider;
  /**
   * 研究 hooks 口（T-84 特色批八，可选）：run 带 researchMode 时
   * 起点 begin 开研究（协议块进动态区末位、research/started 入
   * 账）、finish 前 end 收台账（research/finished 入账）。缺省＝
   * 无研究模式，组装与事件与未接线时逐字一致。
   */
  research?: ResearchRunHooks;
  /**
   * 社会研究 hooks 口（T-84 第二波批二十七，可选）：与研究口同
   * 式——run 带 socialMode 时起点 begin 开台账（协议块进动态区
   * 末位、social/started 入账）、finish 前 end 收台账（social/
   * finished 入账）。缺省＝无社会模式，组装与事件逐字不变。
   */
  social?: SocialRunHooks;
  /**
   * 运行完成四段清单提供者（T-84 第二波批七，W2-07）：装配侧以
   * ActionLedger＋InterruptHub＋日志构造（实现在 protocol/run-
   * checklist.ts，内核只消费形状）。finish() 收尾同步调用，结
   * 果随 LoopRunResult 与 loop/finished 同账。未注入或回
   * undefined＝无清单（checklist/checklistError 两键整体缺省，
   * 与未接线逐字一致）；抛错＝只落 checklistError 留痕，绝不
   * 改写 run 终局。
   */
  runChecklist?: RunChecklistProvider;
  /**
   * 答复缓存提供者（T-84 第二波批十四，W2-14）：装配侧以存储＋作
   * 用域/指纹/TTL 解析实现（server-main），内核只在检查点（turn/
   * start 后、计划/预算段前）消费 lookup/record 两口。未注入＝无
   * 任何缓存行为与事件，与未接线时逐字一致；提供者抛错落
   * loop/cache-failed 并以降级继续（增强面纪律）。
   */
  answerCache?: AnswerCacheProvider;
  /**
   * 意图结构化层（「大脑和五感」，可选）：run 开始、模型分发前
   * 自动把用户原话结构化为系统注记；缺省/false＝管线直通。
   * 开关口径在治理策略层（GovernancePolicy.intentStructuring），
   * 装配侧据策略决定是否注入本实例——内核不读策略。
   */
  intent?: IntentStructurer | false;
  /**
   * 情绪层提供者（T-37，可选）：回合开始、拼装之前问一次——罢工
   * 命中以 refused 收口（不进分发/管线），proceed 的 note 拼在意图
   * 注记之后。启用门在装配侧（插件 me.example.emotion 的记录
   * 状态），引擎未启用时 beginTurn 恒 proceed 无注记、无事件，
   * 循环行为与未注入逐字节一致。缺省/false＝不接情绪层。
   */
  emotion?: EmotionTurnProvider | false;
  /** 轮末通知口（批 8，可选）：finish 后触发（抽取入队等后台工作）。 */
  onTurnEnd?: TurnEndHook;
  /** 用户回合开始通知口（B-M03 第二批，可选）：仅用户来源回合
   * 在 run 开始时同步触发（新消息抢话等旁路动作）；钩子抛错被
   * 吞、不影响回合。未注入时行为与未接线逐字一致。 */
  onUserTurnStart?: UserTurnStartHook;
  /** 内容安全筛查口（Waffo Prompt Sift 合规批，2026-12-02，可
   * 选）：run 入口在一切模型分发（意图结构化等副调用在内）之
   * 前审任务原文一回合一次；判定 fail-closed——非 allow 以
   * refused 收口，筛查结果（含 requestId 合规留痕）落
   * loop/prompt-sift 事件。未注入＝不筛查（自托管无 Waffo 商户
   * 凭据的形态恒如此），行为与未接线逐字一致。 */
  promptSift?: PromptSiftGate;
  /** 图片转述口（T-29 B7，可选）：vision-first/both 模式的转述面；
   * 未注入或转述失败时降级 inline 直发（loop/image-input 事件可见）。 */
  imageDescriber?: ImageDescriber;
  /**
   * 视觉路由策略口（视觉路由批，2026-11-21，可选）：带图 run 且
   * run 选项未显式给 imageInputMode 时，组装首条 user 消息前咨询
   * 本口——回决策则以决策 mode 组装并落 loop/vision-route 事件；
   * 回 undefined（如无 botId/无档案）维持缺省 inline 且不落事件。
   * run 显式 mode 恒优先于策略（不咨询本口），但本口已注入时仍落
   * 一条精简 loop/vision-route（reason=explicit-run-option）。本口
   * 未注入时组装行为与事件与未接线时逐字一致。实现纪律在装配侧
   * （server-main）：抛错吞掉回 undefined——策略故障不许挡 run。
   */
  visionRouteResolver?: (info: {
    actor: ActorRef | undefined;
    modelKey: string;
    sessionId: string;
  }) => import("../../runtime/vision-routing.js").VisionRouteResolution | undefined;
  /**
   * 工具定义懒加载（TTFT 优化批 C 件，可选）：在场＝机制可用；
   * 每 run 再判定激活——actor 为托管用户（isHostedUserId）或弱模型
   * （loop305：text-protocol/小窗口，BYOK/本地同样收窄）且本 run
   * 可见工具数 ≥16 才激活。激活时首步只下发 coreTools ∩ 可见面
   * （保持可见面原序）＋tool_search 元工具，其余 deferred，模型经
   * tool_search 按需拉入（下一步起生效）。未激活时组装、分发与
   * 事件与未接线时逐字一致。coreTools 由装配侧（server-main）注入。
   */
  toolSearch?: {
    coreTools: readonly string[];
    corePrefixes?: readonly string[];
    /** corePrefixes 常驻字节额度（保证分配，有效总预算随之抬升，封顶见组装段）。 */
    corePrefixByteBudget?: number;
  };
}

/**
 * 活动计划登记（T-84 第二波批三）：run 起点由循环登记、finish 注
 * 销（循环侧单点，与终局同点）。gate 适配器据此给卡上步计划同意：
 * 只认 pendingStep——循环分发前刚匹配过的那一步，invoke 后即清，
 * 计划同意不存在「顺带放行别的调用」的窗口。
 */
interface ActivePlanEntry {
  planId: string;
  mode: RunMode;
  pendingStep?: PlanStep;
}

/**
 * 行为治理 run 内状态（T-84 第二波批五）：run 开始解析定型——锚集
 * 由任务文本＋计划步单位构成、run 内不变；授予集（人亲手批过的单
 * 位）与短路集（同 (unit, tool) 已被拒）随分发推进。全部为进程内
 * 态，与槽位表/活动计划同级（run 结束即弃）。
 */
interface BehaviorRunState {
  resolved: ResolvedBehavior;
  anchors: Set<ScopeUnit>;
  granted: Set<ScopeUnit>;
  deniedKeys: Set<string>;
}

/** 检查点面视图（T-84 批二）：协议面/UI 消费的只读形状（短哈希、无原文）。 */
export interface CheckpointView {
  id: string;
  /** 建点时刻（epoch ms）。 */
  time: number;
  fileCount: number;
  /** 影子提交短哈希（8 位）；记录已不在册时缺省。 */
  commit?: string;
  sessionSeq?: number;
  /** 记录是否还在注册表内（false＝快照已失、不可回滚）。 */
  available: boolean;
}

interface LoopState {
  history: UnifiedMessage[];
  totals: LoopUsageTotals;
  steps: number;
  trace: ActionTraceEntry[];
  checkpointIds: string[];
  lastCheckpointFingerprint?: string;
  interventions: number;
  /** 压缩实际裁剪待消费标记（批二十八）：maybeCondense 真裁剪时置
   * 位，步循环组装前读清——常驻层「压缩后重注」的 applied 事件以
   * 它为触发凭据（覆盖步首阈值压缩与 stall 强制压缩两条路径）。 */
  condensedPending?: boolean;
  /**
   * 估算锚定校准乘子（T-230 U3）：每步以真实 input usage 与本步
   * 组装估算的比值 EMA 更新（钳制 [0.6, 2]），压缩判定与健康度
   * 按校准后估算走——分段估算的残余系统偏差（模型族差异）由真实
   * 用量吸收。served 模型变化时重置为 1（偏差是模型族属性）。
   */
  estimateScale?: number;
  /** 上一步组装估算（锚定分母）：engine 调用前写入，accountCall 消费。 */
  lastPromptEstimate?: number;
  /** 上一步 served 模型键（锚定重置判定）：result 归因面提供时记录。 */
  lastServedModelKey?: string;
  /** limits1 本 run 生效压缩阈值（用户窗口/pct/显式阈值派生；缺席＝装配阈值）。 */
  runThreshold?: number;
  /** limits1 本 run 自动压缩开关（false＝用户关；stall 强制干预不受此限）。 */
  runCondenserEnabled?: boolean;
  /** limits1 本 run 步数顶（缺席＝装配兜底）。 */
  runMaxSteps?: number;
}

export class AgentLoop {
  readonly admissionRegistry: ModelAdmissionRegistry;
  readonly formats: EditFormatRegistry;
  private readonly ensureAdmission: AgentLoopOptions["ensureAdmission"];
  private readonly admissionKey: string;
  private readonly log: EventLog;
  private readonly engine: ModelEngine;
  private readonly pipeline: ToolPipeline;
  private readonly tools: ToolsService;
  private readonly modelKey: string;
  private readonly vendor: string;
  private readonly systemPrompt: string;
  private readonly limits: Required<LoopLimits>;
  private readonly priceBook: PriceBook;
  private readonly budgetPolicy: LoopBudgetPolicy | undefined;
  /** 输出行为提供者（第二波批五）：run 开始解析一次；缺省未装。 */
  private readonly behaviorProvider: BehaviorProvider | undefined;
  private readonly promptTexts: PromptTextsView | undefined;
  /** 循环级审批者（批 5 审批卡面）：create 的管线 gate 与范围闸共用同一实例。 */
  private readonly loopApprover: LoopApprover | undefined;
  private readonly condenser: Condenser | null;
  /** 阈值是否显式配置（U3）：显式恒覆盖，failover 收紧不许动它。 */
  private readonly condenserThresholdExplicit: boolean;
  private readonly judge: StallJudge | null;
  private readonly judgeEverySteps: number;
  private readonly cacheObserver: CacheObserver;
  private checkpoints: ShadowCheckpoints | null;
  private readonly ruleDetector = new RuleStallDetector();
  /** run 作用域计数（T-139）：每次 run() 铸造一个新作用域 id，
   * 见 run() 内的 toolRunScope。 */
  private toolRunScopeSeq = 0;
  private readonly memoryContextProvider: MemoryContextProvider | undefined;
  private readonly correctionSink301: CorrectionSink301 | undefined;
  private readonly skillsContextProvider: SkillsContextProvider | undefined;
  private readonly packagesContextProvider: PackageInjectionProvider | undefined;
  private readonly generationProfileProvider: GenerationProfileProvider | undefined;
  private readonly projectContextProvider: ProjectContextProvider | undefined;
  private readonly researchHooks: ResearchRunHooks | undefined;
  /** 社会研究 hooks（W2-27）：装配注入，缺省无社会模式。 */
  private readonly socialHooks: SocialRunHooks | undefined;
  /** 四段清单提供者（W2-07）：装配注入，缺省无清单。 */
  private readonly runChecklistProvider: RunChecklistProvider | undefined;
  /** 答复缓存提供者（W2-14）：装配注入，缺省无缓存。 */
  private readonly answerCacheProvider: AnswerCacheProvider | undefined;
  /** 插件可见性过滤（窄口批 A）：见 AgentLoopOptions 同名字段。 */
  private readonly pluginVisibilityFilter: AgentLoopOptions["pluginVisibilityFilter"];
  /** run 级 MCP 连接健康提供者（T-170 一期）：见 AgentLoopOptions 同名字段。 */
  private readonly mcpRunHealthProvider: AgentLoopOptions["mcpRunHealth"];
  /** 执行形态（T-230 U1）：见 AgentLoopOptions 同名字段。 */
  private readonly executionForm: AgentLoopOptions["executionForm"];
  private readonly imageBackendConfigured: AgentLoopOptions["imageBackendConfigured"]; /* loopcont31 */
  private readonly executionEvidence: AgentLoopOptions["executionEvidence"];
  private readonly executionFormProvider: AgentLoopOptions["executionFormProvider"]; /* loopcont48 */
  /** 已见过首个 run 的会话（批二十八）：常驻层 session-start 触发
   * 的判定面——某 sessionId 的首个 run 组装前落一回 applied，与
   * slotTables 同为进程内态（重启后新进程的首个 run 重新算开始，
   * 与常驻层「每会话成立」的语义一致）。 */
  private readonly packageSessionsSeen = new Set<string>();
  /** 画布冲突闸的所见账（第二波批十二）：按会话保存 run 侧对各稿
   * 的最后所见盘面 hash（file_read/写类成功后按磁盘现值更新、
   * delete 置 null、rename 双写）。**跨 run 持久**（实例级而非
   * run 级）：人工编辑多发生在两轮 run 之间，run 级账本会把核心
   * 场景漏在闸外（施工中实证修订，见设计 §十一）。进程重启后账
   * 本清空——对已编辑稿的首笔写会保守拦截、读一遍即放行
   * （fail-safe 方向）。 */
  private readonly canvasSeenBySession = new Map<string, Map<string, string | null>>();
  private readonly turnEndHook: TurnEndHook | undefined;
  private readonly userTurnStartHook: UserTurnStartHook | undefined;
  private readonly promptSiftGate: PromptSiftGate | undefined;
  private readonly intentStructurer: IntentStructurer | null;
  private readonly emotionProvider: EmotionTurnProvider | null;
  private readonly imageDescriber: ImageDescriber | undefined;
  private readonly visionRouteResolver: AgentLoopOptions["visionRouteResolver"];
  /** 工具懒加载核心集（TTFT 批 C）：缺省 undefined＝机制不可用。 */
  private readonly toolSearchCoreTools: readonly string[] | undefined;
  private readonly toolSearchCorePrefixes: readonly string[] | undefined;
  private readonly toolSearchCorePrefixByteBudget: number | undefined;
  /** 无人值守装配（批七）：服务句柄＋在飞运行的装配表（管线解析面）。 */
  private readonly assemblyService: AssemblyService | undefined;
  private readonly activeAssemblies: Map<string, RunAssembly>;
  /** 活动计划表（第二波批三）：按会话登记在飞 run 的已批准计划（gate 计划同意的解析面）。 */
  private readonly activePlans: Map<string, ActivePlanEntry>;
  private readonly approvalGuard: ApprovalGuard | undefined;
  /** 每会话最近一次结构化理解（纠正重构的基底；进程内态）。 */
  private readonly lastUnderstandings = new Map<
    string,
    { task: StructuredTask; line: string; habitsApplied: string[] }
  >();
  /** 每会话槽位表（C-24 试点，批十七；进程内态，与 lastUnderstandings 同级）。 */
  private readonly slotTables = new Map<string, SlotTable>();

  private constructor(
    options: AgentLoopOptions,
    pipeline: ToolPipeline,
    checkpoints: ShadowCheckpoints | null,
    activeAssemblies: Map<string, RunAssembly>,
    activePlans: Map<string, ActivePlanEntry>,
  ) {
    this.log = options.log;
    this.engine = options.engine;
    this.tools = options.tools;
    this.pipeline = pipeline;
    this.assemblyService = options.assembly;
    this.activeAssemblies = activeAssemblies;
    this.activePlans = activePlans;
    this.approvalGuard = options.approvalGuard;
    this.modelKey = options.modelKey;
    this.vendor = options.modelKey.split("/")[0] ?? "";
    this.admissionRegistry = options.admission ?? new ModelAdmissionRegistry();
    this.formats = options.formats ?? new EditFormatRegistry();
    this.ensureAdmission = options.ensureAdmission;
    this.admissionKey = options.admissionKey ?? options.modelKey;
    const format = this.formats.formatFor(this.admissionKey);
    this.promptTexts = options.promptTexts;
    // 基线/格式经 W2-06 视图取值（构造期，与 systemPrompt 同纪律）：
    // 显式 systemPrompt 压过视图基线，但格式指令仍追加（T-230 U5
    // 修：此前显式提示在场时格式指令整段消失，模型无从知道登记
    // 格式；无工具形态除外）。形态变体：chat-only/codeagent 取
    // system-base 的 no-tool 槽（视图定制优先、代码常量兜底），
    // 不带编辑格式指令——此前条件要求视图无 main 才换无工具基
    // 线，而生产恒注入版本店、main 恒有值，无工具基线在生产不
    // 可达（U5 审计实锤）；run 装配另追加 NO_TOOL_SEGMENT 纠正
    // 段（显式 systemPrompt 形靠它纠正）。text-protocol 保留工
    // 具版基线（工具真实存在，协议段在 run 装配期追加目录）。
    const noToolForm =
      options.executionForm === "chat-only" || options.executionForm === "codeagent";
    const formatInstruction =
      this.promptText("format-instructions", format) ??
      FORMAT_INSTRUCTIONS[format] ??
      FORMAT_INSTRUCTIONS["search-replace"];
    this.systemPrompt = noToolForm
      ? (options.systemPrompt ??
        this.promptText("system-base", "no-tool") ??
        NO_TOOL_SYSTEM_BASE)
      : options.systemPrompt
        ? `${options.systemPrompt}\n${formatInstruction}`
        : `${this.promptText("system-base", "main") ?? DEFAULT_SYSTEM_BASE}\n${formatInstruction}`;
    const inf = Number.POSITIVE_INFINITY;
    this.limits = {
      maxCostUsd: options.limits?.maxCostUsd ?? inf,
      maxModelCalls: options.limits?.maxModelCalls ?? inf,
      maxDurationMs: options.limits?.maxDurationMs ?? inf,
      perCommandTimeoutMs: options.limits?.perCommandTimeoutMs ?? inf,
      // 步数顶只作防失控兜底（2026-12-19 无硬限制批：200→1000；
      // 托管停后工具轮次不设平台硬上限，用户可随时停止、打转有
      // stall 法官熔断，1000 步在正常任务不可达）。
      maxSteps: options.limits?.maxSteps ?? 1000,
    };
    this.priceBook = options.priceBook ?? DEFAULT_PRICE_BOOK;
    this.budgetPolicy = options.budgetPolicy;
    this.behaviorProvider = options.behavior;
    this.loopApprover = options.approver;
    this.condenserThresholdExplicit =
      options.condenser !== false && options.condenser?.maxHistoryTokens !== undefined;
    this.condenser =
      options.condenser === false
        ? null
        : new Condenser({
            // 阈值窗口派生（T-230 U3，C-2 收口）：显式传参恒覆盖；
            // 否则按能力证据的模型窗口派生 min(window×0.6, 120k)，
            // 窗口未知按 32k 保守值（19,200）——不再对所有模型一律
            // 24k（200k 窗口早压、小窗口无收紧的双错）。
            maxHistoryTokens:
              options.condenser?.maxHistoryTokens ??
              deriveMaxHistoryTokens(options.executionEvidence?.contextWindowTokens),
            ...(options.executionEvidence?.tokenizerClass
              ? {
                  tokenizerClass: options.executionEvidence
                    .tokenizerClass as TokenizerClass,
                }
              : {}),
            ...(options.condenser?.headKeep !== undefined
              ? { headKeep: options.condenser.headKeep }
              : {}),
            ...(options.condenser?.tailKeep !== undefined
              ? { tailKeep: options.condenser.tailKeep }
              : {}),
            ...(options.condenser?.minMiddle !== undefined
              ? { minMiddle: options.condenser.minMiddle }
              : {}),
          });
    this.judge =
      options.judge === false ? null : (options.judge ?? new EngineStallJudge(options.engine));
    this.judgeEverySteps = options.judgeEverySteps ?? 5;
    this.cacheObserver = options.cacheObserver ?? new CacheObserver();
    this.checkpoints = checkpoints;
    this.memoryContextProvider = options.memoryContext;
    this.correctionSink301 = options.correctionSink;
    this.skillsContextProvider = options.skillsContext;
    this.packagesContextProvider = options.packagesContext;
    this.generationProfileProvider = options.generationProfile;
    this.projectContextProvider = options.projectContext;
    this.researchHooks = options.research;
    this.socialHooks = options.social;
    this.runChecklistProvider = options.runChecklist;
    this.answerCacheProvider = options.answerCache;
    this.pluginVisibilityFilter = options.pluginVisibilityFilter;
    this.mcpRunHealthProvider = options.mcpRunHealth;
    this.turnEndHook = options.onTurnEnd;
    this.userTurnStartHook = options.onUserTurnStart;
    this.promptSiftGate = options.promptSift;
    this.intentStructurer = options.intent ? options.intent : null;
    this.emotionProvider = options.emotion ? options.emotion : null;
    this.imageDescriber = options.imageDescriber;
    this.visionRouteResolver = options.visionRouteResolver;
    this.toolSearchCoreTools = options.toolSearch?.coreTools;
    this.toolSearchCorePrefixes = options.toolSearch?.corePrefixes;
    this.toolSearchCorePrefixByteBudget = options.toolSearch?.corePrefixByteBudget;
    this.executionForm = options.executionForm;
    this.imageBackendConfigured = options.imageBackendConfigured; /* loopcont31 */
    this.executionEvidence = options.executionEvidence;
    this.executionFormProvider = options.executionFormProvider; /* loopcont48 */
  }

  /**
   * W2-06 生效文本取数：视图未注入/取不到/抛错一律回落 undefined
   * （调用方用代码常量）——版本层是增强面，永不拦 run；生效链的
   * 审计由 run 的 loop/prompt-versions-applied 账承担。
   */
  private promptText(sourceId: string, slot: string): string | undefined {
    if (!this.promptTexts) return undefined;
    try {
      const value = this.promptTexts.text(sourceId, slot);
      return typeof value === "string" && value ? value : undefined;
    } catch {
      return undefined;
    }
  }

  /** 行为段模板（W2-06）：逐槽取生效文本，缺槽回落代码模板。 */
  private behaviorTemplate(): import("./behavior.js").BehaviorTemplateTexts {
    const base = BEHAVIOR_TEMPLATE_TEXTS;
    if (!this.promptTexts) return base;
    const pick = (slot: string, fallback: string): string => this.promptText("behavior-template", slot) ?? fallback;
    return {
      header: pick("header", base.header),
      verbosity: {
        concise: pick("verbosity.concise", base.verbosity.concise),
        standard: pick("verbosity.standard", base.verbosity.standard),
        detailed: pick("verbosity.detailed", base.verbosity.detailed),
      },
      scopeLock: pick("scopeLock", base.scopeLock),
      antiSycophancy: pick("antiSycophancy", base.antiSycophancy),
    };
  }

  /**
   * 工厂：登记 code_edit、按循环审批者装管线、备好检查点。
   * 管线与 ToolsService 的服务管线共享注册表/策略/作业配额，但审批闸
   * 是循环自己的（批 5 审批卡接 LoopApprover 面）。
   */
  static async create(options: AgentLoopOptions): Promise<AgentLoop> {
    registerCodeEditTool(options.tools.registry, { guard: options.tools.guard });
    const activePlans = new Map<string, ActivePlanEntry>();
    const gate: ApprovalGate | undefined = options.approver
      ? {
          decide: async (request) => {
            // —— 计划同意（T-84 第二波批三）：本会话有活动计划、
            // 且本次请求正是循环分发前刚匹配过的待分发步 → 计划
            // 批准即同意，不再向人开卡（approver 记 plan:<id>，
            // 经管线既有 ToolApproval 账落痕）。天花板：策略
            // deny、名单 Block、无人值守装配改写都在管线里先于
            // gate 落定，计划同意翻不了它们；守卫双时钟在 gate
            // 之后照常把关（设计 §2.6）。治理放行/信任/名单
            // Allow 在 gate 之前放行时账归它们，计划同意不抢账。
            const activePlan = activePlans.get(request.sessionId);
            if (
              activePlan &&
              activePlan.mode !== "unattended" &&
              activePlan.pendingStep &&
              planStepMatches(activePlan.pendingStep, request.tool, request.args)
            ) {
              return {
                decision: "allow",
                callId: request.callId,
                argsDigest: request.argsDigest,
                approver: `plan:${activePlan.planId}`,
                reason: `plan step ${activePlan.pendingStep.id} of plan ${activePlan.planId}`,
              };
            }
            return decideViaLoopApprover(request, options.approver!, {
              passTimeoutRejected: true,
            });
          },
        }
      : undefined;
    const activeAssemblies = new Map<string, RunAssembly>();
    const pipeline = new ToolPipeline({
      registry: options.tools.registry,
      policy: options.tools.approvalPolicy,
      log: options.log,
      ...(gate ? { gate } : {}),
      ...(options.approvalGuard ? { approvalGuard: options.approvalGuard } : {}),
      // 待批 TTL 形态解析（批三十三）：与审批通道（ProtocolApprover）
      // 同一解析函数、同一配置值——双时钟同源的装配落点。
      ...(options.approvalGuard
        ? {
            approvalPendingTtlFor: (actor: ActorRef | undefined) =>
              approvalTimeoutOverrideFor(actor, options.hostedApprovalTimeoutMs),
          }
        : {}),
      ...(options.resourceVersionOf ? { resourceVersionOf: options.resourceVersionOf } : {}),
      ...(options.actionLedger ? { actionLedger: options.actionLedger } : {}),
      ...(options.trust ? { trust: options.trust } : {}),
      ...(options.assembly
        ? { assemblyFor: (sessionId: string) => activeAssemblies.get(sessionId) }
        : {}),
      ...(options.approvalList ? { approvalList: options.approvalList } : {}),
      ...(options.preReview ? { preReview: options.preReview } : {}),
      ...(options.lineage ? { lineage: options.lineage } : {}),
      ...(options.taskClassGrants ? { taskClassGrants: options.taskClassGrants } : {}),
      ...(options.delegationGate ? { delegationGate: options.delegationGate } : {}),
      ...(options.runMcpGrants ? { runMcpGrants: options.runMcpGrants } : {}),
      ...(options.governancePolicy ? { governancePolicy: options.governancePolicy } : {}),
      ...(options.outputGuardrailsFor ? { outputGuardrailsFor: options.outputGuardrailsFor } : {}),
      ...(options.withheldMessage !== undefined ? { withheldMessage: options.withheldMessage } : {}),
      ...(options.shaper ? { shaper: options.shaper } : {}),
      jobs: options.tools.jobs,
      tier: options.tools.workspacePolicy.tier,
      asyncTasks: options.tools.asyncTasks,
      asyncPolicy: { enabled: process.env.BOTWORK_ASYNC_TOOLS !== "0" },
    });
    let checkpoints: ShadowCheckpoints | null = options.checkpoints ?? null;
    if (!checkpoints && options.shadowRoot) {
      checkpoints = await new ShadowCheckpoints({
        shadowRoot: options.shadowRoot,
        workspaceRoot: options.tools.guard.cwd(),
      }).init();
    }
    if (checkpoints) {
      // 注册表日志重建（T-84 批二）：以事件日志的 loop/checkpoint
      // 事件补册——存量部署（旧版无注册表文件）升级后重启即可回滚
      // 重启前的点；册文件丢失时同理兜底。候选带事件信封的
      // sessionId/time，fingerprint 无源可考置空串（其唯一消费是
      // snapshot 返回值写进 run 内状态，旧记录的指纹永不被读）。
      const candidates: CheckpointRecord[] = [];
      for (const event of options.log.queryAudit({ type: EventTypes.LoopCheckpoint })) {
        const data = event.data as {
          checkpointId?: unknown;
          commit?: unknown;
          eventSeq?: unknown;
          sessionSeq?: unknown;
          fileCount?: unknown;
        } | undefined;
        if (typeof data?.checkpointId !== "string" || typeof data?.commit !== "string") continue;
        candidates.push({
          id: data.checkpointId,
          commit: data.commit,
          eventSeq: typeof data.eventSeq === "number" ? data.eventSeq : 0,
          sessionSeq: typeof data.sessionSeq === "number" ? data.sessionSeq : 0,
          fileCount: typeof data.fileCount === "number" ? data.fileCount : 0,
          fingerprint: "",
          time: event.time,
          sessionId: event.sessionId,
        });
      }
      if (candidates.length) await checkpoints.rehydrate(candidates);
    }
    return new AgentLoop(options, pipeline, checkpoints, activeAssemblies, activePlans);
  }

  /**
   * 跑编辑准入基准并登记（结果入事件日志 loop/admission）。
   * T-230 U5 改双格式对照：此前拿登记格式（未登记者恒
   * search-replace）去测、成绩从不回写格式注册表——任何模型
   * 都不可能被登记成 whole-file 的循环论证。现两格式各跑、
   * 高分者裁定并回写 formats＋准入双分。
   */
  async runAdmissionBenchmark(
    sessionId = "admission",
  ): Promise<EditFormatBenchmarkResult> {
    const result = await runEditFormatBenchmark({ engine: this.engine });
    this.formats.register(this.admissionKey, result.format);
    this.admissionRegistry.record({
      modelKey: this.admissionKey,
      version: result.version,
      format: result.format,
      score: result.score,
      passed: result.passed,
      time: result.time,
      srScore: result.srScore,
      wfScore: result.wfScore,
    });
    this.log.append(sessionId, EventTypes.LoopAdmission, {
      modelKey: this.modelKey,
      version: result.version,
      format: result.format,
      score: result.score,
      srScore: result.srScore,
      wfScore: result.wfScore,
      passed: result.passed,
      cases: result.cases,
    });
    return result;
  }

  /** 本 loop 的模型键只读面（T-84 第二波批十七，W2-17）：异构复核
   * 校验在事件账无 modelKey 时回落到此（账面优先、本面兜底）。 */
  runModelKey(): string {
    return this.modelKey;
  }

  /** 从事件日志重建某会话的历史（与实跑历史逐字一致——回放等价面）。 */
  historyOf(sessionId: string): UnifiedMessage[] {
    return rebuildHistoryFromEvents(this.log.readSession(sessionId));
  }

  /**
   * 任务前成本预估（T-84 第二波批二，W2-02）：预估端点与 run 起
   * 点预算段共用同一实现。取样纪律：只收 completed 终局的实耗
   * （capped/熔断的截断账只计数排除）；先同会话取样，不足
   * MIN_HISTORY_SAMPLES 再扩同 bot 跨会话（全局 seq 去重防同账
   * 两收）。永不抛错——读账异常回落零样本启发式（预估是治理
   * 面，缺失可接受、编数不可接受）。
   */
  estimateRunCost(info: {
    sessionId?: string;
    actor?: ActorRef;
    taskKind?: "coding" | "general";
    frugal?: boolean;
    task?: string;
    /** 计划基（第二波批三）：给出时按卡上步数定价、跳过历史取样。 */
    planSteps?: number;
  }): CostEstimate {
    // —— 计划基（T-84 第二波批三，W2-03）：卡才是被定价的合同，
    // 删步必须让数字动（编辑后重估要真实）——历史基与步数无关，
    // 故计划估算不读历史样本，只走 estimateCost 的计划基分支。
    if (info.planSteps !== undefined) {
      const seedTokens = estimateMessagesTokens(
        [
          { role: "system", content: this.systemPrompt },
          { role: "user", content: info.task ?? "" },
        ],
        this.estimateOptions(),
      );
      return estimateCost({
        priceBook: this.priceBook,
        modelKey: this.modelKey,
        taskKind: info.taskKind ?? "general",
        frugal: info.frugal === true,
        seedTokens,
        samples: [],
        assumedCallsOverride: info.planSteps + 1,
      });
    }
    const samples: number[] = [];
    let excludedTruncated = 0;
    let sampleScope: CostSampleScope | undefined;
    try {
      const seen = new Set<number>();
      const take = (events: readonly SessionEvent[]): void => {
        for (const event of events) {
          if (event.type !== EventTypes.LoopFinished || seen.has(event.seq)) continue;
          seen.add(event.seq);
          const data = (event.data ?? {}) as {
            status?: unknown;
            reasonCode?: unknown;
            usage?: { costUsd?: unknown };
          };
          const cost = typeof data.usage?.costUsd === "number" ? data.usage.costUsd : undefined;
          if (data.status === "completed" && cost !== undefined && cost > 0) {
            samples.push(cost);
          } else if (data.status === "capped" || data.reasonCode === "budget-circuit-break") {
            excludedTruncated++;
          }
        }
      };
      let tookBot = false;
      if (info.sessionId) take(this.log.readSession(info.sessionId));
      if (samples.length < MIN_HISTORY_SAMPLES && info.actor?.botId) {
        tookBot = true;
        take(this.log.queryAudit({ type: EventTypes.LoopFinished, botId: info.actor.botId }));
      }
      if (samples.length) sampleScope = tookBot ? "bot" : "session";
    } catch {
      samples.length = 0;
      excludedTruncated = 0;
      sampleScope = undefined;
    }
    const seedTokens = estimateMessagesTokens(
      [
        { role: "system", content: this.systemPrompt },
        { role: "user", content: info.task ?? "" },
      ],
      this.estimateOptions(),
    );
    // —— 真实分布校准取样（T-84 第二波批十七，W2-17；docs §30）：
    // 与成本取样同走会话日志，但配对 turn/start 的 taskKind 与
    // finished 的 usage——只收同类、completed、非 frugal 的 run
    // （frugal 的调用数是被缩放后的行为，入样扭曲自然分布；无
    // budget 块的 run 无从判定 frugal、按未启用处理）。作用域只
    // 到本会话；取样失败与成本取样同纪律（清空、不带病预估）。
    let calibratedPriors: CalibratedPriors | undefined;
    if (info.sessionId) {
      try {
        const wantedKind = info.taskKind ?? "general";
        const usageSamples: { modelCalls: number; outputTokens: number }[] = [];
        let turnKind: string | undefined;
        for (const event of this.log.readSession(info.sessionId)) {
          if (event.type === EventTypes.TurnStart) {
            const kind = (event.data as { taskKind?: unknown } | undefined)?.taskKind;
            turnKind = kind === "coding" ? "coding" : "general";
            continue;
          }
          if (event.type !== EventTypes.LoopFinished) continue;
          const data = (event.data ?? {}) as {
            status?: unknown;
            usage?: { modelCalls?: unknown; outputTokens?: unknown };
            budget?: { frugal?: unknown };
          };
          if (
            turnKind === wantedKind &&
            data.status === "completed" &&
            data.budget?.frugal !== true &&
            typeof data.usage?.modelCalls === "number" &&
            typeof data.usage?.outputTokens === "number"
          ) {
            usageSamples.push({ modelCalls: data.usage.modelCalls, outputTokens: data.usage.outputTokens });
          }
        }
        const summary = summarizeCalibration(usageSamples.slice(-20));
        if (summary) {
          calibratedPriors = {
            calls: summary.calls,
            outputTokensPerCall: summary.outputTokensPerCall,
            sampleCount: summary.sampleCount,
          };
        }
      } catch {
        calibratedPriors = undefined;
      }
    }
    return estimateCost({
      priceBook: this.priceBook,
      modelKey: this.modelKey,
      taskKind: info.taskKind ?? "general",
      frugal: info.frugal === true,
      seedTokens,
      samples: samples.slice(-20),
      ...(sampleScope ? { sampleScope } : {}),
      excludedTruncated,
      ...(calibratedPriors ? { calibratedPriors } : {}),
    });
  }

  /** 按 actor 过滤后的工具面（窄口批 A）：组装期与计划面共用同一
   * 取值点；未接过滤器时即注册表全量。 */
  private visibleToolDefs(
    actor: ActorRef | undefined,
    disabledTools?: readonly string[],
  ): ToolDef[] {
    const all = this.tools.registry.list();
    const visible = this.pluginVisibilityFilter
      ? this.pluginVisibilityFilter(all, actor)
      : all;
    return filterDisabledToolDefs(visible, disabledTools);
  }

  /** 计划校验所见的工具视图（第二波批三）：注册表投影（名字＋风险级），proposePlan 与协议面 PATCH 编辑共用同一份。 */
  planToolViews(actor?: ActorRef, disabledTools?: readonly string[]): Map<string, PlanToolView> {
    const views = new Map<string, PlanToolView>();
    // T-230 U1/U2：chat-only/codeagent/fim-only 计划面无工具可列；
    // text-protocol 计划可列工具（执行走文本协议同一管线）。
    const form48 = (() => { try { return this.executionFormProvider?.()?.form; } catch { return undefined; } })()
      ?? this.executionForm; /* loopcont48 per-run truth */
    if (
      form48 === "chat-only" ||
      form48 === "codeagent" ||
      form48 === "fim-only"
    ) {
      return views;
    }
    for (const def of this.visibleToolDefs(actor, disabledTools)) {
      views.set(def.name, { name: def.name, riskClass: def.riskClass });
    }
    return views;
  }

  /**
   * 生成计划卡的内核半（T-84 第二波批三，W2-03）：一次规划引擎
   * 调用（＋至多一次带错重试）→ validatePlanSteps 规范化 → 计划
   * 基预估 → 落 loop/plan-proposed。卡本体（planId/status/version)
   * 由协议面补齐入卡表。生成不出合法卡就抛 PlanProposalError——
   * 永不降级成无计划直跑（干跑预览的意义就是先有卡）。规划调用
   * 在 run 外发生，其花费以 planningCostUsd 单独入卡/事件，永不
   * 进任何 run 的 totals（构造事实，非口头约定）。
   */
  async proposePlan(info: {
    sessionId: string;
    actor?: ActorRef;
    task: string;
    taskKind?: "coding" | "general";
    frugal?: boolean;
    planId: string;
    /** 推演预算（T-234 D3）：计划卡验证档 ceiling 的来源，与 run
     * 同一注入面；缺省走 DEFAULT_DEDUCTION_BUDGET（自托管 pro）。 */
    deductionBudget?: DeductionBudget;
    /** 本助手被关掉的内置工具（tool-wiring slice 1）：计划目录与
     * 校验视图同剔，不许计划引用已关工具。 */
    disabledTools?: readonly string[];
  }): Promise<{
    steps: PlanStep[];
    deduction: PlanCardDeduction;
    estimate: CostEstimate;
    planningCostUsd: number;
    digest: string;
  }> {
    const ceiling = (info.deductionBudget ?? DEFAULT_DEDUCTION_BUDGET)
      .verificationCeiling;
    const taskKind = info.taskKind ?? "general";
    const toolViews = this.planToolViews(info.actor, info.disabledTools);
    const catalogLines: string[] = [];
    for (const def of this.visibleToolDefs(info.actor, info.disabledTools)) {
      catalogLines.push(
        `- ${def.name}: ${def.description} args=${stableStringify(def.parameters as unknown as Record<string, unknown>)}`,
      );
    }
    const system = `${this.systemPrompt}\n${this.promptText("plan-instructions", "main") ?? PLAN_INSTRUCTIONS}\n\nTool catalog:\n${catalogLines.join("\n")}`;
    let issues: string[] = ["planning output was not produced"];
    let planningCostUsd = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const userText =
        attempt === 0
          ? info.task
          : `${info.task}\n\n[Your previous plan output was invalid: ${issues.join("; ")}. Output a corrected plan JSON only.]`;
      const result = await this.engine.complete({
        sessionId: info.sessionId,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userText },
        ],
        tools: [],
      });
      planningCostUsd += costUsd(
        this.priceBook,
        this.modelKey,
        normalizeUsage(this.vendor, result.rawUsage, result.usageDialect),
      );
      const parsed = parsePlanProposalText(result.text);
      if (!parsed.ok) {
        issues = parsed.issues;
        continue;
      }
      const verdict = validatePlanSteps(parsed.rawSteps, toolViews, {
        verificationCeiling: ceiling,
      });
      if (!verdict.ok) {
        issues = verdict.issues;
        continue;
      }
      const deductionVerdict = validatePlanDeduction(
        parsed.proposal,
        verdict.steps,
        ceiling,
      );
      if (!deductionVerdict.ok) {
        issues = deductionVerdict.issues;
        continue;
      }
      const estimate = this.estimateRunCost({
        sessionId: info.sessionId,
        ...(info.actor ? { actor: info.actor } : {}),
        taskKind,
        frugal: info.frugal === true,
        task: info.task,
        planSteps: verdict.steps.length,
      });
      const digest = planDigest(info.task, verdict.steps);
      this.log.append(
        info.sessionId,
        EventTypes.LoopPlanProposed,
        {
          planId: info.planId,
          version: 1,
          stepCount: verdict.steps.length,
          effectSteps: verdict.steps.filter((step) => step.effect === "effect").length,
          expectedUsd: estimate.expectedUsd,
          planningCostUsd,
          digest,
          // 推演两栏同账（T-234 D3）：判形/来源/最高验证档/边数，
          // 与 loop/deduction* 事件同词表，可审计校准。
          shape: deductionVerdict.deduction.shape,
          shapeSource: deductionVerdict.deduction.shapeSource,
          maxVerifyTier: planMaxVerifyTier(verdict.steps),
          edgeCount: deductionVerdict.deduction.edges.length,
          edgesSource: deductionVerdict.deduction.edgesSource,
          verificationCeiling: ceiling,
        },
        info.actor,
      );
      return {
        steps: verdict.steps,
        deduction: deductionVerdict.deduction,
        estimate,
        planningCostUsd,
        digest,
      };
    }
    throw new PlanProposalError(issues);
  }

  /**
   * 盘问判据组装（T-84 第二波批四，W2-04）：预估与策略阈值只在
   * loop 侧读（防协议面转手数字造成两处口径漂移），纯函数求值
   * 在 interview.ts。mode 短路不估（不白花取样功夫、gate 事件形
   * 状分路径）；信号路径以 estimateRunCost 同参取 expectedUsd。
   * 求值无论 needed 与否都落 loop/interview-gate——为什么问/为
   * 什么不问同样可审计。判据不读任何模型输出。
   */
  evaluateInterviewGateFor(info: {
    sessionId: string;
    actor?: ActorRef;
    task: string;
    taskKind?: "coding" | "general";
    frugal?: boolean;
    mode: InterviewMode;
  }): InterviewGate & { needed: boolean } {
    const taskChars = info.task.length;
    const quoteThresholdUsd = this.budgetPolicy?.quoteThresholdUsd;
    let verdict: InterviewGate & { needed: boolean };
    if (info.mode !== "auto") {
      verdict = evaluateInterviewGate({
        mode: info.mode,
        ...(quoteThresholdUsd !== undefined ? { quoteThresholdUsd } : {}),
        taskChars,
      });
    } else {
      const estimate = this.estimateRunCost({
        sessionId: info.sessionId,
        ...(info.actor ? { actor: info.actor } : {}),
        taskKind: info.taskKind ?? "general",
        frugal: info.frugal === true,
        task: info.task,
      });
      verdict = evaluateInterviewGate({
        mode: info.mode,
        expectedUsd: estimate.expectedUsd,
        ...(quoteThresholdUsd !== undefined ? { quoteThresholdUsd } : {}),
        taskChars,
      });
    }
    this.log.append(
      info.sessionId,
      EventTypes.LoopInterviewGate,
      {
        needed: verdict.needed,
        reasons: verdict.reasons,
        mode: info.mode,
        s1Active: verdict.s1Active,
        taskChars,
        ...(verdict.expectedUsd !== undefined ? { expectedUsd: verdict.expectedUsd } : {}),
        ...(verdict.quoteThresholdUsd !== undefined
          ? { quoteThresholdUsd: verdict.quoteThresholdUsd }
          : {}),
      },
      info.actor,
    );
    return verdict;
  }

  /**
   * 生成盘问问题的内核半（T-84 第二波批四，W2-04）：一次提问引
   * 擎调用（＋至多一次带错重试）→ validateInterviewQuestions 规
   * 范化 → 落 loop/interview-started。记录本体（interviewId/
   * status/gate）由协议面补齐入记录表。生成不出合格问题就抛
   * InterviewProposalError——永不降级成无盘问直跑（盘问的意义
   * 就是先问透；问不出来就明说，不偷偷绕过）。提问调用在 run
   * 外发生，其花费以 interviewCostUsd 单独入记录/事件，永不进
   * 任何 run 的 totals（构造事实，非口头约定）。
   */
  async proposeInterview(info: {
    sessionId: string;
    actor?: ActorRef;
    task: string;
    interviewId: string;
  }): Promise<{ questions: InterviewQuestion[]; interviewCostUsd: number }> {
    const system = `${this.systemPrompt}\n${this.promptText("interview-instructions", "main") ?? INTERVIEW_INSTRUCTIONS}`;
    let issues: string[] = ["interview output was not produced"];
    let interviewCostUsd = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const userText =
        attempt === 0
          ? info.task
          : `${info.task}\n\n[Your previous interview output was invalid: ${issues.join("; ")}. Output a corrected interview JSON only.]`;
      const result = await this.engine.complete({
        sessionId: info.sessionId,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userText },
        ],
        tools: [],
      });
      interviewCostUsd += costUsd(
        this.priceBook,
        this.modelKey,
        normalizeUsage(this.vendor, result.rawUsage, result.usageDialect),
      );
      const parsed = parseInterviewProposalText(result.text);
      if (!parsed.ok) {
        issues = parsed.issues;
        continue;
      }
      const verdict = validateInterviewQuestions(parsed.rawQuestions);
      if (!verdict.ok) {
        issues = verdict.issues;
        continue;
      }
      this.log.append(
        info.sessionId,
        EventTypes.LoopInterviewStarted,
        {
          interviewId: info.interviewId,
          questionCount: verdict.questions.length,
          branches: uniqueValues(verdict.questions.map((question) => question.branch)),
          interviewCostUsd,
        },
        info.actor,
      );
      return { questions: verdict.questions, interviewCostUsd };
    }
    throw new InterviewProposalError(issues);
  }

  /** 可观测读数：缓存命中率（全程）与观测到的调用数（验收读数面）。 */
  metrics(): {
    cacheHitRate: number;
    cacheObservedCalls: number;
    /** 输入成本节省率（全程）；无带费率调用时 null，不编数。 */
    cacheSavingsRate: number | null;
    /** 缓存写入 token（全程，写侧体量读数面）。 */
    cacheWriteTokens: number;
  } {
    return {
      cacheHitRate: this.cacheObserver.overallHitRate(),
      cacheObservedCalls: this.cacheObserver.calls,
      cacheSavingsRate: this.cacheObserver.overallSavingsRate(),
      cacheWriteTokens: this.cacheObserver.writeTokens,
    };
  }

  /**
   * 推演协议（T-234 D1）：run 起始注入的推演预算参数（托管面按
   * 订阅档位查表下发，框架只读参数不感知订阅）。缺省＝自托管
   * Pro 口径。LoopRunOptions 本体在漂移文件 types.ts，本字段以
   * 交集形挂在 run 签名上，不碰漂移文件。
   */
  async run(
    options: LoopRunOptions & {
      deductionBudget?: DeductionBudget;
      /** 推演角色（T-234 D5）：互派任务书分工，随规程段注入并盖进推演事件。 */
      deductionRole?: DeductionRole;
    },
  ): Promise<LoopRunResult> {
    const { sessionId, actor } = options;
    const taskKind = options.taskKind ?? "general";
    /* loopcont48: form is per-run truth, not build-time freeze. */
    const peekedForm48 = (() => { try { return this.executionFormProvider?.(); } catch { return undefined; } })();
    const runExecutionForm48 = peekedForm48?.form ?? this.executionForm;
    const runExecutionEvidence48 = peekedForm48?.evidence ?? this.executionEvidence;
    // let 而非常量：暂停时长在恢复时平移进来（批四 D1——时长硬顶
    // 只计活跃时长，暂停不烧顶）。
    let startedAt = Date.now();
    const state: LoopState = {
      history: [],
      totals: zeroUsageTotals(), /* D169 */
      steps: 0,
      trace: [],
      checkpointIds: [],
      interventions: 0,
    };
    // limits1 生效阈值：显式 maxHistoryTokens > pct×生效窗口
    // （用户自填窗口优先于注册表证据；窗口未知按 32k 保守假设
    // 派生 pct）> 用户窗口×0.6 派生 > 装配阈值。无 320k 封顶——
    // 摘要分块串行（maybeCondense），大阈值不再整段喂摘要调用。
    {
      const runWindow = options.generation?.contextWindowTokens
        ?? runExecutionEvidence48?.contextWindowTokens;
      if (options.condenser?.maxHistoryTokens !== undefined) {
        state.runThreshold = Math.max(2000, Math.floor(options.condenser.maxHistoryTokens));
      } else if (options.condenser?.pct !== undefined) {
        state.runThreshold = Math.max(2000, Math.floor((runWindow ?? 32_000) * options.condenser.pct / 100));
      } else if (options.generation?.contextWindowTokens !== undefined) {
        state.runThreshold = deriveMaxHistoryTokens(options.generation.contextWindowTokens);
      }
      if (options.condenser?.enabled !== undefined) state.runCondenserEnabled = options.condenser.enabled;
      if (options.limits?.maxSteps !== undefined) state.runMaxSteps = options.limits.maxSteps;
    }
    this.ruleDetector.reset();

    // —— 用户回合开始通知（B-M03 第二批）：仅用户来源回合（缺
    // 省/interactive）触发——automation（watch 投递/定时）与
    // delegation（派活）不是用户开口，不许触发抢话类旁路动作。
    // 钩子是旁路面：抛错吞掉，绝不挡回合。
    if (this.userTurnStartHook && (options.origin ?? "interactive") === "interactive") {
      try {
        this.userTurnStartHook({ sessionId, ...(actor ? { actor } : {}), origin: "interactive" });
      } catch {
        // 旁路钩子故障不影响回合本体。
      }
    }

    // —— run 作用域与同 run 工具结果 URL 累积（T-139 富卡片批）：
    // 作用域 id 每次 run() 铸造一份（循环实例内计数，同 run 的
    // 全部工具调用同值、跨 run 必不同），经管线注入
    // ToolCallContext.runId，供 present_card 的单 run 发卡封顶
    // 记数；URL 集合在每个工具结局后从结果正文/clientDetails
    // 提取累积、调用前以快照注入 ToolCallContext.priorToolUrls，
    // 供 url 型 image 的同 run 来源校验。两者都是呈现/作用域
    // 口径，不参与权限/计费/路由。
    const toolRunScope = `loop-run-${++this.toolRunScopeSeq}`;
    const runToolUrls = new Set<string>();

    // —— 运行装配（T-84 批七，U-1）：mode 在装配期一次性判定
    // （显式 mode 优先，其次 origin 映射），清单以 run/assembled
    // 入运行记录；管线经 activeAssemblies 按会话解析消费。收尾
    // 派生的窗口起点在此钉住（只看本 run 的事件，不吃同会话旧
    // run 的账）。装配服务未注入时整段不存在，行为与既往一致。
    const sessionSeqAtStart = arrayAtLast(this.log.readSession(sessionId), -1)?.sessionSeq ?? 0;

    // —— 推演预算（T-234 D1）：run 起始注入定版——升/降级下个
    // run 生效，不变更在跑 run。无下发＝自托管 Pro 缺省。预算账
    // 每 run 一条（D2 推演事件的 budget 字段同形，实际消耗 D2
    // 另记）；规程段在装配段注入稳定桶（见形态段注入处）。
    const deductionBudget = options.deductionBudget ?? DEFAULT_DEDUCTION_BUDGET;
    const deductionRole = options.deductionRole;
    this.log.append(
      sessionId,
      LOOP_DEDUCTION_BUDGET_EVENT,
      {
        budget: deductionBudget,
        ...(deductionRole ? { role: deductionRole } : {}),
      },
      actor,
    );
    // —— 推演留痕状态（T-234 D2）：已接受 record、被拒尝试、
    // generation record 数、选择工具是否真用过。声明在 finish
    // 之前——收尾消耗事件在 finish 统一口落（所有终态）。
    const deductionState = {
      records: [] as DeductionRecord[],
      rejectedAttempts: 0,
      generationRecords: 0,
      choiceUsed: false,
      duplicateSuppressed: 0,
      consumptionLogged: false,
    };
    const deductionConsumed = (record?: DeductionRecord) => ({
      candidates: record?.candidates.length ?? 0,
      generationRecords: deductionState.generationRecords,
      rejectedAttempts: deductionState.rejectedAttempts,
      verificationTierUsed: record?.verificationTierUsed ?? null,
      roundsUsed: record?.roundsUsed ?? null,
    });
    /** 接受一条 record：落 loop/deduction 事件（候选/假设原文与
     * 会话历史同级存事件日志，不新增外发面；跨租户靠会话分片）。 */
    const acceptDeductionRecord = (
      record: DeductionRecord,
      channel: "tool" | "fenced",
    ): boolean => {
      // 纠正轮重发同一条 record（同形＋同候选 label 集）不重复
      // 计量：呈现纠正要求重发终答，模型顺手把块/调用再发一遍
      // 不许把 generation 轮次帽烧穿成失败循环（真跑实证）。
      const labelKey = record.candidates.map((c) => c.label).join("\n");
      const duplicate = deductionState.records.some(
        (existing) =>
          existing.shape === record.shape &&
          existing.candidates.map((c) => c.label).join("\n") === labelKey,
      );
      if (duplicate) {
        deductionState.duplicateSuppressed++;
        return false;
      }
      deductionState.records.push(record);
      if (record.shape === "generation") deductionState.generationRecords++;
      this.log.append(
        sessionId,
        LOOP_DEDUCTION_EVENT,
        {
          disposition: "accepted",
          channel,
          ...(deductionRole ? { role: deductionRole } : {}),
          record,
          budget: { ...deductionBudget, consumed: deductionConsumed(record) },
        },
        actor,
      );
      return true;
    };
    /** raw 形重复判定（帽校验之前）：纠正轮重发同一 record 不
     * 许先被轮次帽拒绝成失败循环。 */
    const isDuplicateDeductionRecord = (raw: unknown): boolean => {
      if (!raw || typeof raw !== "object") return false;
      const obj = raw as { shape?: unknown; candidates?: unknown };
      if (typeof obj.shape !== "string" || !Array.isArray(obj.candidates)) {
        return false;
      }
      const labels = obj.candidates.map((c) =>
        c && typeof c === "object"
          ? String((c as { label?: unknown }).label ?? "")
          : "",
      );
      const labelKey = labels.join("\n");
      return deductionState.records.some(
        (existing) =>
          existing.shape === obj.shape &&
          existing.candidates.map((c) => c.label).join("\n") === labelKey,
      );
    };
    /** 拒绝一条 record：计数计入消耗并落拒绝账（校准数据源）。 */
    const rejectDeductionRecord = (
      code: string,
      issues: string[],
      channel: "tool" | "fenced",
      shape?: unknown,
    ): void => {
      deductionState.rejectedAttempts++;
      this.log.append(
        sessionId,
        LOOP_DEDUCTION_EVENT,
        {
          disposition: "rejected",
          channel,
          code,
          issues,
          ...(typeof shape === "string" ? { shape } : {}),
          budget: { ...deductionBudget, consumed: deductionConsumed() },
        },
        actor,
      );
    };

    // —— 追问建议筹码状态（T-231 B1）：条数帽按推演预算档位派
    // 生（free≤2、其余≤3）；每 run 至多接受一次，接受后存入
    // run 状态、finish 时仅 completed 才随 result/finished 出面。
    // 失败静默无筹码：dropped 只落 loop/suggestions 账供出现率
    // 校准，绝不纠正循环、绝不阻塞终答（与 deduction 相反）。
    const suggestionCap = suggestionCapForBudget(deductionBudget);
    const suggestionsState: { accepted?: string[] } = {};
    const acceptSuggestions = (
      suggestions: string[],
      channel: SuggestionsChannel,
    ): void => {
      suggestionsState.accepted = suggestions;
      this.log.append(
        sessionId,
        LOOP_SUGGESTIONS_EVENT,
        {
          disposition: "accepted",
          channel,
          count: suggestions.length,
          cap: suggestionCap,
          tier: deductionBudget.tier,
        },
        actor,
      );
    };
    const dropSuggestions = (
      channel: SuggestionsChannel,
      count: number,
      issues: string[],
    ): void => {
      this.log.append(
        sessionId,
        LOOP_SUGGESTIONS_EVENT,
        {
          disposition: "dropped",
          channel,
          count,
          cap: suggestionCap,
          tier: deductionBudget.tier,
          issues,
        },
        actor,
      );
    };

    // —— 跨回合历史回灌（T-147）：opt-in 时从本会话事件账折叠先
    // 前回合原文作历史种子。种子只入内存历史、不重复落账（原文
    // 事件已在账，回放等价不变）；缺省关、行为逐字不变。
    if (options.seedHistory) {
      // 种子上限随生效压缩阈值派生（U3；2026-12-19 阈值一半
      // →八成）：显式 maxTokens 仍覆盖；估算口径带 tokenizer
      // 类别同源。回合数缺省不限（见 SEED_HISTORY_DEFAULT_MAX_TURNS）。
      const seedCaps = options.seedHistory === true ? {} : options.seedHistory;
      const seeded = seedHistoryFromEvents(this.log.readSession(sessionId), {
        ...seedCaps,
        ...(seedCaps.maxTokens === undefined && (state.runThreshold !== undefined || this.condenser)
          ? { maxTokens: Math.floor((state.runThreshold ?? this.condenser!.maxHistoryTokens) * 0.8) }
          : {}),
        ...(this.estimateOptions().tokenizerClass
          ? { tokenizerClass: this.estimateOptions().tokenizerClass }
          : {}),
      });
      if (seeded.length) state.history.push(...seeded);
    }

    // —— 轻回合判定（T-147）：文本判定（isLightChatText）＋三闸
    // （纠正轮/带附件指代/带图回合永不轻）。结果两用：意图快路
    // （整段跳过结构化等待，见下方意图段）与事实段分层（经
    // memoryContext info 透传 lightTurn，装配侧切核心层）。
    const lightTurn =
      options.intentCorrection !== true &&
      !(options.intentReferences && options.intentReferences.length > 0) &&
      !(options.imageRefs && options.imageRefs.length > 0) &&
      isLightChatText(options.task);

    // —— 朗读意图定向（T-226）：任务原文带明确朗读指令时，本 run
    // 把 speak 从延迟集提升为可见工具（装配段）、user 消息附定
    // 向要求（buildUserMessage）、且终答未见 speak 成功调用时
    // 收尾走确定性兜底（speakFallback，下方）。只对真人交互回
    // 合：自动化/委派/计划卡执行/只出计划的 run，任务文本不是
    // 用户当面的朗读指令，一律不碰；马拉松影子 run（sessionId
    // 带 protocol/marathon.ts 的 MARATHON_SHADOW_MARKER
    // "--bwmarathon-"，内核不反引 protocol 故用字面量对齐）同
    // 理。判定纯函数与词表见 speak-intent.ts。
    const speakIntentPattern =
      (options.origin ?? "interactive") === "interactive" &&
      options.planOnly !== true &&
      options.plan === undefined &&
      !sessionId.includes("--bwmarathon-")
        ? speakIntentPatternId(options.task)
        : undefined;
    // 形态门（T-230 U1 审计 R7＋U2）：无工具形态没有 speak 工具，
    // 朗读注记/提升/兜底全不触发，不许命令模型调不存在的工具；
    // text-protocol 形态 speak 经文本协议可调，放行。
    const speakIntent =
      speakIntentPattern !== undefined &&
      options.toolAccess !== "none" &&
      (runExecutionForm48 === undefined ||
        runExecutionForm48 === "tools" ||
        runExecutionForm48 === "text-protocol");
    let speakEligible = false;
    let speakPromoted = false;
    let speakSpokenByModel = false;
    let speakAttemptedByModel = false;
    if (speakIntent) {
      this.log.append(
        sessionId,
        LOOP_SPEAK_INTENT_EVENT,
        { pattern: speakIntentPattern, via: "task-text" },
        actor,
      );
    }

    const resolvedMode: RunMode =
      options.mode ?? ((options.origin ?? "interactive") === "automation" ? "unattended" : "attended");
    const runAssembly = this.assemblyService
      ? this.assemblyService.assembleRun({
          sessionId,
          mode: resolvedMode,
          registry: this.tools.registry,
          policy: this.tools.approvalPolicy,
          tier: this.tools.workspacePolicy.tier,
          ...(actor ? { actor } : {}),
        })
      : undefined;
    if (runAssembly) this.activeAssemblies.set(sessionId, runAssembly);

    // —— 深度研究模式状态（T-84 特色批八）：声明须在 finish 之
    // 前（准入拒绝等早收口路径会先于 begin 段执行到 finish）；
    // began 只在 hooks.begin 成功后置位，finish 内据此收台账。
    let researchBlock: string | null = null;
    let researchBegan = false;

    // —— 社会研究模式状态（T-84 第二波批二十七）：与研究状态同
    // 声明纪律；与研究模式互斥（受理段已拒双开），同 run 至多
    // 一种模式活跃。
    let socialBlock: string | null = null;
    let socialBegan = false;

    // —— 预算段状态（T-84 第二波批二）：同研究状态的声明纪律——
    // budgetPlan 在 TurnStart 后的预算段赋值，但 finish（定义在
    // 前）要在终局合拢 budget 同账块，故先行声明。undefined＝本
    // run 预算未激活（无预算事件、finished 不带 budget 块）。
    let budgetPlan:
      | {
          estimate: CostEstimate;
          reserved?: { reservedUsd: number; source: BudgetReserveSource };
        }
      | undefined;

    // —— 计划段状态（T-84 第二波批三）：同预算段的声明纪律——
    // planState 在 TurnStart 后的计划段赋值，finish 合拢 plan 块。
    // undefined＝本 run 无计划（零计划事件、行为逐字不变）。
    let planState:
      | {
          snapshot: ApprovedPlanSnapshot;
          cursor: number;
          consumed: number;
          offscriptReads: number;
          deviation?: PlanDeviation;
        }
      | undefined;

    // —— 上下文健康账状态（T-84 第二波批十三，W2-13）：步循环顶
    // 逐步更新峰值历史与预警档位、首步落逐段组装账；finish 合拢
    // contextPeak。分段长度在组装各段追加点捕获（chars），计量
    // 只读不改组装本身。peak 为 0＝没跑到步循环，finished 不带键。
    let peakHistoryTokens = 0;
    let assemblyRecorded = false;
    let warnedRank = 0; // 0=ok/未发 1=warn 2=critical（只升档落账，回落重置）

    // —— 答复缓存段状态（T-84 第二波批十四，W2-14）：声明纪律同
    // 预算/计划段——检查点在 TurnStart 后赋值，finish 要据此做写
    // 资格复核，故先行声明。cacheCandidate＝本 run 过了读资格且
    // 未命中（命中路径不赋值，写复核结构上不会自存回放答）；
    // cacheServed＝本 run 已由缓存服务（钩子标记据此）。
    let cacheCandidate: AnswerCacheLookupInput | undefined;
    let cacheServed = false;
    // 缓存候选时预建的用户消息：检查点前构建（命中路径自 lookup
    // 起须全程同步，见缓存段），未命中时主链建消息点复用、不重建。
    let prebuiltUserMessage: UnifiedMessage | undefined;
    const segmentChars = { memory: 0, skills: 0, intent: 0, emotion: 0, behavior: 0 };
    // 形态段/推演规程段等框架追加段的原文累积（T-234 D1）：组装账
    // 冻结段集不新增段，追加段计量并入 system-base——不计量则
    // context-insight 占比和 <1（规程段约 4k 字符，不可忽略）。
    let appendedSystemText = "";

    // —— 引擎归因游标（503 真兜底批）：run 开始钉住归因窗口起点，
    // finish 按窗口读 servedBy/fallbackUsed 回填 result 与终局事件
    // （引擎实例按会话缓存复用，窗口靠游标切分；引擎未实现归因
    // 口时 mark 恒 0、读回 undefined，行为与既往逐字一致）。
    const attributionMark = this.engine.markAttribution?.() ?? 0;

    const finish = (partial: Omit<LoopRunResult, "sessionId" | "steps" | "usage" | "checkpointIds">): LoopRunResult => {
      let adjusted = partial;
      /* loop59 P1: a cancel landing after assembly (model call in
         flight, no assistant text yet) ledgered only the user
         bubble + English summary — dangling question, no stopped
         marker. If this turn has no assistant message, land the
         localized stopped bubble and summary before LoopFinished. */
      if (adjusted.status === "cancelled") {
        try {
          const hasAssistant59 = this.log.readSession(sessionId).some((event) =>
            event.sessionSeq > sessionSeqAtStart
            && event.type === EventTypes.LoopMessage
            && (event.data as { role?: unknown })?.role === "assistant"
            && typeof (event.data as { content?: unknown })?.content === "string"
            && ((event.data as { content: string }).content).trim().length > 0);
          if (!hasAssistant59) {
            const stopped59 = runStoppedText59(options.language, options.task);
            this.log.append(sessionId, EventTypes.LoopMessage,
              { role: "assistant", content: stopped59 }, actor);
            adjusted = { ...adjusted, summary: stopped59 };
          }
        } catch { /* ledger read failure must not block the terminal */ }
      }
      let derivedOutcome: "success" | "incomplete" | undefined;
      let derivedDenied: { callId: string; tool: string; code: string }[] | undefined;
      if (runAssembly && runAssembly.mode === "unattended") {
        // —— 悬挂清零断言（U-7）：无人值守运行收尾时名下 pending
        // 票据必须为 0（改写后本不应产生；漏网票据在此现形）。
        // 断言失败记审计事件并把运行标 failed，不许静默收尾。
        if (this.approvalGuard) {
          const pending = this.approvalGuard.pendingTickets(sessionId);
          if (pending.length > 0) {
            this.log.append(
              sessionId,
              EventTypes.RunHangingTickets,
              {
                phase: "run-end",
                surface: "approval-guard",
                callIds: pending.map((ticket) => ticket.callId),
                disposition: "run-marked-failed",
              },
              actor,
            );
            adjusted = {
              ...adjusted,
              status: "failed",
              summary: `Run failed: ${pending.length} approval ticket(s) still pending at the end of an unattended run (hanging-ticket assertion, U-7)`,
            };
          }
        }
        // —— 「没确认」收尾派生（U-6b）：未被替代的装配拒绝把
        // outcome 降格为 incomplete 并逐条列入终局记录。
        const derivation = deriveRunOutcome(this.log, sessionId, {
          afterSessionSeq: sessionSeqAtStart,
        });
        derivedOutcome = derivation.outcome;
        if (derivation.outcome === "incomplete") {
          derivedDenied = derivation.deniedCalls.map((call) => ({
            callId: call.callId,
            tool: call.tool,
            code: call.code,
          }));
          if (adjusted.status === "completed") {
            adjusted = {
              ...adjusted,
              summary: `${adjusted.summary} — incomplete: ${derivation.deniedCalls.length} unconfirmed action(s) were denied at assembly and never substituted (${derivation.deniedCalls.map((call) => `${call.tool} [${call.code}]`).join(", ")})`,
            };
          }
        }
      }
      if (runAssembly) this.activeAssemblies.delete(sessionId);
      // —— 研究收尾（特色批八）：LoopFinished 之前收台账并落
      // research/finished——汇总只记账目（检索/取证/钉数、报告
      // 路径），未提交报告即收尾时 reportMissing 如实现形。
      // end 抛错只落 research/failed，不回滚已定的终局。
      if (researchBegan && this.researchHooks) {
        researchBegan = false;
        try {
          const summary = this.researchHooks.end({
            sessionId,
            ...(actor ? { actor } : {}),
            task: options.task,
          });
          if (summary) {
            this.log.append(
              sessionId,
              EventTypes.ResearchFinished,
              {
                searches: summary.searches,
                fetches: summary.fetches,
                pins: summary.pins,
                capped: summary.capped,
                ...(summary.reportPath ? { reportPath: summary.reportPath } : {}),
                reportMissing: !summary.reportPath,
              },
              actor,
            );
          }
        } catch {
          this.log.append(sessionId, EventTypes.ResearchFailed, { reason: "end-error" }, actor);
        }
      }
      // —— 社会研究收尾（批二十七）：与研究收尾同式——LoopFinished
      // 之前收台账并落 social/finished，未提交简报即收尾时
      // briefMissing 如实现形；end 抛错只落 social/failed。
      if (socialBegan && this.socialHooks) {
        socialBegan = false;
        try {
          const summary = this.socialHooks.end({
            sessionId,
            ...(actor ? { actor } : {}),
            task: options.task,
          });
          if (summary) {
            this.log.append(
              sessionId,
              EventTypes.SocialFinished,
              {
                scans: summary.scans,
                pins: summary.pins,
                capped: summary.capped,
                ...(summary.briefPath ? { briefPath: summary.briefPath } : {}),
                briefMissing: !summary.briefPath,
              },
              actor,
            );
          }
        } catch {
          this.log.append(sessionId, EventTypes.SocialFailed, { reason: "end-error" }, actor);
        }
      }
      // —— 终态原因码（第二波批二冻结 schema）：调用点显式传码
      // 优先（熔断/报价门/准入/罢工），缺省按 status/cap 派生。
      // 悬挂票据断言把终局改写成 failed 时不带码 → 派生 failed，
      // 是真故障口径，不冒充熔断（单向不变量，见 run-terminal）。
      const reasonCode = adjusted.reasonCode ?? reasonCodeForStatus(adjusted.status, adjusted.cap);
      // —— 预算同账合拢（第二波批二）：预估/预留/实耗/偏差一处
      // 落定，W2-17 只读此块。报价门拒绝的 run 没跑过，偏差不
      // 定义（spent=0 不是「省下 100%」），显式摘除。
      let budgetOutcome: ReturnType<typeof budgetOutcomeOf> | undefined;
      if (budgetPlan) {
        budgetOutcome = budgetOutcomeOf(budgetPlan.estimate, budgetPlan.reserved, state.totals.costUsd);
        if (reasonCode === "budget-quote-required") delete budgetOutcome.deviationRatio;
      }
      // —— 计划同账合拢（第二波批三）：卡/消费/偏差一处落定，
      // W2-17 只读此块。计数与 plan-step 事件出自同一游标计数
      // 器，折叠中途态与终局账不会跳变。活动计划登记在此注销
      // （循环侧单点，与终局同点，不靠协议面回调）。
      let planOutcome: PlanOutcome | undefined;
      if (planState) {
        const remaining = planState.snapshot.steps.slice(planState.cursor);
        planOutcome = {
          planId: planState.snapshot.planId,
          version: planState.snapshot.version,
          digest: planState.snapshot.digest,
          totalSteps: planState.snapshot.steps.length,
          effectSteps: planState.snapshot.steps.filter((step) => step.effect === "effect").length,
          consumedSteps: planState.consumed,
          offscriptReads: planState.offscriptReads,
          ...(adjusted.status === "completed" &&
          remaining.some((step) => step.effect === "read")
            ? { skippedReadSteps: remaining.filter((step) => step.effect === "read").length }
            : {}),
          ...(planState.deviation ? { deviation: planState.deviation } : {}),
        };
      }
      // —— 四段清单合拢（第二波批七，W2-07）：装配注入的提供者
      // 在收尾时点派生「已办/已回/待发/挂起」，随 result 与
      // finished 载荷同账，W2-17 只读不重算。提供者失败隔离：
      // 抛错只落 checklistError 留痕——不改终局、不静默吞；未
      // 注入/回 undefined 时两键整体缺省（与未接线逐字一致）。
      let runChecklist: RunChecklist | undefined;
      let checklistError: string | undefined;
      if (this.runChecklistProvider) {
        try {
          runChecklist = this.runChecklistProvider({
            sessionId,
            ...(actor ? { actor } : {}),
            startedAtMs: startedAt,
            sinceSeq: sessionSeqAtStart,
          });
        } catch (error) {
          checklistError = errorMessage(error);
        }
      }
      // —— 失败进度结转（TG 稳定性修复批，2026-11-23）：failed 且
      // 已办结动作非空时置 run 级 carriedOver——下一轮起点据此从
      // 本条 finished 载荷派生结转注记（见 carryOverNote）。清单
      // 缺席/派生失败时不置：没有可信清单就不许声称结转。
      const carriedOver =
        adjusted.status === "failed" &&
        runChecklist !== undefined &&
        runChecklist.done.byState.done > 0;
      if (options.plan) this.activePlans.delete(sessionId);
      // —— 上下文峰值合拢（W2-13）：收尾时点再测一次现行历史
      // （末步增长在步循环顶测不到），与步内峰值取大。健康度
      // 的现行等级恒由此派生（deriveContextHealth）。
      if (state.steps > 0) {
        const finalHistoryTokens = Math.round(
          estimateMessagesTokens(state.history, this.estimateOptions()) *
            (state.estimateScale ?? 1),
        );
        if (finalHistoryTokens > peakHistoryTokens) peakHistoryTokens = finalHistoryTokens;
      }
      const contextPeak =
        peakHistoryTokens > 0
          ? {
              historyTokens: peakHistoryTokens,
              level: contextLevel(contextRatio(peakHistoryTokens, state.runThreshold ?? this.condenser?.maxHistoryTokens ?? null)),
              threshold: state.runThreshold ?? this.condenser?.maxHistoryTokens ?? null,
            }
          : undefined;
      // —— 答复缓存写复核（第二波批十四，W2-14）：候选 run 的终答
      // 入缓存——completed＋真答非空不超限＋确有模型调用＋本 run
      // 窗口零 tool/invoke（机械排除一切带工具的 run，含只读：读
      // 数依赖实时状态、不在指纹内，设计 §3.4/§3.11）＋窗口零
      // loop/slot-updated（收尾复核补门，DS 收尾复核 A.1 实证：
      // 意图侧结构化产出无需工具即可写槽——带会话态副作用的
      // run 与带工具的 run 同罪，不入缓存；file-tool 来源的写槽
      // 本就被 tool/invoke 门覆盖，此门专堵 intent 来源）。提供
      // 者拒绝（该 bot 关停等）回 undefined＝不入账；抛错落
      // cache-failed 降级。入账落 cache-stored，stored 块并进
      // result 与 finished（W2-17 对位面）。
      let cacheStoredBlock: { stored: true; keyHash: string } | undefined;
      if (
        cacheCandidate &&
        adjusted.status === "completed" &&
        typeof adjusted.finalText === "string" &&
        adjusted.finalText.length > 0 &&
        adjusted.finalText.length <= ANSWER_CACHE_ANSWER_MAX_CHARS &&
        state.totals.modelCalls >= 1 &&
        derivedOutcome !== "incomplete" &&
        this.answerCacheProvider
      ) {
        const windowEvents = this.log.readSession(sessionId);
        const usedTools = windowEvents.some(
          (event) =>
            event.sessionSeq > sessionSeqAtStart && event.type === EventTypes.ToolInvoke,
        );
        const wroteSlots = windowEvents.some(
          (event) =>
            event.sessionSeq > sessionSeqAtStart && event.type === EventTypes.LoopSlotUpdated,
        );
        if (!usedTools && !wroteSlots) {
          const recordedAt = Date.now();
          try {
            const recorded = this.answerCacheProvider.record(
              cacheCandidate,
              adjusted.finalText,
              recordedAt,
            );
            if (recorded) {
              cacheStoredBlock = { stored: true, keyHash: recorded.keyHash };
              this.log.append(
                sessionId,
                EventTypes.LoopCacheStored,
                { keyHash: recorded.keyHash, answeredAt: recordedAt, ttlMs: recorded.ttlMs },
                actor,
              );
            }
          } catch {
            this.log.append(
              sessionId,
              EventTypes.LoopCacheFailed,
              { phase: "record", reason: "provider-error" },
              actor,
            );
          }
        }
      }
      const cacheBlock =
        adjusted.status === "completed" ? (cacheStoredBlock ?? adjusted.cache) : undefined;
      // —— 引擎归因合拢（503 真兜底批）：本 run 窗口内实际 served
      // 的条目与是否走了备用通道，随 result 与 finished 同账。
      // catch 点已显式给出的字段（整体失败时的 fallbackReason）
      // 优先，引擎归因只补位。
      const engineAttribution = this.engine.runAttributionSince?.(attributionMark);
      const fallbackUsed = adjusted.fallbackUsed ?? engineAttribution?.fallbackUsed;
      const servedBy = adjusted.servedBy ?? engineAttribution?.servedBy;
      const fallbackReason = adjusted.fallbackReason ?? engineAttribution?.fallbackReason;
      // —— run 级 MCP 连接健康合拢（T-170 一期）：提供者故障只丢
      // 本字段（健康回写是附带面，不许反噬终局落账），快照为空
      // 时整体缺省（无 run 连接的 run 载荷逐字不变）。
      let mcpServersHealth: import("../../tools/mcp-run.js").RunMcpServerHealth[] | undefined;
      if (this.mcpRunHealthProvider) {
        try {
          const snapshot = this.mcpRunHealthProvider();
          if (snapshot.length > 0) mcpServersHealth = [...snapshot];
        } catch {
          mcpServersHealth = undefined;
        }
      }
      // 推演摘要同账（T-234 D3）：有已接受 record 才带，计划卡
      // 两栏与完成载荷同源；无 record 整体缺省，不编造判形。
      const deductionSummary = deductionRunSummary(deductionState.records);
      // 追问筹码收口（T-231 B1）：仅 completed 且有已接受筹码
      // 才带——cancelled/failed/capped 不带，缓存命中服务回合
      // 无新生成不带。partial 自带的 suggestions 一律摘除，唯一
      // 来源是本 run 已接受状态（防调用点绕过校验塞字段）。
      const { suggestions: _partialSuggestions, ...adjustedRest } = adjusted;
      const acceptedSuggestions =
        adjusted.status === "completed" &&
        !cacheServed &&
        suggestionsState.accepted?.length
          ? [...suggestionsState.accepted]
          : undefined;
      const result: LoopRunResult = {
        ...adjustedRest,
        reasonCode,
        ...(deductionSummary ? { deduction: deductionSummary } : {}),
        ...(acceptedSuggestions ? { suggestions: acceptedSuggestions } : {}),
        ...(fallbackUsed !== undefined ? { fallbackUsed } : {}),
        ...(servedBy ? { servedBy } : {}),
        ...(fallbackReason ? { fallbackReason } : {}),
        ...(mcpServersHealth ? { mcpServersHealth } : {}),
        ...(budgetOutcome ? { budget: budgetOutcome } : {}),
        ...(planOutcome ? { plan: planOutcome } : {}),
        ...(runChecklist ? { checklist: runChecklist } : {}),
        ...(checklistError !== undefined ? { checklistError } : {}),
        ...(carriedOver ? { carriedOver: true } : {}),
        ...(contextPeak ? { contextPeak } : {}),
        ...(cacheBlock ? { cache: cacheBlock } : {}),
        ...(derivedOutcome !== undefined ? { outcome: derivedOutcome } : {}),
        sessionId,
        steps: state.steps,
        usage: { ...state.totals },
        checkpointIds: [...state.checkpointIds],
      };
      // —— 推演消耗汇总（T-234 D2）：本 run 有 record 或被拒尝
      // 试才落，finish 统一口覆盖所有终态（completed/failed/
      // cancelled/cap）。decider 与选择工具实际使用矛盾时标记
      // （record 说用户定卦却没走选择工具，或走了选择工具却无
      // 一条 record 记 user 定卦），供校准审计。
      if (
        !deductionState.consumptionLogged &&
        (deductionState.records.length > 0 ||
          deductionState.rejectedAttempts > 0)
      ) {
        deductionState.consumptionLogged = true;
        const deciders = deductionState.records.map((r) => r.decider);
        const deciderMismatch =
          (deciders.includes("user") && !deductionState.choiceUsed) ||
          (deductionState.choiceUsed &&
            deductionState.records.length > 0 &&
            !deciders.includes("user"));
        const tierRank = { V1: 1, V2: 2, V3: 3, V4: 4, V5: 5 } as const;
        const tiersUsed = deductionState.records
          .map((r) => r.verificationTierUsed)
          .filter((t): t is NonNullable<typeof t> => t !== undefined);
        this.log.append(
          sessionId,
          LOOP_DEDUCTION_CONSUMPTION_EVENT,
          {
            tier: deductionBudget.tier,
            ...(deductionRole ? { role: deductionRole } : {}),
            records: deductionState.records.length,
            shapes: deductionState.records.map((r) => r.shape),
            deciders,
            rejectedAttempts: deductionState.rejectedAttempts,
            generationRecords: deductionState.generationRecords,
            ...(deductionState.generationRecords > 0
              ? { generationPresentedCap: deductionBudget.shapeThreePerRound }
              : {}),
            choiceUsed: deductionState.choiceUsed,
            deciderMismatch,
            duplicateSuppressed: deductionState.duplicateSuppressed,
            safetyFloorExercised: deductionState.records.some(
              (r) => r.safetyFloor === true,
            ),
            verificationTierUsed: tiersUsed.length
              ? tiersUsed.reduce((a, b) => (tierRank[a] >= tierRank[b] ? a : b))
              : null,
            roundsUsed: deductionState.records.reduce(
              (sum, r) => sum + (r.roundsUsed ?? 0),
              0,
            ),
            steps: state.steps,
            modelCalls: state.totals.modelCalls,
            inputTokens: state.totals.inputTokens,
            outputTokens: state.totals.outputTokens,
            costUsd: state.totals.costUsd,
          },
          actor,
        );
      }
      this.log.append(
        sessionId,
        EventTypes.LoopFinished,
        {
          status: result.status,
          reasonCode,
          ...(budgetOutcome ? { budget: budgetOutcome } : {}),
          ...(planOutcome ? { plan: planOutcome } : {}),
          // 推演摘要（T-234 D3）：内部同账块，唯一协议出口是
          // protocol 层 deductionFromFinished 白名单派生。
          ...(deductionSummary ? { deduction: deductionSummary } : {}),
          // 追问筹码（T-231 B1）：与 result 同值；唯一协议出口
          // 是 protocol 层 suggestionsFromFinished 白名单派生。
          ...(acceptedSuggestions ? { suggestions: acceptedSuggestions } : {}),
          ...(runChecklist ? { checklist: runChecklist } : {}),
          ...(checklistError !== undefined ? { checklistError } : {}),
          ...(carriedOver ? { carriedOver: true } : {}),
          ...(contextPeak ? { contextPeak } : {}),
          ...(cacheBlock ? { cache: cacheBlock } : {}),
          ...(runAssembly ? { mode: runAssembly.mode } : {}),
          ...(derivedOutcome !== undefined ? { outcome: derivedOutcome } : {}),
          ...(derivedDenied !== undefined ? { deniedCalls: derivedDenied } : {}),
          ...(result.cap ? { cap: result.cap } : {}),
          ...(result.wallSignal ? { wallSignal: result.wallSignal, wallCode: result.wallCode } : {}),
          ...(result.failureClass ? { failureClass: result.failureClass } : {}),
          ...(result.failureStatus !== undefined ? { failureStatus: result.failureStatus } : {}),
          // errorDetail/servedBy/fallbackReason 为内部字段：只进本
          // 事件记录与日志，投影/state/run-view 一律不得引用原文
          // （契约见 types.ts，投影层有断言钉死）。唯一例外：F1
          // 归因四标量经 protocol 层 servedUsageAttribution 白名单
          // 派生进完成载荷/state 用量（见 protocol/events.ts 边界注）。
          ...(result.errorDetail ? { errorDetail: result.errorDetail } : {}),
          ...(fallbackUsed !== undefined ? { fallbackUsed } : {}),
          ...(servedBy ? { servedBy } : {}),
          ...(fallbackReason ? { fallbackReason } : {}),
          // mcpServersHealth 同为内部字段：唯一出口是 protocol 层
          // mcpRunHealthFromFinished 白名单派生（见 types.ts 契约注）。
          ...(mcpServersHealth ? { mcpServersHealth } : {}),
          summary: result.summary,
          steps: result.steps,
          usage: result.usage,
          checkpointIds: result.checkpointIds,
        },
        actor,
      );
      this.log.append(sessionId, EventTypes.TurnEnd, { status: result.status }, actor);
      // 批 8 轮末通知：钩子自理异步与错误，抛错不影响 run 结果。
      if (this.turnEndHook) {
        try {
          this.turnEndHook({
            sessionId,
            ...(actor ? { actor } : {}),
            status: result.status,
            messages: [...state.history],
            ...(cacheServed ? { cacheServed: true } : {}),
            ...(options.auxCreds !== undefined ? { auxCreds: options.auxCreds } : {}),
          });
        } catch {
          // 钩子故障不回滚已落账的终局（事实源优先，与事件订阅纪律一致）。
        }
      }
      return result;
    };
    // D44 巨石净减第十四片：refused 六站同形收口（status 恒 refused），
    // fields 对象透传——各站 summary/finalText 表达式文本、求值序与
    // 键序（status/reasonCode/原字段序）逐字不变，finish 本体零改。
    const finishRefused = (
      reasonCode: "refused-admission" | "refused-strike" | "budget-quote-required",
      fields: Pick<Parameters<typeof finish>[0], "summary" | "finalText">,
    ): LoopRunResult => finish({ status: "refused", reasonCode, ...fields });
    // D45 巨石净减第十五片：failed summary-only 四站同形收口（status
    // 恒 failed），summary 表达式文本/求值序与键序逐字不变。
    const finishFailed = (summary: string): LoopRunResult =>
      finish({ status: "failed", summary });

    // —— 朗读确定性兜底（T-226）：命中朗读意图、speak 在本 run
    // 工具面内、且模型全程没调过 speak 时（调过但回 spoken:
    // false 的诚实回执不重复合成，见分发段记数），在 finish 之
    // 前由框架亲自把终答正文经 speak 管线合成——产物与模型自
    // 发调用逐字同形（同走 pipeline.invoke：ToolInvoke/
    // ToolResult 事件、senses/speak 审计、clientDetails speech
    // 载荷全同），外加一对良构历史消息（assistant 工具调用＋
    // tool 结果）供桥配对投递，禁止只发裸 ToolResult（会污染
    // 桥的 pendingToolClient 配对）。兜底失败只落事件、绝不让
    // 已完成的 run 因此翻成失败。触发恒落 loop/speak-fallback
    // ——与 loop/speak-intent 对照即模型自觉调用率。
    const speakFallback = async (
      finalText: string,
      servedVia: "model" | "cache",
    ): Promise<void> => {
      if (!speakIntent || !speakEligible || speakSpokenByModel || speakAttemptedByModel) return;
      const text = finalText.trim();
      if (!text) {
        this.log.append(
          sessionId,
          LOOP_SPEAK_FALLBACK_EVENT,
          { triggered: false, servedVia, reason: "empty-final-text", promoted: speakPromoted },
          actor,
        );
        return;
      }
      const callId = `speak-fallback-${toolRunScope}`;
      try {
        this.pushMessage(state, sessionId, actor, {
          role: "assistant",
          content: "",
          toolCalls: [{ id: callId, name: "speak", arguments: { text } }],
        });
        const outcome = await this.pipeline.invoke("speak", { text }, {
          sessionId,
          ...(actor ? { actor } : {}),
          ...(options.surface !== undefined ? { surface: options.surface } : {}),
          ...(options.imageCred !== undefined ? { imageCred: options.imageCred } : {}),
          runId: toolRunScope,
          priorToolUrls: new Set(runToolUrls),
        });
        this.pushMessage(state, sessionId, actor, {
          role: "tool",
          content: outcome.text,
          toolCallId: callId,
          ...toolResultMessageFields(outcome, outcome.text),
        });
        const details = outcome.clientDetails as
          | { kind?: unknown; status?: unknown; utteranceId?: unknown; uploadIds?: unknown }
          | undefined;
        this.log.append(
          sessionId,
          LOOP_SPEAK_FALLBACK_EVENT,
          {
            triggered: true,
            servedVia,
            callId,
            status: outcome.status,
            ...(outcome.code ? { code: outcome.code } : {}),
            // spoken 的 loop 可见口径与分发段记数同源：speech 载
            // 荷＋completed＋有暂存产物（真值 spoken 在执行器
            // details/ToolResult 事件里，此处不重复解析）。
            spoken:
              outcome.status === "ok" &&
              details?.kind === "speech" &&
              details.status === "completed" &&
              Array.isArray(details?.uploadIds) &&
              details.uploadIds.length > 0,
            ...(typeof details?.utteranceId === "string"
              ? { utteranceId: details.utteranceId }
              : {}),
            ...(Array.isArray(details?.uploadIds)
              ? {
                  uploadIds: details.uploadIds.filter(
                    (id): id is string => typeof id === "string",
                  ),
                }
              : {}),
            promoted: speakPromoted,
          },
          actor,
        );
      } catch (error) {
        this.log.append(
          sessionId,
          LOOP_SPEAK_FALLBACK_EVENT,
          {
            triggered: true,
            servedVia,
            callId,
            status: "error",
            spoken: false,
            reason: "fallback-error",
            error: errorMessage(error),
            promoted: speakPromoted,
          },
          actor,
        );
      }
    };

    // —— 内容安全筛查闸（Waffo Prompt Sift 合规批，2026-12-02）：
    // 注入时在一切模型分发（意图结构化等副调用在内）之前审任务
    // 原文，一回合一次，全来源覆盖（交互/委派/自动化同轨——委派
    // 与定时任务同样源自用户 prompt，不留绕行面）。判定
    // fail-closed：只有 allow 放行；review/block 以 refused 收口
    // （循准入门形态：TurnStart＋终局；原因码沿 refused-admission
    // 不动 W2-02 冻结表，区分靠筛查事件与 summary 明文）。筛查结
    // 果恒落 loop/prompt-sift 事件——requestId 是合规留痕：生成
    // 记录须能与筛查记录对上（Waffo 持续监控口径）。
    if (this.promptSiftGate) {
      const verdict = await this.promptSiftGate.screen(options.task);
      this.log.append(
        sessionId,
        EventTypes.LoopPromptSift,
        {
          action: verdict.action,
          reasonCode: verdict.reasonCode,
          matchedCategories: verdict.matchedCategories,
          requestId: verdict.requestId,
          semanticStatus: verdict.semanticStatus,
          degraded: verdict.degraded,
          origin: options.origin ?? "interactive",
        },
        actor,
      );
      if (verdict.action !== "allow") {
        this.log.append(sessionId, EventTypes.TurnStart, { taskKind }, actor);
        const summary =
          verdict.action === "block"
            ? "Run refused: this prompt was blocked by content safety screening (Prompt Sift — restricted content). Please rephrase and try again. / 本次提示词被内容安全筛查（Prompt Sift）拦截（受限内容），请调整后重试。"
            : "Run refused: content safety screening (Prompt Sift) did not clear this prompt, so nothing was generated. Please try again shortly. / 内容安全筛查（Prompt Sift）暂未放行本次提示词，本次未生成任何内容，请稍后重试。";
        return finishRefused("refused-admission", { summary, finalText: summary });
      }
    }

    // —— 封存兜底闸（T-84 第二波批十三，W2-13）：已交接封存的
    // 会话不再产生新工作。协议面 runs 端点是第一道闸（409），
    // 本处是 loop 入口兜底——自动化/委派等不经 runs 端点的入口
    // （server-main 直调）一并拦住：落 sealed-refusal 审计并以
    // refused 收尾（循准入门形态；原因码沿派生 refused-admission
    // 不动 W2-02 冻结表，区分靠审计事件与 summary 明文）。
    {
      const sealedToId = sealedTo(this.log.readSession(sessionId));
      if (sealedToId !== null) {
        this.log.append(
          sessionId,
          EventTypes.LoopSealedRefusal,
          { toSessionId: sealedToId, origin: options.origin ?? "interactive" },
          actor,
        );
        this.log.append(sessionId, EventTypes.TurnStart, { taskKind }, actor);
        return finishRefused("refused-admission", { summary: `Run refused: session ${sessionId} was handed off to ${sealedToId} and is sealed (read-only). Continue in the new session.` });
      }
    }

    // —— 准入门：coding 任务只给过基准的模型 ——
    // T-230 U5：无新鲜记录时先经装配回调现测一次（edit-bench
    // 双格式对照＋落盘登记），再重判——此前登记恒空且无处可跑
    // 基准，生产 coding 任务恒被拒。现测失败不静默放行：按无
    // 记录拒绝，理由入账（fail-closed 可见）。
    if (taskKind === "coding") {
      let admission = this.admissionRegistry.admission(this.admissionKey);
      if (!admission.admitted && this.ensureAdmission) {
        try {
          await this.ensureAdmission(this.modelKey);
        } catch {
          // 现测失败：保持原拒绝理由（装配侧已落失败冷却账）。
        }
        admission = this.admissionRegistry.admission(this.admissionKey);
      }
      if (!admission.admitted) {
        this.log.append(
          sessionId,
          EventTypes.LoopAdmission,
          { modelKey: this.modelKey, decision: "refused", reason: admission.reason },
          actor,
        );
        this.log.append(sessionId, EventTypes.TurnStart, { taskKind }, actor);
        return finishRefused("refused-admission", { summary: `Coding task refused: ${admission.reason}` });
      }
    }

    // —— 执行形态闸（T-230 U1）：fim-only（纯补全）型号不能服务
    // 对话 run——以 refused 收口并落形态账，不进组装/分发。
    if (runExecutionForm48 === "fim-only") {
      this.log.append(
        sessionId,
        EventTypes.LoopExecutionForm,
        {
          form: runExecutionForm48,
          modelKey: this.modelKey,
          ...(runExecutionEvidence48?.source
            ? { source: runExecutionEvidence48.source }
            : {}),
        },
        actor,
      );
      this.log.append(sessionId, EventTypes.TurnStart, { taskKind }, actor);
      return finishRefused("refused-admission", { summary: `Run refused: ${this.modelKey} is a completion-only (fim-only) model and cannot serve chat runs. Pick a chat-capable model.` });
    }

    // —— 情绪罢工闸（T-37）：拼装之前问提供者（先于一切模型分发
    // 与工具管线）。命中罢工且非豁免 → 以 refused 收口：不建用户
    // 消息、不进管线（与准入拒绝同形态）；proceed 的 note 留待
    // 意图注记之后拼接。提供者抛错兜底为无注记继续（降级入账）。
    let emotionNote: string | undefined;
    if (this.emotionProvider) {
      try {
        const verdict = await this.emotionProvider.beginTurn({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
          origin: options.origin ?? "interactive",
        });
        if (verdict.kind === "strike") {
          this.log.append(
            sessionId,
            EventTypes.TurnStart,
            {
              taskKind,
              ...(options.origin && options.origin !== "interactive"
                ? { origin: options.origin }
                : {}),
            },
            actor,
          );
          return finishRefused("refused-strike", { finalText: verdict.text, summary: verdict.summary });
        }
        emotionNote = verdict.note;
      } catch {
        this.log.append(sessionId, EventTypes.EmotionDegraded, { reason: "provider-error" }, actor);
      }
    }

    this.log.append(
      sessionId,
      EventTypes.TurnStart,
      {
        taskKind,
        ...(options.origin && options.origin !== "interactive"
          ? { origin: options.origin }
          : {}),
      },
      actor,
    );

    // —— loop301 纠正三落点：确定性识别用户纠正回合（只认交互
    // 来源、短回合），长期偏好/事实经装配口入库常驻记忆（落点
    // ②③）、撤销删标记行，注记稍后拼首条 user 消息驱动当轮
    // 重做（落点①）。敏感类不入库走确认口径。sink 抛错
    // fail-open：注记如实说未记住，当轮重做不拦。非纠正回合
    // 零事件、组装逐字不变。
    let correctionNoteText301: string | undefined;
    const correctionPlan301 =
      !options.origin || options.origin === "interactive"
        ? detectCorrection301(options.task, {
            intentCorrection: options.intentCorrection === true,
          })
        : null;
    if (correctionPlan301) {
      let sinkResult301: Awaited<ReturnType<CorrectionSink301>> | undefined;
      if (
        this.correctionSink301 &&
        actor?.botId &&
        (correctionPlan301.store || correctionPlan301.kind === "retract")
      ) {
        try {
          sinkResult301 = await this.correctionSink301({
            sessionId,
            actor,
            plan: correctionPlan301,
          });
        } catch {
          sinkResult301 = { stored: false, detail: "sink-error" };
        }
      }
      this.log.append(
        sessionId,
        LOOP_CORRECTION_EVENT301,
        {
          kind: correctionPlan301.kind,
          store: correctionPlan301.store,
          stored: sinkResult301?.stored === true,
          ...(sinkResult301?.removed !== undefined
            ? { removed: sinkResult301.removed }
            : {}),
          confirmRequired: correctionPlan301.confirmRequired,
          signals: correctionPlan301.signals,
        },
        actor,
      );
      correctionNoteText301 = correctionNote301(correctionPlan301, sinkResult301);
    }

    // —— loopcont31 生图预检：无用户图像端点且部署后端未配置时，
    // 明确生图请求在任何模型调用/审批之前诚实收口（completed、
    // 本地化、零模型调用零扣费），不再烧 3 次调用才失败。
    if (!correctionPlan301 && this.imageBackendConfigured === false && !options.imageCred && isImageGenIntent(options.task)) {
      const preUser = await this.buildUserMessage(sessionId, actor, options, speakIntent);
      this.pushMessage(state, sessionId, actor, preUser);
      const preText = imageBackendMissingText(options.language, options.task);
      this.pushMessage(state, sessionId, actor, { role: "assistant", content: preText });
      return finish({ status: "completed", finalText: preText, summary: "Image generation is not configured (no user image endpoint, no deployment backend); answered honestly with zero model calls." });
    }

    // —— 答复缓存段（T-84 第二波批十四，W2-14）：检查点在计划/
    // 预算段之前（命中零花费、不许被报价门拦），封存/准入/罢工
    // 三闸之后（被拒回合不许靠缓存绕过）。读资格逐项见设计
    // §3.4。命中服务段自 lookup 起全程同步：用户消息先预建
    // （buildUserMessage 对无图回合是纯函数、零事件，资格已排
    // 除图片），lookup→落账之间无 await，flush 换代不可能在服
    // 务中途插入（Node 单线程＋同步段）。未注入提供者时整段不
    // 存在（零事件、行为逐字不变）。
    if (this.answerCacheProvider) {
      const cacheEligible =
        taskKind === "general" &&
        resolvedMode === "attended" &&
        // 委派子 run 不读不写（收尾双复核一致意见）：子任务在独立
        // order 会话里以 attended＋mode 继承可达本段，但其身份是
        // 内部编排（actor userId 恒为装配侧 "web"、非真实用户问
        // 答），回放旧子任务答会绕过编排的重新推理语义——缓存只
        // 服务用户面问答。
        options.origin !== "delegation" &&
        options.plan === undefined &&
        // 计划 run 不读不写缓存（T-216，与 researchMode 同纪律：
        // 计划答复不是执行答复，互相串味都是错账）。
        options.planOnly !== true &&
        options.researchMode !== true &&
        options.socialMode !== true &&
        options.behavior === undefined &&
        options.budget === undefined &&
        !options.imageRefs?.length &&
        // 形态串味门（T-230 U1 审计 R5＋U2 裁定）：tools 与
        // text-protocol 读/写缓存——两者都有真实工具面（原生/
        // 文本协议），无工具调用的纯答复同源，且缓存键含
        // modelKey、写侧另有 !usedTools 门；chat-only/codeagent
        // 答复在无工具条件下产生（「我无法查」类），不入缓存防
        // 串味回放。e2e answer-cache 假上游探针定级 text-protocol
        // 正是此口径的实证面。
        options.toolAccess !== "none" &&
        (runExecutionForm48 === undefined ||
          runExecutionForm48 === "tools" ||
          runExecutionForm48 === "text-protocol") &&
        options.intentCorrection !== true &&
        // loop301：纠正回合不读答复缓存——缓存答复不可能已按
        // 本轮纠正重做，命中即把纠正吞掉。
        !correctionPlan301;
      if (cacheEligible) {
        const normalizedQuestion = normalizeQuestion(options.task);
        const sessionEvents = this.log.readSession(sessionId);
        const hasPriorUserTurn = sessionEvents.some(
          (event) =>
            event.sessionSeq <= sessionSeqAtStart &&
            event.type === EventTypes.LoopMessage &&
            (event.data as { role?: unknown } | undefined)?.role === "user",
        );
        if (
          normalizedQuestion.length >= 1 &&
          normalizedQuestion.length <= ANSWER_CACHE_QUESTION_MAX_CHARS &&
          !hasPriorUserTurn
        ) {
          const cacheInput: AnswerCacheLookupInput = {
            sessionId,
            ...(actor ? { actor } : {}),
            task: options.task,
            taskKind,
            modelKey: this.modelKey,
            // 推演预算指纹＋规程段版本并入组装摘要（T-234 D1/
            // D2）：参数不同＝推演范围不同，答复不许跨档回放；
            // 同参数不同标签同指纹共享。规程段未登记进
            // prompt-versions，assemblyDigest 不随段文本变化
            // （D2 核实），故段版本恒入后缀——段一改版旧答复
            // 自然失效，不在新规程下回放（D1 的缺省不加后缀
            // 口径随 D2 段变更一并退役，存量池一次性失效）。
            // 筹码规程段同理（T-231 B1）：段版本＋条数帽入后缀
            // ——段一改版或帽不同（free 2／其余 3，预算指纹不
            // 吃 tier 标签须单列帽），旧答复不回放。
            assemblyDigest: `${this.promptTexts?.assemblyDigest() ?? baselineAssemblyDigest()}+ded:${deductionBudgetFingerprint(deductionBudget)}:s${DEDUCTION_SEGMENT_VERSION}${deductionRole ? `:r-${deductionRole}` : ""}+sug:${suggestionCap}:s${SUGGESTIONS_SEGMENT_VERSION}`,
          };
          prebuiltUserMessage = await this.buildUserMessage(sessionId, actor, options, speakIntent);
          let cacheHit: AnswerCacheHit | undefined;
          try {
            cacheHit = this.answerCacheProvider.lookup(cacheInput);
          } catch {
            this.log.append(
              sessionId,
              EventTypes.LoopCacheFailed,
              { phase: "lookup", reason: "provider-error" },
              actor,
            );
          }
          if (cacheHit) {
            this.pushMessage(state, sessionId, actor, prebuiltUserMessage);
            // 缓存答案同走思考残签折叠（T-136）：本批修复前录入的缓存
            // 条目可能带独白＋</think> 残签，重放不许把外泄再送一遍；
            // 录入侧记录的是 finish 的 finalText（已折），新条目天然
            // 干净，此处只兜存量。缓存回放不走流式增量，桥不会补发
            // 校正事件——落账 content 本身即净正文。
            const foldedCached = foldThinkResidue(cacheHit.answer);
            const answerEvent = this.pushMessage(state, sessionId, actor, {
              role: "assistant",
              content: foldedCached.text,
              ...(foldedCached.folded && foldedCached.think
                ? { reasoningContent: foldedCached.think }
                : {}),
              ...(foldedCached.folded ? { thinkFolded: true } : {}),
            });
            const servedAt = Date.now();
            this.log.append(
              sessionId,
              EventTypes.LoopCacheHit,
              {
                keyHash: cacheHit.keyHash,
                answeredAt: cacheHit.answeredAt,
                ageMs: servedAt - cacheHit.answeredAt,
                answerSessionSeq: answerEvent.sessionSeq,
                ttlMs: cacheHit.ttlMs,
              },
              actor,
            );
            cacheServed = true;
            // 朗读兜底同样覆盖缓存服务路（T-226）：缓存里的旧答案
            // 可能正是修复前「只给文字」的存量——资格按装配同口
            // 径在此补算（visibleDefs 为纯函数、与装配段同源）。
            if (speakIntent && options.toolAccess !== "none") {
              const cacheAssemblyDefs = runAssembly
                ? runAssembly.visibleDefs(this.tools.registry.list())
                : this.tools.registry.list();
              const cacheVisibleDefs = this.pluginVisibilityFilter
                ? this.pluginVisibilityFilter(cacheAssemblyDefs, actor)
                : cacheAssemblyDefs;
              const cacheFaceDefs = filterDisabledToolDefs(
                cacheVisibleDefs,
                options.disabledTools,
              );
              speakEligible = cacheFaceDefs.some((def) => def.name === "speak")
                && (!options.toolAllowlist?.length
                  || options.toolAllowlist.includes("speak")); /* loopcont43 */
            }
            await speakFallback(foldedCached.text, "cache");
            return finish({
              status: "completed",
              finalText: foldedCached.text,
              summary:
                `Answered from the answer cache (originally answered ${isoFromMs(cacheHit.answeredAt)}); ` +
                "no model run was needed.",
              cache: {
                served: true,
                answeredAt: cacheHit.answeredAt,
                ageMs: servedAt - cacheHit.answeredAt,
                keyHash: cacheHit.keyHash,
              },
            });
          }
          cacheCandidate = cacheInput;
        }
      }
    }

    // —— 已批准计划段（T-84 第二波批三，W2-03）：带 plan 的 run
    // 在此登记活动计划（gate 计划同意的解析面）并落 plan-started；
    // 卡上预估在下方预算段作快照入账。不带 plan 时整段不存在。
    if (options.plan) {
      // 快照完整性：执行快照的摘要必须与批准时绑定的摘要一致——
      // 对不上的快照不是用户批过的那张卡，响亮失败不执行（这
      // 是装配错误、不是模型偏差，故落泛 failed 不占 plan-deviation)。
      if (planDigest(options.task, options.plan.steps) !== options.plan.digest) {
        return finishFailed(
          `Run failed: approved plan snapshot digest mismatch (plan ${options.plan.planId}) — ` +
            "the snapshot does not match the content the approval was bound to; refusing to execute an unverified plan");
      }
      planState = {
        snapshot: options.plan,
        cursor: 0,
        consumed: 0,
        offscriptReads: 0,
      };
      this.activePlans.set(sessionId, {
        planId: options.plan.planId,
        mode: resolvedMode,
      });
      this.log.append(
        sessionId,
        EventTypes.LoopPlanStarted,
        {
          planId: options.plan.planId,
          version: options.plan.version,
          digest: options.plan.digest,
          totalSteps: options.plan.steps.length,
          effectSteps: options.plan.steps.filter((step) => step.effect === "effect").length,
        },
        actor,
      );
    }

    // —— 任务前预算段（T-84 第二波批二，W2-02）：估→门→留，全
    // 在任何花费之前（意图结构化/组装/步循环都在其后）。激活条
    // 件：run 自带 budget，或装配策略任一字段生效，或 run 带已批
    // 准计划（卡预估必须入账对偏差）；未激活时本段整体不存在
    // （零事件、行为逐字不变）。
    const budgetActive =
      options.budget !== undefined ||
      options.plan !== undefined ||
      this.budgetPolicy?.quoteThresholdUsd !== undefined ||
      this.budgetPolicy?.autoReserveHeadroom !== undefined;
    if (budgetActive) {
      const frugal = options.budget?.frugal === true;
      const estimate =
        options.budget?.estimate ??
        options.plan?.estimate ??
        this.estimateRunCost({
          sessionId,
          ...(actor ? { actor } : {}),
          taskKind,
          frugal,
          task: options.task,
        });
      let reserved: { reservedUsd: number; source: BudgetReserveSource } | undefined;
      let reservationIgnored = false;
      const explicit = options.budget?.reservationUsd;
      if (explicit !== undefined) {
        if (isPositiveFinite(explicit)) { /* D175 */
          reserved = { reservedUsd: explicit, source: "confirmed" };
        } else {
          // 非法预留值按未带处理并入账现形——不许静默吞（接入层
          // 已先行 400，此处是编程调用方的兜底防线）。
          reservationIgnored = true;
        }
      }
      budgetPlan = { estimate, ...(reserved ? { reserved } : {}) };
      this.log.append(
        sessionId,
        EventTypes.LoopBudgetEstimated,
        {
          modelKey: estimate.modelKey,
          taskKind: estimate.taskKind,
          expectedUsd: estimate.expectedUsd,
          lowUsd: estimate.lowUsd,
          highUsd: estimate.highUsd,
          basis: estimate.basis,
          sampleCount: estimate.sampleCount,
          ...(estimate.sampleScope ? { sampleScope: estimate.sampleScope } : {}),
          ...(estimate.assumedCalls !== undefined ? { assumedCalls: estimate.assumedCalls } : {}),
          frugal: estimate.frugal,
          note: estimate.note,
          ...(reservationIgnored ? { reservationIgnored: "invalid-value" } : {}),
        },
        actor,
      );
      // —— 报价门：贵活先报价确认。超阈值且无已确认预留 → 零花
      // 费 refused，报价随 finished 的 budget 块带出（重提带确
      // 认预留即放行）。无人值守 run 同受此门（带不了确认＝超
      // 阈值响亮拒绝，不静默降级跑）。计划 run 不经此门（第二
      // 波批三）：计划批准是更强的确认——用户看过含预估的整卡
      // 并点头；budgetPolicy 是 loop 构造期常量（env 录入后不
      // 可变、无运行时变更路径），跳过判定与阈值读同一冻结对
      // 象，不存在版本窗口，后人不得据此虚构策略版本面。
      const quoteThreshold = this.budgetPolicy?.quoteThresholdUsd;
      if (
        quoteThreshold !== undefined &&
        !reserved &&
        !options.plan &&
        estimate.expectedUsd > quoteThreshold
      ) {
        return finishRefused("budget-quote-required", { summary:
          `Run refused: estimated cost $${estimate.expectedUsd.toFixed(4)} ` +
          `(range $${estimate.lowUsd.toFixed(4)}–$${estimate.highUsd.toFixed(4)}, ${estimate.basis} basis) ` +
          `exceeds the quote threshold $${quoteThreshold.toFixed(4)} and no confirmed reservation was provided. ` +
          "Resubmit with a confirmed budget reservation to proceed." });
      }
      if (!reserved && this.budgetPolicy?.autoReserveHeadroom !== undefined) {
        const headroom = this.budgetPolicy.autoReserveHeadroom;
        const anchor = frugal ? estimate.expectedUsd : estimate.highUsd;
        reserved = {
          reservedUsd: Math.round(anchor * headroom * 1e8) / 1e8,
          source: "auto",
        };
        budgetPlan.reserved = reserved;
      }
      if (reserved) {
        this.log.append(
          sessionId,
          EventTypes.LoopBudgetReserved,
          {
            reservedUsd: reserved.reservedUsd,
            source: reserved.source,
            expectedUsd: estimate.expectedUsd,
          },
          actor,
        );
      }
    }

    // 省着干的事实源：run 自报 frugal，或随 run 带来的预估快照
    // 标了 frugal（装配侧先估后跑的形态）——两处任一成立即生效。
    const frugalRun = options.budget?.frugal === true || budgetPlan?.estimate.frugal === true;

    // 计划注记（第二波批三）：批准的卡逐条拼进首条 user 消息
    // （与 frugal 注记同落点——历史可查、回放等价；注记是快照
    // 的确定性渲染）。意图层 structureTurn 读的仍是 options.task
    // 原文，不被注记污染。
    // 结转注记（稳定性修复批）：上一 run 失败且留下已办结动作时，
    // 其结转注记同落点拼在计划注记之后——派生自上一条
    // loop/finished 载荷（carriedOver＋清单），无存储、纯派生。
    // 缓存段已预建时复用（W2-14：预建只发生在无 plan/无预算的资
    // 格回合，与此处现建逐字同果；且缓存资格要求本会话无先前
    // user 轮次，有失败前任的会话恒不走预建路，两注记不冲突）。
    const carryNote = this.carryOverNote(sessionId);
    const userMessage =
      prebuiltUserMessage ??
      (await this.buildUserMessage(
        sessionId,
        actor,
        options.plan || carryNote
          ? {
              ...options,
              task:
                options.task +
                (options.plan ? planExecutionNote(options.plan) : "") +
                carryNote,
            }
          : options,
        speakIntent,
      ));
    // loop301 落点①：纠正注记拼首条 user 消息尾（预建/现建同
    // 一收口，只拼一次），驱动当轮按纠正重做＋明示假设。
    if (correctionNoteText301) userMessage.content += correctionNoteText301;
    this.pushMessage(state, sessionId, actor, userMessage);

    // —— 批 8 记忆组装：本轮有效前缀＝恒定基线＋记忆段（召回失败不拦 run）——
    // 提示缓存阶段 1 拆分：记忆钩子回结构化分段（MemoryContextParts）
    // 时启用分桶——稳定段（平台事实等固定段）与动态段（记忆召回）
    // 分开收集，其后技能/行为治理入稳定桶、意图/情绪注入动态桶，
    // 组装收尾按「基线＋稳定桶＋动态桶」重组（见行为段后重组点）；
    // 字符串回执走旧路逐字不变（两桶恒 null）。
    let systemPrompt = this.systemPrompt;
    let splitStable: string[] | null = null;
    let splitDynamic: string[] | null = null;
    if (this.memoryContextProvider) {
      try {
        const memoryResult = await this.memoryContextProvider({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
          // 档位显示名透传（白标身份补强批）：run 级自报值原样交
          // 钩子，校验在事实段侧；未传时 info 形状与此前逐字一致。
          ...(options.modelDisplayName !== undefined
            ? { modelDisplayName: options.modelDisplayName }
            : {}),
          ...(options.ownModelIdentity !== undefined
            ? { ownModelIdentity: options.ownModelIdentity }
            : {}),
          // 会话语言锚透传（语言锚定批）：与档位显示名同纪律。
          ...(options.language !== undefined
            ? { language: options.language }
            : {}),
          // 账号事实透传（账号事实喂给批）：与档位显示名同纪律
          // ——run 级自报值原样交钩子，清洗与渲染在事实段侧。
          ...(options.accountFacts !== undefined
            ? { accountFacts: options.accountFacts }
            : {}),
          // 提及段透传（T-166 一期）：与账号事实同纪律——受理点
          // 已过形状卫生的段列原样交钩子，渲染在事实段侧（动态
          // 附加）；发起门核对走装配登记，不经本透传。
          ...(options.composerSegments !== undefined
            ? { composerSegments: options.composerSegments }
            : {}),
          // 逐助手禁用集透传（tool-wiring slice 1）：装配侧据此
          // 扣工具数并渲染已关名单，关掉的不宣称。
          ...(options.disabledTools !== undefined
            ? { disabledTools: options.disabledTools }
            : {}),
          // 轻回合透传（T-147）：与档位显示名同纪律——循环判定、
          // 装配侧消费（事实段切核心层），纯呈现口径。
          ...(lightTurn ? { lightTurn: true } : {}),
        });
        if (typeof memoryResult === "string") {
          if (memoryResult) {
            segmentChars.memory = memoryResult.length;
            systemPrompt = `${this.systemPrompt}\n\n${memoryResult}`;
          }
        } else if (memoryResult) {
          splitStable = [];
          splitDynamic = [];
          const recall = memoryResult.recall ?? "";
          const stable = memoryResult.stable ?? "";
          const dynamicExtra = memoryResult.dynamic ?? "";
          const present = [recall, stable, dynamicExtra].filter(Boolean).length;
          segmentChars.memory =
            recall.length +
            stable.length +
            dynamicExtra.length +
            Math.max(0, present - 1) * 2;
          if (stable) splitStable.push(stable);
          if (recall) splitDynamic.push(recall);
          if (dynamicExtra) splitDynamic.push(dynamicExtra);
        }
      } catch {
        // 记忆是增强面：取不到就以无记忆状态继续，降级经记忆层 status 可见。
      }
    }

    // —— 技能组装（补迁接线）：已启用技能是常驻规程，拼在记忆段
    // 之后、意图注记之前；本轮有效不改恒定基线，组装失败不拦 run。
    // T-230 U5：无工具 run（形态抑制或 toolAccess="none"）不注入
    // 技能段——技能规程通篇讲工具操作，对无工具模型是假话面。
    const toolLessRun =
      options.toolAccess === "none" ||
      runExecutionForm48 === "chat-only" ||
      runExecutionForm48 === "codeagent";
    if (this.skillsContextProvider && !toolLessRun) {
      try {
        const skillsText = await this.skillsContextProvider({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
        });
        if (skillsText) {
          segmentChars.skills = skillsText.length;
          // 技能是常驻规程：拆分时入稳定桶（见记忆段分桶纪律）。
          if (splitStable) splitStable.push(skillsText);
          else systemPrompt = `${systemPrompt}\n\n${skillsText}`;
        }
      } catch {
        // 技能是增强面：组装失败以无技能状态继续。
      }
    }

    // —— 意图结构化（「大脑和五感」层）：模型分发前自动把用户
    // 原话结构化为系统注记。原话已原样入历史（上方 pushMessage），
    // 本层只追加注记、永不替换；失败一律降级为「无注记继续回合」
    // 并落 IntentDegraded 事件——本层永不挡主流程。
    // 轻回合快路（T-147）：纯聊天短回合整段跳过结构化等待——只
    // 落一条与 chat 场景同形的 light 留痕（带 fastPath 标记以便
    // 与「模型判 chat」区分），不注入注记、不更新上一轮理解。
    // 任务型回合的结构化行为（含指代消解）逐字不变。
    if (this.intentStructurer && lightTurn) {
      this.log.append(
        sessionId,
        EventTypes.IntentStructured,
        { kind: "light", scene: "chat", fastPath: true },
        actor,
      );
    } else if (this.intentStructurer) {
      try {
        const previous = this.lastUnderstandings.get(sessionId);
        const outcome = await this.intentStructurer.structureTurn({
          text: options.task,
          sessionId,
          ...(actor?.botId ? { botId: actor.botId } : {}),
          ...(previous ? { previous: previous.task } : {}),
          correction: options.intentCorrection === true && previous !== undefined,
          // 指代候选集（批四十四）：接入层透传（附件）＋历史工具
          // 产出＋上一轮任务，循环在此一处组装（最近性序）。
          references: this.intentReferenceCandidates(sessionId, state, options.intentReferences),
          ...(previous?.habitsApplied.length
            ? { previousHabitsApplied: previous.habitsApplied }
            : {}),
          // 短消息判官封顶（2026-12-20 快路径）：非轻回合但短且
          // 单行、无纠正/附件指代/带图时，结构化等待压到
          // SHORT_TURN_TIMEOUT_MS；长/复杂/纠正/指代回合不带覆
          // 盖、判官上限与判定语义逐字不变。
          ...(options.intentCorrection !== true &&
          !(options.intentReferences && options.intentReferences.length > 0) &&
          !(options.imageRefs && options.imageRefs.length > 0) &&
          !includesNewline(options.task, "\n") &&
          [...options.task.trim()].length <= LIGHT_CHAT_MAX_CHARS
            ? { timeoutMs: SHORT_TURN_TIMEOUT_MS }
            : {}),
        });
        if (outcome.kind === "fallback") {
          this.log.append(sessionId, EventTypes.IntentDegraded, { reason: outcome.reason }, actor);
        } else if (outcome.scene === "chat") {
          // 闲聊轻理解（批四十四）：只落一条 light 留痕——不注入
          // 注记、不更新上一轮理解、不落槽位，不产生理解行噪音。
          this.log.append(
            sessionId,
            EventTypes.IntentStructured,
            { kind: "light", scene: "chat" },
            actor,
          );
        } else {
          const intentNote = this.intentStructurer.describeOutcome(outcome);
          segmentChars.intent = intentNote.length;
          // 意图注记逐回合可变：拆分时入动态桶。
          if (splitDynamic) splitDynamic.push(intentNote);
          else systemPrompt = `${systemPrompt}\n\n${intentNote}`;
          this.lastUnderstandings.set(sessionId, {
            task: outcome.task,
            line: outcome.understandingLine,
            habitsApplied: outcome.habitsApplied.map((h) => h.phrase),
          });
          this.log.append(
            sessionId,
            EventTypes.IntentStructured,
            {
              kind: outcome.kind,
              understanding: outcome.understandingLine,
              task: outcome.task,
              // —— 批四十四深化留痕（事件类型不变、数据只增）——
              scene: outcome.scene,
              tier: outcome.tier,
              ...(outcome.reference ? { reference: outcome.reference } : {}),
              ...(outcome.referenceAmbiguous ? { referenceAmbiguous: outcome.referenceAmbiguous } : {}),
              ...(outcome.voidedConstraints.length
                ? { voidedConstraints: outcome.voidedConstraints }
                : {}),
              ...(outcome.habitsApplied.length
                ? { habitsApplied: outcome.habitsApplied.map((h) => h.phrase) }
                : {}),
              ...(outcome.clarify ? { clarify: outcome.clarify } : {}),
            },
            actor,
          );
          // —— 槽位合流（C-24 试点，批十七）：结构化产出即确定性
          // 写入来源——goal/constraints/missing 落槽，组装时以槽位
          // 块注入（见下方 assembleContext 的 slotBlock）。
          this.recordSlotWrites(
            sessionId,
            actor,
            "intent",
            applyIntentToSlots(this.slotTableFor(sessionId), outcome.task),
          );
        }
      } catch {
        this.log.append(sessionId, EventTypes.IntentDegraded, { reason: "model-error" }, actor);
      }
    }

    // —— 情绪注记（T-37）：拼装顺序钉死为记忆→技能→意图→情绪
    // （情绪最后，见设计边 E-5/E-12；意图层关闭时注记仍在此追加，
    // 位置不依赖意图层存在）。注记只进本轮有效系统提示，不落
    // loop/message——不进对话历史、不被记忆提取与压缩当素材。
    if (emotionNote) {
      segmentChars.emotion = emotionNote.length;
      // 情绪注记可变可缺席：拆分时入动态桶。
      if (splitDynamic) splitDynamic.push(emotionNote);
      else systemPrompt = `${systemPrompt}\n\n${emotionNote}`;
    }

    // —— 输出行为治理段（T-84 第二波批五，W2-05）：组装序收尾——
    // 记忆→技能→意图→情绪→**行为**（主人定的规矩压过一切注记类
    // 段）。解析纪律与生效档案口同构：提供者逐 run 现读、run 级覆
    // 盖逐叶压提供者、两源皆无已设叶＝未装（整段不存在、零事件、
    // 与未接线逐字一致）；提供者抛错落 behavior-failed 以未装继续
    // （增强面纪律：不拦 run、不静默）。审查判定只读 options.task
    // 原文（全程只读、任何层不回写）。范围锁开时同点定锚（任务文
    // 本＋计划步单位），授予/短路集为 run 内进程态。
    let behaviorState: BehaviorRunState | undefined;
    if (this.behaviorProvider || options.behavior) {
      let providerPartial: import("./behavior.js").PartialBehaviorSettings | undefined;
      if (this.behaviorProvider) {
        try {
          providerPartial = await this.behaviorProvider({
            sessionId,
            ...(actor ? { actor } : {}),
          });
        } catch {
          this.log.append(
            sessionId,
            EventTypes.LoopBehaviorFailed,
            { reason: "provider-error" },
            actor,
          );
        }
      }
      const resolvedBehavior = resolveBehaviorSettings(providerPartial, options.behavior);
      if (resolvedBehavior) {
        const reviewTask = isReviewTask(options.task);
        const segment = renderBehaviorSegment(resolvedBehavior, { reviewTask }, this.behaviorTemplate());
        if (segment) {
          segmentChars.behavior = segment.length;
          // 行为治理段按 bot 档案相对稳定：拆分时入稳定桶。
          if (splitStable) splitStable.push(segment);
          else systemPrompt = `${systemPrompt}\n\n${segment}`;
        }
        this.log.append(
          sessionId,
          EventTypes.LoopBehaviorApplied,
          {
            verbosity: resolvedBehavior.settings.verbosity,
            scopeLock: resolvedBehavior.settings.scopeLock,
            antiSycophancy: resolvedBehavior.settings.antiSycophancy,
            reviewTask,
            templateVersion: BEHAVIOR_TEMPLATE_VERSION,
            explicit: resolvedBehavior.explicit,
          },
          actor,
        );
        const anchors = extractTaskAnchors(options.task);
        if (options.plan) {
          for (const step of options.plan.steps) {
            anchors.add(scopeUnitOf(step.tool, step.args));
          }
        }
        behaviorState = {
          resolved: resolvedBehavior,
          anchors,
          granted: new Set<ScopeUnit>(),
          deniedKeys: new Set<string>(),
        };
      }
    }

    // —— 拆分重组（提示缓存阶段 1）：分桶启用时，有效系统提示＝
    // 基线＋稳定桶＋动态桶（段间 "\n\n" 与旧拼法同分隔）；systemSplit
    // 供步循环 assembleContext 拆两条 system 消息（稳定段作 head、
    // 动态段经 systemDynamic 传入、带 cacheSegment 标记）。指纹口径
    // （T-230 U4 第三段 C-9）：只吃 stable 段＋工具定义，动态段
    // 逐 run 变化不许动指纹（loop/step 与 loop/context-assembly
    // 事件的 fingerprint 字段自此为 stable 口径，与拆分前整串
    // 口径不可直接比对）；逐段计量仍按各段实际字符串。动态桶为
    // 空时不拆（head 单条、无标记，与旧版一致）。
    let systemSplit: { stable: string; dynamic: string } | undefined;
    if (splitStable !== null && splitDynamic !== null) {
      const stableText = [this.systemPrompt, ...splitStable].join("\n\n");
      const dynamicText = splitDynamic.join("\n\n");
      systemPrompt = dynamicText ? `${stableText}\n\n${dynamicText}` : stableText;
      if (dynamicText) systemSplit = { stable: stableText, dynamic: dynamicText };
    }

    // —— 领域包注入快照（T-84 批二十八）：run 开始取一次注册快照
    // （同一 run 内只许一份——会话中途包更新不混注，更新在下一
    // run 起生效，设计 §五推演 10）。快照只进动态区，不动上面的
    // 有效系统提示与指纹。账目在此按 D-8 落：turn applied 逐包一
    // 条（run 级汇总）、failed 逐条、suspended 逐包一条；resident
    // applied 不在此落——它的触发是 session-start／post-compaction
    // 两个逻辑点，在步循环组装处凭触发凭据落账。提供者抛错＝本
    // run 无注入＋一条 provider 级 failed（增强面纪律：不拦 run、
    // 不静默）。
    let packageSnapshot: PackageInjectionSnapshot | undefined;
    let residentSessionStart = false;
    if (this.packagesContextProvider) {
      try {
        packageSnapshot = await this.packagesContextProvider({
          sessionId,
          ...(actor ? { actor } : {}),
        });
      } catch {
        this.log.append(
          sessionId,
          EventTypes.PackageInjectionFailed,
          { package: "(provider)", bot: actor?.botId ?? "", point: "provider", reason: "provider-error" },
          actor,
        );
      }
      if (packageSnapshot) {
        residentSessionStart = !this.packageSessionsSeen.has(sessionId);
        this.packageSessionsSeen.add(sessionId);
        for (const failure of packageSnapshot.failed) {
          this.log.append(
            sessionId,
            EventTypes.PackageInjectionFailed,
            {
              package: failure.package,
              bot: packageSnapshot.botId,
              point: failure.point,
              reason: failure.reason,
            },
            actor,
          );
        }
        for (const suspension of packageSnapshot.suspended) {
          this.log.append(
            sessionId,
            EventTypes.PackageInjectionSuspended,
            {
              package: suspension.package,
              bot: packageSnapshot.botId,
              points: suspension.points,
            },
            actor,
          );
        }
        for (const applied of packageSnapshot.turnApplied) {
          this.log.append(
            sessionId,
            EventTypes.PackageTurnInjected,
            { package: applied.package, bot: packageSnapshot.botId, chars: applied.chars },
            actor,
          );
        }
      }
    }

    // —— 项目上下文快照（T-84 特色批六）：run 开始按会话归属取
    // 一次（与包快照同为 run 级取值——run 中途归属迁移/资料变
    // 更，下一 run 起生效，不混进本 run）。块只进动态区末位，
    // 不动有效系统提示与指纹。账目在此落 project/context-
    // applied 一条（只记份数与字符数，资料正文永不进事件）；
    // 提供者抛错＝本 run 无项目上下文＋project/context-failed
    // 一条（增强面纪律：不拦 run、不静默）。会话无项目时提供
    // 者回 undefined——零事件、零块，组装逐字不变。
    let projectSnapshot: ProjectContextSnapshot | undefined;
    if (this.projectContextProvider) {
      try {
        projectSnapshot = await this.projectContextProvider({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
        });
      } catch {
        this.log.append(
          sessionId,
          EventTypes.ProjectContextFailed,
          { reason: "provider-error" },
          actor,
        );
      }
      if (projectSnapshot) {
        this.log.append(
          sessionId,
          EventTypes.ProjectContextApplied,
          {
            project: projectSnapshot.projectId,
            materialsIncluded: projectSnapshot.materialsIncluded,
            materialsTrimmed: projectSnapshot.materialsTrimmed,
            truncated: projectSnapshot.truncated,
            filesUnavailable: projectSnapshot.filesUnavailable,
            chars: projectSnapshot.chars,
          },
          actor,
        );
      }
    }

    // —— 深度研究模式（T-84 特色批八）：仅当本 run 带
    // researchMode 且装配注入了 hooks 才开研究——begin 回协议
    // 块（进下方组装的动态区末位）并落 research/started（只记
    // 上限与问题字符数，问题正文不进事件）；hooks 抛错＝无块
    // 继续＋research/failed 一条（增强面纪律：不拦 run、不静
    // 默）。未开研究模式时本段整体不存在，组装与事件逐字不变。
    if (options.researchMode && this.researchHooks) {
      try {
        const begun = this.researchHooks.begin({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
        });
        if (begun) {
          researchBegan = true;
          researchBlock = begun.block;
          this.log.append(
            sessionId,
            EventTypes.ResearchStarted,
            {
              maxSearches: begun.caps.maxSearches,
              maxFetches: begun.caps.maxFetches,
              questionChars: options.task.length,
            },
            actor,
          );
        }
      } catch {
        this.log.append(sessionId, EventTypes.ResearchFailed, { reason: "begin-error" }, actor);
      }
    }

    // —— 社会信号研究模式（T-84 第二波批二十七）：与研究段同式
    // ——仅当本 run 带 socialMode 且装配注入了 hooks 才开台账：
    // begin 回协议块（进组装动态区末位、研究块之后）并落 social/
    // started（只记上限与话题字符数）；hooks 抛错＝无块继续＋
    // social/failed 一条（增强面纪律）。与研究模式互斥由受理段
    // 保证，本段不与研究段同 run 触发。
    if (options.socialMode && this.socialHooks) {
      try {
        const begun = this.socialHooks.begin({
          sessionId,
          ...(actor ? { actor } : {}),
          task: options.task,
        });
        if (begun) {
          socialBegan = true;
          socialBlock = begun.block;
          this.log.append(
            sessionId,
            EventTypes.SocialStarted,
            {
              maxScans: begun.caps.maxScans,
              maxPostsPerPlatform: begun.caps.maxPostsPerPlatform,
              maxPins: begun.caps.maxPins,
              windowDays: begun.windowDays,
              topicChars: options.task.length,
            },
            actor,
          );
        }
      } catch {
        this.log.append(sessionId, EventTypes.SocialFailed, { reason: "begin-error" }, actor);
      }
    }

    // —— 生效档案生成参数（T-84 批四十二，G-04）：run 开始解析
    // 一次（与包快照同为 run 级取值——run 中途改档案/包启用集，
    // 下一 run 起生效，不混进本 run）。解析出至少一个请求参数才
    // 落 loop/profile-applied（bot＋实际应用的参数＋包默认来源
    // 账）；提供者抛错＝无参数继续＋loop/profile-failed 一条
    // （增强面纪律：不拦 run、不静默）。未注入提供者时本段整体
    // 不存在，引擎请求与未接线时逐字一致。
    // —— 思考强度留痕（T-231 B2）：run 级显式档落账一条，
    // 与档案档分账（precedence 见引擎请求组装处注释）。
    if (options.effort !== undefined) {
      this.log.append(
        sessionId,
        EventTypes.LoopEffortApplied,
        { effort: options.effort, source: "run" },
        actor,
      );
    }
    let generationProfile: GenerationProfile | undefined;
    if (this.generationProfileProvider) {
      try {
        generationProfile = await this.generationProfileProvider({
          sessionId,
          ...(actor ? { actor } : {}),
        });
      } catch {
        this.log.append(
          sessionId,
          EventTypes.LoopProfileFailed,
          { bot: actor?.botId ?? "", reason: "provider-error" },
          actor,
        );
      }
      if (generationProfile) {
        const appliedData: Record<string, unknown> = {
          bot: generationProfile.botId ?? actor?.botId ?? "",
        };
        if (generationProfile.temperature !== undefined) {
          appliedData.temperature = generationProfile.temperature;
        }
        if (generationProfile.topP !== undefined) appliedData.topP = generationProfile.topP;
        if (generationProfile.maxOutputTokens !== undefined) {
          appliedData.maxOutputTokens = generationProfile.maxOutputTokens;
        }
        if (generationProfile.reasoningEffort !== undefined) {
          appliedData.reasoningEffort = generationProfile.reasoningEffort;
        }
        if (generationProfile.packageAppliedPaths !== undefined) {
          appliedData.packageAppliedPaths = generationProfile.packageAppliedPaths;
        }
        if (
          generationProfile.temperature !== undefined ||
          generationProfile.topP !== undefined ||
          generationProfile.maxOutputTokens !== undefined ||
          generationProfile.reasoningEffort !== undefined
        ) {
          this.log.append(sessionId, EventTypes.LoopProfileApplied, appliedData, actor);
        }
      }
    }

    // loop179: 用户生成参数逐叶压生效档案（设置面温度/top-p/最大
    // 回复 token 此前只到直连路径，对话 run 静默失效）。合并后引擎
    // 请求组装与档案参数同轨；留痕一条 source=run，与档案账分开。
    if (options.genParams) {
      generationProfile = { ...generationProfile, ...options.genParams };
      this.log.append(
        sessionId,
        EventTypes.LoopProfileApplied,
        { bot: actor?.botId ?? "", source: "run", ...options.genParams },
        actor,
      );
    }

    // 工具面（批七，U-5）：无人值守装配的准入剔除在此生效——被
    // 剔除的外部工具不出现在给模型的清单里；attended 与无装配时
    // 清单与注册表全量一致。
    // 插件可见性（窄口批 A）：在装配准入之后再按 run actor 过滤
    // 插件工具（归属/共享/per-bot 停用）——快照语义：在飞 run 中
    // 途的归属变化不改本面，调用期复核兜底（宿主 invokeTool）。
    const assemblyDefs = runAssembly
      ? runAssembly.visibleDefs(this.tools.registry.list())
      : this.tools.registry.list();
    const visibleDefs = this.pluginVisibilityFilter
      ? this.pluginVisibilityFilter(assemblyDefs, actor)
      : assemblyDefs;
    // 逐助手禁用（tool-wiring slice 1）：U0 谓词在此接线——被关
    // 的内置工具不进 faceDefs，下发清单、tool_search 延迟集、
    // speak 资格、文本协议目录同源剔除；分发期另有同名 denied
    // 兜底（模型凭历史幻觉调用也执行不了）。
    const disabledDefs = filterDisabledToolDefs(visibleDefs, options.disabledTools);
    const disabledToolSet = new Set(options.disabledTools ?? []);
    // 子代理预设白名单（loopcont43）：名单外工具不进 faceDefs（下发
    // 清单/tool_search 延迟集/文本协议目录同源收窄），分发期另有
    // 合成 denied 兜底。与禁用集叠加只收窄；tool_task 元工具不在
    // 注册表内、恒保留（查/等/取消本 run 后台任务）。
    const toolAllowSet = options.toolAllowlist?.length
      ? new Set(options.toolAllowlist) : null;
    const faceDefs = toolAllowSet
      ? disabledDefs.filter((def) => toolAllowSet.has(def.name))
      : disabledDefs;
    // —— tool-less 强制（待框架清单 #1，MCP 二期 2C）：受理面声明
    // toolAccess="none" 时本 run 工具集构造性为空——下方 toolDefs
    // 恒空、懒加载不激活，分发期另有合成拒绝兜底（见分发段）。
    // ask 类「只问不做」调用靠这一条成立，不靠提示词约定。
    // 执行形态账（T-230 U1）：注入形态的 run 每 run 落一条——
    // 形态被循环真实消费的凭据（form/证据来源/窗口/tokenizer 类）。
    if (runExecutionForm48 !== undefined) {
      this.log.append(
        sessionId,
        EventTypes.LoopExecutionForm,
        {
          form: runExecutionForm48,
          modelKey: this.modelKey,
          ...(runExecutionEvidence48?.source
            ? { source: runExecutionEvidence48.source }
            : {}),
          ...(runExecutionEvidence48?.contextWindowTokens !== undefined
            ? { contextWindowTokens: runExecutionEvidence48.contextWindowTokens }
            : {}),
          ...(runExecutionEvidence48?.tokenizerClass
            ? { tokenizerClass: runExecutionEvidence48.tokenizerClass }
            : {}),
        },
        actor,
      );
    }
    // 形态抑制口径（T-230 U2）：只有 chat-only/codeagent 抑制工
    // 具面（fim-only 已在组装前 refused，不到此处）；text-protocol
    // 工具真实存在、经文本协议呈现与解析，不抑制。toolLess 是装
    // 配期口径（tool-less 账＋懒加载激活门）；run 中 failover 异
    // 形态时分发闸按 runForm 活判。
    const formSuppressesTools =
      runExecutionForm48 === "chat-only" || runExecutionForm48 === "codeagent";
    const toolLess = options.toolAccess === "none" || formSuppressesTools;
    // run 级可变形态（T-230 U2，R3 收口）：装配形态只是链首条目
    // 的形态；served 形态随每步结果回传，异形态时下一步起切换
    // 消费口径（工具面/解析/回读），不再烘焙失配。缺省未注入
    // 形态按 tools 语义起步，served 形态在场时同样采纳。
    let runForm: NonNullable<AgentLoopOptions["executionForm"]> =
      runExecutionForm48 ?? "tools";
    /** 文本协议纠正累计（malformed/伪调用共用上限）。 */
    let textProtocolCorrections = 0;
    /** 推演 fenced 块纠正累计（D2，独立计数上限 2）。 */
    let deductionBlockCorrections = 0;
    /** 形三呈现闸纠正累计（D2，独立计数上限 2，耗尽机械剥除）。 */
    let presentationCorrections = 0;
    /** 形态切换注记（下一步步首注入 user 消息；同一步的工具结果
     * 须先落历史，注记不许插进 assistant 调用与 tool 结果之间）。 */
    let pendingFormNote: string | undefined;
    /** 协议段是否已进系统提示（切换进 text-protocol 时注记携带）。 */
    let textProtocolSegmentInjected = false;
    if (toolLess) {
      this.log.append(
        sessionId,
        LOOP_TOOL_LESS_EVENT,
        {
          suppressedCount: faceDefs.length,
          ...(formSuppressesTools
            ? { reason: `execution-form:${runExecutionForm48}` }
            : {}),
        },
        actor,
      );
    }
    // 链归属打标入账（AGT-2D）：本 run 是某条委派链的一跳时，
    // 起跑落一条链标账——逐跳用量/审计按此串链（与分派单上的
    // chain 同值，run 侧出处在此）。
    if (options.chain) {
      this.log.append(
        sessionId,
        LOOP_CHAIN_MARKS_EVENT,
        {
          chainId: options.chain.chainId,
          onBehalfOf: options.chain.onBehalfOf,
          consumingAgent: options.chain.consumingAgent,
        },
        actor,
      );
    }
    // 工具面宇宙恒装配（toolAccess="none" 除外）：chat-only 装配
    // 的 run 若 failover 到 tools/text-protocol 条目，切换后要有
    // 面可用（R3）；抑制只发生在下发与分发两道活闸，装配本身
    // 不发任何定义。toolAccess="none" 是受理面硬声明，永不切换。
    // —— 推演留痕元工具（T-234 D2）：仿 tool_search 不注册
    // ToolRegistry、run 内合成 def 注入。tools/text-protocol 形
    // 态可用；toolAccess="none"/chat-only/codeagent 不注入（无
    // 工具形态走终答 fenced 块回落，见规程段通道渲染）。
    const deductionToolInjected =
      options.toolAccess !== "none" &&
      (runExecutionForm48 === undefined ||
        runExecutionForm48 === "tools" ||
        runExecutionForm48 === "text-protocol");
    // 追问筹码元工具（T-231 B1）：与 deduction_record 同注入面
    // （tools/text-protocol 合成注入、恒在可见面、不进
    // deferred；无工具形态走终答 fenced 块回落）。
    /* loopcont35: a greeting/light turn must not pay a second full-
       context model call just to mint follow-up chips (12s/38k tokens
       for one greeting). No tool, no segment, plain reply. */
    const suggestionsToolInjected = deductionToolInjected && !lightTurn
      && !toolAllowSet; /* loopcont43: preset subagents mint no chips */
    /* loop305 human-fit P1-8: 弱判定与 loopcont38 weak38 同源
       （text-protocol 或窗口 <32768），装配期定型；弱模型工具
       面收窄（懒加载无条件激活、核心常驻长尾 deferred）+
       短描述投影，强模型投影与 loop304 逐字一致。 */
    const weak305 = isWeakModel305({
      form: runForm,
      ...(runExecutionEvidence48?.contextWindowTokens !== undefined
        ? { contextWindowTokens: runExecutionEvidence48.contextWindowTokens }
        : {}),
    });
    const metaDef305 = (def: UnifiedToolDef): UnifiedToolDef =>
      weak305 && def.description
        ? shortenToolDef305({ ...def, description: def.description })
        : def;
    const toolDefs =
      options.toolAccess === "none"
        ? []
        : canonicalToolDefs([
            ...faceDefs
              .filter(
                (def) =>
                  def.name !== DEDUCTION_RECORD_TOOL_NAME &&
                  def.name !== SUGGEST_FOLLOWUPS_TOOL_NAME,
              )
              .map((def) => projectToolDef305({
                name: def.name,
                description: def.description,
                parameters: def.parameters as unknown as Record<
                  string,
                  unknown
                >,
              }, weak305)),
            ...(deductionToolInjected ? [metaDef305(DEDUCTION_RECORD_DEF)] : []),
            ...(suggestionsToolInjected ? [metaDef305(SUGGEST_FOLLOWUPS_DEF)] : []),
            metaDef305(TOOL_TASK_DEF as unknown as UnifiedToolDef),
          ]);
    // —— 工具定义懒加载（TTFT 批 C）：机制可用（装配注入 coreTools）
    // 且 actor 托管且可见面 ≥16 才激活。active 集初始＝可见面中属
    // 于 coreTools 的（保持 faceDefs 原序）＋元工具；其余 deferred，
    // 只经 tool_search 命中才加入 active（下一步起生效）。未激活时
    // 下方一切（toolDefs/fingerprint/分发）与既往逐字一致。
    const toolSearchActive = toolSearchActive305({
      toolLess,
      hasCoreTools: this.toolSearchCoreTools !== undefined,
      hostedActor: isHostedUserId(actor?.userId),
      weak: weak305,
      faceCount: faceDefs.length,
      minFaceTools: TOOL_SEARCH_MIN_FACE_TOOLS,
    });
    const activeToolDefs: UnifiedToolDef[] = [];
    const deferredToolDefs: UnifiedToolDef[] = [];
    if (toolSearchActive) {
      const coreSet = new Set(this.toolSearchCoreTools);
      const corePrefixes = this.toolSearchCorePrefixes ?? [];
      const seenNames = new Set<string>();
      const projectedDefs: UnifiedToolDef[] = [];
      for (const def of faceDefs) {
        if (seenNames.has(def.name)) continue;
        seenNames.add(def.name);
        projectedDefs.push(projectToolDef305({
          name: def.name,
          description: def.description,
          parameters: def.parameters as unknown as Record<string, unknown>,
        }, weak305));
      }
      // 精确 core 与合成元工具先占预算；corePrefixes（生产为 mcp.）
      // 只用剩余空间。溢出的 MCP 不消失：名字目录写入下方
      // tool_search 描述，模型可按精确名加载，避免误判未连接。
      const exactCoreDefs = projectedDefs.filter((def) => coreSet.has(def.name));
      const toolSearchDef305: UnifiedToolDef = weak305
        ? { ...TOOL_SEARCH_DEF, description: WEAK_TOOL_SEARCH_DESC305 }
        : TOOL_SEARCH_DEF;
      const metaDefs: UnifiedToolDef[] = [
        ...(deductionToolInjected ? [metaDef305(DEDUCTION_RECORD_DEF)] : []),
        ...(suggestionsToolInjected ? [metaDef305(SUGGEST_FOLLOWUPS_DEF)] : []),
        metaDef305(TOOL_TASK_DEF as unknown as UnifiedToolDef),
        toolSearchDef305,
      ];
      const reservedBytes =
        exactCoreDefs.reduce((sum, def) => sum + toolDefByteSize(def), 0) +
        metaDefs.reduce((sum, def) => sum + toolDefByteSize(def), 0) +
        TOOL_SEARCH_DEFERRED_CATALOG_MAX_BYTES;
      const configuredPrefixBudget = weakPrefixBudget305(
        this.toolSearchCorePrefixByteBudget, weak305,
      );
      const configuredPrefixBytes =
        configuredPrefixBudget !== undefined &&
        Number.isFinite(configuredPrefixBudget)
          ? Math.max(0, configuredPrefixBudget)
          : undefined;
      // 预算恢复（2026-12-19）：预留（精确 core+元工具+目录）已超
      // 16KB 时，配置的 MCP 常驻额度仍须兑现——有效预算抬到
      // 预留+额度（保证部分封顶 8KB），不再被剩余空间挤成 0。
      const effectiveCoreByteBudget = Math.max(
        TOOL_SEARCH_CORE_BYTE_BUDGET,
        reservedBytes + Math.min(configuredPrefixBytes ?? 0, 8 * 1024),
      );
      const prefixByteBudget = clampRange(
        0,
        configuredPrefixBytes ?? Number.POSITIVE_INFINITY,
        effectiveCoreByteBudget - reservedBytes,
      );
      let prefixBytesUsed = 0;
      let prefixCoreCount = 0;
      for (const projected of projectedDefs) {
        if (coreSet.has(projected.name)) {
          activeToolDefs.push(projected);
          continue;
        }
        const prefixMatched = corePrefixes.some(
          (prefix) => prefix && projected.name.startsWith(prefix),
        );
        if (prefixMatched) {
          const bytes = toolDefByteSize(projected);
          if (prefixBytesUsed + bytes <= prefixByteBudget) {
            activeToolDefs.push(projected);
            prefixBytesUsed += bytes;
            prefixCoreCount += 1;
            continue;
          }
        }
        if (
          projected.name !== TOOL_SEARCH_TOOL_NAME &&
          projected.name !== DEDUCTION_RECORD_TOOL_NAME &&
          projected.name !== SUGGEST_FOLLOWUPS_TOOL_NAME
        )
          deferredToolDefs.push(projected);
      }
      // —— 朗读意图提升（T-226）：命中 run 把 speak 从延迟集提
      // 到可见面（赶在元工具入列之前，activated 事件的 coreTools
      // 名单随之含 speak——自觉调用率统计可据此对账）。
      if (speakIntent) {
        const deferredIdx = deferredToolDefs.findIndex((def) => def.name === "speak");
        if (deferredIdx >= 0) {
          activeToolDefs.push(deferredToolDefs[deferredIdx]!);
          deferredToolDefs.splice(deferredIdx, 1);
          speakPromoted = true;
        } else if (activeToolDefs.some((def) => def.name === "speak")) {
          speakPromoted = true;
        }
      }
      /* loopcont36: 意图预载 + 会话已载集提升（只加不减；预载
         字节封顶 6KB，超限 shed 并记账；已载集不封顶但每会话
         至多 64 件）。 */
      const preloaded36: string[] = [];
      const sessionLoaded36: string[] = [];
      let shedPreload36 = 0;
      let calcDirectTools299: string[] = []; /* loop299 直达记账 */
      {
        const promote = (name: string): boolean => {
          const idx = deferredToolDefs.findIndex((d) => d.name === name);
          if (idx < 0) return activeToolDefs.some((d) => d.name === name);
          activeToolDefs.push(deferredToolDefs[idx]!);
          deferredToolDefs.splice(idx, 1);
          return true;
        };
        for (const name of weakSessionLoaded305(
          [...sessionLoadedTools36(sessionId)], weak305,
        )) {
          if (promote(name)) sessionLoaded36.push(name);
        }
        /* loopcont38 weak-model trim: text-protocol form or a small
           context window gets a tighter preload budget (2KB / 3 tools)
           so intent preload cannot crowd out the conversation. */
        const weak38 = weak305; /* loop305: 与装配期弱判定同源 */
        const preloadCap38 = weak38 ? 2 * 1024 : 6 * 1024;
        let preloadBytes = 0;
        /* loop299: 首个仍在 deferred 的 calc 直达工具豁免预载
           字节封顶（calc 定义 8–13KB 恒超封顶，不豁免直达
           永远 shed）；字节仍计入 preloadBytes，后续投机
           预载照常 shed。第二个直达工具走既有封顶。 */
        const calcDirect299 = calcIntentTools299(options.task);
        let calcExemptUsed299 = false;
        /* loop303: 预载清单与未命中判定同源一份报告，工具序与
           封顶口径不变；未命中只登记本地计数/事件，不改行为。 */
        const preloadReport303 = intentPreloadReport303(options.task);
        for (const name of preloadReport303.tools) {
          const def = deferredToolDefs.find((d) => d.name === name);
          if (!def) continue;
          const bytes = toolDefByteSize(def);
          const calcDirectFirst299 =
            !calcExemptUsed299 && calcDirect299.includes(name) ? name : undefined;
          if (!preloadDecision299({
            name, bytes,
            preloadBytesUsed: preloadBytes,
            preloadCapBytes: preloadCap38,
            preloadedCount: preloaded36.length,
            weakModel: weak38,
            calcDirectFirst: calcDirectFirst299,
          })) { shedPreload36 += 1; continue; }
          preloadBytes += bytes;
          if (promote(name)) {
            preloaded36.push(name);
            if (calcDirectFirst299) calcExemptUsed299 = true;
          }
        }
        if (calcDirect299.length) calcDirectTools299 = calcDirect299;
        /* loop303 失败回流登记：动作口吻却零命中才落一条本地
           事件（脱敏预览+分桶计数），为口语表补词提供依据；
           不外发、不重试、不影响本 run 工具面。 */
        if (preloadReport303.missHint !== undefined) {
          const miss303 = recordIntentPreloadMiss303(
            preloadReport303.missHint,
            options.task,
          );
          this.log.append(
            sessionId,
            LOOP_INTENT_PRELOAD_MISS_EVENT303,
            {
              hint: miss303.hint,
              preview: miss303.preview,
              taskChars: options.task.length,
              count: miss303.count,
            },
            actor,
          );
        }
      }
      // 留痕元工具恒在可见面（不进 deferred、不经 tool_search
      // 加载）：推演收尾随时要落痕，藏进延迟集等于没接线。
      if (deductionToolInjected) activeToolDefs.push(metaDef305(DEDUCTION_RECORD_DEF));
      if (suggestionsToolInjected) activeToolDefs.push(metaDef305(SUGGEST_FOLLOWUPS_DEF));
      activeToolDefs.push(metaDef305(TOOL_TASK_DEF as unknown as UnifiedToolDef));
      // deferred MCP 名字目录（只名字、无 schema）：保住“已连接”
      // 可发现性，体积由目录上限钉死；目录外名字仍可 query 命中。
      const deferredMcpNames = deferredToolDefs
        .filter((def) => def.name.startsWith("mcp."))
        .map((def) => def.name);
      let catalog = "";
      let catalogCount = 0;
      for (const name of deferredMcpNames) {
        const next = catalog ? `${catalog}, ${name}` : name;
        if (
          utf8ByteLength(next) >
          TOOL_SEARCH_DEFERRED_CATALOG_MAX_BYTES
        )
          break;
        catalog = next;
        catalogCount += 1;
      }
      const omittedCatalogCount = deferredMcpNames.length - catalogCount;
      activeToolDefs.push(
        catalog
          ? {
              ...toolSearchDef305,
              description:
                `${toolSearchDef305.description} Deferred MCP tools connected in this run ` +
                `(load by exact name before calling): ${catalog}` +
                (omittedCatalogCount > 0
                  ? `, and ${omittedCatalogCount} more (find them with query).`
                  : "."),
            }
          : toolSearchDef305,
      );
      this.log.append(
        sessionId,
        LOOP_TOOL_SEARCH_ACTIVATED_EVENT,
        {
          ...(weak305 ? { weakModel305: true } : {}),
          coreCount:
            activeToolDefs.length -
            1 -
            (deductionToolInjected ? 1 : 0) -
            (suggestionsToolInjected ? 1 : 0),
          deferredCount: deferredToolDefs.length,
          totalCount: faceDefs.length,
          coreBytes: activeToolDefs.reduce(
            (sum, def) => sum + toolDefByteSize(def),
            0,
          ),
          coreByteBudget: effectiveCoreByteBudget,
          prefixCoreCount,
          prefixBytesUsed,
          deferredMcpCount: deferredMcpNames.length,
          /* loopcont36 token 账: active/all/saved 字节 + 预载/已载/shed */
          activeBytes: activeToolDefs.reduce((sum, d) => sum + toolDefByteSize(d), 0),
          allBytes: faceDefs.reduce((sum, d) => sum + toolDefByteSize(d as unknown as UnifiedToolDef), 0),
          savedBytes: deferredToolDefs.reduce((sum, d) => sum + toolDefByteSize(d), 0),
          preloadedTools: preloaded36,
          sessionLoadedTools: sessionLoaded36,
          shedPreloadCount: shedPreload36,
          /* loop299: calc 直达路由记账（无直达时字段缺席，
             事件形与既有逐字一致） */
          ...(calcDirectTools299.length
            ? { calcDirectTools: calcDirectTools299 }
            : {}),
          coreTools: activeToolDefs
            .filter(
              (def) =>
                def.name !== TOOL_SEARCH_TOOL_NAME &&
                def.name !== DEDUCTION_RECORD_TOOL_NAME &&
                def.name !== SUGGEST_FOLLOWUPS_TOOL_NAME,
            )
            .map((def) => def.name),
        },
        actor,
      );
    }
    // 朗读兜底资格（T-226）：speak 在本 run 工具面内且工具未被
    // 整体抑制——装配段是唯一知道最终工具面的地方，在此钉死
    // （缓存服务路在装配段之前返回、资格在彼处同口径补算）。
    if (speakIntent) {
      speakEligible = !toolLess && faceDefs.some((def) => def.name === "speak");
    }
    /** 当步实际下发的 defs 快照（未激活＝全量 toolDefs 原引用）。 */
    const stepToolDefs = (): UnifiedToolDef[] =>
      toolSearchActive ? [...activeToolDefs] : toolDefs;
    // —— 形态段注入（T-230 U2 提示变体）：工具面定形后、指纹前
    // 追加——text-protocol 追加协议段＋工具目录（原生定义不出门，
    // 目录是模型唯一的工具面）；chat-only/codeagent 追加无工具
    // 纠正段（显式人设在场时也不许假装有工具）。tools 形态逐字
    // 不变。拆分口径下段入稳定桶（形态段 run 内恒定，属稳定前缀）。
    const appendSystemSegment = (segment: string): void => {
      systemPrompt = `${systemPrompt}\n\n${segment}`;
      if (systemSplit) systemSplit.stable = `${systemSplit.stable}\n\n${segment}`;
      appendedSystemText += `\n\n${segment}`;
    };
    if (runForm === "text-protocol" && options.toolAccess !== "none") {
      appendSystemSegment(
        renderTextProtocolSegment(stepToolDefs(), {
          deferredCount: deferredToolDefs.length,
          ...(toolSearchActive ? { toolSearchName: TOOL_SEARCH_TOOL_NAME } : {}),
        }),
      );
      textProtocolSegmentInjected = true;
    } else if (toolLess) {
      // T-230 U5：toolAccess="none"（ask 类）同样追加无工具纠正
      // 段——此前只认形态抑制，ask run 提示面与 tools 形态逐字
      // 相同、模型被告知有工具却无工具面（硬矛盾二）。
      appendSystemSegment(NO_TOOL_SEGMENT);
    }
    // —— 推演规程段（T-234 D1）：形态段之后、指纹之前追加进稳
    // 定桶——判形五形＋意图层＋定卦分流＋验证阶梯＋正确性底
    // 线，预算数字只从 run 注入参数渲染（规程正文不写死档位）。
    // 无工具形态同样注入：意图推演与呈现纪律与工具面无关，规
    // 程内已明示无工具时诚实处置（与 NO_TOOL_SEGMENT 同向，不
    // 对撞——规程不声称有工具，工具可用性以形态段为准）。
    appendSystemSegment(
      renderDeductionSegment(
        deductionBudget,
        deductionToolInjected ? "tool" : "fenced",
        deductionRole,
      ),
    );
    // —— 追问筹码规程段（T-231 B1）：推演规程段之后追加进稳
    // 定桶；通道与条数帽按 run 形态/预算档位渲染。无工具形态
    // 同样注入（fenced 块回落，流式已抑制见步循环）。
    if (!lightTurn) appendSystemSegment( /* loopcont35 */
      renderSuggestionsSegment(
        suggestionsToolInjected ? "tool" : "fenced",
        suggestionCap,
      ),
    );
    // loopcont31: final dynamic segments (recency wins over the long
    // English tool catalogue that used to pull preambles into English).
    const appendDynamicSegment31 = (segment: string): void => {
      systemPrompt = `${systemPrompt}\n\n${segment}`;
      if (systemSplit) systemSplit.dynamic = systemSplit.dynamic ? `${systemSplit.dynamic}\n\n${segment}` : segment;
      appendedSystemText += `\n\n${segment}`;
    };
    /* loopcont39: data chart + reminder time-zone discipline. */
    if (isDataChartIntent(options.task)) {
      appendDynamicSegment31("Data-chart fact for THIS turn: the user wants a data chart (bar/line/pie). Use present_card with a chart block and the real numbers from the conversation/tools — this needs NO image backend. Never call generate_image for a data chart and never refuse it as image generation.");
    }
    {
      let tz39: string = DEFAULT_TIME_ZONE307; let tzKnown39 = false;
      if (typeof options.timeZone === "string" && options.timeZone) {
        try { newIntlDateTimeFormat("en", { timeZone: options.timeZone }); tz39 = options.timeZone; tzKnown39 = true; } catch { /* fall back */ }
      }
      const now39 = newIntlDateTimeFormat("sv-SE", { timeZone: tz39, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(newDate());
      appendDynamicSegment31(`Time fact for THIS turn: now is ${now39} in ${tz39}${tzKnown39 ? " (the user's/UI time zone)" : " (default time zone — no UI time zone was supplied; state this zone when confirming times)"}. For reminders/todos with a clock time but no stated zone, create directly in ${tz39} and state the zone in your confirmation; never stop to ask only about the time zone.`);
    }
    if (this.imageBackendConfigured === false && !options.imageCred && !isDataChartIntent(options.task)) {
      appendDynamicSegment31("Image generation fact for THIS run: no image backend is available (the user has not set their own image endpoint and no deployment backend is configured). Do NOT call generate_image/edit_image or tool_search for them this run — they cannot succeed and would only burn calls. If the user asks for an image, say plainly in the conversation language that it is not configured yet and point to Settings -> Image generation (their own endpoint/key/model, billed by their provider); never ask them to paste an image key into chat and never pretend to draw.");
    }
    {
      const lang31 = typeof options.language === "string" && ["zh","tw","en","ja","ko","es","fr","de","ru","pt","it","ar","hi","id","vi"].includes(options.language) ? options.language : undefined;
      appendDynamicSegment31(lang31
        ? `FINAL language rule (overrides any English wording above, in tool descriptions, or in tool results): the conversation language code is "${lang31}". Write EVERY user-visible word of this turn in that language from the very first word — progress/preamble text before and between tool calls, explanations of approvals or failures, ask_choice questions and options, and the final answer. Tool results arriving in English are internal data: restate what matters in the conversation language, never copy their English phrasing into your reply. Product names, code, URLs and direct quotes are the only exceptions.`
        : "FINAL language rule (overrides any English wording above, in tool descriptions, or in tool results): write EVERY user-visible word of this turn in the language the user is writing in, from the very first word — progress/preamble text before and between tool calls, explanations of approvals or failures, ask_choice questions and options, and the final answer. Tool results arriving in another language are internal data: restate what matters in the user's language, never copy their phrasing into your reply. Product names, code, URLs and direct quotes are the only exceptions.");
    }
    // —— 生效提示词链入账（T-84 第二波批六，W2-06）：视图在场时
    // 每 run 至多一条，记组装摘要＋逐源生效版本——W2-17 回放据此
    // 对位「这轮跑的是哪套提示词」；未接线不落、与现状一致。视图
    // 读数抛错不拦 run（增强面纪律），此时跳过本账。
    let runAssemblyDigest: string | null = null;
    if (this.promptTexts) {
      try {
        runAssemblyDigest = this.promptTexts.assemblyDigest();
        this.log.append(
          sessionId,
          EventTypes.LoopPromptVersionsApplied,
          {
            assemblyDigest: runAssemblyDigest,
            sources: this.promptTexts.activeChain(),
          },
          actor,
        );
      } catch {
        runAssemblyDigest = null;
        // 视图读数故障不拦 run（同 promptText 纪律）。
      }
    }
    // 指纹工具段按形态口径（T-230 U2）：tools/text-protocol 计
    // 目录 defs（文本协议目录在系统段内、此处同源再计只增唯一
    // 性）；chat-only/codeagent 计空集（面宇宙虽装配、从未下发，
    // 与 U1 指纹口径一致）。步级指纹在步循环内按 runForm 活算。
    // 指纹系统段只吃 stable（U4 第三段）：拆分时动态段不入指纹，
    // 未拆分时整串即 stable，口径与旧版一致。
    const fingerprintSystem = systemSplit ? systemSplit.stable : systemPrompt;
    const fingerprint = prefixFingerprint(
      fingerprintSystem,
      runForm === "tools" || runForm === "text-protocol"
        ? toolSearchActive
          ? activeToolDefs
          : toolDefs
        : [],
    );

    // —— 取消（T-32 G-7，loopcont29 真取消）：run 的 signal 随
    // engineRequest 下发（UnifiedRequest.signal 缝 T-147 已有：
    // 网关合并后交适配器 ctx.signal 出网 fetch，abort 即断连、
    // 以 caller-aborted 收口不重试不换链不落 usage）。此前 loop
    // 没把 options.signal 传进 engineRequest，取消只在步/工具
    // 边界生效，在飞模型调用跑到自然完成并全额扣费（2026-12-21
    // 测试账户 A5 实证）。现 abort 立即断在飞调用，下方 catch
    // 以 cancelled 收口；步/工具边界检查保留为第二道。
    const cancelRequested = (): boolean => options.signal?.aborted === true;
    const cancelStop = (): LoopRunResult =>
      finish({ status: "cancelled", summary: "Run cancelled by request" });

    // —— 暂停闸（T-84 批四，执行舱 D1）：协作式步界暂停。与取消
    // 同边界语义：在飞的模型调用/工具执行不打断，闸只在步/工具
    // 边界消费。置位→落 loop/paused→等恢复（等待对 abort 响应，
    // 暂停中取消醒后立即收口、不落 resumed）；恢复→落
    // loop/resumed 并把暂停时长平移出 startedAt（时长硬顶只计
    // 活跃时长）。无 pauseControl 或未置位时直过、零行为变化。
    const pauseGate = async (): Promise<LoopRunResult | null> => {
      const control = options.pauseControl;
      if (!control || !control.isPauseRequested()) return null;
      this.log.append(sessionId, EventTypes.LoopPaused, { step: state.steps }, actor);
      const pausedAt = Date.now();
      await control.waitWhilePaused(options.signal);
      if (cancelRequested()) return cancelStop();
      const pausedMs = Date.now() - pausedAt;
      startedAt += pausedMs;
      this.log.append(
        sessionId,
        EventTypes.LoopResumed,
        { step: state.steps, pausedMs },
        actor,
      );
      return null;
    };

    try {
      for (;;) {
        if (cancelRequested()) return cancelStop();
        const pauseOutcome = await pauseGate();
        if (pauseOutcome) return pauseOutcome;
        // —— 形态切换注记（T-230 U2 R3）：上一步 served 形态与
        // runForm 不同已在结果处置段采纳，注记在此步首注入——
        // 上一步的工具结果已全部落历史，不插队破坏 tool 对称。
        if (pendingFormNote) {
          this.pushMessage(state, sessionId, actor, {
            role: "user",
            content: pendingFormNote,
          });
          pendingFormNote = undefined;
        }
        // Async tool tasks: push-deliver terminal detached outcomes
        // exactly once at the step boundary (same symmetry rationale
        // as pendingFormNote — never between a tool_use and its
        // tool_result, never a second tool_result for the same id).
        for (const task of this.tools.asyncTasks.drainUndelivered(sessionId)) {
          this.pushMessage(state, sessionId, actor, {
            role: "user",
            content: renderLateResultText(task),
          });
        }
        // —— 硬顶前检（时间/步数）——
        if (Date.now() - startedAt >= this.limits.maxDurationMs) {
          return this.capStop(state, sessionId, actor, finish, "time",
            `Run stopped: total time cap reached (${this.limits.maxDurationMs}ms)`);
        }
        if (state.steps >= (state.runMaxSteps ?? this.limits.maxSteps)) {
          return this.capStop(state, sessionId, actor, finish, "steps",
            `Run stopped: step cap reached (${state.runMaxSteps ?? this.limits.maxSteps} steps)`);
        }

        // —— 上下文健康账（W2-13）：压缩判定**之前**量现行历史
        // ——峰值与预警都必须赶在切之前（切后量到的是已救回的
        // 数，预警就永远迟到）。只升档落账；压缩回落后档位随实
        // 测重置，再升可再发。禁用压缩时无阈值、无等级、不落账。
        {
          const historyTokensNow = Math.round(
            estimateMessagesTokens(state.history, this.estimateOptions()) *
              (state.estimateScale ?? 1),
          );
          if (historyTokensNow > peakHistoryTokens) peakHistoryTokens = historyTokensNow;
          const thresholdNow = state.runThreshold ?? this.condenser?.maxHistoryTokens ?? null;
          const levelNow = contextLevel(contextRatio(historyTokensNow, thresholdNow));
          const rankNow = levelNow === "critical" ? 2 : levelNow === "warn" ? 1 : 0;
          if (rankNow > warnedRank && thresholdNow !== null) {
            this.log.append(
              sessionId,
              EventTypes.LoopContextWarning,
              {
                level: levelNow,
                ratio: historyTokensNow / thresholdNow,
                historyTokens: historyTokensNow,
                threshold: thresholdNow,
                step: state.steps + 1,
              },
              actor,
            );
          }
          warnedRank = rankNow;
        }

        // —— 当步工具面与指纹（TTFT 批 C＋T-230 U2）：目录 defs
        // 按 active 集活取；原生下发只在 tools 形态（text-protocol
        // 目录已在系统段、chat-only/codeagent 无面）；指纹工具段
        // 与装配口径同源（tools/text-protocol 计目录、其余计空）。
        // 未切换形态且未激活懒加载时 stepFingerprint 恒为 run 级
        // fingerprint（生产 tools 路径逐字不变）。
        const catalogDefs = stepToolDefs();
        const currentDefs = runForm === "tools" ? catalogDefs : [];
        const fingerprintDefs =
          runForm === "tools" || runForm === "text-protocol" ? catalogDefs : [];
        const stepFingerprint =
          toolSearchActive || runForm !== (runExecutionForm48 ?? "tools")
            ? prefixFingerprint(fingerprintSystem, fingerprintDefs)
            : fingerprint;

        // —— 压缩（阈值主动）——
        await this.maybeCondense(state, sessionId, actor, false, stepFingerprint, options.signal);

        // —— 预算熔断（第二波批二）：压缩花费入账后、模型调用前
        // 判——预留是用户级约束，比装配钱顶更具体，同触以熔断
        // 原因码为准（钱顶仍在随后兜底）。——
        if (this.budgetBreakDue(state, budgetPlan)) {
          return this.budgetBreakStop(state, sessionId, actor, finish, budgetPlan!, "model-call");
        }

        // —— 硬顶前检（调用/钱）——
        const preCheck = this.preCallCapCheck(state, sessionId);
        if (preCheck) {
          return this.capStop(state, sessionId, actor, finish, preCheck.cap, preCheck.summary);
        }

        state.steps++;
        // —— 常驻层触发凭据（批二十八）：本步组装若是该会话首个
        // run 的首步（session-start）或紧随一次实际裁剪（post-
        // compaction），常驻 applied 在此落账（D-8 按触发汇总，
        // 不逐步落）。块本身每步按 run 快照重渲染——内容字节恒定，
        // 压缩后下一步组装天然在场（D-7＝A 的在场性达成）。
        const condensedNow = state.condensedPending === true;
        state.condensedPending = false;
        const slotBlockNow = this.slotTables.get(sessionId)?.renderBlock() ?? null;
        const messages = assembleContext(systemSplit ? systemSplit.stable : systemPrompt, state.history, {
          ...(systemSplit ? { systemDynamic: systemSplit.dynamic } : {}),
          slotBlock: slotBlockNow,
          residentBlock: packageSnapshot?.residentBlock ?? null,
          turnBlock: packageSnapshot?.turnBlock ?? null,
          projectBlock: projectSnapshot?.block ?? null,
          researchBlock,
          socialBlock,
        });
        // 锚定分母（U3）：本步组装全量估算（消息＋工具定义），
        // accountCall 以真实 input usage 对照更新校准乘子。
        state.lastPromptEstimate =
          estimateMessagesTokens(messages, this.estimateOptions()) +
          estimateToolDefsTokens(currentDefs, this.estimateOptions());
        if (packageSnapshot && packageSnapshot.residentApplied.length > 0) {
          const reason =
            residentSessionStart && state.steps === 1
              ? "session-start"
              : condensedNow
                ? "post-compaction"
                : null;
          if (reason) {
            for (const applied of packageSnapshot.residentApplied) {
              this.log.append(
                sessionId,
                EventTypes.PackageResidentInjected,
                {
                  package: applied.package,
                  bot: packageSnapshot.botId,
                  reason,
                  chars: applied.chars,
                },
                actor,
              );
            }
          }
        }
        this.log.append(
          sessionId,
          EventTypes.LoopStep,
          {
            step: state.steps,
            fingerprint: stepFingerprint,
            historyMessages: state.history.length,
            estimatedTokens: estimateMessagesTokens(messages, this.estimateOptions()),
          },
          actor,
        );
        // —— 逐段组装账（W2-13）：每 run 至多一条，首步组装点落。
        // 段＝组装实际用到的字符串逐字计量（系统分段在组装期捕获
        // 长度、动态块在本点现成、历史＝现行 state.history）；工具
        // 段量定义序列化（规范形），与 fingerprint 同源。只记计量
        // 不记正文。这是健康度占比与 W2-15 归因的唯一组装账。
        if (!assemblyRecorded) {
          assemblyRecorded = true;
          const measure = (id: string, text: string | null | undefined): ContextSourceMeasure => ({
            id,
            chars: text?.length ?? 0,
            tokens: estimateTextTokens(text ?? "", this.estimateOptions()),
          });
          // 分段在组装期只捕获了长度（字符串已拼进有效系统提示），
          // 无文本可分段：按中英混排中间率 chars×0.5 折算（旧
          // chars/3 对中文段系统性低估；此为观测计量非闸门）。
          const measureChars = (id: string, chars: number): ContextSourceMeasure => ({
            id,
            chars,
            tokens: mathCeil(chars * 0.5),
          });
          const toolsText = JSON.stringify(canonicalToolDefs(fingerprintDefs));
          const sources: ContextSourceMeasure[] = [
            measure("system-base", this.systemPrompt + appendedSystemText),
            measureChars("memory", segmentChars.memory),
            measureChars("skills", segmentChars.skills),
            measureChars("intent", segmentChars.intent),
            measureChars("emotion", segmentChars.emotion),
            measureChars("behavior", segmentChars.behavior),
            {
              id: "tools",
              chars: toolsText.length,
              tokens: estimateToolDefsTokens(fingerprintDefs, this.estimateOptions()),
            },
            measure("slot", slotBlockNow),
            measure("resident", packageSnapshot?.residentBlock),
            measure("turn", packageSnapshot?.turnBlock),
            measure("project", projectSnapshot?.block),
            // 第 12 段 research 为研究类模式协议块共用槽：社会模
            // 式与研究模式互斥，同 run 只会出现一种（W2-27 裁定，
            // 不新增第 14 段、不动 W2-13 §26 冻结段集）。
            measure("research", researchBlock ?? socialBlock),
            {
              id: "history",
              chars: state.history.reduce((sum, m) => sum + m.content.length, 0),
              tokens: estimateMessagesTokens(state.history, this.estimateOptions()),
            },
          ];
          const record: ContextAssemblyRecord = {
            metricsVersion: 1,
            sources,
            totalTokens:
              estimateMessagesTokens(messages, this.estimateOptions()) +
              estimateToolDefsTokens(fingerprintDefs, this.estimateOptions()),
            fingerprint: stepFingerprint,
            assemblyDigest: runAssemblyDigest,
            threshold: state.runThreshold ?? this.condenser?.maxHistoryTokens ?? null,
            historyTokens: estimateMessagesTokens(state.history, this.estimateOptions()),
          };
          this.log.append(sessionId, EventTypes.LoopContextAssembly, { ...record }, actor);
        }
        /* loopcont38 parallel policy: approval-bearing tools in the
           active set force serial calls (approval cards must not
           interleave); read-only sets keep vendor-default parallelism. */
        const riskByName38 = newMap(faceDefs.map((d) => [d.name, d.riskClass]));
        const serial38 = currentDefs.some((d) => {
          const r = riskByName38.get(d.name);
          return r !== undefined && r !== "read";
        });
        const engineRequest: UnifiedRequest = {
          sessionId,
          messages,
          tools: currentDefs,
          ...(serial38 && currentDefs.length ? { parallelToolCalls: false } : {}),
          prefixFingerprint: stepFingerprint,
          // loopcont29 真取消：run signal 下发引擎（见上方取消段）。
          ...(options.signal ? { signal: options.signal } : {}),
          // 生效档案参数（批四十二）：逐项 undefined 才不带——档
          // 案没设的参数不进请求，与未接线时逐字一致。推理档位
          // 的 precedence：run 级 options.effort 恒压档案（单次
          // 运行的显式指定比长期档案更具体）。
          // limits1: run 级用户生成参数压档案（单次显式指定更具体）；
          // 两处都缺席＝不带字段，跟随供应商缺省。
          ...(options.generation?.temperature !== undefined
            ? { temperature: options.generation.temperature }
            : generationProfile?.temperature !== undefined
              ? { temperature: generationProfile.temperature }
              : {}),
          ...(options.generation?.topP !== undefined
            ? { topP: options.generation.topP }
            : generationProfile?.topP !== undefined ? { topP: generationProfile.topP } : {}),
          ...(options.generation?.maxOutputTokens !== undefined
            ? { maxOutputTokens: options.generation.maxOutputTokens }
            : generationProfile?.maxOutputTokens !== undefined
              ? { maxOutputTokens: generationProfile.maxOutputTokens }
              : {}),
          ...(options.effort !== undefined
            ? { reasoningEffort: options.effort }
            : generationProfile?.reasoningEffort !== undefined
              ? { reasoningEffort: generationProfile.reasoningEffort }
              : frugalRun
                ? // 省着干缺省档（第二波批二）：precedence 最末——
                  // 显式 run effort 与档案档都压 frugal，frugal 只
                  // 在两处都没设时把档位钉到 light。
                  { reasoningEffort: "light" as const }
                : {}),
        };
        // 流式缝（批 5 修复批）：引擎提供 stream 口时逐块消费——增量只入
        // loop/stream-delta 投递信道（桥逐字翻译用），完整结果仍走下方
        // accountCall＋pushMessage 一次性入账（历史真源不变、重放等价不变）。
        // 中途失败＝抛出走既有失败收口（已入账增量保留作审计，不拼进历史）。
        const step = state.steps;
        // 文本协议流式抑制（T-230 U2）：text-protocol 形态的文本
        // 增量可能含 tool_call 块，上屏即把伪调用当正文发给用户
        // ——文本增量缓冲不落 stream-delta，最终 prose 经
        // loop/message 非流式呈现；reasoning 增量照常。正确性
        // 优先于 token 流式（取舍记批报告）。
        const suppressTextDeltas =
          runForm === "text-protocol" ||
          // D2：fenced 留痕通道的终答末尾带 deduction 块，流式
          // 上屏即把块漏给用户（剥离在步末）——无工具形态抑制
          // 文本增量、终答整段呈现（reasoning 增量照常）。
          options.toolAccess === "none" ||
          runForm === "chat-only" ||
          runForm === "codeagent" ||
          // D2 形三呈现闸在场（已接受 generation record 且帽非
          // null）时抑制：超帽枚举若先流式上屏，纠正/剥除都
          // 撤不回已见文本。
          (deductionState.generationRecords > 0 &&
            deductionBudget.shapeThreePerRound !== null);
        const result = this.engine.stream
          ? await this.engine.stream(engineRequest, (chunk) => {
              if (suppressTextDeltas && chunk.type === "text-delta") return;
              this.log.append(
                sessionId,
                EventTypes.LoopStreamDelta,
                {
                  step,
                  kind: chunk.type === "text-delta" ? "text" : "reasoning",
                  text: chunk.text,
                },
                actor,
              );
            })
          : await this.engine.complete(engineRequest);
        this.accountCall(state, sessionId, actor, result, stepFingerprint);
        // loopcont29: 引擎忽略 abort 仍返回时，取消在此收口——
        // usage 已如实入账，但不交付终答、不分发工具。
        if (cancelRequested()) return cancelStop();
        // 思考残签折叠（T-136）：上游中转把 reasoning 并入 content 时，
        // 正文会带整段内心独白＋字面 </think> 残签（生产实证）。落账前
        // 把思考块从正文折出、并入 reasoningContent 通道——历史真源即
        // 净正文；流式增量已先行上屏的原文由协议桥据 thinkFolded 标记
        // 补发 loop.thinkfold 校正事件，各面整段替换。折叠是纯函数、
        // 无标签时逐字不变（见 think-fold.ts 的规则与回落口径）。
        const foldedStep = foldThinkResidue(result.text);
        const stepReasoning = [
          result.reasoningContent,
          foldedStep.folded ? foldedStep.think : undefined,
        ]
          .filter((part): part is string => isNonEmptyString(part)) /* D177 */
          .join("\n\n");
        // —— 形态采纳与文本协议解析（T-230 U2，R3 收口）：served
        // 形态随结果回传——本步输出按 served 形态消费（failover
        // 到异形态条目的这一步就按新形态解析，不等下一步），
        // runForm 同步采纳供分发闸与后续步使用，切换注记下一步
        // 步首注入。原生 toolCalls 在场时以原生为准（模型自发原
        // 生调用不罚，文本块不再解析）。toolAccess="none" 是受理
        // 面硬声明：不解析执行，但伪调用仍纠正（T-230 U5：此前
        // 整体豁免、文本调用块当正文收尾，ask run 假装调了工具
        // 也报完成；现与无工具形态同纪律有界纠正，讨论保护沿用
        // looksLikeTextProtocolAttempt 的长 prose 规则）。
        const servedForm = result.executionForm;
        const effectiveForm = servedForm ?? runForm;
        let stepCalls = result.toolCalls;
        let assistantText = foldedStep.text;
        let correctionNote: string | undefined;
        let correctionDisposition: "malformed" | "pseudo-call" | undefined;
        let correctionKind:
          | "text-protocol"
          | "deduction-block"
          | "presentation"
          | undefined;
        if (!result.toolCalls.length) {
          const knownTools = new Set(catalogDefs.map((def) => def.name));
          if (effectiveForm === "text-protocol" && options.toolAccess !== "none") {
            const parsed = parseTextProtocolCalls(foldedStep.text, knownTools);
            if (parsed.kind === "calls") {
              stepCalls = parsed.calls.map((call, index) => ({
                id: `tp-${step}-${index + 1}`,
                name: call.name,
                arguments: call.arguments,
              }));
              assistantText = parsed.prose;
              this.log.append(
                sessionId,
                EventTypes.LoopTextProtocol,
                {
                  step,
                  disposition: "parsed",
                  calls: parsed.calls.map((call) => call.name),
                  dialects: uniqueValues(parsed.calls.map((call) => call.dialect)),
                },
                actor,
              );
            } else if (parsed.kind === "malformed") {
              correctionDisposition = "malformed";
              correctionKind = "text-protocol";
              correctionNote =
                `Your tool call could not be parsed: ${parsed.issues.join("; ")}. ` +
                "Re-emit it as exactly one fenced block per call:\n" +
                "```tool_call\n{\"name\":\"<tool name>\",\"arguments\":{...}}\n```\n" +
                "Use only tool names from the catalog, and make arguments a JSON object. " +
                "If you do not need a tool, answer in plain text instead.";
              this.log.append(
                sessionId,
                EventTypes.LoopTextProtocol,
                {
                  step,
                  disposition: "malformed",
                  issueCount: parsed.issues.length,
                  ...(parsed.dialect ? { dialect: parsed.dialect } : {}),
                },
                actor,
              );
            }
          } else if (looksLikeTextProtocolAttempt(foldedStep.text)) {
            // tools 形态收到文本伪调用 / 无工具形态收到调用块：
            // 都不执行、不当正文收尾——纠正回喂，有界重试。
            const parsed = parseTextProtocolCalls(
              foldedStep.text,
              new Set(faceDefs.map((def) => def.name)),
            );
            if (parsed.kind !== "none") {
              correctionDisposition = "pseudo-call";
              correctionKind = "text-protocol";
              correctionNote =
                effectiveForm === "tools" && options.toolAccess !== "none"
                  ? "You emitted a tool call as text. This run uses native tool calling: " +
                    "re-emit that call through the native tool-call channel instead of a " +
                    "```tool_call block. If you do not need a tool, answer in plain text."
                  : "You emitted a tool call, but this run has no tools available. " +
                    "Answer directly from the conversation and your own knowledge instead; " +
                    "if part of the request needs tools, say so plainly.";
              this.log.append(
                sessionId,
                EventTypes.LoopTextProtocol,
                {
                  step,
                  disposition: "pseudo-call",
                  form: effectiveForm,
                  ...(parsed.kind === "calls"
                    ? { calls: parsed.calls.map((call) => call.name) }
                    : { issueCount: parsed.issues.length }),
                },
                actor,
              );
            }
          }
        }
        if (servedForm !== undefined && servedForm !== runForm) {
          this.log.append(
            sessionId,
            EventTypes.LoopTextProtocol,
            { step, disposition: "form-switch", from: runForm, to: servedForm },
            actor,
          );
          // fim-only 不是对话形态（网关本应拒走下一链）：万一
          // served 形态报 fim-only，按 chat-only 采纳消费（无工
          // 具直答），不把补全合同带进对话循环（双家复核 C-2）。
          runForm = servedForm === "fim-only" ? "chat-only" : servedForm;
          if (servedForm === "text-protocol" && options.toolAccess !== "none") {
            pendingFormNote = textProtocolSegmentInjected
              ? "## Capability change\nThe serving model changed: use the text tool protocol from the system instructions again (```tool_call blocks), not native tool calls."
              : `## Capability change\nThe serving model changed and does not support native tool calls. Use the text tool protocol below from now on.\n\n${renderTextProtocolSegment(catalogDefs, {
                  deferredCount: deferredToolDefs.length,
                  ...(toolSearchActive ? { toolSearchName: TOOL_SEARCH_TOOL_NAME } : {}),
                })}`;
            textProtocolSegmentInjected = true;
          } else if (servedForm === "tools") {
            pendingFormNote =
              "## Capability change\nThe serving model changed: native tool calling is available again. Emit tool calls through the native tool-call channel, not ```tool_call text blocks.";
          } else {
            pendingFormNote =
              "## Capability change\nThe serving model changed and this run no longer has tools available. Answer directly from the conversation and your own knowledge; do not emit tool calls in any format.";
          }
        }
        // —— 推演留痕 fenced 回落＋形三呈现闸（T-234 D2）：无工
        // 具形态终答末尾 ```deduction 块在此解析、校验、剥离
        // （块永不进历史/用户面）；有工具形态模型误发块同样剥
        // 离落账防漏。校验失败/超帽走有界纠正（独立计数上限
        // 2，超限响亮 failed，不把块当正文收尾）。讨论协议本身
        // 的正文示例由 extractDeductionBlock 长 prose 保护。
        if (!stepCalls.length && !correctionNote) {
          const block = extractDeductionBlock(assistantText);
          if (block.kind !== "none") {
            assistantText = block.prose;
            if (block.kind === "malformed") {
              rejectDeductionRecord(
                "deduction-invalid",
                block.issues,
                "fenced",
              );
              correctionKind = "deduction-block";
              correctionNote =
                `Your deduction record block was rejected (deduction-invalid): ${block.issues.join("; ")}. ` +
                "Re-emit the final answer with exactly one ```deduction fenced JSON block at the very end, with the fields from the reasoning protocol. " +
                "If you did not actually deliberate, answer in plain text with no block instead.";
            } else {
              let parsedRecord: unknown;
              let parseIssue: string | undefined;
              try {
                parsedRecord = JSON.parse(block.raw);
              } catch {
                parseIssue = "the ```deduction block is not valid JSON";
              }
              if (parseIssue) {
                rejectDeductionRecord(
                  "deduction-invalid",
                  [parseIssue],
                  "fenced",
                );
                correctionKind = "deduction-block";
                correctionNote =
                  `Your deduction record block was rejected (deduction-invalid): ${parseIssue}. ` +
                  "Re-emit the final answer with exactly one ```deduction fenced block at the very end containing one valid JSON object with the fields from the reasoning protocol.";
              } else if (isDuplicateDeductionRecord(parsedRecord)) {
                // 纠正轮重发的同一条 record：块已剥离、不重复计量。
                deductionState.duplicateSuppressed++;
              } else {
                const validation = validateDeductionRecord(
                  parsedRecord,
                  deductionBudget,
                  {
                    generationRecordsSoFar:
                      deductionState.generationRecords,
                  },
                );
                if (validation.ok) {
                  acceptDeductionRecord(validation.record, "fenced");
                } else {
                  rejectDeductionRecord(
                    validation.code,
                    validation.issues,
                    "fenced",
                    (parsedRecord as { shape?: unknown })?.shape,
                  );
                  correctionKind = "deduction-block";
                  correctionNote =
                    `Your deduction record was rejected (${validation.code}): ${validation.issues.join("; ")}. ` +
                    "Trim or fix the record and re-emit the final answer with the corrected ```deduction block at the very end; present only what the corrected record contains.";
                }
              }
            }
          }
        }
        // —— 形三呈现硬闸（D2）：本 run 有已接受 generation
        // record 且帽非 null 时，终答枚举数超帽且 record 候选
        // label 至少半数出现在终答（判定这串枚举就是候选呈
        // 现，防误伤步骤清单）→有界纠正（上限 2）；纠正耗尽仍
        // 超→机械剥除超出帽的枚举行＋尾注，落剥除账。无
        // record 的枚举不设闸（形二不截断底线优先，残余明示）。
        if (
          !stepCalls.length &&
          !correctionNote &&
          deductionState.generationRecords > 0 &&
          deductionBudget.shapeThreePerRound !== null
        ) {
          const cap = deductionBudget.shapeThreePerRound;
          const presented = countEnumerationLines(assistantText);
          if (presented > cap) {
            const labels = deductionState.records
              .filter((r) => r.shape === "generation")
              .flatMap((r) => r.candidates.map((c) => c.label));
            const presence = candidateLabelPresence(assistantText, labels);
            if (presence.total > 0 && presence.present * 2 >= presence.total) {
              if (presentationCorrections >= 2) {
                assistantText = trimEnumerationPresentation(assistantText, cap);
                this.log.append(
                  sessionId,
                  LOOP_DEDUCTION_EVENT,
                  {
                    disposition: "presentation-trimmed",
                    cap,
                    presentedBefore: presented,
                    presentedAfter: cap,
                    budget: {
                      ...deductionBudget,
                      consumed: deductionConsumed(),
                    },
                  },
                  actor,
                );
              } else {
                correctionKind = "presentation";
                correctionNote =
                  `Your final answer presents ${presented} enumerated candidates, but this run's generation cap is ${cap} and the recorded candidates are the ones to present. ` +
                  `Re-emit the final answer presenting at most ${cap} generated candidates — exactly candidates from your existing record — and offer another round instead of listing more. Do not record again and do not append another deduction block; the record is already on file. Keep non-candidate lists (reasons, recommendations) out of enumeration form so the candidate list itself stays within the cap.`;
              }
            }
          }
        }
        // —— 追问筹码 fenced 回落（T-231 B1）：无工具形态终答
        // 末尾 ```suggestions 块在此提取剥离（块永不进历史/用
        // 户面；这些形态流式已抑制，见 suppressTextDeltas）；有
        // 工具形态误发块同样剥离。malformed/校验失败静默剥离
        // 无筹码、不纠正（筹码可选，与 deduction 相反）；讨论
        // 协议本身的正文示例由 extractSuggestionsBlock 长 prose
        // 保护。纠正轮（correctionNote 在场）终答未落定：块照
        // 剥、筹码不接受，待落定终答再产出。每 run 至多接受
        // 一次，重复块 dropped。
        if (!stepCalls.length) {
          const sugBlock = extractSuggestionsBlock(assistantText);
          if (sugBlock.kind !== "none") {
            assistantText = sugBlock.prose;
            if (correctionNote) {
              dropSuggestions("fenced", 0, [
                "answer not settled yet (correction pending); suggestions not accepted",
              ]);
            } else if (suggestionsState.accepted) {
              dropSuggestions("fenced", 0, [
                "suggestions already accepted this run; at most one set per run",
              ]);
            } else if (sugBlock.kind === "malformed") {
              dropSuggestions("fenced", 0, sugBlock.issues);
            } else {
              let parsedSuggestions: unknown;
              let sugParseIssue: string | undefined;
              try {
                parsedSuggestions = JSON.parse(sugBlock.raw);
              } catch {
                sugParseIssue = "the ```suggestions block is not valid JSON";
              }
              if (sugParseIssue) {
                dropSuggestions("fenced", 0, [sugParseIssue]);
              } else {
                const validation = validateSuggestions(
                  parsedSuggestions,
                  suggestionCap,
                );
                if (validation.ok) {
                  acceptSuggestions(validation.suggestions, "fenced");
                } else {
                  dropSuggestions(
                    "fenced",
                    Array.isArray(parsedSuggestions)
                      ? parsedSuggestions.length
                      : 0,
                    validation.issues,
                  );
                }
              }
            }
          }
        }
        this.pushMessage(state, sessionId, actor, {
          role: "assistant",
          content: assistantText,
          ...(stepReasoning ? { reasoningContent: stepReasoning } : {}),
          ...(stepReasoning && result.reasoningSource
            ? { reasoningSource: result.reasoningSource }
            : {}),
          // 思考块（含厂商签名）随历史保存：下轮组装原样回送，
          // 丢了会断思考链（批十八 R-9，见 access/anthropic.ts 纪律）。
          ...(result.thinkingBlocks?.length ? { thinkingBlocks: result.thinkingBlocks } : {}),
          ...(stepCalls.length ? { toolCalls: stepCalls } : {}),
          ...(foldedStep.folded ? { thinkFolded: true } : {}),
        });
        if (correctionNote) {
          if (correctionKind === "deduction-block") {
            deductionBlockCorrections++;
            if (deductionBlockCorrections > 2) {
              return finishFailed(
                "Run failed: the model kept emitting an invalid or over-cap deduction record block after 2 corrections; " +
                  "the run stopped instead of delivering the block as answer text.");
            }
          } else if (correctionKind === "presentation") {
            presentationCorrections++;
          } else {
            textProtocolCorrections++;
            if (textProtocolCorrections > TEXT_PROTOCOL_MAX_CORRECTIONS) {
              this.log.append(
                sessionId,
                EventTypes.LoopTextProtocol,
                { step, disposition: "exhausted", corrections: textProtocolCorrections },
                actor,
              );
              return finishFailed(
                `Run failed: the model kept emitting unusable tool-call text after ` +
                  `${TEXT_PROTOCOL_MAX_CORRECTIONS} corrections (${correctionDisposition}); ` +
                  `the run stopped instead of treating pseudo-calls as a final answer.`);
            }
          }
          this.pushMessage(state, sessionId, actor, {
            role: "user",
            content: correctionNote,
          });
          continue;
        }

        if (!stepCalls.length) {
          // —— 计划未竟判定（第二波批三）：收尾时仍有未消费的
          // effect 步＝被批的活少做了一半，不许报 completed——
          // 偏差中止；仅剩 read 步未消费则正常完成（读不读不改
          // 变世界，plan 块记 skippedReadSteps）。
          if (planState) {
            const missing = planState.snapshot.steps
              .slice(planState.cursor)
              .find((step) => step.effect === "effect");
            if (missing) {
              return this.planDeviationStop(state, sessionId, actor, finish, planState, {
                kind: "incomplete",
                stepId: missing.id,
                tool: missing.tool,
              });
            }
          }
          // 朗读兜底（T-226）：正常完成点是唯一收尾口——命中意
          // 图而模型没自调 speak 时，finish 之前先把正文念出来。
          await speakFallback(assistantText, "model");
          return finish({
            status: "completed",
            finalText: assistantText,
            summary: "Task completed",
          });
        }

        // —— 工具分发（三阶段在管线内）——
        // 文本协议合成调用与原生调用走同一条分发循环（计划游标/
        // 计划闸/范围闸/画布闸/tool_search/管线审批沙箱全同），
        // 不开旁路（T-230 U2 安全纪律）。
        for (const call of stepCalls) {
          if (cancelRequested()) return cancelStop();
          const pauseOutcome = await pauseGate();
          if (pauseOutcome) return pauseOutcome;
          if (Date.now() - startedAt >= this.limits.maxDurationMs) {
            return this.capStop(state, sessionId, actor, finish, "time",
              `Run stopped: total time cap reached (${this.limits.maxDurationMs}ms)`);
          }
          // —— 预算熔断（第二波批二，Peras 式）：实耗已达预留 →
          // 掐断**下一次**工具调用，本批余下 toolCalls 整批丢弃
          // （与取消在工具边界收口同语义；被掐批的 assistant 消
          // 息已入历史，悬空 toolCalls 只被回放读、无续跑重发）。
          if (this.budgetBreakDue(state, budgetPlan)) {
            return this.budgetBreakStop(state, sessionId, actor, finish, budgetPlan!, "tool-call");
          }
          // —— 计划游标（第二波批三）：熔断之后、分发之前判定
          // （边界检查序：取消＞暂停＞熔断＞计划匹配＞检查点＞分
          // 发）。顺序钉死：先匹配游标步、后 off-script 例外——
          // 卡上 read 步正对游标时走消费，不许被例外吞掉。非
          // read 的不匹配＝偏差响亮中止：该调用不分发、本批余
          // 下 toolCalls 整批丢弃（与熔断同语义）。
          let pendingPlanStep: PlanStep | undefined;
          // 推演留痕元工具不占计划游标（D2）：无副作用记账调用，
          // 计划执行中落痕不算偏离（同 read 例外精神、但不计
          // offscriptReads——它不是计划外读取）。
          if (
            planState &&
            call.name !== DEDUCTION_RECORD_TOOL_NAME &&
            call.name !== SUGGEST_FOLLOWUPS_TOOL_NAME
          ) {
            const nextStep = planState.snapshot.steps[planState.cursor];
            if (nextStep && planStepMatches(nextStep, call.name, call.arguments)) {
              pendingPlanStep = nextStep;
              const entry = this.activePlans.get(sessionId);
              if (entry) entry.pendingStep = nextStep;
            } else if (this.tools.registry.get(call.name)?.def.riskClass === "read") {
              planState.offscriptReads++;
              this.log.append(
                sessionId,
                EventTypes.LoopPlanOffscript,
                { planId: planState.snapshot.planId, tool: call.name },
                actor,
              );
            } else {
              return this.planDeviationStop(state, sessionId, actor, finish, planState, {
                kind: "unexpected-call",
                ...(nextStep ? { stepId: nextStep.id } : {}),
                tool: call.name,
              });
            }
          }
          // —— 计划模式硬闸（T-216）：计划匹配之后、范围闸之前
          // （边界检查序：取消＞暂停＞熔断＞计划匹配＞计划闸＞范围
          // 闸＞画布冲突闸＞检查点＞分发）。planOnly run 里非 read
          // 工具在此合成 denied——不出审批卡、不进管线；闸命中时
          // 范围闸的调用本身一并跳过（不许 await checkScopeGate），
          // 画布闸同理。def 缺失按非 read 处理（fail-closed）；read
          // 工具照常放行走原路径。每次拒绝落 loop/plan-gate 账。
          const planGateOutcome: import("../../tools/types.js").ToolOutcome | undefined =
            options.planOnly === true &&
            call.name !== DEDUCTION_RECORD_TOOL_NAME &&
            call.name !== SUGGEST_FOLLOWUPS_TOOL_NAME &&
            this.tools.registry.get(call.name)?.def.riskClass !== "read"
              ? {
                  status: "denied",
                  tool: call.name,
                  callId: call.id,
                  code: "plan-gated",
                  durationMs: 0,
                  text:
                    `Tool call denied (plan-gated): this run is plan-only. ${call.name} is not a ` +
                    `read-only tool and was not executed. Produce the plan instead of acting.`,
                }
              : undefined;
          if (planGateOutcome) {
            this.log.append(sessionId, EventTypes.LoopPlanGate, { tool: call.name }, actor);
          }
          // —— 范围闸（第二波批五）：计划匹配之后、检查点与分发之
          // 前（边界检查序：取消＞暂停＞熔断＞计划匹配＞范围闸＞检
          // 查点＞分发）。scopeLock 未开/行为未装时整段不存在；闸
          // 拒时合成 denied 结局走下方同一收尾（计划步被拒同走
          // step-denied 偏差路径），不另开收尾分支。
          const scopeDeniedOutcome =
            planGateOutcome ||
            disabledToolSet.has(call.name) ||
            call.name === DEDUCTION_RECORD_TOOL_NAME ||
            call.name === SUGGEST_FOLLOWUPS_TOOL_NAME
              ? undefined
              : behaviorState && behaviorState.resolved.settings.scopeLock
                ? await this.checkScopeGate(sessionId, actor, call, behaviorState)
                : undefined;
          // —— tool-less 构造性拒绝（待框架清单 #1＋T-230 U2）：
          // 无工具 run 里模型仍幻觉出调用时，在一切闸之前合成
          // denied——不进管线、不开检查点、不产生任何副作用，模
          // 型据此改走纯文本作答。判定按 runForm 活判（failover
          // 切到无工具形态后原生调用同样拒；切到 tools/text-
          // protocol 后放行走管线）；toolAccess="none" 永拒。
          const effectiveToolLess =
            options.toolAccess === "none" ||
            runForm === "chat-only" ||
            runForm === "codeagent";
          const toolLessOutcome: import("../../tools/types.js").ToolOutcome | undefined =
            effectiveToolLess
              ? {
                  status: "denied",
                  tool: call.name,
                  callId: call.id,
                  code: "tools-disabled",
                  durationMs: 0,
                  text:
                    `Tool call denied (tools-disabled): this run was accepted with an empty tool set ` +
                    `(ask-style, answer-only). ${call.name} was not executed. Answer from the ` +
                    `conversation and your own knowledge instead.`,
                }
              : undefined;
          // —— 画布冲突闸（第二波批十二）：范围闸之后、检查点与
          // 分发之前（边界检查序：取消＞暂停＞熔断＞计划匹配＞范
          // 围闸＞画布冲突闸＞检查点＞分发）。人工经画布改过、盘
          // 面仍是编辑版而 run 还没见过的稿，写/删/改名合成
          // denied 不分发、盘面未动；闸拒走下方同一收尾（计划步
          // 被拒同走 step-denied 偏差路径）。判定式在 canvas.ts
          // 纯函数，所见账跨 run 持久（实例级）。
          const canvasDeniedOutcome =
            !planGateOutcome &&
            !scopeDeniedOutcome &&
            !disabledToolSet.has(call.name) &&
            FILE_SLOT_TOOLS.has(call.name)
              ? this.checkCanvasGate(sessionId, actor, call)
              : undefined;
          // 逐助手禁用兜底（tool-wiring slice 1）：已关工具不在
          // 下发面内，但模型可能凭历史/幻觉点名——合成 denied、
          // 不进管线、不开审批卡、不产生副作用，并明示是主人
          // 为本助手关掉的（可重开），不冒充工具不存在。
          const disabledOutcome: import("../../tools/types.js").ToolOutcome | undefined =
            disabledToolSet.has(call.name)
              ? {
                  status: "denied",
                  tool: call.name,
                  callId: call.id,
                  code: "tool-disabled",
                  durationMs: 0,
                  text:
                    `Tool call denied (tool-disabled): ${call.name} is switched off for ` +
                    `this assistant by its owner and was not executed. Do not retry it; ` +
                    `answer without it, or tell the user it can be re-enabled for this ` +
                    `assistant. Other assistants are unaffected.`,
                }
              : undefined;
          // 子代理预设白名单兜底（loopcont43）：名单外调用（模型凭
          // 历史/幻觉点名）合成 denied、不进管线、不开审批卡。
          // tool_task/deduction_record 元工具不在注册表内，放行。
          const allowlistOutcome: import("../../tools/types.js").ToolOutcome | undefined =
            toolAllowSet && !toolAllowSet.has(call.name)
              && call.name !== TOOL_TASK_NAME
              && call.name !== DEDUCTION_RECORD_TOOL_NAME
              && call.name !== SUGGEST_FOLLOWUPS_TOOL_NAME
              ? {
                  status: "denied",
                  tool: call.name,
                  callId: call.id,
                  code: "preset-tool-denied",
                  durationMs: 0,
                  text:
                    `Tool call denied (preset-tool-denied): this subagent run is restricted ` +
                    `to a preset tool allowlist and ${call.name} is not on it; it was not ` +
                    `executed. Work with the tools you have and report anything you cannot ` +
                    `do back to the parent instead of retrying.`,
                }
              : undefined;
          let outcome: import("../../tools/types.js").ToolOutcome;
          if (planGateOutcome) {
            outcome = planGateOutcome;
          } else if (toolLessOutcome) {
            outcome = toolLessOutcome;
          } else if (allowlistOutcome) {
            outcome = allowlistOutcome;
          } else if (disabledOutcome) {
            outcome = disabledOutcome;
          } else if (scopeDeniedOutcome) {
            outcome = scopeDeniedOutcome;
          } else if (canvasDeniedOutcome) {
            outcome = canvasDeniedOutcome;
          } else if (call.name === DEDUCTION_RECORD_TOOL_NAME) {
            // —— 推演留痕元工具（T-234 D2）：与 tool_search 同层
            // 合成结局，不进 ToolPipeline（不在注册表、无审批/
            // 沙箱面——唯一副作用是事件日志落痕）。硬帽校验在
            // deduction.ts 纯函数；超帽/非法回 error 结局明示帽
            // 值与砍法，模型修剪后重调，被拒计入消耗。
            const validation = isDuplicateDeductionRecord(call.arguments)
              ? null
              : validateDeductionRecord(call.arguments, deductionBudget, {
                  generationRecordsSoFar: deductionState.generationRecords,
                });
            if (validation === null) {
              deductionState.duplicateSuppressed++;
              outcome = {
                status: "ok",
                tool: call.name,
                callId: call.id,
                durationMs: 0,
                text: "That deduction record is already recorded; do not record it again. Now give the final answer presenting only what the record contains.",
              };
            } else if (validation.ok) {
              acceptDeductionRecord(validation.record, "tool");
              outcome = {
                status: "ok",
                tool: call.name,
                callId: call.id,
                durationMs: 0,
                text:
                  `Deduction recorded (${validation.record.shape}, ` +
                  `${validation.record.candidates.length} candidate(s), ` +
                  `${validation.record.survivors.length} survivor(s), decider ${validation.record.decider}). ` +
                  "Now give the final answer; present only what the record contains.",
              };
            } else {
              rejectDeductionRecord(
                validation.code,
                validation.issues,
                "tool",
                (call.arguments as { shape?: unknown })?.shape,
              );
              outcome = {
                status: "error",
                tool: call.name,
                callId: call.id,
                code: validation.code,
                durationMs: 0,
                text:
                  `Deduction record rejected (${validation.code}): ${validation.issues.join("; ")}. ` +
                  "Trim or fix the record and call deduction_record again before the final answer.",
              };
            }
          } else if (call.name === SUGGEST_FOLLOWUPS_TOOL_NAME) {
            // —— 追问筹码元工具（T-231 B1）：与 deduction_record
            // 同层合成结局，不进 ToolPipeline（不在注册表、无审
            // 批/沙箱面——唯一副作用是事件日志落痕）。校验失败
            // 静默 dropped：回执明示不要重试、直接完成答复，不
            // 许纠正循环。每 run 至多接受一次，重复调用 dropped。
            const rawList = (call.arguments as { suggestions?: unknown })
              ?.suggestions;
            const rawCount = Array.isArray(rawList) ? rawList.length : 0;
            if (suggestionsState.accepted) {
              dropSuggestions("tool", rawCount, [
                "suggestions already accepted this run; at most one set per run",
              ]);
              outcome = {
                status: "ok",
                tool: call.name,
                callId: call.id,
                durationMs: 0,
                text: "Suggestions dropped: a set was already recorded this run. Do not retry; now give the final answer as usual.",
              };
            } else {
              const validation = validateSuggestions(
                call.arguments,
                suggestionCap,
              );
              if (validation.ok) {
                acceptSuggestions(validation.suggestions, "tool");
                outcome = {
                  status: "ok",
                  tool: call.name,
                  callId: call.id,
                  durationMs: 0,
                  text: `Suggestions recorded (${validation.suggestions.length}). Now give the final answer as usual; do not mention the suggestions in it.`,
                };
              } else {
                dropSuggestions("tool", rawCount, validation.issues);
                outcome = {
                  status: "ok",
                  tool: call.name,
                  callId: call.id,
                  durationMs: 0,
                  text:
                    `Suggestions dropped: ${validation.issues.join("; ")}. ` +
                    "Do not retry; just give the final answer as usual.",
                };
              }
            }
          } else if (toolSearchActive && call.name === TOOL_SEARCH_TOOL_NAME) {
            // —— 工具检索元工具（TTFT 批 C）：与合成结局同层——计
            // 划游标/范围闸/画布闸之后、管线之前合成 ok 结局，不
            // 进 ToolPipeline（元工具不在注册表里）。命中者加入
            // active 集，下一步起生效（当步请求 defs 已成形）。
            outcome = this.runToolSearch(
              sessionId,
              actor,
              call,
              activeToolDefs,
              deferredToolDefs,
              weakToolSearchMaxLoads305(weak305, TOOL_SEARCH_MAX_LOADS),
            );
          } else if (call.name === TOOL_TASK_NAME) {
            // tool_task meta-tool: wait/status/cancel/list over this
            // session's detached tasks; no registry/approval surface.
            const handled = await handleToolTaskCall(
              this.tools.asyncTasks,
              call.arguments,
              sessionId,
            );
            outcome = {
              status: handled.isError ? "error" : "ok",
              tool: call.name,
              callId: call.id,
              ...(handled.isError ? { code: "tool-task-error" } : {}),
              durationMs: 0,
              text: handled.text,
            };
          } else {
            if (MUTATING_TOOLS.has(call.name) || call.name.startsWith("mcp.")) {
              await this.ensureCheckpoint(state, sessionId, actor);
            }
            outcome = await this.pipeline.invoke(call.name, call.arguments, {
              sessionId,
              ...(actor ? { actor } : {}),
              ...(options.surface !== undefined ? { surface: options.surface } : {}),
              ...(options.imageCred !== undefined ? { imageCred: options.imageCred } : {}),
              runId: toolRunScope,
              priorToolUrls: new Set(runToolUrls),
              modelToolCallId: call.id,
              asyncDetach: !planState,
            });
          }
          // —— 同 run 工具结果 URL 累积（T-139）：只认管线裁决的
          // ok 结局，从结果正文与 clientDetails 里提取 http(s)
          // URL 记入本 run 集合，供后续 present_card 的 url 型
          // image 来源校验（设计 §六.4）。提取是尽力而为的文本
          // 扫描：藏在未下发 details 里的 URL 不在此列（校验侧
          // 据此集合判「没见过」，与 shop 目录当刻现查同纪律）。
          const asyncRunning = outcome.asyncTask?.state === "running";
          if (outcome.status === "ok" && !asyncRunning) {
            collectToolResultUrls(outcome.text, runToolUrls);
            if (outcome.clientDetails !== undefined) {
              collectToolResultUrls(JSON.stringify(outcome.clientDetails), runToolUrls);
            }
          }
          // —— 解析计费记数（机主 2026-11-20 令）：video_parse 成功
          // 一次记一次，进 run 用量账供结算面按次加扣积分。只认管线
          // 裁决的 ok 结局——解析失败抛 ToolError 走 error、审批拒走
          // denied，都不入账；与槽位/画布记账同一纪律（只认 status，
          // 不解析结果正文）。工具名与 AUX_VIDEO_PARSE_TOOL_NAME 同值
          // （内核不反向引工具层常量，与 MUTATING_TOOLS 字面量同例）。
          if (call.name === "video_parse" && outcome.status === "ok" && !asyncRunning) {
            state.totals.videoParseCount++;
          }
          // —— 选择工具实际使用记账（T-234 D2）：收尾消耗事件
          // 据此核 record decider 与用户定卦是否矛盾。
          if (call.name === "ask_choice" && outcome.status === "ok") {
            deductionState.choiceUsed = true;
          }
          // —— 朗读自觉调用记数（T-226）：模型自发调 speak 且管线
          // 回执 speech 载荷时记账。spoken 的真值在执行器 details
          // 里（loop 收到的 ToolOutcome 不带 details），loop 可见
          // 的等价信号是 clientDetails 的 uploadIds——真念出声必
          // 有暂存音频产物，无覆盖语言/未合成则为空。attempted
          // （含 spoken 为空的诚实回执）也记账：模型已尝试发声
          // 时收尾兜底不重复合成。denied/error 不算尝试。
          if (speakIntent && call.name === "speak" && outcome.status === "ok") {
            const speakDetails = outcome.clientDetails as
              | { kind?: unknown; status?: unknown; uploadIds?: unknown }
              | undefined;
            if (speakDetails?.kind === "speech") {
              speakAttemptedByModel = true;
              if (
                speakDetails.status === "completed" &&
                Array.isArray(speakDetails.uploadIds) &&
                speakDetails.uploadIds.length > 0
              ) {
                speakSpokenByModel = true;
              }
            }
          }
          // —— 计划步收尾（第二波批三）：ok 才消费游标；error 不
          // 推进（模型可重试同一步，打转由 stall 检测兜底，重试
          // 仍须匹配同一游标步）；denied＝被批的动作被某一层拒
          // 了、合同无法按卡履行——偏差中止，成因码随偏差入账。
          if (planState && pendingPlanStep) {
            const entry = this.activePlans.get(sessionId);
            if (entry) delete entry.pendingStep;
            if (outcome.status === "denied") {
              return this.planDeviationStop(state, sessionId, actor, finish, planState, {
                kind: "step-denied",
                stepId: pendingPlanStep.id,
                tool: call.name,
                ...(outcome.code ? { code: outcome.code } : {}),
              });
            }
            if (outcome.status === "ok" && !asyncRunning) {
              planState.cursor++;
              planState.consumed++;
              this.log.append(
                sessionId,
                EventTypes.LoopPlanStep,
                {
                  planId: planState.snapshot.planId,
                  stepId: pendingPlanStep.id,
                  index: planState.cursor,
                },
                actor,
              );
            }
          }
          // 文本协议回读形（T-230 U2）：内部仍是 tool 角色消息
          // （历史折叠/对齐口径不变），正文是 tool_result 块；
          // 网关整形时原样转 user 消息供模型回读。tools 形态
          // 逐字不变。U4 结构化字段（isError/contentBlocks）两形
          // 同带，文本协议格式本身不动（已有 status）。
          const toolContent =
            runForm === "text-protocol"
              ? renderToolResultBlock({
                  name: call.name,
                  callId: call.id,
                  status: outcome.status,
                  text: outcome.text,
                })
              : outcome.text;
          this.pushMessage(state, sessionId, actor, {
            role: "tool",
            content: toolContent,
            toolCallId: call.id,
            ...toolResultMessageFields(outcome, toolContent),
          });
          // —— 槽位文件状态（C-24 试点，批十七）：文件类工具的成功
          // 结局按结构化参数落 files 槽（写/改/删/改名；只认管线裁
          // 决的 status，不解析结果正文）。
          if (FILE_SLOT_TOOLS.has(call.name) && !asyncRunning) {
            this.recordSlotWrites(
              sessionId,
              actor,
              "file-tool",
              applyFileToolToSlots(this.slotTableFor(sessionId), call.name, call.arguments, outcome.status),
            );
          }
          // —— 画布所见与登记（第二波批十二）：文件类工具（含
          // file_read）的成功结局按磁盘现值更新本 run 的所见表；
          // 写/删/改名的盘面效果另落 canvas/updated 注册事件（画
          // 布清单的派生源）。只认管线裁决的 status 与结构化参
          // 数，不解析结果正文（与槽位写入同一纪律）；被闸拒的
          // 合成结局 status 非 ok，天然不入账。
          if (!asyncRunning) this.noteCanvasTouch(sessionId, actor, call, outcome.status);
          const entry: ActionTraceEntry = {
            step: state.steps,
            tool: call.name,
            argsDigest: sliceZeroSixteen(
              createHash("sha256")
                .update(stableStringify(call.arguments))
                .digest("hex"),
              0,
              16,
            ),
            argsPreview: argsPreview(call.arguments),
            status: outcome.status,
            ...(outcome.code ? { code: outcome.code } : {}),
            // 运行级失败标记（H2-07）：先于一切下游消费落进轨迹
            // 条目——法官/打转/编辑者读到的是带 [ERROR] 的轨迹，
            // 不是靠猜输出页脚的原文。
            ...(outcome.runFailure
              ? {
                  runError: `[ERROR] ${
                    outcome.runFailure.timedOut
                      ? "timed out"
                      : outcome.runFailure.memoryExceeded
                        ? "memory limit exceeded"
                        : outcome.runFailure.signal
                          ? `terminated by signal ${outcome.runFailure.signal}`
                          : `exit code ${outcome.runFailure.exitCode ?? "unknown"}`
                  }`,
                }
              : {}),
          };
          state.trace.push(entry);
          // 出参护栏异常态硬停（T-84 批十六，RB-01）：护栏没能给
          // 出裁决（未知态）时，本轮工具输出已原样入历史（上方
          // pushMessage），run 在此响亮失败停住等真裁决——绝不
          // 带着「没验过」的输出继续往下跑。
          if (outcome.code === "output-guardrail-error") {
            return finishFailed(
              `Run failed: an output guardrail could not reach a verdict for tool "${call.name}" ` +
                `(no verdict exists — the output was preserved unmodified in history; the run stopped rather than continue unverified)`);
          }
          const verdict = this.ruleDetector.feed(entry);
          if (verdict) {
            const stop = await this.handleStall(state, sessionId, actor, finish, verdict, stepFingerprint);
            if (stop) return stop;
          }
        }

        // —— 法官层（节律巡检）——
        if (
          this.judge &&
          state.steps % this.judgeEverySteps === 0 &&
          state.trace.length >= 4
        ) {
          const verdict = await this.judge.judge({
            task: options.task,
            trace: state.trace.slice(-12),
          });
          this.accountJudgeCall(state, sessionId, actor, stepFingerprint);
          if (verdict.spinning) {
            const stop = await this.handleStall(state, sessionId, actor, finish, verdict, stepFingerprint);
            if (stop) return stop;
          }
        }
      }
    } catch (error) {
      // loopcont29 真取消：在飞调用被 abort 断连后以 cancelled
      // 收口，永不落 failed（用户主动停止不是失败、不出重试卡、
      // 不推诿 key）。signal 已 abort 是唯一判据——与错误形状
      // 无关，适配器抛 AbortError / 网关 caller-aborted 同收口。
      if (cancelRequested()) return cancelStop();
      // —— 限额接力撞墙分类（第二波批二十八，W2-28）：分类只在
      // 此 catch 点求值（熔断/计划偏差/cap/stall 走各自 stop 路
      // 径、不经此处，物理隔离）；命中才附正交字段 wallSignal/
      // wallCode，终局恒 failed＋原因码 "failed"，不冒充任何专
      // 属终态。分类与留痕细节见 relay.ts 与 protocol §41。
      const wallSignal = classifyWallSignal(error);
      // —— 失败 summary 源头脱敏（503 真兜底批）：summary 改为
      // 「分类码＋按类固定人话句」，上游原文（域名/状态/错误体/
      // failover 术语）不再进 summary——原文只进内部字段
      // errorDetail（经 scrub＋结构级剔除，见 failure-class.ts）。
      // 分类器只读错误对象（两层判定界限见 failure-class.ts）。
      const failureClass = classifyFailure(error);
      const failureStatus = failureStatusOf(error);
      return finish({
        status: "failed",
        summary: failureSummary(failureClass),
        failureClass,
        ...(failureStatus !== undefined ? { failureStatus } : {}),
        errorDetail: errorDetailOf(error),
        fallbackReason: failureClass,
        ...(wallSignal ? { wallSignal, wallCode: wallCodeOf(error) } : {}),
      });
    }
  }

  /**
   * 回滚到检查点（三选）：files＝只恢复文件；session＝只把会话分叉回
   * 检查点指针处（返回新会话 id）；both＝两者都做。会话回滚不删原日志
   * （追加式纪律）——新会话以指针处前缀为种子，处置全程入账。
   * 重复回滚同一点（T-84 批二）：分叉名已占用时递增后缀另开新分叉，
   * 不再静默跳进上一次的分叉（用户会以为没生效）；事件 branchedTo
   * 记实际名，回报以返回值为准。
   */
  async rollback(
    sessionId: string,
    checkpointId: string,
    mode: "files" | "session" | "both",
    actor?: SessionEvent["actor"],
  ): Promise<{ sessionId: string }> {
    if (!this.checkpoints) throw new Error("AgentLoop.rollback: no shadow checkpoints configured");
    const record = this.checkpoints.get(checkpointId);
    if (!record) throw new Error(`AgentLoop.rollback: unknown checkpoint "${checkpointId}"`);
    let targetSession = sessionId;
    if (mode === "files" || mode === "both") {
      await this.checkpoints.restoreFiles(record);
    }
    if (mode === "session" || mode === "both") {
      const events = this.log.readSession(sessionId);
      const prefix = events.filter((event) => event.sessionSeq <= record.sessionSeq);
      const base = `${sessionId}-rb-${record.id}`;
      targetSession = base;
      for (let n = 2; this.log.hasSession(targetSession); n++) {
        targetSession = `${base}-${n}`;
      }
      for (const event of prefix) {
        this.log.append(targetSession, event.type, event.data, event.actor, event.time);
      }
    }
    this.log.append(
      targetSession,
      EventTypes.LoopRollback,
      { mode, checkpointId, commit: record.commit, fromSession: sessionId },
      actor,
    );
    if (targetSession !== sessionId) {
      this.log.append(
        sessionId,
        EventTypes.LoopRollback,
        { mode, checkpointId, commit: record.commit, branchedTo: targetSession },
        actor,
      );
    }
    return { sessionId: targetSession };
  }

  /**
   * 某会话可见的检查点列表（T-84 批二，P-马01 面方法）：可见集＝
   * 会话日志里 loop/checkpoint 事件的 id ∪ 注册表中归属本会话的
   * 记录 id（分叉会话靠日志前缀继承、跨实例/重启靠注册表与重建）。
   * 记录已不在册（对账摘除）时仍列出并标 available:false——诚实
   * 明示这个点已不可用，不假装它从未存在。
   */
  listCheckpoints(sessionId: string): CheckpointView[] {
    if (!this.checkpoints) return [];
    const seen = new Map<string, { time: number; fileCount?: number }>();
    for (const event of this.log.readSession(sessionId)) {
      if (event.type !== EventTypes.LoopCheckpoint) continue;
      const data = event.data as { checkpointId?: unknown; fileCount?: unknown } | undefined;
      if (typeof data?.checkpointId !== "string") continue;
      seen.set(data.checkpointId, {
        time: event.time,
        ...(typeof data.fileCount === "number" ? { fileCount: data.fileCount } : {}),
      });
    }
    for (const record of this.checkpoints.list()) {
      if (record.sessionId === sessionId && !seen.has(record.id)) {
        seen.set(record.id, { time: record.time, fileCount: record.fileCount });
      }
    }
    const views: CheckpointView[] = [];
    for (const [id, meta] of seen) {
      const record = this.checkpoints.get(id);
      views.push({
        id,
        time: record?.time ?? meta.time,
        fileCount: record?.fileCount ?? meta.fileCount ?? 0,
        ...(record ? { commit: record.commit.slice(0, 8) } : {}),
        ...(record ? { sessionSeq: record.sessionSeq } : {}),
        available: record !== undefined,
      });
    }
    views.sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1));
    return views;
  }

  /**
   * 回滚前预览（T-84 批二）：先核归属（检查点必须在本会话可见集内
   * 且可用，否则抛带 code 的 checkpoint-not-found——不区分不存在与
   * 不是你的，不泄露他人检查点的存在性），再算文件差异。
   */
  async previewCheckpoint(
    sessionId: string,
    checkpointId: string,
  ): Promise<{ checkpoint: CheckpointView; preview: CheckpointPreview }> {
    const view = this.listCheckpoints(sessionId).find((item) => item.id === checkpointId);
    if (!view || !view.available || !this.checkpoints) {
      const error = new Error(
        `AgentLoop.previewCheckpoint: unknown checkpoint "${checkpointId}"`,
      ) as Error & { code?: string };
      error.code = "checkpoint-not-found";
      throw error;
    }
    const record = this.checkpoints.get(checkpointId)!;
    const preview = await this.checkpoints.previewRestore(record);
    return { checkpoint: view, preview };
  }

  // —— 上下文健康度与一键交接（第二波批十三，W2-13）——
  // 健康度全派生（context-health.ts 纯函数）；交接的模型活（摘要
  // 生成）与种子落账在本组，草稿表/端点/封存协议闸在 protocol
  // 层（server.ts 会话段），封存兜底闸在 run() 入口。

  /** 健康度读数：事件日志＋折叠转录＋本实例压缩阈值，一处派生。 */
  contextHealth(sessionId: string): ContextHealth {
    return deriveContextHealth({
      events: this.log.readSession(sessionId),
      transcript: this.historyOf(sessionId),
      threshold: this.condenser?.maxHistoryTokens ?? null,
      estimateOptions: this.estimateOptions(),
    });
  }

  /** 本会话是否已交接封存（出边 loop/handoff 判据，纯日志派生）。 */
  sessionSealedTo(sessionId: string): string | null {
    return sealedTo(this.log.readSession(sessionId));
  }

  /** 槽位快照只读口（交接随行）：无表/空表回 null，不虚构空快照。 */
  slotSnapshotOf(sessionId: string): SlotTableSnapshot | null {
    const table = this.slotTables.get(sessionId);
    if (!table || table.isEmpty) return null;
    return table.snapshot();
  }

  /** 槽位机械随行落点（交接 commit）：快照 restore 进目标会话。 */
  restoreSlots(sessionId: string, snapshot: SlotTableSnapshot): void {
    this.slotTables.set(sessionId, SlotTable.restore(snapshot));
  }

  /** 最近一次生效提示词链（交接随行）：无 applied 账回 null。 */
  lastPromptAssembly(
    sessionId: string,
  ): { assemblyDigest: string; sources: { sourceId: string; seq: number; contentHash: string }[] } | null {
    const events = this.log.readSession(sessionId);
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]!.type !== EventTypes.LoopPromptVersionsApplied) continue;
      const data = events[i]!.data as {
        assemblyDigest?: unknown;
        sources?: { sourceId: string; seq: number; contentHash: string }[];
      };
      if (typeof data?.assemblyDigest === "string" && Array.isArray(data.sources)) {
        return { assemblyDigest: data.assemblyDigest, sources: data.sources };
      }
      return null;
    }
    return null;
  }

  /**
   * 交接摘要生成（prepare 的模型活）：折叠转录喂引擎＋交接指令。
   * 转录超压缩阈值时先对最老段做一次压缩式摘要（复用 condenser
   * 切口与 buildRecord/applyCondensation，至多两次引擎调用）。
   * 失败（引擎抛错/空文本）抛 HandoffSummaryError，调用方回 502、
   * 不落草稿。本调用不占任何 run 的预算账（同压缩摘要的既有定位）。
   */
  async generateHandoffSummary(
    sessionId: string,
    actor: LoopRunOptions["actor"],
  ): Promise<string> {
    const render = renderTranscriptForSummary;
    let input = this.historyOf(sessionId);
    const threshold = this.condenser?.maxHistoryTokens ?? null;
    if (
      this.condenser &&
      threshold !== null &&
      estimateMessagesTokens(input, this.estimateOptions()) > threshold
    ) {
      const cut = this.condenser.plan(input);
      if (cut) {
        const dropped = input.slice(cut.droppedFrom, cut.droppedTo);
        let mid: Awaited<ReturnType<ModelEngine["complete"]>>;
        try {
          mid = await this.engine.complete({
            sessionId,
            messages: [
              { role: "system", content: SUMMARY_INSTRUCTION },
              { role: "user", content: render(dropped) },
            ],
          });
        } catch (error) {
          throw new HandoffSummaryError(
            "engine-error",
            `handoff pre-condense failed: ${errorMessage(error)}`,
          );
        }
        if (!mid.text.trim()) {
          throw new HandoffSummaryError("empty-summary", "handoff pre-condense produced an empty summary");
        }
        const record = this.condenser.buildRecord(input, cut, mid.text);
        input = applyCondensation(input, record);
      }
    }
    let result: Awaited<ReturnType<ModelEngine["complete"]>>;
    try {
      result = await this.engine.complete({
        sessionId,
        messages: [
          { role: "system", content: HANDOFF_INSTRUCTION },
          { role: "user", content: render(input) },
        ],
      });
    } catch (error) {
      throw new HandoffSummaryError(
        "engine-error",
        `handoff summary generation failed: ${errorMessage(error)}`,
      );
    }
    const text = result.text.trim();
    if (!text) {
      throw new HandoffSummaryError("empty-summary", "handoff summary generation produced an empty brief");
    }
    return text;
  }

  /**
   * 交接种子落账（commit 的 loop 侧）：新会话日志先落入边谱系
   * （只带 fromSessionId，永不触发自身封存）、再落简报 message。
   * 旧会话的出边事件由 protocol 层经日志直落（双边谱系）。
   */
  seedHandoffSession(input: {
    newSessionId: string;
    fromSessionId: string;
    draftId: string;
    digest: string;
    brief: string;
    actor: LoopRunOptions["actor"];
  }): void {
    this.log.append(
      input.newSessionId,
      EventTypes.LoopHandoff,
      { fromSessionId: input.fromSessionId, draftId: input.draftId, digest: input.digest },
      input.actor,
    );
    this.log.append(
      input.newSessionId,
      EventTypes.LoopMessage,
      { role: "user", content: input.brief },
      input.actor,
    );
  }

  // —— 画布共编（第二波批十二，W2-12）——
  // 画布稿的正文恒为工作区文件本体；本组只做路径纪律、磁盘现读、
  // 事件折叠、保存 CAS＋建点与冲突闸判定。工作区根与检查点同源
  // （tools.guard.cwd()，与 ShadowCheckpoints 的 workspaceRoot 同
  // 一装配口径）。判定式与折叠在 canvas.ts 纯函数，本组只接线。

  private canvasRoot(): string {
    return this.tools.guard.cwd();
  }

  /** 盘面现态：exists/size/hash（超资格只给哨兵 hash，不整读正文）。 */
  private canvasDiskState(abs: string): { exists: boolean; size: number; hash: string | null } {
    if (!existsSync(abs)) return { exists: false, size: 0, hash: null };
    const stat = statSync(abs);
    if (!stat.isFile()) return { exists: false, size: 0, hash: null };
    if (stat.size > CANVAS_MAX_BYTES) {
      return { exists: true, size: stat.size, hash: canvasOversizeSentinel(stat.size) };
    }
    return { exists: true, size: stat.size, hash: canvasHash(readFileSync(abs)) };
  }

  /** 本会话的画布所见账（实例级，跨 run 持久；见字段注）。 */
  private canvasSeenMap(sessionId: string): Map<string, string | null> {
    let seen = this.canvasSeenBySession.get(sessionId);
    if (!seen) {
      seen = new Map();
      this.canvasSeenBySession.set(sessionId, seen);
    }
    return seen;
  }

  /**
   * 画布冲突闸（分发点调用）：本会话有过人工编辑、盘面仍是编辑版、
   * 而 run 侧还没见过这一版的稿，写/删/改名合成 denied（盘面未
   * 动）；其余情形回 undefined 放行。编辑不限于本 run 期间——两轮
   * run 之间的人工编辑正是核心场景（设计 §十一修订）。路径本身
   * 不合法时不越权（工具层守卫自会拒）。
   */
  private checkCanvasGate(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    call: { id: string; name: string; arguments: Record<string, unknown> },
  ): import("../../tools/types.js").ToolOutcome | undefined {
    const rawPath =
      call.name === "file_rename" ? call.arguments.from : call.arguments.path;
    if (typeof rawPath !== "string" || !rawPath) return undefined;
    let resolved: { rel: string; abs: string };
    try {
      resolved = resolveCanvasPath(this.canvasRoot(), rawPath);
    } catch {
      return undefined;
    }
    const { rel, abs } = resolved;
    // 本会话最新一笔人工编辑（只认 canvas/edited，不限 run 窗口）。
    let editedHash: string | undefined;
    for (const event of this.log.readSession(sessionId)) {
      if (event.type !== EventTypes.CanvasEdited) continue;
      const data = event.data as { path?: unknown; hash?: unknown } | undefined;
      if (data?.path === rel && typeof data.hash === "string") editedHash = data.hash;
    }
    if (editedHash === undefined) return undefined;
    const disk = this.canvasDiskState(abs);
    const seenHash = this.canvasSeenBySession.get(sessionId)?.get(rel);
    if (!canvasWriteBlocked({ diskHash: disk.hash, seenHash, editedHash })) {
      return undefined;
    }
    this.log.append(
      sessionId,
      EventTypes.CanvasConflict,
      { path: rel, tool: call.name, humanHash: editedHash, seenHash: seenHash ?? null },
      actor,
    );
    return {
      status: "denied",
      tool: call.name,
      callId: call.id,
      code: "canvas-conflict",
      durationMs: 0,
      text:
        `Tool call denied (canvas-conflict): ${call.name} would act on ${rel}, which the user ` +
        `edited in the canvas, and you have not seen their version. ` +
        `The file was left untouched. Read the file first to see the user's version, ` +
        `then reconcile and retry.`,
    };
  }

  /** 画布所见与登记（收尾调用）：成功结局才入账，口径见分发点注。
   * 所见账写实例级跨 run 账本（canvasSeenBySession）。 */
  private noteCanvasTouch(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    call: { name: string; arguments: Record<string, unknown> },
    status: string,
  ): void {
    if (status !== "ok") return;
    const seen = this.canvasSeenMap(sessionId);
    const root = this.canvasRoot();
    const resolveArg = (value: unknown): { rel: string; abs: string } | undefined => {
      if (typeof value !== "string" || !value) return undefined;
      try {
        return resolveCanvasPath(root, value);
      } catch {
        return undefined;
      }
    };
    if (call.name === "file_read") {
      const target = resolveArg(call.arguments.path);
      if (target) seen.set(target.rel, this.canvasDiskState(target.abs).hash);
      return;
    }
    if (!FILE_SLOT_TOOLS.has(call.name)) return;
    if (call.name === "file_rename") {
      const from = resolveArg(call.arguments.from);
      const to = resolveArg(call.arguments.to);
      if (from) {
        seen.set(from.rel, null);
        this.log.append(
          sessionId,
          EventTypes.CanvasUpdated,
          {
            path: from.rel,
            hash: null,
            tool: call.name,
            deleted: true,
            ...(to ? { renamedTo: to.rel } : {}),
          },
          actor,
        );
      }
      if (to) {
        const disk = this.canvasDiskState(to.abs);
        seen.set(to.rel, disk.hash);
        this.log.append(
          sessionId,
          EventTypes.CanvasUpdated,
          {
            path: to.rel,
            hash: disk.hash,
            tool: call.name,
            ...(from ? { renamedFrom: from.rel } : {}),
          },
          actor,
        );
      }
      return;
    }
    const target = resolveArg(call.arguments.path);
    if (!target) return;
    if (call.name === "file_delete") {
      seen.set(target.rel, null);
      this.log.append(
        sessionId,
        EventTypes.CanvasUpdated,
        { path: target.rel, hash: null, tool: call.name, deleted: true },
        actor,
      );
      return;
    }
    // file_write / file_edit
    const disk = this.canvasDiskState(target.abs);
    seen.set(target.rel, disk.hash);
    this.log.append(
      sessionId,
      EventTypes.CanvasUpdated,
      { path: target.rel, hash: disk.hash, tool: call.name },
      actor,
    );
  }

  /** 画布文档清单：事件折叠＋磁盘 stat/资格现算校正。 */
  listCanvasDocuments(sessionId: string): CanvasDocumentView[] {
    const root = this.canvasRoot();
    const folded = foldCanvasDocuments(this.log.readSession(sessionId));
    const views: CanvasDocumentView[] = [];
    for (const doc of folded.values()) {
      let exists = false;
      let size = 0;
      let editable = false;
      let reason: CanvasDocumentView["reason"];
      try {
        const { abs } = resolveCanvasPath(root, doc.path);
        if (existsSync(abs)) {
          const stat = statSync(abs);
          if (stat.isFile()) {
            exists = true;
            size = stat.size;
            if (size > CANVAS_MAX_BYTES) {
              reason = "too-large";
            } else if (!isCanvasText(readFileSync(abs))) {
              reason = "binary";
            } else {
              editable = true;
            }
          }
        }
      } catch {
        // 登记路径已在纪律外（装配变更等）时只报不存在，不冒充资格。
      }
      views.push({
        path: doc.path,
        origin: doc.origin,
        exists,
        editable,
        ...(reason ? { reason } : {}),
        size,
        hash: doc.hash,
        deleted: doc.deleted,
        ...(doc.renamedTo ? { renamedTo: doc.renamedTo } : {}),
        updatedAt: doc.updatedAt,
      });
    }
    views.sort((a, b) => a.updatedAt - b.updatedAt || (a.path < b.path ? -1 : 1));
    return views;
  }

  /** 画布读面：现读磁盘；未注册抛 canvas-not-found。 */
  readCanvasDocument(sessionId: string, path: string): CanvasFileView {
    const root = this.canvasRoot();
    const { rel, abs } = resolveCanvasPath(root, path);
    const doc = foldCanvasDocuments(this.log.readSession(sessionId)).get(rel);
    if (!doc) {
      throw new CanvasError(
        "canvas-not-found",
        `canvas document not registered in this session: ${rel}`,
      );
    }
    const base = { path: rel, origin: doc.origin, updatedAt: doc.updatedAt };
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      return { ...base, exists: false, editable: false, size: 0, hash: null };
    }
    const stat = statSync(abs);
    if (stat.size > CANVAS_MAX_BYTES) {
      return { ...base, exists: true, editable: false, reason: "too-large", size: stat.size, hash: null };
    }
    const bytes = readFileSync(abs);
    if (!isCanvasText(bytes)) {
      return { ...base, exists: true, editable: false, reason: "binary", size: stat.size, hash: null };
    }
    return {
      ...base,
      exists: true,
      editable: true,
      size: stat.size,
      hash: canvasHash(bytes),
      content: bytes.toString("utf8"),
    };
  }

  /** 画布打开注册：既有文件注册进本会话（重复打开不重复落事件）。 */
  openCanvasDocument(
    sessionId: string,
    path: string,
    actor?: SessionEvent["actor"],
  ): CanvasFileView {
    const root = this.canvasRoot();
    const { rel, abs } = resolveCanvasPath(root, path);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      throw new CanvasError(
        "canvas-file-missing",
        `canvas open: no such file in the workspace: ${rel}`,
      );
    }
    if (!foldCanvasDocuments(this.log.readSession(sessionId)).has(rel)) {
      const disk = this.canvasDiskState(abs);
      this.log.append(sessionId, EventTypes.CanvasOpened, { path: rel, hash: disk.hash }, actor);
    }
    return this.readCanvasDocument(sessionId, rel);
  }

  /**
   * 画布人工保存（设计 §三）：CAS 校验→写盘→快照→loop/checkpoint
   * →canvas/edited 的落盘序钉死；冲突绝不写盘，快照失败响亮降级。
   */
  async saveCanvasDocument(
    sessionId: string,
    path: string,
    content: string,
    baseHash: string | null,
    actor?: SessionEvent["actor"],
  ): Promise<CanvasSaveResult> {
    const root = this.canvasRoot();
    const { rel, abs } = resolveCanvasPath(root, path);
    if (!foldCanvasDocuments(this.log.readSession(sessionId)).has(rel)) {
      throw new CanvasError(
        "canvas-not-found",
        `canvas document not registered in this session: ${rel}`,
      );
    }
    const bytes = bufferFrom(content, "utf8");
    if (bytes.length > CANVAS_MAX_BYTES) {
      throw new CanvasError(
        "canvas-too-large",
        `canvas content exceeds ${CANVAS_MAX_BYTES} bytes`,
      );
    }
    if (!isCanvasText(bytes)) {
      throw new CanvasError("canvas-not-editable", "canvas content is not valid UTF-8 text");
    }
    const disk = this.canvasDiskState(abs);
    if (disk.exists) {
      const oversize = statSync(abs).size > CANVAS_MAX_BYTES;
      const binary = !oversize && !isCanvasText(readFileSync(abs));
      if (oversize || binary) {
        const error = new CanvasError(
          "canvas-not-editable",
          `canvas document is not editable: ${rel}`,
        );
        try {
          error.current = this.readCanvasDocument(sessionId, rel);
        } catch {
          // 附现行读面失败不掩盖不可编本身。
        }
        throw error;
      }
    }
    if (disk.hash !== baseHash) {
      const error = new CanvasError(
        "canvas-conflict",
        `canvas save conflict: ${rel} changed on disk since the editor loaded it`,
      );
      try {
        error.current = this.readCanvasDocument(sessionId, rel);
      } catch {
        // 附现行读面失败不掩盖冲突本身。
      }
      throw error;
    }
    const newHash = canvasHash(bytes);
    if (disk.exists && disk.hash === newHash) {
      return { path: rel, hash: newHash, checkpointId: null, unchanged: true };
    }
    const prevHash = disk.exists ? disk.hash : null;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
    let checkpointId: string | null = null;
    let checkpointError: string | undefined;
    if (this.checkpoints) {
      try {
        const events = this.log.readSession(sessionId);
        const last = events[events.length - 1];
        const record = await this.checkpoints.snapshot({
          eventSeq: last?.seq ?? 0,
          sessionSeq: last?.sessionSeq ?? 0,
          sessionId,
        });
        this.log.append(
          sessionId,
          EventTypes.LoopCheckpoint,
          {
            checkpointId: record.id,
            commit: record.commit,
            eventSeq: record.eventSeq,
            sessionSeq: record.sessionSeq,
            fileCount: record.fileCount,
            origin: "canvas",
          },
          actor,
        );
        // 记录落账后才认这个点（双模型复核采纳）：append 失败走
        // 下方降级（checkpointId 保持 null＋checkpointFailed），
        // canvas/edited 永远不指向一个注册表里不存在的检查点。
        checkpointId = record.id;
      } catch (error) {
        checkpointError = errorMessage(error);
      }
    }
    this.log.append(
      sessionId,
      EventTypes.CanvasEdited,
      {
        path: rel,
        hash: newHash,
        prevHash,
        checkpointId,
        ...(checkpointError ? { checkpointFailed: true } : {}),
      },
      actor,
    );
    return {
      path: rel,
      hash: newHash,
      checkpointId,
      ...(checkpointError ? { checkpointError } : {}),
    };
  }

  // —— 内部 ——

  /**
   * 结转注记派生（TG 稳定性修复批，2026-11-23）：读本会话最近一条
   * loop/finished——它置了 run 级 carriedOver 且清单里确有 done 条
   * 目时，把「已完成（勿重做）＋未竟动作」渲染成注记文本；其余
   * 情形（无前任 run、前任成功、前任失败但无已办、清单缺席）回
   * 空串＝不注记。纯派生无存储：同一事件日志必得同一注记。注记
   * 只陈述清单事实（工具名与计数），产物路径清单里没有、不编造
   * ——只提示模型先查工作区再动手重建。
   */
  private carryOverNote(sessionId: string): string {
    const events = this.log.readSession(sessionId);
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]!;
      if (event.type !== EventTypes.LoopFinished) continue;
      const data = event.data as {
        carriedOver?: boolean;
        checklist?: RunChecklist;
      };
      if (data.carriedOver !== true || !data.checklist) return "";
      const doneItems = data.checklist.done.items.filter((item) => item.state === "done");
      if (doneItems.length === 0) return "";
      const counts = new Map<string, number>();
      for (const item of doneItems) counts.set(item.tool, (counts.get(item.tool) ?? 0) + 1);
      const doneText = [...counts.entries()]
        .map(([tool, n]) => (n > 1 ? `${tool} ×${n}` : tool))
        .join(", ");
      const pendingTools = uniqueValues(data.checklist.toSend.items.map((item) => item.tool));
      return (
        "\n\n[Carried over from the previous run in this session — it failed after completing part of the work. " +
        `Already completed, do not redo: ${doneText}. ` +
        (pendingTools.length > 0
          ? `Started but not finished: ${pendingTools.join(", ")}. `
          : "") +
        "Anything it produced is in the workspace — look before recreating.]"
      );
    }
    return "";
  }

  /**
   * 首条 user 消息组装（T-29 B7）：图片引用按 imageInputMode 变换——
   * vision-first/both 先经转述口把图转成文本（vision-first 摘掉
   * 引用、both 保留），转述缺席/失败一律降级 inline 直发；全部
   * 处置落 loop/image-input 事件（模型实际看到了什么必须可查）。
   */
  private async buildUserMessage(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    options: LoopRunOptions,
    speakDirective = false,
  ): Promise<UnifiedMessage> {
    const refs = options.imageRefs?.length ? [...options.imageRefs] : undefined;
    // 省着干注记（第二波批二）：附在任务正文尾（各形态分支共用
    // taskText，保证有图/无图口径一致）。计划模式注记（T-216）
    // 同落点同纪律：两者同现时都附（frugal 在前、plan 在后）。
    let taskText = options.task;
    if (options.budget?.frugal === true) {
      taskText += this.promptText("frugal-note", "main") ?? FRUGAL_NOTE;
    }
    if (options.planOnly === true) {
      taskText += this.promptText("plan-only-note", "main") ?? PLAN_ONLY_NOTE;
    }
    // 朗读定向注记（T-226）：命中朗读意图的 run 由 run() 传入，
    // 判定基于任务原文（options.task 可能已被计划/结转注记改写，
    // 不在此重判）。
    if (speakDirective) {
      taskText += SPEAK_DIRECTIVE_NOTE;
    }
    if (!refs) return { role: "user", content: taskText };
    // 视觉路由（视觉路由批，2026-11-21）：run 未显式给 mode 且策略
    // 口已注入时，先问策略——决策 mode 覆盖缺省 inline，决策全文落
    // loop/vision-route；策略回 undefined（无档案等）维持缺省、不落
    // 事件。run 显式 mode 恒优先（不问策略），策略口在场时落精简
    // 事件（explicit-run-option），使生产装配下「带图 run 必有决策
    // 账」恒成立。策略口抛错在此一并吞掉回缺省（与装配侧同一
    // fail-open 纪律：旧行为是已上线基线，事件缺失可被巡检发现）。
    let mode: ImageInputMode = options.imageInputMode ?? "inline";
    let routeDecided = false;
    if (this.visionRouteResolver) {
      if (options.imageInputMode) {
        this.log.append(
          sessionId,
          EventTypes.LoopVisionRoute,
          { effectiveMode: mode, reason: "explicit-run-option", modelKey: this.modelKey },
          actor,
        );
      } else {
        let resolution: ReturnType<NonNullable<AgentLoopOptions["visionRouteResolver"]>>;
        try {
          resolution = this.visionRouteResolver({
            actor,
            modelKey: this.modelKey,
            sessionId,
          });
        } catch {
          resolution = undefined; // 策略是增强面：故障回旧行为，不挡回合
        }
        if (resolution) {
          mode = resolution.mode;
          routeDecided = true;
          this.log.append(
            sessionId,
            EventTypes.LoopVisionRoute,
            {
              profileMode: resolution.profileMode,
              effectiveMode: resolution.mode,
              reason: resolution.reason,
              capability: resolution.capability,
              capabilityRaw: resolution.capabilityRaw,
              bridgeReady: resolution.bridgeReady,
              modelKey: this.modelKey,
            },
            actor,
          );
        }
      }
    }
    const logOutcome = (outcome: string): void => {
      this.log.append(
        sessionId,
        EventTypes.LoopImageInput,
        { mode, outcome, refCount: refs.length },
        actor,
      );
    };
    if (mode === "vision-first" || mode === "both") {
      let described: string | undefined;
      if (this.imageDescriber) {
        try {
          described = await this.imageDescriber({
            sessionId,
            ...(actor ? { actor } : {}),
            refs,
          });
        } catch {
          described = undefined; // 转述是增强面：失败降级，不挡回合
        }
      }
      if (described) {
        const note = `\n\n[Image content — transcribed before this turn by the vision/OCR slot]\n${described}`;
        logOutcome(mode === "vision-first" ? "described" : "described+inline");
        return mode === "vision-first"
          ? { role: "user", content: taskText + note }
          : { role: "user", content: taskText + note, imageRefs: refs, imageInputMode: "both" };
      }
      logOutcome("degraded-inline");
      return { role: "user", content: taskText, imageRefs: refs, imageInputMode: "inline" };
    }
    logOutcome(mode === "mention-only" ? "mention-only" : "inline");
    return {
      role: "user",
      content: taskText,
      imageRefs: refs,
      // 策略决策出的非 inline 模式（如盲模型回落 mention-only）必须
      // 随消息落形，适配器/重放才按生效模式处置；决策 inline 与缺省
      // 同形、不多写键（与未接线时逐字一致）。
      ...(options.imageInputMode || (routeDecided && mode !== "inline")
        ? { imageInputMode: mode }
        : {}),
    };
  }

  /** 会话槽位表（懒建；空表不渲染、不注入，组装行为与试点前一致）。 */
  /**
   * 指代候选组装（T-84 批四十四）：最近性序——接入层本轮透传
   * （附件等）最先，其次历史中最近的工具产出（新→旧，最多 6），
   * 上一轮任务殿后（它涵盖上一整轮、粒度最粗）。总上限 10。
   * 纯读组装、无副作用；无任何来源时为空集（意图层据此跳过
   * 指代消解，提示词与未接线时一致）。
   */
  private intentReferenceCandidates(
    sessionId: string,
    state: LoopState,
    extra?: ReferenceCandidate[],
  ): ReferenceCandidate[] {
    const out: ReferenceCandidate[] = [];
    if (extra) out.push(...extra.slice(0, 4));
    const nameByCallId = new Map<string, string>();
    for (const message of state.history) {
      if (message.role === "assistant" && message.toolCalls) {
        for (const call of message.toolCalls) nameByCallId.set(call.id, call.name);
      }
    }
    let toolCount = 0;
    for (let i = state.history.length - 1; i >= 0 && toolCount < 6; i--) {
      const message = state.history[i]!;
      if (message.role !== "tool") continue;
      const name = (message.toolCallId && nameByCallId.get(message.toolCallId)) || "tool";
      const snippet = collapseWhitespace(message.content) /* D192 */.trim().slice(0, 80);
      out.push({
        id: `ref:tool:${message.toolCallId ?? `h${i}`}`,
        kind: "tool-output",
        label: snippet ? `${name} → ${snippet}` : name,
      });
      toolCount++;
    }
    const previous = this.lastUnderstandings.get(sessionId);
    if (previous) {
      out.push({ id: "ref:prev-task", kind: "previous-task", label: previous.task.intent });
    }
    return out.slice(0, 10);
  }

  private slotTableFor(sessionId: string): SlotTable {
    let table = this.slotTables.get(sessionId);
    if (!table) {
      table = new SlotTable();
      this.slotTables.set(sessionId, table);
    }
    return table;
  }

  /**
   * 槽位写入入账（C-24 试点）：一次来源调用的全部逐条结果（含被拒）
   * 合成一条 loop/slot-updated 事件——槽位是权威副本，写入与拒绝都
   * 必须可审计；无写入不落账（不给日志添噪音）。
   */
  private recordSlotWrites(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    source: "intent" | "file-tool",
    results: SlotWriteResult[],
  ): void {
    if (!results.length) return;
    this.log.append(
      sessionId,
      EventTypes.LoopSlotUpdated,
      {
        source,
        writes: results.map((r) => ({
          group: r.group,
          key: r.key,
          applied: r.applied,
          version: r.version,
          ...(r.reason ? { reason: r.reason } : {}),
          ...(r.currentVersion !== undefined ? { currentVersion: r.currentVersion } : {}),
        })),
      },
      actor,
    );
  }

  private pushMessage(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    message: UnifiedMessage,
  ): SessionEvent {
    state.history.push(message);
    return this.log.append(
      sessionId,
      EventTypes.LoopMessage,
      {
        role: message.role,
        content: message.content,
        ...(message.reasoningContent ? { reasoningContent: message.reasoningContent } : {}),
        ...(message.reasoningSource ? { reasoningSource: message.reasoningSource } : {}),
        ...(message.thinkFolded ? { thinkFolded: true } : {}),
        ...(message.thinkingBlocks ? { thinkingBlocks: message.thinkingBlocks } : {}),
        ...(message.toolCalls ? { toolCalls: message.toolCalls } : {}),
        ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
        ...(message.isError ? { isError: true } : {}),
        ...(message.contentBlocks ? { contentBlocks: message.contentBlocks } : {}),
        ...(message.imageRefs ? { imageRefs: message.imageRefs } : {}),
        ...(message.imageInputMode ? { imageInputMode: message.imageInputMode } : {}),
      },
      actor,
    );
  }

  /**
   * 工具检索元工具的合成执行（TTFT 批 C）：names 精确名优先、query
   * 关键词（空白切分，任一词命中 name+description 子串、大小写不
   * 敏感）次之，合计上限 TOOL_SEARCH_MAX_LOADS；命中者从 deferred
   * 移入 active（调用方下一步起按新 active 集组装）。结果文本＝命
   * 中工具完整 def 的 JSON 列表；未命中/不存在的名字逐个明说；零
   * 命中回 ok＋明说无匹配（不报错——模型可换词重试）。每次调用落
   * 一条 loop/tool-search 账（query/names/命中名/未命中名）。
   */
  private runToolSearch(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    call: { id: string; name: string; arguments: Record<string, unknown> },
    activeToolDefs: UnifiedToolDef[],
    deferredToolDefs: UnifiedToolDef[],
    maxLoads: number = TOOL_SEARCH_MAX_LOADS,
  ): import("../../tools/types.js").ToolOutcome {
    const rawNames = call.arguments.names;
    const names: string[] = Array.isArray(rawNames)
      ? rawNames.filter((item): item is string => isNonEmptyString(item)) /* D177 */
      : [];
    const query =
      typeof call.arguments.query === "string" && call.arguments.query.trim()
        ? call.arguments.query.trim()
        : undefined;
    const activeNames = new Set(activeToolDefs.map((def) => def.name));
    const hits: UnifiedToolDef[] = [];
    const hitNames = new Set<string>();
    const notFound: string[] = [];
    const alreadyLoaded: string[] = [];
    const load = (def: UnifiedToolDef): void => {
      hits.push(def);
      hitNames.add(def.name);
    };
    // 精确名优先（按请求序）。
    for (const name of names) {
      if (hits.length >= maxLoads) break;
      if (hitNames.has(name)) continue;
      const deferredHit = deferredToolDefs.find(
        (def) => def.name === name || def.name.endsWith(`.${name}`),
      );
      if (deferredHit) load(deferredHit);
      else if (
        activeNames.has(name) ||
        activeToolDefs.some((def) => def.name.endsWith(`.${name}`))
      )
        alreadyLoaded.push(name);
      else notFound.push(name);
    }
    // 关键词次之（2026-12-14 排名修）：名字命中权重远高于描述
    // 命中、多词命中叠加，按分降序（同分保持 deferred 原序）。
    // 旧口径按原序取前 8：query="browser navigate open web" 时
    // web/open 先命中 shell_exec 等无关工具填满上限，browser_*
    // 排在后面永远加载不到，模型误判「本轮没有浏览器工具」。
    if (query && hits.length < maxLoads) {
      const terms = query
        .toLowerCase()
        .split(/[\s_.-]+/)
        .filter(Boolean);
      const scored = deferredToolDefs
        .map((def, index) => {
          const name = def.name.toLowerCase();
          const description = (def.description ?? "").toLowerCase();
          let score = 0;
          for (const term of terms) {
            /* loop299: 泛词（calc/计算/工具…）不加分——旧口径
               query="calc" 按名字段 +40 把 deferred 原序前 8
               个同族 calc 全加载，弱模型在 8 个错工具里猜。 */
            if (isGenericCalcSearchTerm299(term)) continue;
            if (name === term) score += 100;
            else if (name.split(/[_.-]+/).includes(term)) score += 40;
            else if (name.includes(term)) score += 20;
            if (description.includes(term)) score += 2;
          }
          /* loop299: query 带活动/领域名时路由命中的 calc
             压倒弱命中排第一（游泳计算→swimming_calc）。 */
          score += calcSearchBoost299(query, def.name);
          return { def, index, score };
        })
        .filter((entry) => entry.score > 0 && !hitNames.has(entry.def.name))
        .sort((a, b) => b.score - a.score || a.index - b.index);
      for (const entry of scored) {
        if (hits.length >= maxLoads) break;
        load(entry.def);
      }
    }
    // 命中移入 active 集（从 deferred 摘除），下一步起生效。
    if (hits.length) {
      const loaded = sessionLoadedTools36(sessionId); /* loopcont36 会话已载集 */
      for (const hit of hits) {
        const index = deferredToolDefs.indexOf(hit);
        if (index >= 0) deferredToolDefs.splice(index, 1);
        activeToolDefs.push(hit);
        if (loaded.size < 64) loaded.add(hit.name);
      }
    }
    this.log.append(
      sessionId,
      LOOP_TOOL_SEARCH_EVENT,
      {
        ...(query !== undefined ? { query } : {}),
        ...(names.length ? { names } : {}),
        hits: hits.map((def) => def.name),
        ...(notFound.length ? { notFound } : {}),
        ...(alreadyLoaded.length ? { alreadyLoaded } : {}),
      },
      actor,
    );
    const lines: string[] = [];
    if (hits.length) {
      /* loopcont36 瘦身: 只回名字+一句话，定义随下一步 tools 数组
         到达，消双份 token。 */
      lines.push(
        `Loaded ${hits.length} tool(s); they are available from the next step of this run ` +
          `(full definitions arrive in the next step tool list):\n` +
          hits.map((d) => `- ${d.name}: ${collapseWhitespace(d.description ?? "") /* D192 */.slice(0, 120)}`).join("\n"),
      );
    } else {
      lines.push(
        "No deferred tools matched this search; nothing was loaded. " +
          "Try different keywords or exact tool names." +
          /* loop299: 泛词 calc 查询给人话下一步，不让模型换个
             泛词再猜一轮。 */
          (query && query.toLowerCase().split(/[\s_.-]+/).filter(Boolean)
              .every((t) => isGenericCalcSearchTerm299(t))
            ? " For a calculation, search by the activity or domain name instead" +
              " (for example 游泳计算 or swimming), not by the generic word calc."
            : ""),
      );
    }
    if (notFound.length) {
      lines.push(`Not found (no such tool in this run): ${notFound.join(", ")}`);
    }
    if (alreadyLoaded.length) {
      lines.push(`Already loaded: ${alreadyLoaded.join(", ")}`);
    }
    return {
      status: "ok",
      tool: call.name,
      callId: call.id,
      durationMs: 0,
      text: lines.join("\n"),
    };
  }

  /** 估算口径选项（U3）：tokenizer 类别随能力证据注入，缺席保守口径。 */
  private estimateOptions(): EstimateOptions {
    const tokenizerClass = this.executionEvidence?.tokenizerClass;
    return tokenizerClass ? { tokenizerClass: tokenizerClass as TokenizerClass } : {};
  }

  private accountCall(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    result: UnifiedResult,
    fingerprint: string,
  ): void {
    const normalized = normalizeUsage(this.vendor, result.rawUsage, result.usageDialect);
    // 估算锚定校准（T-230 U3）：真实 input usage 与本步组装估算的
    // 比值 EMA 更新乘子，压缩判定按校准后估算走。served 模型变化
    // 先重置（偏差是模型族属性，旧乘子不许带到新模型）；样本太小
    // （估算或真实 <1000）不更新，防噪声。钳制 [0.6, 2] 防单步
    // 异常 usage 把乘子带飞。
    if (result.servedModelKey && result.servedModelKey !== state.lastServedModelKey) {
      if (state.lastServedModelKey !== undefined) state.estimateScale = 1;
      state.lastServedModelKey = result.servedModelKey;
    }
    // failover 小窗口收紧（U3 双家复核采纳）：served 明示窗口派生
    // 阈值只收紧不放宽；显式配置阈值不动。
    if (
      result.servedContextWindowTokens !== undefined &&
      this.condenser &&
      !this.condenserThresholdExplicit
    ) {
      const tightened = deriveMaxHistoryTokens(result.servedContextWindowTokens);
      this.condenser.tightenMaxHistoryTokens(tightened);
      // limits1: run 阈值同收紧（failover 到小窗口不许喂爆它）；
      // 只收紧不放宽，与装配阈值同纪律。
      if (state.runThreshold !== undefined && tightened < state.runThreshold) {
        state.runThreshold = tightened;
      }
    }
    const promptEstimate = state.lastPromptEstimate;
    if (
      promptEstimate !== undefined &&
      promptEstimate >= 1000 &&
      normalized.inputTokens >= 1000
    ) {
      const ratio = normalized.inputTokens / promptEstimate;
      const prev = state.estimateScale ?? 1;
      state.estimateScale = clampRange(0.6, 2, prev * 0.5 + ratio * 0.5);
    }
    delete state.lastPromptEstimate;
    state.totals.modelCalls++;
    state.totals.inputTokens += normalized.inputTokens;
    state.totals.outputTokens += normalized.outputTokens;
    state.totals.cachedInputTokens += normalized.cachedInputTokens;
    state.totals.cacheWriteInputTokens += normalized.cacheWriteInputTokens;
    state.totals.costUsd += costUsd(this.priceBook, this.modelKey, normalized);
    const observation = this.cacheObserver.record(normalized, rateFor(this.priceBook, this.modelKey));
    if (observation?.alert) {
      this.log.append(
        sessionId,
        EventTypes.LoopCacheAlert,
        {
          fingerprint,
          hitRate: observation.hitRate,
          dropFromPrevious: observation.dropFromPrevious,
          windowCalls: observation.calls,
        },
        actor,
      );
    }
  }

  /** 法官调用的计量：法官经引擎出网（EngineStallJudge 留 lastResult 时据实入账）。 */
  private accountJudgeCall(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    fingerprint: string,
  ): void {
    state.totals.modelCalls++;
    const lastResult = (this.judge as { lastResult?: UnifiedResult } | null)?.lastResult;
    if (lastResult) {
      const usage = normalizeUsage(this.vendor, lastResult.rawUsage, lastResult.usageDialect);
      state.totals.inputTokens += usage.inputTokens;
      state.totals.outputTokens += usage.outputTokens;
      state.totals.cachedInputTokens += usage.cachedInputTokens;
      state.totals.cacheWriteInputTokens += usage.cacheWriteInputTokens;
      state.totals.costUsd += costUsd(this.priceBook, this.modelKey, usage);
      const observation = this.cacheObserver.record(usage, rateFor(this.priceBook, this.modelKey));
      if (observation?.alert) {
        this.log.append(sessionId, EventTypes.LoopCacheAlert, {
          fingerprint,
          hitRate: observation.hitRate,
          dropFromPrevious: observation.dropFromPrevious,
          windowCalls: observation.calls,
          via: "judge",
        }, actor);
      }
    }
  }

  private preCallCapCheck(
    state: LoopState,
    sessionId: string,
  ): { cap: LoopCapKind; summary: string } | null {
    if (state.totals.modelCalls >= this.limits.maxModelCalls) {
      return {
        cap: "calls",
        summary: `Run stopped: model-call cap reached (${this.limits.maxModelCalls} calls)`,
      };
    }
    if (this.limits.maxCostUsd !== Number.POSITIVE_INFINITY) {
      const estimatedTokens =
        Math.round(
          estimateMessagesTokens(state.history, this.estimateOptions()) *
            (state.estimateScale ?? 1),
        ) + 512;
      const rate = rateFor(this.priceBook, this.modelKey);
      const estimatedCost =
        (estimatedTokens * Math.max(rate.inputPer1M, rate.outputPer1M)) / 1_000_000;
      if (state.totals.costUsd + estimatedCost > this.limits.maxCostUsd) {
        return {
          cap: "money",
          summary: `Run stopped: money cap reached (spent $${state.totals.costUsd.toFixed(4)} of $${this.limits.maxCostUsd} cap; session ${sessionId})`,
        };
      }
    }
    return null;
  }

  /** 预算熔断判定（第二波批二）：有预留且实耗已达预留 → 该掐。 */
  private budgetBreakDue(
    state: LoopState,
    plan: { reserved?: { reservedUsd: number } } | undefined,
  ): boolean {
    return plan?.reserved !== undefined && state.totals.costUsd >= plan.reserved.reservedUsd;
  }

  /**
   * 预算熔断收口（第二波批二）：落 loop/budget-break 后以 failed
   * ＋budget-circuit-break 收尾——失败终态＋原因码，永不落
   * paused、不给 resume（恢复＝带更高预留发新 run）。精度＝边
   * 界粒度：在飞调用跑完入账后掐下一次，实耗可越预留一个在飞
   * 调用的量（docs §15 明示）。
   */
  private budgetBreakStop(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    finish: (partial: Omit<LoopRunResult, "sessionId" | "steps" | "usage" | "checkpointIds">) => LoopRunResult,
    plan: {
      estimate: CostEstimate;
      reserved?: { reservedUsd: number; source: BudgetReserveSource };
    },
    boundary: "model-call" | "tool-call",
  ): LoopRunResult {
    const reservedUsd = plan.reserved!.reservedUsd;
    const spentUsd = state.totals.costUsd;
    const summary =
      `Run stopped: budget circuit break — spent $${spentUsd.toFixed(4)} reached the reserved ` +
      `$${reservedUsd.toFixed(4)} (estimate $${plan.estimate.expectedUsd.toFixed(4)}); the run ended ` +
      "instead of spending past the reservation. Resubmit with a higher reservation to continue.";
    this.log.append(
      sessionId,
      EventTypes.LoopBudgetBreak,
      {
        boundary,
        step: state.steps,
        spentUsd,
        reservedUsd,
        expectedUsd: plan.estimate.expectedUsd,
        summary,
      },
      actor,
    );
    return finish({ status: "failed", reasonCode: "budget-circuit-break", summary });
  }

  /**
   * 计划偏差收口（第二波批三）：落 loop/plan-deviation 后以
   * failed＋plan-deviation 收尾——响亮中止，永不落 paused、不给
   * 续跑（重跑＝重新提卡或换卡批准）。单向不变量：plan-deviation
   * 只由计划游标产生；计划 run 里的真故障（引擎/工具异常）仍落
   * 泛 failed，不许为了整齐篡改成因。
   */
  /**
   * 范围闸（T-84 第二波批五，W2-05）：分发前对单个调用判定——直过
   * 回 undefined；拦下回合成 denied 结局（不分发）。判定序：read 直
   * 过（读隔离归 W2-20）→覆盖直过→同 (unit, tool) 已拒短路→无审批
   * 者 fail-closed→审批面问（allow 入授予集、allow-edited 按改后参
   * 数重算单位入授予集并改写本次调用参数、deny/抛错按拒处理）。
   * 范围同意≠风险同意：放行后管线自身的风险审批照常。
   */
  private async checkScopeGate(
    sessionId: string,
    actor: LoopRunOptions["actor"],
    call: { id: string; name: string; arguments: Record<string, unknown> },
    behaviorState: BehaviorRunState,
  ): Promise<import("../../tools/types.js").ToolOutcome | undefined> {
    const def = this.tools.registry.get(call.name)?.def;
    if (def && def.riskClass === "read") return undefined;
    const unit = scopeUnitOf(call.name, call.arguments);
    if (scopeCovers(behaviorState.anchors, behaviorState.granted, unit)) return undefined;
    const deniedOutcome = (note: string): import("../../tools/types.js").ToolOutcome => ({
      status: "denied",
      tool: call.name,
      callId: call.id,
      code: "scope-denied",
      durationMs: 0,
      text:
        `Tool call denied (scope-denied): ${call.name} would act on ${unit}, which is outside ` +
        `this run's declared scope, and the expansion was not approved (${note}). ` +
        "Stay within the requested scope, or ask the owner to approve the expansion.",
    });
    const denyKey = `${call.name}\n${unit}`;
    if (behaviorState.deniedKeys.has(denyKey)) {
      this.log.append(
        sessionId,
        EventTypes.LoopScopeDenied,
        { unit, tool: call.name, reason: "repeat-after-deny" },
        actor,
      );
      return deniedOutcome("already denied once in this run");
    }
    if (!this.loopApprover) {
      behaviorState.deniedKeys.add(denyKey);
      this.log.append(
        sessionId,
        EventTypes.LoopScopeDenied,
        { unit, tool: call.name, reason: "no-approver" },
        actor,
      );
      return deniedOutcome("no approval surface is configured");
    }
    const argsDigest = sliceZeroSixteen(
      createHash("sha256").update(stableStringify(call.arguments)).digest("hex"),
      0,
      16,
    );
    const effect = def?.effectOf?.(call.arguments);
    let decision: Awaited<ReturnType<LoopApprover["decide"]>>;
    try {
      decision = await this.loopApprover.decide({
        callId: scopeCallId(call.name, call.arguments),
        tool: call.name,
        source: def?.source ?? "builtin",
        args: call.arguments,
        argsDigest,
        summary:
          `Scope expansion: ${call.name} wants to act on ${unit}, ` +
          "which is outside this run's declared scope",
        sessionId,
        ...(actor ? { actor } : {}),
        ...(effect ? { effect } : {}),
        scopeUnit: unit,
      });
    } catch {
      behaviorState.deniedKeys.add(denyKey);
      this.log.append(
        sessionId,
        EventTypes.LoopScopeDenied,
        { unit, tool: call.name, reason: "approver-error" },
        actor,
      );
      return deniedOutcome("the approval surface failed to answer");
    }
    if (decision.decision === "deny") {
      behaviorState.deniedKeys.add(denyKey);
      this.log.append(
        sessionId,
        EventTypes.LoopScopeDenied,
        {
          unit,
          tool: call.name,
          reason: "denied",
          ...(decision.reason ? { note: decision.reason } : {}),
        },
        actor,
      );
      // 到点自解不许伪装成主人亲手拒绝（2026-11-28 口径同款诚实）。
      return deniedOutcome(
        decision.timeoutRejected
          ? "the approval window expired with no decision, so the expansion was denied as timed out"
          : "the owner declined the expansion",
      );
    }
    // allow / allow-edited：edited 时按改后参数重算单位授予并改写
    // 本次调用（与管线 allow-edited 执行改后参数同一先例）。
    let grantedUnit = unit;
    if (decision.decision === "allow-edited") {
      call.arguments = decision.editedArgs;
      grantedUnit = scopeUnitOf(call.name, decision.editedArgs);
    }
    behaviorState.granted.add(grantedUnit);
    this.log.append(
      sessionId,
      EventTypes.LoopScopeGranted,
      {
        unit: grantedUnit,
        tool: call.name,
        ...(decision.approver ? { approver: decision.approver } : {}),
      },
      actor,
    );
    return undefined;
  }

  private planDeviationStop(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    finish: (
      partial: Omit<LoopRunResult, "sessionId" | "steps" | "usage" | "checkpointIds">,
    ) => LoopRunResult,
    planState: {
      snapshot: ApprovedPlanSnapshot;
      cursor: number;
      consumed: number;
      offscriptReads: number;
      deviation?: PlanDeviation;
    },
    deviation: PlanDeviation,
  ): LoopRunResult {
    planState.deviation = deviation;
    const planId = planState.snapshot.planId;
    const summary =
      deviation.kind === "unexpected-call"
        ? `Run stopped: plan deviation — the model attempted tool "${deviation.tool}" which is not ` +
          `the next step on approved plan ${planId}${deviation.stepId ? ` (expected step ${deviation.stepId})` : ""}; ` +
          "the call was not executed and the run ended instead of improvising beyond the approved plan. Re-plan or re-approve to proceed."
        : deviation.kind === "step-denied"
          ? `Run stopped: plan deviation — approved step ${deviation.stepId} (${deviation.tool}) was denied` +
            `${deviation.code ? ` (${deviation.code})` : ""} and the plan cannot be carried out as approved; ` +
            "the run ended instead of working around the denial."
          : `Run stopped: plan deviation — the model tried to finish with approved step ${deviation.stepId} ` +
            `(${deviation.tool}) still unexecuted; a partially executed plan is not reported as completed.`;
    this.log.append(
      sessionId,
      EventTypes.LoopPlanDeviation,
      {
        planId,
        kind: deviation.kind,
        ...(deviation.stepId ? { stepId: deviation.stepId } : {}),
        ...(deviation.tool ? { tool: deviation.tool } : {}),
        ...(deviation.code ? { code: deviation.code } : {}),
        step: state.steps,
        summary,
      },
      actor,
    );
    return finish({ status: "failed", reasonCode: "plan-deviation", summary });
  }

  private capStop(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    finish: (partial: Omit<LoopRunResult, "sessionId" | "steps" | "usage" | "checkpointIds">) => LoopRunResult,
    cap: LoopCapKind,
    summary: string,
  ): LoopRunResult {
    this.log.append(
      sessionId,
      EventTypes.LoopCap,
      {
        cap,
        summary,
        steps: state.steps,
        usage: { ...state.totals },
        limits: {
          maxCostUsd: this.limits.maxCostUsd,
          maxModelCalls: this.limits.maxModelCalls,
          maxDurationMs: this.limits.maxDurationMs,
          maxSteps: state.runMaxSteps ?? this.limits.maxSteps,
        },
      },
      actor,
    );
    return finish({ status: "capped", cap, summary });
  }

  private async maybeCondense(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    force: boolean,
    fingerprint: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (!this.condenser) return false;
    // limits1: 用户关自动压缩则阈值路径不压（force＝stall 干预，
    // 防打转安全面，不受开关限）。
    if (!force && state.runCondenserEnabled === false) return false;
    const condenser = force
      ? new Condenser({
          maxHistoryTokens: 0,
          headKeep: 2,
          tailKeep: 6,
          ...(this.estimateOptions().tokenizerClass
            ? { tokenizerClass: this.estimateOptions().tokenizerClass }
            : {}),
        })
      : state.runThreshold !== undefined
        ? new Condenser({
            maxHistoryTokens: state.runThreshold,
            ...(this.estimateOptions().tokenizerClass
              ? { tokenizerClass: this.estimateOptions().tokenizerClass }
              : {}),
          })
        : this.condenser;
    // 锚定校准（U3）：判定按校准后估算，force 路径阈值 0 不受影响。
    const cut = condenser.plan(state.history, state.estimateScale ?? 1);
    if (!cut) return false;
    const dropped = state.history.slice(cut.droppedFrom, cut.droppedTo);
    const lines = dropped.map((message) => renderTranscriptForSummary([message]));
    // limits1 分块摘要：阈值去封顶后被压转录可达数十万 token，
    // 整段喂回摘要调用会先爆窗口。按 ~90k 字符分块串行摘要、
    // 部分摘要层级合并（每组 ≤6），任何一块失败整次压缩放弃
    // （历史原样保留，下一轮再试）——不静默丢中段。
    const summarizeChunk = async (content: string): Promise<string> => {
      const r = await this.engine.complete({
        sessionId,
        messages: [
          { role: "system", content: SUMMARY_INSTRUCTION },
          { role: "user", content },
        ],
        maxOutputTokens: 4096,
        // loopcont29: 压缩摘要同样吃 run 取消信号，不在停止后继续烧。
        ...(signal ? { signal } : {}),
      });
      this.accountCall(state, sessionId, actor, r, fingerprint);
      return r.text;
    };
    const CHUNK_CHARS = 90_000;
    const chunks: string[] = [];
    let cur = "";
    for (const line of lines) {
      if (line.length > CHUNK_CHARS) {
        if (cur) { chunks.push(cur); cur = ""; }
        for (let off = 0; off < line.length; off += CHUNK_CHARS) chunks.push(line.slice(off, off + CHUNK_CHARS));
        continue;
      }
      if (cur.length + line.length + 1 > CHUNK_CHARS && cur) { chunks.push(cur); cur = ""; }
      cur += (cur ? "\n" : "") + line;
    }
    if (cur) chunks.push(cur);
    // loopcont25: 摘要任一块抛错/回空，整次压缩放弃、历史原样
    // 保留、下一轮再试（与上方 limits1 注释的既定口径对齐——
    // 此前无 try/catch，摘要调用失败直接把整个 run 打成 failed；
    // 空摘要更会把中段永久压成空白占位，交接路径早已拦空、
    // 主路径漏拦）。已成功的块已 accountCall 入账，不重复记。
    let parts: string[] = [];
    try {
      for (let i = 0; i < chunks.length; i++) {
        const part = await summarizeChunk(chunks.length > 1
          ? `[Conversation part ${i + 1} of ${chunks.length} to summarize]\n${chunks[i]}`
          : chunks[i]!);
        if (!part.trim()) return false;
        parts.push(part);
      }
      while (parts.length > 1) {
        const merged: string[] = [];
        for (let i = 0; i < parts.length; i += 6) {
          const group = parts.slice(i, i + 6);
          const mergedPart = group.length === 1 ? group[0]! : await summarizeChunk(
            `[Partial summaries of one conversation, in order — merge into ONE summary, deduplicating]\n`
            + group.map((p, j) => `--- part ${i + j + 1} ---\n${p}`).join("\n\n"));
          if (!mergedPart.trim()) return false;
          merged.push(mergedPart);
        }
        parts = merged;
      }
    } catch {
      return false;
    }
    const summaryText = (parts[0] ?? "").trim();
    if (!summaryText) return false;
    const record = condenser.buildRecord(state.history, cut, summaryText);
    // loopcont25: 摘要不比原文小（模型复述/注水）时不落压缩——
    // 丢细节零收益，还会每步重复触发压缩烧调用。历史原样保留，
    // 阈值判定下轮仍在，待中段长大后摘要自然占优再压。
    if (record.tokensAfter >= record.tokensBefore) return false;
    state.history = applyCondensation(state.history, record);
    state.condensedPending = true;
    this.log.append(sessionId, EventTypes.LoopCondensed, { ...record }, actor);
    return true;
  }

  private async handleStall(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
    finish: (partial: Omit<LoopRunResult, "sessionId" | "steps" | "usage" | "checkpointIds">) => LoopRunResult,
    verdict: StallVerdict,
    fingerprint: string,
  ): Promise<LoopRunResult | null> {
    const firstOffense = state.interventions === 0;
    this.log.append(
      sessionId,
      EventTypes.LoopStall,
      {
        layer: verdict.layer,
        reason: verdict.reason,
        action: firstOffense ? "intervene" : "circuit-break",
        step: state.steps,
      },
      actor,
    );
    if (!firstOffense) {
      return finish({
        status: "stalled",
        summary: `Run stalled (${verdict.layer} layer): ${verdict.reason}. Stopped for human disposition instead of spinning further.`,
        disposition: "pending-human",
      });
    }
    state.interventions++;
    this.ruleDetector.reset();
    state.trace = [];
    await this.maybeCondense(state, sessionId, actor, true, fingerprint);
    this.pushMessage(state, sessionId, actor, {
      role: "user",
      content: this.promptText("stall-guidance", "main") ?? STALL_GUIDANCE,
    });
    return null;
  }

  private async ensureCheckpoint(
    state: LoopState,
    sessionId: string,
    actor: LoopRunOptions["actor"],
  ): Promise<void> {
    if (!this.checkpoints) return;
    const fingerprint = this.checkpoints.fingerprintWorkspace();
    if (fingerprint === state.lastCheckpointFingerprint) return;
    const events = this.log.readSession(sessionId);
    const last = events[events.length - 1];
    const record: CheckpointRecord = await this.checkpoints.snapshot({
      eventSeq: last?.seq ?? 0,
      sessionSeq: last?.sessionSeq ?? 0,
      sessionId,
    });
    state.lastCheckpointFingerprint = record.fingerprint;
    state.checkpointIds.push(record.id);
    this.log.append(
      sessionId,
      EventTypes.LoopCheckpoint,
      {
        checkpointId: record.id,
        commit: record.commit,
        eventSeq: record.eventSeq,
        sessionSeq: record.sessionSeq,
        fileCount: record.fileCount,
      },
      actor,
    );
  }
}
