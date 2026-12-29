// 推演协议（T-234 D1）：判形五形＋意图层两层＋定卦分流＋止损
// 的规矩入提示层，推演预算参数在 run 起始注入（设计稿 §6.5）。
//
// 分工定版：档位判定在托管面（站点 billing TIERS／订阅权益，与
// 模型档位门同一真源），托管面查 §6.5.1 表生成一包预算参数随
// run 下发；框架只读参数执行、不感知订阅本身（通用性红线：协
// 议规矩档位无关，档位只是数据）。无参数下发时（自托管本地版／
// 旧发送方）缺省 Pro 档口径（设计稿 §6.5.3：自托管缺省 Pro、
// BYOK 建议 Pro 起步）。
//
// 节流边界（§6.5.2，用户定版不许漂移）：只限深度广度（候选数
// ／验证档位／并行数／轮次），不限正确性底线——验不出不许蒙、
// 涉钱/涉生产/涉不可逆强制 V2＋审批不降格（平台兜底）、问用户
// 不烧算力永不省略、形二候选集各档不截断、呈现纪律各档一致。
// 这些底线逐字写进规程段，预算数字只经注入参数渲染，规程正文
// 不写死档位数字。
import { createHash } from "node:crypto";
import { isPlainObject } from "../../runtime/is-plain-object.js"; /* D75 */
import { extractFencedBlock, type FencedBlockParse } from "./fenced-block.js";

/** 推演预算的档位标签（发送方自报口径；框架不据此做权限判定）。 */
export type DeductionTier =
  | "free"
  | "plus"
  | "pro"
  | "ultra"
  | "owner"
  | "byok"
  | "selfhosted";

/** 意图层触发门槛档（§6.5.1）：highest/high 抬高完整推演门槛。 */
export type DeductionTriggerGate = "highest" | "high" | "standard";

/** 验证阶梯可达上限（§3.1 V1–V4；V5 真人终审不占算力、各档同权）。 */
export type DeductionVerificationCeiling = "V1" | "V2" | "V3";

/**
 * 一包推演预算参数（run 起始注入形状，D2 留痕 `budget` 字段同
 * 形：档位＋各参数，实际消耗由 D2 另记）。数字字段 null＝不限
 * （Ultra/机主行）；verificationCeiling null＝V1–V4 全开。
 */
export interface DeductionBudget {
  tier: DeductionTier;
  /** 意图候选解读上限（§4.1）。 */
  intentCandidates: number | null;
  /** 形一候选方案上限（§6.1）。 */
  shapeOneCandidates: number | null;
  /** 形三每轮生成上限。 */
  shapeThreePerRound: number | null;
  /** 形三生成轮次上限。 */
  shapeThreeRounds: number | null;
  triggerGate: DeductionTriggerGate;
  verificationCeiling: DeductionVerificationCeiling | null;
  /** 并行分身数。 */
  parallelism: number | null;
  /** 推演轮次上限。 */
  rounds: number | null;
}

const PRO_PARAMS: Omit<DeductionBudget, "tier"> = {
  intentCandidates: 4,
  shapeOneCandidates: 6,
  shapeThreePerRound: 5,
  shapeThreeRounds: 2,
  triggerGate: "standard",
  verificationCeiling: "V3",
  parallelism: 3,
  rounds: 2,
};

const UNLIMITED_PARAMS: Omit<DeductionBudget, "tier"> = {
  intentCandidates: null,
  shapeOneCandidates: null,
  shapeThreePerRound: null,
  shapeThreeRounds: null,
  triggerGate: "standard",
  verificationCeiling: null,
  parallelism: null,
  rounds: null,
};

/**
 * §6.5.1 逐档参数表（经验初值，待 D2 留痕校准）。托管面下发的
 * 参数应与此表逐字一致——本表同时是框架缺省与测试钉的真源；
 * 站点/TG 各有一份镜像（跨仓无共享模块，改表须三处同改）。
 */
export const DEDUCTION_BUDGET_TABLE: Record<DeductionTier, DeductionBudget> = {
  free: {
    tier: "free",
    intentCandidates: 2,
    shapeOneCandidates: 3,
    shapeThreePerRound: 3,
    shapeThreeRounds: 1,
    triggerGate: "highest",
    verificationCeiling: "V1",
    parallelism: 1,
    rounds: 1,
  },
  plus: {
    tier: "plus",
    intentCandidates: 3,
    shapeOneCandidates: 4,
    shapeThreePerRound: 4,
    shapeThreeRounds: 2,
    triggerGate: "high",
    verificationCeiling: "V2",
    parallelism: 2,
    rounds: 2,
  },
  pro: { tier: "pro", ...PRO_PARAMS },
  ultra: { tier: "ultra", ...UNLIMITED_PARAMS },
  // 机主豁免不限（同 Ultra 行）。BYOK/自托管 2026-12-19 无硬
  // 限制批起同为不限：托管已停、算力用户自付，推演深度/广度/
  // 轮次不再按档节流（原 §6.5.3「BYOK Pro 起步」作废）；free/
  // plus/pro 行保留作历史档位数据与显式下发兼容。
  owner: { tier: "owner", ...UNLIMITED_PARAMS },
  byok: { tier: "byok", ...UNLIMITED_PARAMS },
  selfhosted: { tier: "selfhosted", ...UNLIMITED_PARAMS },
};

/** 无参数下发时的缺省预算（自托管 Pro 口径）。 */
export const DEFAULT_DEDUCTION_BUDGET: DeductionBudget =
  DEDUCTION_BUDGET_TABLE.selfhosted;

const TIERS: ReadonlySet<string> = new Set(Object.keys(DEDUCTION_BUDGET_TABLE));
const GATES: ReadonlySet<string> = new Set(["highest", "high", "standard"]);
const CEILINGS: ReadonlySet<string> = new Set(["V1", "V2", "V3"]);
const NUMERIC_KEYS = [
  "intentCandidates",
  "shapeOneCandidates",
  "shapeThreePerRound",
  "shapeThreeRounds",
  "parallelism",
  "rounds",
] as const;
const ALL_KEYS: ReadonlySet<string> = new Set([
  "tier",
  "triggerGate",
  "verificationCeiling",
  ...NUMERIC_KEYS,
]);

/**
 * 线上形状校验（协议面受理段用）：字段齐、枚举合法、数字为
 * 1–64 正整数或 null、未知键拒绝。合法回规范化副本，非法回
 * undefined——受理段据此 400 响亮拒绝（发送方以为节流生效却
 * 没生效是最坏假象，与 budget/tools 字段同纪律）。
 */
export function sanitizeDeductionBudget(raw: unknown): DeductionBudget | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (Object.keys(obj).some((key) => !ALL_KEYS.has(key))) return undefined;
  if (typeof obj.tier !== "string" || !TIERS.has(obj.tier)) return undefined;
  if (typeof obj.triggerGate !== "string" || !GATES.has(obj.triggerGate)) {
    return undefined;
  }
  if (
    obj.verificationCeiling !== null &&
    (typeof obj.verificationCeiling !== "string" ||
      !CEILINGS.has(obj.verificationCeiling))
  ) {
    return undefined;
  }
  for (const key of NUMERIC_KEYS) {
    const value = obj[key];
    if (
      value !== null &&
      (typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > 64)
    ) {
      return undefined;
    }
  }
  return {
    tier: obj.tier as DeductionTier,
    intentCandidates: obj.intentCandidates as number | null,
    shapeOneCandidates: obj.shapeOneCandidates as number | null,
    shapeThreePerRound: obj.shapeThreePerRound as number | null,
    shapeThreeRounds: obj.shapeThreeRounds as number | null,
    triggerGate: obj.triggerGate as DeductionTriggerGate,
    verificationCeiling: obj.verificationCeiling as
      | DeductionVerificationCeiling
      | null,
    parallelism: obj.parallelism as number | null,
    rounds: obj.rounds as number | null,
  };
}

/**
 * 预算指纹（答复缓存键隔离用）：参数不同＝推演范围不同，缓存
 * 答复不许跨档回放。只吃参数本体、不吃 tier 标签——同参数不同
 * 标签（pro/byok/selfhosted）同指纹，缓存可共享。
 */
export function deductionBudgetFingerprint(budget: DeductionBudget): string {
  const { tier: _tier, ...params } = budget;
  return createHash("sha256")
    .update(JSON.stringify(params))
    .digest("hex")
    .slice(0, 16);
}

/**
 * 题面规模档（§3.3）与订阅档正交，实际预算取更严者。小题规模
 * 档：候选 ≤4、轮次 ≤2、验证 ≤V2。规程段把这条规矩写给模型
 * 执行；本函数供 D2 留痕与测试钉同一口径。
 */
export function effectiveDeductionCaps(
  budget: DeductionBudget,
  scale: "small" | "large",
): DeductionBudget {
  if (scale === "large") return budget;
  const capNum = (value: number | null, cap: number): number =>
    value === null ? cap : Math.min(value, cap);
  const ceilingRank = { V1: 1, V2: 2, V3: 3 } as const;
  const ceiling =
    budget.verificationCeiling === null ||
    ceilingRank[budget.verificationCeiling] > 2
      ? "V2"
      : budget.verificationCeiling;
  return {
    ...budget,
    intentCandidates: capNum(budget.intentCandidates, 4),
    shapeOneCandidates: capNum(budget.shapeOneCandidates, 4),
    shapeThreePerRound: capNum(budget.shapeThreePerRound, 4),
    rounds: capNum(budget.rounds, 2),
    verificationCeiling: ceiling,
  };
}

const capText = (value: number | null): string =>
  value === null ? "unlimited" : `at most ${value}`;

const GATE_TEXT: Record<DeductionTriggerGate, string> = {
  highest:
    "Intent deliberation gate for this run is at its highest: only run the full intent layer when the consequence is major/irreversible or the ask hard-conflicts with a prior ruling; other vague asks go straight to act-with-stated-assumption or one clarifying question about the single key gap.",
  high: "Intent deliberation gate for this run is high: run the full intent layer only when a trigger below comes with high consequence or high uncertainty; otherwise use the light dispositions (act with stated assumption, or one clarifying question).",
  standard:
    "Intent deliberation gate for this run is standard: any trigger below starts the intent layer.",
};

/** 留痕通道形态：tool＝循环元工具 deduction_record；fenced＝无
 * 工具形态终答末尾 ```deduction 块（循环解析剥离落账）。 */
export type DeductionRecordChannel = "tool" | "fenced";

/**
 * 规程段版本（D2 起）：段文本任何变更必须 +1。规程段未登记进
 * prompt-versions 的 PROMPT_SOURCES，assemblyDigest 不随段变化
 * ——答复缓存摘要靠本版本后缀失效（见 agent-loop 缓存段），不
 * 许旧规程下的答复在新规程下回放。
 */
export const DEDUCTION_SEGMENT_VERSION = 4; // 2026-12-19：缺省预算改不限，段文本随之变

/**
 * 推演角色（T-234 D5，设计稿 §五 BW 群互派行）：互派任务书的
 * 角色字段——candidate 生成候选、falsify 证伪、blind-score
 * 盲评。验证侧（falsify/blind-score）与候选侧（candidate）必
 * 须由不同机器人承担（关键定卦不许单模型自评自决），独立性由
 * TeamDispatcher 受理段按链强制，不靠模型自觉。
 */
export type DeductionRole = "candidate" | "falsify" | "blind-score";

export const DEDUCTION_ROLES: readonly DeductionRole[] = [
  "candidate",
  "falsify",
  "blind-score",
];

export function isDeductionRole(value: unknown): value is DeductionRole {
  return (
    value === "candidate" || value === "falsify" || value === "blind-score"
  );
}

/** 角色侧：candidate 为生成侧，falsify/blind-score 为验证侧。 */
export function deductionRoleSide(role: DeductionRole): "candidate" | "verify" {
  return role === "candidate" ? "candidate" : "verify";
}

const ROLE_TEXT: Record<DeductionRole, string> = {
  candidate:
    "Your deliberation role in this delegated task is CANDIDATE GENERATION: produce genuinely different candidates within the caps above and record them; do not also judge or rank your own candidates — a different agent verifies, and your return is treated as unverified candidates, not a conclusion. State each candidate with the evidence or reasoning that would let a verifier falsify it.",
  falsify:
    "Your deliberation role in this delegated task is FALSIFICATION: the candidates in the task are someone else's work — try to break each one against evidence and constraints, independently of how they were produced. Report per candidate: holds / falls / insufficient evidence, with the named evidence for every fall. Do not generate replacement candidates and do not soften a fall into a maybe; insufficient evidence is its own verdict, never a default pass.",
  "blind-score":
    "Your deliberation role in this delegated task is BLIND SCORING: score each candidate in the task against the criteria stated there (criteria fixed before scoring — if none are stated, say so instead of inventing a line after seeing the candidates). Judge only the candidates as presented, not who or what produced them; deliver scores/ranking with per-candidate grounds, and never lower the line so someone passes.",
};

/** 本 run 的推演角色段（随规程段注入；无角色不注入）。 */
export function renderDeductionRoleSegment(role: DeductionRole): string {
  return ROLE_TEXT[role];
}

/**
 * 外部 agent 任务书角色简报（A2A 出站）：外部执行口没有规程段
 * 注入面，角色与预算帽只能随任务文本递送——回件仍是不可信数
 * 据、仍过本方验证，简报只是任务书不是信任凭证。
 */
export function deductionRoleBrief(
  role: DeductionRole,
  budget: DeductionBudget,
): string {
  return (
    `[Deliberation role: ${role}] ${ROLE_TEXT[role]} ` +
    `Budget caps for this task: single-choice candidates ${capText(budget.shapeOneCandidates)}; ` +
    `generated candidates per round ${capText(budget.shapeThreePerRound)}; ` +
    `verification ${budget.verificationCeiling === null ? "up to V4" : `up to ${budget.verificationCeiling}`}. ` +
    `A subset candidate set is never truncated. If verification cannot settle it, report unsettled instead of picking by feel.\n\n`
  );
}

const RECORD_FIELDS_TEXT =
  'shape (one of "single-choice", "subset", "generation", "composite", "ranking", "intent", "mixed"), shapeReason (one sentence, at most 200 chars), candidates (array of {id, label}, label at most 120 chars), eliminations (array of {id, basis, verificationTier?}, basis at most 300 chars naming the evidence or constraint), survivors (array of candidate ids; more than one and zero are both allowed), decider (one of "verification", "ranking", "user", "assumption", "unsettled"); optional: rejudgedFrom (the earlier shape when you re-judged mid-course), assumption (the stated assumption verbatim, at most 500 chars — required when decider is "assumption"), verificationTierUsed ("V1".."V5"), roundsUsed, safetyFloor (true only for the money/production/irreversible V2 floor)';

function recordSegment(budget: DeductionBudget, channel: DeductionRecordChannel): string {
  const caps =
    `The caps are hard, not advice: single-choice candidates ${capText(budget.shapeOneCandidates)}; ` +
    `generation candidates per record ${capText(budget.shapeThreePerRound)} and generation records this run ${capText(budget.shapeThreeRounds)}; ` +
    `intent readings ${capText(budget.intentCandidates)}; verification ${budget.verificationCeiling === null ? "up to V4" : `up to ${budget.verificationCeiling}`} ` +
    `(V5, the user's own verdict, is never rationed; the money/production/irreversible V2 floor may exceed the ceiling only when you mark safetyFloor:true, and only up to V2). ` +
    "A subset candidate set is never truncated by budget — only a sanity bound of 64 candidates per record applies to every shape, so split a larger subset into several records instead of dropping candidates. " +
    "An over-cap or malformed record is rejected with the cap and the count to cut to; trim and record again — rejected attempts count as consumption. " +
    "For open generation, record before presenting: the candidates you present are exactly the candidates in the record, no more, and offer another round instead of presenting past the cap.";
  const triggerNote =
    "Naming, brainstorming, option comparison, ranking, planning a multi-part answer, and judging which items hold are all deliberation — they trigger recording even when the answer feels direct. A final answer that presents generated candidates without a prior record is incomplete. ";
  if (channel === "tool") {
    return (
      triggerNote +
      "Record every deliberation you actually run: after settling and before the final answer, call the deduction_record tool once per deliberation segment with " +
      RECORD_FIELDS_TEXT +
      ". Do not record when you did not deliberate (clear questions answered directly need no record), and never mention the record to the user. " +
      caps
    );
  }
  return (
    triggerNote +
    "Record every deliberation you actually run: this run has no tools, so after settling, append exactly one fenced block starting with the line ```deduction and ending with a closing fence, containing one JSON object with " +
    RECORD_FIELDS_TEXT +
    ", at the very end of your final answer, after all prose. The block is stripped before the user sees the answer and is never shown to them; do not mention it. Do not append a block when you did not deliberate (clear questions answered directly need no record). An invalid or over-cap block is sent back for correction instead of being delivered. " +
    caps
  );
}

/**
 * 推演规程段（注入系统提示稳定桶）：五形判形、意图层两层、定
 * 卦分流、验证阶梯、止损、正确性底线与 D2 留痕通道，预算数
 * 字只从注入参数渲染。模型无关措辞——不点名任何厂商、不依赖
 * 某家语感；关键定卦不许单模型自评自决（交叉/盲评/用户三者
 * 之一）。channel 按 run 形态渲染留痕通道（有工具＝元工具，
 * 无工具＝终答末尾 fenced 块）。
 */
export function renderDeductionSegment(
  budget: DeductionBudget,
  channel: DeductionRecordChannel = "tool",
  role?: DeductionRole,
): string {
  const ceiling =
    budget.verificationCeiling === null
      ? "verification up to V4"
      : `verification up to ${budget.verificationCeiling}`;
  return [
    "## Reasoning protocol",
    `Deliberation budget for this run: intent readings ${capText(budget.intentCandidates)}; single-choice candidates ${capText(budget.shapeOneCandidates)}; generated candidates per round ${capText(budget.shapeThreePerRound)} over ${capText(budget.shapeThreeRounds)} generation round(s); parallel branches ${capText(budget.parallelism)}; deliberation rounds ${capText(budget.rounds)}; ${ceiling} (V5, the user's own final check, is never rationed). For a small task the stricter of this budget and the small-task caps (candidates at most 4, rounds at most 2, verification at most V2) applies — but no cap ever truncates a shape-2 candidate set or lowers the money/production/irreversible V2 floor below.`,
    GATE_TEXT[budget.triggerGate],
    "Deliberate only when it can change the outcome: the ask is ambiguous in a way that changes what you would do, routes diverge with real cost/risk differences, the action is irreversible or touches money/production, sources or models disagree, or the user asks you to think it through. Clear factual questions and clear instructions are answered or done directly — never deliberate as a ritual, and never let deliberation dilute fixing an obvious problem on the spot. A factual question with no source is answered \"I don't know\" after checking; deliberation never manufactures facts.",
    `First judge the answer shape, then pick the method — shape judgment comes before any generation, and a set judged shape 2 is never fed through the generation cap; never assume exactly one survivor before judging. (1) Single-choice: candidates are exclusive and exactly one is right — falsify each, then positively confirm the survivor; if all fall, the candidate set or the reading is wrong, do not force a pick. (2) Subset: any number may hold, including zero — verify each candidate independently, keep holds / fails / insufficient-evidence as three explicit sets, never pad the holds to have an answer and never stop early because some already hold; this candidate set is never truncated by budget. (3) Open generation: no candidate set exists — generate for diversity first, then switch to shape 1, 2, or 5 to judge; generating and judging in the same step kills diversity; the per-round cap counts what you present, so one reply round shows ${budget.shapeThreePerRound === null ? "as many generated candidates as the task earns" : `at most ${budget.shapeThreePerRound} generated candidates in total`} however they are grouped — declare how many you will present first, list exactly that many, and offer another round instead of exceeding it. (4) Composite: the answer is assembled from parts — verify each part, then verify the joints (who writes/reads/consumes each key state, side effects included); parts verified but joints unverified is not done. (5) Ranking: no true/false, only strength — score blind against criteria fixed before scoring, deliver the over-the-line set in rank order, never lower the line so someone passes. Mixed tasks are judged per segment; a wrong shape call is re-judged mid-course, not pushed through.`,
    "Vague asks have no ready-made judge, so build one: list genuinely different readings of what the user wants (readings may co-hold — one sentence can ask for two things), then eliminate readings against constraints — conversation and memory, the user's prior rulings, cost and risk, irreversibility. Every elimination needs a named constraint, not a feeling; a new explicit instruction overrides an old ruling, but say so when it does. Then split by survivors and stakes: one survivor — do it (major actions still go through approval, which is an execution gate, not a deliberation gate); several survivors and low/reversible stakes — act on the most likely reading and state the assumption in its own sentence so the user can overturn it in one line; several survivors and major/irreversible stakes — put the surviving options to the user with the choice tool, one consequence line each, never gamble on major ambiguity; zero survivors — ask about the single most critical gap, one question only.",
    "When a judge exists, verify in tiers and spend cheap first: V1 self-check (tests, logs, hashes, source text), V2 independent cross-check by another agent/model, V3 blind scoring against pre-fixed criteria, V4 live race of candidates on the real task, V5 the user's own hands-on verdict for feel/appearance (until then say \"shipped, awaiting your check\", never \"fixed\"). Machine-checkable questions start at V1; money, production, or irreversible work always gets V2 after V1 and the approval gate, at every budget level — that safety floor is platform-covered, does not count against the verification ceiling above, and is never rationed away. Route disputes are settled by eliminating what does not run, then V4/V3, never by gut feel; key decisions are never settled by one model's self-assessment alone. Survivors earn more verification; the weakened stay on record, not deleted.",
    recordSegment(budget, channel),
    "Delegating deliberation to other agents: when you hand part of a deliberation to another bot or external agent (delegate_to_agent / ask_teammate), assign a deliberation role — deductionRole \"candidate\" to generate candidates, \"falsify\" to break candidates against evidence, \"blind-score\" to score them blind. The verifying side must be a different agent than the one that produced the candidates; a return from a delegated role is input to your convergence, never a verdict by itself — it still passes your verification and constraints before anything is settled, and the record's decider names who actually settled it.",
    ...(role ? [renderDeductionRoleSegment(role)] : []),
    "Floors that no budget lowers: if verification cannot settle it, escalate one tier for a final round (escalation past the ceiling is floor-only, and V5 is the user's verdict, never a self-escalation), hand the choice to the user, or report it unsettled with what was checked and where it splits — never pick by feel and deliver. Asking the user (choice tool, one clarifying question, stating an assumption) costs no deliberation budget and is never skipped to save it. Present sets as sets and rankings as rankings; state assumptions visibly; report unsettled as unsettled. Keep deliberation invisible otherwise: no process theatre, no jargon. Only when the budget actually narrowed the scope and changed the conclusion, say so in one plain sentence about scope; never blame the user's plan or tier for a weaker answer, and never use budget as an excuse — conclusions stand on verified ground or are reported unsettled. Parallel racing (marathon) runs only when the user selected it; deliberation never silently starts multi-key spend.",
  ].join("\n");
}

/** 推演预算入账事件（D1 先落预算账，D2 推演事件在此基础上扩）。 */
export const LOOP_DEDUCTION_BUDGET_EVENT = "loop/deduction-budget";

/* —— D2 留痕接线（设计稿 §6.4/§6.5/§九 D2）——
 * 留痕通道＝循环元工具 deduction_record（仿 tool_search：不注
 * 册 ToolRegistry，run 内合成 def 注入工具面）；无工具形态回落
 * 终答末尾 ```deduction fenced JSON 块，循环解析、校验、剥离
 * 落账。硬帽在此纯函数校验——提示层软约束管不住生成条数（D1
 * 实证），帽的执行面是这里：超帽/非法拒绝并明示砍到多少，模
 * 型修剪后重调；被拒次数计入消耗。形二永不截断（只 sanity
 * 64，超了拆多条 record，不许丢候选）。 */

export const DEDUCTION_RECORD_TOOL_NAME = "deduction_record";
/** 一次推演留痕入账（接受/拒绝/呈现剥除同事件、disposition 区分）。 */
export const LOOP_DEDUCTION_EVENT = "loop/deduction";
/** run 收尾消耗汇总（有 record 或被拒尝试才落）。 */
export const LOOP_DEDUCTION_CONSUMPTION_EVENT = "loop/deduction-consumption";
/** 候选总数 sanity 上限（全形；形二只受此限、不受预算截断）。 */
export const DEDUCTION_CANDIDATE_SANITY_CAP = 64;

export type DeductionShape =
  | "single-choice"
  | "subset"
  | "generation"
  | "composite"
  | "ranking"
  | "intent"
  | "mixed";
export type DeductionDecider =
  | "verification"
  | "ranking"
  | "user"
  | "assumption"
  | "unsettled";
export type DeductionVerificationTier = "V1" | "V2" | "V3" | "V4" | "V5";

export interface DeductionCandidate {
  id: string;
  label: string;
}
export interface DeductionElimination {
  id: string;
  basis: string;
  verificationTier?: DeductionVerificationTier;
}
/** §6.4 最小字段集（safetyFloor 为 §6.5.2 底线例外标记）。 */
export interface DeductionRecord {
  shape: DeductionShape;
  shapeReason: string;
  rejudgedFrom?: DeductionShape;
  candidates: DeductionCandidate[];
  eliminations: DeductionElimination[];
  survivors: string[];
  decider: DeductionDecider;
  assumption?: string;
  verificationTierUsed?: DeductionVerificationTier;
  roundsUsed?: number;
  safetyFloor?: boolean;
}

export type DeductionValidation =
  | { ok: true; record: DeductionRecord }
  | {
      ok: false;
      code: "deduction-over-cap" | "deduction-invalid";
      issues: string[];
    };

const SHAPES: ReadonlySet<string> = new Set([
  "single-choice",
  "subset",
  "generation",
  "composite",
  "ranking",
  "intent",
  "mixed",
]);
const DECIDERS: ReadonlySet<string> = new Set([
  "verification",
  "ranking",
  "user",
  "assumption",
  "unsettled",
]);
const TIERS_V: ReadonlySet<string> = new Set(["V1", "V2", "V3", "V4", "V5"]);
const RECORD_KEYS: ReadonlySet<string> = new Set([
  "shape",
  "shapeReason",
  "rejudgedFrom",
  "candidates",
  "eliminations",
  "survivors",
  "decider",
  "assumption",
  "verificationTierUsed",
  "roundsUsed",
  "safetyFloor",
]);
const TIER_RANK: Record<DeductionVerificationTier, number> = {
  V1: 1,
  V2: 2,
  V3: 3,
  V4: 4,
  V5: 5,
};

/** 判形枚举守卫（计划卡 D3 等消费面共用同一词表，不另造）。 */
export function isDeductionShape(value: unknown): value is DeductionShape {
  return typeof value === "string" && SHAPES.has(value);
}

/** 验证档枚举守卫（V1–V5）。 */
export function isDeductionVerificationTier(
  value: unknown,
): value is DeductionVerificationTier {
  return typeof value === "string" && TIERS_V.has(value);
}

/** 验证档序数（V1 最低、V5 最高）：ceiling 比较与 max 派生共用。 */
export function deductionTierRank(tier: DeductionVerificationTier): number {
  return TIER_RANK[tier];
}

/**
 * run 级推演摘要（T-234 D3）：计划卡判形/验证两栏的同源数据——
 * 只从本 run 已接受的 record 派生，不另造。shape/decider 取最后
 * 一条 record（最终判形），verificationTierUsed 取全 run 最高档
 * （与 loop/deduction-consumption 同口径）。无 record 返回
 * undefined：无推演记录就不呈现判形，永不编造。shapeReason 是
 * 模型自由文本，只进内部同账块，协议出口白名单不放行（白标面
 * 品牌泄漏防线，见 protocol/events.ts deductionFromFinished）。
 */
export interface DeductionRunSummary {
  shape: DeductionShape;
  decider: DeductionDecider;
  verificationTierUsed?: DeductionVerificationTier;
  /** 本 run 已接受 record 数。 */
  records: number;
}

export function deductionRunSummary(
  records: readonly DeductionRecord[],
): DeductionRunSummary | undefined {
  const last = records[records.length - 1];
  if (!last) return undefined;
  let tier: DeductionVerificationTier | undefined;
  for (const record of records) {
    const used = record.verificationTierUsed;
    if (used && (!tier || TIER_RANK[used] > TIER_RANK[tier])) tier = used;
  }
  return {
    shape: last.shape,
    decider: last.decider,
    ...(tier ? { verificationTierUsed: tier } : {}),
    records: records.length,
  };
}

/**
 * 留痕硬帽校验（纯函数）：形状/字段钳制（label≤120、basis≤300、
 * assumption≤500、shapeReason≤200，超限拒绝并明示上限、由模型
 * 缩短重调，不静默截断原文）＋逐形帽（single-choice≤形一帽、
 * generation 每 record≤每轮帽且本 run generation record 数≤轮
 * 次帽、intent≤意图帽、subset/composite/ranking/mixed 只 sanity
 * 64）＋id 引用完整性（survivors/eliminations ⊆ candidates、无
 * 重复、存活与淘汰不重叠）＋decider=assumption 必带 assumption
 * ＋verificationTierUsed 不超 ceiling（safetyFloor:true 时 V2 底
 * 线例外、只到 V2；V5 用户终审永不节流）。null 帽＝不限。
 */
export function validateDeductionRecord(
  raw: unknown,
  budget: DeductionBudget,
  context: { generationRecordsSoFar: number },
): DeductionValidation {
  const invalid = (issues: string[]): DeductionValidation => ({
    ok: false,
    code: "deduction-invalid",
    issues,
  });
  const overCap = (issues: string[]): DeductionValidation => ({
    ok: false,
    code: "deduction-over-cap",
    issues,
  });
  if (!isPlainObject(raw)) return invalid(["record must be a JSON object"]);
  const unknownKeys = Object.keys(raw).filter((key) => !RECORD_KEYS.has(key));
  if (unknownKeys.length) {
    return invalid([`unknown field(s): ${unknownKeys.join(", ")}`]);
  }
  const issues: string[] = [];
  const shape = raw.shape;
  if (typeof shape !== "string" || !SHAPES.has(shape)) {
    issues.push(
      'shape must be one of "single-choice", "subset", "generation", "composite", "ranking", "intent", "mixed"',
    );
  }
  const shapeReason = raw.shapeReason;
  if (typeof shapeReason !== "string" || !shapeReason.trim()) {
    issues.push("shapeReason must be a non-empty one-sentence string");
  } else if (shapeReason.length > 200) {
    issues.push(`shapeReason is ${shapeReason.length} chars; shorten to at most 200`);
  }
  if (
    raw.rejudgedFrom !== undefined &&
    (typeof raw.rejudgedFrom !== "string" || !SHAPES.has(raw.rejudgedFrom))
  ) {
    issues.push("rejudgedFrom must be a valid shape when present");
  }
  const decider = raw.decider;
  if (typeof decider !== "string" || !DECIDERS.has(decider)) {
    issues.push(
      'decider must be one of "verification", "ranking", "user", "assumption", "unsettled"',
    );
  }
  if (raw.assumption !== undefined) {
    if (typeof raw.assumption !== "string" || !raw.assumption.trim()) {
      issues.push("assumption must be a non-empty string when present");
    } else if (raw.assumption.length > 500) {
      issues.push(`assumption is ${raw.assumption.length} chars; shorten to at most 500`);
    }
  } else if (decider === "assumption") {
    issues.push('decider "assumption" requires the assumption text verbatim');
  }
  if (
    raw.verificationTierUsed !== undefined &&
    (typeof raw.verificationTierUsed !== "string" ||
      !TIERS_V.has(raw.verificationTierUsed))
  ) {
    issues.push('verificationTierUsed must be one of "V1".."V5" when present');
  }
  if (
    raw.roundsUsed !== undefined &&
    (typeof raw.roundsUsed !== "number" ||
      !Number.isInteger(raw.roundsUsed) ||
      raw.roundsUsed < 1 ||
      raw.roundsUsed > 64)
  ) {
    issues.push("roundsUsed must be an integer between 1 and 64 when present");
  }
  if (raw.safetyFloor !== undefined && typeof raw.safetyFloor !== "boolean") {
    issues.push("safetyFloor must be a boolean when present");
  }

  const candidates: DeductionCandidate[] = [];
  if (!Array.isArray(raw.candidates) || raw.candidates.length === 0) {
    issues.push("candidates must be a non-empty array of {id, label}");
  } else {
    const seen = new Set<string>();
    raw.candidates.forEach((entry, index) => {
      if (!isPlainObject(entry)) {
        issues.push(`candidates[${index}] must be an object {id, label}`);
        return;
      }
      const extra = Object.keys(entry).filter((k) => k !== "id" && k !== "label");
      if (extra.length) {
        issues.push(`candidates[${index}] has unknown field(s): ${extra.join(", ")}`);
      }
      const id = entry.id;
      const label = entry.label;
      if (typeof id !== "string" || !id.trim() || id.length > 64) {
        issues.push(`candidates[${index}].id must be a non-empty string of at most 64 chars`);
        return;
      }
      if (seen.has(id)) {
        issues.push(`duplicate candidate id "${id}"`);
        return;
      }
      seen.add(id);
      if (typeof label !== "string" || !label.trim()) {
        issues.push(`candidates[${index}].label must be a non-empty string`);
        return;
      }
      if (label.length > 120) {
        issues.push(
          `candidates[${index}].label is ${label.length} chars; shorten to at most 120`,
        );
        return;
      }
      candidates.push({ id, label });
    });
  }
  const candidateIds = new Set(candidates.map((c) => c.id));

  const eliminations: DeductionElimination[] = [];
  if (!Array.isArray(raw.eliminations)) {
    issues.push("eliminations must be an array (empty when nothing was eliminated)");
  } else {
    const seen = new Set<string>();
    raw.eliminations.forEach((entry, index) => {
      if (!isPlainObject(entry)) {
        issues.push(`eliminations[${index}] must be an object {id, basis}`);
        return;
      }
      const extra = Object.keys(entry).filter(
        (k) => k !== "id" && k !== "basis" && k !== "verificationTier",
      );
      if (extra.length) {
        issues.push(`eliminations[${index}] has unknown field(s): ${extra.join(", ")}`);
      }
      const id = entry.id;
      const basis = entry.basis;
      if (typeof id !== "string" || !candidateIds.has(id)) {
        issues.push(`eliminations[${index}].id must reference a candidate id`);
        return;
      }
      if (seen.has(id)) {
        issues.push(`duplicate elimination for candidate "${id}"`);
        return;
      }
      seen.add(id);
      if (typeof basis !== "string" || !basis.trim()) {
        issues.push(`eliminations[${index}].basis must name the evidence or constraint`);
        return;
      }
      if (basis.length > 300) {
        issues.push(
          `eliminations[${index}].basis is ${basis.length} chars; shorten to at most 300`,
        );
        return;
      }
      if (
        entry.verificationTier !== undefined &&
        (typeof entry.verificationTier !== "string" ||
          !TIERS_V.has(entry.verificationTier))
      ) {
        issues.push(`eliminations[${index}].verificationTier must be one of "V1".."V5"`);
        return;
      }
      eliminations.push({
        id,
        basis,
        ...(entry.verificationTier !== undefined
          ? { verificationTier: entry.verificationTier as DeductionVerificationTier }
          : {}),
      });
    });
  }

  const survivors: string[] = [];
  if (!Array.isArray(raw.survivors)) {
    issues.push("survivors must be an array of candidate ids (zero is allowed)");
  } else {
    const seen = new Set<string>();
    for (const id of raw.survivors) {
      if (typeof id !== "string" || !candidateIds.has(id)) {
        issues.push(`survivors entry ${JSON.stringify(id)} must reference a candidate id`);
        continue;
      }
      if (seen.has(id)) {
        issues.push(`duplicate survivor "${id}"`);
        continue;
      }
      seen.add(id);
      survivors.push(id);
    }
  }
  const eliminatedIds = new Set(eliminations.map((e) => e.id));
  for (const id of survivors) {
    if (eliminatedIds.has(id)) {
      issues.push(`candidate "${id}" cannot be both eliminated and a survivor`);
    }
  }
  if (issues.length) return invalid(issues);

  // —— 硬帽（形状合法后才计量，帽值与砍法明示）——
  const count = candidates.length;
  const capIssues: string[] = [];
  if (count > DEDUCTION_CANDIDATE_SANITY_CAP) {
    capIssues.push(
      `${count} candidates exceed the sanity bound of ${DEDUCTION_CANDIDATE_SANITY_CAP} per record; split into several records (subset sets are never budget-truncated — record them in parts, do not drop candidates)`,
    );
  }
  const shapeValue = shape as DeductionShape;
  if (
    shapeValue === "single-choice" &&
    budget.shapeOneCandidates !== null &&
    count > budget.shapeOneCandidates
  ) {
    capIssues.push(
      `single-choice record has ${count} candidates; the cap for this run is ${budget.shapeOneCandidates} — cut to at most ${budget.shapeOneCandidates}`,
    );
  }
  if (shapeValue === "generation") {
    if (
      budget.shapeThreePerRound !== null &&
      count > budget.shapeThreePerRound
    ) {
      capIssues.push(
        `generation record has ${count} candidates; the per-round cap for this run is ${budget.shapeThreePerRound} — cut to at most ${budget.shapeThreePerRound} and present exactly those`,
      );
    }
    if (
      budget.shapeThreeRounds !== null &&
      context.generationRecordsSoFar >= budget.shapeThreeRounds
    ) {
      capIssues.push(
        `generation rounds exhausted: this run already has ${context.generationRecordsSoFar} generation record(s), cap is ${budget.shapeThreeRounds} — present from the existing record or offer another round to the user instead of recording more`,
      );
    }
  }
  if (
    shapeValue === "intent" &&
    budget.intentCandidates !== null &&
    count > budget.intentCandidates
  ) {
    capIssues.push(
      `intent record has ${count} readings; the cap for this run is ${budget.intentCandidates} — cut to at most ${budget.intentCandidates}`,
    );
  }
  const tierUsed = raw.verificationTierUsed as
    | DeductionVerificationTier
    | undefined;
  if (tierUsed !== undefined && tierUsed !== "V5") {
    const ceilingRank =
      budget.verificationCeiling === null
        ? 4
        : TIER_RANK[budget.verificationCeiling];
    const floorException =
      raw.safetyFloor === true && tierUsed === "V2" && ceilingRank < 2;
    if (TIER_RANK[tierUsed] > ceilingRank && !floorException) {
      capIssues.push(
        `verificationTierUsed ${tierUsed} exceeds this run's verification ceiling ${budget.verificationCeiling ?? "V4"}; only the money/production/irreversible V2 floor (safetyFloor:true) may exceed the ceiling, and only up to V2`,
      );
    }
  }
  if (capIssues.length) return overCap(capIssues);

  return {
    ok: true,
    record: {
      shape: shapeValue,
      shapeReason: shapeReason as string,
      ...(raw.rejudgedFrom !== undefined
        ? { rejudgedFrom: raw.rejudgedFrom as DeductionShape }
        : {}),
      candidates,
      eliminations,
      survivors,
      decider: decider as DeductionDecider,
      ...(raw.assumption !== undefined
        ? { assumption: raw.assumption as string }
        : {}),
      ...(tierUsed !== undefined ? { verificationTierUsed: tierUsed } : {}),
      ...(raw.roundsUsed !== undefined
        ? { roundsUsed: raw.roundsUsed as number }
        : {}),
      ...(raw.safetyFloor !== undefined
        ? { safetyFloor: raw.safetyFloor as boolean }
        : {}),
    },
  };
}

/** 元工具定义（不注册进 ToolRegistry，只在有工具 run 的请求 defs
 * 里合成出现，仿 TOOL_SEARCH_DEF）。 */
export const DEDUCTION_RECORD_DEF = {
  name: DEDUCTION_RECORD_TOOL_NAME,
  description:
    "Record one deliberation you actually ran under the reasoning protocol, after settling and before the final answer. " +
    "Pass shape, shapeReason, candidates [{id,label}], eliminations [{id,basis,verificationTier?}], survivors [candidate ids], " +
    'decider ("verification"|"ranking"|"user"|"assumption"|"unsettled"), and optionally rejudgedFrom, assumption (required when decider is "assumption"), ' +
    "verificationTierUsed, roundsUsed, safetyFloor (true only for the money/production/irreversible V2 floor). " +
    "Caps in the reasoning protocol are hard: an over-cap or malformed record is rejected with the cap and the count to cut to — trim and call again. " +
    "For open generation, record before presenting; the candidates you present are exactly the recorded candidates. " +
    "Do not call this when you did not deliberate, and never mention the record to the user.",
  parameters: {
    type: "object",
    properties: {
      shape: {
        type: "string",
        enum: [
          "single-choice",
          "subset",
          "generation",
          "composite",
          "ranking",
          "intent",
          "mixed",
        ],
      },
      shapeReason: { type: "string", maxLength: 200 },
      rejudgedFrom: {
        type: "string",
        enum: [
          "single-choice",
          "subset",
          "generation",
          "composite",
          "ranking",
          "intent",
          "mixed",
        ],
      },
      candidates: {
        type: "array",
        minItems: 1,
        maxItems: DEDUCTION_CANDIDATE_SANITY_CAP,
        items: {
          type: "object",
          properties: {
            id: { type: "string", maxLength: 64 },
            label: { type: "string", maxLength: 120 },
          },
          required: ["id", "label"],
          additionalProperties: false,
        },
      },
      eliminations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            basis: { type: "string", maxLength: 300 },
            verificationTier: {
              type: "string",
              enum: ["V1", "V2", "V3", "V4", "V5"],
            },
          },
          required: ["id", "basis"],
          additionalProperties: false,
        },
      },
      survivors: { type: "array", items: { type: "string" } },
      decider: {
        type: "string",
        enum: ["verification", "ranking", "user", "assumption", "unsettled"],
      },
      assumption: { type: "string", maxLength: 500 },
      verificationTierUsed: {
        type: "string",
        enum: ["V1", "V2", "V3", "V4", "V5"],
      },
      roundsUsed: { type: "integer", minimum: 1, maximum: 64 },
      safetyFloor: { type: "boolean" },
    },
    required: [
      "shape",
      "shapeReason",
      "candidates",
      "eliminations",
      "survivors",
      "decider",
    ],
    additionalProperties: false,
  },
};

/* —— chat-only fenced 块解析（D51 收口 fenced-block 叶）—— */

export type DeductionBlockParse = FencedBlockParse;

/** 从终答文本提取 ```deduction 块（口径见 fenced-block 叶）。 */
export function extractDeductionBlock(text: string): DeductionBlockParse {
  return extractFencedBlock(text, "deduction");
}

/* —— 形三呈现硬闸纯函数 —— */

// 只数顶层枚举行：缩进 ≥2 的子项多为理由/步骤展开，不算候选呈现。
const ENUMERATION_LINE =
  /^[ ]{0,1}(?:\*\*|__)?[ \t]*(?:\d{1,3}[.)、]|[一二三四五六七八九十]{1,3}[、.]|[(（]\d{1,3}[)）]|[-*•·])[ \t]*\S/;

/** 数终答枚举行（编号/项目符号行）。 */
export function countEnumerationLines(text: string): number {
  return text.split("\n").filter((line) => ENUMERATION_LINE.test(line)).length;
}

/**
 * record 候选 label 在终答中的出现率：label 全文或其首段（破折
 * 号/冒号/括号前的主名，≥2 字）出现在终答即算出现。≥半数出现
 * 才判定这串枚举就是候选呈现（防误伤步骤清单）。
 */
export function candidateLabelPresence(
  text: string,
  labels: readonly string[],
): { present: number; total: number } {
  let present = 0;
  for (const label of labels) {
    const head = label.split(/[—–\-:：(（]/)[0]!.trim();
    if (
      text.includes(label) ||
      (head.length >= 2 && text.includes(head))
    ) {
      present++;
    }
  }
  return { present, total: labels.length };
}

/**
 * 机械剥除超出帽的枚举行（保留前 cap 条枚举）＋尾注一句可再来
 * 一轮。尾注语言随正文（有汉字用中文，否则英文）。
 */
export function trimEnumerationPresentation(text: string, cap: number): string {
  let kept = 0;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (ENUMERATION_LINE.test(line)) {
      kept++;
      if (kept > cap) continue;
    }
    out.push(line);
  }
  const note = /[一-鿿]/.test(text)
    ? `（已按本轮上限只列前 ${cap} 个；想要更多可以再来一轮。）`
    : `(Only the first ${cap} are listed, per this round's cap; ask for another round if you want more.)`;
  return `${out.join("\n").trimEnd()}\n\n${note}`;
}
