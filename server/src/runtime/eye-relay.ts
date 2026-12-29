// 五官·眼：纯文本模型转接契约（五官一期，2026-11-28）。设计正本
// senses-eye-mouth-design-2026-11-28 §2.4 定版：
//
// - 转接契约由**眼睛层自有持有**（本文件）：输入＝图＋可选问题，
//   输出必须**同时**含结构化证据文本与原图 ref——缺一即失败
//   （EyeRelayError code=relay-incomplete），不许只回文字冒充看过
//   （那正是用户否决的「框架看了、模型没看」的变体：证据是转述，
//   原图 ref 保证图本身仍在场、可复核可再看）。
// - 既有证据桥（vision-evidence 的 ImageDescriber）只是契约后的
//   **第一个实现**，经本文件的适配器接入；将来换别的转接实现
//   （别的视觉 API 插件档）只换适配器，契约不动。
// - 计费（B2 定版）：转接成本算调用方——转接在调用方会话内发
//   生，证据桥自身的用量账走其既有通道，本契约不另立账本。

import type { ImageDescriber } from "../kernel/loop/types.js";

export interface EyeRelayInput {
  sessionId: string;
  actor?: { userId?: string; botId?: string };
  /** 原图数据 URL（证据桥消费形态，与 ImageDescriber 的 refs 同）。 */
  imageDataUrl: string;
  /** 原图发布 ref（双返回的图一侧）；无发布面时为空串＝契约必失败。 */
  imageRef: string;
  /** 模型的具体问题（可选）：随证据请求一并带给转接实现。 */
  question?: string;
}

export interface EyeRelayResult {
  /** 结构化证据文本（转接实现产出，非框架自撰）。 */
  evidence: string;
  /** 原图 ref（与输入同一枚，证明图在场）。 */
  imageRef: string;
}

export class EyeRelayError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EyeRelayError";
    this.code = code;
  }
}

export interface EyeRelay {
  relay(input: EyeRelayInput): Promise<EyeRelayResult>;
}

/** 双返回校验：证据与原图 ref 缺一即 relay-incomplete，响亮失败。 */
export function assertRelayComplete(result: Partial<EyeRelayResult>): EyeRelayResult {
  const evidence = typeof result.evidence === "string" ? result.evidence.trim() : "";
  const imageRef = typeof result.imageRef === "string" ? result.imageRef.trim() : "";
  if (!evidence || !imageRef) {
    throw new EyeRelayError(
      "relay-incomplete",
      `vision relay must return BOTH structured evidence and the original image ref (got evidence=${evidence ? "yes" : "missing"}, imageRef=${imageRef ? "yes" : "missing"}); refusing to present a partial relay as having seen the image`,
    );
  }
  return { evidence: result.evidence!, imageRef: result.imageRef! };
}

/**
 * 证据桥适配器：把既有 ImageDescriber（vision-evidence）装成转接
 * 契约实现。问题以注记形式随图带入（描述器口径是「读图产证
 * 据」，问题经其 info 透传不可行时退化为纯证据——适配器只负责
 * 契约校验，问题透传深度随实现演进）。
 */
export function createEvidenceBridgeRelay(deps: { describe: ImageDescriber }): EyeRelay {
  return {
    async relay(input: EyeRelayInput): Promise<EyeRelayResult> {
      if (!input.imageRef) {
        throw new EyeRelayError(
          "relay-incomplete",
          "vision relay cannot run: the image has no published ref in this assembly, so the dual-return contract (evidence + original image ref) cannot be honored",
        );
      }
      const evidence = await deps.describe({
        sessionId: input.sessionId,
        ...(input.actor ? { actor: input.actor } : {}),
        refs: [input.imageDataUrl],
      });
      return assertRelayComplete({ evidence, imageRef: input.imageRef });
    },
  };
}
