// 运行时内存卫士（批 11）：本地模型计划（models.ts）的第二道闸——
// 计划层按总内存做静态预算，本层在运行时盯空闲内存水位，水位持续
// 危急时沿预先排好的降级梯子逐级下行（本地大模型 → 本地小模型 →
// 云端 BYO → 无可用），可见性口径与全框架降级纪律同调（降级
// 必须可见、gateway/degraded 入账）：
// 梯子恒以 unavailable 级收尾（终局不许缺席）、每次不在初始级落地
// 都产出一条 TierSwitchRecord 明示入账（初始解析一条＋每次降档一条，
// 入账本身是装配侧的接线活，本层只产出记录并经 onSwitch 回报）。
//
// 只降不升（v1 口径，钉死）：水位恢复后保持当前级，不自动回升——
// 回升属新会话/人工决策，避免水位在阈值附近抖动时反复横跳
// （模型反复加载/卸载的代价远高于一次降档）。tick 是纯状态机推进：
// 除注入的 sampler/now/onSwitch 外无 I/O、不碰 EventLog。

import type { CategoryPlan, ModelCategory, PlannedModel } from "./models.js";
import type { MachineSnapshot } from "./probe.js";
import { isNonNegativeFinite, isPositiveFinite } from "./value-checks.js"; /* D120 */
import { objectFreeze } from "./object-freeze.js"; /* D220 */

export type GuardRungKind = "local" | "cloud-byo" | "unavailable";
export interface GuardRung {
  readonly id: string; // local＝模型 tag；cloud＝"cloud-byo"；terminal＝"unavailable"
  readonly kind: GuardRungKind;
  readonly label: string; // 人话标签（前端/日志可见）
  readonly model: PlannedModel | null; // 仅 local 级非空
}
export interface TierSwitchRecord {
  readonly category: ModelCategory;
  readonly from: GuardRung | null; // initial 时为 null
  readonly to: GuardRung;
  readonly reason: "initial" | "plan-empty" | "memory-critical";
  readonly freeRatio: number | null;
  readonly at: number;
}
export interface MemoryReading {
  readonly freeRamGB: number;
  readonly totalRamGB: number;
}
export type MemorySampler = () => MemoryReading;
export interface LocalModelGuardOptions {
  readonly plan: CategoryPlan;
  readonly snapshot: MachineSnapshot;
  readonly cloudAvailable: boolean;
  readonly sampler: MemorySampler;
  readonly onSwitch?: (record: TierSwitchRecord) => void;
  readonly warnFreeRatio?: number; // 缺省 0.25
  readonly criticalFreeRatio?: number; // 缺省 0.12；snapshot.noSwap 时缺省抬到 0.20（无 swap 无缓冲、掉空闲即逼近 OOM）
  readonly sustainSamples?: number; // 缺省 3
  readonly now?: () => number; // 缺省 Date.now
}

/**
 * 水位阈值（v1 经验口径，出处：批 11 运行时卫士定版的经验值，非
 * 实测标定）：空闲比例低于 warn 先亮黄、低于 critical 亮红并开始
 * 累计降档样本。warn 缺省 0.25＝只剩四分之一空闲即预警；critical
 * 缺省 0.12＝只剩约八分之一空闲、本地模型随时可能把系统推向 OOM。
 */
export const DEFAULT_WARN_FREE_RATIO = 0.25;
/** 水位危急线缺省值（有 swap 兜底时，见 DEFAULT_WARN_FREE_RATIO 注释）。 */
export const DEFAULT_CRITICAL_FREE_RATIO = 0.12;
/**
 * 无 swap 时的危急线缺省抬升值：没有 swap 就没有缓冲垫，空闲掉到
 * 五分之一以下即按逼近 OOM 处理，故 critical 从 0.12 抬到 0.20；
 * 仅在调用方未显式给 criticalFreeRatio 时生效。
 */
export const DEFAULT_CRITICAL_FREE_RATIO_NO_SWAP = 0.2;
/**
 * 降档持续样本数缺省值（v1 经验口径）：单次尖峰不降档，须连续 3 次
 * 采样都危急才降一级，滤掉瞬时抖动、又不至于拖太久。
 */
export const DEFAULT_SUSTAIN_SAMPLES = 3;

/** 阈值入参消毒：非正有限数视为未给、用缺省（坏配置不许把水位线画到无意义处）。 */
function resolveRatio(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 && value < 1
    ? value
    : fallback;
}

function resolveSustain(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_SUSTAIN_SAMPLES;
}

export class LocalModelGuard {
  private readonly plan: CategoryPlan;
  private readonly sampler: MemorySampler;
  private readonly onSwitch: ((record: TierSwitchRecord) => void) | undefined;
  private readonly now: () => number;
  private readonly warnFreeRatio: number;
  private readonly criticalFreeRatio: number;
  private readonly sustainSamples: number;
  private readonly rungList: readonly GuardRung[];
  private readonly initial: TierSwitchRecord;
  private currentIndex = 0;
  private consecutiveCritical = 0;
  private lastLevel: "ok" | "warn" | "critical" = "ok";

  constructor(options: LocalModelGuardOptions) {
    this.plan = options.plan;
    this.sampler = options.sampler;
    this.onSwitch = options.onSwitch;
    this.now = options.now ?? Date.now;
    this.warnFreeRatio = resolveRatio(options.warnFreeRatio, DEFAULT_WARN_FREE_RATIO);
    this.criticalFreeRatio = resolveRatio(
      options.criticalFreeRatio,
      options.snapshot.noSwap
        ? DEFAULT_CRITICAL_FREE_RATIO_NO_SWAP
        : DEFAULT_CRITICAL_FREE_RATIO,
    );
    this.sustainSamples = resolveSustain(options.sustainSamples);

    // 级序（钉死）：plan.candidates 顺序逐个成 local 级 → 有云时加
    // cloud-byo 级 → 恒以 unavailable 级收尾（永远可用、永不缺席）。
    const rungs: GuardRung[] = [];
    for (const candidate of options.plan.candidates) {
      rungs.push(
        objectFreeze({
          id: candidate.model.tag,
          kind: "local" as const,
          label: `本地模型 ${candidate.model.name}（${candidate.model.tag}）`,
          model: candidate,
        }),
      );
    }
    if (options.cloudAvailable) {
      rungs.push(
        objectFreeze({
          id: "cloud-byo",
          kind: "cloud-byo" as const,
          label: "云端模型（用户自带密钥）",
          model: null,
        }),
      );
    }
    rungs.push(
      objectFreeze({
        id: "unavailable",
        kind: "unavailable" as const,
        label: "无可用模型（本地与云端均不可用）",
        model: null,
      }),
    );
    this.rungList = objectFreeze(rungs);

    // 初始解析（预检阶段）：current＝首级；plan 为空时首级天然落到
    // cloud-byo（有云）或 unavailable，reason 如实记 plan-empty。
    const planEmpty =
      options.plan.needsFallback || options.plan.candidates.length === 0;
    this.currentIndex = 0;
    this.initial = objectFreeze({
      category: options.plan.cat,
      from: null,
      to: this.rungList[0]!,
      reason: planEmpty ? ("plan-empty" as const) : ("initial" as const),
      freeRatio: null,
      at: this.now(),
    });
  }

  rungs(): readonly GuardRung[] {
    return this.rungList;
  }

  current(): GuardRung {
    return this.rungList[this.currentIndex]!;
  }

  initialRecord(): TierSwitchRecord {
    return this.initial;
  }

  level(): "ok" | "warn" | "critical" {
    return this.lastLevel;
  }

  tick(): TierSwitchRecord | null {
    let reading: MemoryReading;
    try {
      reading = this.sampler();
    } catch {
      // 采样失败＝无读数：不崩、不改水位、不动连续计数。
      return null;
    }
    // 坏读数（total 非正有限数，或 free 非非负有限数）同样按无读数处理。
    if (
      !reading ||
      !isPositiveFinite(reading.totalRamGB) ||
      !isNonNegativeFinite(reading.freeRamGB)
    ) {
      return null;
    }
    const freeRatio = reading.freeRamGB / reading.totalRamGB;
    this.lastLevel =
      freeRatio < this.criticalFreeRatio
        ? "critical"
        : freeRatio < this.warnFreeRatio
          ? "warn"
          : "ok";
    if (this.lastLevel !== "critical") {
      this.consecutiveCritical = 0;
      return null;
    }
    this.consecutiveCritical += 1;
    if (this.consecutiveCritical < this.sustainSamples) return null;
    const from = this.current();
    // 已落 cloud-byo/unavailable：不再降（梯子只剩终局或已在云端），
    // 水位仍如实反映在 level()；计数不清零也无妨——kind 守卫恒挡住。
    if (from.kind !== "local") return null;
    const next = this.rungList[this.currentIndex + 1];
    if (!next) return null;
    this.currentIndex += 1;
    this.consecutiveCritical = 0;
    const record: TierSwitchRecord = objectFreeze({
      category: this.plan.cat,
      from,
      to: next,
      reason: "memory-critical" as const,
      freeRatio,
      at: this.now(),
    });
    // 先回报装配侧（入账/明示），再把记录交还调用方。
    this.onSwitch?.(record);
    return record;
  }
}
