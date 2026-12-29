// loop309 human-fit P2-11: 任务后技能草稿人审入库 + 失败避坑条目。
// 背景（human-fit-20261229 REPORT P2-11 / E.2）：teach 是显式入口
// （用户主动录），缺隐式学习——任务成功后自动起草技能/流程草稿、
// 人审入库；失败任务自动起草「下次避坑」条目。纠正学习若只靠
// 提示词，弱模型必丢，用户被迫每次重复交代。
//
// 本叶只做确定性草稿生成 + 人审门逻辑，零行为接线：
// - 草稿默认不入库：status 恒为 pending-review（扫描 block 时
//   blocked）、stored 恒为 false。本叶不写任何存储、不启用技能；
//   人审批准也只是「可由装配侧按既有 SkillStore draft 路径入库」
//   （storeAs:"draft"，draft 不可启用、启用仍走既有准入闸），
//   批准 ≠ 启用 ≠ 已入库。
// - 人审门哈希绑定：批准必须带审阅人 + 与当前正文逐字对应的
//   contentHash（编辑过正文旧批准自动失效，同 save-scan 的
//   TOCTOU 纪律）；扫描 block 永不可批准（确认不能覆盖）；
//   warn 须同指纹确认（saveGate）；过期草稿不可批准；
//   钱/删除/外发/密钥类敏感草稿另须 confirmSensitive 明示。
// - 拒绝/删除即弃稿：返回 discarded 且不回正文，装配侧据此删
//   待审件；草稿 deletable 恒 true（可查看/可删，不静默永久化）。
// - 不含密钥：输入形状只收 goal/steps 的 action/tool/note 等
//   人话字段，永不收工具参数 args（多余字段忽略、不回显）；
//   全部文本入稿前过 redactSecrets + 控制/bidi 字符剥离 +
//   URL 查询串剥离（同 teach 纪律：记录时脱敏，不靠事后清洗）。
// - 失败避坑是结构化条目（trigger/failureKind/failure/attempted/
//   avoid/checkFirst），failureKind 复用 loop300 错误人话三类
//   （retry/config/clarify），不新造分类；同样走同一人审门。
// - 确定性：id/fingerprint 由规范化内容哈希派生（同任务同草稿，
//   装配侧据此去重），时间由调用方注入 now；零模型、零网络。
// - 不加工具（计数保持 328）、零新 i18n 键、不改既有行为：
//   本叶无人引用时生产逐字不变。装配侧接线（任务结束钩子、
//   待审列表 UI、入库调用）归后续合并轮，本轮只钉逻辑与安全界。

import { createHash } from "node:crypto";
import { redactSecrets } from "../kernel/redact.js";
import { humanErrorFor300, type HumanErrorKind300 } from "../tools/error-human.js";
import { sliceZeroOneHundredSixty } from "../runtime/slice-zero-one-hundred-sixty.js"; /* D305 */
import { buildSkillDoc, parseSkillDoc } from "./doc.js";
import { scanSkillSave, saveGate, type SaveScanVerdict } from "./save-scan.js";
import { TEACH_CARD_HEADINGS, parseTeachCardSections } from "./teach.js";
import type { SkillTestRunResult, StepRunOutcome } from "./test-run.js"; /* loop324 类型缝 */
import type { EvalQuery } from "./trigger-eval.js"; /* loop324 类型缝 */

/** 草稿步骤上限（超出截断并在正文/摘要明示，不冒充完整）。 */
export const TASK_DRAFT_STEPS_CAP309 = 30;
/** 待审草稿有效期：30 天未审自动过期，不可再批准（防陈年草稿入库）。 */
export const TASK_DRAFT_TTL_MS309 = 30 * 24 * 60 * 60 * 1000;

const GOAL_CAP = 200;
const LINE_CAP = 240;
const LIST_CAP = 12;

export type TaskDraftKind309 = "skill" | "pitfall";
export type TaskDraftStatus309 = "pending-review" | "blocked";

export interface TaskStep309 {
  /** 工具名（可选）；只记名字，永不记参数。 */
  tool?: string;
  /** 这一步做了什么（人话一句）。 */
  action: string;
  note?: string;
}

export interface TaskSuccessInput309 {
  goal: string;
  steps: readonly TaskStep309[];
  /** 适用时机（缺省由 goal 派生，人审时可改）。 */
  whenToUse?: string;
  checkpoints?: readonly string[];
  askFirst?: readonly string[];
}

export interface TaskFailureInput309 {
  goal: string;
  /** 失败内部码（可选）：经 loop300 映射三类，码本身不进人话正文。 */
  errorCode?: string;
  /** 失败现象（人话一句）。 */
  failure: string;
  attempted?: readonly string[];
  /** 下次避坑动作（缺省按 failureKind 派生默认句，人审可改）。 */
  avoid?: string;
  checkFirst?: readonly string[];
}

export interface PitfallEntry309 {
  trigger: string;
  failureKind: HumanErrorKind300;
  failure: string;
  attempted: string[];
  avoid: string;
  checkFirst: string[];
}

export interface TaskDraft309 {
  id: string;
  kind: TaskDraftKind309;
  status: TaskDraftStatus309;
  /** 恒 false：本叶从不入库，批准后由装配侧入库。 */
  stored: false;
  deletable: true;
  createdAt: number;
  expiresAt: number;
  /** SKILL.md 正文（source: task-draft309），人审面展示/编辑对象。 */
  content: string;
  contentHash: string;
  /** 规范化内容指纹：同任务重复起草同值，装配侧去重用。 */
  fingerprint: string;
  /** 含钱/删除/外发/密钥类步骤：批准另须 confirmSensitive。 */
  sensitive: boolean;
  scanVerdict: SaveScanVerdict;
  summary: { goal: string; stepCount: number; tools: string[]; truncated: boolean };
  pitfall?: PitfallEntry309;
}

export interface TaskDraftResult309 {
  eligible: boolean;
  /** 不 eligible 时的原因码（too-few-steps/no-goal/no-failure…）。 */
  reasons: string[];
  draft?: TaskDraft309;
}

export interface TaskDraftReview309 {
  decision: "approve" | "reject" | "delete";
  reviewer: string;
  /** approve 必填：须与草稿当前 contentHash 逐字相同。 */
  contentHash?: string;
  /** sensitive 草稿 approve 必填 true。 */
  confirmSensitive?: boolean;
  now: number;
}

export interface TaskDraftReviewResult309 {
  allowed: boolean;
  status: "approved-for-store" | "discarded" | "pending-review" | "blocked";
  reason: string;
  /** 仅 approve 成功时给出：装配侧按 draft 入库（不可直接启用）。 */
  storeAs?: "draft";
  content?: string;
}

const SENSITIVE_RE =
  /付款|支付|转账|退款|汇款|购买|下单|删除|删掉|外发|发给|发送给|密钥|密码|口令|token|api\s?key|pay(ment)?\b|purchase|transfer|delete|send\s+(it|this|them|to)\b|password|secret/i;

/** 入稿前清洗：剥控制/bidi、URL 只留 origin+pathname、脱敏、单行封顶。 */
function cleanLine(v: unknown, cap = LINE_CAP): string {
  let s = String(v ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ");
  s = s.replace(/https?:\/\/[^\s"'`)\]]+/gi, (u) => {
    try {
      const url = new URL(u);
      return url.origin + url.pathname;
    } catch {
      return u.split(/[?#]/)[0] as string;
    }
  });
  return redactSecrets(s).replace(/\s+/g, " ").trim().slice(0, cap);
}

function cleanList(v: readonly string[] | undefined): string[] {
  return (v ?? []).map((x) => cleanLine(x)).filter(Boolean).slice(0, LIST_CAP);
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function makeDraft(args: {
  kind: TaskDraftKind309;
  goal: string;
  body: string;
  fingerprintSeed: string;
  sensitive: boolean;
  now: number;
  summary: TaskDraft309["summary"];
  pitfall?: PitfallEntry309;
}): TaskDraft309 {
  const name = cleanLine(args.goal, 80) || "task draft";
  const content = buildSkillDoc({
    name,
    description: args.kind === "skill"
      ? "Procedure drafted from a completed task (draft — human review required before storing)"
      : "Pitfall note drafted from a failed task (draft — human review required before storing)",
    body: args.body,
    extra: { source: "task-draft309", "draft-kind": args.kind },
  });
  const scan = scanSkillSave({ content, source: "task-draft309" });
  const fingerprint = sha256(args.fingerprintSeed);
  const draft: TaskDraft309 = {
    id: `td309-${fingerprint.slice(0, 12)}`,
    kind: args.kind,
    status: scan.verdict === "block" ? "blocked" : "pending-review",
    stored: false,
    deletable: true,
    createdAt: args.now,
    expiresAt: args.now + TASK_DRAFT_TTL_MS309,
    content,
    contentHash: sha256(content),
    fingerprint,
    sensitive: args.sensitive,
    scanVerdict: scan.verdict,
    summary: args.summary,
  };
  if (args.pitfall) draft.pitfall = args.pitfall;
  return draft;
}

/**
 * 成功任务 → 技能草稿。资格门：有 goal 且至少 2 步（或 1 步带
 * 工具名）——单步闲聊不值得沉淀成技能，起草只会刷屏待审列表。
 */
export function draftSkillFromTask309(
  input: TaskSuccessInput309,
  opts: { now: number },
): TaskDraftResult309 {
  const goal = cleanLine(input?.goal, GOAL_CAP);
  const rawSteps = Array.isArray(input?.steps) ? input.steps : [];
  const steps = rawSteps
    .map((s) => ({
      tool: cleanLine(s?.tool, 64),
      action: cleanLine(s?.action),
      note: cleanLine(s?.note),
    }))
    .filter((s) => s.action || s.tool);
  const reasons: string[] = [];
  if (!goal) reasons.push("no-goal");
  if (steps.length < 2 && !(steps.length === 1 && steps[0]?.tool)) {
    reasons.push("too-few-steps");
  }
  if (reasons.length) return { eligible: false, reasons };

  const truncated = steps.length > TASK_DRAFT_STEPS_CAP309;
  const kept = steps.slice(0, TASK_DRAFT_STEPS_CAP309);
  const tools = [...new Set(kept.map((s) => s.tool).filter(Boolean))];
  const sensitive = SENSITIVE_RE.test([goal, ...kept.map((s) => `${s.tool} ${s.action} ${s.note}`)].join("\n"));
  const whenToUse = cleanLine(input.whenToUse) ||
    `Use this when the task is the same kind as: ${goal}. (Edit this section: say where it applies and where it does not.)`;
  const checkpoints = cleanList(input.checkpoints);
  const askFirst = cleanList(input.askFirst);

  const lines: string[] = [
    "Drafted automatically from a completed task. Review and edit before storing; nothing is stored until a human approves this exact text.",
    "",
    `## ${TEACH_CARD_HEADINGS.whenToUse}`, "", whenToUse, "",
    `## ${TEACH_CARD_HEADINGS.steps}`, "",
    ...kept.map((s, i) =>
      `${i + 1}. ${s.action || s.tool}${s.tool && s.action ? ` (tool: ${s.tool})` : ""}${s.note ? ` — ${s.note}` : ""}`),
  ];
  if (truncated) {
    lines.push(`- (Truncated: only the first ${TASK_DRAFT_STEPS_CAP309} of ${steps.length} steps were drafted.)`);
  }
  lines.push("", `## ${TEACH_CARD_HEADINGS.checkpoints}`, "");
  lines.push(...(checkpoints.length
    ? checkpoints.map((c) => `- ${c}`)
    : ["- At the end: confirm the final state matches what the original task achieved. If anything differs, stop and report instead of improvising."]));
  lines.push("", `## ${TEACH_CARD_HEADINGS.askFirst}`, "");
  lines.push("- Before submitting, sending, publishing, purchasing or deleting anything the steps lead to — those effects are hard to undo.");
  if (sensitive) {
    lines.push("- This draft touches payment, deletion or sending: ask the human first, every time, even if it worked before.");
  }
  lines.push(...askFirst.map((a) => `- ${a}`));

  return {
    eligible: true,
    reasons: [],
    draft: makeDraft({
      kind: "skill",
      goal,
      body: lines.join("\n"),
      fingerprintSeed: JSON.stringify(["skill", goal, kept.map((s) => [s.tool, s.action])]),
      sensitive,
      now: opts.now,
      summary: { goal, stepCount: kept.length, tools, truncated },
    }),
  };
}

const AVOID_BY_KIND: Record<HumanErrorKind300, string> = {
  retry: "Transient failure: retry with backoff first; do not change parameters or settings on the first failure.",
  config: "Configuration/permission problem: retrying will not help — check the setup/connection/approval first, then retry once.",
  clarify: "Understanding/parameter problem: confirm the exact value with the human (offer options) instead of guessing and retrying.",
};

/** 失败任务 → 避坑条目草稿。资格门：有 goal 且有失败现象。 */
export function draftPitfallFromFailure309(
  input: TaskFailureInput309,
  opts: { now: number },
): TaskDraftResult309 {
  const goal = cleanLine(input?.goal, GOAL_CAP);
  const failure = cleanLine(input?.failure);
  const reasons: string[] = [];
  if (!goal) reasons.push("no-goal");
  if (!failure) reasons.push("no-failure");
  if (reasons.length) return { eligible: false, reasons };

  const human = humanErrorFor300(cleanLine(input.errorCode, 64));
  const pitfall: PitfallEntry309 = {
    trigger: goal,
    failureKind: human.kind,
    failure,
    attempted: cleanList(input.attempted),
    avoid: cleanLine(input.avoid) || AVOID_BY_KIND[human.kind],
    checkFirst: cleanList(input.checkFirst),
  };
  const sensitive = SENSITIVE_RE.test([goal, failure, pitfall.avoid].join("\n"));
  const lines: string[] = [
    "Pitfall note drafted automatically from a failed task. Review and edit before storing; nothing is stored until a human approves this exact text.",
    "",
    `## ${TEACH_CARD_HEADINGS.whenToUse}`, "",
    `When a task like this comes up again: ${pitfall.trigger}`, "",
    `## ${TEACH_CARD_HEADINGS.steps}`, "",
    `- Failure kind: ${pitfall.failureKind} (${human.action})`,
    `- What happened: ${pitfall.failure}`,
    ...pitfall.attempted.map((a) => `- Already tried: ${a}`),
    `- Next time: ${pitfall.avoid}`,
    "",
    `## ${TEACH_CARD_HEADINGS.checkpoints}`, "",
    ...(pitfall.checkFirst.length
      ? pitfall.checkFirst.map((c) => `- Check first: ${c}`)
      : ["- Check first: whether the same failure condition still holds before repeating the attempt."]),
    "",
    `## ${TEACH_CARD_HEADINGS.askFirst}`, "",
    "- If the same failure repeats after the avoid step, stop and ask the human instead of looping retries.",
  ];
  if (sensitive) {
    lines.push("- This pitfall touches payment, deletion or sending: ask the human first, every time.");
  }
  return {
    eligible: true,
    reasons: [],
    draft: makeDraft({
      kind: "pitfall",
      goal,
      body: lines.join("\n"),
      fingerprintSeed: JSON.stringify(["pitfall", goal, pitfall.failureKind, failure]),
      sensitive,
      now: opts.now,
      summary: { goal, stepCount: pitfall.attempted.length, tools: [], truncated: false },
      pitfall,
    }),
  };
}

/**
 * 人审门：唯一能把草稿推向入库的入口，且批准也只给
 * approved-for-store（装配侧按 SkillStore draft 入库，启用另走
 * 既有准入闸）。任一条件不满足都留在待审/阻断，不静默放行。
 */
export function reviewTaskDraft309(
  draft: TaskDraft309,
  review: TaskDraftReview309,
): TaskDraftReviewResult309 {
  const stay = (reason: string): TaskDraftReviewResult309 => ({
    allowed: false,
    status: draft?.status === "blocked" ? "blocked" : "pending-review",
    reason,
  });
  if (!draft || typeof draft.content !== "string") return stay("no-draft");
  if (review?.decision === "reject" || review?.decision === "delete") {
    if (!cleanLine(review.reviewer, 64)) return stay("reviewer-required");
    // 弃稿不回正文：装配侧删除待审件，正文不经此口再流出。
    return { allowed: true, status: "discarded", reason: `draft ${review.decision === "reject" ? "rejected" : "deleted"} by reviewer` };
  }
  if (review?.decision !== "approve") return stay("unknown-decision");
  if (!cleanLine(review.reviewer, 64)) return stay("reviewer-required");
  if (draft.status === "blocked" || draft.scanVerdict === "block") {
    return stay("scan-blocked-cannot-approve");
  }
  if (!(review.now <= draft.expiresAt)) return stay("draft-expired");
  // 正文被编辑过（或确认针对旧文）：哈希对不上即失效，须重审。
  if (sha256(draft.content) !== draft.contentHash || review.contentHash !== draft.contentHash) {
    return stay("content-hash-mismatch");
  }
  if (draft.sensitive && review.confirmSensitive !== true) {
    return stay("sensitive-confirm-required");
  }
  const scan = scanSkillSave({ content: draft.content, source: "task-draft309" });
  const gate = saveGate(scan, { confirmed: true, contentHash: scan.contentHash });
  if (!gate.allowed) return stay(`save-scan: ${gate.reason}`);
  return {
    allowed: true,
    status: "approved-for-store",
    reason: "approved by reviewer for storage as draft (not enabled)",
    storeAs: "draft",
    content: draft.content,
  };
}


/* ---------------- loop327 普通任务生产者扩面 ----------------
 * 草稿生产者此前仅专家团模板一条（loop319）：普通任务成功
 * 即使主人明示要留做法，也无路起草。本段给普通单发任务
 * 同一条待审路，触发与质量门同时钉死，防闲聊刷屏待审表：
 * - 触发仍是主人明示 opt-in（装配侧 draftSkill，见
 *   tools/team.ts 描述口径），不自动起草每一轮对话；
 * - 资格门：目标须成句（过薄拒）、纯闲聊形拒（问候/笑话/
 *   唱歌/问天气/陪聊，锚定整句形——含这些词的实质任务
 *   如「整理笑话素材并分类」不误杀）、须有验收标准（可核
 *   的完成口径，闲聊通常给不出）、须有完成证据（结果摘要
 *   或产物引用至少其一，没跑完/没结果的做法不沉淀）；
 * - 步骤只写真实发生的委派做法（派单时明示验收→回执逐条
 *   核对→带引用汇报），不编造队友内部步骤；正文仍是
 *   pending-review、stored=false，人审批准才入册 draft，
 *   与专家团草稿同门同表。 */
export interface OrdinaryTaskDraftInput327 {
  goal: string;
  /** 验收标准：至少一条可核的完成口径（资格门）。 */
  acceptance?: readonly string[];
  /** 完成证据一：结果摘要（非空）。 */
  resultSummary?: string;
  /** 完成证据二：产物引用数（>0）。 */
  outputRefCount?: number;
}

const CHAT_ONLY327 =
  /^(?:你好|您好|哈喽|hi|hello|hey|(?:讲|说|来)(?:个|一个)?笑话(?:给我听|听听|吧)?|陪我聊(?:天|聊)?|随便聊聊|聊聊天|(?:唱|来)(?:首|一首)?歌(?:给我听|听听|吧)?|(?:今天|明天)?天气(?:怎么样|如何|好吗)?|tell me a joke(?: please)?|sing (?:me )?a song|what(?:'s| is) the weather(?: today)?|let'?s chat|how are you)[\s，。！？!?~]*$/i;

/**
 * 普通任务成功 → 技能草稿（资格门见上）。不合资格回
 * eligible=false + 原因码（no-goal/task-too-thin/chat-only/
 * no-acceptance/no-result-evidence），装配侧如实回执、不静默
 * 吞掉主人的留做法请求，也不把闲聊塞进待审表。
 */
/** loop328: 资格门抽共用（普通单发与委派任务同一门，不许两面两档）。 */
function ordinaryGate327(input: OrdinaryTaskDraftInput327): {
  goal: string; acceptance: string[]; reasons: string[];
} {
  const goal = cleanLine(input?.goal, GOAL_CAP);
  const acceptance = cleanList(input?.acceptance).filter((a) => a.length >= 2);
  const reasons: string[] = [];
  if (!goal) reasons.push("no-goal");
  else if (CHAT_ONLY327.test(goal)) reasons.push("chat-only");
  else if (goal.length < 6) reasons.push("task-too-thin");
  if (!acceptance.length) reasons.push("no-acceptance");
  const hasEvidence = cleanLine(input?.resultSummary).length > 0
    || (typeof input?.outputRefCount === "number"
      && Number.isFinite(input.outputRefCount) && input.outputRefCount > 0);
  if (!hasEvidence) reasons.push("no-result-evidence");
  return { goal, acceptance, reasons };
}

export function draftSkillFromOrdinaryTask327(
  input: OrdinaryTaskDraftInput327,
  opts: { now: number },
): TaskDraftResult309 {
  const { goal, acceptance, reasons } = ordinaryGate327(input);
  if (reasons.length) return { eligible: false, reasons };
  return draftSkillFromTask309(
    {
      goal,
      steps: [
        {
          tool: "ask_teammate",
          action: `Ask a teammate to do this, with the acceptance criteria stated up front: ${goal}`,
        },
        {
          action: "When the result comes back, check it against every acceptance criterion before reporting success; if any criterion is unmet, say so plainly instead of claiming the task is done.",
        },
        {
          action: "Report the outcome with any output references the teammate returned, so the result can be found again later.",
        },
      ],
      checkpoints: acceptance,
    },
    opts,
  );
}

/* ---------------- loop328 委派任务生产者扩面 ----------------
 * loop327 登记残差：delegate_to_agent 异步完成面无起草路——
 * 主人明示要留做法、任务在后台跑完，做法就丢了。本段给委派
 * 任务同一条待审路：触发仍是主人明示 opt-in（装配侧
 * draftSkill，见 tools/team-delegate.ts），资格门与普通单发
 * 同一份（ordinaryGate327：验收+完成证据+非闲聊+不过薄）；
 * 步骤只写真实发生的委派做法（派单明示验收→后台完成凭
 * delegationId 取回→逐条核对→带引用汇报），不编造被委派
 * agent 的内部步骤。正文仍 pending-review、stored=false，
 * 人审批准才入册 draft，与专家团/普通单发同门同表。 */
export function draftSkillFromDelegatedTask328(
  input: OrdinaryTaskDraftInput327,
  opts: { now: number },
): TaskDraftResult309 {
  const { goal, acceptance, reasons } = ordinaryGate327(input);
  if (reasons.length) return { eligible: false, reasons };
  return draftSkillFromTask309(
    {
      goal,
      steps: [
        {
          tool: "delegate_to_agent",
          action: `Delegate this to another agent with delegate_to_agent, with the acceptance criteria stated up front: ${goal}`,
        },
        {
          tool: "delegation_result",
          action: "If the delegation runs in the background, collect the final outcome with delegation_result using the delegationId handle; do not claim success before the final result lands.",
        },
        {
          action: "When the result comes back, check it against every acceptance criterion before reporting success; if any criterion is unmet, say so plainly instead of claiming the task is done.",
        },
        {
          action: "Report the outcome with any output references the delegated agent returned, so the result can be found again later.",
        },
      ],
      checkpoints: acceptance,
    },
    opts,
  );
}

/* ---------------- loop329 目标步骤生产者扩面 ----------------
 * loop328 登记残差：goal_dispatch_step 步骤面无起草路——主人
 * 明示要留做法、步骤经目标账本派出去跑完，做法无路沉淀。
 * 本段给目标步骤同一条待审路：触发仍是主人明示 opt-in
 * （装配侧 draftSkill，见 tools/goals.ts），资格门与普通单发/
 * 委派任务同一份（ordinaryGate327：验收+完成证据+非闲聊+
 * 不过薄）；步骤只写真实发生的目标账本做法（goal_status 核
 * 步骤 pending→goal_dispatch_step 明示验收派单→终局回填账本
 * 后凭 delegation_result/goal_status 取回→逐条核对→带引用
 * 汇报），不编造被派 agent 的内部步骤。正文仍
 * pending-review、stored=false，人审批准才入册 draft，与
 * 专家团/普通单发/委派任务同门同表。 */
export interface GoalStepDraftInput329 extends OrdinaryTaskDraftInput327 {
  /** 目标标题（上下文，入第一步；缺省不写）。 */
  goalTitle?: string;
}
export function draftSkillFromGoalStep329(
  input: GoalStepDraftInput329,
  opts: { now: number },
): TaskDraftResult309 {
  const { goal, acceptance, reasons } = ordinaryGate327(input);
  if (reasons.length) return { eligible: false, reasons };
  const goalTitle = cleanLine(input?.goalTitle, GOAL_CAP);
  return draftSkillFromTask309(
    {
      goal,
      steps: [
        {
          tool: "goal_status",
          action: `Check the goal book with goal_status and confirm the step is still pending before dispatching it${goalTitle ? ` (goal: ${goalTitle})` : ""}; do not dispatch a step that is already active or done.`,
        },
        {
          tool: "goal_dispatch_step",
          action: `Dispatch the pending step with goal_dispatch_step, with the acceptance criteria stated up front: ${goal}`,
        },
        {
          tool: "delegation_result",
          action: "When the delegation lands, the outcome is written back to the goal book; collect the final result with delegation_result (or re-check goal_status) and do not claim success before the final result lands.",
        },
        {
          action: "When the result comes back, check it against every acceptance criterion before reporting success; if any criterion is unmet, say so plainly instead of claiming the step is done.",
        },
        {
          action: "Report the outcome with any output references the dispatched agent returned, so the result can be found again later.",
        },
      ],
      checkpoints: acceptance,
    },
    opts,
  );
}

/* ---------------- loop330 并行对比生产者扩面 ----------------
 * 扫描突破「并行比选模式」本轮落地（tools/team.ts
 * compareTargets）：同一任务原样并行派给 2-3 个助理、结果
 * 并排比选、不跑综合/裁判。主人明示 draftSkill 且全部完成
 * 时，做法走同一条待审路：资格门与普通单发/委派/目标步骤
 * 同一份（ordinaryGate327：验收+完成证据+非闲聊+不过薄）；
 * 步骤只写真实发生的对比做法（同任务原样并行派单→逐份分开
 * 收→按验收与用量并排比→主人/模型明示选哪份及理由→带引用
 * 汇报），不编造各助理内部步骤。正文仍 pending-review、
 * stored=false，人审批准才入册 draft，与既有生产者同门同表。 */
export interface CompareDraftInput330 extends OrdinaryTaskDraftInput327 {
  /** 本次并行对比的助理数（2-3，入第一步；缺省不写数）。 */
  targetCount?: number;
}
export function draftSkillFromCompare330(
  input: CompareDraftInput330,
  opts: { now: number },
): TaskDraftResult309 {
  const { goal, acceptance, reasons } = ordinaryGate327(input);
  if (reasons.length) return { eligible: false, reasons };
  const n = typeof input?.targetCount === "number"
    && Number.isFinite(input.targetCount) && input.targetCount >= 2
    ? Math.min(3, Math.trunc(input.targetCount)) : 0;
  return draftSkillFromTask309(
    {
      goal,
      steps: [
        {
          tool: "ask_teammate",
          action: `Send the exact same task, with the acceptance criteria stated up front, to ${n ? `${n} assistants` : "two or three assistants"} in parallel with ask_teammate compareTargets — same wording for every assistant, no role briefs, so the results stay comparable: ${goal}`,
        },
        {
          action: "Collect each assistant's result separately; do not merge or rewrite them into one answer before comparing, and if one is still working or failed, say so per assistant instead of claiming the compare is complete.",
        },
        {
          action: "Compare the results side by side against every acceptance criterion and their reported usage and cost; name where they agree, where they differ, and which one to pick and why — or ask the owner to pick when the trade-off is theirs to make.",
        },
        {
          action: "Report the pick with any output references the assistants returned, so the chosen result can be found again later.",
        },
      ],
      checkpoints: acceptance,
    },
    opts,
  );
}

/* ---------------- loop339 失败避坑生产者接线 ----------------
 * loop309 起草器 draftPitfallFromFailure309 与待审表/人审面
 * （kind=pitfall）早已就绪，但一直没有生产者调用——失败任务
 * 从不产生避坑条目，human-fit P2-11 后半句是死代码。本段给
 * 派单失败面（tools/team.ts ask_teammate 普通单发/专家团/
 * 并行对比终局失败）同一条待审路：触发仍是主人明示 opt-in
 * （draftSkill:true，主人要留做法时才设；失败时留的是避坑
 * 条目而非技能草稿），不自动给每一次失败刷待审表；资格门与
 * 成功草稿同口径防刷屏（闲聊形/过薄目标拒、无失败现象拒）；
 * 正文只写真实失败现象与已尝试面（派单行），不编造根因、
 * 不给修复承诺；仍是 pending-review、stored=false，人审
 * 批准才入册 draft，与技能草稿同门同表。 */
export interface FailedDispatchPitfallInput339 {
  goal: string;
  /** 真实失败现象（终局状态+回执错误一句，入稿前清洗脱敏）。 */
  failure: string;
  /** 已真实尝试的派单面（如「researcher role: failed」）。 */
  attempted?: readonly string[];
  errorCode?: string;
}
export function draftPitfallFromFailedDispatch339(
  input: FailedDispatchPitfallInput339,
  opts: { now: number },
): TaskDraftResult309 {
  const goal = cleanLine(input?.goal, GOAL_CAP);
  const failure = cleanLine(input?.failure);
  const reasons: string[] = [];
  if (!goal) reasons.push("no-goal");
  else if (CHAT_ONLY327.test(goal)) reasons.push("chat-only");
  else if (goal.length < 6) reasons.push("task-too-thin");
  if (!failure) reasons.push("no-failure");
  if (reasons.length) return { eligible: false, reasons };
  return draftPitfallFromFailure309(
    {
      goal,
      failure,
      ...(input.attempted ? { attempted: input.attempted } : {}),
      ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    },
    opts,
  );
}

/* ---------------- loop324 启用前试跑/评测门 ----------------
 * 批准入册的草稿与 teach/蒸馏/生活包/官方包同走功能闸
 * （store.enableGate）：启用前须有与当前内容绑定的试跑＋
 * 触发评测通过结论。本段给该类技能两关的真实跑法：
 * - 试跑是 dry-run 结构/安全校验，永不执行规程步骤（步骤
 *   是自然语言做法、含工具名，沙箱重演既无形状也越闸序）；
 *   结果逐条 simulated、note 明说未执行，不冒充真跑过。
 * - 触发评测起步集由正文「适用时机」声明派生（同 teach
 *   starter 纪律：起步集不是完整评测集，随附 eval 文件
 *   优先）；声明太含糊（内容词元不足）评测真不及格——
 *   判定面本就不会被单词元触发，启用只会得到死技能。 */

function taskDraftBody324(content: string): string {
  try {
    return parseSkillDoc(String(content || "")).body;
  } catch {
    return String(content || "");
  }
}

/**
 * 任务后草稿试跑（dry-run）：四段卡齐全（适用时机/步骤/
 * 检查点/先问人，缺段逐段记 failed）、步骤行（编号或条目，
 * 避坑草稿步骤是条目形）至少一条、逐条无秘密形状。任一
 * 不合 passed=false，启用闸据此拦下；结论由调用方按内容
 * 指纹记账（store.recordTestRun），改字自动失效。
 */
export function runTaskDraftTestRun324(input: {
  skillName: string;
  content: string;
  now?: number;
}): SkillTestRunResult {
  const sections = parseTeachCardSections(taskDraftBody324(input.content));
  const outcomes: StepRunOutcome[] = [];
  const push = (text: string, status: StepRunOutcome["status"], note?: string) => {
    outcomes.push({
      index: outcomes.length + 1, kind: "unknown",
      text: text.slice(0, 240), status,
      ...(note ? { note } : {}),
    });
  };
  for (const key of ["whenToUse", "checkpoints", "askFirst"] as const) {
    if (!sections[key]) {
      push(TEACH_CARD_HEADINGS[key], "failed",
        `missing or empty "${TEACH_CARD_HEADINGS[key]}" section — a procedure without it is not ready to enable`);
    }
  }
  const stepLines = sections.steps.split(/\r?\n/)
    .map((line) => /^\s*(?:\d+[.)]|[-*])\s+(.+?)\s*$/.exec(line)?.[1] ?? "")
    .filter(Boolean);
  if (!stepLines.length) {
    push(TEACH_CARD_HEADINGS.steps, "failed",
      "no procedure steps found in the Steps section — there is nothing to test-run");
  }
  for (const text of stepLines) {
    if (redactSecrets(text) !== text) {
      push(text, "failed",
        "step text contains a secret-shaped value — secrets must never be written into a skill; reference the vault instead");
    } else {
      push(text, "simulated");
    }
  }
  return {
    mode: "dry-run",
    steps: outcomes,
    passed: outcomes.length > 0 && outcomes.every((o) => o.status !== "failed"),
    note: "dry-run: procedure structure and safety validated only — no step was executed",
    ranAt: input.now ?? Date.now(),
  };
}

/**
 * 触发评测起步集（4 正＋4 反）：正例是「适用时机」声明的
 * 请求说法（剥掉起草模板的编辑提示语，声明本身就是触发
 * 面），反例是固定无关请求。声明缺失回 undefined（端点响
 * 亮拒绝，不拿空集冒充评测过）；完整评测集仍以随附
 * evals/eval_queries.json 为准（端点优先取随附文件）。
 */
export function taskDraftStarterEvalQueries324(content: string): EvalQuery[] | undefined {
  const sections = parseTeachCardSections(taskDraftBody324(content));
  let declared = sections.whenToUse.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] ?? "";
  declared = sliceZeroOneHundredSixty(
    declared
      .replace(/^Use this when the task is the same kind as:\s*/i, "")
      .replace(/\(Edit this section:[^)]*\)\s*$/i, "")
      .replace(/^When a task like this comes up again:\s*/i, "")
      .trim().replace(/[。.]\s*$/, ""),
    0, 160);
  if (!declared) return undefined;
  return [
    { query: declared, shouldTrigger: true },
    { query: `Please handle this: ${declared}`, shouldTrigger: true },
    { query: `I need this done: ${declared}`, shouldTrigger: true },
    { query: `${declared} — please go ahead`, shouldTrigger: true },
    { query: "Tell me a joke", shouldTrigger: false },
    { query: "What is the weather today", shouldTrigger: false },
    { query: "Sing me a song", shouldTrigger: false },
    { query: "Draw a cat picture", shouldTrigger: false },
  ];
}
