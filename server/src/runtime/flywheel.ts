// L0 飞轮接线（批 12）：把「产出 → 评估 → 采用/拒绝」的最薄闭环接
// 到批 9 的两件地基（评估运行器＋迭代账本）上——产出物先落账本提案、
// 再过调用方给的评估集、分数过线才经账本状态机采用，不过线带失败
// 归因拒绝；整轮支持「拒绝 → 回滚 → 带归因重试」的自修正循环
// （runL0Cycle）。本层只做接线，不定义评估口径、不生成产出。
// 红线（规划书）：评估标准永不由系统自改——本层只消费调用方传入的
// suite，绝不生成/修改 suite 内容（saveSuite 只是原样落盘供复跑）；
// 采用只走账本状态机（propose → beginEvaluation → adopt/reject），
// 本层不绕账本直改任何状态，kind "output" 的 agent 采用闸已在账本内。

import { EventTypes } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import { EvalStore, runEvalSuite, type EvalSuite } from "./evals.js";
import type { IterationLedger } from "./iteration.js";

/** 单个失败用例的归因：哪一例没过、逐条失败原因（原样带自评估结果）。 */
export interface FailureAttribution {
  caseId: string;
  failures: string[];
}

export interface FlywheelCheckResult {
  artifactId: string;
  evalRunId: string;
  suiteId: string;
  score: number;
  passed: number;
  total: number;
  verdict: "adopted" | "rejected";
  attribution: FailureAttribution[];
}

export class Flywheel {
  private readonly ledger: IterationLedger;
  private readonly evals: EvalStore;
  private readonly log: EventLog | undefined;

  constructor(deps: { ledger: IterationLedger; evals: EvalStore; log?: EventLog }) {
    this.ledger = deps.ledger;
    this.evals = deps.evals;
    this.log = deps.log;
  }

  /**
   * 单次自检：对一份产出走完钉死顺序的十步（校验 → 存套件 → 提案 →
   * 跑评估 → 存结果 → 开评估 → 归因 → 采用/拒绝 → 自检入账 → 返回）。
   * 顺序不可换：提案先于评估，账本的 begin-evaluation 必须拿到真实
   * evalRunId；采用/拒绝必须在评估结果落盘之后，账面可完整复盘。
   */
  async checkOutput(input: {
    name: string;
    version: string;
    parentVersion?: string;
    content: string;
    suite: EvalSuite;
    passScore?: number;
    provenance?: { runId?: string; trajectorySessionId?: string };
    sessionId?: string;
  }): Promise<FlywheelCheckResult> {
    // 1. 校验先行：passScore 缺省 1、须落在 (0, 1]；传了 sessionId 却
    // 没装配 EventLog 是装配错误，响亮抛错、不许静默丢自检报告。
    const passScore = input.passScore ?? 1;
    if (!Number.isFinite(passScore) || passScore <= 0 || passScore > 1) {
      throw new Error(
        `Flywheel: passScore must be in (0, 1], got ${String(input.passScore)}`,
      );
    }
    if (input.sessionId !== undefined && this.log === undefined) {
      throw new Error(
        `Flywheel: sessionId "${input.sessionId}" given but no EventLog was provided at construction (assembly error: self-check report would have nowhere to go)`,
      );
    }

    // 2. 套件原样落盘（形状校验在 EvalStore 内）；本层只消费不改写。
    this.evals.saveSuite(input.suite);

    // 3. 账本提案：kind 恒 "output"，提案人恒 agent；溯源只透传
    // 调用方给的 runId/trajectorySessionId，不在此虚构。
    const provenance: { runId?: string; trajectorySessionId?: string; proposedBy: "agent" } = {
      proposedBy: "agent",
    };
    if (input.provenance?.runId !== undefined) provenance.runId = input.provenance.runId;
    if (input.provenance?.trajectorySessionId !== undefined) {
      provenance.trajectorySessionId = input.provenance.trajectorySessionId;
    }
    const artifact = this.ledger.propose({
      kind: "output",
      name: input.name,
      version: input.version,
      ...(input.parentVersion !== undefined ? { parentVersion: input.parentVersion } : {}),
      content: input.content,
      provenance,
    });

    // 4. 跑评估：被测对象＝产出物本身——subject 恒回 content、不看
    // 用例 input，因为本轮检的是「这份产出合不合格」，不是模型问答。
    const result = await runEvalSuite(input.suite, () => input.content);

    // 5. 结果落盘（与账本的 evalRunId 互指，可复盘可复跑）。
    this.evals.saveResult(result);

    // 6. 账本进入评估态，绑定本次评估 run。
    this.ledger.beginEvaluation(artifact.id, result.runId);

    // 7. 失败归因：未过用例按评估结果原序摘出，failures 逐字保留。
    const attribution: FailureAttribution[] = result.cases
      .filter((caseResult) => !caseResult.passed)
      .map((caseResult) => ({ caseId: caseResult.caseId, failures: [...caseResult.failures] }));

    // 8. 裁决只走账本状态机：过线 agent 采用（output 类的采用闸在
    // 账本内允许 agent）；不过线拒绝，note 写人话——分数与首个失败
    // 用例，读账的人一眼知道差多少、差在哪。
    let verdict: "adopted" | "rejected";
    if (result.score >= passScore) {
      this.ledger.adopt(artifact.id, "agent");
      verdict = "adopted";
    } else {
      const first = attribution[0];
      const note = first
        ? `score ${result.score} below pass threshold ${passScore}; first failure: ${first.caseId}`
        : `score ${result.score} below pass threshold ${passScore}; no failing case to attribute (empty suite)`;
      this.ledger.reject(artifact.id, note);
      verdict = "rejected";
    }

    // 9. 自检报告入工作会话事件日志：随该会话轨迹留存，事后回放
    // 能看到每一轮自检的得分、裁决与归因（结果本体在 EvalStore）。
    if (input.sessionId !== undefined) {
      this.log!.append(input.sessionId, EventTypes.FlywheelSelfCheck, {
        artifactId: artifact.id,
        artifactName: input.name,
        version: input.version,
        evalRunId: result.runId,
        suiteId: input.suite.id,
        score: result.score,
        passed: result.passed,
        total: result.total,
        verdict,
        attribution,
      });
    }

    // 10. 返回本轮结论（归因随行，供 runL0Cycle 喂给下一轮修正）。
    return {
      artifactId: artifact.id,
      evalRunId: result.runId,
      suiteId: input.suite.id,
      score: result.score,
      passed: result.passed,
      total: result.total,
      verdict,
      attribution,
    };
  }
}

/** 一轮尝试的上下文：轮次序号（自 1 起）与上一轮的失败归因（首轮为空）。 */
export interface L0AttemptContext {
  attempt: number;
  attribution: FailureAttribution[];
}

/** 一轮尝试的产出：内容与版本必填；回滚钩子与会话可选项。 */
export interface L0AttemptOutcome {
  content: string;
  version: string;
  parentVersion?: string;
  sessionId?: string;
  rollback?: () => Promise<void> | void;
}

export interface L0CycleResult {
  verdict: "adopted" | "rejected";
  checks: FlywheelCheckResult[];
  corrections: number;
}

/**
 * L0 自修正循环：尝试 → 自检，不过线则（有回滚钩子时）回滚、把失败
 * 归因喂给下一轮重试，过线立即收束。corrections 只数真正执行了
 * 回滚的轮次；没有回滚钩子的失败轮照样重试，只是不计修正数。
 * 版本链缺省自动衔接：outcome 没写 parentVersion 时取上一轮的
 * version（首轮不传，账本据此校验父版本存在性）。attempt 抛错直接
 * 上抛（响亮失败，不吞、不伪装成 rejected）。
 */
export async function runL0Cycle(
  flywheel: Flywheel,
  spec: {
    name: string;
    suite: EvalSuite;
    passScore?: number;
    maxAttempts?: number;
    provenance?: { runId?: string; trajectorySessionId?: string };
    sessionId?: string;
    attempt: (ctx: L0AttemptContext) => Promise<L0AttemptOutcome>;
  },
): Promise<L0CycleResult> {
  const maxAttempts = spec.maxAttempts ?? 3;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error(
      `runL0Cycle: maxAttempts must be a positive integer, got ${String(spec.maxAttempts)}`,
    );
  }
  const checks: FlywheelCheckResult[] = [];
  let corrections = 0;
  let prevAttribution: FailureAttribution[] = [];
  let prevVersion: string | undefined;

  for (let attemptNo = 1; attemptNo <= maxAttempts; attemptNo++) {
    const outcome = await spec.attempt({ attempt: attemptNo, attribution: prevAttribution });
    const parentVersion = outcome.parentVersion ?? prevVersion;
    const effectiveSessionId = outcome.sessionId ?? spec.sessionId;
    const check = await flywheel.checkOutput({
      name: spec.name,
      suite: spec.suite,
      ...(spec.passScore !== undefined ? { passScore: spec.passScore } : {}),
      ...(spec.provenance !== undefined ? { provenance: spec.provenance } : {}),
      version: outcome.version,
      ...(parentVersion !== undefined ? { parentVersion } : {}),
      content: outcome.content,
      ...(effectiveSessionId !== undefined ? { sessionId: effectiveSessionId } : {}),
    });
    checks.push(check);
    if (check.verdict === "adopted") {
      return { verdict: "adopted", checks, corrections };
    }
    // 被拒且还有下一轮：有回滚钩子才回滚并计一次修正；无钩子也
    // 继续重试（调用方可能以「新版本覆盖」代替回滚）。
    const hasNext = attemptNo < maxAttempts;
    if (hasNext && outcome.rollback !== undefined) {
      await outcome.rollback();
      corrections++;
    }
    prevAttribution = check.attribution;
    prevVersion = outcome.version;
  }
  return { verdict: "rejected", checks, corrections };
}
