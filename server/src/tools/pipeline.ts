// 工具调用管线：三阶段服务端半程（批 3）——校验 → 审批 → 执行。
// 审批通道（批 5 的卡片面）经 ApprovalGate 同步接口接入；本批先行落
// 接口与全部 fail-closed 语义（威胁面 T-3-08/T-3-09/T-3-13）：
// - 策略 deny 先于审批：任何审批结果都不能赦免；
// - ask 且无审批者 → 自动 deny（approval-unavailable），绝不默认放行；
// - 审批决定必须回带同一 callId＋参数摘要，绑定不符视为拒绝；
// - 批准只对本次调用有效，消费即失效（无任何持久放行，MCP 尤甚）。
// 一切阶段入事件日志：tool/invoke → tool/approval → tool/result。
// 批十六追加出参面：执行成功后、出参入历史前过护栏层（K-20 余
// 项）——reject 换占位（tool/output-withheld）、护栏抛错按未知态
// 保留内容并响亮失败（tool/output-guardrail-error）；运行级失败
// （非零退出/超时）先落 tool/run-error 轨迹标记（H2-07）。

import { randomBytes } from "node:crypto";
import type { UnifiedContentBlock } from "../access/types.js";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { type JobRegistry } from "../kernel/jobs.js";
import {
  isOutboundCall,
  maskOutboundArgs,
  type OutboundHit,
} from "../kernel/outbound-guard.js";
import type { LoopApprover, RunMode } from "../kernel/loop/types.js";
import type { ActionLedger } from "../protocol/action-ledger.js";
import type { ApprovalGuard } from "../protocol/approval-guard.js";
import type { RunAssembly } from "../protocol/assembly.js";
import { isValidRiskClass } from "../protocol/assembly.js";
import { mergeApprovalListMatches, siteOfCall, type ApprovalListService } from "../protocol/lists.js";
import type { ApprovalPreReview, PreReviewService } from "../protocol/pre-review.js";
import { defaultTrustScope, neverPromoteReason, type TrustService } from "../protocol/trust.js";
import { UNKNOWN_FAILURE_CODES } from "../protocol/unknown-failure-codes.js"; /* D24 */
export { UNKNOWN_FAILURE_CODES }; /* D24: 定义迁 protocol 叶，导出面不变 */
import { GOVERNED_POLICY, type GovernancePolicy } from "../runtime/policy.js";
import { sha256Hex, sha256Hex16 } from "../runtime/sha256-hex.js"; /* D143 D183 */
import { errorMessage } from "../runtime/value-checks.js"; /* D187 */
import { ApprovalPolicy, type PolicyVerdict, type RiskClass } from "../sandbox/policy.js";
import {
  renderRunningText,
  resolveAsyncPolicy,
  type AsyncPolicyConfig,
  type AsyncToolTaskManager,
} from "./async-tool-tasks.js";
import { OutputShaper } from "./output.js";
import {
  DEFAULT_WITHHELD_MESSAGE,
  formatWithheldMessage,
  jsonSchemaOutputGuardrail,
  runFailureOf,
  type OutputGuardrailBinding,
  type WithheldMessageFormatter,
} from "./output-guard.js";
import { plainLanguageSummary } from "./summary.js";
import { wrapUntrusted } from "./mcp.js";
import type { ToolRegistry } from "./registry.js";
import {
  ToolError,
  type ApprovalEffect,
  type ToolCallContext,
  type ToolDef,
  type ToolExecutionRaw,
  type ToolOutcome,
  type ToolSource,
} from "./types.js";
import { stableStringify, validateArgs } from "./validate.js";
import { formatArgRepairs, repairToolArgs, type ArgRepairNote } from "./arg-repair.js"; /* loop298 参数修复管线 v1 */
import { recordToolSuccess } from "./tool-probe.js";
import { formatHumanErrorNote300, humanErrorFor300 } from "./error-human.js"; /* loop300 错误人话映射 */
import {
  assumptionNote310,
  assumptionsFromArgRepairs310,
  buildAssumptionEcho310,
  mergeAssumptionsIntoClientDetails310,
} from "./assumption310.js"; /* loop310 假设回显一键改 P2-12 */
import { evaluateHooks, hookAllowMayWaive, hookRulesFor, HookProviderError } from "../kernel/hooks38.js"; /* loopcont38; loopcont46 fail-closed */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import {
  ApprovalFatigue306,
  rememberableFamily306,
} from "./approval-fatigue306.js"; /* loop306 P1-9 */
import {
  classifyDestructive313,
  destructiveNote313,
} from "../kernel/loop/destructive313.js"; /* loop313 破坏性守卫 */

export interface ApprovalRequest {
  callId: string;
  tool: string;
  source: "builtin" | "mcp" | "plugin";
  /** 参数摘要哈希：审批决定必须原样回带，防「批 A 执 B」。 */
  argsDigest: string;
  /** 原始参数（可信面：只给审批通道，不入事件日志正文；编辑后批准靠它）。 */
  args: Record<string, unknown>;
  /** 给审批者看的摘要（可信面，不入事件日志正文）。 */
  summary: string;
  /** 摘要的 sha256（T-84 批二 consent binding）：对将要呈现的摘要算定，随卡入账。 */
  summaryDigest: string;
  /** 效果描述（T-84 批二）：effectOf 派生或管线缺省（非 read 工具恒有）。 */
  effect?: ApprovalEffect;
  risk: PolicyVerdict;
  sessionId: string;
  actor?: ToolCallContext["actor"];
  /**
   * 目标资源在开票时刻的版本标识（版本号或内容哈希，由装配侧的
   * resourceVersionOf 探针给出）：随批准绑定，执行前复核用——审批
   * 期间资源被改即拒绝执行（见 ApprovalGuard 第三机制）。
   */
  resourceVersion?: string;
  /**
   * 抽检标记（T-84 批六）：本调用是信任档位抽检抽中的样本——裁决
   * 落账时带 trustSample 标入抽检证据（T1→T2 只认抽中件）。由管线
   * 在信任咨询后置位；非抽检的常规审批不带此字段。
   */
  trustSampled?: boolean;
  /**
   * 运行模式（T-84 批七，U-1）：自运行装配清单派生携带——队列
   * 条目据此知道本票属有人/无人值守运行。事实源在运行（装配清
   * 单），此处只携带同名字段。
   */
  mode?: RunMode;
  /**
   * 预审标注（T-84 批八，G-57）：确定性规则在开票前算定的卡面
   * 建议标注——只是建议，永不构成放行依据、不改变裁决路径；
   * 标注本体已随 approval/pre-review 事件入账可回放。
   */
  preReview?: ApprovalPreReview;
}

export interface ApprovalDecision {
  decision: "allow" | "deny";
  callId: string;
  argsDigest: string;
  reason?: string;
  approver?: string;
  /**
   * deadline 到点自解产生的 deny（2026-11-28 超时算拒绝）：管线
   * 据此把落账/结局 code 记 approval-timeout（与审批者亲手拒绝的
   * rejected/rejected-by-approver 分开），reason 为人话超时说明。
   */
  timeoutRejected?: boolean;
  /**
   * 编辑后批准（批 4 审批四态之三）：审批者改过的参数。仅 decision=allow
   * 时有效；管线对改后参数重跑校验与策略求值——策略 deny 仍不可赦，
   * 策略 ask 由「审批者亲自改定」视为已批（作者即审批），全程入账。
   */
  editedArgs?: Record<string, unknown>;
}

/** 同步审批接口：批 5 的审批卡通道实现它；批 3 测试以假审批者注入。 */
export interface ApprovalGate {
  decide(request: ApprovalRequest): Promise<ApprovalDecision>;
}
/* D89: 审批请求/裁决转换双副本收口本底座（server-main 服务管线
   闸与 agent-loop 循环闸同式：ApprovalRequest 投影为
   LoopApprovalRequest 交 LoopApprover，allow-edited 归一为
   allow＋editedArgs，reason/approver 真值才带）：差异是语义、
   opts 钉死不抹平——循环闸 deny 时透传 timeoutRejected
   （passTimeoutRejected），服务管线闸原不透传、原样保留
   （统一透传是行为变更、须 Liam 口径）。字段投影顺序与可选
   字段在场判定逐字保留；agent-loop 本已 import 本模块，
   server-main 新增一边（本模块不引 server-main，无环）。
   内部接缝，不进 tools/index 公共面。 */
export async function decideViaLoopApprover(
  request: ApprovalRequest,
  approver: LoopApprover,
  opts?: { passTimeoutRejected?: boolean },
): Promise<ApprovalDecision> {
  const decision = await approver.decide({
    callId: request.callId,
    tool: request.tool,
    source: request.source,
    args: request.args,
    argsDigest: request.argsDigest,
    summary: request.summary,
    sessionId: request.sessionId,
    ...(request.actor ? { actor: request.actor } : {}),
    ...(request.resourceVersion !== undefined
      ? { resourceVersion: request.resourceVersion }
      : {}),
    ...(request.summaryDigest !== undefined
      ? { summaryDigest: request.summaryDigest }
      : {}),
    ...(request.effect !== undefined ? { effect: request.effect } : {}),
    ...(request.mode !== undefined ? { mode: request.mode } : {}),
    ...(request.preReview !== undefined ? { preReview: request.preReview } : {}),
  });
  if (decision.decision === "allow-edited") {
    return {
      decision: "allow",
      callId: request.callId,
      argsDigest: request.argsDigest,
      editedArgs: decision.editedArgs,
      ...(decision.reason ? { reason: decision.reason } : {}),
      ...(decision.approver ? { approver: decision.approver } : {}),
    };
  }
  return {
    decision: decision.decision,
    callId: request.callId,
    argsDigest: request.argsDigest,
    ...(decision.reason ? { reason: decision.reason } : {}),
    ...(decision.approver ? { approver: decision.approver } : {}),
    ...(opts?.passTimeoutRejected && decision.decision === "deny" && decision.timeoutRejected
      ? { timeoutRejected: true }
      : {}),
  };
}

export interface ToolPipelineOptions {
  registry: ToolRegistry;
  policy: ApprovalPolicy;
  log: EventLog;
  gate?: ApprovalGate;
  /**
   * 审批双时钟＋资源版本重验证（T-84）：注入则 ask 路径全程受其
   * 约束——待批 TTL、批准后执行窗口、执行前版本复核；缺省不启用
   * （既有装配行为不变，启用与否是装配侧的治理决定）。
   */
  approvalGuard?: ApprovalGuard;
  /**
   * 单票待批 TTL 解析（批三十三）：按本次调用的 actor 返回 guard
   * 开票的 pendingTtlMs 覆盖值，undefined＝守卫缺省。装配侧以
   * protocol/approval-timeout.ts 的 approvalTimeoutOverrideFor 注入
   * ——与审批通道（ProtocolApprover）给 hub 的等待钟同一解析、同一
   * 值，双时钟不许在此另写一份形态判断。
   */
  approvalPendingTtlFor?: (actor: ToolCallContext["actor"]) => number | undefined;
  /**
   * 目标资源版本探针：给定工具与参数返回当前版本标识（版本号或
   * 内容哈希）；返回 undefined＝该调用不绑资源版本。与审批守卫
   * 配套注入；执行前会以同一探针复核。
   */
  resourceVersionOf?: (tool: string, args: Record<string, unknown>) => string | undefined;
  /**
   * 已批动作防重放账本（T-84 批二，C-17）：注入则非 read 工具的
   * 每次执行都写账先行、三态收尾——崩溃在执行中重启后转 unknown
   * 永不自动重跑；账本落盘失败＝不执行（fail-closed）。
   */
  actionLedger?: ActionLedger;
  /**
   * 挣得的自治（T-84 批六）：注入则 ask 分支在开审批前先咨询信任
   * 档位——T1 未抽中/T2 包络内可免 ask 自动执行（仍走沙箱与账本
   * 写账先行，审批事件落 by=trust 回指）；策略 deny/allow 完全不
   * 受影响（deny 不可翻、allow 不入机制）。缺省不启用（既有装配
   * 行为不变，启用与否是装配侧的治理决定）。
   */
  trust?: TrustService;
  /**
   * 无人值守装配（T-84 批七）：按会话解析本次运行的装配产物——
   * 注入则管线据其 mode 落账打标（U-1）、在 unattended 下执行
   * 准入剔除（U-5）与 ask 装配期改写（U-2，位于信任咨询之后，
   * U-3 顺序），attended 下只打标不改写。缺省不启用（既有装配
   * 行为不变）；解析不到装配的会话按无装配处理。
   */
  assemblyFor?: (sessionId: string) => RunAssembly | undefined;
  /**
   * 审批精确名单（T-84 批八，G-58）：注入则管线在策略 deny 落定
   * 后、一切放行机制之前查 Block（收紧型，双轨双 mode 均生效），
   * 并在 ask 分支以 Allow 减少重复询问——Allow 只许 governed 轨
   * ＋attended 且须过永不晋升硬门（含来源封顶）。缺省不启用
   * （既有装配行为不变，启用与否是装配侧的治理决定）。
   */
  approvalList?: ApprovalListService;
  /**
   * 任务树血缘 provider（与 faces 落账侧同一实例）：注入则名单咨询
   * 扩为三查（信任→本会话→任务树根会话），且 N-8 类级任务授权按
   * 根键咨询。未注入时行为与现行逐字一致。
   */
  lineage?: { rootScopeOf(sessionId: string): string | undefined };
  /**
   * N-8 类级任务授权服务（内存态、根 run 终结失效）：注入则
   * neverPromoteReason==="N-8" 的调用在根有有效类授权时以
   * by=grant 自动通过（其余红线 N-1/N-2/N-7 等不受影响）。
   */
  taskClassGrants?: { has(rootSessionId: string): boolean };
  /**
   * 发起门三档判定（T-166 一期，protocol/delegation-gate）：注入
   * 则 delegate_to_agent/ask_teammate 的 ask 在开票前先过发起门
   * ——档一（主人明令，凭据经段/原话逐字核对）与档三（常设授权）
   * 以 by=delegation-gate 自动通过、不开派活卡；外部目标与档二
   * （缺省）判定不 auto，照常开票。判定只管「派活卡」这一张：
   * 被派 run 内部动作的审批、策略 deny、名单 Block、交接门与链
   * 三闸全不受影响（发起门在那些机制的下游/侧面，不许绕过）。
   * 缺省不启用（既有装配行为逐字不变）。
   */
  delegationGate?: {
    verdict(input: {
      sessionId: string;
      actor?: ActorRef;
      toolName: string;
      args: Record<string, unknown>;
    }): { auto: boolean; tier: 1 | 2 | 3; orderQuote?: string; reason: string };
  };
  /**
   * 审批预审标注（T-84 批八，G-57）：注入则确定开票后、交审批
   * 通道之前算一份确定性建议标注，随请求呈现并落
   * approval/pre-review 事件；标注永不影响裁决。缺省不启用。
   */
  preReview?: PreReviewService;
  /**
   * 治理策略（T-84 批四十一贯通，收普查 G-01；批八原为 posture
   * 标签）：管线只读旋钮、不读姿态标签——approval 旋钮决定 ask
   * 问不问人（default＝照常开票问人；relaxed＝可晋升类 ask 由装配
   * owner 预先放行、不开票，落 by=governance；永不晋升硬门
   * （neverPromoteReason，含来源封顶）是硬规则，不随 relaxed 降
   * 档，照常问人）；名单 Allow 的轨门同读 approval 旋钮（default
   * 时生效、relaxed 时 ask 已由治理放行、Allow 无从触发）；Block
   * 与策略 deny 是硬规则，与旋钮无关、照常生效。缺省
   * GOVERNED_POLICY（与 resolveGovernancePolicy 的缺省同向——无
   * 注入即产品轨，fail-closed 的缺省永远是治理全开）。
   */
  governancePolicy?: GovernancePolicy;
  /**
   * run 级 MCP 常设放行（T-170 链接器一期·框架侧，2026-12-02）：
   * 注入则 ask 分支在开票前咨询本表——命中（完整注册名）即以
   * by=run-grant 自动通过。这是 external-source-cap（MCP 来源不建
   * 常设放行）经用户拍板设计（链接器设计 §九③，2026-12-01）开的
   * 唯一窄口，成立条件全部由装配侧在构造本表时钉死：①工具来自
   * 本 run 下发的用户连接（连接只存在于本 loop 视图，表随 loop
   * 同寿）；②属主对（连接, 工具）显式设 state=always 且声明分级
   * 为 read；③表只由 loop 装配注入、按 loop 隔离，进程级服务管
   * 线永不注入。本管线侧只再把三道既有硬门：策略 deny 已在上方
   * 落定（不翻）、名单 Block 已在上方落定（不翻）、本次调用有效
   * 分级必须仍为 read 且无非 other 效果（声明与实调用不符即不
   * 认）。unattended 不咨询本表（无人值守只认装配声明纪律）。
   * 缺省不启用（既有装配行为逐字不变）。
   */
  runMcpGrants?: (toolName: string) => { connectionId: string; connectionName: string } | undefined;
  /**
   * callId 实例标签（T-84 批二）：缺省每实例随机生成——callId 是
   * 守卫票据与动作账本的身份键，必须跨管线实例与跨进程重启唯一
   * （理由见 invoke 内的注记）。注入固定值＝声明本管线的 id 由
   * 上游稳定供给（恢复重提同一动作时复现同一 id）。
   */
  callIdTag?: string;
  /** 给定则执行经作业注册表按 owner 排队（统一配额，硬条款 9）。 */
  jobs?: JobRegistry;
  shaper?: OutputShaper;
  /**
   * 工具出参护栏（T-84 批十六，K-20 余项）：按调用解析适用的
   * 护栏绑定（工具级/服务器级两档，RB-A）——管线在执行成功后、
   * 输出整形与入历史之前逐个跑；另有 def.outputSchema 时自动先
   * 挂 schema 级校验（FM-07 的 schema 来源）。缺省不启用（既有
   * 装配行为不变，启用与否是装配侧的治理决定）；解析器自身抛错
   * 按异常态处置（无裁决、内容保留、响亮失败），与护栏抛错同态。
   */
  outputGuardrailsFor?: (ref: {
    tool: string;
    source: ToolSource;
    serverId?: string;
    pluginId?: string;
  }) => readonly OutputGuardrailBinding[];
  /**
   * 占位文案定制（RB-03）：字符串或同步格式化器；格式化器入参在
   * 签名层不含被拒内容（见 output-guard.ts 的隔离契约），生成失
   * 败一律回落缺省占位。缺省用 DEFAULT_WITHHELD_MESSAGE。
   */
  withheldMessage?: WithheldMessageFormatter | string;
  /** 执行类工具的当前工作区档位（策略输入；与 ApprovalPolicy 正交）。 */
  tier: "read-only" | "workspace-write" | "container";
  /**
   * 出门暴露清单校验点（T-84 第二波批十预留，W2-20 回填）：注入则
   * 出门调用在遮盖点紧前方先过本回调——返回 {code, reason} 即以该
   * 码响亮拒绝（不遮盖、不执行、不发出门事件）；返回 undefined＝
   * 在清单内放行。缺省不注入＝恒通过（W2-20 未落地前的真实状态，
   * 不许伪造清单）。回调只判清单成员资格；何为出门由
   * kernel/outbound-guard 的分类唯一决定（协议 §23）。钩子顺序
   * 钉死：先清单检查、后遮盖（盘点下游推演④）。
   */
  outboundExposureCheck?: (ref: {
    tool: string;
    source: ToolSource;
    serverId?: string;
    pluginId?: string;
  }) => { code: string; reason: string } | undefined;
  /**
   * Async tool task manager (slow-tool detach): injected process-wide
   * singleton shared with the loop's tool_task meta-tool. Absent =
   * detach disabled, invoke behaviour byte-identical to before.
   */
  asyncTasks?: AsyncToolTaskManager;
  /** Detach policy config (kill switch / per-tool overrides / deadlines). */
  asyncPolicy?: AsyncPolicyConfig;
  /**
   * loop306 P1-9 审批疲劳治理：同任务内同类低风险审批记住
   * 选择（tools/approval-fatigue306.ts）。缺省启用；false＝
   * 装配侧 kill switch，逐张开卡的旧行为逐字恢复。危险类
   * 永不记忆与封顶口径在叶内钉死，不随本开关放宽。
   */
  approvalFatigue306?: boolean;
}

function argsDigest(args: unknown): string {
  return sha256Hex16(stableStringify(args)); /* D183 */
}

/** 效果缺省口径（规格稿 §1.3）：非 read 工具无 effectOf 时的缺省效果。 */
function defaultEffect(tool: string): ApprovalEffect {
  return { kind: "other", target: tool, irreversible: false };
}

/**
 * 卡面摘要定型（T-84 批二）：基础摘要＋效果目标（及金额/不可逆
 * 标记）——summaryShown 必须包含 effect 的 target，summaryDigest
 * 才对得上人眼实际看到的东西。摘要生成是 (tool,args) 的纯确定性
 * 函数（tools/summary.ts 已核），同参数恒同摘要、摘要恒稳。
 */
function composeSummary(
  tool: string,
  args: Record<string, unknown>,
  effect: ApprovalEffect | undefined,
): string {
  const base = summarize(tool, args);
  if (!effect) return base;
  let text = `${base} → ${effect.target}`;
  if (effect.amount) text += ` (${effect.amount.amount} ${effect.amount.currency})`;
  if (effect.irreversible) text += " [irreversible]";
  return text;
}

function summaryDigestOf(summary: string): string {
  return sha256Hex(summary); /* D143: body in runtime/sha256-hex.ts */
}

function summarize(tool: string, args: Record<string, unknown>): string {
  // SA 迁移批一（M-06）：shell/code 的卡面摘要走人话形态——原始
  // 命令/代码正文永不上卡（SA 条 118-2 裁定），只有分类短语＋旗标。
  const plain = plainLanguageSummary(tool, args);
  if (plain !== undefined) return plain;
  const parts: string[] = [tool];
  // loopcont26: browser_act/browser_login 此前卡面只有裸工具名
  // （kind/目标/凭据 ref 全不显形，审批者盲批）。补安全字段：
  // kind/ref/name/label/credentialRef/url/from/to；type 的 text
  // 正文永不上卡，只记长度（可能是密码/私密输入）。
  for (const key of ["kind", "ref", "name", "label", "credentialRef", "url", "from", "to", "path", "command", "pattern"]) {
    const value = args[key];
    if (typeof value === "string") {
      parts.push(`${key}=${value.length > 200 ? value.slice(0, 200) + "…" : value}`);
    }
  }
  if (typeof args.code === "string") parts.push(`code=${args.code.slice(0, 200)}`);
  if (args.sensitive === true) parts.push("sensitive=true");
  if (typeof args.text === "string" && (tool === "browser_act")) {
    parts.push(`text=(${args.text.length} chars)`);
  }
  return parts.join(" ").slice(0, 400);
}

/**
 * 工具的人话显示名（2026-11-23 回复呈现批）：过程面板与工具卡的
 * 标题行用它，不许把注册名（snake_case 内部名）直接给用户看。
 * 表内是平台自带、对用户有意义的工具；表外（MCP/插件/其余内置）
 * 回落注册名——那是它们的公开标识，且消费面可按 toolCallName
 * 自行本地化覆盖本标签。
 */
const TOOL_DISPLAY_LABELS: Record<string, string> = {
  shop_products: "Store product search",
  trend_hot: "Check trending",
  web_search: "Web search",
  web_fetch: "Web page fetch",
  file_read: "Read file",
  file_write: "Write file",
  file_edit: "Edit file",
  file_list: "List files",
  shell_exec: "Run command",
  code_run: "Run code",
  ask_choice: "Ask the user to choose",
  video_parse: "Parse video",
  video_info: "Video info",
  og_preview: "Link preview",
  osint_username_search: "Username search",
  social_scan: "Social scan",
  plugin_market_browse: "Browse plugin market",
  plugin_market_install: "Install plugin",
  plugin_market_install_with_approval: "Install plugin (with approval)",
  plugin_list_installed: "List installed plugins",
  plugin_uninstall: "Uninstall plugin",
  peer_fetch: "Fetch from another bot on this account",
};

/** 工具显示名：表内人话名，表外回落注册名。 */
export function toolDisplayLabel(tool: string): string {
  return TOOL_DISPLAY_LABELS[tool] ?? tool;
}

/**
 * 调用展示摘要（协议桥 TOOL_CALL_START.summary 的数据源）：与审批
 * 卡同源的 summarize()——确定性、人话形态、原始命令/代码正文不
 * 进摘要。桥不另造第二套摘要逻辑。仅一处补强：摘要退化为裸工具
 * 名且参数带 query（搜索类）时补上查询词——过程面板只剩工具名
 * 等于没给信息；查询词是用户自己的提问内容，不算内部细节。
 */
export function toolCallDisplaySummary(
  tool: string,
  args: Record<string, unknown>,
): string {
  const base = summarize(tool, args);
  if (base === tool && typeof args.query === "string" && args.query) {
    const q = args.query.length > 200 ? args.query.slice(0, 200) + "…" : args.query;
    return `${tool} query=${q}`;
  }
  return base;
}

export class ToolPipeline {
  private readonly registry: ToolRegistry;
  private readonly policy: ApprovalPolicy;
  private readonly log: EventLog;
  private gate: ApprovalGate | undefined;
  private readonly approvalGuard: ApprovalGuard | undefined;
  private readonly approvalPendingTtlFor: ToolPipelineOptions["approvalPendingTtlFor"];
  private readonly resourceVersionOf: ToolPipelineOptions["resourceVersionOf"];
  private readonly actionLedger: ActionLedger | undefined;
  private readonly trust: TrustService | undefined;
  private readonly assemblyFor: ToolPipelineOptions["assemblyFor"];
  private readonly approvalList: ApprovalListService | undefined;
  private readonly lineage: ToolPipelineOptions["lineage"];
  private readonly taskClassGrants: ToolPipelineOptions["taskClassGrants"];
  private readonly runMcpGrants: ToolPipelineOptions["runMcpGrants"];
  private readonly delegationGate: ToolPipelineOptions["delegationGate"];
  private readonly preReview: PreReviewService | undefined;
  private readonly governancePolicy: GovernancePolicy;
  private readonly jobs: JobRegistry | undefined;
  private readonly shaper: OutputShaper;
  private readonly outputGuardrailsFor: ToolPipelineOptions["outputGuardrailsFor"];
  private readonly withheldMessage: ToolPipelineOptions["withheldMessage"];
  private readonly outboundExposureCheck: ToolPipelineOptions["outboundExposureCheck"];
  private readonly tier: ToolPipelineOptions["tier"];
  private readonly asyncTasks: AsyncToolTaskManager | undefined;
  private readonly asyncPolicy: AsyncPolicyConfig | undefined;
  private readonly callIdTag: string;
  private callCounter = 0;
  /** loop306 P1-9：同任务记住选择记账（进程内存，重启即忘）。 */
  private readonly fatigue306: ApprovalFatigue306 | undefined;

  constructor(options: ToolPipelineOptions) {
    this.registry = options.registry;
    this.policy = options.policy;
    this.log = options.log;
    this.gate = options.gate;
    this.approvalGuard = options.approvalGuard;
    this.approvalPendingTtlFor = options.approvalPendingTtlFor;
    this.resourceVersionOf = options.resourceVersionOf;
    this.actionLedger = options.actionLedger;
    this.trust = options.trust;
    this.assemblyFor = options.assemblyFor;
    this.approvalList = options.approvalList;
    this.lineage = options.lineage;
    this.taskClassGrants = options.taskClassGrants;
    this.runMcpGrants = options.runMcpGrants;
    this.delegationGate = options.delegationGate;
    this.preReview = options.preReview;
    this.governancePolicy = options.governancePolicy ?? GOVERNED_POLICY;
    this.jobs = options.jobs;
    this.shaper = options.shaper ?? new OutputShaper();
    this.outputGuardrailsFor = options.outputGuardrailsFor;
    this.withheldMessage = options.withheldMessage;
    this.outboundExposureCheck = options.outboundExposureCheck;
    this.tier = options.tier;
    this.asyncTasks = options.asyncTasks;
    this.asyncPolicy = options.asyncPolicy;
    this.callIdTag = options.callIdTag ?? randomBytes(3).toString("hex");
    this.fatigue306 =
      options.approvalFatigue306 === false ? undefined : new ApprovalFatigue306();
  }

  /**
   * loop306 P1-9 每任务审批计数快照（统计面）：作用域键＝
   * 任务树根会话＋actor 身份组装的不透明键；值含真开卡数
   * 与记住选择省下的卡数。禁用时返回空表（不编数）。
   */
  approvalFatigueStats306(): ReturnType<ApprovalFatigue306["snapshot"]> {
    return this.fatigue306?.snapshot() ?? {};
  }

  /**
   * 审批闸晚绑定（T-84 批二十三收尾）：审批通道（InterruptHub 与
   * 其 Approver）在装配序上晚于 tools 插件建成（与 plugin 的
   * attachMcpToolsChangedHandler、browser 的 attachHub 同族装配
   * 约束），构造期无从注入——经此后挂。未挂时 ask 类调用维持
   * fail-closed 自动拒绝（approval-unavailable，不放宽）；挂上后
   * 照常开票问人。重复后挂以后者为准（装配侧只挂一次）。
   */
  attachGate(gate: ApprovalGate): void {
    this.gate = gate;
  }

  /** 过滤/截断输出的原文取回：唯一合法路径，全程入审计（T-3-12）。 */
  async requestOriginal(
    ref: string,
    context: { sessionId: string; actor?: ToolCallContext["actor"] },
  ): Promise<string> {
    const text = this.shaper.store.get(ref);
    this.log.append(
      context.sessionId,
      EventTypes.ToolOriginalRequested,
      { ref, found: text !== undefined },
      context.actor,
    );
    if (text === undefined) {
      throw new ToolError("original-not-found", `no stored original for reference "${ref}"`);
    }
    return text;
  }

  /**
   * Public entry. When the caller opts in (context.asyncDetach, set by
   * the agent loop only) and policy allows this tool to detach, the
   * whole invokeInner (validate -> approval -> ledger -> execute ->
   * guardrails -> shape -> finish) runs under the async task state
   * machine: settle within the soft deadline = today's outcome;
   * otherwise a running receipt (status ok, code "tool-running",
   * asyncTask marker) occupies the tool_result slot and the final
   * outcome is delivered late under the same taskId/tool_use id via
   * tool_task / drainUndelivered. No stage is skipped or reordered.
   */
  async invoke(
    name: string,
    args: Record<string, unknown>,
    context: {
      sessionId: string;
      actor?: ToolCallContext["actor"];
      surface?: string;
      runId?: string;
      priorToolUrls?: ReadonlySet<string>;
      /** Model-side tool_use id (loop call.id); idempotency + correlation key. */
      modelToolCallId?: string;
      /** Loop opt-in for slow-tool detach; absent/false = inline await. */
      asyncDetach?: boolean;
      /** Per-run user image credential; memory only, never logged. */
      imageCred?: ToolCallContext["imageCred"];
    },
  ): Promise<ToolOutcome> {
    const entry = this.registry.get(name);
    const policy =
      context.asyncDetach && this.asyncTasks && entry
        ? resolveAsyncPolicy(entry.def, this.asyncPolicy)
        : undefined;
    if (!policy?.detach || !this.asyncTasks) {
      try {
        return await this.invokeInner(name, args, context);
      } catch (error) {
        // loopcont26: 管线前段（effectOf/名单/信任/探针/校验器等）
        // 抛错此前直接穿透到 loop，整轮 run 以异常收尾且无
        // tool/result 结局。工具调用恒须有结局：响亮 error 回
        // 模型，run 继续。执行段自身的抛错已在 invokeInner 内
        // 收口（账本三态），到这里的都是未执行/未定态的故障。
        const message = errorMessage(error) /* D187 */;
        try {
          this.log.append(
            context.sessionId,
            EventTypes.ToolResult,
            {
              callId: context.modelToolCallId ?? name,
              tool: name,
              status: "error",
              code: "tool-pipeline-error",
              durationMs: 0,
              outputChars: 0,
            },
            context.actor,
          );
        } catch { /* 账本本身故障时结局仍须返回 */ }
        return {
          status: "error",
          tool: name,
          callId: context.modelToolCallId ?? name,
          code: "tool-pipeline-error",
          text: `Tool error (tool-pipeline-error): ${message}; the call did not complete` + formatHumanErrorNote300("tool-pipeline-error"),
          clientSummary: humanErrorFor300("tool-pipeline-error").humanEn,
          durationMs: 0,
        };
      }
    }
    const manager = this.asyncTasks;
    const startedAt = Date.now();
    /* loop80: submit can throw (idempotency conflict, manager
       closed) — that used to escape invoke() and kill the run with
       no tool_result, unlike the inline path's loopcont26 guard.
       Same loud error outcome here; nothing was executed. */
    let result: Awaited<ReturnType<typeof manager.submit<ToolOutcome>>>;
    try {
      result = await manager.submit(
      {
        sessionId: context.sessionId,
        ...(context.runId !== undefined ? { runId: context.runId } : {}),
        tool: name,
        ...(context.modelToolCallId !== undefined
          ? { modelToolCallId: context.modelToolCallId }
          : {}),
        argsDigest: argsDigest(args ?? {}),
        ...(policy.softDeadlineMs !== undefined
          ? { softDeadlineMs: policy.softDeadlineMs }
          : {}),
        ...(policy.hardTimeoutMs !== undefined
          ? { hardTimeoutMs: policy.hardTimeoutMs }
          : {}),
      },
      (signal) =>
        this.invokeInner(name, args, {
          ...context,
          signal,
          onPhase: (phase, pipelineCallId) => {
            // taskId is deterministic from session+tool_use id; the
            // manager lookup happens through the record the submit
            // created. Phase notes before submit returns are buffered
            // by taskId derivation inside notePhaseFor below.
            manager.notePhaseFor(context.sessionId, context.modelToolCallId, phase, pipelineCallId);
          },
        }),
      );
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      const message = errorMessage(error) /* D187 */;
      return {
        status: "error",
        tool: name,
        callId: context.modelToolCallId ?? name,
        code: typeof code === "string" && code ? code : "tool-pipeline-error",
        text: `Tool error (${typeof code === "string" && code ? code : "tool-pipeline-error"}): ${message}; the call did not complete` + formatHumanErrorNote300(typeof code === "string" && code ? code : "tool-pipeline-error"),
        clientSummary: humanErrorFor300(typeof code === "string" && code ? code : "tool-pipeline-error").humanEn,
        durationMs: Date.now() - startedAt,
      };
    }
    if (result.kind === "settled") return result.outcome;
    return {
      status: "ok",
      tool: name,
      callId: result.task.pipelineCallId ?? result.task.taskId,
      code: "tool-running",
      text: renderRunningText(result.task),
      clientSummary: `${name} is running in the background`,
      asyncTask: {
        taskId: result.task.taskId,
        state: "running",
        phase: result.task.phase,
        ...(result.task.modelToolCallId !== undefined
          ? { modelToolCallId: result.task.modelToolCallId }
          : {}),
      },
      durationMs: Date.now() - startedAt,
    };
  }

  private async invokeInner(
    name: string,
    args: Record<string, unknown>,
    context: {
      sessionId: string;
      actor?: ToolCallContext["actor"];
      surface?: string;
      runId?: string;
      priorToolUrls?: ReadonlySet<string>;
      modelToolCallId?: string;
      signal?: AbortSignal;
      imageCred?: ToolCallContext["imageCred"];
      onPhase?: (phase: "awaiting-approval" | "executing", pipelineCallId: string) => void;
    },
  ): Promise<ToolOutcome> {
    const startedAt = Date.now();
    // callId 带管线实例标签（T-84 批二装配复核）：计数器只在实例内
    // 唯一，而守卫票据与动作账本以 callId 为身份、且在产品装配里是
    // 进程单例＋落盘恢复——两个会话各自的第一笔调用、乃至重启后同
    // 会话续跑的第一笔调用，若沿用纯计数 id 必然与旧记录撞身份：
    // 轻则开票抛错，重则新动作被账本的 done 拦截误判「已执行」而
    // 静默吞掉。实例标签缺省随机（每管线一份），使 callId 在进程内
    // 与跨重启都唯一；需要稳定 id 的上游（恢复重提）可注入同标签
    // 复现同一 id，账本的防重放拦截正为此而设。
    const callId = `call-${this.callIdTag}-${++this.callCounter}`;
    // —— 无人值守装配解析（T-84 批七）：本次运行的装配产物（若有）
    // 决定 mode 打标与 unattended 下的准入/改写；解析不到＝无装配，
    // 本管线行为与既有装配逐字节一致。解析提前到 ctx 组装之前：
    // mode 一并注入执行器上下文（2026-11-23 合并发版批），供需要
    // 「有没有人在场」的执行器分流（如 ask_choice）。
    const assembly = this.assemblyFor?.(context.sessionId);
    const runMode = assembly?.mode;
    const ctx: ToolCallContext = {
      sessionId: context.sessionId,
      callId,
      ...(context.actor ? { actor: context.actor } : {}),
      ...(runMode !== undefined ? { mode: runMode } : {}),
      ...(context.surface !== undefined ? { surface: context.surface } : {}),
      // run 作用域与同 run 工具结果 URL 快照（T-139）：与 surface
      // 同纪律——调用方（内核循环）给什么透传什么，本层不造不改。
      ...(context.runId !== undefined ? { runId: context.runId } : {}),
      ...(context.priorToolUrls !== undefined ? { priorToolUrls: context.priorToolUrls } : {}),
      ...(context.signal !== undefined ? { signal: context.signal } : {}),
      ...(context.imageCred !== undefined ? { imageCred: context.imageCred } : {}),
    };
    // 出门调用的 digest 在遮盖后重算（见下方出门护栏段），故用 let。
    let digest = argsDigest(args ?? {});
    const entry = this.registry.get(name);
    const modeStamp: { mode?: RunMode } = runMode !== undefined ? { mode: runMode } : {};
    let resultDetails: unknown;
    // loop298 参数修复留痕：校验前修复的逐处记录，invoke 事件 +
    // 结果文本回显共用；空＝本次未修复，行为与既有逐字一致。
    let argRepairs298: ArgRepairNote[] = [];
    // 用户面载荷（2026-11-23 回复呈现批）：执行器自报的 clientDetails/
    // clientSummary，与 resultDetails 并行捕获、并行入账（ToolResult
    // 事件与 ToolOutcome 同带）；出参护栏扣下时与 details 成对清空。
    let resultClientDetails: unknown;
    let resultClientSummary: string | undefined;
    // 结构化内容块（U4）：执行器 contentBlocks 与 details/client*
    // 并行捕获、并行入账；出参护栏扣下/护栏异常时成对清空。
    let resultContentBlocks: UnifiedContentBlock[] | undefined;
    /* loopcont47 P0: bypass event is deferred until finish() has the
       PostToolUse verdict — logging it during shaping leaked the
       bypassRef into the event ledger even when deny withheld the
       result. finish() logs it only when the result is shown. */
    let pendingBypass47: { ref: string; totalChars: number; totalLines: number;
      previewChars: number; savedTokens: number; evicted: number } | null = null;

    const finish = (outcomeIn: Omit<ToolOutcome, "durationMs">): ToolOutcome => {
      /* loopcont38 PostToolUse hook: deny withholds the result text,
         ask appends a user-review note (execution already happened,
         stated honestly); allow/no-rule passes through unchanged. */
      let outcome = outcomeIn;
      /* loopcont46 P0-2: deny used to clear only clientDetails/
         contentBlocks — bypassRef (output_read retrieves the full
         text), details and clientSummary still rode the outcome
         AND the ToolResult event, so the withheld result leaked.
         Deny now strips every payload channel as a pair. Provider
         failure fails closed the same way (hook-unavailable). */
      let post38: ReturnType<typeof evaluateHooks> = null;
      let hookUnavailable46 = false;
      try { post38 = evaluateHooks(hookRulesFor(context.actor), "PostToolUse", name, args); }
      catch (e) { if (e instanceof HookProviderError) hookUnavailable46 = true; else throw e; }
      /* loopcont47 P0: deny/unavailable strips EVERY status. The
         guardrail-error and executor-error paths return status
         "error" carrying shaped text + refs + details; gating the
         strip on status==="ok" let a model bypass PostToolUse deny
         by making the output guardrail (or executor) throw. */
      if (hookUnavailable46 || post38?.decision === "deny") {
        if (outcome.bypassRef)
          this.shaper.vault?.revokeSession47(outcome.bypassRef, context.sessionId, context.actor?.botId);
        if (pendingBypass47 && pendingBypass47.ref !== outcome.bypassRef)
          this.shaper.vault?.revokeSession47(pendingBypass47.ref, context.sessionId, context.actor?.botId);
        if (outcome.originalRef) this.shaper.store.delete47(outcome.originalRef);
        pendingBypass47 = null;
        const { bypassRef: _b46, originalRef: _o46, clientDetails: _cd46,
          clientSummary: _cs46, contentBlocks: _cb46, asyncTask: _at46, ...rest46 } = outcome;
        outcome = { ...rest46,
          code: hookUnavailable46 ? "hook-unavailable"
            : outcome.status === "ok" ? "hook-post-denied" : (outcome.code ?? "hook-post-denied"),
          text: hookUnavailable46
            ? "Tool result withheld: your hook rules could not be loaded, so the result is not shown (fail-closed). Retry once the rules load again; do not retry to circumvent."
            : `Tool result withheld by your PostToolUse hook rule ${post38!.rule.id}${post38!.rule.reason ? `: ${post38!.rule.reason}` : ""}. Its output is not shown. Do not retry to circumvent the rule.` };
        resultDetails = undefined; resultClientDetails = undefined;
        resultClientSummary = undefined; resultContentBlocks = undefined;
      } else if (post38 && outcome.status === "ok") {
        if (post38.decision === "ask") {
          outcome = { ...outcome,
            text: outcome.text + `\n[PostToolUse hook rule ${post38.rule.id} flagged this result for the user's review${post38.rule.reason ? `: ${post38.rule.reason}` : ""}. Mention the flag briefly in your reply.]` };
        }
      }
      if (pendingBypass47) {
        this.log.append(context.sessionId, EventTypes.ToolOutputBypassed,
          { callId, tool: name, ref: pendingBypass47.ref,
            totalChars: pendingBypass47.totalChars, totalLines: pendingBypass47.totalLines,
            previewChars: pendingBypass47.previewChars,
            savedTokens: pendingBypass47.savedTokens, evicted: pendingBypass47.evicted },
          context.actor);
        pendingBypass47 = null;
      }
      // loop298: 修复回显——ok/error 结局在结果文本尾部明示解释
      // （模型转告用户、可纠正）；hook deny 扣下时不回显（与
      // details/client 成对净化同纪律），denied 不回显（未执行）。
      const hookWithheld298 = hookUnavailable46 || post38?.decision === "deny";
      if (!hookWithheld298 && argRepairs298.length &&
          (outcome.status === "ok" || outcome.status === "error")) {
        outcome = { ...outcome, text: outcome.text + formatArgRepairs(argRepairs298) };
        // loop310 P2-12 假设回显一键改：修复即假设——结构化回显
        // 进用户面 clientDetails（toolCards.details 下发、sites
        // 渲染假设条一键改），模型面注记明示假设；既有
        // clientDetails 非普通对象不覆盖（merged:false 时人面
        // 无条、details 留痕仍在下方）。hook 扣下同守卫不回显。
        const echo310 = buildAssumptionEcho310(
          assumptionsFromArgRepairs310(argRepairs298));
        if (echo310) {
          outcome = { ...outcome, text: outcome.text + assumptionNote310(echo310) };
          const merged310 = mergeAssumptionsIntoClientDetails310(
            resultClientDetails, echo310);
          if (merged310.merged) resultClientDetails = merged310.details;
        }
        if (resultDetails === undefined ||
            (typeof resultDetails === "object" && resultDetails !== null &&
             !Array.isArray(resultDetails))) {
          resultDetails = {
            ...(resultDetails as Record<string, unknown> | undefined),
            argRepairs: argRepairs298,
          };
        }
      }
      // loop300 错误人话映射（human-fit P0-3）：error/denied 结局在
      // 模型面文本尾部追加人话转告口径（三类：瞬时自重试/配置直达/
      // 理解给选项），clientSummary 缺席时填人话句供人面步骤行，
      // details 记结构化 humanError（kind/action/i18nKey）；内部码
      // 照常在 outcome.code 与事件账，不丢、不直出人面。ok 结局
      // （含账本已执行回执）逐字不变。hook 扣下时 note 是通用人话、
      // 不含被扣结果内容，与 details/client 成对净化不冲突——但
      // details 此刻已被净化为 undefined，humanError 只记三字段
      // 分类，不回填任何结果载荷。
      if (outcome.status !== "ok" && outcome.code) {
        const human300 = humanErrorFor300(outcome.code);
        outcome = { ...outcome,
          text: outcome.text + formatHumanErrorNote300(outcome.code) };
        if (!hookWithheld298 && resultClientSummary === undefined)
          resultClientSummary = human300.humanEn;
        if (!hookWithheld298 && (resultDetails === undefined ||
            (typeof resultDetails === "object" && resultDetails !== null &&
             !Array.isArray(resultDetails)))) {
          resultDetails = {
            ...(resultDetails as Record<string, unknown> | undefined),
            humanError: { kind: human300.kind, action: human300.action,
              i18nKey: human300.i18nKey },
          };
        }
      }
      const full: ToolOutcome = {
        ...outcome,
        ...(resultContentBlocks !== undefined ? { contentBlocks: resultContentBlocks } : {}),
        ...(resultClientDetails !== undefined ? { clientDetails: resultClientDetails } : {}),
        ...(resultClientSummary !== undefined ? { clientSummary: resultClientSummary } : {}),
        durationMs: Date.now() - startedAt,
      };
      this.log.append(
        context.sessionId,
        EventTypes.ToolResult,
        {
          callId,
          ...(context.modelToolCallId !== undefined
            ? { modelToolCallId: context.modelToolCallId }
            : {}),
          tool: name,
          status: full.status,
          ...(full.code ? { code: full.code } : {}),
          durationMs: full.durationMs,
          outputChars: full.text.length,
          truncated: full.truncated ?? false,
          filtered: full.filtered ?? false,
          ...(full.originalRef ? { originalRef: full.originalRef } : {}),
          ...(full.bypassRef ? { bypassRef: full.bypassRef } : {}),
          // U4：事件只落块计数，不落 ref 全文（ref 在 loop/message
          // 的 contentBlocks 里，事件账不重复载引用）。
          ...(resultContentBlocks !== undefined
            ? {
                blockCount: resultContentBlocks.length,
                imageCount: resultContentBlocks.filter((block) => block.type === "image-ref").length,
              }
            : {}),
          ...(resultDetails !== undefined ? { details: resultDetails } : {}),
          ...(resultClientDetails !== undefined ? { clientDetails: resultClientDetails } : {}),
          ...(resultClientSummary !== undefined ? { clientSummary: resultClientSummary } : {}),
          ...modeStamp,
        },
        context.actor,
      );
      // probe1 遥测：只记「上次成功时间戳」供可用性探活把
      // configured 家族升 ready（tool-probe.ts）；不记参数/内容，
      // 失败/拒绝不记。finish 是全部结局的单一收口。
      if (full.status === "ok") recordToolSuccess(name);
      return full;
    };
    /* D41: simple-outcome head (status/tool/callId/code/text) collected;
       code key absent when undefined, property order unchanged. */
    const finishSimple = (status: ToolOutcome["status"], code: string | undefined, text: string): ToolOutcome =>
      finish({ status, tool: name, callId, ...(code !== undefined ? { code } : {}), text });

    if (!entry) {
      this.log.append(
        context.sessionId,
        EventTypes.ToolInvoke,
        { callId, tool: name, source: "unknown", argsDigest: digest, ...modeStamp },
        context.actor,
      );
      return finishSimple("denied", "unknown-tool", `Tool call denied (unknown-tool): no tool named "${name}" is registered`);
    }

    const { def, executor } = entry;
    // —— 未分级兜底（T-84 批七，U-4）：注册期校验漏网（旧数据、绕
    // 过注册表的构造）时，riskClass 缺失或枚举外一律按 write 级
    // 处理；coercion 事实随 invoke 事件入账（审计注记），不给默
    // 认值静默蒙混。本次调用此后一切分级判断都用有效级别。
    const riskClassValid = isValidRiskClass(def.riskClass);
    const effectiveRiskClass: RiskClass = riskClassValid ? def.riskClass : "write";
    // —— 阶段 0：参数修复（loop298 人话贴合 P0）——校验前统一
    // 修复层（arg-repair.ts）：类型强转/单值包数组/单位与中文日期
    // 换算，覆盖提醒/定时/calc + builtin read 的 schema 类型修复；
    // 钱/删除/外发/密钥类整单跳过。修复后 args 替换入参、digest
    // 按修复后参数重算（审批/账本/执行绑定修复后参数，批的就是
    // 执行的）；invoke 事件同时记原始摘要与逐处留痕。修复纯函数
    // 不抛错为设计口径，仍以 try 兜底：修复层异常绝不打断管线，
    // 回退原参数走原校验（fail-closed 不变）。
    let rawArgsDigest298: string | undefined;
    try {
      const repaired298 = repairToolArgs(def, args ?? {});
      if (repaired298.repairs.length) {
        rawArgsDigest298 = digest;
        args = repaired298.args;
        digest = argsDigest(args);
        argRepairs298 = repaired298.repairs;
      }
    } catch { /* 修复层故障回退原参数，原校验照常 fail-closed */ }
    this.log.append(
      context.sessionId,
      EventTypes.ToolInvoke,
      {
        callId,
        tool: name,
        source: def.source,
        riskClass: effectiveRiskClass,
        ...(riskClassValid
          ? {}
          : { riskClassCoerced: true, declaredRiskClass: String(def.riskClass) }),
        argsDigest: digest,
        ...(rawArgsDigest298 !== undefined
          ? { rawArgsDigest: rawArgsDigest298, argRepairs: argRepairs298 }
          : {}),
        ...modeStamp,
      },
      context.actor,
    );

    // —— 阶段 1：校验（修复后参数过原校验，未声明键/必填缺失仍明拒）——
    const verdict = validateArgs(def.parameters, args ?? {});
    if (!verdict.ok) {
      return finishSimple("error", "invalid-args", `Tool error (invalid-args): ${verdict.issues.join("; ")}`);
    }

    // —— 出门护栏（T-84 第二波批十，W2-10，协议 §23）：校验之后、
    // 摘要定型之前，发送通道单一入口。顺序钉死：先 W2-20 清单检查
    // （预留校验点，缺省未注入恒通过）、后 W2-10 遮盖。出门调用的
    // 参数在此被遮盖版替换——其后审批摘要/守卫记录/账本摘要/执行
    // 参数全同源于遮盖后文本（审批者批的就是实际发出的，PII 原文
    // 不进卡面与守卫落盘）；tool/invoke 事件已按入参原摘要落账
    // （记录「收到的调用」），下游绑定一律以遮盖后摘要为准。非出门
    // 调用本段整体不存在，行为逐字不变。——
    let outboundMask: { hits: OutboundHit[]; fields: string[]; edited: boolean } | undefined;
    if (isOutboundCall(def, args ?? {})) {
      const exposure = this.outboundExposureCheck?.({
        tool: name,
        source: def.source,
        ...(def.serverId !== undefined ? { serverId: def.serverId } : {}),
        ...(def.pluginId !== undefined ? { pluginId: def.pluginId } : {}),
      });
      if (exposure) {
        return finishSimple("denied", exposure.code, `Tool call denied (${exposure.code}): ${exposure.reason}`);
      }
      const masked = maskOutboundArgs(args ?? {});
      args = masked.args;
      digest = argsDigest(args);
      outboundMask = { hits: masked.hits, fields: masked.fields, edited: false };
    }

    // —— 恢复重入早拦截（T-84 批二，规格稿 §7-3）：同一 callId 的
    // 动作已在账本里 done＝这笔动作已经执行过（崩溃恢复/上游以
    // 稳定 id 重提）——在开票与审批之前就以「已执行」收尾，绝不
    // 二次执行、也不为它再开一张必然撞号的票。同 id 但参数摘要
    // 不同＝id 被复用了，响亮拒绝等人工对账，不许冒名顶替。
    if (this.actionLedger && effectiveRiskClass !== "read") {
      const prior = this.actionLedger.get(callId);
      if (prior?.state === "done") {
        if (prior.argsDigest !== digest) {
          return finishSimple("denied", "action-id-collision", `Tool call denied (action-id-collision): action id "${callId}" is already recorded as done with different arguments; refusing to execute under a recycled id`);
        }
        resultDetails = {
          actionLedger: { state: "done", note: "already executed before restart; not re-executed" },
        };
        return finishSimple("ok", undefined, `Tool call already executed (action ledger: done${prior.providerRef ? `, provider ref ${prior.providerRef}` : ""}); it was not executed again`);
      }
    }

    // —— 阶段 2：审批（策略裁决 → 必要时审批通道）——
    // 作用域合流（T-84 批八）：信任咨询、精确名单匹配、预审标注
    // 共用同一份作用域派生——有信任服务时以其 scopeOf 为准（与
    // 档位证据同域），否则走缺省派生。三处各算各的会让名单与档
    // 位对同一调用给出不同作用域的答案，故在此一次算定。
    const callScope = this.trust
      ? this.trust.scopeFor({
          ...(context.actor ? { actor: context.actor } : {}),
          sessionId: context.sessionId,
        })
      : defaultTrustScope({
          ...(context.actor ? { actor: context.actor } : {}),
          sessionId: context.sessionId,
        });
    // 精确名单匹配（T-84 批八，G-58）：纯查表，裁决在下方各落点。
    // 双作用域咨询（2026-11-21 补）：主作用域（信任作用域，带 bot
    // 身份时为 bot:<id>）之外再查会话作用域 session:<sessionId>——
    // 审批卡「本任务都允许」落账的正是会话作用域规则，只查信任作
    // 用域时这类规则对带 bot 身份的 actor 永不命中（落账成功也免
    // 不了下一次问，生产实锤）。无 bot 身份时信任作用域即会话作
    // 用域，不重复查。
    const callSite = siteOfCall({ def, args });
    const sessionScope = `session:${context.sessionId}`;
    // 任务树根键（lineage provider 注入时）：已登记后代/根才有根键。
    const rootSessionId = this.lineage?.rootScopeOf(context.sessionId);
    const rootScope =
      rootSessionId !== undefined && rootSessionId !== context.sessionId
        ? `session:${rootSessionId}`
        : undefined;
    // 三查咨询（优先级＝查序）：信任作用域→本会话→任务树根会话。
    // 命中作用域随判定落账（allowScope/blockScope），审计可分辨是
    // 本会话命中还是任务树命中。
    let listMatch: ReturnType<ApprovalListService["matchFor"]> | undefined;
    let listAllowScope: string | undefined;
    let listBlockScope: string | undefined;
    if (this.approvalList) {
      const scopesInOrder: string[] = [callScope];
      if (sessionScope !== callScope) scopesInOrder.push(sessionScope);
      if (rootScope !== undefined && !scopesInOrder.includes(rootScope)) scopesInOrder.push(rootScope);
      let merged: ReturnType<ApprovalListService["matchFor"]> | undefined;
      for (const scope of scopesInOrder) {
        const match = this.approvalList.matchFor({
          tool: name,
          ...(callSite !== undefined ? { site: callSite } : {}),
          scope,
        });
        if (match.allow && listAllowScope === undefined) listAllowScope = scope;
        if (match.block && listBlockScope === undefined) listBlockScope = scope;
        merged = merged === undefined ? match : mergeApprovalListMatches(merged, match);
      }
      listMatch = merged;
    }
    const logApproval = (data: Record<string, unknown>): void => {
      this.log.append(
        context.sessionId,
        EventTypes.ToolApproval,
        {
          callId,
          tool: name,
          ...data,
          // 运行模式打标（T-84 批七，U-1）：审批日志行派生携带
          // mode；unattended 另带布尔标，供信任证据折叠剔除（无
          // 人值守件不产晋升证据，批六折叠口径）。
          ...modeStamp,
          ...(runMode === "unattended" ? { unattended: true } : {}),
        },
        context.actor,
      );
    };
    /* D42: approval-log head (decision/by/code) collected; extra fields
       keep their original order after code, evaluation order unchanged. */
    const logApproval3 = (decision: string, by: string, code: string, extra?: Record<string, unknown>): void =>
      logApproval({ decision, by, code, ...extra });
    // 纠正记录（T-84 批二，规格稿 §6.2）：reject 带理由与 edit 两类
    // 纠正规范化为单一事件 approval/correction——散记之外另有可
    // 聚合的信号源；回流只产提议、永不自改策略（派生面在
    // protocol/audit.ts，红线在那侧钉死）。
    const logCorrection = (data: Record<string, unknown>): void => {
      this.log.append(
        context.sessionId,
        EventTypes.ApprovalCorrection,
        { approvalId: callId, callId, tool: name, ...data },
        context.actor,
      );
    };
    /** 本次调用是否经人工审批放行（动作账本的 approvalId 归属用）。 */
    let viaApproval = false;
    // —— 无人值守准入（T-84 批七，U-5）：未获分级声明的 external
    // 级 MCP/插件工具已在装配期被剔出工具面；模型仍点名调用时
    // 在此第二道防线直接 deny（策略层落账）。获声明者按声明的
    // 等价裁决替代基线策略进入后续流程（read 声明→allow 落账
    // 后直行；其余声明→ask，照走档位咨询/改写/审批全程）。
    let declaredRisk: PolicyVerdict | undefined;
    if (
      assembly &&
      runMode === "unattended" &&
      (def.source === "mcp" || def.source === "plugin")
    ) {
      if (assembly.isExcluded(def)) {
        logApproval3("deny", "policy", "unattended-external-not-admitted", {
          reason:
            "external tool without an assembly-time classification declaration is not admitted to unattended runs",
        });
        return finishSimple("denied", "unattended-external-not-admitted", "Tool call denied (unattended-external-not-admitted): this external tool has no assembly-time classification declaration and is not admitted to unattended runs");
      }
      declaredRisk = assembly.declaredVerdictFor(def);
    }
    let risk =
      declaredRisk ??
      this.policy.evaluate({
        tool: name,
        source: def.source,
        riskClass: effectiveRiskClass,
        tier: this.tier,
        args,
      });
    if (risk.decision === "deny") {
      logApproval3("deny", "policy", risk.code, { reason: risk.reason });
      return finishSimple("denied", risk.code, `Tool call denied (${risk.code}): ${risk.reason}`);
    }
    // —— 精确名单 Block（T-84 批八，G-58）：用户明示的硬拦——收紧
    // 型名单只减权限不加权限，双轨双 mode 均生效；落点在策略 deny
    // 落定之后、一切放行机制（信任自动/名单 Allow/装配声明直行）
    // 之前：其后出现的任何 allow 都不许翻它。策略已 allow 的调用
    // 同样在此拦截（Block 的语义是「这类调用永不执行」，不是
    // 「这类调用要问」）。
    if (listMatch?.block) {
      logApproval3("deny", "list", "list-blocked", {
        ruleId: listMatch.block.id,
        ...(listBlockScope !== undefined ? { matchedScope: listBlockScope } : {}),
        ...(listMatch.block.reason ? { reason: listMatch.block.reason } : {}),
      });
      return finishSimple("denied", "list-blocked", `Tool call denied (list-blocked): this ${listMatch.block.tool !== undefined ? "tool" : "site"} is on the approval block list (rule ${listMatch.block.id})`);
    }
    // —— loop313 破坏性守卫（真拦截）：判定叶 classifyDestructive313
    // 在策略 deny 与名单 Block 落定之后、一切放行机制（hook allow/
    // 派活/任务授权/治理/信任/名单 Allow/run-grant/记住选择）之前
    // 求值。catastrophic 明拒不开卡（整盘/系统级毁灭不许批）；
    // destructive 把 allow 改 ask 并关全部自动放行（forceAsk313
    // 门控下方各 auto），效果在 ask 段升级为 delete 形供卡面与
    // neverPromote 同读。none 行为逐字不变。
    const declaredEffect313 = def.effectOf?.(args);
    const destructive313 = classifyDestructive313({
      tool: name, args,
      ...(declaredEffect313 !== undefined ? { effect: declaredEffect313 } : {}),
    });
    let forceAsk313 = false;
    if (destructive313.level === "catastrophic") {
      logApproval3("deny", "destructive313", `destructive313-${destructive313.code}`, {
        destructive313: destructive313.code,
        ...(destructive313.target ? { target: destructive313.target } : {}),
      });
      return finishSimple("denied", `destructive313-${destructive313.code}`,
        `Tool call denied (destructive313-${destructive313.code}): ${destructiveNote313(destructive313)}`);
    }
    if (destructive313.level === "destructive") {
      forceAsk313 = true;
      if (risk.decision === "allow") {
        risk = { decision: "ask", by: "override", code: "destructive313-ask",
          reason: `destructive action (${destructive313.code}) always asks the user` };
      }
      logApproval3("ask", "destructive313", `destructive313-${destructive313.code}`, {
        destructive313: destructive313.code,
        irreversible313: destructive313.irreversible,
        ...(destructive313.target ? { target: destructive313.target } : {}),
      });
    }
    /* loopcont38 PreToolUse hook (user rules, permissionDecision):
       deny wins over everything below; ask forces the approval card
       (autos are gated off via hookAskForced38); allow may waive the
       card only for read/write and never for neverPromote calls. */
    let hookAskForced38 = false;
    {
      /* loopcont46: provider failure fails closed — a deny rule
         that cannot be loaded must not silently stop applying. */
      let pre38: ReturnType<typeof evaluateHooks>;
      try { pre38 = evaluateHooks(hookRulesFor(context.actor), "PreToolUse", name, args); }
      catch (e) {
        if (!(e instanceof HookProviderError)) throw e;
        logApproval3("deny", "hook", "hook-unavailable");
        return finishSimple("denied", "hook-unavailable", "Tool call denied (hook-unavailable): your hook rules could not be loaded, so the call was not run (fail-closed). Retry once the rules load again.");
      }
      if (pre38?.decision === "deny") {
        logApproval3("deny", "hook", "hook-denied", { ruleId: pre38.rule.id,
          ...(pre38.rule.reason ? { reason: pre38.rule.reason } : {}) });
        return finishSimple("denied", "hook-denied", `Tool call denied (hook-denied): your PreToolUse hook rule ${pre38.rule.id} blocks ${name}${pre38.rule.reason ? `: ${pre38.rule.reason}` : ""}. Do not retry the same call; tell the user their rule blocked it.`);
      }
      if (pre38?.decision === "ask" && risk.decision === "allow") {
        hookAskForced38 = true;
        risk = { decision: "ask", by: "override", code: "hook-ask", reason: `PreToolUse hook rule ${pre38.rule.id} requires approval` };
        logApproval3("ask", "hook", "hook-ask", { ruleId: pre38.rule.id });
      } else if (pre38?.decision === "ask") {
        hookAskForced38 = true;
      } else if (pre38?.decision === "allow" && risk.decision === "ask"
        && !forceAsk313
        && hookAllowMayWaive(effectiveRiskClass)) {
        const eff38 = def.effectOf?.(args) ?? (effectiveRiskClass !== "read" ? defaultEffect(name) : undefined);
        const never38 = neverPromoteReason({
          key: { tool: name, source: def.source, effectKind: eff38?.kind ?? "other" },
          toolDef: def, ...(eff38 !== undefined ? { effect: eff38 } : {}),
        });
        if (never38 === undefined) {
          risk = { decision: "allow", by: "override", code: "hook-allow", reason: `PreToolUse hook rule ${pre38.rule.id}` };
          logApproval3("allow", "hook", "hook-allow", { ruleId: pre38.rule.id });
        }
      }
    }
    if (risk.decision === "ask") {
      // consent binding 材料（T-84 批二）：效果（effectOf 派生或缺省）
      // 与卡面摘要在此定型——摘要含效果目标，摘要的摘要随票入账，
      // 人批的与机器执行的从此有同一份据。批六起定型点提前到信任
      // 咨询之前：咨询与审批共用同一份效果，不许两处各算一份。
      const baseEffect313 = declaredEffect313 ?? (effectiveRiskClass !== "read" ? defaultEffect(name) : undefined);
      // loop313：破坏性调用效果升级——缺省 other/可逆形不许上卡，
      // 卡面与 neverPromote 读同一份 delete 形；有快照可恢复者
      // irreversible 如实为 false，不夸大。
      const effect = forceAsk313
        ? {
            kind: baseEffect313 && baseEffect313.kind !== "other" ? baseEffect313.kind : "delete",
            target: destructive313.target ?? baseEffect313?.target ?? name,
            ...(baseEffect313?.amount ? { amount: baseEffect313.amount } : {}),
            irreversible: destructive313.irreversible || (baseEffect313?.irreversible ?? false),
          }
        : baseEffect313;
      const summary = composeSummary(name, args, effect)
        + (forceAsk313 ? ` [destructive313:${destructive313.code}]` : "");
      const summaryDigest = summaryDigestOf(summary);
      // loop306 P1-9：本调用的低风险家庭（表外/危险类为
      // undefined，永不记忆）与作用域键（任务树根会话＋actor
      // 身份，防共享管线跨户串记）在此一次算定，咨询/种子/
      // 撤销/计数四处共用。永不晋升硬门同处求值：除 N-8
      // （效果不可分类，与类级任务授权同理、只在同任务内由
      // 人的批准种子）外任何命中都不记、不自动。
      const family306 = this.fatigue306
        ? rememberableFamily306({
            tool: name,
            source: def.source,
            riskClass: effectiveRiskClass,
            ...(effect !== undefined ? { effect } : {}),
          })
        : undefined;
      const rememberable306 =
        family306 !== undefined &&
        (() => {
          const never = neverPromoteReason({
            key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
            toolDef: def,
            ...(effect !== undefined ? { effect } : {}),
          });
          return never === undefined || never === "N-8";
        })();
      const fatigueScope306 = [
        `session:${rootSessionId ?? context.sessionId}`,
        ...(context.actor?.userId !== undefined ? [`user:${context.actor.userId}`] : []),
        ...(context.actor?.botId !== undefined ? [`bot:${context.actor.botId}`] : []),
      ].join("|");
      // —— N-8 类级任务授权（用户 2026-11-22 拍板）：类成员资格以
      // neverPromoteReason 的全量求值为唯一事实源——返回值恰为
      // "N-8" 才说明只命中 never-auto-class 一条（N-1/N-2/N-7 等
      // 其余红线先于 N-8 判定，命中者返回值不是 N-8、授权不豁免）。
      // 根键：lineage 已登记取根、未登记以本会话为根（与 faces 落账
      // 归一同口径）。attended 才生效（与名单 Allow 同轨门）。
      const grantRootSessionId = rootSessionId ?? context.sessionId;
      const taskClassGrantEligible =
        this.taskClassGrants !== undefined &&
        runMode !== "unattended" &&
        this.taskClassGrants.has(grantRootSessionId);
      // —— 发起门三档（T-166 一期）：仅 delegate_to_agent /
      // ask_teammate 两件工具、仅 attended——档一/档三判定 auto
      // 时不开派活卡（by=delegation-gate 落账，档位与理由码入
      // 账供对账）；外部目标恒不 auto（判定内定死）。本段只免
      // 「派活卡」本身：策略 deny 与名单 Block 已在上方落定，
      // 被派 run 内部动作照常逐个走本管线，交接门/三闸在受理
      // 段另行把关——发起门不构成对任何其他机制的绕行。
      let delegationAuto = false;
      if (!hookAskForced38 && !forceAsk313 && 
        this.delegationGate !== undefined &&
        runMode !== "unattended" &&
        (name === "delegate_to_agent" || name === "ask_teammate")
      ) {
        const verdict = this.delegationGate.verdict({
          sessionId: context.sessionId,
          ...(context.actor ? { actor: context.actor } : {}),
          toolName: name,
          args,
        });
        if (verdict.auto) {
          delegationAuto = true;
          logApproval3("allow", "delegation-gate",
              verdict.tier === 1
                ? "delegation-tier1-owner-order"
                : "delegation-tier3-standing-grant", {
            delegationTier: verdict.tier,
            delegationReason: verdict.reason,
            ...(verdict.orderQuote ? { orderQuote: verdict.orderQuote } : {}),
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      let grantAuto = false;
      if (!hookAskForced38 && !forceAsk313 && !delegationAuto && taskClassGrantEligible) {
        const neverForGrant = neverPromoteReason({
          key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
          toolDef: def,
          ...(effect !== undefined ? { effect } : {}),
        });
        if (neverForGrant === "N-8") {
          grantAuto = true;
          logApproval3("allow", "grant", "task-class-grant-allow", {
            matchedScope: `session:${grantRootSessionId}`,
            rootSessionId: grantRootSessionId,
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      // —— 治理放行（T-84 批四十一，approval 旋钮的真实消费点）：
      // approval=relaxed（自由轨）时，可晋升类的 ask 由装配 owner
      // 预先放行——不开票、不问人，落 by=governance。落点在信任咨
      // 询之前：治理放行不是信任挣得的，不许污染信任证据。硬规则
      // 不降档：策略 deny 与名单 Block 已在上方落定；永不晋升硬门
      // （neverPromoteReason——支付类/MCP/插件来源封顶等）在此同
      // 门把关，命中者照常走下方开票问人。default 时本段恒不触发，
      // 治理轨行为逐字不变。——
      let governanceAuto = false;
      if (!hookAskForced38 && !forceAsk313 && !delegationAuto && !grantAuto && this.governancePolicy.approval === "relaxed") {
        const never = neverPromoteReason({
          key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
          toolDef: def,
          ...(effect !== undefined ? { effect } : {}),
        });
        if (never === undefined) {
          governanceAuto = true;
          logApproval3("allow", "governance", "governance-approval-relaxed", {
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      // —— 挣得的自治咨询（T-84 批六）：只在 ask 分支、只决定「问
      // 不问人」。auto 时跳过整个审批段（守卫不开票、账本走会话绑
      // 定，与 policy allow 同路）；抽中样本照走审批，请求与裁决
      // 事件带 trustSample 标入抽检证据。策略 deny 已在上方落定、
      // allow 根本不进本分支——档位无从绕过策略层。——
      let trustAuto = false;
      let trustSampled = false;
      if (!hookAskForced38 && !forceAsk313 && !delegationAuto && !grantAuto && !governanceAuto && this.trust) {
        const verdict = this.trust.checkCall({
          key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
          scope: callScope,
          ...(effect !== undefined ? { effect } : {}),
          // 无人值守合流（T-84 批七，U-3）：档位视图在 unattended
          // 下只认 T2 包络，T1 等同 T0——由信任层按此入参判定。
          ...(runMode === "unattended" ? { unattended: true } : {}),
        });
        if (verdict.mode === "auto") {
          trustAuto = true;
          logApproval3("allow", "trust", verdict.tier === "T2" ? "trust-auto-t2" : "trust-auto-t1", {
            trustTier: verdict.tier,
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        } else {
          trustSampled = verdict.sampled;
        }
      }
      // —— 精确名单 Allow（T-84 批八，G-58）：只在 approval 旋钮
      // 为 default（批八原口径为 governed 轨）＋attended 下减少重
      // 复询问。与批七声明的同族口径恰相反：声明在 unattended 替
      // 代基线裁决、attended 不生效；名单 Allow 在 attended 减问、
      // unattended 不产生任何新的自动放行（无人值守的自动放行仍
      // 只认 T2 包络＋Mandate＋声明表）。永不晋升硬门同门把关
      // （neverPromoteReason，含来源封顶——MCP/插件不建常设放
      // 行）：命中类别照常开票问人。落账 by=list：与 by=trust 同
      // 例，不入信任证据（既没经人批、也不是档位自动）；执行仍
      // 走下方账本写账先行与三态收尾，守卫不开票。
      let listAuto = false;
      if (
        !hookAskForced38 && !forceAsk313 &&
        !delegationAuto &&
        !grantAuto &&
        !governanceAuto &&
        !trustAuto &&
        listMatch?.allow &&
        runMode !== "unattended" &&
        this.governancePolicy.approval === "default"
      ) {
        const never = neverPromoteReason({
          key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
          toolDef: def,
          ...(effect !== undefined ? { effect } : {}),
        });
        // Explicit MCP card grants are exact-tool, non-global and
        // revocable. They are the only source-cap exception here:
        // manual/global/site rules, plugin tools, unattended runs
        // (already gated above), and every other red line still ask.
        const exactMcpCardGrant =
          never === "external-source-cap" &&
          def.source === "mcp" &&
          listMatch.allow.tool === name &&
          listMatch.allow.scope !== "global" &&
          (listMatch.allow.reason === "card-grant:session" ||
            listMatch.allow.reason === "card-grant:always") &&
          (() => {
            const secondary = neverPromoteReason({
              key: { tool: name, source: "builtin", effectKind: effect?.kind ?? "other" },
              toolDef: def,
              ...(effect !== undefined ? { effect } : {}),
            });
            return secondary === undefined || secondary === "N-8";
          })();
        if (never === undefined || exactMcpCardGrant) {
          listAuto = true;
          logApproval3("allow", "list", "list-allow", {
            ruleId: listMatch.allow.id,
            ...(listAllowScope !== undefined ? { matchedScope: listAllowScope } : {}),
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      // —— run 级 MCP 常设放行（T-170 链接器一期）：属主对自带连
      // 接的 read 类工具显式设「始终允许」时，本 loop 内免问（成
      // 立条件的构造性部分见 ToolPipelineOptions.runMcpGrants
      // 注）。此处再验运行期三条：attended、本次有效分级仍为
      // read、效果为空或 other（声明与实调用不符即不认）；策略
      // deny 与名单 Block 已在上方落定，本段不翻它们。落账
      // by=run-grant，与 by=list 同例不入信任证据。
      let runGrantAuto = false;
      if (
        !hookAskForced38 && !forceAsk313 &&
        !delegationAuto &&
        !grantAuto &&
        !governanceAuto &&
        !trustAuto &&
        !listAuto &&
        this.runMcpGrants !== undefined &&
        runMode !== "unattended" &&
        def.source === "mcp" &&
        effectiveRiskClass === "read" &&
        (effect === undefined || effect.kind === "other")
      ) {
        const grant = this.runMcpGrants(name);
        if (grant) {
          runGrantAuto = true;
          logApproval3("allow", "run-grant", "run-mcp-grant-allow", {
            matchedScope: `mcp-connection:${grant.connectionId}`,
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      // —— loop306 P1-9 记住选择咨询：既有自动机制全未命中、
      // 本该开卡时才查同任务记忆。hook 强制 ask（用户规则明
      // 示逐次）、信任抽检样本（证据件必须真问）、无人值守
      // （无人在场批准过，种子无从谈起）一律不自动；策略
      // deny 与名单 Block 已在上方落定，本段不翻它们。命中
      // 落 by=remembered306 审计事件带每任务计数，protocol/
      // audit 派生面据此统计省下的卡数。
      let rememberedAuto306 = false;
      if (
        !hookAskForced38 && !forceAsk313 &&
        !delegationAuto &&
        !grantAuto &&
        !governanceAuto &&
        !trustAuto &&
        !listAuto &&
        !runGrantAuto &&
        !trustSampled &&
        runMode !== "unattended" &&
        rememberable306 &&
        family306 !== undefined &&
        this.fatigue306
      ) {
        const hit = this.fatigue306.consume(fatigueScope306, family306);
        if (hit) {
          rememberedAuto306 = true;
          logApproval3("allow", "remembered306", "remembered-low-risk-allow", {
            family306,
            seededByTool306: hit.seededByTool,
            autoUsed306: hit.autoUsed,
            cardsAsked306: hit.counts.cardsAsked,
            rememberedAuto306: hit.counts.rememberedAuto,
            ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          });
        }
      }
      if (!delegationAuto && !grantAuto && !governanceAuto && !trustAuto && !listAuto && !runGrantAuto && !rememberedAuto306) {
      // —— 装配期改写落点（T-84 批七，U-2/U-3）：位于信任咨询之
      // 后、开票之前——改写清单内的 ask 在此直接 deny：不开票
      // 据、不惊动审批面、InterruptHub 无新 pending。清单外的
      // ask（装配后新注册的工具等漏网）照常走下方开票路径，其
      // 票据按 U-7 在运行收尾断言与重启恢复时处置。
      const rewrite = runMode === "unattended" ? assembly?.rewriteFor(name) : undefined;
      if (rewrite) {
        logApproval3("deny", "assembly", rewrite.code, {
          reason: `assembly-time rewrite: verdict "ask" (${rewrite.policyCode}) is rewritten to deny for unattended runs; no approval ticket is opened`,
          ...(effect !== undefined ? { effectKind: effect.kind } : {}),
        });
        return finishSimple("denied", rewrite.code, `Tool call denied (${rewrite.code}): this call requires approval, and approval requests are rewritten to denials for unattended runs at assembly time`);
      }
      if (!this.gate) {
        logApproval3("deny", "none", "approval-unavailable", {
          reason: "approval required but no approver is connected; denied by default (fail-closed)",
        });
        return finishSimple("denied", "approval-unavailable", "Tool call denied (approval-unavailable): this call requires approval but no approver is connected; denied by default (fail-closed)");
      }
      // —— 预审标注（T-84 批八，G-57）：确定开票才算、才落账——为
      // 不开票的调用（改写拒/无通道拒）留标注账只会污染误判率分
      // 母。标注随请求交审批面呈现，对裁决路径零影响：建议通过
      // 而人拒绝照常拒绝，建议拒绝而人批准照常执行。
      let preReviewNote: ApprovalPreReview | undefined;
      if (this.preReview) {
        preReviewNote = this.preReview.review({
          key: { tool: name, source: def.source, effectKind: effect?.kind ?? "other" },
          scope: callScope,
          ...(effect !== undefined ? { effect } : {}),
          toolDef: def,
          taskClassGrantActive: taskClassGrantEligible,
        });
        this.log.append(
          context.sessionId,
          EventTypes.ApprovalPreReview,
          {
            callId,
            tool: name,
            scope: callScope,
            advice: preReviewNote.advice,
            reasons: preReviewNote.reasons,
            basis: preReviewNote.basis,
            summaryDigest,
          },
          context.actor,
        );
      }
      // —— 审批守卫开票（T-84）：绑目标资源当前版本，双时钟自此起算 ——
      const resourceVersion = this.resourceVersionOf?.(name, args);
      if (this.approvalGuard) {
        // 待批钟与审批通道的等待钟同值（批三十三）：按 actor 解析
        // 的覆盖（托管缺省 30 分钟）只喂本票，本地形态 undefined＝守卫缺省。
        const pendingTtlMs = this.approvalPendingTtlFor?.(context.actor);
        this.approvalGuard.open(callId, resourceVersion, {
          sessionId: context.sessionId,
          summaryDigest,
          summaryShown: summary,
          ...(pendingTtlMs !== undefined ? { pendingTtlMs } : {}),
        });
      }
      let decision: ApprovalDecision;
      // loop306 P1-9：真开卡计数（每任务审批次数），与省卡
      // 计数同账——疲劳治理的验收数从这两列读。
      this.fatigue306?.noteCardAsked(fatigueScope306);
      context.onPhase?.("awaiting-approval", callId);
      try {
        decision = await this.gate.decide({
          callId,
          tool: name,
          source: def.source,
          argsDigest: digest,
          args,
          summary,
          summaryDigest,
          ...(effect !== undefined ? { effect } : {}),
          risk,
          sessionId: context.sessionId,
          ...(context.actor ? { actor: context.actor } : {}),
          ...(resourceVersion !== undefined ? { resourceVersion } : {}),
          ...(trustSampled ? { trustSampled: true } : {}),
          ...(runMode !== undefined ? { mode: runMode } : {}),
          ...(preReviewNote !== undefined ? { preReview: preReviewNote } : {}),
        });
      } catch (error) {
        this.approvalGuard?.void(callId);
        logApproval3("deny", "approver", "approver-error", {
          reason: errorMessage(error) /* D187 */,
        });
        return finishSimple("denied", "approver-error", "Tool call denied (approver-error): the approval channel failed; denied by default (fail-closed)");
      }
      if (decision.callId !== callId || decision.argsDigest !== digest) {
        this.approvalGuard?.void(callId);
        logApproval3("deny", "approver", "approval-binding-mismatch", {
          reason: "the approval decision does not bind to this call (callId/argsDigest mismatch)",
        });
        return finishSimple("denied", "approval-binding-mismatch", "Tool call denied (approval-binding-mismatch): the approval decision does not match this call's id or arguments");
      }
      if (decision.decision !== "allow") {
        this.approvalGuard?.void(callId);
        // 到点自解的 deny 与亲手拒绝分账（2026-11-28）：code 记
        // approval-timeout，审计一眼可分；reason 均为人话原文。
        const denyCode = decision.timeoutRejected ? "approval-timeout" : "rejected";
        const finishCode = decision.timeoutRejected
          ? "approval-timeout"
          : "rejected-by-approver";
        logApproval3("deny", "approver", denyCode, {
          ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          ...(trustSampled ? { trustSample: true } : {}),
          ...(decision.reason ? { reason: decision.reason } : {}),
          ...(decision.approver ? { approver: decision.approver } : {}),
        });
        // loop306 P1-9：真人拒绝同族＝撤销记住选择（人改主
        // 意）；超时自解不是人的选择，不撤销。
        if (!decision.timeoutRejected && rememberable306 && family306 !== undefined) {
          this.fatigue306?.clearOnDeny(fatigueScope306, family306);
        }
        // 纠正回流只收真人给出的拒绝理由：超时自解的 reason 是系
        // 统说明、不是审批者的纠正意见，进聚合提议面会冒充人意。
        if (decision.reason !== undefined && !decision.timeoutRejected) {
          logCorrection({
            kind: "reject-with-reason",
            originalArgsDigest: digest,
            reason: decision.reason,
            ...(decision.approver ? { approver: decision.approver } : {}),
          });
        }
        return finishSimple("denied", finishCode, `Tool call denied (${finishCode}): ${decision.reason ?? "the approver rejected this call"}. IMPORTANT: this tool did NOT run and its effect did NOT happen — nothing was saved, stored, sent, or changed by this call. Tell the user plainly that it was not done (for a memory save: it was NOT remembered/saved); never claim it succeeded.` /* loopcont33 */);
      }
      viaApproval = true;
      // —— 双时钟第一钟：批准落定时待批 TTL 已过 → 过期批准永不执行 ——
      if (this.approvalGuard) {
        const approved = this.approvalGuard.approve(callId, {
          ...(decision.approver ? { approver: decision.approver } : {}),
        });
        if (!approved.ok) {
          logApproval3("deny", "guard", approved.code, {
            reason: approved.reason,
            ...(decision.approver ? { approver: decision.approver } : {}),
          });
          return finishSimple("denied", approved.code, `Tool call denied (${approved.code}): ${approved.reason}`);
        }
      }
      if (decision.editedArgs !== undefined) {
        // —— 编辑后批准：改后参数重跑阶段 1（校验）与策略求值 ——
        // 出门护栏二次点（批十）：审批者编辑是参数的第二入口——改后
        // 参数在摘要计算之前再过同一遮盖函数，编辑不许把 PII 带回
        // 出门面；编辑引入的命中并入本调用命中账并以 edited 标记
        // 留痕（非静默，见执行前事件与结局注记）。
        let editedArgs = decision.editedArgs;
        // loopcont26: 编辑是参数第二入口，三道原参数关卡必须对改
        // 后参数重跑——此前只重跑校验+策略：①原非出门、改后变
        // 出门的调用绕过出门清单检查与 PII 遮盖；②改后命中名单
        // Block 的 site 照常执行；③策略重评用了未矫正的
        // def.riskClass（无效分级时与主路径口径分叉）。
        if (!outboundMask && isOutboundCall(def, editedArgs)) {
          const exposure = this.outboundExposureCheck?.({
            tool: name,
            source: def.source,
            ...(def.serverId !== undefined ? { serverId: def.serverId } : {}),
            ...(def.pluginId !== undefined ? { pluginId: def.pluginId } : {}),
          });
          if (exposure) {
            logApproval3("deny", "policy", exposure.code, {
              reason: `approver-edited arguments fail the outbound exposure check: ${exposure.reason}`,
              ...(decision.approver ? { approver: decision.approver } : {}),
            });
            return finishSimple("denied", exposure.code, `Tool call denied (${exposure.code}): the approver's edited arguments fail the outbound exposure check: ${exposure.reason}`);
          }
          const maskedEdited = maskOutboundArgs(editedArgs);
          editedArgs = maskedEdited.args;
          outboundMask = { hits: maskedEdited.hits, fields: maskedEdited.fields, edited: true };
        }
        if (this.approvalList) {
          const editedSite = siteOfCall({ def, args: editedArgs });
          const scopes = [callScope, sessionScope, ...(rootScope !== undefined ? [rootScope] : [])];
          for (const scope of uniqueValues(scopes)) {
            const match = this.approvalList.matchFor({
              tool: name,
              ...(editedSite !== undefined ? { site: editedSite } : {}),
              scope,
            });
            if (match.block) {
              logApproval3("deny", "list", "list-blocked", {
                ruleId: match.block.id,
                matchedScope: scope,
                reason: "approver-edited arguments hit the approval block list",
                ...(decision.approver ? { approver: decision.approver } : {}),
              });
              return finishSimple("denied", "list-blocked", `Tool call denied (list-blocked): the approver's edited arguments hit the approval block list (rule ${match.block.id})`);
            }
          }
        }
        if (outboundMask) {
          const remasked = maskOutboundArgs(editedArgs);
          editedArgs = remasked.args;
          if (remasked.hits.length > 0) {
            outboundMask.edited = true;
            const byType = new Map(outboundMask.hits.map((h) => [h.type, h.count]));
            for (const h of remasked.hits) byType.set(h.type, (byType.get(h.type) ?? 0) + h.count);
            outboundMask.hits = [...byType.entries()].map(([type, count]) => ({ type, count }));
            outboundMask.fields = uniqueValues([...outboundMask.fields, ...remasked.fields]);
          }
        }
        const editedDigest = argsDigest(editedArgs);
        const editedVerdict = validateArgs(def.parameters, editedArgs);
        if (!editedVerdict.ok) {
          logApproval3("deny", "approver", "edited-args-invalid", {
            editedDigest,
            reason: `approver-edited arguments fail validation: ${editedVerdict.issues.join("; ")}`,
            ...(decision.approver ? { approver: decision.approver } : {}),
          });
          return finishSimple("error", "edited-args-invalid", `Tool error (edited-args-invalid): the approver's edited arguments fail validation: ${editedVerdict.issues.join("; ")}`);
        }
        const editedRisk = this.policy.evaluate({
          tool: name,
          source: def.source,
          riskClass: effectiveRiskClass,
          tier: this.tier,
          args: editedArgs,
        });
        if (editedRisk.decision === "deny") {
          logApproval3("deny", "policy", editedRisk.code, {
            editedDigest,
            reason: `approver-edited arguments are denied by policy: ${editedRisk.reason}`,
            ...(decision.approver ? { approver: decision.approver } : {}),
          });
          return finishSimple("denied", editedRisk.code, `Tool call denied (${editedRisk.code}): the approver's edited arguments are denied by policy: ${editedRisk.reason}`);
        }
        logApproval3("allow", "approver", "approved-edited", {
          edited: true,
          editedDigest,
          ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          ...(trustSampled ? { trustSample: true } : {}),
          ...(decision.reason ? { reason: decision.reason } : {}),
          ...(decision.approver ? { approver: decision.approver } : {}),
        });
        logCorrection({
          kind: "edit",
          originalArgsDigest: digest,
          editedArgsDigest: editedDigest,
          // 真实变更字段（与原参数逐键比对）：聚合签名按变更集走，
          // 「每次都改同一个字段」这类模式才聚得出来（§6.2）。
          editedFields: Object.keys(editedArgs).filter(
            (key) => stableStringify(editedArgs?.[key]) !== stableStringify(args?.[key]),
          ),
          ...(decision.reason ? { reason: decision.reason } : {}),
          ...(decision.approver ? { approver: decision.approver } : {}),
        });
        args = editedArgs;
        // 被批准的资源随改后参数重绑：执行前复核对着改后版本比。
        this.approvalGuard?.rebindResourceVersion(callId, this.resourceVersionOf?.(name, args));
        // consent binding 定型：被批准的参数摘要＝改后摘要。
        this.approvalGuard?.bindApproval(callId, {
          approvedArgsDigest: editedDigest,
          scope: name,
          strength: risk.code,
          matchedRules: [risk.code],
        });
      } else {
        // loop306 P1-9：人亲手批准（非 edited、非计划同意代
        // 批）种子同族记忆——同任务后续同类低风险免开卡，
        // 封顶与撤销口径见 approval-fatigue306.ts。
        if (
          rememberable306 &&
          family306 !== undefined &&
          !(decision.approver?.startsWith("plan:") ?? false)
        ) {
          this.fatigue306?.seed(fatigueScope306, family306, name);
        }
        logApproval3("allow", "approver", "approved", {
          ...(effect !== undefined ? { effectKind: effect.kind } : {}),
          ...(trustSampled ? { trustSample: true } : {}),
          ...(decision.reason ? { reason: decision.reason } : {}),
          ...(decision.approver ? { approver: decision.approver } : {}),
        });
        // consent binding 定型：被批准的参数摘要＝原摘要。
        this.approvalGuard?.bindApproval(callId, {
          approvedArgsDigest: digest,
          scope: name,
          strength: risk.code,
          matchedRules: [risk.code],
        });
      }
      }
    } else {
      logApproval3("allow", "policy", risk.code, { reason: risk.reason });
    }

    // —— 执行前最后一闸（T-84）：本调用经审批时，双时钟第二钟＋资源
    // 版本复核在此落定；超窗或审批期资源被改一律拒绝、须重新申请。
    // 批二追加：最终执行参数摘要与被批准摘要比对（approved-args-
    // mismatch）＋Mandate 政策版本重验（approval-policy-changed）
    // 都在 authorizeExecution 内一并落定。
    if (this.approvalGuard && this.approvalGuard.stateOf(callId)?.state === "approved") {
      const verdict = this.approvalGuard.authorizeExecution(
        callId,
        this.resourceVersionOf?.(name, args),
        argsDigest(args),
      );
      if (!verdict.ok) {
        logApproval3("deny", "guard", verdict.code, {
          reason: verdict.reason,
        });
        return finishSimple("denied", verdict.code, `Tool call denied (${verdict.code}): ${verdict.reason}`);
      }
    }

    // —— 动作账本写账先行（T-84 批二，C-17）：非 read 工具执行前落
    // intent，落盘成功才许执行；同 callId 已 done＝恢复路径重入，
    // 直接以「已执行」收尾、绝不二次执行（done 终态拦截）；同
    // callId 另有未终局记录＝状态不明，响亮拒绝等人工对账。——
    const ledger = this.actionLedger;
    const ledgerApplies = ledger !== undefined && effectiveRiskClass !== "read";
    if (ledgerApplies) {
      const prior = ledger.get(callId);
      if (prior?.state === "done" && prior.argsDigest !== argsDigest(args)) {
        return finishSimple("denied", "action-id-collision", `Tool call denied (action-id-collision): action id "${callId}" is already recorded as done with different arguments; refusing to execute under a recycled id`);
      }
      if (prior?.state === "done") {
        resultDetails = {
          actionLedger: { state: "done", note: "already executed before restart; not re-executed" },
        };
        return finishSimple("ok", undefined, `Tool call already executed (action ledger: done${prior.providerRef ? `, provider ref ${prior.providerRef}` : ""}); it was not executed again`);
      }
      if (prior) {
        return finishSimple("denied", "action-already-recorded", `Tool call denied (action-already-recorded): action "${callId}" is already in the ledger with state "${prior.state}"; refusing to execute until it is reconciled`);
      }
      try {
        ledger.beginIntent({
          actionId: callId,
          ...(viaApproval ? { approvalId: callId } : {}),
          sessionId: context.sessionId,
          tool: name,
          source: def.source,
          argsDigest: argsDigest(args),
          supportsProbe: def.supportsStatusProbe ?? false,
        });
        ledger.markExecuting(callId);
      } catch (error) {
        const message = errorMessage(error) /* D187 */;
        return finishSimple("denied", "action-ledger-unavailable", `Tool call denied (action-ledger-unavailable): the action ledger could not record this action before execution (${message}); nothing was executed`);
      }
    }

    // —— 阶段 3：执行（经作业配额或直执）——
    context.onPhase?.("executing", callId);
    try {
      // 出门护栏留痕（批十）：命中在执行直前落 tool/outbound-masked
      // ——语义＝护栏已施加于本次出门尝试，非送达证明；只记类型/
      // 计数/字段路径，永不记原文与遮盖后正文。无命中不发（零噪
      // 音）。结局注记同源（只含类型计数），让模型知道发出内容被
      // 改过、不许静默改义。
      const outboundTotal = outboundMask?.hits.reduce((n, h) => n + h.count, 0) ?? 0;
      const outboundNote =
        outboundMask && outboundTotal > 0
          ? `\n[outbound-guard: masked ${outboundTotal} item(s) before sending — ${outboundMask.hits.map((h) => `${h.type}×${h.count}`).join(", ")}]`
          : "";
      if (outboundMask && outboundTotal > 0) {
        this.log.append(
          context.sessionId,
          EventTypes.ToolOutboundMasked,
          {
            callId,
            tool: name,
            source: def.source,
            hits: outboundMask.hits,
            fields: outboundMask.fields,
            ...(outboundMask.edited ? { edited: true } : {}),
          },
          context.actor,
        );
      }
      const raw = this.jobs
        ? await this.runViaJobs(executor, args, ctx)
        : await executor(args, ctx);
      // loopcont26: 执行器回畸形结果（null/非串 text）此前在
      // raw.details/shaper 处抛 TypeError，账本被 catch 落
      // not-done——但副作用可能已发生。明确以 malformed-result
      // 抛，账本三态落 unknown。
      if (!raw || typeof raw !== "object" || typeof (raw as { text?: unknown }).text !== "string") {
        throw new ToolError(
          "malformed-result",
          "tool executor returned a malformed result (expected an object with string text); the action may already have taken effect",
        );
      }
      if (raw.details !== undefined) resultDetails = raw.details;
      if (raw.contentBlocks !== undefined) {
        // 外部工具（MCP/插件）图片块标 untrusted，与 outcome.untrusted 同源。
        const externalSource = def.source === "mcp" || def.source === "plugin";
        resultContentBlocks = externalSource
          ? raw.contentBlocks.map((block) =>
              block.type === "image-ref" ? { ...block, untrusted: true } : block,
            )
          : raw.contentBlocks;
      }
      if (raw.clientDetails !== undefined) resultClientDetails = raw.clientDetails;
      if (typeof raw.clientSummary === "string" && raw.clientSummary) {
        resultClientSummary = raw.clientSummary;
      }
      if (ledgerApplies) {
        const details = raw.details;
        const providerRef =
          details && typeof details === "object" && typeof (details as { providerRef?: unknown }).providerRef === "string"
            ? (details as { providerRef: string }).providerRef
            : undefined;
        try {
          ledger.markDone(callId, { ...(providerRef !== undefined ? { providerRef } : {}) });
        } catch (error) {
          // 执行已成、账本收尾失败：事实优先——结果照常回，但把
          // 账本故障写进 details 明示（该动作重启后会转 unknown
          // 走探查/人工，不许静默当作已入账）。
          resultDetails = {
            ...(typeof raw.details === "object" && raw.details !== null ? raw.details : {}),
            actionLedgerError: errorMessage(error) /* D187 */,
          };
        }
      }
      if (outboundMask && outboundTotal > 0) {
        resultDetails = {
          ...(typeof resultDetails === "object" && resultDetails !== null ? resultDetails : {}),
          outboundMasked: {
            hits: outboundMask.hits,
            fields: outboundMask.fields,
            ...(outboundMask.edited ? { edited: true } : {}),
          },
        };
      }
      // —— 运行级失败轨迹标记（T-84 批十六，H2-07）：执行载体以
      // 退出码非零/超时/信号/内存超限收尾时，先落 tool/run-error
      // 再走结果入账（finish 在下方）——下游（法官/打转/编辑者）
      // 据轨迹标记与 outcome.runFailure 判失败，不许解析正文页脚。
      // status 不因此改变：非零退出是模型可自纠的正常回执。
      const runFailure = runFailureOf(raw.details);
      if (runFailure) {
        this.log.append(
          context.sessionId,
          EventTypes.ToolRunError,
          { callId, tool: name, ...runFailure },
          context.actor,
        );
      }
      // —— 出参护栏（T-84 批十六，K-20 余项）：执行已成、账本已
      // done（动作事实不因出参裁决回滚）；校验在整形与入历史之
      // 前跑。裁决态分立（RB-01）：reject＝原文换占位且不落整形
      // 原文仓（requestOriginal 无从取回）、details 换护栏记录
      // （RB-02 成对净化：执行器 details 可能载同源数据，与输出
      // 一并处置；重放必需的函数参数保留在历史里，保留范围在
      // withheld 事件里打标明示，不走全删）；护栏抛错＝异常态，
      // 内容按未知态保留（整形照常）、以 error 响亮收尾等真裁决。
      const guardOutcome = await this.runOutputGuardrails({
        def,
        name,
        args,
        output: raw.text,
        callId,
        context,
      });
      if (guardOutcome.kind === "withheld") {
        resultDetails = {
          outputGuardrail: {
            verdict: "rejected",
            guardrail: guardOutcome.guardrail,
            tier: guardOutcome.tier,
            ...(guardOutcome.reason !== undefined ? { reason: guardOutcome.reason } : {}),
            retainedReplayMetadata: ["arguments"],
          },
        };
        // RB-02 成对净化（2026-11-23 补）：用户面载荷与 details 同源
        // 于执行器产出，原文被扣下时一并清空——不许被扣内容的结
        // 构化副本从 clientDetails 漏回用户面。
        resultClientDetails = undefined;
        resultClientSummary = undefined;
        resultContentBlocks = undefined;
        return finish({
          status: "ok",
          tool: name,
          callId,
          code: "output-withheld",
          text: guardOutcome.placeholder + outboundNote,
          outputWithheld: {
            guardrail: guardOutcome.guardrail,
            tier: guardOutcome.tier,
            ...(guardOutcome.reason !== undefined ? { reason: guardOutcome.reason } : {}),
          },
          ...(runFailure ? { runFailure } : {}),
        });
      }
      const isMcp = def.source === "mcp";
      const isPlugin = def.source === "plugin";
      const external = isMcp || isPlugin;
      // —— 输出旁路（W2-15）：整形点把 ingest 上下文交给 shaper，
      // vault 在场且 feed 超限时全文入 vault、正文只剩预览＋引用块；
      // 取回工具自身永不旁路（bypassEligible=false，防 ref 套 ref）。
      // 旁路发生在 wrapUntrusted 之前：预览与直入文本同口径被包裹，
      // 存储文本是包裹前的 feed 版，取回时由取回工具按 meta 再包裹。
      const shaped = this.shaper.shape(raw.text, {
        filterable: effectiveRiskClass === "exec",
        bypassEligible: name !== "output_search" && name !== "output_read",
        ingest: {
          sessionId: context.sessionId,
          callId,
          tool: name,
          ...(context.actor?.botId ? { botId: context.actor.botId } : {}),
          ...(external ? { untrusted: true } : {}),
          ...(def.serverId ?? def.pluginId
            ? { sourceLabel: def.serverId ?? def.pluginId }
            : {}),
        },
      });
      if (shaped.bypassRef && shaped.bypass) {
        /* loopcont47 P0: deferred to finish() (see pendingBypass47). */
        pendingBypass47 = { ref: shaped.bypassRef, ...shaped.bypass };
      }
      const shapedText = external
        ? wrapUntrusted(def.serverId ?? def.pluginId ?? "unknown", shaped.text)
        : shaped.text;
      if (guardOutcome.kind === "error") {
        // 护栏异常态：内容按未知态保留给模型，但用户面载荷不随行
        // （裁决未立，不把未过审的结构化产出下发客户端）。
        resultClientDetails = undefined;
        resultClientSummary = undefined;
        resultContentBlocks = undefined;
        return finish({
          status: "error",
          tool: name,
          callId,
          code: "output-guardrail-error",
          text: shapedText,
          ...(external ? { untrusted: true } : {}),
          truncated: shaped.truncated,
          filtered: shaped.filtered,
          ...(shaped.originalRef ? { originalRef: shaped.originalRef } : {}),
          ...(shaped.bypassRef ? { bypassRef: shaped.bypassRef } : {}),
          ...(runFailure ? { runFailure } : {}),
        });
      }
      return finish({
        status: "ok",
        tool: name,
        callId,
        text: shapedText + outboundNote,
        ...(external ? { untrusted: true } : {}),
        truncated: shaped.truncated,
        filtered: shaped.filtered,
        ...(shaped.originalRef ? { originalRef: shaped.originalRef } : {}),
        ...(shaped.bypassRef ? { bypassRef: shaped.bypassRef } : {}),
        ...(runFailure ? { runFailure } : {}),
      });
    } catch (error) {
      const code = error instanceof ToolError ? error.code : "execution-failed";
      const message = errorMessage(error) /* D187 */;
      if (ledgerApplies) {
        // 三态收尾（C-10）：执行器明确失败＝not-done；超时/断连类
        // 「可能已成功」的失败＝unknown（只许探查或人工，账本层
        // 没有自动重试的路径）。账本收尾再失败不许盖住原始错误。
        try {
          if (UNKNOWN_FAILURE_CODES.has(code)) {
            ledger.markUnknown(callId, { reason: `executor-failed-ambiguously:${code}`, detail: { message } });
          } else {
            ledger.markNotDone(callId, { code, detail: { message } });
          }
        } catch {
          // 原始执行错误优先呈现；账本状态由重启对账兜底（executing→unknown）。
        }
      }
      return finishSimple("error", code, `Tool error (${code}): ${message}`);
    }
  }

  /**
   * 出参护栏求值（T-84 批十六，K-20 余项）：绑定顺序＝schema 级
   * （def.outputSchema 自动挂）→ 解析器给出的工具级/服务器级。
   * 逐个跑、首个 reject 即终局（后续护栏不再跑——裁决已立）；任一
   * 护栏抛错（含解析器抛错）即异常态终局。两态各自入账
   * （tool/output-withheld / tool/output-guardrail-error），审计
   * 靠事件类型分态、不靠读 reason 猜（RB-01）。
   */
  private async runOutputGuardrails(input: {
    def: ToolDef;
    name: string;
    args: Record<string, unknown>;
    output: string;
    callId: string;
    context: { sessionId: string; actor?: ToolCallContext["actor"] };
  }): Promise<
    | { kind: "allow" }
    | { kind: "withheld"; guardrail: string; tier: string; reason?: string; placeholder: string }
    | { kind: "error"; guardrail: string; tier: string; error: string }
  > {
    const bindings: OutputGuardrailBinding[] = [];
    if (input.def.outputSchema !== undefined) {
      bindings.push({
        guardrail: jsonSchemaOutputGuardrail(input.def.outputSchema),
        tier: "schema",
      });
    }
    let resolved: readonly OutputGuardrailBinding[] = [];
    if (this.outputGuardrailsFor) {
      try {
        resolved = this.outputGuardrailsFor({
          tool: input.name,
          source: input.def.source,
          ...(input.def.serverId !== undefined ? { serverId: input.def.serverId } : {}),
          ...(input.def.pluginId !== undefined ? { pluginId: input.def.pluginId } : {}),
        });
      } catch (error) {
        const message = errorMessage(error) /* D187 */;
        this.log.append(
          input.context.sessionId,
          EventTypes.ToolOutputGuardrailError,
          {
            callId: input.callId,
            tool: input.name,
            guardrail: "(resolver)",
            tier: "tool",
            verdictState: "unknown",
            error: `output guardrail resolver failed: ${message}`,
          },
          input.context.actor,
        );
        return { kind: "error", guardrail: "(resolver)", tier: "tool", error: message };
      }
    }
    bindings.push(...resolved);
    for (const binding of bindings) {
      let verdict;
      try {
        verdict = await binding.guardrail.check({
          tool: input.name,
          args: input.args,
          output: input.output,
        });
      } catch (error) {
        const message = errorMessage(error) /* D187 */;
        this.log.append(
          input.context.sessionId,
          EventTypes.ToolOutputGuardrailError,
          {
            callId: input.callId,
            tool: input.name,
            guardrail: binding.guardrail.name,
            tier: binding.tier,
            verdictState: "unknown",
            error: message,
          },
          input.context.actor,
        );
        return { kind: "error", guardrail: binding.guardrail.name, tier: binding.tier, error: message };
      }
      if (verdict.behavior === "reject") {
        const placeholder = formatWithheldMessage(this.withheldMessage, {
          defaultMessage: DEFAULT_WITHHELD_MESSAGE,
          guardrailName: binding.guardrail.name,
          tool: input.name,
          callId: input.callId,
        });
        this.log.append(
          input.context.sessionId,
          EventTypes.ToolOutputWithheld,
          {
            callId: input.callId,
            tool: input.name,
            guardrail: binding.guardrail.name,
            tier: binding.tier,
            verdictState: "rejected",
            ...(verdict.reason !== undefined ? { reason: verdict.reason } : {}),
            // RB-02 成对净化打标：输出已换占位、执行器 details 已
            // 换护栏记录；重放必需的函数参数保留在历史中，保留
            // 范围在此明示——不许只凭输出已换占位宣称净化完成。
            retainedReplayMetadata: ["arguments"],
            placeholder,
          },
          input.context.actor,
        );
        return {
          kind: "withheld",
          guardrail: binding.guardrail.name,
          tier: binding.tier,
          ...(verdict.reason !== undefined ? { reason: verdict.reason } : {}),
          placeholder,
        };
      }
    }
    return { kind: "allow" };
  }

  private async runViaJobs(
    executor: (args: Record<string, unknown>, ctx: ToolCallContext) => Promise<ToolExecutionRaw>,
    args: Record<string, unknown>,
    ctx: ToolCallContext,
  ): Promise<ToolExecutionRaw> {
    const owner = ctx.actor?.botId ?? ctx.sessionId;
    const handle = this.jobs!.submit({
      owner,
      run: () => executor(args, ctx),
      meta: { tool: ctx.callId },
    });
    const record = await handle.completion;
    if (record.state === "done") return record.result as ToolExecutionRaw;
    if (record.state === "cancelled") throw new ToolError("job-cancelled", "tool execution job was cancelled");
    throw record.error instanceof Error
      ? record.error
      : new ToolError("execution-failed", "tool execution job failed");
  }
}
