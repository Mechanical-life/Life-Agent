// 能力槽位运行时接线（T-26 转交项 6）：槽位指派此前只有解析面
// （FunctionalRouter），运行时无人消费——指派存得下、用不上。
// 本分发器是运行时单一关口：调用方按槽位（生图/视频/语音/OCR/
// 向量/搜索）发起，分发器先经路由器解析出指派（哪家、哪个模型、
// 哪个端点），再交给该槽位登记的执行器真正执行。
// 纪律（沿 slots.ts 口径）：未指派响亮报错，绝不静默回落聊天
// 模型；指派了但本装配没有执行器，同样响亮报错——两种「用不上」
// 都要在调用点显形，不许装作能用。

import { FunctionalRouter, type CapabilitySlot, type SlotResolution } from "./slots.js";

export class FunctionalDispatchError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FunctionalDispatchError";
    this.code = code;
  }
}

/** 槽位执行器：拿到解析结果（供应商/模型/端点）与输入，产出结果。装配侧按其传输面登记。 */
export type FunctionalExecutor = (
  resolution: SlotResolution,
  input: unknown,
) => Promise<unknown>;

export class FunctionalDispatcher {
  private readonly router: FunctionalRouter;
  private readonly executors = new Map<CapabilitySlot, FunctionalExecutor>();

  constructor(router: FunctionalRouter) {
    this.router = router;
  }

  /** 登记（或替换）某槽位的执行器。 */
  register(slot: CapabilitySlot, executor: FunctionalExecutor): this {
    this.executors.set(slot, executor);
    return this;
  }

  registered(slot: CapabilitySlot): boolean {
    return this.executors.has(slot);
  }

  /** 只解析不执行（设置面/诊断面用）：未指派返回 undefined。 */
  resolve(slot: CapabilitySlot): SlotResolution | undefined {
    return this.router.resolve(slot);
  }

  /** 全部槽位的解析一览（设置面用）。 */
  resolveAll(): Partial<Record<CapabilitySlot, SlotResolution>> {
    return this.router.resolveAll();
  }

  async dispatch<I, O>(slot: CapabilitySlot, input: I): Promise<{ resolution: SlotResolution; output: O }> {
    const resolution = this.router.resolve(slot);
    if (!resolution) {
      throw new FunctionalDispatchError(
        "slot-unassigned",
        `capability slot "${slot}" has no model assigned — assign one in the provider capability slots first (functional slots never fall back to the chat model)`,
      );
    }
    const executor = this.executors.get(slot);
    if (!executor) {
      throw new FunctionalDispatchError(
        "slot-executor-missing",
        `capability slot "${slot}" is assigned to ${resolution.providerId}/${resolution.model} but this assembly has no executor wired for that slot`,
      );
    }
    const output = (await executor(resolution, input)) as O;
    return { resolution, output };
  }
}
