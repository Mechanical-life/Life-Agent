// 任务干跑预览·计划卡（T-84 第二波批三，W2-03 / P-肢23）：多步/
// 外效任务先出可改可删的计划卡，点头才真跑；计划卡与真实执行同
// 源——跑的即卡上所列，偏差响亮中止（agent-loop 计划游标）。
// 本模块是卡 schema 的冻结面（docs/protocol.md §16）：W2-04 需求
// 盘问的产物必须产出本形状，不另造格式。纪律（设计 §2 定死）：
// - matchKeys 的域永远是 args 的键；summary 是人话字段、永不入
//   匹配；不设任何宽松匹配（trim/大小写/语义近似）——「跑的即
//   卡上所列」必须可判定，宽松化即拆验收钉。永不扩域。
// - effect 由工具注册表 riskClass 派生（read→read，其余→effect），
//   生成/编辑时框架重算，不信模型或编辑者自报。
// - digest 只用于「本次批准↔执行快照」绑定；审计身份键是
//   planId＋version，不拿摘要当全局去重键。
import { createHash } from "node:crypto";
import { isPlainObject } from "../../runtime/is-plain-object.js"; /* D75 */
import { parseJsonObjectOutput } from "../../access/json-output.js";
import type { RiskClass } from "../../sandbox/policy.js";
import { stableStringify } from "../../tools/validate.js";
import type { CostEstimate } from "./cost-estimate.js";
import {
  deductionTierRank,
  isDeductionShape,
  isDeductionVerificationTier,
  type DeductionShape,
  type DeductionVerificationCeiling,
  type DeductionVerificationTier,
} from "./deduction.js";

/** 计划步数上限：计划是给人看的卡，不是脚本。 */
export const MAX_PLAN_STEPS = 40;

/** 一步计划：一个拟执行的工具调用（卡面主显 summary，args 全文可展开）。 */
export interface PlanStep {
  /** 卡内位置 id（s1…sN），编辑后按位置重编。 */
  id: string;
  /** 工具名：必须在注册表内（生成/编辑时校验）。 */
  tool: string;
  /** 人话一步（非空，≤500 字）；永不参与执行匹配。 */
  summary: string;
  /** 拟执行参数全文：文件/收件人/金额等效果要素都在此。 */
  args: Record<string, unknown>;
  /**
   * 执行匹配键 ⊆ keys(args)：执行时调用的这些键必须与卡上逐字
   * 深相等。缺省＝全部参数键（逐字执行——用户批的是具体参数）。
   * args 为空对象时为空数组（按工具名匹配）。
   */
  matchKeys: string[];
  /** 框架按 riskClass 派生：read＝只读步，其余＝外效步。 */
  effect: "read" | "effect";
  /**
   * 本部件打算用哪档验证（T-234 D3 计划卡验证栏）：恒有值。
   * reported＝规划模型在计划 JSON 里明示（受预算 ceiling 校验，
   * 安全底线 V2 与 V5 用户终审例外，同 D2 留痕口径）；derived＝
   * 框架按 effect 派生（外效步 V2 安全底线、只读步 V1 自验），
   * 卡面如实标来源，不冒充模型声明。永不入 digest/执行匹配——
   * 验证意图不是执行合同，批准绑定的仍是 tool/args/matchKeys。
   */
  verifyTier: DeductionVerificationTier;
  verifyTierSource: "reported" | "derived";
}

/** 拼合边：from 步的产出喂给 to 步（步 id 对，s1…sN）。 */
export interface PlanDeductionEdge {
  from: string;
  to: string;
}

/**
 * 计划卡推演块（T-234 D3，设计稿 §五计划卡扩展）：判形＋拼合边
 * 清单，与 D2 推演事件/预算口径同源，不另造数据。shape 恒有值
 * ——计划卡本身即形四（组合构造）的呈现面，模型未明示时派生
 * composite 并标 derived，不冒充模型判形；模型明示其他形态
 * （如先单选定案再组合）如实保留。edges 同理：reported＝模型
 * 明示的拼合关系，derived＝顺序链。verificationCeiling 是生成
 * 时的预算天花板（null＝不限），PATCH 编辑复用同一天花板校验
 * verifyTier，不因编辑入口无预算下发而收紧或放宽。
 */
export interface PlanCardDeduction {
  shape: DeductionShape;
  shapeSource: "reported" | "derived";
  /** 模型给的判形理由（≤200 字）；仅 reported 且明示时带。 */
  shapeReason?: string;
  edges: PlanDeductionEdge[];
  edgesSource: "reported" | "derived";
  verificationCeiling: DeductionVerificationCeiling | null;
}

export type PlanCardStatus =
  | "proposed"
  | "approved"
  | "rejected"
  | "completed"
  | "aborted"
  | "failed";

/** 计划卡（冻结 schema，docs §16）。花费栏＝W2-02 同源预估。 */
export interface PlanCard {
  planId: string;
  sessionId: string;
  task: string;
  taskKind: "coding" | "general";
  frugal: boolean;
  steps: PlanStep[];
  /** 推演判形/拼合边块（T-234 D3）：新卡恒带；旧卡（重启前）缺省。 */
  deduction?: PlanCardDeduction;
  /** W2-02 预估（计划基：按卡上步数定价，见 cost-estimate 的计划基注记）。 */
  estimate: CostEstimate;
  /** 生成这张卡本身的引擎花费（美元，已发生）：计划不是免费的，卡上明标；永不入 run 账。 */
  planningCostUsd: number;
  status: PlanCardStatus;
  /** 每次成功编辑 +1；批准绑 version＋digest。 */
  version: number;
  /** sha256(stableStringify({task, steps[tool/args/matchKeys]})) 前 16 位。 */
  digest: string;
  createdAt: number;
  updatedAt: number;
  approver?: string;
  runId?: string;
  /** run 终局回填：`${LoopRunStatus}/${reasonCode}` 二元组原文，不压缩。 */
  outcome?: string;
}

/** 批准后随 run 携带的计划快照（循环只消费它，不回头读卡表）。 */
export interface ApprovedPlanSnapshot {
  planId: string;
  version: number;
  digest: string;
  steps: readonly PlanStep[];
  estimate: CostEstimate;
  /** 批准时点的推演块（T-234 D3）：执行注记把判形与逐步验证
   * 意图带给执行模型——两栏不是装饰。旧卡缺省。 */
  deduction?: PlanCardDeduction;
}

/** 计划偏差（响亮中止的成因；三型见设计 §2.5）。 */
export interface PlanDeviation {
  kind: "unexpected-call" | "step-denied" | "incomplete";
  stepId?: string;
  tool?: string;
  /** step-denied 时被拒层的机器码（策略/名单/守卫/审批原样）。 */
  code?: string;
}

/** run 终局计划块（loop/finished 只增字段；W2-17 回放只读此块）。 */
export interface PlanOutcome {
  planId: string;
  version: number;
  digest: string;
  totalSteps: number;
  effectSteps: number;
  consumedSteps: number;
  offscriptReads: number;
  /** 完成时未消费的 read 步数（只读步可跳过，不判偏差）。 */
  skippedReadSteps?: number;
  deviation?: PlanDeviation;
}

/** 计划校验所见的工具视图（注册表投影：名字＋风险级）。 */
export interface PlanToolView {
  name: string;
  riskClass: RiskClass;
}

export function planEffectOf(riskClass: RiskClass): "read" | "effect" {
  return riskClass === "read" ? "read" : "effect";
}

/** 卡内容摘要：批准↔执行绑定专用（见文件头纪律）。 */
export function planDigest(task: string, steps: readonly PlanStep[]): string {
  const material = {
    task,
    steps: steps.map((step) => ({ tool: step.tool, args: step.args, matchKeys: step.matchKeys })),
  };
  return createHash("sha256").update(stableStringify(material)).digest("hex").slice(0, 16);
}

export type PlanStepsVerdict =
  | { ok: true; steps: PlanStep[] }
  | { ok: false; issues: string[] };

/**
 * 计划步校验＋规范化（生成与 PATCH 编辑共用同一实现）：逐项响亮
 * 拒绝，不静默修补——tool 必须在注册表、summary 非空、args 为普
 * 通对象、matchKeys ⊆ keys(args)（args 非空时 matchKeys 非空）。
 * id 按位置重编（s1…），effect 按注册表重算，matchKeys 缺省取全
 * 部参数键（排序后固定，摘要稳定）。
 */
export function validatePlanSteps(
  raw: unknown,
  tools: ReadonlyMap<string, PlanToolView>,
  opts?: { verificationCeiling?: DeductionVerificationCeiling | null },
): PlanStepsVerdict {
  const ceiling = opts?.verificationCeiling ?? null;
  const issues: string[] = [];
  if (!Array.isArray(raw)) {
    return { ok: false, issues: ["steps must be an array"] };
  }
  if (raw.length === 0) {
    return { ok: false, issues: ["steps must not be empty (a task that needs no tool calls should be run directly, not planned)"] };
  }
  if (raw.length > MAX_PLAN_STEPS) {
    issues.push(`steps must not exceed ${MAX_PLAN_STEPS} (got ${raw.length})`);
  }
  const steps: PlanStep[] = [];
  raw.forEach((entry, index) => {
    const at = `steps[${index}]`;
    if (!isPlainObject(entry)) {
      issues.push(`${at} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (
        key !== "tool" &&
        key !== "summary" &&
        key !== "args" &&
        key !== "matchKeys" &&
        key !== "verifyTier"
      ) {
        issues.push(`${at} has unknown key "${key}"`);
      }
    }
    const tool = entry.tool;
    if (typeof tool !== "string" || !tool) {
      issues.push(`${at}.tool must be a non-empty string`);
      return;
    }
    const view = tools.get(tool);
    if (!view) {
      issues.push(`${at}.tool "${tool}" is not a registered tool`);
      return;
    }
    const summary = entry.summary;
    if (typeof summary !== "string" || !summary.trim()) {
      issues.push(`${at}.summary must be a non-empty string`);
      return;
    }
    if ([...summary].length > 500) {
      issues.push(`${at}.summary must be at most 500 characters`);
      return;
    }
    // loop96: bidi overrides visually reorder the card line the user
    // approves; control chars forge extra note lines. Reject both.
    if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(summary)) {
      issues.push(`${at}.summary must not contain control or bidi-override characters`);
      return;
    }
    const args = entry.args;
    if (!isPlainObject(args)) {
      issues.push(`${at}.args must be a plain object`);
      return;
    }
    let matchKeys: string[];
    if (entry.matchKeys === undefined) {
      matchKeys = Object.keys(args).sort();
    } else {
      if (
        !Array.isArray(entry.matchKeys) ||
        entry.matchKeys.some((key) => typeof key !== "string")
      ) {
        issues.push(`${at}.matchKeys must be an array of strings`);
        return;
      }
      // loop96: dedupe (digest must not depend on repeats) and require
      // OWN keys — "toString"/"__proto__" pass `in` via the prototype
      // and then match ANY call, silently unbinding the approved args.
      matchKeys = [...new Set(entry.matchKeys as string[])].sort();
      for (const key of matchKeys) {
        if (!Object.prototype.hasOwnProperty.call(args, key)) {
          issues.push(`${at}.matchKeys contains "${key}" which is not a key of args`);
          return;
        }
      }
      if (Object.keys(args).length > 0 && matchKeys.length === 0) {
        issues.push(`${at}.matchKeys must not be empty when args is non-empty (an empty match set would approve any call of this tool)`);
        return;
      }
    }
    const effect = planEffectOf(view.riskClass);
    // 验证档（T-234 D3）：明示走 reported＋ceiling 校验（卡不许
    // 承诺预算做不到的档；安全底线 V2 与 V5 用户终审永不节流，
    // 同 D2 留痕口径）；未明示按 effect 派生并标 derived。
    let verifyTier: DeductionVerificationTier;
    let verifyTierSource: "reported" | "derived";
    if (entry.verifyTier === undefined) {
      verifyTier = effect === "effect" ? "V2" : "V1";
      verifyTierSource = "derived";
    } else if (
      !isDeductionVerificationTier(
        typeof entry.verifyTier === "string"
          ? entry.verifyTier.normalize("NFKC").trim().toUpperCase()
          : entry.verifyTier,
      )
    ) {
      issues.push(`${at}.verifyTier must be one of V1|V2|V3|V4|V5`);
      return;
    } else {
      verifyTier = (entry.verifyTier as string)
        .normalize("NFKC")
        .trim()
        .toUpperCase() as DeductionVerificationTier;
      verifyTierSource = "reported";
      if (
        ceiling !== null &&
        verifyTier !== "V5" &&
        deductionTierRank(verifyTier) > Math.max(deductionTierRank(ceiling), 2)
      ) {
        issues.push(
          `${at}.verifyTier ${verifyTier} exceeds the verification ceiling ${ceiling} for this plan (lower it to ${ceiling} or below; V2 safety floor and V5 user review are exempt)`,
        );
        return;
      }
    }
    steps.push({
      id: `s${index + 1}`,
      tool,
      summary,
      args,
      matchKeys,
      effect,
      verifyTier,
      verifyTierSource,
    });
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, steps };
}

/** 拼合边上限：40 步全连接也远低于此，防异常膨胀。 */
export const MAX_PLAN_EDGES = 120;

/** 顺序链拼合边（derived 缺省）：s_i 的产出喂给 s_{i+1}。 */
export function sequentialPlanEdges(
  steps: readonly PlanStep[],
): PlanDeductionEdge[] {
  const edges: PlanDeductionEdge[] = [];
  for (let i = 0; i + 1 < steps.length; i++) {
    edges.push({ from: steps[i]!.id, to: steps[i + 1]!.id });
  }
  return edges;
}

/** 卡面验证栏汇总档：逐步 verifyTier 的最高档。 */
export function planMaxVerifyTier(
  steps: readonly PlanStep[],
): DeductionVerificationTier {
  let max: DeductionVerificationTier = "V1";
  for (const step of steps) {
    if (deductionTierRank(step.verifyTier) > deductionTierRank(max)) {
      max = step.verifyTier;
    }
  }
  return max;
}

export type PlanDeductionVerdict =
  | { ok: true; deduction: PlanCardDeduction }
  | { ok: false; issues: string[] };

/**
 * 计划推演块校验＋规范化（T-234 D3，生成与 PATCH 编辑共用）：
 * raw 为计划 JSON 顶层（或 PATCH body.deduction）——shape/
 * shapeReason/edges 三个可选明示字段，未知键响亮拒绝。未明示
 * 时派生：shape=composite（计划卡即形四呈现面）、edges=顺序链，
 * 来源如实标 derived。edges 明示时逐边校验：引用存在步、无
 * 自环、无重复、上限 MAX_PLAN_EDGES。ceiling 随块落卡，PATCH
 * 复用（见 PlanCardDeduction 注）。
 */
export function validatePlanDeduction(
  raw: unknown,
  steps: readonly PlanStep[],
  ceiling: DeductionVerificationCeiling | null,
): PlanDeductionVerdict {
  const issues: string[] = [];
  const obj = isPlainObject(raw) ? raw : {};
  if (raw !== undefined && !isPlainObject(raw)) {
    return { ok: false, issues: ["deduction must be an object"] };
  }
  for (const key of Object.keys(obj)) {
    if (key !== "shape" && key !== "shapeReason" && key !== "edges" && key !== "steps") {
      issues.push(`plan output has unknown key "${key}" (allowed: steps, shape, shapeReason, edges)`);
    }
  }
  let shape: DeductionShape = "composite";
  let shapeSource: "reported" | "derived" = "derived";
  if (obj.shape !== undefined) {
    if (!isDeductionShape(obj.shape)) {
      issues.push(
        "shape must be one of single-choice|subset|generation|composite|ranking|intent|mixed",
      );
    } else {
      shape = obj.shape;
      shapeSource = "reported";
    }
  }
  let shapeReason: string | undefined;
  if (obj.shapeReason !== undefined) {
    if (typeof obj.shapeReason !== "string" || !obj.shapeReason.trim()) {
      issues.push("shapeReason must be a non-empty string");
    } else if ([...obj.shapeReason].length > 200) {
      issues.push("shapeReason must be at most 200 characters");
    } else {
      shapeReason = obj.shapeReason;
    }
  }
  // loop96: a reason with no reported shape would dress a derived
  // shape in a model-sounding justification. Require the pair.
  if (shapeReason !== undefined && shapeSource !== "reported") {
    issues.push("shapeReason requires an explicit shape");
  }
  let edges: PlanDeductionEdge[] = sequentialPlanEdges(steps);
  let edgesSource: "reported" | "derived" = "derived";
  if (obj.edges !== undefined) {
    if (!Array.isArray(obj.edges)) {
      issues.push("edges must be an array of {from,to} step id pairs");
    } else if (obj.edges.length > MAX_PLAN_EDGES) {
      issues.push(`edges must not exceed ${MAX_PLAN_EDGES} (got ${obj.edges.length})`);
    } else {
      const ids = new Set(steps.map((step) => step.id));
      const seen = new Set<string>();
      const parsed: PlanDeductionEdge[] = [];
      obj.edges.forEach((entry, index) => {
        const at = `edges[${index}]`;
        if (!isPlainObject(entry)) {
          issues.push(`${at} must be an object {from,to}`);
          return;
        }
        for (const key of Object.keys(entry)) {
          if (key !== "from" && key !== "to") {
            issues.push(`${at} has unknown key "${key}"`);
          }
        }
        const { from, to } = entry;
        if (typeof from !== "string" || typeof to !== "string") {
          issues.push(`${at}.from and ${at}.to must be step id strings`);
          return;
        }
        if (!ids.has(from)) issues.push(`${at}.from "${from}" is not a step id in this plan`);
        if (!ids.has(to)) issues.push(`${at}.to "${to}" is not a step id in this plan`);
        if (from === to) issues.push(`${at} is a self-loop (${from} -> ${to})`);
        const pair = `${from}->${to}`;
        if (seen.has(pair)) issues.push(`${at} duplicates edge ${pair}`);
        seen.add(pair);
        parsed.push({ from, to });
      });
      // loop96: self-loops were rejected but longer cycles passed —
      // a cyclic join graph can never be executed in any order.
      if (!issues.length) {
        const next = new Map<string, string[]>();
        for (const edge of parsed) {
          next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
        }
        const state = new Map<string, number>();
        const visit = (id: string): boolean => {
          state.set(id, 1);
          for (const to of next.get(id) ?? []) {
            if (state.get(to) === 1) return true;
            if (!state.has(to) && visit(to)) return true;
          }
          state.set(id, 2);
          return false;
        };
        if (steps.some((step) => !state.has(step.id) && visit(step.id))) {
          issues.push("edges must not form a cycle");
        }
      }
      if (!issues.length) {
        edges = parsed;
        edgesSource = "reported";
      }
    }
  }
  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    deduction: {
      shape,
      shapeSource,
      ...(shapeReason ? { shapeReason } : {}),
      edges,
      edgesSource,
      verificationCeiling: ceiling,
    },
  };
}

/**
 * PATCH 编辑后推演块对账（T-234 D3）：编辑只换 steps 时，判形
 * 保留（任务没变），拼合边按来源处置——derived 顺序链按新步
 * 重算；reported 边只要有一条引用已被删步，整组作废置空并标
 * derived——已知拓扑失效后不许拿顺序链冒充拼法（顺序链只作
 * 「模型未明示」的执行序缺省，失效后置空表示拼合关系未知；
 * 双家复核采纳）。编辑者明示新 deduction 时走
 * validatePlanDeduction，不走这里。
 */
export function reconcilePlanDeductionAfterEdit(
  previous: PlanCardDeduction | undefined,
  steps: readonly PlanStep[],
  ceiling: DeductionVerificationCeiling | null,
): PlanCardDeduction {
  if (!previous) {
    return {
      shape: "composite",
      shapeSource: "derived",
      edges: sequentialPlanEdges(steps),
      edgesSource: "derived",
      verificationCeiling: ceiling,
    };
  }
  if (previous.edgesSource === "derived") {
    return { ...previous, edges: sequentialPlanEdges(steps) };
  }
  const ids = new Set(steps.map((step) => step.id));
  const intact = previous.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to));
  if (intact) return previous;
  return { ...previous, edges: [], edgesSource: "derived" };
}

/**
 * 执行匹配：调用与计划步匹配 ⟺ 工具名相等且每个 matchKey 的值
 * 与卡上逐字深相等（stableStringify 比对；调用缺该键＝不相等）。
 * 无宽松模式（见文件头纪律）。
 */
export function planStepMatches(
  step: PlanStep,
  tool: string,
  args: Record<string, unknown>,
): boolean {
  if (tool !== step.tool) return false;
  for (const key of step.matchKeys) {
    // loop96: own-key both sides (prototype keys match anything).
    if (!Object.prototype.hasOwnProperty.call(args, key)) return false;
    if (!Object.prototype.hasOwnProperty.call(step.args, key)) return false;
    if (stableStringify(args[key]) !== stableStringify(step.args[key])) return false;
  }
  return true;
}

/** 计划生成失败（解析/校验两轮不过）：响亮抛出，永不降级成无计划直跑。 */
export class PlanProposalError extends Error {
  readonly code = "plan-invalid";
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`plan proposal invalid: ${issues.join("; ")}`);
    this.name = "PlanProposalError";
    this.issues = issues;
  }
}

/**
 * 从模型输出里取计划 JSON。T-230 U2 容错解析接入：严格路容忍围栏/
 * 散文包裹，语法小伤（尾逗号/单引号/裸键/截断）先确定性修复，
 * 修不好回 issues（由 proposePlan 回喂重试一次）。纪律不变：解析/
 * 校验两轮不过响亮抛出，永不降级成无计划直跑。
 */
export function parsePlanProposalText(
  text: string,
):
  | { ok: true; rawSteps: unknown; proposal: Record<string, unknown> }
  | { ok: false; issues: string[] } {
  const result = parseJsonObjectOutput(text);
  if (!result.ok) {
    return {
      ok: false,
      issues: result.issues.map((issue) =>
        issue.replace(/^output/, "planning output").replace("in the output", "in the planning output"),
      ),
    };
  }
  const parsed = result.value;
  if (!("steps" in parsed)) {
    return { ok: false, issues: ["planning output lacks a \"steps\" field"] };
  }
  return { ok: true, rawSteps: parsed.steps, proposal: parsed };
}

/** 规划调用指令（拼在循环系统提示之后）：只出计划、不执行。
 * T-234 D3 扩展：判形（shape）＋拼合边（edges）＋逐步验证档
 * （verifyTier）三项可选明示——计划卡两栏的真数据来源；不明示
 * 时框架派生并如实标 derived，不冒充模型声明。 */
export const PLAN_INSTRUCTIONS = [
  "",
  "[Planning mode] Do NOT execute anything. Produce a plan for the task below: the exact tool calls you would make, in order, as a JSON object.",
  "Output ONLY this JSON shape, with no prose around it:",
  "{\"shape\":\"composite\",\"shapeReason\":\"<one short sentence: why this shape>\",\"edges\":[{\"from\":\"s1\",\"to\":\"s2\"}],\"steps\":[{\"tool\":\"<tool name>\",\"summary\":\"<one human sentence: what this step does and why>\",\"args\":{...},\"matchKeys\":[\"<arg keys that define this step's target and effect>\"],\"verifyTier\":\"V2\"}]}",
  "Rules:",
  "- List every tool call you intend to make, in execution order, with complete arguments (file paths, recipients, amounts, full content — everything the real call will carry). Steps are numbered s1, s2, ... in order.",
  "- Use only tools from the catalog below; never invent a tool name.",
  "- matchKeys names the args keys that define the step's target and effect (path, recipient, amount, command, url, content — as applicable). Omit matchKeys to bind all args keys.",
  "- shape classifies the task's answer form: single-choice (pick exactly one), subset (pick any number), generation (open-ended creation), composite (build from parts — the usual shape for a multi-step plan), ranking (grade by strength), intent (interpret what is meant), mixed. State it honestly; composite is the default for plans.",
  "- edges lists how the parts join: {\"from\":\"s1\",\"to\":\"s2\"} means s2 consumes s1's output. Omit edges if the steps simply run in sequence.",
  "- verifyTier states how each step's result will be checked: V1 self-check, V2 cross-check against an independent source or re-read, V3 blind scoring, V4 live test run, V5 the user reviews it personally. Effectful steps need at least V2. Omit verifyTier to accept the framework default (V2 effectful, V1 read-only).",
  "- If the task needs no tool calls at all, output {\"steps\":[]}.",
].join("\n");

/** 执行注记（批准后拼进首条 user 消息，历史可查、回放等价）：卡即合同。
 * T-234 D3：判形与逐步验证意图随注记带给执行模型——用户批准的
 * 是拼法，验证档是执行时要兑现的检查承诺（V1 自验/V2 交叉复核/
 * V3 盲打分/V4 实测/V5 用户终审），不是卡面装饰。 */
export function planExecutionNote(snapshot: ApprovedPlanSnapshot): string {
  // loop96: summary/planId are model/user-shaped text spliced into a
  // bracketed instruction block — fold line breaks so neither can
  // forge a second "[Approved plan ...]" header or extra step lines.
  const oneLine = (text: string): string => text.replace(/[\r\n]+/g, " ");
  const lines = snapshot.steps.map(
    (step, index) =>
      `${index + 1}. ${oneLine(step.tool)} ${stableStringify(step.args)} — ${oneLine(step.summary)} [verify ${step.verifyTier}]`,
  );
  const shapeLine = snapshot.deduction
    ? ` Task shape: ${snapshot.deduction.shape}; verify each step at its stated tier before relying on its output.`
    : "";
  return (
    `\n\n[Approved plan ${oneLine(snapshot.planId)} v${snapshot.version} — execute exactly these steps, in order, with the listed arguments. ` +
    `Do not add, skip, reorder, or alter any effectful action; the run stops loudly on any deviation.${shapeLine}]\n` +
    lines.join("\n")
  );
}
