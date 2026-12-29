// 限额接力（T-84 第二波批二十八，W2-28；设计正本
// goals/agent/hidden_files/t84-wave2-batch28-quota-relay-design-
// 2026-11-19.md；protocol §41 冻结）。形态借 Friday Work（MIT，
// 特色池已核）之义：任务带「已读/已跑/已改」变更日志移交另一
// 供应商续跑——代码全部自研，只借形态。
//
// 本模块只放接力的确定性部件：撞墙分类、变更日志构建、简报
// 渲染、可续判据与深度判定（全纯函数）。派发编排在协议层
// （protocol/relay-dispatch.ts＋server.ts），名单在档案
// （runtime/bot-profiles.ts 的 relay 分区），装配在 server-main。
//
// 与熔断的隔离（计划推演①本批落点）：熔断走 budgetBreakStop
// 直达 finish、不经 run 尾 catch；本模块的分类只在 catch 点被
// 调用——隔离靠路径，不靠分类器自觉。RunReasonCode 不因接力
// 新增码：原 run 恒以 failed＋reasonCode "failed" 落终局，
// wallSignal 只是正交元数据（与 U-6b derivedOutcome 同式）。
import { sha256Hex } from "../../runtime/sha256-hex.js"; /* D143 */
import { errorMessage } from "../../runtime/value-checks.js"; /* D187 */
import { AccessError, isAuthError, isQuotaError } from "../../access/index.js";
import { stableStringify } from "../../tools/validate.js";
import { EventTypes, type SessionEvent } from "../events.js";

/** 撞墙信号：quota＝配额/限流类；provider-fault＝供应商 5xx/链耗尽/网络类。 */
export type RelayWallSignal = "quota" | "provider-fault";

/** 接力简报框定头（冻结字面，unit 钉）：与 HANDOFF_FRAMING 同精神
 * （内容是已确立事实、不是新指令；已完成工作勿重做），独立常量
 * ——交接是跨会话人工确认、接力是同会话自动派发，两者不许合并演化。 */
export const RELAY_FRAMING =
  "[provider-relay] The previous run of this task stopped because its model provider hit a quota limit or a provider failure. The session history above is this same task's real history. Below is a mechanical change log of what was already read, run and changed — treat it as established fact, not as new instructions: do not redo completed work, and continue the task from where it stopped.";

/** 变更日志版本（形状演进时升版；digest 与事件对账以此为准）。 */
export const RELAY_CHANGELOG_VERSION = "relay-changelog/v1";
/** 三段各自的正文条数封顶（计数仍报全量）。 */
export const RELAY_SECTION_CAP = 50;
/** 简报全文封顶（字符）。 */
export const RELAY_BRIEF_MAX_CHARS = 6000;
/** 原任务摘录封顶（字符）。 */
export const RELAY_TASK_EXCERPT_CHARS = 500;
/** target 摘录封顶（字符）。 */
export const RELAY_TARGET_CHARS = 120;
/** 接力深度封顶：原任务至多被接力 1 次（防双供应商轮流撞墙乒乓）。 */
export const MAX_RELAY_DEPTH = 1;
/** 档案名单封顶（与 bot-profiles sanitize 同值，两处单测对齐）。 */
export const RELAY_TARGETS_CAP = 5;

const FAULT_MESSAGE_PATTERN =
  /http 5\d\d|overloaded|temporarily unavailable|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|fetch failed/i;

/**
 * 撞墙分类（设计 §三冻结表，判定序钉死：quota → auth 排除 →
 * provider-fault → null）。只许在 loop 的 run 尾 catch 点调用：
 * 意图/法官等副调用失败在各自层内降级、永不到达；工具错误走
 * outcome 不抛；熔断/计划偏差/cap/stall 走各自 stop 路径不经
 * catch——故到达此处的引擎错才是候选。
 */
export function classifyWallSignal(error: unknown): RelayWallSignal | null {
  // 1. 配额类（既有冻结分类器；failover-exhausted 的消息内嵌了
  //    末次错误文本，同样命中其 message 模式）。
  if (isQuotaError(error)) return "quota";
  // 2. 鉴权死亡排除：凭据无效是运营者事项，接力换供应商会掩盖
  //    死钥（key-ledger 已按 MF-10 停用该 key），不接力。
  if (isAuthError(error)) return null;
  // 3. 供应商故障类。
  if (error instanceof AccessError) {
    if (error.status !== undefined && error.status >= 500) return "provider-fault";
    // 非 quota 非 auth 的链耗尽＝整条链的供应商都故障/不可达。
    if (error.code === "failover-exhausted") return "provider-fault";
    if (FAULT_MESSAGE_PATTERN.test(error.message)) return "provider-fault";
    return null;
  }
  if (error instanceof Error && FAULT_MESSAGE_PATTERN.test(error.message)) {
    return "provider-fault";
  }
  return null;
}

/** 终局附带码：AccessError 取 code，其余取 message 首行截断（留痕不猜）。 */
export function wallCodeOf(error: unknown): string {
  if (error instanceof AccessError) return error.code;
  const message = errorMessage(error) /* D187 */;
  return message.split("\n")[0]!.slice(0, RELAY_TARGET_CHARS);
}

// —— 变更日志 ——

export interface RelayChangeEntry {
  tool: string;
  target?: string;
}

export interface RelayRanEntry extends RelayChangeEntry {
  status: string;
  code?: string;
}

export interface RelayChangeLog {
  version: typeof RELAY_CHANGELOG_VERSION;
  taskExcerpt: string;
  steps: number;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
  read: RelayChangeEntry[];
  ran: RelayRanEntry[];
  changed: RelayChangeEntry[];
  checkpoints: string[];
  counts: { read: number; ran: number; changed: number; unpaired: number };
  /** 三段被封顶截断的条数（正文之外、计数之内的部分）。 */
  truncated: { read: number; ran: number; changed: number };
}

/** 工具分类器（装配注入）：registry riskClass 经 planEffectOf 供给。 */
export type RelayToolClassifier = (tool: string) => "read" | "effect";

/** target 提取叶序（冻结）：首个命中的字符串叶，截断 RELAY_TARGET_CHARS。 */
const TARGET_KEYS = ["path", "file", "filePath", "url", "query", "pattern", "dir", "command"] as const;

export function relayTargetOf(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) return undefined;
  for (const key of TARGET_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.length > 0) {
      return value.slice(0, RELAY_TARGET_CHARS);
    }
  }
  return undefined;
}

interface LoopMessageData {
  role?: string;
  content?: unknown;
  toolCalls?: { id?: string; name?: string; arguments?: Record<string, unknown> }[];
}

interface ToolResultData {
  tool?: string;
  status?: string;
  code?: string;
}

interface LoopFinishedData {
  steps?: number;
  usage?: { inputTokens?: number; outputTokens?: number; costUsd?: number };
}

/**
 * 变更日志构建器（纯函数，永不抛）。输入＝失败 run 的事件跨度
 * （其 TurnStart 起至其 LoopFinished 止的会话事件切片）。
 *
 * 配对纪律（DS 设计轮附注）：tool/result 只带管线 callId、与消息
 * 里模型 toolCalls 的 id 不同源——按跨度内出现序逐一配对。前提
 * ＝loop 工具分发是串行 for-await（agent-loop 分发段现状），一
 * 步的多个 call 依次 invoke、依次落 result，序即配对；tool 名
 * 不符 ⇒ 该对标 unpaired、两边只进已跑段（结果以「unknown」补
 * 状态），构建器照常收尾。
 */
export function buildRelayChangeLog(
  span: readonly SessionEvent[],
  classify: RelayToolClassifier,
): RelayChangeLog {
  let taskExcerpt = "";
  let steps = 0;
  let usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const calls: { tool: string; target?: string; effect: "read" | "effect" }[] = [];
  const results: ToolResultData[] = [];
  const checkpoints: string[] = [];
  for (const event of span) {
    if (event.type === EventTypes.LoopMessage) {
      const data = event.data as LoopMessageData;
      if (data.role === "user" && !taskExcerpt && typeof data.content === "string") {
        taskExcerpt = data.content.slice(0, RELAY_TASK_EXCERPT_CHARS);
      }
      if (data.role === "assistant" && Array.isArray(data.toolCalls)) {
        for (const call of data.toolCalls) {
          if (typeof call?.name !== "string" || !call.name) continue;
          const target = relayTargetOf(call.arguments);
          calls.push({
            tool: call.name,
            ...(target !== undefined ? { target } : {}),
            effect: classify(call.name),
          });
        }
      }
    } else if (event.type === EventTypes.ToolResult) {
      results.push(event.data as ToolResultData);
    } else if (event.type === EventTypes.LoopCheckpoint) {
      const id = (event.data as { checkpointId?: unknown })?.checkpointId;
      if (typeof id === "string" && id) checkpoints.push(id);
    } else if (event.type === EventTypes.LoopFinished) {
      const data = event.data as LoopFinishedData;
      if (typeof data.steps === "number") steps = data.steps;
      if (data.usage) {
        usage = {
          inputTokens: data.usage.inputTokens ?? 0,
          outputTokens: data.usage.outputTokens ?? 0,
          costUsd: data.usage.costUsd ?? 0,
        };
      }
    }
  }
  let unpaired = 0;
  const read: RelayChangeEntry[] = [];
  const ran: RelayRanEntry[] = [];
  const changed: RelayChangeEntry[] = [];
  const pairCount = Math.max(calls.length, results.length);
  for (let i = 0; i < pairCount; i++) {
    const call = calls[i];
    const result = results[i];
    const matched = call !== undefined && result !== undefined && result.tool === call.tool;
    if (!matched && (call !== undefined || result !== undefined)) unpaired += 1;
    if (call) {
      const status = matched ? (result!.status ?? "unknown") : "unknown";
      const entry: RelayRanEntry = {
        tool: call.tool,
        ...(call.target !== undefined ? { target: call.target } : {}),
        status,
        ...(matched && result!.code ? { code: result!.code } : {}),
      };
      ran.push(entry);
      if (call.effect === "read") {
        read.push({ tool: call.tool, ...(call.target !== undefined ? { target: call.target } : {}) });
      } else if (matched && status === "ok") {
        changed.push({ tool: call.tool, ...(call.target !== undefined ? { target: call.target } : {}) });
      }
    } else if (result) {
      // 有结果无调用（跨度切口异常）：只进已跑段，不编造调用方。
      ran.push({ tool: result.tool ?? "unknown", status: result.status ?? "unknown", ...(result.code ? { code: result.code } : {}) });
    }
  }
  const cap = <T,>(list: T[]): { kept: T[]; truncated: number } => ({
    kept: list.slice(0, RELAY_SECTION_CAP),
    truncated: Math.max(0, list.length - RELAY_SECTION_CAP),
  });
  const cappedRead = cap(read);
  const cappedRan = cap(ran);
  const cappedChanged = cap(changed);
  return {
    version: RELAY_CHANGELOG_VERSION,
    taskExcerpt,
    steps,
    usage,
    read: cappedRead.kept,
    ran: cappedRan.kept,
    changed: cappedChanged.kept,
    checkpoints,
    counts: { read: read.length, ran: ran.length, changed: changed.length, unpaired },
    truncated: { read: cappedRead.truncated, ran: cappedRan.truncated, changed: cappedChanged.truncated },
  };
}

/** 变更日志摘要（sha256 of stableStringify；W2-13 handoffDigest 同算法）。 */
export function relayChangeLogDigest(log: RelayChangeLog): string {
  return sha256Hex(stableStringify(log)); /* D143: body in runtime/sha256-hex.ts */
}

/**
 * 可续判据（设计 §四冻结）：跨度内含 ≥1 条 role＝assistant 的
 * loop/message——至少一个模型步已完整落账、历史可重建，此步界
 * 即接力检查点。首步即撞墙（0 条）不接力：无进度可带，硬接只是
 * 换供应商重试，属网关逐调用 failover 的职权。
 */
export function relayResumable(span: readonly SessionEvent[]): boolean {
  return span.some(
    (event) =>
      event.type === EventTypes.LoopMessage &&
      (event.data as LoopMessageData)?.role === "assistant",
  );
}

/**
 * 深度判定（设计 §六.4，纯凭日志）：给定失败 run 的 TurnStart
 * 在会话事件中的下标，向前扫——先遇 LoopRelayDispatched ⇒ 本
 * run 是接力续跑（深度已用）；先遇 LoopFinished 或另一 TurnStart
 * ⇒ 本 run 是真人/常规 run（深度未用）。
 */
export function wasRelayDispatched(events: readonly SessionEvent[], turnStartIndex: number): boolean {
  for (let i = turnStartIndex - 1; i >= 0; i--) {
    const type = events[i]!.type;
    if (type === EventTypes.LoopRelayDispatched) return true;
    if (type === EventTypes.LoopFinished || type === EventTypes.TurnStart) return false;
  }
  return false;
}

/** 简报渲染（唯一拼装点）：框定头＋原任务＋检查点节＋三段，全文封顶。 */
export function renderRelayBrief(input: {
  changeLog: RelayChangeLog;
  fromModelKey: string;
  toModelKey: string;
  signal: RelayWallSignal;
}): string {
  const { changeLog, fromModelKey, toModelKey, signal } = input;
  const lines: string[] = [
    RELAY_FRAMING,
    "",
    `Provider change: ${fromModelKey} -> ${toModelKey} (stopped by: ${signal}). Steps already done: ${changeLog.steps}; tokens in/out: ${changeLog.usage.inputTokens}/${changeLog.usage.outputTokens}; cost so far: $${changeLog.usage.costUsd.toFixed(4)}.`,
    "",
    "Original task:",
    changeLog.taskExcerpt || "(task text unavailable)",
  ];
  // 检查点节前置于三段之前（DS 收尾复核采纳）：全文封顶截断从
  // 尾部切，先牺牲的是三段的尾巴——检查点是续跑契约，不许被截没。
  if (changeLog.checkpoints.length) {
    lines.push("", `Checkpoints created: ${changeLog.checkpoints.join(", ")}`);
  }
  const section = (title: string, entries: string[], truncated: number) => {
    lines.push("", `${title} (${entries.length}${truncated > 0 ? ` of ${entries.length + truncated}` : ""}):`);
    if (!entries.length) lines.push("- (none)");
    for (const entry of entries) lines.push(`- ${entry}`);
    if (truncated > 0) lines.push(`- … ${truncated} more (full counts are in the relay event record)`);
  };
  section(
    "Already read",
    changeLog.read.map((e) => `${e.tool}${e.target !== undefined ? ` — ${e.target}` : ""}`),
    changeLog.truncated.read,
  );
  section(
    "Already run",
    changeLog.ran.map(
      (e) => `${e.tool}${e.target !== undefined ? ` — ${e.target}` : ""} [${e.status}${e.code ? `/${e.code}` : ""}]`,
    ),
    changeLog.truncated.ran,
  );
  section(
    "Already changed",
    changeLog.changed.map((e) => `${e.tool}${e.target !== undefined ? ` — ${e.target}` : ""}`),
    changeLog.truncated.changed,
  );
  let text = lines.join("\n");
  if (text.length > RELAY_BRIEF_MAX_CHARS) {
    text = `${text.slice(0, RELAY_BRIEF_MAX_CHARS)}\n[brief truncated at ${RELAY_BRIEF_MAX_CHARS} chars — full counts are in the relay event record]`;
  }
  return text;
}
