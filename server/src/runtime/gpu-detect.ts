// GPU 实测探测（P-五13）：给 SystemHardwareProbe 的 detectGpu 钩子
// 一个真实现——v1 只按系统内存判档的口径到此为止（probe.ts 文件头
// 的 v1 说明同步更新）。零新依赖、fail-closed：
// - NVIDIA：nvidia-smi（驱动自带，Win/Linux 通行）查每卡显存，取
//   最大单卡（一个模型必须整载入一张卡，不许把多卡显存相加冒充）；
// - Linux AMD/Intel：sysfs /sys/class/drm/card*/device/
//   mem_info_vram_total（字节），同样取最大单卡；
// - 其余（macOS 统一内存等）：无独立显存事实可报 → unknown，判档
//   回落 RAM 口径，绝不拿猜测数字影响档位。
// 探测结果按进程缓存（显卡不在运行时热拔插；重复 probe 不重复
// 起子进程）。注入 deps 的调用（测试）不走缓存。
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { BYTES_PER_GB, type GpuSnapshot } from "./probe.js";

export interface GpuDetectDeps {
  /** 子进程执行缝（测试注入）：返回 stdout 文本，失败抛错。 */
  exec?: (file: string, args: string[]) => string;
  /** sysfs 显存读取缝（测试注入）：返回各卡显存字节数。 */
  readVramTotalsBytes?: () => number[];
  platform?: string;
}

const MIB = 1024 * 1024;

function defaultExec(file: string, args: string[]): string {
  return execFileSync(file, args, {
    timeout: 2_500,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
}

function readSysfsVramTotalsBytes(): number[] {
  const totals: number[] = [];
  let cards: string[] = [];
  try {
    cards = readdirSync("/sys/class/drm").filter((name) => /^card\d+$/.test(name));
  } catch {
    return totals;
  }
  for (const card of cards) {
    try {
      const raw = readFileSync(`/sys/class/drm/${card}/device/mem_info_vram_total`, "utf8").trim();
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0) totals.push(bytes);
    } catch {
      /* 该卡无显存文件（核显等）——跳过，不算事实 */
    }
  }
  return totals;
}

/** 解析 nvidia-smi 的 csv 输出（每行 "名称, MiB"）：取最大单卡。坏输出返回 null。 */
export function parseNvidiaSmi(text: string): GpuSnapshot | null {
  let best: { name: string; mib: number } | null = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(.+?),\s*(\d+(?:\.\d+)?)\s*$/);
    if (!m) continue;
    const mib = Number(m[2]);
    if (!Number.isFinite(mib) || mib <= 0) continue;
    if (!best || mib > best.mib) best = { name: m[1]!.trim(), mib };
  }
  if (!best) return null;
  return { kind: "detected", vramGB: (best.mib * MIB) / BYTES_PER_GB, name: best.name };
}

let cached: GpuSnapshot | null = null;

/** 实测探测：任一路径给不出可信事实 → { kind: "unknown" }（诚实回落）。 */
export function detectGpuSnapshot(deps: GpuDetectDeps = {}): GpuSnapshot {
  const useCache = deps.exec === undefined && deps.readVramTotalsBytes === undefined && deps.platform === undefined;
  if (useCache && cached) return cached;
  const platformName = deps.platform ?? process.platform;
  const exec = deps.exec ?? defaultExec;
  let result: GpuSnapshot = { kind: "unknown" };
  try {
    const out = exec("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
    result = parseNvidiaSmi(out) ?? { kind: "unknown" };
  } catch {
    result = { kind: "unknown" };
  }
  if (result.kind === "unknown" && platformName === "linux") {
    try {
      const totals = (deps.readVramTotalsBytes ?? readSysfsVramTotalsBytes)();
      const max = totals.length ? Math.max(...totals) : 0;
      if (max > 0) result = { kind: "detected", vramGB: max / BYTES_PER_GB };
    } catch {
      /* 保持 unknown */
    }
  }
  if (useCache) cached = result;
  return result;
}

/** 测试/装配换机时清缓存（生产路径不调用）。 */
export function resetGpuDetectCache(): void {
  cached = null;
}
