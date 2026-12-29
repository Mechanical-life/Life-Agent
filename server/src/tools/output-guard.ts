// 工具出参护栏（T-84 批十六，K-20 余项＋RB-01/02/03）：执行后、
// 输出进入历史/记忆之前的确定性校验层。规格来源（框架侧候选核销
// 2026-11-13）：FM-07（挂点两档＋双式熔断＋占位替换）、RB-A（MCP
// 服务器级挂点对该服务器全部工具生效）、RB-01（裁决态分立）、
// RB-02（净化成对处理）、RB-03（占位格式化器隔离契约）。
//
// 裁决态分立（RB-01，本模块的骨架）：
// - reject（tripwire 态）＝校验器给出了拒绝裁决：原文换占位、不进
//   历史/记忆，裁决与净化范围入 tool/output-withheld 账；
// - 护栏抛错（异常态）＝没有裁决：被裁对象按未知态保留（不净化、
//   不丢弃），入 tool/output-guardrail-error 账并响亮失败，等重试
//   或人工给出真裁决。两态绝不共用一态——把校验器故障当拒绝处理
//   会把故障变成静默内容丢失。
// 两态落盘语义只有 OpenAI Python 版官方文档一手依据、JS 版未载
// （轮换 R2 双版直读确认）；本模块是 TS 栈自建语义，按 Python 版
// 原文逐条对位并以测试钉住，不引 JS SDK 文档为据。
//
// 管线外名单（RB-A 要求明文自画，不许抄 OpenAI 名单）：我方内置
// 工具与 MCP/插件工具同走 tools/pipeline.ts，本层对管线内一切
// 工具调用一视同仁；不在本层覆盖面内的只有「不经管线的路径」
// ——handoff/委派（走 DispatchOrder 校验面，见 K-21 交接表）与
// 宿主直调执行器（绕过管线即绕过一切治理，非受支持用法）。

import { validateArgs, type JsonSchema } from "./validate.js";

/** FM-07 原文缺省占位（OpenAI Agents SDK 文档原文）。 */
export const DEFAULT_WITHHELD_MESSAGE = "Output withheld by an output guardrail.";

export type OutputGuardrailTier = "tool" | "server" | "schema";

/**
 * 出参护栏本体：确定性校验器。check 只拿到工具身份、参数与输出
 * 本体，返回 allow / reject 二态；抛错即异常态（无裁决），由管线
 * 按未知态处置——校验器不许用抛错冒充拒绝裁决（三轮 K-20 口径：
 * 裁决机制不许用返回值/异常混充，拒绝必须经 reject 显式给出）。
 */
export interface ToolOutputGuardrail {
  name: string;
  check(input: {
    tool: string;
    args: Record<string, unknown>;
    output: string;
  }): OutputGuardrailVerdict | Promise<OutputGuardrailVerdict>;
}

export type OutputGuardrailVerdict =
  | { behavior: "allow" }
  | { behavior: "reject"; reason?: string };

/** 挂点绑定：护栏＋其挂点档位（审计与呈现据此区分工具级/服务器级/schema 级）。 */
export interface OutputGuardrailBinding {
  guardrail: ToolOutputGuardrail;
  tier: OutputGuardrailTier;
}

/**
 * 占位格式化器入参（RB-03 签名级隔离契约）：只有四类——缺省文案、
 * 护栏名、工具名、调用 id。被拒输出本体与护栏的判定细节（reason
 * 等 output_info 同族物）在签名层面根本不存在，而不是靠实现自觉
 * 不读；格式化器是同步纯函数（两版文档取更严的 Python 侧：async
 * 在构造期即不许），产物将落盘并被重放，必须 data-free——不许从
 * 任何上下文抄数据进来。
 */
export interface WithheldMessageArgs {
  defaultMessage: string;
  guardrailName: string;
  tool: string;
  callId: string;
}

export type WithheldMessageFormatter = (args: WithheldMessageArgs) => string;

/**
 * 生成占位文案（RB-03 失败回落）：未注入格式化器时用缺省文案；
 * 注入的格式化器抛错/返回空/返回非字符串，一律 fail-closed 回落
 * 缺省文案——不许把故障信息拼进占位（占位会进历史与重放链）。
 */
export function formatWithheldMessage(
  formatter: WithheldMessageFormatter | string | undefined,
  args: WithheldMessageArgs,
): string {
  /* loop79: a whitespace-only placeholder rendered as a blank
     withheld notice; an unbounded one bloats history/replay. */
  const clean79 = (v: unknown): string | null => {
    if (typeof v !== "string" || !v.trim()) return null;
    let out = v.length > 500 ? v.slice(0, 500) : v;
    const c = out.charCodeAt(out.length - 1);
    if (c >= 0xd800 && c <= 0xdbff) out = out.slice(0, -1);
    return out;
  };
  if (formatter === undefined) return args.defaultMessage;
  if (typeof formatter === "string") return clean79(formatter) ?? args.defaultMessage;
  try {
    return clean79(formatter(args)) ?? args.defaultMessage;
  } catch {
    return args.defaultMessage;
  }
}

/**
 * 内置确定性校验器：JSON Schema 出参校验（FM-07 的 schema 来源之
 * 一——MCP 原始定义携带的 outputSchema 由管线以本校验器自动挂上；
 * 工具无 outputSchema 时只许另行注册的确定性校验器，不假装有
 * schema）。输出必须是 JSON 文本：不可解析即拒绝（声明了结构化
 * 出参却回散文，是定义与实现不符，响亮拒绝让模型自纠）；可解析
 * 则走与入参同一套 schema 校验（validateArgs），issues 即理由。
 */
export function jsonSchemaOutputGuardrail(
  schema: JsonSchema,
  name = "output-schema",
): ToolOutputGuardrail {
  return {
    name,
    check({ output }) {
      let parsed: unknown;
      try {
        /* loop79: a BOM-prefixed JSON body was rejected as prose. */
        parsed = JSON.parse(output.replace(/^\ufeff/, ""));
      } catch {
        return {
          behavior: "reject",
          reason: "tool output is not valid JSON but the tool declares a structured output schema",
        };
      }
      const verdict = validateArgs(schema, parsed);
      if (verdict.ok) return { behavior: "allow" };
      return {
        behavior: "reject",
        reason: `tool output violates its declared output schema: ${verdict.issues.join("; ")}`,
      };
    },
  };
}

/**
 * 运行级失败判定（H2-07）：执行器 details 里的沙箱运行形状
 * （shell/code/插件运行统一产出 {exitCode, signal, timedOut,
 * memoryExceeded}）——退出码非零、超时、被信号杀、内存超限任一
 * 成立即运行级失败。details 无此形状（普通工具）返回 undefined。
 */
export interface ToolRunFailure {
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  memoryExceeded: boolean;
}

export function runFailureOf(details: unknown): ToolRunFailure | undefined {
  if (!details || typeof details !== "object" || Array.isArray(details)) return undefined;
  const record = details as Record<string, unknown>;
  if (!("exitCode" in record) && !("timedOut" in record) && !("memoryExceeded" in record)) {
    return undefined;
  }
  /* loop79: exitCode "1" (plugin JSON) read as success, NaN read
     as a failure with a null code, empty signal read as killed,
     timedOut "true" read as fine. Normalise the shapes. */
  let exitCode: number | null = null;
  let exitBad79 = false;
  if (typeof record.exitCode === "number") {
    if (Number.isFinite(record.exitCode)) exitCode = record.exitCode;
    else exitBad79 = true;
  } else if (typeof record.exitCode === "string" && /^-?\d+$/.test(record.exitCode.trim())) {
    exitCode = Number(record.exitCode.trim());
  } else if ("exitCode" in record && record.exitCode !== null && record.exitCode !== undefined) {
    exitBad79 = true;
  }
  const signal = typeof record.signal === "string" && record.signal.trim() ? record.signal.trim() : null;
  const timedOut = record.timedOut === true || record.timedOut === "true" || record.timedOut === 1;
  const memoryExceeded = record.memoryExceeded === true || record.memoryExceeded === "true" || record.memoryExceeded === 1;
  if (!timedOut && !memoryExceeded && signal === null && !exitBad79 && (exitCode === null || exitCode === 0)) {
    return undefined;
  }
  return { exitCode, signal, timedOut, memoryExceeded };
}
