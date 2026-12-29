// 硬件探测（批 11）：本地模型档位与计划（models.ts）只认一份机器快照，
// 本文件负责生产快照——把「这台机器有多大内存、几个核、有没有 swap、
// 有没有可用的 GPU」收敛成一个纯数据形状，探测细节不许漏到计划层。
// 口径（诚实，钉死）：
// - 内存/CPU 只用 node:os（totalmem/freemem/cpus/platform/arch），零新依赖。
// - GPU：本类只认注入的 detectGpu 钩子（钩子缺席/失败恒 unknown，
//   不许拿猜测的显存数去影响档位）。P-五13 起装配缺省注入实测钩子
//   （gpu-detect.ts：nvidia-smi / sysfs），fitTier 双路判档（RAM 与
//   实测显存取较优，见 models.ts）；钩子给不出可信事实时回落
//   unknown、判档与 v1 纯 RAM 口径逐字一致。
// - swap 在 node:os 里没有读取口：缺省不可得 → swapGB = null；装配侧
//   可注入 detectSwapGB 钩子（如将来按平台读 /proc 或系统 API）给出数值。
// - noSwap 是派生量、不是独立事实：swapGB === 0（确无 swap）或
//   swapGB === null（不可得）都判 true。null 按「无 swap」处理的理由：
//   计划与运行时水位闸门只能按「没有可依赖的 swap 兜底」做保守假设，
//   不许把未知当成有（fail-closed）。钩子给出 > 0 的数值才判 false。

import { arch, cpus, freemem, platform, totalmem } from "node:os";
import { isFiniteNumber, isNonEmptyString } from "./value-checks.js"; /* D120 */
import { objectFreeze } from "./object-freeze.js"; /* D220 */
import { newTypeError } from "./type-error.js"; /* D255 */

/** 字节 → GiB 的换算基数（totalmem/freemem 的口径，与 SA 的 GB 记法一致按 2^30 计）。 */
export const BYTES_PER_GB = 1024 ** 3;

/**
 * GPU 快照：unknown＝未探测/探测不到（v1 常态，不代表机器一定没有 GPU）；
 * detected＝注入的检测钩子给出了可信结果，vramGB 为显存 GiB。
 */
export type GpuSnapshot =
  | { readonly kind: "unknown" }
  | { readonly kind: "detected"; readonly vramGB: number; readonly name?: string };

/** 一次硬件探测的完整快照（纯数据，可被夹具直接构造后喂给计划层）。 */
export interface MachineSnapshot {
  /** 操作系统平台（node:os platform()，如 "linux" / "darwin" / "win32"）。 */
  readonly platform: string;
  /** CPU 架构（node:os arch()，如 "x64" / "arm64"）。 */
  readonly arch: string;
  /** 逻辑 CPU 核数（cpus().length，至少 1）。 */
  readonly cpuCores: number;
  /** 物理内存总量（GiB，总内存口径——档位预算按它算，见 models.ts）。 */
  readonly totalRamGB: number;
  /** 探测时刻的空闲内存（GiB；只是瞬时值，档位不按它算，见 models.ts）。 */
  readonly freeRamGB: number;
  /** swap 总量（GiB）：探测不到为 null，确无 swap 为 0。 */
  readonly swapGB: number | null;
  /** GPU 信息（v1 缺省 unknown，见文件头口径）。 */
  readonly gpu: GpuSnapshot;
  /** 派生量：是否按「无 swap 兜底」处理（口径见 deriveNoSwap 与文件头）。 */
  readonly noSwap: boolean;
}

/** 硬件探测面：计划层只依赖此接口，真实现与夹具实现可互换。 */
export interface HardwareProbe {
  probe(): MachineSnapshot;
}

/**
 * noSwap 的唯一判定口径：swapGB 为 0（确无）或 null（不可得）→ true；
 * 只有明确探到 > 0 的 swap 才 → false。任何地方不许另立判定。
 */
export function deriveNoSwap(swapGB: number | null): boolean {
  return swapGB === null || swapGB === 0;
}

/** 校验一份 GPU 快照形状；合法返回规范冻结副本，不合法返回 null（由调用方决定回落）。 */
function normalizeGpu(value: unknown): GpuSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === "unknown") return objectFreeze({ kind: "unknown" as const });
  if (record.kind === "detected") {
    if (!isFiniteNumber(record.vramGB) || record.vramGB <= 0) return null;
    if (record.name !== undefined && !isNonEmptyString(record.name)) return null;
    const gpu: { kind: "detected"; vramGB: number; name?: string } = {
      kind: "detected",
      vramGB: record.vramGB,
    };
    if (record.name !== undefined) gpu.name = record.name;
    return objectFreeze(gpu);
  }
  return null;
}

/**
 * 快照严校验（纯函数）：入参是任意未知值，通过返回深冻结的规范副本，
 * 不过抛 TypeError 并逐条列明问题（issues 以 "; " 拼接，沿用本层风格）。
 * 额外钉一条不变量：noSwap 必须与 deriveNoSwap(swapGB) 一致——它是
 * 派生量，手写快照（夹具）也不许自相矛盾。
 */
export function validateMachineSnapshot(value: unknown): MachineSnapshot {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw newTypeError("validateMachineSnapshot: machine snapshot must be a plain object");
  }
  const record = value as Record<string, unknown>;
  if (!isNonEmptyString(record.platform)) issues.push("platform must be a non-empty string");
  if (!isNonEmptyString(record.arch)) issues.push("arch must be a non-empty string");
  if (!Number.isInteger(record.cpuCores) || (record.cpuCores as number) < 1) {
    issues.push("cpuCores must be a positive integer");
  }
  if (!isFiniteNumber(record.totalRamGB) || record.totalRamGB <= 0) {
    issues.push("totalRamGB must be a positive finite number");
  }
  if (!isFiniteNumber(record.freeRamGB) || record.freeRamGB < 0) {
    issues.push("freeRamGB must be a non-negative finite number");
  }
  if (
    record.swapGB !== null &&
    (!isFiniteNumber(record.swapGB) || (record.swapGB as number) < 0)
  ) {
    issues.push("swapGB must be null or a non-negative finite number");
  }
  const gpu = normalizeGpu(record.gpu);
  if (gpu === null) {
    issues.push('gpu must be { kind: "unknown" } or { kind: "detected", vramGB: positive finite number }');
  }
  if (typeof record.noSwap !== "boolean") {
    issues.push("noSwap must be a boolean");
  } else if (
    (record.swapGB === null || isFiniteNumber(record.swapGB)) &&
    record.noSwap !== deriveNoSwap(record.swapGB as number | null)
  ) {
    issues.push(
      `noSwap must equal deriveNoSwap(swapGB) (${String(deriveNoSwap(record.swapGB as number | null))}), got ${String(record.noSwap)}`,
    );
  }
  if (issues.length) {
    throw newTypeError(`validateMachineSnapshot: invalid machine snapshot: ${issues.join("; ")}`);
  }
  return objectFreeze({
    platform: record.platform as string,
    arch: record.arch as string,
    cpuCores: record.cpuCores as number,
    totalRamGB: record.totalRamGB as number,
    freeRamGB: record.freeRamGB as number,
    swapGB: record.swapGB as number | null,
    gpu: gpu as GpuSnapshot,
    noSwap: record.noSwap as boolean,
  });
}

/** SystemHardwareProbe 的可选注入钩子：缺省一律走 v1 诚实口径（GPU unknown、swap 不可得）。 */
export interface SystemHardwareProbeHooks {
  /** GPU 检测钩子：返回合法 GpuSnapshot 才被采纳；抛错/给坏形状一律回落 unknown（探测失败不许拖垮整份快照）。 */
  detectGpu?: () => GpuSnapshot;
  /** swap 检测钩子：返回 null（不可得）或非负 GiB 数值；抛错/给坏值一律回落 null。 */
  detectSwapGB?: () => number | null;
}

/**
 * 真实现：只用 node:os 采集平台/架构/核数/总内存/空闲内存；
 * GPU 与 swap 只认注入钩子，钩子缺席或失败都回落诚实口径（见文件头）。
 */
export class SystemHardwareProbe implements HardwareProbe {
  private readonly hooks: SystemHardwareProbeHooks;

  constructor(hooks: SystemHardwareProbeHooks = {}) {
    this.hooks = hooks;
  }

  probe(): MachineSnapshot {
    let gpu: GpuSnapshot = { kind: "unknown" };
    if (this.hooks.detectGpu) {
      try {
        gpu = normalizeGpu(this.hooks.detectGpu()) ?? { kind: "unknown" };
      } catch {
        gpu = { kind: "unknown" };
      }
    }
    let swapGB: number | null = null;
    if (this.hooks.detectSwapGB) {
      try {
        const detected = this.hooks.detectSwapGB();
        swapGB = detected === null || (isFiniteNumber(detected) && detected >= 0) ? detected : null;
      } catch {
        swapGB = null;
      }
    }
    return objectFreeze({
      platform: platform(),
      arch: arch(),
      cpuCores: Math.max(1, cpus().length),
      totalRamGB: totalmem() / BYTES_PER_GB,
      freeRamGB: freemem() / BYTES_PER_GB,
      swapGB,
      gpu,
      noSwap: deriveNoSwap(swapGB),
    });
  }
}

/**
 * 夹具实现：构造入参即快照（先过严校验，坏快照当场抛错，不许把
 * 矛盾数据喂进计划矩阵）；probe() 恒返回同一份冻结快照，供测试矩阵复用。
 */
export class FixtureHardwareProbe implements HardwareProbe {
  private readonly snapshot: MachineSnapshot;

  constructor(snapshot: MachineSnapshot) {
    this.snapshot = validateMachineSnapshot(snapshot);
  }

  probe(): MachineSnapshot {
    return this.snapshot;
  }
}
