// ModelEngine 的生产实现：经自研网关出网（批 2 网关是上层唯一出网
// 面——路由/failover/预算/计费/日志都在那一层，循环不绕过它）。
//
// 归因通路（503 真兜底批）：网关每次成功都产出 servedBy——此前
// 本层只取 result 把它丢弃，run/事件/快照全无「经哪条跑完」。现
// 改为逐调用记录归因，循环以 markAttribution/runAttributionSince
// 按 run 窗口读取：fallbackUsed 的判定式写死为「实际 served 的
// 条目 id ≠ 链首条目 id」（同条目换钥不算切了通道）。
import { AccessError } from "../../access/index.js";
import type { UnifiedRequest, UnifiedResult } from "../../access/types.js";
import {
  chainEntryId,
  type CallContext,
  type ChainEntry,
  type Gateway,
  type ServedBy,
} from "../../gateway/gateway.js";
import { classifyFailure, type FailureClass } from "./failure-class.js";
import type { EngineRunAttribution, ModelEngine } from "./types.js";

export interface GatewayEngineOptions {
  gateway: Gateway;
  /** 归属三元组（网关 fail-closed 的硬要求）。 */
  attribution: { userId: string; botId: string; runId: string };
  /** 路由链（缺省由网关构造期路由决定）。 */
  chain?: ChainEntry[];
  /** 引擎标识覆盖（缺省由链首条目拼成）。 */
  id?: string;
}

interface AttributionRecord {
  servedBy: ServedBy;
  fallbackUsed: boolean;
  fallbackReason?: FailureClass;
}

export class GatewayModelEngine implements ModelEngine {
  readonly id: string;
  private readonly gateway: Gateway;
  private readonly attribution: GatewayEngineOptions["attribution"];
  private readonly chain: ChainEntry[] | undefined;
  private readonly records: AttributionRecord[] = [];

  constructor(options: GatewayEngineOptions) {
    this.gateway = options.gateway;
    this.attribution = options.attribution;
    this.chain = options.chain;
    const head = options.chain?.[0];
    this.id =
      options.id ?? (head ? `${head.vendor}/${head.track}/${head.model}` : "gateway/unknown");
  }

  /** 链首条目的有效 id（判定式的左值；无钉链时无从判定，恒不算兜底）。 */
  private headEntryId(): string | undefined {
    const head = this.chain?.[0];
    return head ? chainEntryId(head, 0) : undefined;
  }

  private record(servedBy: ServedBy): void {
    const headId = this.headEntryId();
    const fallbackUsed = headId !== undefined && servedBy.entryId !== headId;
    this.records.push({
      servedBy,
      fallbackUsed,
      ...(fallbackUsed && servedBy.priorError
        ? {
            fallbackReason: classifyFailure(
              new AccessError(servedBy.priorError.code, "", {
                ...(servedBy.priorError.status !== undefined
                  ? { status: servedBy.priorError.status }
                  : {}),
              }),
            ),
          }
        : {}),
    });
  }

  markAttribution(): number {
    return this.records.length;
  }

  runAttributionSince(mark: number): EngineRunAttribution | undefined {
    const window = this.records.slice(mark);
    if (window.length === 0) return undefined;
    const last = window[window.length - 1]!;
    const firstFallback = window.find((record) => record.fallbackUsed);
    return {
      servedBy: last.servedBy,
      fallbackUsed: firstFallback !== undefined,
      ...(firstFallback?.fallbackReason
        ? { fallbackReason: firstFallback.fallbackReason }
        : {}),
    };
  }

  async complete(request: UnifiedRequest): Promise<UnifiedResult> {
    const ctx: CallContext = {
      ...this.attribution,
      sessionId: request.sessionId,
    };
    const { result, servedBy } = this.chain
      ? await this.gateway.chatWithChain(request, ctx, this.chain)
      : await this.gateway.chat(request, ctx);
    this.record(servedBy);
    // 用量方言随 served 条目盖到 result 上：循环侧归一（totals/
    // costUsd）据此与网关账本同口径（用量口径批）。
    if (servedBy.usageDialect) result.usageDialect = servedBy.usageDialect;
    // served 形态随结果盖章（T-230 U2 R3）：循环据此发现 failover
    // 异形态并切换消费口径；缺席＝形态未知，循环维持装配形态。
    if (servedBy.executionForm) result.executionForm = servedBy.executionForm;
    // served 模型键随结果盖章（T-230 U3）：估算锚定按模型族维护。
    result.servedModelKey = `${servedBy.vendor}/${servedBy.track}/${servedBy.model}`;
    if (servedBy.contextWindowTokens !== undefined) {
      result.servedContextWindowTokens = servedBy.contextWindowTokens;
    }
    return result;
  }

  /**
   * 流式口（批 5 修复批）：经网关 chatStream(/WithChain) 逐块消费——增量
   * 交 sink、done 块的结果即返回值。失败语义继承网关流式纪律：首块前可
   * 切换、已出流不切换整轮报错（在此即抛出，sink 已收的增量不回收）。
   * 归因随 done 块的 servedBy 回传（网关在 done 块挂载，见 gateway.ts）。
   */
  async stream(
    request: UnifiedRequest,
    sink: (chunk: { type: "text-delta" | "reasoning-delta"; text: string }) => void,
  ): Promise<UnifiedResult> {
    const ctx: CallContext = {
      ...this.attribution,
      sessionId: request.sessionId,
    };
    const chunks = this.chain
      ? this.gateway.chatStreamWithChain(request, ctx, this.chain)
      : this.gateway.chatStream(request, ctx);
    let final: UnifiedResult | undefined;
    for await (const chunk of chunks) {
      if (chunk.type === "done") {
        final = chunk.result;
        if (chunk.servedBy) {
          this.record(chunk.servedBy);
          if (chunk.servedBy.usageDialect) final.usageDialect = chunk.servedBy.usageDialect;
          if (chunk.servedBy.executionForm) final.executionForm = chunk.servedBy.executionForm;
          final.servedModelKey =
            `${chunk.servedBy.vendor}/${chunk.servedBy.track}/${chunk.servedBy.model}`;
          if (chunk.servedBy.contextWindowTokens !== undefined) {
            final.servedContextWindowTokens = chunk.servedBy.contextWindowTokens;
          }
        }
      } else if (chunk.type === "text-delta" || chunk.type === "reasoning-delta") {
        sink({ type: chunk.type, text: chunk.text });
      }
    }
    if (!final) throw new Error("gateway stream ended without a done chunk");
    return final;
  }
}
