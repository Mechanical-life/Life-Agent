// 常驻 Router 调度层（T-29 视频核销 B1，源：视频一 DeepSeek
// Super-agent 构想的 Router＋Worker 双层）：automations 层只有
// 定义与调度计算（其文件头自陈「执行不在本层」），本层就是缺的
// 那一层执行装配——订阅三路输入，统一分派给独立工作区的
// Worker，用户只面对一个 Agent：
//   ① 渠道事件（邮件收件/GitHub 评论/webhook…）：经合并窗口
//      （B3）攒批 → 两层预过滤（B2）→ 匹配 webhook 型自动化 →
//      分派；
//   ② schedule 型自动化到期（tick 驱动，Scheduler 可选挂载）；
//   ③ event 型自动化（task_completed/approval_resolved 事件面
//      经 notifyEvent 喂入）；
//   ④ 监视型自动化（T-84 批九，G-60）：tick 尾部按间隔轮询
//      目标、框架侧 diff 判定，变化才进分派（详见 pollWatches）。
// 成本闸全线口径（T-31 F6 补齐）：**事件驱动的两路唤醒（①③）
// 一律先过合并窗口＋两层预过滤才许唤醒大模型**——③ 原先直达
// 分派、绕过两层闸，本批改走同一入口；② 是用户亲手排定的
// 定时（非事件洪流、低频由构造保证），不经预过滤——让轻量
// 判定静默吞掉用户排的班是另一种事故，口径在此明示。
// 纪律沿主动层既有口径：
//   - 分派形状只用 DispatchOrder（A2A 可映射形状），Worker 经注
//     入的 dispatch 口执行，独立工作区由执行侧按 targetBotId 落
//     （本层不碰文件系统）；
//   - 触发记账走 AutomationStore.tryFire（限额一处关），需预审
//     批的自动化（requiresApproval）只记 awaiting-approval、
//     不分派不记账，审批流归装配侧；
//   - 预运行审批的收尾（T-84 批七，U-6a）：awaiting-approval 不是
//     终局——待批超过 TTL（preapprovalTtlMs，与审批双时钟第一只
//     钟同缺省）未确认，该次 fired 直接记 failed（码
//     unattended-preapproval-unconfirmed），任务体零执行、票据不
//     悬挂过 TTL；TTL 内经 confirmPreapproval 确认才走 tryFire＋
//     分派。「没确认」按失败收尾，不许悬挂。
//   - 「只报喜」：Worker 回报先过 NO_REPLY 协议——静默的落
//     silent 记录、失败的落 failed，**只有真有内容的成功回报
//     才经 onReport 上呈**；全部裁决（含 drop 理由）落本层记录
//     并经 onRecord 外报，「为什么没动静」永远可查；
//   - 本层不读墙钟做调度决定：tick/ingest 的时刻经参数注入。
// 目标判噪（T-84 第二波批二十九，W2-29）：设了 goal 的自动化在
// 分派前多一道按目标的语义闸——渠道面在分组后整批判（失败
// fail-closed，与预过滤同向），watch 面在确定性 diff 后先过格
// 式分类器再单条判（失败 fail-open，审批闸兜底）；schedule 型
// 恒不判（与②不经预过滤同一 doctrine）。判噪结论逐条留痕于
// RouterRecord.judge，「为什么没动静」除既有原因外多一维可查；
// 细节与样本口径见 docs/protocol.md §42。

import { readFile, stat } from "node:fs/promises";
import {
  NO_REPLY_INSTRUCTION,
  describeWatchTarget,
  parseNoReply,
  watchTargetRef,
  WatchSnapshotStore,
  type AutomationEventKind,
  type AutomationRecord,
  type AutomationStore,
  type WatchProbeOutcome,
  type WatchTarget,
} from "./automations.js";
import { diagnoseFailure } from "./failure-diagnosis.js";
import type {
  RouterDecision,
  RouterJudgeTrail,
  RouterRecord,
} from "./router-record.js";
export type {
  RouterDecision,
  RouterJudgeTrail,
  RouterRecord,
} from "./router-record.js";
import { classifyFormatNoise } from "./format-noise.js";
import type { GoalJudge } from "./goal-judge.js";
import type { JobRegistry } from "./jobs.js";
import {
  EventCoalescer,
  Prefilter,
  type CoalesceBatch,
  type PrefilterEvent,
} from "./prefilter.js";
import type { Scheduler } from "./scheduler.js";
import type { DispatchOrder, DispatchResult, RunReasonCode } from "./loop/types.js";

/* ---------------- worker port ---------------- */

/** Worker 执行结果：DispatchResult＋可选的回报正文（NO_REPLY 判定面）。 */
export interface RouterWorkerResult extends DispatchResult {
  /** Worker 的回报正文；缺省视为空回报（静默）。 */
  text?: string;
  /**
   * 循环终态原因码（T-84 第二波批九，W2-09 补传）：源头是
   * LoopRunResult.reasonCode（§15 冻结词表）——装配侧此前只传
   * summary 文本、把码丢了，失败自诊断的最强证据通道就此断
   * 在装配层。本字段只透传不改写；settle 落 failed 记录时原样
   * 带入记录，成为诊断通道 2 的定案证据。
   */
  reasonCode?: RunReasonCode;
}

/** 分派口（装配侧以「独立工作区 Worker」实现，如 loop＋workspace 装配）。 */
export type RouterDispatchFn = (
  order: DispatchOrder,
  ctx: {
    signal: AbortSignal;
    /** 自动化归属主体（托管租户为 bw:<uid>）：装配侧据此做
     *  BYOK 凭据注入/拒绝判定，order 本体不带身份。 */
    ownerUserId: string;
    automationId: string;
  },
) => Promise<RouterWorkerResult>;

/* ---------------- mail source (structural) ---------------- */

export interface RouterMailItem {
  id: number;
  from: string;
  subject: string;
  body: string;
  /** ISO 时刻（BotMailStore 的落箱口径）。 */
  at: string;
}

/**
 * 收件源（结构口：runtime 的 BotMailStore 天然满足，不反向依赖
 * runtime 层）。listMail 按新→旧返回（BotMailStore 口径）。
 */
export interface RouterMailSource {
  botIds(): readonly string[];
  listMail(botId: string, limit: number): readonly RouterMailItem[];
}

/* ---------------- watch probe (T-84 批九，G-60) ---------------- */

/**
 * 监视探针口：按目标读回当前内容（只读观察，不许有副作用）。
 * 装配侧注入实现（命令型目标必须经此口走沙箱执行面）；不注入
 * 探针时监视型自动化不被轮询（静默不跑，不假装在盯）。
 */
export type WatchProbeFn = (
  target: WatchTarget,
  ctx: { signal: AbortSignal },
) => Promise<WatchProbeOutcome>;

export interface LocalWatchProbeOptions {
  /** 单次读回字节顶（文件与网址共用）；超顶按探针失败处理，不截断硬凑。 */
  maxBytes?: number;
  /** 网址读回超时（毫秒）。 */
  fetchTimeoutMs?: number;
  /** fetch 注入（测试/装配代理用），缺省全局 fetch。 */
  fetchFn?: typeof fetch;
}

/**
 * 缺省本地探针：文件（fs 直读）＋网址（fetch，限用户自己配置的
 * 目标、间隔下限由触发校验把守）。**命令型目标一律返回不可用**
 * ——命令即代码执行，缺省路径不执行任何命令，必须由装配侧
 * 注入走沙箱的探针。
 */
export function createLocalWatchProbe(options: LocalWatchProbeOptions = {}): WatchProbeFn {
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? 15_000;
  const fetchFn = options.fetchFn ?? fetch;
  return async (target, { signal }) => {
    if (target.kind === "command") {
      return {
        ok: false,
        error: "watch-probe-unavailable: command targets require an injected probe (sandbox exec); the default probe never executes commands",
      };
    }
    if (target.kind === "file") {
      try {
        const info = await stat(target.path);
        if (!info.isFile()) return { ok: false, error: `watch-probe: not a file: ${target.path}` };
        if (info.size > maxBytes) {
          return { ok: false, error: `watch-probe: file exceeds ${maxBytes} bytes: ${target.path}` };
        }
        return { ok: true, text: await readFile(target.path, "utf8") };
      } catch (error) {
        return { ok: false, error: `watch-probe: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    try {
      const res = await fetchFn(target.url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(fetchTimeoutMs)]),
      });
      if (!res.ok) return { ok: false, error: `watch-probe: http ${res.status} for ${target.url}` };
      const text = await res.text();
      if (Buffer.byteLength(text, "utf8") > maxBytes) {
        return { ok: false, error: `watch-probe: response exceeds ${maxBytes} bytes: ${target.url}` };
      }
      return { ok: true, text };
    } catch (error) {
      return { ok: false, error: `watch-probe: ${error instanceof Error ? error.message : String(error)}` };
    }
  };
}

/** 单条重跑结果（Router.rerun）：失败码与 faces 错误面一一对位。 */
export type RouterRerunResult =
  | { ok: true }
  | {
      ok: false;
      code: "unknown-record" | "record-not-rerunnable" | "automation-gone" | "version-unavailable";
    };

/** 真有内容的成功回报（onReport 的载荷——「只报喜」的上呈面）。 */
export interface RouterReport {
  record: RouterRecord;
  text: string;
  orderId: string;
  automationId: string;
}

export interface RouterHooks {
  /** 每条裁决外报（装配侧接事件日志/持久化）；钩子抛错不回滚本层状态。 */
  onRecord?: (record: RouterRecord) => void;
  /** 只报喜：非 NO_REPLY 的成功回报才触发。 */
  onReport?: (report: RouterReport) => void;
}

export interface RouterOptions {
  store: AutomationStore;
  jobs: JobRegistry;
  dispatch: RouterDispatchFn;
  /** 预过滤（缺省：无规则无判定——规则放行全部；生产装配应注入真配置）。 */
  prefilter?: Prefilter;
  /** 合并窗口（缺省 30s 窗口／25 条上限）。 */
  coalescer?: EventCoalescer;
  mailSource?: RouterMailSource;
  /** 常驻驱动（可选）：start() 时以 tickIntervalMs 注册定频 tick。 */
  scheduler?: Scheduler;
  tickIntervalMs?: number;
  hooks?: RouterHooks;
  /**
   * 预运行审批 TTL（T-84 批七，U-6a）：requiresApproval 的自动化
   * 在 awaiting-approval 后此时长内未获确认即按未确认失败收尾。
   * 缺省 1_800_000（30 分钟，T-84 批三放长）——与 ApprovalGuard
   * 待批 TTL（双时钟第一只钟）同值同义；装配侧注入了自定义守卫
   * TTL 时应同值传入。
   */
  preapprovalTtlMs?: number;
  /**
   * 监视探针（T-84 批九，G-60）：注入才轮询监视型自动化；
   * 不注入＝监视型不被轮询（tick 里跳过，不落假记录）。
   */
  watchProbe?: WatchProbeFn;
  /** 监视快照存储（装配侧可注入以接持久化桥；缺省本层新建）。 */
  watchSnapshots?: WatchSnapshotStore;
  /** 单次探针超时（毫秒，缺省 30_000）：超时按探针失败处理。 */
  watchProbeTimeoutMs?: number;
  /**
   * 按目标语义判官（T-84 第二波批二十九，W2-29）：注入才有
   * 目标判噪——只判设了 goal 的自动化（渠道面分组后整批判、
   * watch 面 changed 后单条判）；未注入或未设 goal 时判噪层
   * 整段不存在，行为与未接线逐字一致。失败收敛分面：渠道面
   * fail-closed（与预过滤同向）、watch 面 fail-open（审批闸
   * 兜底），见 protocol §42。
   */
  goalJudge?: GoalJudge;
}

/** 在飞的预运行审批（确认/到期二选一落定，不悬挂）。 */
interface PendingPreapproval {
  automation: AutomationRecord;
  origin: RouterRecord["origin"];
  at: number;
  expiresAt: number;
  taskSuffix: string;
  inputRefs: string[];
  eventIds?: string[];
  /** 判噪留痕（W2-29）：待批由判噪后分派产生时随身携带，确认分派/到期收尾的记录续带。 */
  judge?: RouterJudgeTrail;
}

const RECORD_CAP = 1000;
const EVENT_EXCERPT_CHARS = 500;

export class Router {
  private readonly store: AutomationStore;
  private readonly jobs: JobRegistry;
  private readonly dispatch: RouterDispatchFn;
  private readonly prefilter: Prefilter;
  private readonly coalescer: EventCoalescer;
  private readonly mailSource: RouterMailSource | undefined;
  private readonly scheduler: Scheduler | undefined;
  private readonly tickIntervalMs: number;
  private readonly hooks: RouterHooks;
  private readonly preapprovalTtlMs: number;
  private readonly watchProbe: WatchProbeFn | undefined;
  private readonly watchSnapshots: WatchSnapshotStore;
  private readonly watchProbeTimeoutMs: number;
  private readonly goalJudge: GoalJudge | undefined;
  private readonly preapprovals = new Map<string, PendingPreapproval>();
  /** loopcont25: 配额 dropped 记录去重（automationId → 本地日）：
   * 日限额满后 due 每 tick（30s）都命中，逐 tick 落 dropped 会
   * 把 RECORD_CAP 的真实记录全挤掉；同一自动化同一天只落一条。 */
  private readonly quotaDropRecordedDay = new Map<string, string>();
  private readonly records: RouterRecord[] = [];
  private readonly lastMailId = new Map<string, number>();
  private orderCounter = 0;
  private recordCounter = 0;
  private eventCounter = 0;
  private cancelTick: (() => boolean) | null = null;

  constructor(options: RouterOptions) {
    this.store = options.store;
    this.jobs = options.jobs;
    this.dispatch = options.dispatch;
    this.prefilter = options.prefilter ?? new Prefilter();
    this.coalescer =
      options.coalescer ?? new EventCoalescer({ windowMs: 30_000, maxBatch: 25 });
    this.mailSource = options.mailSource;
    this.scheduler = options.scheduler;
    this.tickIntervalMs = options.tickIntervalMs ?? 30_000;
    this.hooks = options.hooks ?? {};
    this.preapprovalTtlMs = options.preapprovalTtlMs ?? 1_800_000;
    if (!Number.isFinite(this.preapprovalTtlMs) || this.preapprovalTtlMs <= 0) {
      throw new RangeError(`Router: preapprovalTtlMs must be positive, got ${this.preapprovalTtlMs}`);
    }
    this.watchProbe = options.watchProbe;
    this.watchSnapshots = options.watchSnapshots ?? new WatchSnapshotStore();
    this.goalJudge = options.goalJudge;
    this.watchProbeTimeoutMs = options.watchProbeTimeoutMs ?? 30_000;
    if (!Number.isFinite(this.watchProbeTimeoutMs) || this.watchProbeTimeoutMs <= 0) {
      throw new RangeError(`Router: watchProbeTimeoutMs must be positive, got ${this.watchProbeTimeoutMs}`);
    }
  }

  /* ---------------- resident drive ---------------- */

  /** 挂上 Scheduler 定频 tick（需构造时注入 scheduler）。重复 start 幂等。 */
  start(): void {
    if (!this.scheduler || this.cancelTick) return;
    this.cancelTick = this.scheduler.every("router/tick", this.tickIntervalMs, () => {
      void this.tick(Date.now()).catch(() => undefined);
    });
  }

  stop(): void {
    this.cancelTick?.();
    this.cancelTick = null;
  }

  /* ---------------- inputs ---------------- */

  /** 渠道事件入口：进合并窗口；攒满上限的批立即处理。 */
  ingest(event: PrefilterEvent): void {
    const batch = this.coalescer.push(event);
    if (batch) void this.processBatch(batch).catch(() => undefined);
  }

  /**
   * 一次推进（时刻注入）：收件箱拉新 → 合并窗口到期放行 →
   * schedule 型自动化到期分派。常驻形态由 start() 定频调用，
   * 测试/装配侧也可手动驱动。
   */
  async tick(now: number): Promise<void> {
    this.expirePreapprovals(now);
    this.pullMail();
    for (const batch of this.coalescer.drain(now)) {
      await this.processBatch(batch);
    }
    for (const automation of this.store.due(now)) {
      this.dispatchAutomation(automation, "schedule", now, {
        taskSuffix: "",
        inputRefs: [],
      });
    }
    await this.pollWatches(now);
  }

  /* ---------------- watch polling (T-84 批九，G-60) ---------------- */

  /** 监视快照存储（装配侧接持久化/观测桥的落点）。 */
  get snapshotStore(): WatchSnapshotStore {
    return this.watchSnapshots;
  }

  /**
   * 一轮监视轮询（tick 尾部驱动；也可由装配侧单独调用）：到期
   * 的监视型自动化逐个探针读回 → 快照面裁决（框架侧确定性
   * diff，不经模型）：首轮只立基线、无变化缺省静默（只进聚合
   * 计数，不落记录不触发）、变化才走 dispatchAutomation——
   * watch 型 requiresApproval 已被名册钉死，分派先落 awaiting-
   * approval、经 U-6a 生命周期确认才真跑；mode 口径与其它
   * 自动化同路（automation→unattended 装配链），触发类型不
   * 改变 mode 判定。探针失败不推进基线、只在错误状态翻转
   * （连续错误的首个）落一条 dropped 记录，其余静默计数——
   * 「为什么没动静」查聚合计数（snapshotStore.allStats）。
   */
  async pollWatches(now: number): Promise<void> {
    if (!this.watchProbe) return;
    const probe = this.watchProbe;
    const candidates = this.store
      .list({ enabledOnly: true })
      .filter((a) => a.trigger.type === "watch");
    for (const automation of candidates) {
      if (automation.trigger.type !== "watch") continue;
      const trigger = automation.trigger;
      const stats = this.watchSnapshots.stats(automation.id);
      const anchor = stats.lastPolledAt ?? automation.createdAt;
      if (now < anchor + trigger.intervalMinutes * 60_000) continue;
      let outcome: WatchProbeOutcome;
      try {
        outcome = await probe(trigger.target, {
          signal: AbortSignal.timeout(this.watchProbeTimeoutMs),
        });
      } catch (error) {
        outcome = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const observation = this.watchSnapshots.observe(automation.id, trigger.target, outcome, now);
      if (observation.kind === "error") {
        if (observation.consecutiveErrors === 1) {
          this.record({
            at: now,
            origin: "watch",
            automationId: automation.id,
            botId: automation.botId,
            userId: automation.userId,
            definitionVersion: automation.version ?? 1,
            decision: "dropped",
            reason: `watch-probe-error: ${observation.error}`,
          });
        }
        continue;
      }
      if (observation.kind === "baseline") continue;
      if (observation.kind === "unchanged" && !trigger.reportUnchanged) continue;
      const taskSuffix =
        observation.kind === "changed"
          ? `\n\n[Watch change detected] ${describeWatchTarget(trigger.target)}\n` +
            `- previous: sha256 ${observation.previous.hash.slice(0, 12)} · ${observation.previous.lineCount} lines · ${observation.previous.byteLength} bytes\n` +
            `- current: sha256 ${observation.snapshot.hash.slice(0, 12)} · ${observation.snapshot.lineCount} lines · ${observation.snapshot.byteLength} bytes\n` +
            `- diff (excerpt-based): +${observation.diff.addedLines}/-${observation.diff.removedLines} lines` +
            (observation.diff.firstChangedLine !== null
              ? `, first change at line ${observation.diff.firstChangedLine}`
              : "")
          : `\n\n[Watch poll] ${describeWatchTarget(trigger.target)}: no change detected ` +
            `(sha256 ${observation.snapshot.hash.slice(0, 12)} · ${observation.snapshot.lineCount} lines). ` +
            "This automation explicitly asked to be run on every poll, changed or not.";
      // 判噪层（W2-29）：只判 changed 且设了 goal 的监视（未注入
      // 判官时整段不存在）；reportUnchanged 的定时上报不判（用
      // 户显式要每轮都报）。基线已在 observe 时推进——判噪只决
      // 定分派与否，永不回滚基线，同一噪音不重判（protocol §42）。
      let judgeTrail: RouterJudgeTrail | undefined;
      // 停托管：目标判官走平台判官链，托管租户自动化不许烧平台
      // 钥判噪——跳过判官层（格式分类仍在），分派侧 BYOK 闸兜底。
      if (
        observation.kind === "changed" &&
        automation.goal &&
        this.goalJudge &&
        !automation.userId.startsWith("bw:")
      ) {
        const ref = watchTargetRef(trigger.target);
        const goalSnapshot = automation.goal.slice(0, 200);
        // 第一层·确定性格式分类：摘录任一侧被截断时不适用（摘录
        // 不是全文，格式结论不可靠），跳过直达判官。
        if (!observation.previous.excerptTruncated && !observation.snapshot.excerptTruncated) {
          const noise = classifyFormatNoise(
            observation.previous.excerpt,
            observation.snapshot.excerpt,
            automation.goal,
          );
          if (noise.noise) {
            this.record({
              at: now,
              origin: "watch",
              automationId: automation.id,
              botId: automation.botId,
              userId: automation.userId,
              definitionVersion: automation.version ?? 1,
              decision: "dropped",
              reason: `format-noise: ${noise.pattern}`,
              judge: {
                layer: "format",
                verdicts: [{ ref, relevant: false, reason: noise.pattern ?? "format-noise" }],
              },
            });
            continue;
          }
        }
        // 第二层·目标判官（单条）：irrelevant 落 dropped 不分派；
        // 抛错/漏判 fail-open 照常分派＋degraded 留痕——watch 是
        // 用户亲手钉的目标且 requiresApproval 钉死、审批闸兜底，
        // 判官故障不许静默吞掉用户盯防的变化。
        const judgeText =
          `[Watch change] ${describeWatchTarget(trigger.target)}\n` +
          `diff: +${observation.diff.addedLines}/-${observation.diff.removedLines} lines\n` +
          `--- previous excerpt ---\n${observation.previous.excerpt}\n` +
          `--- current excerpt ---\n${observation.snapshot.excerpt}`;
        try {
          const verdicts = await this.goalJudge(automation.goal, [
            { ref, subject: describeWatchTarget(trigger.target), text: judgeText },
          ]);
          const verdict = verdicts.get(ref);
          if (verdict && !verdict.relevant) {
            this.record({
              at: now,
              origin: "watch",
              automationId: automation.id,
              botId: automation.botId,
              userId: automation.userId,
              definitionVersion: automation.version ?? 1,
              decision: "dropped",
              reason: `goal-judge-drop: ${verdict.reason}`,
              judge: {
                layer: "goal",
                goal: goalSnapshot,
                verdicts: [{ ref, relevant: false, reason: verdict.reason }],
              },
            });
            continue;
          }
          judgeTrail = verdict
            ? {
                layer: "goal",
                goal: goalSnapshot,
                verdicts: [{ ref, relevant: true, reason: verdict.reason }],
              }
            : {
                layer: "goal",
                goal: goalSnapshot,
                degraded: true,
                verdicts: [
                  { ref, relevant: true, reason: "goal-judge-no-verdict: reported anyway (watch fail-open)" },
                ],
              };
        } catch (error) {
          const message = (error instanceof Error ? error.message : String(error)).slice(0, 200);
          judgeTrail = {
            layer: "goal",
            goal: goalSnapshot,
            degraded: true,
            verdicts: [
              { ref, relevant: true, reason: `goal-judge-error: reported anyway (watch fail-open): ${message}` },
            ],
          };
        }
      }
      this.dispatchAutomation(automation, "watch", now, {
        taskSuffix,
        inputRefs: [watchTargetRef(trigger.target)],
        ...(judgeTrail ? { judge: judgeTrail } : {}),
      });
    }
  }

  /* ---------------- pre-run approval lifecycle (U-6a) ---------------- */

  /** 当前在飞的预运行审批（观测/装配面用）。 */
  pendingPreapprovals(): { automationId: string; at: number; expiresAt: number }[] {
    return [...this.preapprovals.values()].map((pending) => ({
      automationId: pending.automation.id,
      at: pending.at,
      expiresAt: pending.expiresAt,
    }));
  }

  /**
   * 预运行审批获确认（装配侧审批流的落点）：TTL 内确认才走
   * tryFire＋分派；无此待批或已过期落定返回 false。过期未确认的
   * 不在此处补发——它们已在 expirePreapprovals 按 failed 收尾。
   */
  confirmPreapproval(automationId: string, now: number): boolean {
    const pending = this.preapprovals.get(automationId);
    if (!pending) return false;
    if (now > pending.expiresAt) {
      this.expirePreapprovals(now);
      return false;
    }
    this.preapprovals.delete(automationId);
    // loopcont25: 确认时复核现行定义——待批期间自动化被删/停用/
    // 改版（prompt/trigger/requiresApproval 变更升版）时，旧审批
    // 不许拿旧 prompt 执行，也不许替新定义背书。落 failed 留痕。
    const current = this.store.get(automationId);
    if (
      !current ||
      !current.enabled ||
      (current.version ?? 1) !== (pending.automation.version ?? 1)
    ) {
      this.record({
        at: now,
        origin: pending.origin,
        automationId,
        botId: pending.automation.botId,
        userId: pending.automation.userId,
        definitionVersion: pending.automation.version ?? 1,
        decision: "failed",
        reason:
          "unattended-preapproval-stale: automation was removed, disabled, or edited while awaiting approval; the task body was not executed",
      });
      return false;
    }
    this.fireAndDispatch(current, pending.origin, now, {
      taskSuffix: pending.taskSuffix,
      inputRefs: pending.inputRefs,
      ...(pending.eventIds ? { eventIds: pending.eventIds } : {}),
      ...(pending.judge ? { judge: pending.judge } : {}),
    });
    return true;
  }

  /**
   * 预运行审批到期收尾（U-6a）：超过 TTL 未确认的待批一律记
   * failed（码 unattended-preapproval-unconfirmed），任务体零执
   * 行。tick 每次推进时调用；装配侧也可单独驱动。
   */
  expirePreapprovals(now: number): void {
    for (const [automationId, pending] of [...this.preapprovals]) {
      if (now <= pending.expiresAt) continue;
      this.preapprovals.delete(automationId);
      this.record({
        at: now,
        origin: pending.origin,
        automationId: pending.automation.id,
        botId: pending.automation.botId,
        userId: pending.automation.userId,
        definitionVersion: pending.automation.version ?? 1,
        ...(pending.eventIds ? { eventIds: pending.eventIds } : {}),
        ...(pending.judge ? { judge: pending.judge } : {}),
        decision: "failed",
        reason:
          "unattended-preapproval-unconfirmed: pre-run approval was not confirmed within the pending TTL; the task body was not executed",
      });
      // once 调度顺手退役（T-216）：待批过期后若不退役，due 每
      // tick 都会再把它捞起、反复落 awaiting-approval 记录。退役
      // 失败不许中断过期收尾（吞错，与钩子故障纪律同向）。
      // loopcont25: 非 once 的 schedule 型同样要消费掉这一期——
      // 此前 lastFiredAt 不推进，过期后下一 tick 立刻重新 due、
      // 重新待批、再过期，无限循环且永不执行。过期即本期作废，
      // 锚点推进到 now，下一期按 interval/daily/cron 正常排。
      // 以现行记录为准（待批期间可能已被改/删/停用）。
      const current = this.store.get(automationId);
      const trigger = current?.trigger;
      if (trigger?.type === "schedule") {
        try {
          if (trigger.schedule.kind === "once") {
            this.store.update(automationId, { enabled: false });
          } else {
            this.store.update(automationId, { lastFiredAt: now });
          }
        } catch {
          // 退役/推进失败不回滚过期收尾；记录仍在，下轮 tick 会再试。
        }
      }
    }
  }

  /**
   * event 型自动化的事件面：装配侧把内核事件翻译到这里。
   * T-31 F6 起与渠道事件同路：先进合并窗口、再过两层预过滤，
   * 命中 event 型自动化才分派——事件洪流不再逐条直达唤醒
   * （窗口时长由装配注入的 coalescer 决定，需要即时性的装配
   * 可给 0 窗口，但预过滤不许绕）。
   */
  notifyEvent(
    kind: AutomationEventKind,
    ctx: { botId?: string; userId?: string; summary?: string; at?: number } = {},
  ): void {
    const now = ctx.at ?? Date.now();
    this.eventCounter += 1;
    this.ingest({
      id: `kernel-event-${this.eventCounter}`,
      source: "kernel-event",
      ...(ctx.botId !== undefined ? { botId: ctx.botId } : {}),
      ...(ctx.userId !== undefined ? { userId: ctx.userId } : {}),
      subject: kind,
      text: ctx.summary ?? "",
      at: now,
      ref: `event:${kind}`,
    });
  }

  /** 强制处理合并窗口内全部在攒事件（关停/排空用）。 */
  async flush(): Promise<void> {
    for (const batch of this.coalescer.flush()) {
      await this.processBatch(batch);
    }
  }

  listRecords(filter: { automationId?: string; decision?: RouterDecision } = {}): RouterRecord[] {
    return this.records
      .filter((r) => (filter.automationId ? r.automationId === filter.automationId : true))
      .filter((r) => (filter.decision ? r.decision === filter.decision : true))
      .map((r) => ({ ...r }));
  }

  /**
   * 单条重跑（T-84 批二十二，FM-13 设计条目）：版本二选一必须
   * 显式——`original` 用原记录触发当时的定义快照跑，`current`
   * 用名册现行定义跑；选了哪版写进分派单的触发说明（留痕），
   * 新运行自成一条记录、不覆盖原记录。执行不新开旁路：原样走
   * dispatchAutomation 全治理路径——requiresApproval 的定义先
   * 落 awaiting-approval 等确认，记账/限额/disabled 在 tryFire
   * 一处关裁决（dropped 留痕）。批量重跑不在此面（RK-02 红线：
   * 无整堆放行构造，本方法一次只处理一条记录）。
   *
   * 失败码如实分立：记录不在册（unknown-record）、记录无自动
   * 化归属（record-not-rerunnable）、自动化已被删（automation-
   * gone）、绑原始版但版本无从考（记录未打版或快照已被淘汰，
   * version-unavailable）——不许以现行定义静默顶替原始版。
   */
  rerun(recordId: string, bind: "original" | "current", now: number): RouterRerunResult {
    const record = this.records.find((r) => r.id === recordId);
    if (!record) return { ok: false, code: "unknown-record" };
    if (!record.automationId) return { ok: false, code: "record-not-rerunnable" };
    const current = this.store.get(record.automationId);
    if (!current) return { ok: false, code: "automation-gone" };
    let definition: AutomationRecord;
    let boundVersion: number;
    if (bind === "current") {
      definition = current;
      boundVersion = current.version ?? 1;
    } else {
      if (record.definitionVersion === undefined) return { ok: false, code: "version-unavailable" };
      const snapshot = this.store.snapshotOf(record.automationId, record.definitionVersion);
      if (!snapshot) return { ok: false, code: "version-unavailable" };
      definition = snapshot;
      boundVersion = record.definitionVersion;
    }
    this.dispatchAutomation(definition, record.origin, now, {
      taskSuffix: `\n\n[Rerun of record ${record.id}; bound to the ${bind} definition (v${boundVersion}).]`,
      inputRefs: record.eventIds?.length ? record.eventIds.map((id) => `event:${id}`) : [],
      ...(record.eventIds ? { eventIds: record.eventIds } : {}),
    });
    return { ok: true };
  }

  /* ---------------- internals ---------------- */

  private pullMail(): void {
    if (!this.mailSource) return;
    for (const botId of this.mailSource.botIds()) {
      const seen = this.lastMailId.get(botId) ?? 0;
      const fresh = this.mailSource
        .listMail(botId, 50)
        .filter((item) => item.id > seen)
        .sort((a, b) => a.id - b.id);
      for (const item of fresh) {
        this.lastMailId.set(botId, item.id);
        const at = Date.parse(item.at);
        this.ingest({
          id: `mail-${botId}-${item.id}`,
          source: "mail",
          botId,
          from: item.from,
          subject: item.subject,
          text: item.body,
          at: Number.isFinite(at) ? at : 0,
          ref: `mail:${botId}/${item.id}`,
        });
      }
    }
  }

  private async processBatch(batch: CoalesceBatch): Promise<void> {
    // 批次按 coalescer 键（source|botId|from）成组，同批同源：
    // 记录的 origin 随源走（kernel-event 批记 event，其余记 channel）。
    const batchOrigin: RouterRecord["origin"] =
      batch.events[0]?.source === "kernel-event" ? "event" : "channel";
    const { wake, verdicts } = await this.prefilter.evaluate(batch.events);
    for (const verdict of verdicts) {
      if (verdict.decision === "drop") {
        this.record({
          at: batch.lastAt,
          origin: batchOrigin,
          decision: "dropped",
          reason: verdict.reason,
          eventIds: [verdict.eventId],
        });
      }
    }
    // 放行事件按命中的自动化分组，一组一单：渠道事件命中
    // webhook 型自动化；kernel-event 命中同名 event 型自动化
    // （userId 语义沿旧 notifyEvent：事件带了 userId 才过滤）。
    const byAutomation = new Map<string, { automation: AutomationRecord; events: PrefilterEvent[] }>();
    for (const event of wake) {
      const candidates = this.store.list({
        enabledOnly: true,
        ...(event.botId ? { botId: event.botId } : {}),
      });
      const matches =
        event.source === "kernel-event"
          ? candidates.filter(
              (a) =>
                a.trigger.type === "event" &&
                a.trigger.event === event.subject &&
                (event.userId === undefined || a.userId === event.userId),
            )
          : candidates.filter((a) => a.trigger.type === "webhook");
      if (!matches.length) {
        this.record({
          at: event.at,
          origin: event.source === "kernel-event" ? "event" : "channel",
          ...(event.botId ? { botId: event.botId } : {}),
          decision: "dropped",
          reason:
            event.source === "kernel-event"
              ? "no-automation: no enabled event automation for this bot and event kind"
              : "no-automation: no enabled webhook automation for this bot",
          eventIds: [event.id],
        });
        continue;
      }
      for (const automation of matches) {
        const group = byAutomation.get(automation.id) ?? { automation, events: [] };
        group.events.push(event);
        byAutomation.set(automation.id, group);
      }
    }
    for (const { automation, events } of byAutomation.values()) {
      // 目标判噪（W2-29）：分组之后、分派之前逐自动化整批判——
      // 判词是 goal-relative 的，只能在知道命中哪条自动化后判。
      // 未注入判官/未设 goal 时整段不存在（judgeChannelEvents
      // 原样返回）。被判掉的事件已在判噪方法内逐条落 dropped
      // 记录；全组被判掉返回 null、不进分派。
      const judged = await this.judgeChannelEvents(automation, events, batchOrigin, batch.lastAt);
      if (!judged) continue;
      const kept = judged.events;
      const judgeCtx = judged.judge ? { judge: judged.judge } : {};
      if (kept[0]?.source === "kernel-event") {
        const lines = kept
          .map((e) => `[Triggering event] ${e.subject}${e.text ? `: ${e.text}` : ""}`)
          .join("\n");
        this.dispatchAutomation(automation, "event", batch.lastAt, {
          taskSuffix: `\n\n${lines}`,
          inputRefs: kept.map((e) => e.ref ?? `event:${e.id}`),
          eventIds: kept.map((e) => e.id),
          ...judgeCtx,
        });
        continue;
      }
      const summary = kept
        .map(
          (e) =>
            `- [${e.source}]${e.from ? ` from ${e.from}` : ""}${e.subject ? ` — ${e.subject}` : ""}: ${e.text.slice(0, EVENT_EXCERPT_CHARS)}`,
        )
        .join("\n");
      this.dispatchAutomation(automation, "channel", batch.lastAt, {
        taskSuffix: `\n\n[New ${kept.length === 1 ? "item" : "items"} to look at]\n${summary}`,
        inputRefs: kept.map((e) => e.ref ?? `event:${e.id}`),
        eventIds: kept.map((e) => e.id),
        ...judgeCtx,
      });
    }
  }

  /**
   * 渠道面目标判噪（W2-29）：整组一次判官调用。收敛口径＝
   * fail-closed（与两层预过滤同向：渠道是洪流面，不确定就不
   * 唤醒）——判 irrelevant 逐条 dropped（goal-judge-drop:)、
   * 漏判逐条 dropped（goal-judge-no-verdict:)、判官抛错整组
   * dropped（goal-judge-error:)。放行的事件带判词留痕进分派。
   * 返回 null＝全组被判掉（记录已落）；未设 goal/未注入判官
   * 时原样返回全部事件、无 judge 字段。
   */
  private async judgeChannelEvents(
    automation: AutomationRecord,
    events: PrefilterEvent[],
    origin: RouterRecord["origin"],
    at: number,
  ): Promise<{ events: PrefilterEvent[]; judge?: RouterJudgeTrail } | null> {
    const goal = automation.goal;
    // 停托管：同 watch 面——托管租户不烧平台判官钥，跳过判噪。
    if (!goal || !this.goalJudge || automation.userId.startsWith("bw:")) return { events };
    const goalSnapshot = goal.slice(0, 200);
    const dropRecord = (event: PrefilterEvent, reason: string, judge: RouterJudgeTrail): void => {
      this.record({
        at,
        origin,
        automationId: automation.id,
        botId: automation.botId,
        userId: automation.userId,
        definitionVersion: automation.version ?? 1,
        decision: "dropped",
        reason,
        eventIds: [event.id],
        judge,
      });
    };
    let verdicts: ReadonlyMap<string, { relevant: boolean; reason: string }>;
    try {
      verdicts = await this.goalJudge(
        goal,
        events.map((e) => ({ ref: e.id, subject: e.subject ?? "", text: e.text })),
      );
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 200);
      for (const event of events) {
        dropRecord(event, `goal-judge-error: ${message}`, {
          layer: "goal",
          goal: goalSnapshot,
          degraded: true,
          verdicts: [{ ref: event.id, relevant: false, reason: message }],
        });
      }
      return null;
    }
    const kept: PrefilterEvent[] = [];
    const keptVerdicts: RouterJudgeTrail["verdicts"] = [];
    for (const event of events) {
      const verdict = verdicts.get(event.id);
      if (verdict?.relevant) {
        kept.push(event);
        keptVerdicts.push({ ref: event.id, relevant: true, reason: verdict.reason });
        continue;
      }
      if (verdict) {
        dropRecord(event, `goal-judge-drop: ${verdict.reason}`, {
          layer: "goal",
          goal: goalSnapshot,
          verdicts: [{ ref: event.id, relevant: false, reason: verdict.reason }],
        });
      } else {
        dropRecord(event, "goal-judge-no-verdict: goal judge returned no verdict for this event", {
          layer: "goal",
          goal: goalSnapshot,
          verdicts: [{ ref: event.id, relevant: false, reason: "no verdict" }],
        });
      }
    }
    if (!kept.length) return null;
    return {
      events: kept,
      judge: { layer: "goal", goal: goalSnapshot, verdicts: keptVerdicts },
    };
  }

  private dispatchAutomation(
    automation: AutomationRecord,
    origin: RouterRecord["origin"],
    now: number,
    ctx: { taskSuffix: string; inputRefs: string[]; eventIds?: string[]; judge?: RouterJudgeTrail },
  ): void {
    const base = {
      at: now,
      origin,
      automationId: automation.id,
      botId: automation.botId,
      userId: automation.userId,
      definitionVersion: automation.version ?? 1,
      ...(ctx.eventIds ? { eventIds: ctx.eventIds } : {}),
      ...(ctx.judge ? { judge: ctx.judge } : {}),
    };
    if (automation.requiresApproval) {
      // 预审批：只登记待批，不分派、不消耗触发记账——审批流在装配
      // 侧，经 confirmPreapproval 落点；超 TTL 未确认由
      // expirePreapprovals 按 failed 收尾（U-6a，不许悬挂）。同一
      // 自动化已有待批时不刷新到期（反复触发不许把失败无限推迟）。
      // loopcont25: 同一待批的重复命中不重复落 awaiting 记录——
      // schedule 型待批期间 due 每 tick 以同一 taskSuffix 命中，
      // 此前 30min TTL 内落 ~60 条同义记录挤占 RECORD_CAP。
      // 不同 taskSuffix（显式 rerun / 新的 watch 变化）是新事实，
      // 照常落记录；待批本体仍不刷新到期。
      const existingPending = this.preapprovals.get(automation.id);
      if (!existingPending || existingPending.taskSuffix !== ctx.taskSuffix) {
        this.record({ ...base, decision: "awaiting-approval", reason: "automation requires pre-run approval" });
      }
      if (!existingPending) {
        this.preapprovals.set(automation.id, {
          automation,
          origin,
          at: now,
          expiresAt: now + this.preapprovalTtlMs,
          taskSuffix: ctx.taskSuffix,
          inputRefs: ctx.inputRefs,
          ...(ctx.eventIds ? { eventIds: ctx.eventIds } : {}),
          ...(ctx.judge ? { judge: ctx.judge } : {}),
        });
      }
      return;
    }
    this.fireAndDispatch(automation, origin, now, ctx);
  }

  /** 触发记账＋分派（预审批确认后与直达触发共用此一路）。 */
  private fireAndDispatch(
    automation: AutomationRecord,
    origin: RouterRecord["origin"],
    now: number,
    ctx: { taskSuffix: string; inputRefs: string[]; eventIds?: string[]; judge?: RouterJudgeTrail },
  ): void {
    const base = {
      at: now,
      origin,
      automationId: automation.id,
      botId: automation.botId,
      userId: automation.userId,
      definitionVersion: automation.version ?? 1,
      ...(ctx.eventIds ? { eventIds: ctx.eventIds } : {}),
      ...(ctx.judge ? { judge: ctx.judge } : {}),
    };
    if (!this.store.tryFire(automation.id, now)) {
      // loopcont25: 同一自动化同一天只落一条 quota dropped
      // （due 每 tick 重命中不刷屏挤记录）；触发尝试本身照常，
      // 次日限额重置后自然放行。
      const day = new Date(now).toDateString();
      if (this.quotaDropRecordedDay.get(automation.id) !== day) {
        this.quotaDropRecordedDay.set(automation.id, day);
        this.record({
          ...base,
          decision: "dropped",
          reason: "quota: daily trigger limit reached or automation disabled",
        });
      }
      return;
    }
    const order: DispatchOrder = {
      id: `route-${++this.orderCounter}`,
      targetBotId: automation.botId,
      task: `${automation.prompt}\n\n${NO_REPLY_INSTRUCTION}${ctx.taskSuffix}`,
      inputRefs: ctx.inputRefs,
      acceptance: [],
      budget: {},
      // 推演预算随单（T-234 D5）：记录上的主体档位参数进触发 run。
      ...(automation.deductionBudget
        ? { deductionBudget: automation.deductionBudget }
        : {}),
    };
    const handle = this.jobs.submit<RouterWorkerResult>({
      owner: automation.userId,
      run: ({ signal }) =>
        this.dispatch(order, { signal, ownerUserId: automation.userId, automationId: automation.id }),
      meta: { automationId: automation.id, orderId: order.id },
    });
    this.record({ ...base, decision: "dispatched", reason: "dispatched to worker", orderId: order.id, jobId: handle.id });
    void handle.completion.then((job) => {
      this.settle(base, order, job.state, job.result, job.error);
    });
  }

  private settle(
    base: Omit<RouterRecord, "id" | "decision" | "reason">,
    order: DispatchOrder,
    state: string,
    result: RouterWorkerResult | undefined,
    error: unknown,
  ): void {
    const at = Date.now();
    if (state !== "done" || !result) {
      this.record({
        ...base,
        at,
        decision: "failed",
        reason: `worker job ${state}${error instanceof Error ? `: ${error.message}` : ""}`,
        orderId: order.id,
      });
      return;
    }
    if (result.status !== "completed") {
      this.record({
        ...base,
        at,
        decision: "failed",
        reason: result.error || `worker returned ${result.status}`,
        orderId: order.id,
        // 原因码补传（W2-09）：worker 结果带了码才落——它是诊
        // 断通道 2 的定案证据，缺码时诊断自动落文本/地板通道。
        ...(result.reasonCode ? { reasonCode: result.reasonCode } : {}),
      });
      return;
    }
    const text = (result.text ?? "").trim();
    const verdict = parseNoReply(text);
    if (verdict.noReply) {
      this.record({ ...base, at, decision: "silent", reason: verdict.reason || "worker reported nothing worth reporting", orderId: order.id });
      return;
    }
    if (!text) {
      this.record({ ...base, at, decision: "silent", reason: "worker completed with an empty report", orderId: order.id });
      return;
    }
    const record = this.record({ ...base, at, decision: "reported", reason: "worker reported findings", orderId: order.id });
    try {
      this.hooks.onReport?.({ record, text, orderId: order.id, automationId: record.automationId ?? "" });
    } catch {
      // 上呈钩子故障不回滚已落的记录（事实源优先）。
    }
  }

  private record(input: Omit<RouterRecord, "id">): RouterRecord {
    const record: RouterRecord = { ...input, id: `router-${++this.recordCounter}` };
    // 失败自诊断（W2-09）：落账中央计算——诊断是记录的事实，
    // 不许各呈现面各算一份。分类器自带适用门（非失败记录回
    // undefined、字段恒缺省）；ctx 全部取落账时点快照值（名
    // 册现行记录/当日计数与上限/监视聚合），证据自证不依赖
    // 事后重读。诊断计算抛错只丢诊断、永不丢记录（R-4）。
    if (record.diagnosis === undefined) {
      try {
        const automation = record.automationId ? this.store.get(record.automationId) : undefined;
        const diagnosis = diagnoseFailure(record, {
          ...(automation ? { automation } : {}),
          ...(record.userId !== undefined
            ? { dailyTriggerCount: this.store.dailyTriggerCount(record.userId, record.at) }
            : {}),
          dailyTriggerLimit: this.store.limitValues.maxDailyTriggersPerUser,
          ...(record.automationId ? { watchStats: this.watchSnapshots.stats(record.automationId) } : {}),
        });
        if (diagnosis) record.diagnosis = diagnosis;
      } catch {
        // 诊断是增值面：失败只丢诊断本身，记录照常落账外报。
      }
    }
    this.records.push(record);
    if (this.records.length > RECORD_CAP) this.records.splice(0, this.records.length - RECORD_CAP);
    try {
      this.hooks.onRecord?.({ ...record });
    } catch {
      // 记账钩子故障不回滚本层状态（与 AutomationStore 同纪律）。
    }
    return record;
  }
}
