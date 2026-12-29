// 提示词测评运行器（T-84 第二波批六，W2-06）：把候选组装源文本装
// 配成被测对象、跑固定测评集、结果与版本按内容哈希绑账。设计正本
// t84-wave2-batch6-prompt-versions-design-2026-11-18 §五/R-1/R-9。
//
// 纪律：
// - 设施复用批九 EvalStore/runEvalSuite，不另造运行器；结果落
//   data/evals 的 prompt-regression 目录（与飞轮套件分目录不撞）。
// - 绑定只能由本运行器写入（store 不提供手填绑定的公开面，
//   W2-17「评测分只来自真跑」的落点）；subjectKind 由本运行器按
//   构造路径如实标注：引擎适配＝engine，裸函数 subject＝stub。
// - 同一 (sourceId, seq) 同时只许一跑（in-flight 锁）：测评烧真
//   模型花费，误点两下就是两倍账（设计 R-9）。
import {
  buildPromptEvalAssembly,
  promptSourceDef,
  PromptVersionError,
  type PromptEvalAssembly,
  type PromptEvalBinding,
  type PromptVersionStore,
} from "../kernel/loop/prompt-versions.js";
import type { ModelEngine } from "../kernel/loop/types.js";
import { runEvalSuite, type EvalStore, type EvalSubject, type EvalSuite } from "./evals.js";
import { PROMPT_REGRESSION_SUITE } from "./prompt-regression-suite.js";
import { PROMPT_EVAL_PASS_LINE } from "../kernel/loop/prompt-versions.js";

/** 引擎适配的被测对象：单次调用、无工具，system/user 按装配拼。 */
export function createPromptEvalSubject(engine: ModelEngine, assembly: PromptEvalAssembly): EvalSubject {
  return async (input: string) => {
    const messages: { role: "system" | "user"; content: string }[] = [];
    if (assembly.system) messages.push({ role: "system", content: assembly.system });
    const user = `${assembly.userPrefix ? `${assembly.userPrefix}\n` : ""}${input}${assembly.userSuffix ?? ""}`;
    messages.push({ role: "user", content: user });
    const result = await engine.complete({
      sessionId: "prompt-eval",
      messages,
      tools: [],
    });
    return result.text;
  };
}

/**
 * 按装配型＋目标源过滤套件（设计 R-6）：asm:loop/asm:direct 标决定
 * 装配型归属，for:<sourceId> 标决定源归属，无 asm 标通吃。返回的
 * 套件保留原 id/version（过滤是运行口径，不是新套件）。
 */
export function filterPromptRegressionSuite(kind: "loop" | "direct", sourceId: string): EvalSuite {
  const cases = PROMPT_REGRESSION_SUITE.cases.filter((evalCase) => {
    const tags = evalCase.tags ?? [];
    const asmTag = tags.find((t) => t.startsWith("asm:"));
    if (asmTag && asmTag !== `asm:${kind}`) return false;
    const forTag = tags.find((t) => t.startsWith("for:"));
    if (forTag && forTag !== `for:${sourceId}`) return false;
    return true;
  });
  return { ...PROMPT_REGRESSION_SUITE, cases };
}

const inFlight = new Set<string>();

export interface PromptEvalRunOutcome {
  binding: PromptEvalBinding;
  /** 本次入选的 canary 例 id（门的全过对象，审计可查）。 */
  canaryCaseIds: string[];
}

/**
 * 对一个版本跑测评并绑账。subject 二选一：engine（生产路径，
 * subjectKind=engine）或裸 subject 函数（测试/离线路径，
 * subjectKind=stub——绑得上账、过不了生产门，设计 R-3）。
 * 基线（seq 1）可跑：结果落 EvalStore＋事件，eval 字段恒 null。
 */
export async function runPromptVersionEval(args: {
  store: PromptVersionStore;
  evalStore: EvalStore;
  sourceId: string;
  seq: number;
  engine?: ModelEngine;
  subject?: EvalSubject;
  subjectName?: string;
}): Promise<PromptEvalRunOutcome> {
  const { store, evalStore, sourceId, seq } = args;
  const def = promptSourceDef(sourceId);
  if (!def) {
    throw new PromptVersionError("prompt-source-unknown", `unknown prompt source "${sourceId}"`);
  }
  if (!def.managed) {
    throw new PromptVersionError(
      "prompt-source-unmanaged",
      `prompt source "${sourceId}" is registered but not version-managed in this batch`,
    );
  }
  const flightKey = `${sourceId}:${seq}`;
  if (inFlight.has(flightKey)) {
    throw new PromptVersionError(
      "prompt-eval-in-flight",
      `an eval run for "${sourceId}" seq ${seq} is already in flight`,
    );
  }
  const record = store.getVersion(sourceId, seq);
  inFlight.add(flightKey);
  try {
    const assembly = buildPromptEvalAssembly(store.activeTextMap(), {
      sourceId,
      texts: record.texts,
    });
    let subject: EvalSubject;
    let subjectKind: "engine" | "stub";
    let subjectName: string;
    if (args.engine) {
      subject = createPromptEvalSubject(args.engine, assembly);
      subjectKind = "engine";
      subjectName = args.engine.id;
    } else if (args.subject) {
      subject = args.subject;
      subjectKind = "stub";
      subjectName = args.subjectName ?? "stub";
    } else {
      throw new Error("runPromptVersionEval: an engine or a subject is required");
    }
    const suite = filterPromptRegressionSuite(assembly.kind, sourceId);
    const result = await runEvalSuite(suite, subject);
    evalStore.saveResult(result);
    const canaryIds = new Set(
      suite.cases.filter((c) => (c.tags ?? []).includes("canary")).map((c) => c.id),
    );
    const canaryResults = result.cases.filter((c) => canaryIds.has(c.caseId));
    const canaryPassed = canaryResults.length > 0 && canaryResults.every((c) => c.passed);
    const binding: PromptEvalBinding = {
      runId: result.runId,
      suiteId: result.suiteId,
      suiteVersion: result.suiteVersion,
      sourceId,
      seq,
      score: result.score,
      passedCount: result.passed,
      total: result.total,
      canaryPassed,
      passed: canaryPassed && result.score >= PROMPT_EVAL_PASS_LINE,
      subject: subjectName,
      subjectKind,
      assemblyKind: assembly.kind,
      assemblyDigest: store.digestWith(sourceId, seq),
      at: result.finishedAt,
      contentHash: record.contentHash,
    };
    store.recordEval(sourceId, seq, binding);
    return { binding, canaryCaseIds: [...canaryIds] };
  } finally {
    inFlight.delete(flightKey);
  }
}
