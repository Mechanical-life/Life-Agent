// 回访回顾生成件（T-29 B8，源 Aru 走查「时间感知强化」）：
// 用户离开够久（缺省 2 小时）再回来时，先用小模型把上次的进度
// 生成一段回顾——帮用户（也帮主模型）接上断点。两条口径钉死：
//   1. **回顾不作消息**：产物是一个独立的回顾件（presentation:
//      "recap-note"），由呈现层以卡片/注记形态展示，永不写进
//      对话历史当一条消息——不污染上下文、不冒充任何一方发言；
//   2. **成本明示**：生成回顾要多烧一次模型请求，产物里带
//      extraModelCalls 与 costDisclosure 字段明说，不许静默花钱。
// 纪律同记忆层其余组件：永不抛错（失败收敛为 unavailable，
// 调用方据此直接正常开场），内容只来自调用方给的上下文
// （召回文本/上次会话摘要），不许编造上下文之外的进展。

import type { MemoryModelPort } from "./extract.js";

export const RECAP_TEMPLATE_VERSION = "recap-template-v1";

/** 缺省触发间隔：离开满 2 小时才值得花一次请求生成回顾。 */
export const DEFAULT_RECAP_GAP_MS = 2 * 3600 * 1000;

const MAX_CONTEXT_CHARS = 6000;
const MAX_RECAP_CHARS = 1000;

export const RECAP_SYSTEM_PROMPT = [
  `[return-recap ${RECAP_TEMPLATE_VERSION}] You write a short "welcome back" recap for a user returning to an agent after a long absence.`,
  "Using ONLY the context provided, summarize in 2-4 sentences: what was being worked on, what state it was left in, and what the natural next step is.",
  "Write in the second person, in the language the context is mostly written in. Do not invent progress, results, or facts that are not in the context. Do not greet, do not ask questions, output only the recap text.",
].join("\n");

export type RecapOutcome =
  | { kind: "skip"; reason: "below-threshold" | "no-context"; gapMs: number }
  | { kind: "unavailable"; reason: "model-error" | "empty-output"; gapMs: number }
  | {
      kind: "recap";
      text: string;
      gapMs: number;
      /** 成本明示：本件多烧的模型请求数（恒为 1，写进产物不许省）。 */
      extraModelCalls: 1;
      /** 成本明示的人话注记（呈现层原样展示）。 */
      costDisclosure: string;
      /** 呈现形态：独立回顾注记，永不作对话消息。 */
      presentation: "recap-note";
      templateVersion: string;
    };

export interface ReturnRecapOptions {
  model: MemoryModelPort;
  /** 触发间隔（毫秒）；缺省 2 小时。 */
  gapThresholdMs?: number;
}

export class ReturnRecapGenerator {
  private readonly model: MemoryModelPort;
  private readonly gapThresholdMs: number;

  constructor(options: ReturnRecapOptions) {
    this.model = options.model;
    this.gapThresholdMs = options.gapThresholdMs ?? DEFAULT_RECAP_GAP_MS;
  }

  /**
   * 按间隔判定并按需生成（永不抛错）：间隔未到/无上下文→skip，
   * 模型失败/空输出→unavailable，成功→recap 件（带成本明示）。
   * contextText 由调用方组装（召回文本＋上次会话摘要等），本件
   * 只消费、不取数——离开多久、上下文是什么都是调用方的事实。
   */
  async maybeRecap(input: {
    botId: string;
    sessionId: string;
    /** 上次活跃时刻（epoch 毫秒）；null＝从未来过（无可回顾）。 */
    lastActiveAt: number | null;
    now: number;
    contextText: string;
  }): Promise<RecapOutcome> {
    const gapMs = input.lastActiveAt === null ? 0 : Math.max(0, input.now - input.lastActiveAt);
    if (input.lastActiveAt === null || !input.contextText.trim()) {
      return { kind: "skip", reason: "no-context", gapMs };
    }
    if (gapMs < this.gapThresholdMs) {
      return { kind: "skip", reason: "below-threshold", gapMs };
    }
    let text: string;
    try {
      const result = await this.model.complete({
        sessionId: input.sessionId,
        messages: [
          { role: "system", content: RECAP_SYSTEM_PROMPT },
          {
            role: "user",
            content: `Context from before the break:\n${input.contextText.slice(0, MAX_CONTEXT_CHARS)}`,
          },
        ],
      });
      text = (result.text ?? "").trim();
    } catch {
      return { kind: "unavailable", reason: "model-error", gapMs };
    }
    if (!text) return { kind: "unavailable", reason: "empty-output", gapMs };
    const hours = Math.max(1, Math.round(gapMs / 3600000));
    return {
      kind: "recap",
      text: text.slice(0, MAX_RECAP_CHARS),
      gapMs,
      extraModelCalls: 1,
      costDisclosure: `You were away about ${hours}h — this recap was generated with 1 extra model request.`,
      presentation: "recap-note",
      templateVersion: RECAP_TEMPLATE_VERSION,
    };
  }
}
