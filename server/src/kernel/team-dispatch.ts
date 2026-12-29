// 多 bot 协作编排（SA 迁移批二，M-23）：SA collab.js 的框架移植
// ——@点名解析、主管路由、防环熔断三个纯逻辑件，加上经框架既有
// DispatchExecutor 形状（kernel/loop/types）的委派桥。SA 的执行
// 细节（群聊轮次落 DB）不迁：框架里一次委派＝一张 DispatchOrder
// 交给装配侧的执行口（本地子轮或将来的 A2A 适配器），结果以
// DispatchResult 回到主管——形状与 A2A Task 对齐，不分叉。
// 防环口径（SA R-04 定版）：一条人类消息最多扇出 8 个 bot 轮、
// bot 连锁最多 3、同一 bot 连讲 2 次熔断、ABAB 交替两轮熔断；
// 熔断时停轮并由系统轮说明——bot 永不互相说进无界循环。

import { randomUUID } from "node:crypto";
import {
  CHAIN_LIMITS,
  DELEGATION_SYNC_WAIT_MS,
  normalizeTaskForLoopKey,
  type ChainLimits,
} from "./chain-limits.js";
import type {
  AgentCapabilityDescriptor,
  DispatchExecutor,
  DispatchFrame,
  DispatchOrder,
  DispatchResult,
  DispatchTaskExecutor,
  DispatchTaskHandle,
  DispatchTaskStatus,
  RunMode,
} from "./loop/types.js";
import {
  DEFAULT_DEDUCTION_BUDGET,
  deductionRoleBrief,
  deductionRoleSide,
  isDeductionRole,
  type DeductionBudget,
  type DeductionRole,
} from "./loop/deduction.js";
import { oneLineText as oneLine } from "../runtime/one-line-text.js"; /* D136 */
import { arrayOrEmpty, errorMessage, isPositiveFinite } from "../runtime/value-checks.js"; /* D185 D186 D190 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { clampZeroCap } from "../runtime/clamp-zero-cap.js"; /* D194 */
import { hasOwn } from "../runtime/has-own.js"; /* D201 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D245 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */

// loop100: shared hygiene helpers. foldKey folds fullwidth/compat forms and
// strips zero-width/bidi controls so name matching cannot be evaded (or
// spoofed) by look-alike spellings; oneLine keeps roster/error echoes from
// forging extra lines in refusal/result framing; trimMap bounds the
// dispatcher's process-lifetime tables (oldest evicted first).
const foldKey = (s: string): string =>
  trimLowerCase(s.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ""));
const MAP_MAX = 4096;
function trimMap<K, V>(map: Map<K, V>, max: number = MAP_MAX): void {
  while (map.size > max) map.delete(map.keys().next().value as K);
}
/** NaN / wrong-typed / below-min limits fall back instead of silently disabling a gate. */
function saneLimit(value: unknown, fallback: number, min = 0): number {
  return typeof value === "number" && !numberIsNaN(value) && value >= min ? value : fallback;
}

export const GROUP_MIN_BOTS = 2;
export const GROUP_MAX_BOTS = 6;
export const GROUP_MAX_AUTO_TURNS = 8;
export const GROUP_MAX_BOT_CHAIN = 3;
export const GROUP_SAME_SPEAKER_LIMIT = 2;

export interface MentionRosterEntry {
  botId: string;
  name: string;
}

/**
 * @点名解析：按名册名字找 @Name（不分大小写，名字可带空格）；
 * 长名优先（"@Code Reviewer" 胜过 "@Code"），按出现顺序返回
 * 去重后的 botId 列表。
 */
export function parseMentions(text: string, bots: readonly MentionRosterEntry[]): string[] {
  // loop100: fold fullwidth/zero-width forms before matching; require a
  // mention boundary — an ASCII word character (or email punctuation)
  // immediately before "@" means this is an address/word, not a mention,
  // and an ASCII name immediately followed by more ASCII word characters
  // is a longer different name ("@AliceSmith" is not "@Alice"). CJK names
  // keep matching when a CJK verb follows directly ("@小明查天气").
  const lower = foldKey(String(text || "").slice(0, 200_000));
  const found: { botId: string; at: number; nameLen: number }[] = [];
  const sorted = [...(arrayOrEmpty(bots) /* D186 */)]
    .filter(
      (b) =>
        b &&
        typeof b.botId === "string" &&
        b.botId.length > 0 &&
        typeof b.name === "string" &&
        foldKey(b.name).length > 0 &&
        b.name.length <= 128,
    )
    .slice(0, 1024)
    .sort((a, b) => foldKey(b.name).length - foldKey(a.name).length);
  const claimed: { start: number; end: number }[] = [];
  for (const b of sorted) {
    const name = foldKey(b.name);
    const needle = "@" + name;
    let idx = lower.indexOf(needle);
    while (idx >= 0) {
      const end = idx + needle.length;
      const before = idx > 0 ? lower[idx - 1]! : "";
      const after = end < lower.length ? lower[end]! : "";
      const badBefore = /[a-z0-9._%+\-]/.test(before);
      const lastNameChar = name[name.length - 1]!;
      const badAfter = /[a-z0-9_]/.test(lastNameChar) && /[a-z0-9_]/.test(after);
      const overlaps = claimed.some((c) => idx < c.end && end > c.start);
      if (!badBefore && !badAfter && !overlaps) {
        found.push({ botId: b.botId, at: idx, nameLen: name.length });
        claimed.push({ start: idx, end });
        break;
      }
      idx = lower.indexOf(needle, idx + 1);
    }
  }
  return found
    .sort((a, b) => a.at - b.at)
    .map((m) => m.botId)
    .filter((id, i, arr) => arr.indexOf(id) === i);
}

export interface DirectorRosterEntry extends MentionRosterEntry {
  persona?: string;
  model?: string;
}

export interface DirectorDecision {
  botId: string;
  score: number;
  reason: "relevance" | "lead_default" | "rotation";
}

/**
 * 主管路由（无人被点名时选下一位发言者，SA directorRoute 同口径）：
 * 相关性打分（消息词与 名字+人设+模型 的包含命中）→ lead 平局
 * 优先 → 上一位发言者减半 → 全零分时轮转到没讲过的成员。
 * 确定性：同输入同输出，运行记录可解释。
 */
export function directorRoute(input: {
  text?: string;
  bots: readonly DirectorRosterEntry[];
  leadBotId?: string;
  lastSpeakerId?: string;
}): DirectorDecision | null {
  // loop100: malformed roster entries are skipped, scan sizes bounded.
  const members = (Array.isArray(input.bots) ? input.bots : [])
    .filter((b) => b && typeof b.botId === "string" && b.botId && typeof b.name === "string")
    .slice(0, 64);
  if (!members.length) return null;
  const leadBotId = input.leadBotId ?? "";
  const lastSpeakerId = input.lastSpeakerId ?? "";
  const words = new Set(
    String(input.text || "").slice(0, 20_000)
      .toLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fff]+/i)
      .filter((w) => w.length >= 2),
  );
  let best: DirectorDecision | null = null;
  for (const b of members) {
    const hay = `${b.name || ""} ${String(b.persona || "").slice(0, 500)} ${String(b.model || "").slice(0, 200)}`.toLowerCase();
    let score = 0;
    for (const w of words) if (hay.includes(w)) score += 1;
    if (b.botId === leadBotId) score += 0.5;
    if (b.botId === lastSpeakerId && members.length > 1) score *= 0.5;
    if (!best || score > best.score) {
      best = {
        botId: b.botId,
        score,
        reason: score > 0.5 ? "relevance" : leadBotId === b.botId ? "lead_default" : "rotation",
      };
    }
  }
  if (best && best.score > 0) return best;
  const rotational = members.find((b) => b.botId !== lastSpeakerId) || (members[0] as DirectorRosterEntry);
  return {
    botId: rotational.botId,
    score: 0,
    reason: leadBotId === rotational.botId ? "lead_default" : "rotation",
  };
}

export type CircuitBreakReason = "turn_cap" | "same_speaker" | "bot_chain" | "alternation";

/**
 * 防环熔断：给定本轮已发言序列与候选发言者，返回熔断原因或
 * null（可发言）。botTriggered 标记尾部连锁是否全为 bot 触发。
 */
export function circuitBreak(
  speakers: readonly string[],
  candidateId: string,
  options: { botTriggeredTail?: number } = {},
): CircuitBreakReason | null {
  const list = arrayOrEmpty(speakers) /* D186 */;
  if (list.length >= GROUP_MAX_AUTO_TURNS) return "turn_cap";
  if (candidateId) {
    let tail = 0;
    for (let i = list.length - 1; i >= 0 && list[i] === candidateId; i--) tail++;
    if (tail >= GROUP_SAME_SPEAKER_LIMIT) return "same_speaker";
    // ABAB 交替：最近 4 个是 X Y X Y 且候选是 X → 再讲即第二轮交替。
    const n = list.length;
    if (n >= 4) {
      const [a, b, c, d] = [list[n - 4], list[n - 3], list[n - 2], list[n - 1]];
      if (a === c && b === d && a !== b && candidateId === a) return "alternation";
    }
  }
  // loop100: a NaN / wrong-typed tail must fail closed, not disable the breaker.
  const tailCount = options.botTriggeredTail ?? 0;
  if (!(typeof tailCount === "number" && tailCount <= GROUP_MAX_BOT_CHAIN)) return "bot_chain";
  return null;
}

/* ---------------- handoff whitelist (K-21) ---------------- */

/**
 * 交接声明表（T-84 批十六，K-21）：bot 在定义处声明可交接对象
 * （canHandoffTo），交接执行点查表——三件套取自 LlamaIndex
 * AgentWorkflow 的一手形态（声明表＋handoff 函数内校验＋软失败
 * 回串让模型自纠；源码核实结论见批十六报告：multi_agent_workflow.py
 * 的 handoff() 与 _get_handoff_tool()）。
 *
 * ⚠️ 缺省反转（红线，与上游相反，施工与文档都须明示）：上游
 * can_handoff_to 不设（None）＝不限制、可向任何在册 agent 交接；
 * 我方**不设声明＝不可交接**——声明表里没有该 bot 的条目、条目
 * 为空、或发起方身份不明（fromBotId 缺失），一律拒绝。照抄上游
 * 缺省等于把口子放开，不许。
 */
export type HandoffDeclarations =
  | Readonly<Record<string, readonly string[]>>
  | ((fromBotId: string) => readonly string[] | undefined);

export type HandoffVerdict =
  | { ok: true }
  | { ok: false; error: string; validTargets: readonly string[] };

/** 查表求值（纯函数）：声明内放行；其余一律软失败回串（含合法名单，模型可自纠重选）。 */
export function checkHandoff(
  declarations: HandoffDeclarations,
  fromBotId: string,
  toBotId: string,
): HandoffVerdict {
  // loop100: only an own-property array of strings counts as a declaration.
  // Inherited members ("__proto__"/"constructor"/"toString" as a bot id)
  // used to throw on .includes; a string declaration used to pass by
  // substring ("alice,bob".includes("ali")). Both now default-deny.
  const declared =
    typeof declarations === "function"
      ? declarations(fromBotId)
      : declarations && hasOwn(declarations, fromBotId)
        ? declarations[fromBotId]
        : undefined;
  const validTargets: readonly string[] = Array.isArray(declared)
    ? declared.filter((t): t is string => typeof t === "string")
    : [];
  if (validTargets.includes(toBotId)) return { ok: true };
  if (validTargets.length === 0) {
    return {
      ok: false,
      validTargets,
      error:
        `Agent ${oneLine(toBotId, 120)} cannot be handed off to from ${oneLine(fromBotId, 120)}: ${oneLine(fromBotId, 120)} has no declared ` +
        `handoff targets (default-deny: no canHandoffTo declaration means no handoffs are allowed).`,
    };
  }
  return {
    ok: false,
    validTargets,
    error:
      `Agent ${oneLine(toBotId, 120)} is not a valid handoff target for ${oneLine(fromBotId, 120)}. ` +
      `Please select a valid agent to hand off to. Valid agents: ${validTargets.map((t) => oneLine(t, 120)).join(", ")}`,
  };
}

/* ---------------- delegation bridge ---------------- */

/**
 * 可委派目标清单条目（出站真机修复批）：装配侧按调用者枚举其
 * 有权委派的全部目标——内部 bot（id＋名）与外部 agent（ref＋
 * 登记名）同表。用途有二：①按名字派活时的解析源（模型/用户
 * 给的是名字，不是 id）；②受理拒绝回串里的自纠清单（与 K-21
 * 交接软失败同模式：回串带合法名单，模型可改名/改 ref 重派）。
 */
export interface DelegationTargetInfo {
  /** 委派目标 id：内部 bot id 或外部 agent ref（ext_…）。 */
  targetId: string;
  /** 展示名（用户在设置页/名册里看到、会告诉模型的名字）。 */
  name: string;
  /**
   * 解析别名：外部条目的卡面名与登记名不同时，卡面名也可作
   * 解析键（模型可能按卡面名呼叫）。呈现清单时不单列。
   */
  alias?: string;
  /** 一句话说明（清单行描述，来源为 bot 人设/卡面描述首行）。 */
  description?: string;
}

/**
 * 链跳记录（互派一期 M3）：一条链里每一跳委派的账面——受理时
 * 由 prepareOrder 建立（status=running），终局经 accountResult
 * 落 status/usage/model。站点经 chainUsageOf 按根会话拉全链逐
 * 跳结算（runRef=orderId 幂等）；归属标注（attributionOf）也出
 * 此表。只记账面元数据：任务摘要截断存，凭据永不入此表。
 */
export interface ChainHopRecord {
  orderId: string;
  /** 执行口的任务句柄（提交后回填；同步 ask 旧路无句柄）。 */
  taskId?: string;
  chainId: string;
  /** 发起会话 id（根会话或父子 run 的 orderId 会话）。 */
  parentSessionId?: string;
  /** 发起方 bot id（工具面可确定时才有）。 */
  fromBotId?: string;
  targetBotId: string;
  /**
   * 发起门档位（T-166 一期）：受理时由工具面按 delegation-gate
   * 判定落账——1＝主人明令直派（orderQuote 为原话引用）、2＝自
   * 发动议（缺省、过了派活卡或治理轨放行）、3＝常设授权。审计
   * 与事后对账据此看清「这一跳为什么没弹卡」，不许事后反推。
   */
  initiation?: { tier: 1 | 2 | 3; orderQuote?: string };
  /** 推演角色（T-234 D5）：本跳分工；独立性闸与结算对账据此。 */
  deductionRole?: DeductionRole;
  /** 任务摘要（截断 200 字，卡面归属块与账面共用一处截断）。 */
  task: string;
  status: "running" | "completed" | "failed" | "rejected" | "canceled";
  usage?: { costUsd?: number; tokens?: number; model?: string };
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

/** 链归属标注（互派一期 M2）：子 run 会话 → 这张卡是谁派给谁、
 * 为哪条任务、第几跳。协议层中断面据此给子 run 的审批卡附归
 * 属块——由管线按委派记录组装，不许靠模型转述。 */
export interface DelegationAttribution {
  /** 发起方 bot id（未知时缺省，呈现面只写执行方）。 */
  fromBotId?: string;
  targetBotId: string;
  /** 任务摘要（与 ChainHopRecord 同一截断）。 */
  task: string;
  /** 本子 run 在链上的跳深（根＝1，本会话＝depth+1）。 */
  hop: number;
  chainId: string;
  /** 根会话的链标签（如 BW 群链由站点在根 run 受理时标注）。 */
  chainLabel?: string;
  /** 档一明令的原话引用（根是主人明令时附，供卡面归属块呈现）。 */
  orderQuote?: string;
}

/** 清单呈现上限：超出截断并注明总数——清单是回串的一部分，不许无界膨胀。 */
export const DELEGABLE_TARGETS_LIST_CAP = 20;

/** 清单的统一呈现形（受理回串与测试共用一处，不许各面各拼）。 */
export function formatDelegableTargets(
  targets: readonly DelegationTargetInfo[],
  cap: number = DELEGABLE_TARGETS_LIST_CAP,
): string {
  // loop100: NaN/negative caps and newline-bearing roster fields must not
  // forge extra "entries" in the refusal list the model self-corrects from.
  const list = arrayOrEmpty(targets) /* D186 */;
  if (list.length === 0) return "(none)";
  const safeCap = clampZeroCap(100, Math.floor(saneLimit(cap, DELEGABLE_TARGETS_LIST_CAP)));
  const shown = list.slice(0, safeCap).map((entry) => {
    const desc = entry?.description ? ` — ${oneLine(entry.description, 160)}` : "";
    return `${oneLine(entry?.name, 80)} (${oneLine(entry?.targetId, 120)})${desc}`;
  });
  const rest = list.length - shown.length;
  return shown.join("; ") + (rest > 0 ? `; …and ${rest} more (${list.length} total)` : "");
}

/**
 * 外部委派句柄登记（出站真机修复批）：远端 task id → 委派单/
 * 目标/发起主体的映射。1.8.20 的已知边界是此映射只活在进程
 * 内 Map——进程重启后 delegation_result 查不到在飞的外部任
 * 务。本缝由装配侧以 protocol.db 落盘实现（store.ts），重启
 * 后 delegationStatus 按登记重建执行口续查。只存元数据（远
 * 端 task id 是对方系统里的任务号、目标 ref、发起主体），
 * 凭据与任务正文永不入此表（与 protocol.db 总则一致）。
 */
export interface ExternalDelegationHandle {
  taskId: string;
  orderId: string;
  targetBotId: string;
  /** 发起主体（恢复执行口时按归属判可见性；本地形态可缺省）。 */
  userId?: string;
  createdAt: number;
}

export interface ExternalDelegationHandleStore {
  putExternalDelegationHandle(handle: ExternalDelegationHandle): void;
  getExternalDelegationHandle(taskId: string): ExternalDelegationHandle | undefined;
}

/**
 * 远端状态轮询的传输错误容忍（出站真机修复批）：单次 getStatus
 * 传输失败（对端重启/网络抖动/本方桥接面闪断）不等于对端不可
 * 达——连续失败达到此数才判 unreachable。轮询间隔 1s，故判死
 * 约需 3 秒持续失败；真掉线的端点每轮皆败，判死不迟。
 */
export const REMOTE_POLL_ERROR_TOLERANCE = 3;

export interface TeamDispatcherOptions {
  executor: DispatchExecutor;
  /**
   * 能力发现面：名册→描述符（装配侧接 BotRegistry）。第二参为
   * 发起委派的 userId（注册表接线批）：外部条目带归属时，装配侧
   * 据此判可见性——受理点是唯一判定点，工具层不另判。
   */
  describe: (botId: string, userId?: string) => AgentCapabilityDescriptor | undefined;
  /**
   * 交接声明表（K-21）：注入则每次委派在提交前查表——目标不在
   * 发起方声明内（或发起方无声明/身份不明）即软失败拒绝、不产
   * 分派单。未注入＝本桥不设交接门（既有装配行为不变）；注入后
   * 缺省严格按缺省反转口径（无声明＝不可交接），见 checkHandoff。
   */
  handoffs?: HandoffDeclarations;
  /** 交接被拒的审计回调（装配侧入账用）；拒绝本身不依赖它。 */
  onHandoffRejected?: (info: {
    fromBotId?: string;
    targetBotId: string;
    error: string;
  }) => void;
  /**
   * 发起会话的运行模式解析（T-84 批七，U-1 继承）：装配侧接
   * AssemblyService.modeForSession——子运行原样继承发起运行的
   * mode 并写入分派单，不得升级；解析不到（发起方无装配记录）
   * 时不写 mode，子运行按自身来源映射。
   */
  modeOfSession?: (sessionId: string) => RunMode | undefined;
  /**
   * 任务树血缘 provider（单一实例，与管线/faces 同一对象）：注入则
   * 分派登记时在子 run 启动之前同步落盘 lineage 事件（先写后派），
   * 登记被拒（userId 不同源等）即不派发。未注入时仅进程内谱系。
   */
  lineageProvider?: {
    register(input: {
      orderId: string;
      parentSessionId: string;
      userId?: string;
    }): { rootSessionId: string };
    rootScopeOf(sessionId: string): string | undefined;
  };
  /**
   * 链闸阈值（AGT-2D）：缺省 CHAIN_LIMITS（设计 §十五定版数）。
   * 深度/环/预算三闸在本桥受理点判定——与 ext 侧闸同语义，双方
   * 再取 min（ext 的 maxDepth 转发在站点受理点已取过 min，本桥
   * 只管框架内部这道）。
   */
  limits?: ChainLimits;
  /** 链闸拒绝的审计回调（装配侧入账用）；拒绝本身不依赖它。 */
  onChainRejected?: (info: {
    gate: "depth" | "loop" | "budget" | "redispatch";
    targetBotId: string;
    rootScope: string;
    detail: string;
  }) => void;
  /**
   * 链预算喂入顶（互派一期 M4，设计稿 §2.6）：按根会话 id 解析
   * 本链的生效预算顶（美元）——装配侧按根上下文定档（站点在根
   * run 受理时把积分档换算后随 run 上下文登记：BW 群根＝群设
   * 置、1:1 等＝账号「互派链预算」设置）。注入且对该根回数值
   * 时，预算闸以喂入顶为准（首跳解析后按链缓存，整链一本账）；
   * 回 undefined（无人喂入：自托管/本地形态）时退回
   * limits.chainBudgetUsd 兜底。两处不再并行封顶打架。
   */
  chainBudgetCapUsdOf?: (rootSessionId: string) => number | undefined;
  /**
   * 异步执行口（AGT-2D）：注入则 delegateTask 可用——提交即得
   * 任务句柄、终局经 completion 承诺回填。与 executor（同步口）
   * 应是同一运行时的两面（装配侧口径），句柄与同步结果同源。
   */
  taskExecutor?: DispatchTaskExecutor;
  /**
   * 外部执行口解析（A2A 出站协作批）：目标是已登记的外部 agent
   * 时回其 A2A 客户端执行口，其余回 undefined（走本地口）。外部
   * 跳与内部跳共用 prepareOrder 受理段——名册/交接门/链三闸/
   * 链打标/谱系登记一字不差地同样生效，闸只许同等或更严；执行
   * 口的选择是受理之后的事，不许反过来绕开受理段。
   */
  externalExecutorFor?: (targetBotId: string, userId?: string) => DispatchTaskExecutor | undefined;
  /**
   * 可委派目标清单面（出站真机修复批）：按发起主体枚举其有权
   * 委派的目标（内部＋外部，含名字）。注入则 target 解析同时
   * 认 id/ref 与名字（精确、大小写不敏感），受理拒绝回串附本
   * 清单供模型自纠；未注入＝保持 1.8.21 行为（只认 id/ref、
   * 拒绝回串逐字不变）。清单的权限口径必须与 describe 一致
   * （同一条目不许一面在册、一面不在清单）。
   *
   * 互派一期 M5：第二参为发起会话 id——装配侧据此取根 run 的
   * 账号名册快照作内部段（快照在场以快照为准），外部段仍按
   * userId 走注册表。旧实现只收一参不受影响。
   */
  roster?: (userId?: string, sessionId?: string) => DelegationTargetInfo[];
  /**
   * 外部委派句柄登记面（出站真机修复批）：注入则每次外部提
   * 交成功即落一条句柄登记，delegationStatus 在进程内路由表
   * 未命中时按登记重建执行口续查（跨重启可取回）。未注入＝
   * 1.8.20 行为（句柄仅进程内可查）。
   */
  externalHandleStore?: ExternalDelegationHandleStore;
  /**
   * 发起会话的推演预算解析（T-234 D5）：装配侧按根 run 登记回
   * 父档位参数——受理段据此做推演角色并行闸（parallelism 封顶
   * 同时在飞的推演角色跳），并把预算随单下发子 run（继承不升
   * 档）。解析不到（本地/自托管无登记）＝不设并行闸、子 run 走
   * 自托管 Pro 缺省，与 modeOfSession 同纪律。
   */
  deductionBudgetOfSession?: (sessionId: string) => DeductionBudget | undefined;
}

/* D57: 三入口（prepareOrder/askTeammate/delegateTask）input 形状
   原逐字三副本（14 字段同序同型），收口为单一内部 interface——
   纯类型，运行时与 dist js 逐字不变，调用点与导出面零改
   （本类型不导出，declaration emit 关闭）。 */
interface TeamDispatchInput {
  targetBotId: string;
  task: string;
  inputRefs?: string[];
  acceptance?: string[];
  budget?: DispatchOrder["budget"];
  timeoutMs?: number;
  /** 发起会话 id（装配接线）：记入谱系，供子会话深度回溯。 */
  sessionId?: string;
  /** 发起方 bot id（K-21 查表键）：交接门启用时必须可确定。 */
  fromBotId?: string;
  /** 发起用户 id（血缘同源校验）：与父/root 已知 userId 不一致即拒绝登记、不派发。 */
  userId?: string;
  /** ask 式委派（待框架清单 #1）：置 "none" 则被派 run 工具集构造性为空。 */
  toolAccess?: "none";
  /** 子代理预设白名单（loopcont43）：原样落单，执行侧强制；外部目标无法强制，见受理拒绝。 */
  toolAllowlist?: string[];
  /** 随单递帧（C-X01）：已过 validateDispatchFrames 的图片帧，原样落单。 */
  frames?: DispatchFrame[];
  /** 发起门档位（T-166）：工具面判定后随单落账（见 ChainHopRecord.initiation）。 */
  initiation?: { tier: 1 | 2 | 3; orderQuote?: string };
  /** 推演角色（T-234 D5）：随单落账，独立性/并行闸在受理段判。 */
  deductionRole?: DeductionRole;
}

/**
 * 团队委派桥：把「问队友」收敛成 DispatchOrder 的构造与提交。
 * 目标必须在能力发现面里存在（未知目标响亮拒绝，不静默丢弃）；
 * 预算/超时由调用方透传，与主循环硬顶同口径。
 */
export class TeamDispatcher {
  private readonly executor: DispatchExecutor;
  private readonly describe: TeamDispatcherOptions["describe"];
  private readonly handoffs: TeamDispatcherOptions["handoffs"];
  private readonly onHandoffRejected: TeamDispatcherOptions["onHandoffRejected"];
  private readonly modeOfSession: TeamDispatcherOptions["modeOfSession"];
  private readonly lineageProvider: TeamDispatcherOptions["lineageProvider"];
  /**
   * 委派谱系（T-84 批二 E-03 装配接线）：orderId → 发起会话 id。
   * 子 run 以 orderId 为会话 id 运行时（装配侧口径），沿此表回溯
   * 即得委派深度——深度上限的判定数据只出此表，不靠命名猜测。
   */
  private readonly lineage = new Map<string, string>();
  private readonly limits: ChainLimits;
  private readonly onChainRejected: TeamDispatcherOptions["onChainRejected"];
  private readonly taskExecutor: TeamDispatcherOptions["taskExecutor"];
  private readonly externalExecutorFor: TeamDispatcherOptions["externalExecutorFor"];
  private readonly roster: TeamDispatcherOptions["roster"];
  private readonly externalHandleStore: TeamDispatcherOptions["externalHandleStore"];
  private readonly chainBudgetCapUsdOf: TeamDispatcherOptions["chainBudgetCapUsdOf"];
  private readonly deductionBudgetOfSession: TeamDispatcherOptions["deductionBudgetOfSession"];
  /** 外部任务句柄 → 其执行口＋发起主体（delegationStatus 按句柄回查
   * 的路由表；loop100 起带归属，跨主体查询不走此快路）。 */
  private readonly externalTasks = new Map<
    string,
    { executor: DispatchTaskExecutor; userId?: string }
  >();
  /** 任务句柄 → 发起主体（内部句柄同判归属；键在场才算已知）。 */
  private readonly taskOwners = new Map<string, string | undefined>();
  /** 任务句柄 → 分派单 id（结果 orderId 归一/回账对表）。 */
  private readonly taskOrders = new Map<string, string>();
  /** 链 id 铸造表：根作用域 → chainId（首跳铸造、整链复用）。 */
  private readonly chainIds = new Map<string, string>();
  /** 环闸计数：（根|目标|归一任务）→ 已受理次数。 */
  private readonly loopCounts = new Map<string, number>();
  /** 预算闸累计：根作用域 → 已收结果的 costUsd 之和。 */
  private readonly chainSpendUsd = new Map<string, number>();
  /** 喂入预算顶缓存：根作用域 → 生效顶（美元）。首跳按根上下文
   * 解析后整链复用（一链一本账：根 run 之后换设置不改在飞链）。 */
  private readonly chainBudgetCaps = new Map<string, number>();
  /** 重派闸计数（M4/Q6）：（根|发起会话|目标）→ 已受理次数。 */
  private readonly redispatchCounts = new Map<string, number>();
  /** 链跳账本（M3 结算面）：根作用域 → 逐跳记录（受理时建、终局
   * 回账时落状态与实耗）。chainUsageOf 的数据源——站点按根会话
   * 拉全链逐跳结算，委派记录的 usage 与子 run 事件账可对账。 */
  private readonly chainHops = new Map<string, ChainHopRecord[]>();
  /** orderId → 其链跳记录（归属标注/回账按单查）。 */
  private readonly hopByOrder = new Map<string, ChainHopRecord>();

  constructor(options: TeamDispatcherOptions) {
    this.executor = options.executor;
    this.describe = options.describe;
    this.handoffs = options.handoffs;
    this.onHandoffRejected = options.onHandoffRejected;
    this.modeOfSession = options.modeOfSession;
    this.lineageProvider = options.lineageProvider;
    // loop100: NaN / wrong-typed limits fall back to the defaults instead
    // of silently disabling the depth/loop/budget/redispatch gates.
    const lim = options.limits ?? CHAIN_LIMITS;
    this.limits = {
      maxChainHops: saneLimit(lim.maxChainHops, CHAIN_LIMITS.maxChainHops, 1),
      loopThreshold: saneLimit(lim.loopThreshold, CHAIN_LIMITS.loopThreshold, 1),
      syncWaitMs: saneLimit(lim.syncWaitMs, CHAIN_LIMITS.syncWaitMs, 1),
      chainBudgetUsd: saneLimit(lim.chainBudgetUsd, CHAIN_LIMITS.chainBudgetUsd),
      redispatchLimit: saneLimit(lim.redispatchLimit, CHAIN_LIMITS.redispatchLimit),
    };
    this.onChainRejected = options.onChainRejected;
    this.taskExecutor = options.taskExecutor;
    this.externalExecutorFor = options.externalExecutorFor;
    this.roster = options.roster;
    this.externalHandleStore = options.externalHandleStore;
    this.chainBudgetCapUsdOf = options.chainBudgetCapUsdOf;
    this.deductionBudgetOfSession = options.deductionBudgetOfSession;
  }

  /** 本桥生效的链闸阈值（装配/测试核对用）。 */
  get chainLimits(): ChainLimits {
    return this.limits;
  }

  /** 根作用域：链打标与三闸计数的锚——provider 映射优先，其次进程内谱系链首，最后会话自身。 */
  private rootScopeOf(sessionId: string): string {
    return this.lineageProvider?.rootScopeOf(sessionId) ?? this.rootOfSession(sessionId) ?? sessionId;
  }

  /** 某根作用域的链 id（已铸造才有；未发生过委派的根返回 undefined）。 */
  chainIdOf(sessionId: string): string | undefined {
    return this.chainIds.get(this.rootScopeOf(sessionId));
  }

  /** 任务树根会话：provider 在场以其映射为准，否则沿进程内谱系回溯链首。 */
  rootOfSession(sessionId: string): string | undefined {
    const viaProvider = this.lineageProvider?.rootScopeOf(sessionId);
    if (viaProvider !== undefined) return viaProvider;
    let current: string | undefined = sessionId;
    const visited = new Set<string>();
    let root: string | undefined;
    while (current !== undefined && this.lineage.has(current) && !visited.has(current)) {
      visited.add(current);
      root = this.lineage.get(current);
      current = root;
    }
    return root;
  }

  /** 经 @点名文本解析目标（取第一个被点名者）；无人被点名返回 undefined。 */
  resolveMention(text: string, roster: readonly MentionRosterEntry[]): string | undefined {
    return parseMentions(text, roster)[0];
  }

  /**
   * 某会话的委派深度：人类直发会话＝0；由 orderId 派生的子会话
   * ＝发起会话的深度＋1。谱系断裂（未知会话）按 0 计（直发面），
   * 环形谱系以已访集合兜底不死循环。
   */
  depthOfSession(sessionId: string): number {
    let depth = 0;
    let current: string | undefined = sessionId;
    const visited = new Set<string>();
    while (current !== undefined && this.lineage.has(current) && !visited.has(current)) {
      visited.add(current);
      depth++;
      current = this.lineage.get(current);
    }
    return depth;
  }

  /**
   * 某发起主体可委派的目标清单（受理回串与名字解析的同一数据源；
   * 未注入 roster 面时为空——此时本桥不知道清单，不许假装知道）。
   * sessionId 在场时装配侧按根 run 名册快照出内部段（M5）。
   */
  delegableTargets(userId?: string, sessionId?: string): DelegationTargetInfo[] {
    return this.roster ? this.roster(userId, sessionId) : [];
  }

  /**
   * 全链账面（互派一期 M3）：按任一链内会话 id 回其根链的逐跳
   * 记录与累计实耗——站点结算面（chain-usage）的数据源。无链
   * （该会话从未委派）回 undefined，不许编造空链。返回的是记
   * 录的浅拷贝列，调用方改动不回写账本。
   */
  chainUsageOf(sessionId: string): { chainId: string; hops: ChainHopRecord[]; spentUsd: number } | undefined {
    const rootScope = this.rootScopeOf(sessionId);
    const hops = this.chainHops.get(rootScope);
    const chainId = this.chainIds.get(rootScope);
    if (!hops || !chainId) return undefined;
    return {
      chainId,
      // loop100: nested usage/initiation copied too — mutating the
      // returned ledger view must not rewrite the dispatcher's books.
      hops: hops.map((hop) => ({
        ...hop,
        ...(hop.usage ? { usage: { ...hop.usage } } : {}),
        ...(hop.initiation ? { initiation: { ...hop.initiation } } : {}),
      })),
      spentUsd: this.chainSpendUsd.get(rootScope) ?? 0,
    };
  }

  /**
   * 子 run 会话的链归属（互派一期 M2）：sessionId 是某张分派单
   * 的子会话（orderId 会话）时回归属标注；根会话/无关会话回
   * undefined（它们自己的卡不是子 run 卡、不带归属块）。
   */
  attributionOf(sessionId: string): DelegationAttribution | undefined {
    const hop = this.hopByOrder.get(sessionId);
    if (!hop) return undefined;
    return {
      ...(hop.fromBotId !== undefined ? { fromBotId: hop.fromBotId } : {}),
      targetBotId: hop.targetBotId,
      task: hop.task,
      hop: this.depthOfSession(sessionId) + 1,
      chainId: hop.chainId,
      ...(hop.initiation?.orderQuote ? { orderQuote: hop.initiation.orderQuote } : {}),
    };
  }

  /**
   * 目标解析（出站真机修复批）：模型/用户给的目标先按 id/ref
   * 精确命中（describe 在册即放行，行为与既往逐字一致）；未命
   * 中且 roster 面在场时，再按名字（登记名或卡面别名，精确、
   * 大小写不敏感）在调用者的可委派清单里找：
   * - 恰一条 → 解析为其 id/ref，后续受理（交接门/三闸/打标/
   *   执行口选择）一律按解析后的 id 走，链上 consumingAgent
   *   记 ref 不记名字；
   * - 多条同名 → 响亮拒绝并列出候选 ref，绝不静默选一个；
   * - 零条 → 未知目标拒绝，回串附调用者的可委派清单（名字＋
   *   ref＋一句话说明，有界截断）供模型自纠重派——生产实证：
   *   模型按用户告知的名字派活、被拒后无从得知合法目标，只
   *   能回用户「我没法列出可选目标」。
   * roster 面未注入时不做名字解析、拒绝回串逐字保持旧形。
   */
  private resolveTarget(input: {
    targetBotId: string;
    userId?: string;
    sessionId?: string;
  }): { ok: true; targetBotId: string } | { ok: false; result: DispatchResult } {
    if (this.describe(input.targetBotId, input.userId)) {
      return { ok: true, targetBotId: input.targetBotId };
    }
    // loop100: echoes are single-line capped (a newline in the given
    // target must not forge framing in the refusal), name matching folds
    // fullwidth/zero-width forms, a blank needle never matches an
    // empty-named roster entry, and malformed roster rows are skipped
    // instead of throwing into the pipeline.
    const echo = oneLine(input.targetBotId, 120);
    if (!this.roster) {
      return {
        ok: false,
        result: {
          orderId: "",
          status: "rejected",
          outputRefs: [],
          error: `unknown teammate "${echo}" (not in the capability roster)`,
        },
      };
    }
    const rawTargets = this.roster(input.userId, input.sessionId);
    const targets = (arrayOrEmpty(rawTargets) /* D186 */).filter(
      (entry) =>
        entry &&
        typeof entry.targetId === "string" &&
        entry.targetId.length > 0 &&
        typeof entry.name === "string",
    );
    const needle = foldKey(input.targetBotId);
    const matches =
      needle.length === 0
        ? []
        : targets.filter(
            (entry) =>
              foldKey(entry.name) === needle ||
              (typeof entry.alias === "string" && foldKey(entry.alias) === needle),
          );
    const unique = [...newMap(matches.map((entry) => [entry.targetId, entry])).values()];
    if (unique.length === 1 && this.describe(unique[0]!.targetId, input.userId)) {
      return { ok: true, targetBotId: unique[0]!.targetId };
    }
    if (unique.length > 1) {
      return {
        ok: false,
        result: {
          orderId: "",
          status: "rejected",
          outputRefs: [],
          error:
            `ambiguous teammate name "${echo}": it matches ${unique.length} delegable targets — ` +
            `${formatDelegableTargets(unique)}. Re-issue the delegation with the exact id/ref in parentheses.`,
        },
      };
    }
    return {
      ok: false,
      result: {
        orderId: "",
        status: "rejected",
        outputRefs: [],
        error:
          `unknown teammate "${echo}" (not in the capability roster). ` +
          (targets.length > 0
            ? `Delegable targets for this caller: ${formatDelegableTargets(targets)}. ` +
              `Address one by its exact name or the id/ref in parentheses.`
            : `This caller currently has no delegable targets.`),
      },
    };
  }

  /** 外部提交成功即登记句柄（进程内路由表＋持久登记面各一份；登记失败不回滚已提交的委派）。 */
  private noteExternalHandle(
    executor: DispatchTaskExecutor,
    handle: DispatchTaskHandle,
    order: DispatchOrder,
    userId?: string,
  ): void {
    this.externalTasks.set(handle.taskId, {
      executor,
      ...(userId !== undefined ? { userId } : {}),
    });
    trimMap(this.externalTasks);
    this.noteTask(handle.taskId, order.id, userId);
    if (this.externalHandleStore) {
      try {
        this.externalHandleStore.putExternalDelegationHandle({
          taskId: handle.taskId,
          orderId: order.id,
          targetBotId: order.targetBotId,
          ...(userId !== undefined ? { userId } : {}),
          createdAt: Date.now(),
        });
      } catch {
        // 登记面故障不回滚委派事实（事实优先）：句柄退化为仅
        // 进程内可查，与未注入登记面时同级。
      }
    }
  }

  /** loop100: 句柄归属/单号登记（内部外部同表，delegationStatus 判归属用）。 */
  private noteTask(taskId: string, orderId: string, userId?: string): void {
    if (typeof taskId !== "string" || !taskId) return;
    this.taskOwners.set(taskId, userId);
    this.taskOrders.set(taskId, orderId);
    trimMap(this.taskOwners);
    trimMap(this.taskOrders);
  }

  /**
   * 委派受理共用段（AGT-2D）：名册查验→交接门→链三闸→铸单＋
   * 链打标＋先写后派登记。同步口（askTeammate）与异步口
   * （delegateTask）共用同一段——两条路的闸与标不许分叉。
   * 返回判别式：ok 时带分派单与根作用域（结果回账用）。
   */
  private prepareOrder(input: TeamDispatchInput): { ok: true; order: DispatchOrder; rootScope: string } | { ok: false; result: DispatchResult } {
    // 目标解析先行（id/ref 精确或按名字）：解析后的 id 贯穿本
    // 段全部判定（交接门查表键、三闸计数键、链打标 consuming
    // Agent 都是 id/ref，绝不记用户给的名字串）。
    const resolved = this.resolveTarget(input);
    if (!resolved.ok) return resolved;
    const targetBotId = resolved.targetBotId;
    // —— 交接白名单（K-21）：声明表注入时，提交分派单之前查表。
    // 发起方身份不明（fromBotId 缺失）＝无从查声明＝按无声明拒绝
    // （缺省反转的 fail-closed 侧）；查表不过＝软失败回串让模型
    // 自纠，不产单、不记谱系。——
    if (this.handoffs !== undefined) {
      const verdict =
        input.fromBotId === undefined
          ? {
              ok: false as const,
              validTargets: [] as readonly string[],
              error:
                `Agent ${targetBotId} cannot be handed off to: the handoff source is ` +
                `unidentified, and unidentified sources have no handoff declarations (default-deny).`,
            }
          : checkHandoff(this.handoffs, input.fromBotId, targetBotId);
      if (!verdict.ok) {
        this.onHandoffRejected?.({
          ...(input.fromBotId !== undefined ? { fromBotId: input.fromBotId } : {}),
          targetBotId: targetBotId,
          error: verdict.error,
        });
        return {
          ok: false,
          result: { orderId: "", status: "rejected", outputRefs: [], error: verdict.error },
        };
      }
    }
    // —— 链三闸（AGT-2D，设计 §3.4）：深度/环/预算在受理点判定，
    // 任一不过＝不产单、不记谱系、软失败回串（错误串带稳定码
    // 前缀，工具面/测试按码识别）。计数锚＝根作用域（同一条链的
    // 全部跳共享）。无 sessionId 的编程式直调没有链上下文，按
    // 根 depth 0 单跳处理（深度闸恒过，环/预算以单 id 为锚）。——
    const rootScope = input.sessionId !== undefined ? this.rootScopeOf(input.sessionId) : `direct:${targetBotId}`;
    const parentDepth = input.sessionId !== undefined ? this.depthOfSession(input.sessionId) : 0;
    const chainReject = (
      gate: "depth" | "loop" | "budget" | "redispatch",
      code: string,
      detail: string,
    ): { ok: false; result: DispatchResult } => {
      this.onChainRejected?.({ gate, targetBotId: targetBotId, rootScope, detail });
      return {
        ok: false,
        result: { orderId: "", status: "rejected", outputRefs: [], error: `${code}: ${detail}` },
      };
    };
    if (parentDepth + 2 > this.limits.maxChainHops) {
      return chainReject(
        "depth",
        "chain_depth_exceeded",
        `delegation chain is already ${parentDepth + 1} hops deep (root run counts as hop 1); ` +
          `the cap is ${this.limits.maxChainHops} hops. Complete the work yourself instead of delegating further.`,
      );
    }
    // loop100: JSON keys — separator-bearing ids cannot collide across chains.
    const loopKey = JSON.stringify([rootScope, targetBotId, normalizeTaskForLoopKey(input.task)]);
    if ((this.loopCounts.get(loopKey) ?? 0) >= this.limits.loopThreshold) {
      return chainReject(
        "loop",
        "chain_loop_suspected",
        `the same task has already been delegated to ${targetBotId} ${this.limits.loopThreshold} times ` +
          `in this chain; refusing a further identical hop (possible loop). Rephrase the task or do it yourself.`,
      );
    }
    // —— 重派闸（互派一期 M4/Q6）：同一件工作向同一目标的打回
    // 重派上限＝初派＋redispatchLimit 次。键含归一任务文本（与
    // 环闸同口径）：打回重派的本质是「同一件工作再发一遍」，
    // 而向同一目标扇出多件不同任务是互派的主力场景，绝不能被
    // 打回规则误伤（mcp2c 链契约：环闸认同题重复、不认总数）。
    // 现行阈值下环闸（同题 3 次）先拒并保留其错误码；本闸是显
    // 式、独立可调的上限——环闸阈值日后调高时仍由本闸封顶。
    // 计数与环闸同点累加（受理成功才计），判定在产单之前。——
    const redispatchKey = JSON.stringify([
      rootScope,
      input.sessionId ?? rootScope,
      targetBotId,
      normalizeTaskForLoopKey(input.task),
    ]);
    if ((this.redispatchCounts.get(redispatchKey) ?? 0) > this.limits.redispatchLimit) {
      return chainReject(
        "redispatch",
        "chain_redispatch_exceeded",
        `this task has already been delegated to ${targetBotId} ${this.limits.redispatchLimit + 1} times from the same ` +
          `dispatcher (the initial dispatch plus ${this.limits.redispatchLimit} re-dispatches — the chain-wide cap). ` +
          `Accept the latest result as it stands (note any shortfall honestly in your summary) or escalate to the ` +
          `owner; do not dispatch this task to this target again in this chain.`,
      );
    }
    // —— 预算闸（互派一期 M4）：生效顶＝喂入顶（按根上下文定
    // 档、首跳解析后整链缓存）?? 框架兜底常量。站点档（群设置/
    // 账号设置）自此是唯一顶，$0.10 只在无人喂入时兜底。——
    let budgetCapUsd = this.chainBudgetCaps.get(rootScope);
    if (budgetCapUsd === undefined) {
      // loop100: a NaN/negative fed cap falls back to the framework cap
      // instead of disabling the budget gate (0 stays a real zero budget).
      const fed = this.chainBudgetCapUsdOf?.(rootScope);
      budgetCapUsd =
        typeof fed === "number" && !numberIsNaN(fed) && fed >= 0 ? fed : this.limits.chainBudgetUsd;
      this.chainBudgetCaps.set(rootScope, budgetCapUsd);
      trimMap(this.chainBudgetCaps);
    }
    const spent = this.chainSpendUsd.get(rootScope) ?? 0;
    if (spent >= budgetCapUsd) {
      return chainReject(
        "budget",
        "chain_budget_exceeded",
        `this delegation chain has already cost $${spent.toFixed(4)} (cap $${budgetCapUsd}); ` +
          `no further hops are accepted.`,
      );
    }
    // —— 推演角色闸（T-234 D5）：角色合法性、验证侧与候选侧独
    // 立性、并行分身帽，三件都在受理段判——角色不产生派活权
    // 限，前面交接门/链三闸一字不让。独立性按根链逐跳账判：
    // 同一目标已在对侧服务过（产过候选又来证伪/盲评，或反之）
    // 即拒——关键定卦不许单模型自评自决。并行帽按父预算
    // parallelism 封顶同时在飞的角色跳（free=1 串行分身）。
    let inheritedBudget: DeductionBudget | undefined;
    if (input.sessionId !== undefined) {
      inheritedBudget = this.deductionBudgetOfSession?.(input.sessionId);
    }
    if (input.deductionRole !== undefined) {
      if (!isDeductionRole(input.deductionRole)) {
        return {
          ok: false,
          result: {
            orderId: "",
            status: "rejected",
            outputRefs: [],
            error: `deduction_role_invalid: deductionRole must be "candidate", "falsify" or "blind-score"`,
          },
        };
      }
      const side = deductionRoleSide(input.deductionRole);
      const conflict = (this.chainHops.get(rootScope) ?? []).find(
        (hop) =>
          hop.targetBotId === targetBotId &&
          hop.deductionRole !== undefined &&
          deductionRoleSide(hop.deductionRole) !== side,
      );
      if (conflict) {
        return {
          ok: false,
          result: {
            orderId: "",
            status: "rejected",
            outputRefs: [],
            error:
              `deduction_role_conflict: ${targetBotId} already served the ${deductionRoleSide(conflict.deductionRole!)} side ` +
              `of this deliberation chain (${conflict.deductionRole}); the verifying side must be a different agent than the ` +
              `candidate producer — key decisions are never settled by one model's self-assessment. Delegate the ${input.deductionRole} role to another agent.`,
          },
        };
      }
      const parallelism = inheritedBudget?.parallelism;
      // loop100: NaN parallelism fails closed to serial (1), not unlimited.
      const parCap =
        parallelism === undefined || parallelism === null
          ? undefined
          : typeof parallelism === "number" && !numberIsNaN(parallelism)
            ? parallelism
            : 1;
      if (parCap !== undefined) {
        const inFlight = (this.chainHops.get(rootScope) ?? []).filter(
          (hop) => hop.deductionRole !== undefined && hop.status === "running",
        ).length;
        if (inFlight >= parCap) {
          return {
            ok: false,
            result: {
              orderId: "",
              status: "rejected",
              outputRefs: [],
              error:
                `deduction_parallelism_exceeded: this run's deliberation budget allows ${parCap} parallel branch(es) ` +
                `and ${inFlight} role delegation(s) are already in flight in this chain. Wait for one to land, then delegate the next.`,
            },
          };
        }
      }
    }
    const order: DispatchOrder = {
      id: `dispatch-${randomUUID()}`,
      targetBotId: targetBotId,
      task: input.task,
      // loop100: copies — caller mutation after acceptance must not
      // rewrite the dispatched order or the chain ledger.
      inputRefs: [...(input.inputRefs ?? [])],
      acceptance: [...(input.acceptance ?? [])],
      budget: { ...(input.budget ?? {}) },
      ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      ...(input.toolAccess !== undefined ? { toolAccess: input.toolAccess } : {}),
      ...(input.toolAllowlist?.length ? { toolAllowlist: [...input.toolAllowlist] } : {}), /* loopcont43 */
      ...(input.frames?.length ? { frames: [...input.frames] } : {}),
      ...(input.deductionRole !== undefined ? { deductionRole: input.deductionRole } : {}),
      // 预算继承随单下发（T-234 D5）：子 run 按父档位跑、不升档。
      ...(inheritedBudget !== undefined ? { deductionBudget: { ...inheritedBudget } } : {}),
    };
    if (input.sessionId !== undefined) {
      // 先写后派：lineage 事件同步落账成功才许提交分派单；登记被拒
      // （userId 不同源/根不一致）＝不产单、不派发、软失败回串。
      if (this.lineageProvider) {
        try {
          this.lineageProvider.register({
            orderId: order.id,
            parentSessionId: input.sessionId,
            ...(input.userId !== undefined ? { userId: input.userId } : {}),
          });
        } catch (error) {
          return {
            ok: false,
            result: {
              orderId: "",
              status: "rejected",
              outputRefs: [],
              error: errorMessage(error) /* D185 */,
            },
          };
        }
      }
      this.lineage.set(order.id, input.sessionId);
      trimMap(this.lineage);
      // 模式继承（T-84 批七，U-1）：发起运行的 mode 原样抄入分派
      // 单——继承只有「照搬」一条路，本桥没有任何把 unattended
      // 写成 attended 的分支（不得升级）。
      const parentMode = this.modeOfSession?.(input.sessionId);
      if (parentMode !== undefined) order.mode = parentMode;
    }
    // —— 链打标（AGT-2D）：chainId 按根铸造整链复用；onBehalfOf
    // ＝发起主体（userId，缺省本地形态记 "local"）；consumingAgent
    // ＝本跳目标。与站点/ext 侧同一套语义，将来结算只认这套标。
    let chainId = this.chainIds.get(rootScope);
    if (chainId === undefined) {
      chainId = `chain_${randomUUID().replace(/-/g, "")}`;
      this.chainIds.set(rootScope, chainId);
      trimMap(this.chainIds);
    }
    order.chain = {
      chainId,
      onBehalfOf: input.userId ?? "local",
      consumingAgent: targetBotId,
    };
    this.loopCounts.set(loopKey, (this.loopCounts.get(loopKey) ?? 0) + 1);
    trimMap(this.loopCounts);
    this.redispatchCounts.set(redispatchKey, (this.redispatchCounts.get(redispatchKey) ?? 0) + 1);
    trimMap(this.redispatchCounts);
    // —— 链跳账本（M3）：受理成功即建跳记录（running），终局由
    // accountResult 落状态/实耗。任务摘要截断一处定死（账面与
    // 卡面归属块共用），凭据与任务全文不入账本。——
    const hop: ChainHopRecord = {
      orderId: order.id,
      chainId,
      ...(input.sessionId !== undefined ? { parentSessionId: input.sessionId } : {}),
      ...(input.fromBotId !== undefined ? { fromBotId: input.fromBotId } : {}),
      targetBotId,
      ...(input.initiation !== undefined ? { initiation: { ...input.initiation } } : {}),
      ...(input.deductionRole !== undefined ? { deductionRole: input.deductionRole } : {}),
      task: collapseWhitespace(input.task) /* D192 */.trim().slice(0, 200),
      status: "running",
      startedAt: Date.now(),
    };
    const hops = this.chainHops.get(rootScope) ?? [];
    hops.push(hop);
    this.chainHops.set(rootScope, hops);
    trimMap(this.chainHops);
    this.hopByOrder.set(order.id, hop);
    trimMap(this.hopByOrder);
    return { ok: true, order, rootScope };
  }

  /** 结果回账：终局结果的实耗累进根作用域的链预算账（逐跳判定），
   * 并把对应链跳记录落终局（状态/实耗/模型）供全链结算面读。 */
  private accountResult(rootScope: string, result: DispatchResult): void {
    const hop = result.orderId ? this.hopByOrder.get(result.orderId) : undefined;
    // 幂等：同一跳终局只回账一次（完成承诺与 delegation_result
    // 后取可能双到，花费不许双计、跳状态不许被后到结果改写）。
    if (hop && hop.status !== "running") return;
    if (result.status === "running") return;
    // loop100: executor-supplied numbers/status are sanitized before they
    // touch the ledger — NaN tokens, Infinity cost, unknown status strings
    // or a 5k-char model name must not poison settlement. Infinity cost
    // counts as a huge finite spend (blocks the chain) rather than zero.
    const status = (["completed", "failed", "rejected", "canceled"] as const).includes(
      result.status as never,
    )
      ? result.status
      : "failed";
    const rawCost = result.usage?.costUsd;
    const cost =
      rawCost === Infinity
        ? 1e9
        : isPositiveFinite(rawCost) /* D190 */
          ? Math.min(rawCost, 1e9)
          : undefined;
    if (cost !== undefined) {
      this.chainSpendUsd.set(rootScope, (this.chainSpendUsd.get(rootScope) ?? 0) + cost);
      trimMap(this.chainSpendUsd);
    }
    if (hop && hop.status === "running") {
      hop.status = status as typeof hop.status;
      if (result.usage) {
        const rawTokens = result.usage.tokens;
        hop.usage = {
          ...(cost !== undefined ? { costUsd: cost } : {}),
          ...(typeof rawTokens === "number" && Number.isFinite(rawTokens) && rawTokens >= 0
            ? { tokens: Math.min(rawTokens, 1e12) }
            : {}),
          ...(typeof result.usage.model === "string" && result.usage.model
            ? { model: oneLine(result.usage.model, 200) }
            : {}),
        };
      }
      if (result.error) hop.error = String(result.error).slice(0, 300);
      hop.finishedAt = Date.now();
    }
  }

  /** 执行口提交后回填链跳的任务句柄（结算面据此与运行时状态对表）。 */
  private noteHopTaskId(orderId: string, taskId: string): void {
    const hop = this.hopByOrder.get(orderId);
    if (hop) hop.taskId = taskId;
  }

  /**
   * 外部跳任务书简报（T-234 D5）：外部执行口没有规程段注入面，
   * 角色与预算帽随任务文本递送（副本，不改原单——链账与回账
   * 认原单 id）。无角色原样返回。
   */
  private withRoleBrief(order: DispatchOrder): DispatchOrder {
    if (!order.deductionRole) return order;
    return {
      ...order,
      task:
        deductionRoleBrief(
          order.deductionRole,
          order.deductionBudget ?? DEFAULT_DEDUCTION_BUDGET,
        ) + order.task,
    };
  }

  async askTeammate(input: TeamDispatchInput): Promise<DispatchResult> {
    // loop100: resolve + external-allowlist rejection happen BEFORE
    // prepareOrder — the old order accepted the hop (lineage, loop/
    // redispatch counts, a running ledger entry) and only then rejected,
    // so three rejected asks permanently loop-blocked the legitimate one
    // and left hops running forever.
    const resolved = this.resolveTarget(input);
    if (!resolved.ok) return resolved.result;
    const external = this.externalExecutorFor?.(resolved.targetBotId, input.userId);
    if (external && input.toolAllowlist?.length) {
      // loopcont43: preset allowlists are unenforceable externally.
      return {
        orderId: "",
        status: "rejected",
        outputRefs: [],
        error: "subagent presets (tool allowlist) cannot be enforced on an external agent; delegate to an internal bot, or drop the preset",
      };
    }
    const prepared = this.prepareOrder({ ...input, targetBotId: resolved.targetBotId });
    if (!prepared.ok) return prepared.result;
    // loop100: results are normalized to this order (an executor result
    // carrying a foreign orderId used to account spend to this chain
    // while leaving this hop running) and stamped with the resolved
    // target id for records/presentation.
    const finish = (result: DispatchResult): DispatchResult => {
      const normalized: DispatchResult = {
        ...result,
        orderId: prepared.order.id,
        targetBotId: prepared.order.targetBotId,
      };
      this.accountResult(prepared.rootScope, normalized);
      return normalized;
    };
    try {
      if (external) {
        return finish(
          await this.submitAndWait(external, this.withRoleBrief(prepared.order), {
            ...(input.userId !== undefined ? { userId: input.userId } : {}),
            remote: true,
          }),
        );
      }
      if (this.taskExecutor) {
        return finish(
          await this.submitAndWait(this.taskExecutor, prepared.order, {
            ...(input.userId !== undefined ? { userId: input.userId } : {}),
            remote: false,
            pollMs: 25,
          }),
        );
      }
      return finish(await this.executor.submit(prepared.order));
    } catch (error) {
      // loop100: a throwing executor still closes the hop (failed) before
      // the assembly-level error propagates — no eternally-running ledger.
      this.accountResult(prepared.rootScope, {
        orderId: prepared.order.id,
        status: "failed",
        outputRefs: [],
        error: errorMessage(error) /* D185 */,
      });
      throw error;
    }
  }

  /**
   * 任务执行口的同步等待（外部跳的 ask 路径）：提交后轮询至终
   * 局，三种结局严格分开（出站真机修复批——旧实现把后两种都
   * 压成 failed，生产实证远端活着等审批却被报「不可达/超时
   * 失败」）：
   * - 真不可达：提交即传输失败，或轮询连续失败达
   *   REMOTE_POLL_ERROR_TOLERANCE 次（单次抖动不判死）——回
   *   failed＋unreachable 文案；
   * - 远端已终局：completed/failed/… 如实回；
   * - 等待窗到点而对方仍在进行（working / input-required，
   *   含 waitingOn=remote-approval／owner-approval）：回
   *   status "running"＋pending 句柄——不是失败、不许用
   *   unreachable 字样，结果凭句柄经 delegation_result 后
   *   取。**到点不 cancel**：任务可能正停在等所有者审批，我
   *   方等待窗到期不是取消指令。
   * 等待窗＝min(order.timeoutMs, DELEGATION_SYNC_WAIT_MS)：
   * 调用方给了更短的显式超时从其短，给了更长或没给则以同
   * 步等待上限封顶（长等待归句柄路径，不归同步阻塞）。轮询
   * 间隔按面分：外部 1s（不许把进程内节奏打到别人服务器
   * 上）、内部 25ms（进程内约定）。对方处于 AUTH_REQUIRED/
   * INPUT_REQUIRED 时它只是非终局等待态——继续等到所有者
   * 处理或窗口到点，本方不代批、不补入。
   *
   * 互派一期 Q10 起内部 ask 也走本面（remote=false）：旧路
   * dispatchExecutorOf 同步口到点 cancel 本地任务的语义就此
   * 退役——子 run 停在等主人审批时被等待窗误杀，与外部路
   * 1.8.22 修过的是同型错误，内外自此同规。
   */
  private async submitAndWait(
    executor: DispatchTaskExecutor,
    order: DispatchOrder,
    options: { userId?: string; remote: boolean; pollMs?: number },
  ): Promise<DispatchResult> {
    // 传输错误（端点不可达/协议错）如实合成失败结果回注——外部
    // 路径不许让异常穿透工具层变成一句无头绪的工具错误，更不许
    // 假装完成。错误文案只带传输层信息（URL/状态码），凭据值从
    // 不出现在任何错误串里（client 层纪律）。内部路径的提交异
    // 常是装配级故障，维持旧同步口的穿透语义（不合成假失败）。
    const remote = options.remote;
    const pollMs = options.pollMs ?? 1_000;
    const who = remote ? `external agent ${order.targetBotId}` : `teammate ${order.targetBotId}`;
    let handle: DispatchTaskHandle;
    try {
      handle = await executor.submit(order);
    } catch (error) {
      if (!remote) throw error;
      return {
        orderId: order.id,
        status: "failed",
        outputRefs: [],
        error: `${who} could not be reached: ${errorMessage(error) /* D185 */}`,
      };
    }
    if (remote) this.noteExternalHandle(executor, handle, order, options.userId);
    else this.noteTask(handle.taskId, order.id, options.userId);
    this.noteHopTaskId(order.id, handle.taskId);
    // loop100: NaN timeout used to make the deadline NaN and poll forever.
    const rawWait = order.timeoutMs ?? DELEGATION_SYNC_WAIT_MS;
    const waitMs =
      typeof rawWait === "number" && !numberIsNaN(rawWait)
        ? Math.min(Math.max(rawWait, 0), DELEGATION_SYNC_WAIT_MS)
        : DELEGATION_SYNC_WAIT_MS;
    const deadline = Date.now() + waitMs;
    let lastStatus: DispatchTaskStatus | undefined;
    let consecutiveErrors = 0;
    let lastError: unknown;
    for (;;) {
      let status: DispatchTaskStatus;
      try {
        status = await executor.getStatus(handle.taskId);
        consecutiveErrors = 0;
        lastStatus = status;
      } catch (error) {
        consecutiveErrors++;
        lastError = error;
        if (consecutiveErrors >= REMOTE_POLL_ERROR_TOLERANCE) {
          return {
            orderId: order.id,
            status: "failed",
            outputRefs: [],
            error: `${who} became unreachable while the task was running: ${errorMessage(error) /* D185 */}`,
          };
        }
        if (Date.now() >= deadline) break;
        await newPromise((resolve) => setTimeoutValue(resolve, pollMs));
        continue;
      }
      if (status.result) return { ...status.result, orderId: order.id, targetBotId: order.targetBotId };
      if (
        status.state === "completed" ||
        status.state === "failed" ||
        status.state === "rejected" ||
        status.state === "canceled"
      ) {
        return {
          orderId: order.id,
          targetBotId: order.targetBotId,
          status: status.state,
          outputRefs: [],
          error: `task ended in state "${status.state}" without a result payload`,
        };
      }
      if (Date.now() >= deadline) break;
      await newPromise((resolve) => setTimeoutValue(resolve, pollMs));
    }
    // 等待窗到点：以最后所见状态定性——见过非终局状态＝对方仍
    // 在进行（回 running＋句柄）；从未成功读到过状态（窗口短于
    // 容忍轮数、错误未达判死阈值）＝与不可达同面如实回失败。
    if (lastStatus) {
      return {
        orderId: order.id,
        status: "running",
        outputRefs: [],
        pending: {
          taskId: handle.taskId,
          state: lastStatus.state,
          ...(lastStatus.waitingOn ? { waitingOn: lastStatus.waitingOn } : {}),
          ...(lastStatus.inputPrompt ? { inputPrompt: lastStatus.inputPrompt } : {}),
        },
      };
    }
    return {
      orderId: order.id,
      status: "failed",
      outputRefs: [],
      error: `${who} became unreachable while the task was running: ${errorMessage(lastError) /* D185 */}`,
    };
  }

  /**
   * 异步委派（AGT-2D）：受理共用段全过后经任务执行口提交，立即
   * 回句柄；终局经 completion 承诺交付（回账在承诺落定点做，
   * 与同步口同一本账）。装配未注入 taskExecutor＝响亮拒绝。
   */
  async delegateTask(input: TeamDispatchInput): Promise<
    | { ok: true; order: DispatchOrder; handle: DispatchTaskHandle; completion: Promise<DispatchResult> }
    | { ok: false; result: DispatchResult }
  > {
    // 目标先解析（出站真机修复批）：按名字派活时，执行口必须
    // 按解析后的 id/ref 选——拿名字查外部执行口必然落空、会把
    // 外部目标误判成本地目标。解析失败（未知/重名）在此即回，
    // 与受理段同形。
    const resolved = this.resolveTarget(input);
    if (!resolved.ok) return resolved;
    // 执行口选择：外部目标走其 A2A 执行口，其余走本地任务口；
    // 两者皆无＝装配未接线，响亮拒绝（受理段之前，不产单）。
    const executor = this.externalExecutorFor?.(resolved.targetBotId, input.userId) ?? this.taskExecutor;
    if (!executor) {
      return {
        ok: false,
        result: {
          orderId: "",
          status: "rejected",
          outputRefs: [],
          error: "async delegation (delegateTask) is not wired in this assembly",
        },
      };
    }
    const isExternal = executor !== this.taskExecutor;
    // loopcont43: a preset allowlist can only be enforced by our own
    // loop; an external agent runs under its own owner/tools, so
    // sending it a preset would be a false read-only promise.
    if (isExternal && input.toolAllowlist?.length) {
      return {
        ok: false,
        result: {
          orderId: "",
          status: "rejected",
          outputRefs: [],
          error: "subagent presets (tool allowlist) cannot be enforced on an external agent; delegate to an internal bot, or drop the preset",
        },
      };
    }
    const prepared = this.prepareOrder({ ...input, targetBotId: resolved.targetBotId });
    if (!prepared.ok) return prepared;
    let handle: DispatchTaskHandle;
    try {
      handle = await executor.submit(
        isExternal ? this.withRoleBrief(prepared.order) : prepared.order,
      );
    } catch (error) {
      // 外部端点提交即不可达：以受理拒绝同形如实回（错误串即失
      // 败原因，不产句柄、不假装已在执行）。本地口维持原语义
      // （提交异常穿透——本地运行时的提交失败是装配级故障）。
      const result: DispatchResult = {
        orderId: prepared.order.id,
        targetBotId: resolved.targetBotId,
        status: "failed",
        outputRefs: [],
        error: `external agent ${resolved.targetBotId} could not be reached: ${errorMessage(error) /* D185 */}`,
      };
      // loop100: local submit failures also close the hop before throwing.
      this.accountResult(prepared.rootScope, result);
      if (!isExternal) throw error;
      return { ok: false, result };
    }
    if (isExternal) this.noteExternalHandle(executor, handle, prepared.order, input.userId);
    else this.noteTask(handle.taskId, prepared.order.id, input.userId);
    this.noteHopTaskId(prepared.order.id, handle.taskId);
    // 外部跳的轮询间隔放宽到 1s（理由同 submitAndWait）；本地口
    // 维持 25ms 进程内节奏。
    const pollMs = isExternal ? 1_000 : 25;
    const completion = (async (): Promise<DispatchResult> => {
      // 轮询执行口状态至终局（与 dispatchExecutorOf 同口径的本地
      // 轮询；执行口本身无推送面）。终局结果回账后再交付。
      // 外部口的单次轮询传输失败不判死（理由见
      // REMOTE_POLL_ERROR_TOLERANCE）：远端停在等审批时轮询要
      // 持续数分钟到数十分钟，一次抖动就报 unreachable 是假
      // 失败——连续失败达容忍数才如实落终局。
      let consecutiveErrors = 0;
      for (;;) {
        let status;
        try {
          status = await executor.getStatus(handle.taskId);
          consecutiveErrors = 0;
        } catch (error) {
          if (!isExternal) throw error;
          consecutiveErrors++;
          if (consecutiveErrors < REMOTE_POLL_ERROR_TOLERANCE) {
            await newPromise((resolve) => setTimeoutValue(resolve, pollMs));
            continue;
          }
          // 外部端点持续不可达：如实失败落终局，不让 completion
          // 以一句无头绪的拒绝收场（理由同 submitAndWait）。
          const result: DispatchResult = {
            orderId: prepared.order.id,
            status: "failed",
            outputRefs: [],
            error: `external agent ${resolved.targetBotId} became unreachable while the task was running: ${errorMessage(error) /* D185 */}`,
          };
          this.accountResult(prepared.rootScope, result);
          return result;
        }
        if (status.result) {
          const normalized: DispatchResult = {
            ...status.result,
            orderId: prepared.order.id,
            targetBotId: resolved.targetBotId,
          };
          this.accountResult(prepared.rootScope, normalized);
          return normalized;
        }
        if (
          status.state === "completed" ||
          status.state === "failed" ||
          status.state === "rejected" ||
          status.state === "canceled"
        ) {
          // 终局态却无 result（执行口实现不完整）：合成失败结果，
          // 不许调用方无限等。
          const result: DispatchResult = {
            orderId: prepared.order.id,
            status: status.state,
            outputRefs: [],
            error: `task ended in state "${status.state}" without a result payload`,
          };
          this.accountResult(prepared.rootScope, result);
          return result;
        }
        await newPromise((resolve) => setTimeoutValue(resolve, pollMs));
      }
    })();
    return { ok: true, order: prepared.order, handle, completion };
  }

  /**
   * 按句柄查异步委派现状（delegation_result 工具面）：未注入执行
   * 口/未知任务如实回。外部任务先查进程内路由表；未命中且句柄
   * 登记面在场时按持久登记重建执行口续查——这是跨重启取回的
   * 落点（1.8.20 的「句柄仅进程内可查」边界在此修复）：登记里
   * 的目标 ref 经 externalExecutorFor 按现行可见性口径重判
   * （可带查询者的 userId，缺省用登记时的发起主体），查到的
   * 执行口回填进程内路由表，后续查询走快路。
   */
  async delegationStatus(taskId: string, userId?: string) {
    const status = await this.delegationStatusRaw(taskId, userId);
    // 终局后取回账（T-234 D5 双家复核）：ask/delegate 等待窗到点
    // 回 running 时跳仍 running，终局若只经 delegation_result
    // 后取到达而无人回账，跳状态与链花费永远停在半途——推演
    // 并行帽的在飞计数会被楔死。accountResult 幂等，双到无碍。
    if (status?.result) {
      const knownOrder = this.taskOrders.get(taskId);
      if (knownOrder && status.result.orderId !== knownOrder) {
        status.result = { ...status.result, orderId: knownOrder };
      }
    }
    if (status?.result && status.result.status !== "running") {
      for (const [rootScope, hops] of this.chainHops) {
        if (hops.some((hop) => hop.orderId === status.result!.orderId)) {
          this.accountResult(rootScope, status.result);
          break;
        }
      }
    }
    return status;
  }

  private async delegationStatusRaw(taskId: string, userId?: string) {
    // loop100: handle ownership is judged here, on every route. The
    // in-process external route table used to return any caller's result
    // to anyone who knew the taskId, and the persistent route rebuilt the
    // executor with the OWNER's identity when the querier was anonymous
    // (or with a different user's identity who merely shared visibility
    // of the same external agent). A known owner + mismatched querier is
    // indistinguishable from an unknown handle, and never falls through
    // to the local executor to try its luck with the same id.
    const external = this.externalTasks.get(taskId);
    if (external) {
      if (external.userId !== undefined && userId !== external.userId) return undefined;
      return external.executor.getStatus(taskId);
    }
    if (this.externalHandleStore) {
      const record = this.externalHandleStore.getExternalDelegationHandle(taskId);
      if (record) {
        if (record.userId !== undefined && userId !== record.userId) return undefined;
        if (!this.externalExecutorFor) return undefined;
        const executor = this.externalExecutorFor(
          record.targetBotId,
          userId ?? record.userId,
        );
        if (executor) {
          this.externalTasks.set(taskId, {
            executor,
            ...(record.userId !== undefined ? { userId: record.userId } : {}),
          });
          trimMap(this.externalTasks);
          this.noteTask(taskId, record.orderId, record.userId);
          return executor.getStatus(taskId);
        }
        // 登记在、目标已不可达（条目被删/停用/归属已变）：这是
        // 外部句柄，不许落到本地执行口去碰运气——如实回未找到。
        return undefined;
      }
    }
    if (this.taskOwners.has(taskId)) {
      const owner = this.taskOwners.get(taskId);
      if (owner !== undefined && userId !== owner) return undefined;
    }
    if (!this.taskExecutor) return undefined;
    return this.taskExecutor.getStatus(taskId);
  }

}
