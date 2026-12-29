// 双层打转检测（批 4；调研 R4 §6.1 D15）：
// - 规则层：逐字重复动作（同工具＋同参数＋同结果）连环、或同工具同
//   报错码连环——确定性判定，零模型成本，第一道防线；
// - 法官层：LLM 读最近动作轨迹判语义打转（参数在变、目标没进展）。
// 处置（循环执行）：首次命中先干预（压缩＋注入纠偏消息）重试一轮，
// 再次命中熔断停机、进待处置状态——不停滞空转，也不静默放弃。
// 审计跟进批（T-25）规则层补第三条：杂异连败——工具/错误码各不相同
// 但连续全部失败。前两条规则按「同」计数，杂异连败时签名与错误键
// 每步都变、计数恒为 1、永不命中（SA 审计第 4 条在 SA 侧的同构缺
// 口：failStreak 只劝改不硬停）。新增连续失败计数（不论工具/错误
// 码，出现 ok 即清零）达阈值即裁决，处置走既有干预→熔断链。
import { parseJsonObjectOutput } from "../../access/json-output.js";
import { stableStringify } from "../../tools/validate.js";
import { flooredIntAtLeast } from "../../runtime/int-option.js"; /* D141 */
import { booleanValue } from "../../runtime/boolean-value.js"; /* D209 */
import type { ModelEngine } from "./types.js";

export interface ActionTraceEntry {
  step: number;
  tool: string;
  /** 参数的规范化摘要（完整参数经 argsDigest 关联日志，不在此重复存）。 */
  argsDigest: string;
  argsPreview: string;
  status: "ok" | "error" | "denied";
  code?: string;
  /**
   * 运行级失败标记（T-84 批十六，H2-07）：形如 "[ERROR] exit code 1"
   * ——执行载体非零退出/超时/信号/内存超限时由循环据 outcome 的
   * runFailure 字段落此标记，status 仍可为 ok（非零退出是可自纠
   * 回执）。轨迹消费者（法官/编辑者）必须先看到本标记再读其余
   * 字段，不许靠解析工具输出正文的页脚推断失败（上游 #122：
   * 超时被误读成自停的教训）。
   */
  runError?: string;
}

export interface StallVerdict {
  spinning: boolean;
  layer: "rule" | "judge";
  reason: string;
}

const PREVIEW_LIMIT = 160;

export function actionSignature(entry: ActionTraceEntry): string {
  // loop93: JSON 元组编码防冒号拼接碰撞（tool "a:b"+digest "c" 与
  // tool "a"+digest "b:c" 旧口径同签）；runError 入签——ok 干净与
  // ok 带运行级失败不是同一动作。
  return JSON.stringify([
    entry.tool, entry.argsDigest, entry.status, entry.code ?? "", entry.runError ?? "",
  ]);
}

function saneThreshold(value: number | undefined, fallback: number): number {
  // loop93: NaN 阈值旧口径永不命中、0/负首步即熔断；坏值回默认，
  // 小于 2 同坏值回默认（「重复」至少两次才成立），合法值向下取整。
  return flooredIntAtLeast(value, fallback, 2); /* D141: body in runtime/int-option.ts */
}

export class RuleStallDetector {
  private readonly exactThreshold: number;
  private readonly errorThreshold: number;
  private readonly failureThreshold: number;
  private lastSignature = "";
  private exactRun = 0;
  private lastErrorKey = "";
  private errorRun = 0;
  private failureRun = 0;

  constructor(
    options: { exactThreshold?: number; errorThreshold?: number; failureThreshold?: number } = {},
  ) {
    this.exactThreshold = saneThreshold(options.exactThreshold, 3);
    this.errorThreshold = saneThreshold(options.errorThreshold, 4);
    this.failureThreshold = saneThreshold(options.failureThreshold, 5);
  }

  reset(): void {
    this.lastSignature = "";
    this.exactRun = 0;
    this.lastErrorKey = "";
    this.errorRun = 0;
    this.failureRun = 0;
  }

  /** 喂入一条动作；命中即返回裁决（同一连环只报第一次命中点）。 */
  feed(entry: ActionTraceEntry): StallVerdict | null {
    const signature = actionSignature(entry);
    this.exactRun = signature === this.lastSignature ? this.exactRun + 1 : 1;
    this.lastSignature = signature;
    if (this.exactRun >= this.exactThreshold) {
      return {
        spinning: true,
        layer: "rule",
        reason: `identical action repeated ${this.exactRun} times in a row (${entry.tool}, status ${entry.status}${entry.code ? `, code ${entry.code}` : ""})`,
      };
    }
    // loop93: status=ok 但带 runError（非零退出/超时）是运行级失败，
    // 旧口径不进连败计数——杂异工具轮流 exit 1 永不熔断。
    const failed = entry.status !== "ok" || booleanValue(entry.runError);
    if (failed) {
      const errorKey = JSON.stringify([
        entry.tool, entry.code ?? entry.runError ?? entry.status,
      ]);
      this.errorRun = errorKey === this.lastErrorKey ? this.errorRun + 1 : 1;
      this.lastErrorKey = errorKey;
      if (this.errorRun >= this.errorThreshold) {
        return {
          spinning: true,
          layer: "rule",
          reason: `same failure repeated ${this.errorRun} times in a row (${entry.tool} → ${entry.code ?? entry.runError ?? entry.status})`,
        };
      }
      // 第三条（T-25）：杂异连败——不论工具/错误码，连续失败计数；
      // 更具体的两条规则已在上方先行判定，此处兜住「样样都错一点」。
      this.failureRun++;
      if (this.failureRun >= this.failureThreshold) {
        return {
          spinning: true,
          layer: "rule",
          reason: `tool calls failed ${this.failureRun} times in a row without a success (mixed tools/errors; last: ${entry.tool} → ${entry.code ?? entry.runError ?? entry.status})`,
        };
      }
    } else {
      this.errorRun = 0;
      this.lastErrorKey = "";
      this.failureRun = 0;
    }
    return null;
  }
}

/** 法官口：读轨迹判语义打转（可注入；测试以确定性假法官驱动）。 */
export interface StallJudge {
  judge(input: { task: string; trace: readonly ActionTraceEntry[] }): Promise<StallVerdict>;
}

export const JUDGE_INSTRUCTION =
  "You are a stall-detection judge for a coding agent. Given the task and the agent's recent tool actions, decide whether the agent is spinning: repeating equivalent actions without making progress toward the task. Answer with exactly one JSON object: {\"spinning\": true|false, \"reason\": \"one sentence\"}. No other text.";

/** 以模型引擎实现的法官（生产形态）；判定解析失败按未打转记账（不误杀）。 */
export class EngineStallJudge implements StallJudge {
  /** 最近一次判定调用的原始结果（循环据此把法官调用计入硬顶账目）。 */
  lastResult: import("../../access/types.js").UnifiedResult | undefined;
  private readonly engine: ModelEngine;

  constructor(engine: ModelEngine) {
    this.engine = engine;
  }

  async judge(input: { task: string; trace: readonly ActionTraceEntry[] }): Promise<StallVerdict> {
    // loop93: 坏轨迹条目跳过不抛；法官引擎抛错与解析失败同口径
    // （未打转、不误杀）——旧口径法官一抛整 run 跟着失败，且
    // lastResult 留上一次的陈账会被重复计入硬顶。
    const traceText = (Array.isArray(input.trace) ? input.trace : [])
      .filter((entry) => entry && typeof entry === "object")
      .map(
        (entry) =>
          `step ${entry.step}: ${entry.tool} ${entry.argsPreview} → ${entry.status}${entry.code ? ` (${entry.code})` : ""}${entry.runError ? ` ${entry.runError}` : ""}`,
      )
      .join("\n");
    let result;
    try {
      result = await this.engine.complete({
        sessionId: "stall-judge",
        messages: [
          { role: "system", content: JUDGE_INSTRUCTION },
          { role: "user", content: `Task: ${input.task}\n\nRecent actions:\n${traceText}` },
        ],
      });
    } catch {
      this.lastResult = undefined;
      return { spinning: false, layer: "judge", reason: "judge call failed; treated as not spinning" };
    }
    this.lastResult = result;
    // T-230 U2 容错解析接入：语法小伤先修复；修不好仍按未打转记账
    // （不误杀），降级语义不变。
    const parsed = parseJsonObjectOutput(result.text);
    if (!parsed.ok) {
      return { spinning: false, layer: "judge", reason: "judge output unparseable; treated as not spinning" };
    }
    return {
      spinning: parsed.value.spinning === true,
      layer: "judge",
      reason:
        typeof parsed.value.reason === "string"
          ? [...parsed.value.reason].slice(0, 500).join("")
          : "judge verdict",
    };
  }
}

/** 参数预览（轨迹展示用；截断＋规范化，不落完整参数）。 */
export function argsPreview(args: Record<string, unknown>): string {
  const text = stableStringify(args);
  // loop93: 按码点截断，不劈代理对。
  const chars = [...text];
  return chars.length > PREVIEW_LIMIT ? `${chars.slice(0, PREVIEW_LIMIT).join("")}…` : text;
}
