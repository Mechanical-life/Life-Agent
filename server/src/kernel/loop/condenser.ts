// 压缩器 Condenser（批 4；OpenHands 设计借鉴，台账 #15 只借设计）：
// 保头保尾＋中间摘要。压缩决策**记为事件**（loop/condensed 存
// CondensationRecord 全量），回放时以 applyCondensation 对同一历史做
// 同一变换、逐字复现——压缩不是一次性的上下文手术，而是日志里可
// 重演的状态迁移。边界纪律：头尾切口不得把「助手工具调用」与它的
// 「工具结果」拆开（拆开的历史喂给任何一家模型都会错乱）。
import type { UnifiedMessage } from "../../access/types.js";
import {
  estimateMessagesTokens,
  type EstimateOptions,
} from "../../access/token-estimate.js";

export const SUMMARY_MARKER = "[context-summary]";

/**
 * 摘要框定语硬不变量（T-84 工作批一，源 dev-platform-learning 题 1 的
 * Hermes 生产事故实证）：压缩摘要的措辞是行为指令不是注释——Hermes
 * 曾因框定语只讲「这是背景、勿重做旧任务」，模型连着 7 轮只叙述不
 * 调工具。本不变量把两义钉死在每一份摘要占位里、永不改写：①工具
 * 保持全功能可用；②摘要只是上下文替换、不是能力变更（且旧工作已
 * 完成、勿重做）。summaryMessage 是唯一拼装点，回归测试钉死其
 * 逐字包含本常量。
 */
export const SUMMARY_FRAMING_INVARIANT =
  "This summary is a context replacement only — it does not change your capabilities in any way. Your tools remain fully active and available: keep calling them exactly as before. Everything described in the summary is already done; do not redo it.";

export interface CondensationRecord {
  /** 被压区间在压缩前历史中的下标范围 [droppedFrom, droppedTo)。 */
  droppedFrom: number;
  droppedTo: number;
  headKept: number;
  tailKept: number;
  /** 摘要正文（由模型生成、随事件落盘，回放直接使用不再重算）。 */
  summary: string;
  tokensBefore: number;
  tokensAfter: number;
  /**
   * 被压区间里出现的旁路引用（W2-15，只增可选）：确定性提取、随
   * 记录落盘；同一批 refs 已以附录行拼进 summary 正文（回放逐字
   * 复现），本字段只是账面副本，供读面免解析正文。
   */
  bypassRefs?: string[];
}

/** 旁路引用形状（W2-15）：out-＋16 位十六进制（内容寻址 sha 前缀）。 */
// loop92: 前后不得紧贴词字符/连字符——旧 \b 口径把更长 id
// "out-<16hex>-extra" 截出假引用（取回必 miss 还误导模型）。
export const BYPASS_REF_PATTERN = /(?<![0-9A-Za-z-])out-[0-9a-f]{16}(?![0-9A-Za-z-])/g;

/**
 * 从一段文本里确定性提取旁路引用（去重保序）。只认形状不认语义：
 * 用户文本里偶合的同形串被误收无害（取回仍过作用域校验）。
 */
export function extractBypassRefs(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(BYPASS_REF_PATTERN)) seen.add(match[0]);
  return [...seen];
}

/** 摘要在历史中的占位消息（动态区，不进前缀）。框定语恒含硬不变量。 */
/** 真摘要占位前缀（summaryMessage 唯一拼装点）。loop92: plan 的
 * 锚点排除只认完整前缀——旧口径只认 "[context-summary]" 标记，
 * 用户消息引用该词即被永久钉在压缩区间外（可堆叠堵死压缩）。 */
export const SUMMARY_MESSAGE_PREFIX = `${SUMMARY_MARKER} The following summarizes an earlier part of this conversation that was condensed to save context. Treat it as established fact about what already happened. ${SUMMARY_FRAMING_INVARIANT}\n`;

export function summaryMessage(summary: string): UnifiedMessage {
  return {
    role: "user",
    content: `${SUMMARY_MESSAGE_PREFIX}${summary}`,
  };
}

/**
 * 按记录对历史做压缩变换（纯函数）：回放与实跑共用同一实现，保证
 * 「压缩后继续对话」与「从日志重建」得到逐字一致的历史。
 */
export function applyCondensation(
  history: readonly UnifiedMessage[],
  record: CondensationRecord,
): UnifiedMessage[] {
  // loopcont25: 回放面防御——记录来自事件账，坏下标（负数/越界/
  // from>to/非整数）钳到合法区间，summary 非串按空串；宁可少压
  // 不可因一条坏记录把整段历史 slice 错位丢弃。
  // loop92: 记录整体坏（null/下标 NaN/空区间）原样回历史——旧口径
  // NaN 下标钳 0 后把摘要插到队首且一条不丢，重复注入假记忆。
  if (!record || typeof record !== "object") return [...history];
  if (!Number.isFinite(record.droppedFrom) || !Number.isFinite(record.droppedTo)) {
    return [...history];
  }
  const clamp = (n: number): number =>
    Math.min(history.length, Math.max(0, Math.trunc(n)));
  const from = clamp(record.droppedFrom);
  const to = Math.max(from, clamp(record.droppedTo));
  if (to <= from) return [...history];
  const head = history.slice(0, from);
  const tail = history.slice(to);
  const summary = typeof record.summary === "string" ? record.summary : "";
  return [...head, summaryMessage(summary), ...tail];
}

export interface CondenserOptions {
  /** 触发阈值：历史估算 token 超过此值才考虑压缩（U3 起由装配
   * 侧按模型窗口派生，见 deriveMaxHistoryTokens；显式传参仍覆盖）。 */
  maxHistoryTokens: number;
  /** 头部保留条数（默认 2：任务＋首轮）。 */
  headKeep?: number;
  /** 尾部保留条数（默认 6）。 */
  tailKeep?: number;
  /** 中间至少要有这么多条才值得压（默认 4）。 */
  minMiddle?: number;
  /** token 口径类别（能力证据派生，U3）：估算分段口径依据。 */
  tokenizerClass?: EstimateOptions["tokenizerClass"];
}

/** 切口对齐：把 [from,to) 修正到不拆开工具调用/结果对的位置。 */
function alignCut(
  history: readonly UnifiedMessage[],
  from: number,
  to: number,
): { from: number; to: number } {
  // 头切口：若 head 最后一条是带 toolCalls 的 assistant，向后吞掉它的
  // 连续 tool 结果（这些结果属于头部轮次，不该被压进摘要）。
  while (
    from > 0 &&
    from < history.length &&
    history[from - 1]!.role === "assistant" &&
    (history[from - 1]!.toolCalls?.length ?? 0) > 0 &&
    history[from]!.role === "tool"
  ) {
    from++;
  }
  // 尾切口：若 tail 首条是 tool 结果，向前吞掉发出调用的 assistant。
  while (to > 0 && to < history.length && history[to]!.role === "tool") {
    to--;
  }
  return { from, to };
}

export class Condenser {
  private readonly options: Required<Omit<CondenserOptions, "tokenizerClass">> & {
    tokenizerClass?: EstimateOptions["tokenizerClass"];
  };

  /** 生效阈值只读口（W2-13 健康度分母：框架自有的 operative 上限）。 */
  get maxHistoryTokens(): number {
    return this.options.maxHistoryTokens;
  }

  /**
   * 只收紧不放宽（T-230 U3 双家复核采纳）：failover 到小窗口
   * 模型时按 served 窗口派生值收紧阈值，防链首大窗口阈值把
   * 小窗口模型喂爆。放宽请求忽略——阈值回涨靠下一 run 装配。
   */
  tightenMaxHistoryTokens(limit: number): number {
    if (Number.isFinite(limit) && limit > 0 && limit < this.options.maxHistoryTokens) {
      // loop92: limit=0.5 旧口径 floor 成 0＝force 全压；至少留 1。
      this.options.maxHistoryTokens = Math.max(1, Math.floor(limit));
    }
    return this.options.maxHistoryTokens;
  }

  constructor(options: CondenserOptions) {
    // loop92: 配置消毒——NaN 阈值旧口径 plan 恒真（小历史也压）、
    // NaN headKeep 产 NaN 切口、负 tailKeep 切口越过历史尾
    // （droppedTo>length）。阈值坏按 0（force 口径，宁压不爆窗，
    // 与 stall force 传 0 同语义）；条数坏回默认、负数钳 0。
    const count = (value: number | undefined, fallback: number): number =>
      value === undefined
        ? fallback
        : Number.isFinite(value)
          ? Math.max(0, Math.trunc(value))
          : value === Number.POSITIVE_INFINITY
            ? Number.MAX_SAFE_INTEGER
            : fallback;
    this.options = {
      maxHistoryTokens:
        Number.isFinite(options.maxHistoryTokens) && options.maxHistoryTokens > 0
          ? options.maxHistoryTokens
          : 0,
      headKeep: count(options.headKeep, 2),
      tailKeep: count(options.tailKeep, 6),
      minMiddle: count(options.minMiddle, 4),
      ...(options.tokenizerClass ? { tokenizerClass: options.tokenizerClass } : {}),
    };
  }

  private estimateOptions(): EstimateOptions {
    return this.options.tokenizerClass
      ? { tokenizerClass: this.options.tokenizerClass }
      : {};
  }

  /**
   * 规划一次压缩：历史未超阈值或中间段太短时返回 null；否则返回切口。
   * 摘要生成由调用方（循环）经 summarize 回调完成后再组装记录。
   * estimateScale＝usage 回读锚定校准乘子（U3，循环维护）：真实
   * input usage 与估算的比值 EMA，判定按校准后估算走；缺省 1。
   */
  plan(
    history: readonly UnifiedMessage[],
    estimateScale = 1,
  ): { droppedFrom: number; droppedTo: number } | null {
    // loop92: estimateScale 坏值（NaN 恒压 / 负数与 0 永不压爆窗）
    // 回 1——校准乘子只许有限正数。
    const scale =
      Number.isFinite(estimateScale) && estimateScale > 0 ? estimateScale : 1;
    if (
      estimateMessagesTokens(history, this.estimateOptions()) * scale <=
      this.options.maxHistoryTokens
    ) {
      return null;
    }
    const head = Math.min(this.options.headKeep, history.length);
    const tail = Math.min(this.options.tailKeep, history.length - head);
    // G-16 红线：首轮（任务锚）永不进压缩区间——哪怕 headKeep 配成 0；
    // 紧贴头部的既有摘要占位是先前锚点的载体，同样排除在选材之外
    // （二次压缩只许压占位之后的新增中段，不许改写锚点载体本身）。
    let from = Math.max(head, Math.min(1, history.length));
    while (
      from < history.length &&
      typeof history[from]!.content === "string" &&
      history[from]!.content.startsWith(SUMMARY_MESSAGE_PREFIX)
    ) {
      from++;
    }
    let to = history.length - tail;
    if (to - from < this.options.minMiddle) return null;
    const aligned = alignCut(history, from, to);
    from = aligned.from;
    to = aligned.to;
    // loop92: 对齐后区间可缩到 minMiddle 以下（尾部整段 tool 结果
    // 时只剩 1 条）——旧口径仍发摘要调用压 1 条，摘要占位比原文
    // 还长、纯烧钱。minMiddle 是对齐后的下限。
    if (to - from < Math.max(1, this.options.minMiddle)) return null;
    return { droppedFrom: from, droppedTo: to };
  }

  /** 组装完整记录（摘要已生成时调用），并算出压缩后 token。 */
  buildRecord(
    history: readonly UnifiedMessage[],
    cut: { droppedFrom: number; droppedTo: number },
    summary: string,
  ): CondensationRecord {
    // 旁路引用防丢（W2-15，设计 §三 R-6）：被压区间里的旁路引用是
    // 模型取回全文的唯一入口，模型摘要提不提不可控——在此确定性
    // 提取并以附录行拼进摘要正文。附录在建记录时入 summary，
    // applyCondensation 回放逐字复现，纪律不破。
    // loop92: cut 先钳进历史区间（负/越界旧口径 slice 错位、
    // tailKept 可为负）；引用提取含 toolCalls 参数——引用只出现在
    // 工具参数里时旧口径漏收，压缩后取回入口永久丢失。
    const clampCut = (n: number): number =>
      Number.isFinite(n) ? Math.min(history.length, Math.max(0, Math.trunc(n))) : 0;
    const droppedFrom = clampCut(cut?.droppedFrom);
    const droppedTo = Math.max(droppedFrom, clampCut(cut?.droppedTo));
    const droppedText = history
      .slice(droppedFrom, droppedTo)
      .map((m) => {
        let text = typeof m.content === "string" ? m.content : "";
        if (m.toolCalls?.length) {
          try {
            text += "\n" + JSON.stringify(m.toolCalls);
          } catch {
            // 参数循环引用：跳过参数面，正文引用照收。
          }
        }
        return text;
      })
      .join("\n");
    const bypassRefs = extractBypassRefs(droppedText);
    const finalSummary =
      bypassRefs.length > 0
        ? `${summary}\n[condensed tool outputs remain retrievable by reference: ${bypassRefs.join(", ")} — use output_search / output_read]`
        : summary;
    const record: CondensationRecord = {
      droppedFrom,
      droppedTo,
      headKept: droppedFrom,
      tailKept: history.length - droppedTo,
      summary: finalSummary,
      tokensBefore: estimateMessagesTokens(history, this.estimateOptions()),
      tokensAfter: 0,
      ...(bypassRefs.length > 0 ? { bypassRefs } : {}),
    };
    record.tokensAfter = estimateMessagesTokens(
      applyCondensation(history, record),
      this.estimateOptions(),
    );
    return record;
  }
}

/**
 * 给摘要模型的指令（循环用它调引擎生成摘要；锚点保留靠这段约束）。
 * 批十七（C-24 先决条件 5 的分步落形）：任务目标与约束、文件状态
 * 已由槽位块以结构化权威副本承载（见 slot-table.ts），从本指令的
 * 保全清单移出，摘要回归叙事与 why；决定与理由暂留——decisions
 * 组尚无确定性写入者，待其结构化通道落地后再移（见批十七报告）。
 */
export const SUMMARY_INSTRUCTION =
  "Summarize the following conversation segment for a coding agent that will continue the task with only your summary as memory of this segment. The current task goal, constraints and file states are carried separately in the session state block and remain available verbatim — do not spend summary space restating them. Preserve exactly: decisions made and why; errors encountered and how they were resolved; any identifiers, commands and test outcomes mentioned. Drop pleasantries and superseded attempts. Be concise but complete.";
