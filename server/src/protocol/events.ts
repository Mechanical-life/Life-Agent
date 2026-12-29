// AG-UI 对齐的线协议事件词汇（批 5）：词汇与语义借 AG-UI（MIT，台账
// #1；借设计＋词汇对齐，无代码移植），形状与校验自研并由契约层锁定。
// 纪律（定版 §2.3）：对齐语义、不冻结事件表——事件带协议版本号 `v`，
// 未知类型/不支持的版本一律**明确拒绝**（带机器码），绝不静默错乱。
// INTERRUPT_* 是本框架对 AG-UI「RUN_FINISHED 的 interrupt outcome＋
// 新 run 携 resume 回应」语义的适配转换：本框架的 run 是进程内挂起
// （审批者 Promise 未决），故中断以独立事件对在线协议上呈现，恢复经
// resume 通道回到同一 run——转换关系在 docs/protocol.md 写明。

import { isPositiveFinite, nonNegativeFiniteOrZero } from "../runtime/value-checks.js"; /* D164+D175 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { sliceZeroTwenty } from "../runtime/slice-zero-twenty.js"; /* D307 */

/** 协议版本（随每个事件下发；与事件内核 schema 版本相互独立）。 */
export const PROTOCOL_VERSION = 1;

export const ProtocolEventTypes = {
  RunStarted: "RUN_STARTED",
  RunFinished: "RUN_FINISHED",
  RunError: "RUN_ERROR",
  StepStarted: "STEP_STARTED",
  StepFinished: "STEP_FINISHED",
  TextMessageStart: "TEXT_MESSAGE_START",
  TextMessageContent: "TEXT_MESSAGE_CONTENT",
  TextMessageEnd: "TEXT_MESSAGE_END",
  ReasoningMessageStart: "REASONING_MESSAGE_START",
  ReasoningMessageContent: "REASONING_MESSAGE_CONTENT",
  ReasoningMessageEnd: "REASONING_MESSAGE_END",
  ToolCallStart: "TOOL_CALL_START",
  ToolCallArgs: "TOOL_CALL_ARGS",
  ToolCallEnd: "TOOL_CALL_END",
  // TOOL_CALL_RESULT 的字段契约（2026-11-23 回复呈现批）：
  // content＝工具结果正文的协议面镜像——**内部转录字段**（模型
  // 读到的原文，含写给模型的内部指引），保留供尚未迁移的消费方
  // 过渡，**不是展示字段**；用户面展示只许用 summary（一句人话
  // 结果）与 details（执行器声明的用户面结构化载荷，已剥离内部
  // 指引）。把 content 渲染上屏＝把内部原文漏给用户。
  ToolCallResult: "TOOL_CALL_RESULT",
  StateSnapshot: "STATE_SNAPSHOT",
  StateDelta: "STATE_DELTA",
  MessagesSnapshot: "MESSAGES_SNAPSHOT",
  InterruptOpened: "INTERRUPT_OPENED",
  InterruptResolved: "INTERRUPT_RESOLVED",
  Custom: "CUSTOM",
  // —— 批 6（浏览器卡与 viewer）追加：只增不改 ——
  /** 活动全量快照：首次出现，以及重连补发时。线形状（T-31 F3 对齐
   * AG-UI 1.0）：{ messageId, activityType, content }——messageId 即
   * 活动 id、content 为活动内容全量。 */
  ActivitySnapshot: "ACTIVITY_SNAPSHOT",
  /** 活动增量：RFC 6902 JSON Patch，字段名 `patch`，作用于活动
   * content 本体（路径不带包装前缀）。（T-31 F3 改正存量注释债：
   * 本事件自批 6 起实现就是 RFC 6902 diff，旧注释误称 RFC 7386
   * Merge Patch，与 bridge 实现对不上。） */
  ActivityDelta: "ACTIVITY_DELTA",
  // —— T-31 F5（随本地分派运行时同批，裁定 D2-1/设计 §6 咬合点 1）追加 ——
  /** 子 agent run 开始（分派任务进入执行）。归属键 subagentRunId
   * 的派生规则：本地分派＝DispatchOrder.id；远程 A2A＝"a2a:"＋对端
   * taskId（见 dispatch/runtime.ts 的派生函数）。 */
  SubagentStarted: "SUBAGENT_STARTED",
  /** 子 agent run 正常终局（completed/rejected/canceled 三态；
   * failed 不走本事件、走 SubagentError）。 */
  SubagentFinished: "SUBAGENT_FINISHED",
  /** 子 agent run 出错终局（failed；带人话 error）。每个子 run
   * 恰有一个终局事件：FINISHED 与 ERROR 二选一。 */
  SubagentError: "SUBAGENT_ERROR",
} as const;

export type ProtocolEventType =
  (typeof ProtocolEventTypes)[keyof typeof ProtocolEventTypes];

const KNOWN_TYPES = new Set<string>(objectValues(ProtocolEventTypes));

/** 协议事件信封（BaseEvent 对齐：type＋timestamp，外加本框架的 v/seq）。 */
export interface ProtocolEvent {
  v: number;
  /** 协议序号：单会话内自 1 起单调递增（断线重放的对齐锚，见自补件 ①）。 */
  seq: number;
  sessionId: string;
  /** 本次 run 的标识（run 谱系归因；无 run 上下文的事件可缺省）。 */
  runId?: string;
  /** 子 agent 归因（定版 §2.3 预留字段；T-31 F5 起分派运行时已
   * 落地，派生规则见 SubagentStarted 注释）。 */
  subagentRunId?: string;
  timestamp: number;
  type: ProtocolEventType | string;
  [key: string]: unknown;
}

export type ProtocolParseVerdict =
  | { ok: true; event: ProtocolEvent }
  | { ok: false; code: "unsupported-version" | "unknown-type" | "malformed"; issues: string[] };

/**
 * 解析并校验一条协议事件（双侧共用）：版本不支持→unsupported-version，
 * 类型不在词汇表→unknown-type，形状不合→malformed。三者都是响亮拒绝。
 */
export function parseProtocolEvent(value: unknown): ProtocolParseVerdict {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, code: "malformed", issues: ["event must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  if (record.v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: "unsupported-version",
      issues: [`protocol version must be ${PROTOCOL_VERSION}, got ${String(record.v)}`],
    };
  }
  if (typeof record.type !== "string" || !KNOWN_TYPES.has(record.type)) {
    return {
      ok: false,
      code: "unknown-type",
      issues: [`unknown event type "${String(record.type)}"`],
    };
  }
  const issues: string[] = [];
  if (!Number.isInteger(record.seq) || (record.seq as number) < 1) {
    issues.push("seq must be a positive integer");
  }
  if (typeof record.sessionId !== "string" || !record.sessionId) {
    issues.push("sessionId must be a non-empty string");
  }
  if (typeof record.timestamp !== "number" || !Number.isFinite(record.timestamp)) {
    issues.push("timestamp must be a finite number");
  }
  if (record.runId !== undefined && typeof record.runId !== "string") {
    issues.push("runId must be a string when present");
  }
  if (record.subagentRunId !== undefined && typeof record.subagentRunId !== "string") {
    issues.push("subagentRunId must be a string when present");
  }
  if (issues.length) return { ok: false, code: "malformed", issues };
  return { ok: true, event: value as ProtocolEvent };
}

/* —— SUBAGENT 三件套载荷（T-31 F5） ——
 * 生产方是分派运行时（本地 LocalDispatchRuntime 的生命周期钩子，
 * 形状与此同构）；装配侧把钩子事件盖上信封（v/seq/sessionId/
 * timestamp 与 subagentRunId）即成本节事件。每个子 run 的事件序：
 * STARTED（进入执行时）→ 恰一个终局（FINISHED 或 ERROR）；
 * 受理期即被拒（分派单校验不过）的任务不发 STARTED、只发
 * FINISHED{status:"rejected"} 作为受理裁决事件。 */

export interface SubagentStartedPayload {
  subagentRunId: string;
  /** 分派目标 bot。 */
  targetBotId: string;
  /** 任务文本（摘要面；消费端按一行人话呈现）。 */
  task: string;
}

export interface SubagentFinishedPayload {
  subagentRunId: string;
  /** 正常终局三态（failed 走 SubagentError，不在此列）。 */
  status: "completed" | "rejected" | "canceled";
  outputRefs: string[];
  usage?: { costUsd?: number; tokens?: number };
}

export interface SubagentErrorPayload {
  subagentRunId: string;
  status: "failed";
  /** 人话失败原因。 */
  error: string;
}

/** 中断种类：审批、补登录、敏感确认共用同一暂停/恢复通道（定版 §2.3）。
 * 批 6 追加 takeover：浏览器接管——resume confirm＝交还控制权，
 * userSummary 携带用户操作摘要（负载 schema 版本见 browser 层声明）。
 * 2026-11-22 追加 choice：对话选项——模型经 ask_choice 工具向用户
 * 列选项请其点选（挑选项与长输出分段确认闸门共用），resume select
 * ＋choiceId 落定所选项、select＋userSummary 承接自由文本答复、
 * cancel＝用户放弃本次选择。它是普通问答、不是授权审批：不带
 * grant/放行语义，与 approval 的差别在 interrupts.ts 的种类相容
 * 校验与 pending-stack 的独立 category 两处钉死。 */
export type InterruptKind =
  | "approval"
  | "login"
  | "sensitive-confirm"
  | "takeover"
  | "choice";

export interface InterruptPayloadView {
  interruptId: string;
  kind: InterruptKind;
  /** 打开时间（epoch 毫秒）与自动裁决截止（超时 fail-closed）。 */
  openedAt: number;
  deadline: number;
  /** 种类专属载荷（approval 含工具调用面；login 含目标站点提示等）。 */
  detail: Record<string, unknown>;
}

/**
 * 审批到点自解的 denied 说明（2026-11-28 超时＝拒绝口径）：hub 自
 * 解时写入 resolution.reason、approver 原样透传给模型侧。如实说明
 * 是等待窗内无人裁决、按超时拒绝处理——不许伪装成用户亲手拒绝。
 * 时长不写死数字：实际窗口随装配（本地/托管/逐票覆盖）而变。
 */
export const APPROVAL_TIMEOUT_REASON =
  "the approval window expired with no decision from the approver, so this call was denied as timed out; the user did not personally reject it — ask again if it is still needed";

export interface AskAnswer {
  questionId: string;
  selectedIds?: string[];
  otherText?: string;
  text?: string;
}

export interface InterruptResolution {
  /** 人工裁决或 "timeout"（无人裁决到点，fail-closed 自动落定）。
   * select 只对 choice 种类有意义（见 ResumeRequest 的 choiceId）。 */
  decision: "approve" | "reject" | "edit" | "confirm" | "cancel" | "select" | "timeout";
  /** decision=select 时用户点选的选项 id（choice 中断 detail.options
   * 内的 id）；自由文本答复走 userSummary、二者恰居其一。 */
  choiceId?: string;
  /** loopcont36: ask_user 多问答案（与 choiceId/userSummary 互斥面）。 */
  answers?: AskAnswer[];
  reason?: string;
  /** deadline 到点自解且种类为 approval 时为 true（2026-11-28 超时
   * ＝拒绝口径）：decision 落 "reject"、reason 为
   * APPROVAL_TIMEOUT_REASON，resume 事件同名落账，审计据此把
   * 「超时被拒」与「用户亲手拒绝」分开。choice 等其余种类到点落
   * decision "timeout"、不带本标记。 */
  timeoutRejected?: boolean;
  /** decision=edit 时的改后参数（仅 approval 种类有意义）。 */
  editedArgs?: Record<string, unknown>;
  /** 用户操作摘要：恢复时 bot 必须知道人做了什么（定版 §2.3 必备位）。 */
  userSummary?: string;
  approver?: string;
  resolvedAt: number;
}

/**
 * RUN_FINISHED 的终局判别（T-31 F3，AG-UI 1.0 outcome 对齐）：
 * success＝正常完成；cancelled＝有意取消（T-29 G-7 的 run 级取消
 * 在此成终局，不再混进普通完成）；interrupt＝带未决中断暂停——
 * 本框架内层是 run 内挂起、不以此终局，interrupt 形态只由将来的
 * 对外边界翻译层产出（D2-1：内层不动、边界翻译），类型先行落位。
 */
export type RunFinishedOutcome =
  | { type: "success" }
  | { type: "interrupt"; interrupts: InterruptPayloadView[] }
  | { type: "cancelled" };

/**
 * 规范用量口径（T-31 F3）：按 run 边界计——inputTokens/outputTokens
 * 为总量；cachedTokens 是 input 的子集；cache 读写分列（源数据未
 * 分列时只给能确证的字段，不编数）；reasoningTokens 是 output 的
 * 子集（源数据无此项时缺省）。RUN_FINISHED 与 RUN_ERROR 共用此形。
 */
export interface RunUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  modelCalls: number;
  costUsd: number;
  /**
   * F1 归因四字段（T-169 一期点亮批，2026-12-02）：本 run 实际由哪
   * 条链条目 served 的**派生标量**，经 servedUsageAttribution 自
   * LoopFinished 内部字段（servedBy/fallbackReason）白名单派生——
   * servedBy 原文（keyRef/vendor/track/attempts/priorError.code 等）
   * 仍是内部字段，永不出协议面（新旧边界见 servedUsageAttribution
   * 注）。四字段全缺省＝引擎未提供归因（本地/BYOK/替身引擎），消
   * 费端按无归因旧口径处理，载荷与 F1 之前逐字一致。
   */
  /** 实际 served 的链条目 id（装配侧标签：托管组＝primary/site-N/platform-fallback）。 */
  servedEntryId?: string;
  /** 实际 served 条目的模型名（结算按此计价，不按 下发组首）。 */
  servedModel?: string;
  /** 主通道失败的 failureClass 码（五码白名单，见 SERVED_FALLBACK_REASONS）。 */
  fallbackReason?: string;
  /**
   * 先行失败的 HTTP 状态（402→quota、401/403→auth 的判据）：有
   * served 时＝served 之前最近一次失败的状态；run 整体失败时＝
   * 终局失败的状态（消费端据此给链首记账分类）。
   */
  servedPriorStatus?: number;
  /**
   * 马拉松明细（T-169 二期，2026-12-02）：本 run 为马拉松赛跑时
   * 经 marathonUsageFromFinished 自 LoopFinished 内部 marathon 块
   * 白名单派生——逐参赛者的模型/用量/结局＋胜者与双闸标记。非
   * 马拉松 run 整体缺省（载荷与二期之前逐字一致）。**计价口径
   * （站点消费端必读）**：带 marathon 时顶层 token 总量＝全部参
   * 赛者之和（守恒），但计价必须逐 racers 行按各行 model 计——
   * 不许拿总量×servedModel 一口价（各参赛者模型价不同，一口价
   * 必错账）；servedEntryId/servedModel 此时只描述胜者（归因与
   * 呈现用），不作计价基。
   */
  marathon?: MarathonUsageView;
}

/**
 * 马拉松参赛者账面行（完成载荷形）：entryId 为组内位置标签
 * （primary/site-N，与 servedEntryId 同词表；回落程为
 * "phase1-fallback"），model 为该行实际所跑模型，outcome 为结
 * 局枚举（winner/superseded/aborted/failed/cutoff/fallback/
 * verification——末者为去伪裁判行，只记用量不记健康）——
 * 站点记健康只认 outcome：aborted/superseded 非失败不记失败、
 * failed 照常记、winner 记成功。usage 为该行实际消耗全量（被
 * 掐断者按其已耗入账，定版口径）。
 */
export interface MarathonRacerUsageView {
  entryId: string;
  model: string;
  outcome: string;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  costUsd: number;
  videoParseCount: number;
}

/** 去伪层结论（完成载荷形，T-234 D4）：见 protocol/marathon.ts MarathonVerification。 */
export interface MarathonVerificationView {
  tier: string;
  method: string;
  disposition: string;
  candidateEntryIds: string[];
  rejected: { entryId: string; reason: string }[];
  judgeEntryId?: string;
  parallelismCap?: number;
}

/** 马拉松总块（完成载荷形）：见 RunUsage.marathon 注。 */
export interface MarathonUsageView {
  /** 胜者位置标签（回落定胜时为回落程实际 served 的位置标签）；无胜者（整场失败/取消）时缺省。 */
  winnerEntryId?: string;
  /** 总时长硬截止是否触发过（触发后交的答复是最好一版/回落，已如实标注）。 */
  hardCutoff: boolean;
  /** 是否回落一期顺序跑定终局（racers 末行 outcome=fallback 即那一程）。 */
  fellBack: boolean;
  racers: MarathonRacerUsageView[];
  /** 去伪层结论（D4 起恒有；旧账块缺省。裁判用量在 racers 的 verification 行，守恒含之）。 */
  verification?: MarathonVerificationView;
}

/** 马拉松结局可出协议面的枚举白名单（与 protocol/marathon.ts 的 MarathonRacerOutcome 同集）。 */
export const MARATHON_OUTCOME_WHITELIST: ReadonlySet<string> = new Set([
  "winner",
  "superseded",
  "aborted",
  "failed",
  "cutoff",
  "fallback",
  "verification",
]);

const MARATHON_VERIFICATION_TIERS: ReadonlySet<string> = new Set(["V1", "V2", "V3"]);
const MARATHON_VERIFICATION_METHODS: ReadonlySet<string> = new Set([
  "single-verified",
  "consensus",
  "judge",
  "unsettled",
  "cutoff-unverified",
  "none",
]);
const MARATHON_VERIFICATION_DISPOSITIONS: ReadonlySet<string> = new Set([
  "settled",
  "unsettled",
  "none",
]);
const MARATHON_REJECTION_REASONS: ReadonlySet<string> = new Set(["pseudo-tool-call"]);

/**
 * 去伪子块白名单派生：枚举词表外/形状坏只丢子块、不拖垮整块
 * （旧账无子块如实缺省）；候选/淘汰名单逐条卫生、封顶 8。
 */
function marathonVerificationFromBlock(raw: unknown): MarathonVerificationView | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  if (typeof v.tier !== "string" || !MARATHON_VERIFICATION_TIERS.has(v.tier)) return undefined;
  if (typeof v.method !== "string" || !MARATHON_VERIFICATION_METHODS.has(v.method)) {
    return undefined;
  }
  if (
    typeof v.disposition !== "string" ||
    !MARATHON_VERIFICATION_DISPOSITIONS.has(v.disposition)
  ) {
    return undefined;
  }
  const entryIds = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .filter(
            (x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64,
          )
          .slice(0, 8)
      : [];
  const rejected: { entryId: string; reason: string }[] = [];
  if (Array.isArray(v.rejected)) {
    for (const item of v.rejected.slice(0, 8)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const line = item as Record<string, unknown>;
      if (typeof line.entryId !== "string" || !line.entryId || line.entryId.length > 64) {
        continue;
      }
      if (typeof line.reason !== "string" || !MARATHON_REJECTION_REASONS.has(line.reason)) {
        continue;
      }
      rejected.push({ entryId: line.entryId, reason: line.reason });
    }
  }
  return {
    tier: v.tier,
    method: v.method,
    disposition: v.disposition,
    candidateEntryIds: entryIds(v.candidateEntryIds),
    rejected,
    ...(typeof v.judgeEntryId === "string" && v.judgeEntryId && v.judgeEntryId.length <= 64
      ? { judgeEntryId: v.judgeEntryId }
      : {}),
    ...(typeof v.parallelismCap === "number" &&
    Number.isInteger(v.parallelismCap) &&
    v.parallelismCap >= 1 &&
    v.parallelismCap <= 64
      ? { parallelismCap: v.parallelismCap }
      : {}),
  };
}

/**
 * LoopFinished 事件数据 → 马拉松明细（纯函数，防御读取）。
 *
 * 新旧边界（契约钉，T-169 二期）：终局事件里的 marathon 块是执
 * 行面（server.ts executeMarathonRun）合拢的内部记录——本函数
 * 是它唯一的协议面出口，只许派生：位置标签、模型名、结局枚举
 * （白名单）、逐行用量计数与胜者/双闸三标记。块内的
 * usageRecovered 等内部标记不出；形状不合的行逐个丢弃、整体
 * 不合返回 undefined（非马拉松 run 载荷逐字不变）；行数上限与
 * 参赛上限同顶（7 名参赛者＋1 行回落＝8），防内部字段异常膨胀
 * 出面。用量计数逐字段按非负有限数收，缺失按 0（该行无消耗的
 * 诚实形状），绝不编数、绝不抛错。
 */
export function marathonUsageFromFinished(finishedData: unknown): MarathonUsageView | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const raw = (finishedData as Record<string, unknown>).marathon;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const block = raw as Record<string, unknown>;
  if (!Array.isArray(block.racers) || block.racers.length === 0) return undefined;
  const num = nonNegativeFiniteOrZero; /* D164 */
  const racers: MarathonRacerUsageView[] = [];
  for (const item of block.racers.slice(0, 8)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const line = item as Record<string, unknown>;
    if (typeof line.entryId !== "string" || !line.entryId || line.entryId.length > 64) continue;
    if (typeof line.model !== "string" || !line.model || line.model.length > 512) continue;
    if (typeof line.outcome !== "string" || !MARATHON_OUTCOME_WHITELIST.has(line.outcome)) continue;
    const usage =
      line.usage && typeof line.usage === "object" && !Array.isArray(line.usage)
        ? (line.usage as Record<string, unknown>)
        : {};
    racers.push({
      entryId: line.entryId,
      model: line.model,
      outcome: line.outcome,
      modelCalls: num(usage.modelCalls),
      inputTokens: num(usage.inputTokens),
      outputTokens: num(usage.outputTokens),
      cachedInputTokens: num(usage.cachedInputTokens),
      cacheWriteInputTokens: num(usage.cacheWriteInputTokens),
      costUsd: num(usage.costUsd),
      videoParseCount: num(usage.videoParseCount),
    });
  }
  if (racers.length === 0) return undefined;
  const verification = marathonVerificationFromBlock(block.verification);
  return {
    ...(typeof block.winnerEntryId === "string" && block.winnerEntryId
      ? { winnerEntryId: block.winnerEntryId }
      : {}),
    hardCutoff: block.hardCutoff === true,
    fellBack: block.fellBack === true,
    racers,
    ...(verification ? { verification } : {}),
  };
}

/** fallbackReason 可出协议面的五码白名单（与 kernel/loop 的 FailureClass 同集）。 */
export const SERVED_FALLBACK_REASONS: ReadonlySet<string> = new Set([
  "overloaded",
  "provider-unreachable",
  "auth",
  "upstream-error",
  "unknown",
]);

/** F1 归因四字段（RunUsage 的归因子集；亦是 state UsageView 的同名子集）。 */
export interface ServedUsageAttribution {
  servedEntryId?: string;
  servedModel?: string;
  fallbackReason?: string;
  servedPriorStatus?: number;
}

/**
 * LoopFinished 事件数据 → F1 归因四字段（纯函数，防御读取）。
 *
 * 新旧边界（契约钉，T-169 F1）：servedBy/fallbackReason 原文是内核
 * 内部字段（types.ts 契约：只进 loop/finished 内部字段与日志）——
 * 本函数是它们**唯一的协议面出口**，且只许派生四个标量：
 * servedEntryId（链位置标签，装配侧自定名，非秘密）、servedModel
 * （模型名，消费端本就知晓）、fallbackReason（五码白名单内的失败
 * 分类码，与 summary 固定句式同集）、servedPriorStatus（先行失败
 * 的 HTTP 状态码）。keyRef、vendor、track、chainIndex、attempts、
 * direct、usageDialect、priorError.code 一律不出。
 *
 * 语义（与引擎归因口径同源，gateway-engine runAttributionSince）：
 * served* 取本 run 窗口内**最后一次成功调用**的 served 条目；
 * fallbackReason 取事件顶层同名字段（首次切换的失败分类；run 整
 * 体失败时＝本 run 的 failureClass）。servedPriorStatus 的来源
 * 序：servedBy.priorError.status（切换前最近失败）优先；无 served
 * 归因或其无 status 时回落事件顶层 failureStatus（run 尾 catch 以
 * failureStatusOf 按 classifyFailure 同两层纪律提取的终局状态，
 * 内部字段）——整体失败时消费端靠它把链首那一记按 402→quota／
 * 401·403→auth 定性（分类码本身只给 upstream-error）。边界态：
 *  - 无切换（链首 served）：只出 servedEntryId/servedModel；
 *  - 切换后 served：四字段齐（priorError 无 status 时缺其一）；
 *  - 整体失败、无任何成功调用：无 servedBy，出 fallbackReason
 *    （＋failureStatus 可读时出 servedPriorStatus），消费端据此
 *    给链首记一次失败；
 *  - 引擎无归因口：整体缺省（返回 undefined），载荷与 F1 前一致。
 * 形状不合的片段逐个丢弃，绝不编数、绝不抛错。
 */
export function servedUsageAttribution(finishedData: unknown): ServedUsageAttribution | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const record = finishedData as Record<string, unknown>;
  const out: ServedUsageAttribution = {};
  const servedBy = record.servedBy;
  if (servedBy && typeof servedBy === "object" && !Array.isArray(servedBy)) {
    const served = servedBy as Record<string, unknown>;
    if (typeof served.entryId === "string" && served.entryId) out.servedEntryId = served.entryId;
    if (typeof served.model === "string" && served.model) out.servedModel = served.model;
    const priorError = served.priorError;
    if (priorError && typeof priorError === "object" && !Array.isArray(priorError)) {
      const status = (priorError as Record<string, unknown>).status;
      if (isPositiveFinite(status)) { /* D175 */
        out.servedPriorStatus = status;
      }
    }
  }
  if (typeof record.fallbackReason === "string" && SERVED_FALLBACK_REASONS.has(record.fallbackReason)) {
    out.fallbackReason = record.fallbackReason;
  }
  if (out.servedPriorStatus === undefined) {
    const failureStatus = record.failureStatus;
    if (isPositiveFinite(failureStatus)) { /* D175 */
      out.servedPriorStatus = failureStatus;
    }
  }
  return objectKeyCount(out) ? out : undefined;
}

/**
 * run 级 MCP 连接健康视图（T-170 链接器一期，F-6 健康回写）：完成
 * 载荷（RUN_FINISHED/RUN_ERROR 的 mcpServers 字段）与 state 投影
 * （run.mcpServers）共用此形——站点据此回写连接状态徽（last_status/
 * last_error_class/last_tested_at 的框架侧事实源）。
 */
export interface McpRunServerHealthView {
  /** 连接 id（站点登记 id，与 run 下发的 mcpServers[].id 一致）。 */
  id: string;
  status: "connected" | "failed";
  /** 失败分类（五码白名单，见 MCP_RUN_ERROR_CLASSES；status=failed 时必带）。 */
  errorClass?: string;
  /** 已注册进本 run 工具视图的工具数（status=connected 时必带）。 */
  toolCount?: number;
}

/** 健康回写可出协议面的失败分类白名单（与 tools/mcp-run.ts 的 McpRunErrorClass 同集）。 */
export const MCP_RUN_ERROR_CLASSES: ReadonlySet<string> = new Set([
  "unreachable",
  "auth",
  "protocol",
  "refused",
  "unknown",
]);

/**
 * LoopFinished 事件数据 → MCP 连接健康视图（纯函数，防御读取）。
 *
 * 新旧边界（契约钉，T-170 一期）：内核终局的 mcpServersHealth 是
 * 内部字段（连接名、端点、凭据永不出）——本函数是它唯一的协议面
 * 出口，只许派生四个标量：连接 id（站点自有登记 id、本就知晓）、
 * status、errorClass（五码白名单）、toolCount。连接 name、端点
 * host、失败正文一律不出。形状不合的条目逐个丢弃，整体不合返回
 * undefined（无 run 连接的 run 载荷与此前逐字一致）；上限与契约
 * MAX_MCP_SERVERS_PER_RUN 同顶（20），防内部字段异常膨胀出面。
 */
export function mcpRunHealthFromFinished(finishedData: unknown): McpRunServerHealthView[] | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const raw = (finishedData as Record<string, unknown>).mcpServersHealth;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: McpRunServerHealthView[] = [];
  for (const item of sliceZeroTwenty(raw, 0, 20)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id || record.id.length > 64) continue;
    if (record.status !== "connected" && record.status !== "failed") continue;
    const view: McpRunServerHealthView = { id: record.id, status: record.status };
    if (
      record.status === "failed" &&
      typeof record.errorClass === "string" &&
      MCP_RUN_ERROR_CLASSES.has(record.errorClass)
    ) {
      view.errorClass = record.errorClass;
    }
    if (
      record.status === "connected" &&
      typeof record.toolCount === "number" &&
      Number.isFinite(record.toolCount) &&
      record.toolCount >= 0
    ) {
      view.toolCount = Math.floor(record.toolCount);
    }
    out.push(view);
  }
  return out.length ? out : undefined;
}

/** 推演摘要线形状（T-234 D3）：计划卡判形/验证两栏的协议面数据。 */
export interface DeductionSummaryView {
  shape: string;
  decider: string;
  verificationTierUsed?: string;
  records: number;
}

const DEDUCTION_SHAPES: ReadonlySet<string> = new Set([
  "single-choice",
  "subset",
  "generation",
  "composite",
  "ranking",
  "intent",
  "mixed",
]);
const DEDUCTION_DECIDERS: ReadonlySet<string> = new Set([
  "verification",
  "ranking",
  "user",
  "assumption",
  "unsettled",
]);
const DEDUCTION_TIERS: ReadonlySet<string> = new Set(["V1", "V2", "V3", "V4", "V5"]);

/**
 * LoopFinished 内部推演摘要 → 完成载荷白名单派生（T-234 D3，
 * 纯函数）：只放行四个标量（shape/decider 枚举、最高验证档、
 * record 数）。shapeReason 等模型自由文本永不出本面——白标面
 * 品牌泄漏防线（站点 scrub 只覆盖文本车道，结构化字段靠这里
 * 的白名单）。形状不合整体返回 undefined（无 record 的 run 载
 * 荷与此前逐字一致）。
 */
export function deductionFromFinished(
  finishedData: unknown,
): DeductionSummaryView | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const raw = (finishedData as Record<string, unknown>).deduction;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  if (typeof record.shape !== "string" || !DEDUCTION_SHAPES.has(record.shape)) {
    return undefined;
  }
  if (typeof record.decider !== "string" || !DEDUCTION_DECIDERS.has(record.decider)) {
    return undefined;
  }
  if (
    typeof record.records !== "number" ||
    !Number.isFinite(record.records) ||
    record.records < 1
  ) {
    return undefined;
  }
  const view: DeductionSummaryView = {
    shape: record.shape,
    decider: record.decider,
    records: Math.floor(record.records),
  };
  if (
    typeof record.verificationTierUsed === "string" &&
    DEDUCTION_TIERS.has(record.verificationTierUsed)
  ) {
    view.verificationTierUsed = record.verificationTierUsed;
  }
  return view;
}

/**
 * LoopFinished 内部追问筹码 → RUN_FINISHED 载荷白名单派生
 * （T-231 B1，纯函数，仿 deductionFromFinished）：仅 completed
 * 且形状全合才放行——1–3 条、每条 trim 后 2–80 码点、单行、
 * 无控制字符、不以 / $ # @ + 开头（点选即发送，符号开头会误
 * 触发命令/商店/派活语义）、无重复。形状不合整体返回
 * undefined（无筹码不渲染）；RUN_ERROR 永不带（桥侧只在
 * RUN_FINISHED 分支调用，本函数再以 status 门兜底）。
 */
export function suggestionsFromFinished(
  finishedData: unknown,
): string[] | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const record = finishedData as Record<string, unknown>;
  if (record.status !== "completed") return undefined;
  const raw = record.suggestions;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 3) {
    return undefined;
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "string") return undefined;
    const trimmed = entry.trim();
    const codePoints = [...trimmed].length;
    if (codePoints < 2 || codePoints > 80) return undefined;
    if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) return undefined;
    if (/^[/$#@+]/.test(trimmed)) return undefined;
    if (seen.has(trimmed)) return undefined;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * LoopFinished 事件数据 → 完成载荷的规范 usage（纯函数）：totals
 * 经 toRunUsage 归一，F1 归因四字段经 servedUsageAttribution 派生
 * 后并入。usage 本体缺失/不合形状时返回 undefined——归因不单独
 * 成载荷（不许凭归因编出 token 账）。
 */
export function runUsageFromFinished(finishedData: unknown): RunUsage | undefined {
  if (!finishedData || typeof finishedData !== "object" || Array.isArray(finishedData)) {
    return undefined;
  }
  const usage = toRunUsage((finishedData as Record<string, unknown>).usage);
  if (!usage) return undefined;
  const attribution = servedUsageAttribution(finishedData);
  const marathon = marathonUsageFromFinished(finishedData);
  return {
    ...usage,
    ...(attribution ?? {}),
    ...(marathon ? { marathon } : {}),
  };
}

/**
 * 内核 LoopFinished 的 run 用量聚合 → 规范口径（纯函数）。
 * 源聚合的 cachedInputTokens 即缓存读命中，映射到 cachedTokens 与
 * cacheReadTokens；cacheWriteInputTokens（提示缓存阶段 0 起贯通）
 * 映射到 cacheWriteTokens，源缺省（旧聚合）时留缺省不编数。
 * 形状不合返回 undefined（调用方就不带 usage）。
 */
export function toRunUsage(raw: unknown): RunUsage | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const num = nonNegativeFiniteOrZero; /* D164 */
  const inputTokens = num(record.inputTokens);
  const outputTokens = num(record.outputTokens);
  const cached = num(record.cachedInputTokens);
  const written = num(record.cacheWriteInputTokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    ...(cached > 0 ? { cachedTokens: cached, cacheReadTokens: cached } : {}),
    ...(written > 0 ? { cacheWriteTokens: written } : {}),
    modelCalls: num(record.modelCalls),
    costUsd: num(record.costUsd),
  };
}

/**
 * 内容部件（T-31 F3 P1 类型层）：TOOL_CALL_RESULT 的 content 在
 * AG-UI 1.0 可为部件有序列表（文本/图片/文件不压成字符串）。
 * 本批只落类型层与文本转换——桥仍发字符串 content（消费端就绪
 * 后再发多部，见 arch-designs §2.4 P1），图片部件的 ref 指向附件
 * 面、绝不内联 base64（与浏览器卡截图同纪律）。
 */
export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image"; ref: string; mimeType?: string; alt?: string }
  | { type: "file"; ref: string; mimeType?: string; name?: string };

/** 字符串内容 → 单文本部件（ContentPart 消费端就绪前的规范转换）。 */
export function textContentParts(content: string): ContentPart[] {
  return [{ type: "text", text: content }];
}

/** resume 请求（前端→服务端）的线形状校验：双侧 schema 的服务端半边。 */
export const RESUME_DECISIONS = ["approve", "reject", "edit", "confirm", "cancel", "select"] as const;
export type ResumeDecision = (typeof RESUME_DECISIONS)[number];

export interface ResumeRequest {
  decision: ResumeDecision;
  reason?: string;
  editedArgs?: Record<string, unknown>;
  userSummary?: string;
  approver?: string;
  /** decision=select 专用：所选项 id（choice 中断的 detail.options）；
   * 自由文本答复以 select＋userSummary 表达，二者恰居其一。 */
  choiceId?: string;
  answers?: AskAnswer[];
}

const RESUME_KEYS = ["decision", "reason", "editedArgs", "userSummary", "approver", "choiceId", "answers"] as const;

export type ResumeVerdict =
  | { ok: true; request: ResumeRequest }
  | { ok: false; issues: string[] };

export function validateResumeRequest(value: unknown): ResumeVerdict {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["resume body must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(RESUME_KEYS as readonly string[]).includes(key)) issues.push(`unknown key "${key}"`);
  }
  if (!(RESUME_DECISIONS as readonly string[]).includes(record.decision as string)) {
    issues.push(`decision must be one of ${RESUME_DECISIONS.join("/")}`);
  }
  if (record.reason !== undefined && typeof record.reason !== "string") {
    issues.push("reason must be a string when present");
  }
  if (record.userSummary !== undefined && typeof record.userSummary !== "string") {
    issues.push("userSummary must be a string when present");
  }
  if (record.approver !== undefined && typeof record.approver !== "string") {
    issues.push("approver must be a string when present");
  }
  if (
    record.editedArgs !== undefined &&
    (typeof record.editedArgs !== "object" || record.editedArgs === null ||
      Array.isArray(record.editedArgs))
  ) {
    issues.push("editedArgs must be a plain object when present");
  }
  if (record.decision === "edit" && record.editedArgs === undefined) {
    issues.push("decision=edit requires editedArgs");
  }
  if (record.choiceId !== undefined && typeof record.choiceId !== "string") {
    issues.push("choiceId must be a string when present");
  }
  if (record.answers !== undefined) {
    if (!Array.isArray(record.answers) || record.answers.length > 4) {
      issues.push("answers must be an array of at most 4 entries");
    } else {
      for (const a of record.answers as unknown[]) {
        if (!a || typeof a !== "object" || Array.isArray(a)) { issues.push("answers entries must be objects"); break; }
        const r = a as Record<string, unknown>;
        if (typeof r.questionId !== "string" || !r.questionId) { issues.push("answers[].questionId required"); break; }
        if (r.selectedIds !== undefined && (!Array.isArray(r.selectedIds) || r.selectedIds.some((x) => typeof x !== "string"))) { issues.push("answers[].selectedIds must be string[]"); break; }
        if (r.otherText !== undefined && typeof r.otherText !== "string") { issues.push("answers[].otherText must be string"); break; }
        if (r.text !== undefined && typeof r.text !== "string") { issues.push("answers[].text must be string"); break; }
      }
    }
    if (record.decision !== "select") issues.push("answers is only valid with decision=select");
  }
  if (record.decision === "select") {
    const hasChoice = typeof record.choiceId === "string" && record.choiceId.length > 0;
    const hasText = typeof record.userSummary === "string" && record.userSummary.length > 0;
    const hasAnswers = Array.isArray(record.answers) && record.answers.length > 0;
    const forms = [hasChoice, hasText, hasAnswers].filter(Boolean).length;
    if (forms !== 1) {
      issues.push("decision=select requires exactly one of choiceId / userSummary / answers");
    }
  }
  if (record.choiceId !== undefined && record.decision !== "select") {
    issues.push("choiceId is only valid with decision=select");
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, request: value as ResumeRequest };
}

/** 预测式状态写入请求（前端→服务端）的线形状：patch 数组＋可选基线序号。 */
export interface StateWriteRequest {
  patch: import("./jsonpatch.js").PatchOp[];
  /** 客户端所据的协议序号（诊断/对齐用；服务端以当前状态为准做校验）。 */
  baseSeq?: number;
}

export type StateWriteVerdict =
  | { ok: true; request: StateWriteRequest }
  | { ok: false; issues: string[] };

export function validateStateWriteRequest(
  value: unknown,
  isPatchArray: (v: unknown) => boolean,
): StateWriteVerdict {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["state write body must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  const issues: string[] = [];
  for (const key of Object.keys(record)) {
    if (key !== "patch" && key !== "baseSeq") issues.push(`unknown key "${key}"`);
  }
  if (!isPatchArray(record.patch)) issues.push("patch must be an array of JSON Patch operations");
  if (record.baseSeq !== undefined &&
    (!Number.isInteger(record.baseSeq) || (record.baseSeq as number) < 0)) {
    issues.push("baseSeq must be a non-negative integer when present");
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, request: value as StateWriteRequest };
}
