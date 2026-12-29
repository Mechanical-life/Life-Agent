// kernel/loop 历史折叠层（decouple D6 首片：自 agent-loop.ts 逐字迁出）。
// 执行类（AgentLoop）与历史重建/种子裁剪/摘要转录渲染分离：本模块只做
// 事件账→消息列的纯折叠与裁剪，不持有运行状态、不调模型、不落账。
// agent-loop 再导出同名符号，旧 import 路径不变；新代码直引本文件。
import type { UnifiedMessage } from "../../access/types.js";
import type { TokenizerClass } from "../../access/token-estimate.js";
import { EventTypes, type SessionEvent } from "../events.js";
import { SUMMARY_MARKER, applyCondensation, type CondensationRecord } from "./condenser.js";
import { estimateMessagesTokens, type EstimateOptions } from "./context.js";

/**
 * loopcont25: 压缩/交接喂摘要模型的转录渲染（单一拼装点）。
 * 此前只渲染工具名——参数里的标识符/命令/路径（SUMMARY_INSTRUCTION
 * 明说要保全的恰是这些）根本没进摘要输入，压完即永久丢失。
 * 现带参数 JSON（单调用截 4000 字符防单条撑爆分块）、工具结果
 * 的 toolCallId 与 isError 标记。参数与正文同属本会话已见内容，
 * 摘要调用同引擎同会话，不新增暴露面。
 */
export function renderTranscriptForSummary(
  messages: readonly {
    role: string;
    content: string;
    toolCalls?: { name: string; arguments?: unknown }[];
    toolCallId?: string;
    isError?: boolean;
  }[],
): string {
  // loop93: 坏账防御——null 消息/非数组 toolCalls/坏 call 旧口径
  // 直接抛，摘要调用整轮失败；坏条目跳过、非串 content 降级文本。
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message && typeof message === "object")
    .map((message) => {
      const calls = (Array.isArray(message.toolCalls) ? message.toolCalls : [] as { name: string; arguments?: unknown }[])
        .filter((call: { name: string; arguments?: unknown }) => call && typeof call === "object" && typeof call.name === "string")
        .map((call: { name: string; arguments?: unknown }) => {
          let args = "";
          try {
            args = call.arguments === undefined ? "" : JSON.stringify(call.arguments) ?? "";
          } catch {
            args = "[unserializable arguments]";
          }
          if (args.length > 4000) args = `${[...args].slice(0, 4000).join("")}…[truncated]`;
          return args ? `${call.name}(${args})` : call.name;
        })
        .join(", ");
      const tag = message.toolCallId
        ? ` tool-result:${message.toolCallId}${message.isError ? " error" : ""}`
        : "";
      const content =
        typeof message.content === "string" ? message.content : String(message.content ?? "");
      return `[${message.role}${calls ? ` → ${calls}` : ""}${tag}] ${content}`;
    })
    .join("\n");
}

/**
 * 从事件流重建历史（纯折叠）：loop/message 追加、loop/condensed 按记录
 * 变换——与实跑路径共用 applyCondensation，保证逐字等价。
 */
export function rebuildHistoryFromEvents(events: readonly SessionEvent[]): UnifiedMessage[] {
  let history: UnifiedMessage[] = [];
  // loop93: null/坏事件跳过（旧口径 event.type 直接抛、整会话恢复失败）。
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || typeof event !== "object") continue;
    if (event.type === EventTypes.LoopMessage) {
      const data = event.data as {
        role: UnifiedMessage["role"];
        content: string;
        reasoningContent?: string;
        reasoningSource?: string;
        thinkingBlocks?: UnifiedMessage["thinkingBlocks"];
        toolCalls?: UnifiedMessage["toolCalls"];
        toolCallId?: string;
        isError?: boolean;
        contentBlocks?: UnifiedMessage["contentBlocks"];
        imageRefs?: string[];
        imageInputMode?: UnifiedMessage["imageInputMode"];
      };
      // loopcont25: 坏事件防御——role/content 形状不对的消息跳过
      // （非串 content 会让 condenser 的 startsWith 直接抛错、
      // 整会话恢复失败）；宁可丢一条坏账，不丢整个会话。
      if (
        !data ||
        (data.role !== "user" && data.role !== "assistant" && data.role !== "tool" && data.role !== "system") ||
        typeof data.content !== "string"
      ) {
        continue;
      }
      // loop93: 可选字段逐项形状校验——坏账原样透传（toolCalls 非
      // 数组、imageRefs 字符串、reasoning 对象）会在适配器/呈现面
      // 二次崩；只保留形状合法的字段。
      const toolCalls = Array.isArray(data.toolCalls)
        ? data.toolCalls
            .filter(
              (call) =>
                call &&
                typeof call === "object" &&
                typeof call.id === "string" &&
                typeof call.name === "string",
            )
            .map((call) => ({
              id: call.id,
              name: call.name,
              arguments:
                call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)
                  ? call.arguments
                  : {},
              ...(typeof call.thoughtSignature === "string"
                ? { thoughtSignature: call.thoughtSignature }
                : {}),
            }))
        : undefined;
      const imageRefs = Array.isArray(data.imageRefs)
        ? data.imageRefs.filter((ref) => typeof ref === "string")
        : undefined;
      history.push({
        role: data.role,
        content: data.content,
        ...(typeof data.reasoningContent === "string" && data.reasoningContent
          ? { reasoningContent: data.reasoningContent }
          : {}),
        ...(typeof data.reasoningSource === "string" && data.reasoningSource
          ? { reasoningSource: data.reasoningSource }
          : {}),
        // 思考块逐块恢复（签名原样）：会话恢复路径不许丢签名，
        // 丢了下一轮回送即断链（批十八 R-9 逐路径钉死）。
        ...(Array.isArray(data.thinkingBlocks)
          ? {
              thinkingBlocks: data.thinkingBlocks
                .filter((block) => block && typeof block.text === "string")
                .map((block) => ({
                  text: block.text,
                  ...(typeof block.signature === "string"
                    ? { signature: block.signature }
                    : {}),
                  ...(typeof block.redactedData === "string"
                    ? { redactedData: block.redactedData }
                    : {}),
                })),
            }
          : {}),
        ...(toolCalls && toolCalls.length ? { toolCalls } : {}),
        ...(typeof data.toolCallId === "string" && data.toolCallId
          ? { toolCallId: data.toolCallId }
          : {}),
        ...(data.isError === true ? { isError: true } : {}),
        ...(Array.isArray(data.contentBlocks)
          ? {
              contentBlocks: data.contentBlocks.filter(
                (block) =>
                  block &&
                  ((block.type === "text" && typeof block.text === "string") ||
                    (block.type === "image-ref" && typeof block.ref === "string")),
              ),
            }
          : {}),
        ...(imageRefs && imageRefs.length ? { imageRefs } : {}),
        ...(data.imageInputMode === "inline" ||
        data.imageInputMode === "vision-first" ||
        data.imageInputMode === "both" ||
        data.imageInputMode === "mention-only"
          ? { imageInputMode: data.imageInputMode }
          : {}),
      });
    } else if (event.type === EventTypes.LoopCondensed) {
      // loopcont25: 压缩记录形状不对（缺 summary/下标非数）时
      // 整条跳过、保留未压历史——坏记录不许把中段压没。
      const rec = event.data as Partial<CondensationRecord> | null;
      if (
        rec &&
        typeof rec.summary === "string" &&
        rec.summary.trim() &&
        Number.isFinite(rec.droppedFrom) &&
        Number.isFinite(rec.droppedTo)
      ) {
        history = applyCondensation(history, rec as CondensationRecord);
      }
    }
  }
  return history;
}

/** 回灌种子缺省回合上限（T-147；2026-12-19 无硬限制批取消
 * 8 回合硬截断）：回合数不限，只受 token 预算约束——短回合
 * 长对话不再被条数掐掉，超预算时整回合从最老丢弃、run 内
 * 再由 condenser 摘要压缩（不是静默消失）。 */
export const SEED_HISTORY_DEFAULT_MAX_TURNS = Number.POSITIVE_INFINITY;
/** 回灌种子缺省 token 上限（T-147）：循环装配按生效压缩阈值
 * 派生（threshold×0.8，给本 run 增长留两成）传入；本常量只作
 * 无阈值信息时的回落，与窗口未知派生阈值 19,200 对齐。 */
export const SEED_HISTORY_DEFAULT_MAX_TOKENS = 19_200;

/**
 * 按回合边界裁剪历史（T-147，纯函数）：一回合＝一条 user 消息及
 * 其后的全部消息（首条 user 之前的消息——如压缩摘要——并入第
 * 一回合）。先取最近 maxTurns 回合，再按估算 token 从最老回合
 * 起整回合丢弃至达上限；最近一回合哪怕单独超限也保留（连续性
 * 优先，超限由 run 内 condenser/预算闸处理）。
 */
export function trimHistoryToRecentTurns(
  messages: readonly UnifiedMessage[],
  maxTurns: number,
  maxTokens: number,
  estimateOptions: EstimateOptions = {},
): UnifiedMessage[] {
  // loop93: 坏上限消毒——maxTurns NaN 旧口径全留、maxTokens NaN
  // 预算闸失效全留；回合 NaN 回不限（token 闸仍在）、token 坏值
  // 回 0（只保最近回合+摘要）、小数向下取整。
  const turnsCap = Number.isNaN(maxTurns)
    ? Number.POSITIVE_INFINITY
    : Math.floor(maxTurns);
  const tokensCap =
    maxTokens === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : Number.isFinite(maxTokens)
        ? Math.max(0, Math.floor(maxTokens))
        : 0;
  if (!messages.length || turnsCap <= 0) return [];
  // loopcont25: 压缩摘要占位（role=user）此前自成一回合，token
  // 裁剪从最老回合丢起时会把摘要整段丢弃——被压掉的全部中段
  // 记忆随之静默消失，与 condenser「摘要锚点不许改写/丢弃」
  // 纪律相悖。摘要占位抽出钉在最前、永不参与裁剪（与最近回合
  // 同为连续性优先）；其余消息照旧按回合裁。
  // 无需裁剪时原序返回（摘要占位不无故挪位）。
  if (
    (!Number.isFinite(turnsCap) || turnsCap >= messages.length) &&
    estimateMessagesTokens(messages, estimateOptions) <= tokensCap
  ) {
    return [...messages];
  }
  // loop93: 摘要占位恒为 role=user（condenser 铸造）；assistant/
  // tool 正文引用标记开头旧口径也被永久钉住、永不裁剪可堆叠。
  const pinned = messages.filter(
    (message) =>
      message.role === "user" &&
      typeof message.content === "string" &&
      message.content.startsWith(SUMMARY_MARKER),
  );
  const rest = messages.filter((message) => !pinned.includes(message));
  const turns: UnifiedMessage[][] = [];
  for (const message of rest) {
    if (message.role === "user" || turns.length === 0) turns.push([message]);
    else turns[turns.length - 1]!.push(message);
  }
  let selected = Number.isFinite(turnsCap) ? turns.slice(-turnsCap) : [...turns];
  while (
    selected.length > 1 &&
    estimateMessagesTokens([...pinned, ...selected.flat()], estimateOptions) > tokensCap
  ) {
    selected = selected.slice(1);
  }
  return [...pinned, ...selected.flat()];
}

/**
 * 跨回合历史种子（T-147）：从会话事件账折叠先前回合原文并裁剪，
 * 产出可直接作 run 历史种子的消息列。种子副本剥除思考块/推理
 * 内容/图片引用/内容块（U4）——思考签名是上一条上游链的产物、
 * 跨 run 重放会断链，陈图也不许每回合重送（正文、工具调用与
 * 结果原样保留）；isError 是结果事实、跨回合保留。
 * 种子只入内存历史、不重复落账：原文事件已在账，回放/恢复面
 * （rebuildHistoryFromEvents）仍是单一事实源。
 */
export function seedHistoryFromEvents(
  events: readonly SessionEvent[],
  caps?: { maxTurns?: number; maxTokens?: number; tokenizerClass?: TokenizerClass },
): UnifiedMessage[] {
  const maxTurns = caps?.maxTurns ?? SEED_HISTORY_DEFAULT_MAX_TURNS;
  const maxTokens = caps?.maxTokens ?? SEED_HISTORY_DEFAULT_MAX_TOKENS;
  const rebuilt = rebuildHistoryFromEvents(events);
  return trimHistoryToRecentTurns(rebuilt, maxTurns, maxTokens, {
    ...(caps?.tokenizerClass ? { tokenizerClass: caps.tokenizerClass } : {}),
  }).map((message) => {
    if (
      message.reasoningContent === undefined &&
      message.reasoningSource === undefined &&
      message.thinkingBlocks === undefined &&
      message.contentBlocks === undefined &&
      message.imageRefs === undefined &&
      message.imageInputMode === undefined
    ) {
      return message;
    }
    const copy: UnifiedMessage = { role: message.role, content: message.content };
    // loop93: toolCalls 深拷贝（JSON 往返，失败回浅拷贝）——种子与
    // 重建历史共享引用时改种子参数会污染事实源副本。
    if (message.toolCalls) {
      try {
        copy.toolCalls = JSON.parse(JSON.stringify(message.toolCalls)) as typeof message.toolCalls;
      } catch {
        copy.toolCalls = message.toolCalls.map((call) => ({ ...call }));
      }
    }
    if (message.toolCallId) copy.toolCallId = message.toolCallId;
    if (message.isError) copy.isError = true;
    return copy;
  });
}
