// 沙箱命令型监视探针（T-84 批二十一，R-4 生产装配／FM-09 改写／RB-04）。
//
// 缝的形态：WatchProbeFn 注入点不变（kernel/router.ts），本模块给它
// 一个走自家沙箱的命令型实现——文件／网址目标仍委托缺省本地探针，
// 命令型目标经 SandboxBackend（缺省 ProcessBackend）以 argv 直执
// ["/bin/sh","-c",<command>]，执行与生命周期归沙箱运行器（进程组、
// 墙钟超时强杀、RSS 上限、捕获上限、网络缺省 off 的命名空间隔离）。
// 参照 srt（anthropics/sandbox-runtime）的只有两点语义，不引其本体
// 与任何依赖（零运行时依赖红线＋FM-09 改写裁定）：
//   1. 包裹形态——探针拿到待跑命令、包裹后交执行面，执行面前不
//      回落到任何无沙箱的直执路径；
//   2. 配置 fail-closed——装配配置无效（cwd 不存在、限额非法、
//      env 覆写结构键）在构造期响亮抛错，绝不静默降级为「命令型
//      不可用」或「无隔离直执」；运行期探针失败／超时／环境不全
//      （如 unshare 缺失、容器档未实现）一律回 { ok:false }，由
//      Router 既有口径处理（不推进基线、错误翻转时落一条记录）。
//
// 环境最小化（定版要点）：子进程环境由运行器合成，宿主 env 不整体
// 继承——保留项只有运行器 BASE_ENV 的 PATH（固定系统路径串）与
// LANG=C.UTF-8、以及 HOME=<探针 cwd>；宿主的密钥类变量（API key、
// token 等）一律不在其中。本探针缺省不再附加任何 env；装配侧经
// options.env 显式附加的逐项列明，且 PATH／HOME 两结构键禁止覆写
// （构造期抛错）。
//
// 执行面硬规则同位：命令文本先过 sandbox/policy 的危险式样匹配
// （matchDangerousCommand）——命中即拒执（后端零调用），与审批策略
// 引擎的硬规则同一条文（危险式样任何审批与覆写不赦）。监视探针是
// 无人值守的周期性执行面，分派侧的预运行审批管的是「变化后的任
// 务体」，管不到探针读回本身，故探针面独立执行此硬规则。

import { statSync } from "node:fs";
import { ProcessBackend, SandboxError, type RunOutcome, type SandboxBackend } from "../sandbox/runner.js";
import { matchDangerousCommand } from "../sandbox/policy.js";
import {
  hashWatchContent,
  type WatchProbeOutcome,
  type WatchTarget,
} from "./automations.js";
import { createLocalWatchProbe, type WatchProbeFn } from "./router.js";

/** 一次沙箱探针运行的留痕元数据（只记形态，不记内容与命令原文）。 */
export interface WatchProbeRunInfo {
  /** 命令目标引用（watch:command:<sha256 短指纹>，与名册口径一致）。 */
  targetRef: string;
  backendKind: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  memoryExceeded: boolean;
  captureTruncated: boolean;
  durationMs: number;
  network: string;
}

export interface SandboxWatchProbeOptions {
  /**
   * 探针命令的工作目录（必填，无缺省）：命令在用户自己的工作区里
   * 读回状态，cwd 即收口面。构造期校验必须存在且为目录，无效即
   * 抛错（配置 fail-closed，不回落任何其它目录）。
   */
  cwd: string;
  /** 沙箱后端（缺省 ProcessBackend，捕获上限与 maxBytes 对齐）。 */
  backend?: SandboxBackend;
  /** 非命令型目标的委托探针（缺省 createLocalWatchProbe()）。 */
  fallback?: WatchProbeFn;
  /**
   * 单次命令墙钟超时（毫秒，缺省 20_000，须为正有限数）：缺省值
   * 小于 Router 的 watchProbeTimeoutMs 缺省（30_000），让沙箱先
   * 强杀并回结构化失败，而不是等 Router 的 signal 兜底中止。
   */
  timeoutMs?: number;
  /** stdout 字节顶（缺省 1 MiB）：超顶按探针失败处理，不截断硬凑（与本地探针同口径）。 */
  maxBytes?: number;
  /**
   * 显式附加环境变量（逐项列明才有；缺省不附加）。宿主 env 仍不
   * 继承；PATH／HOME 为结构键（运行器合成），覆写即构造期抛错。
   */
  env?: Readonly<Record<string, string>>;
  /** 每次沙箱运行终局的留痕钩子（装配侧接事件日志）；钩子抛错不影响探针裁决。 */
  onRunSettled?: (info: WatchProbeRunInfo) => void;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const STDERR_EXCERPT_CHARS = 200;
/** env 附加项的结构键：由运行器合成（PATH 固定串、HOME=cwd），不许装配侧覆写。 */
const STRUCTURAL_ENV_KEYS: ReadonlySet<string> = new Set(["PATH", "HOME"]);

class WatchProbeAbortError extends Error {
  constructor() {
    super("watch probe aborted by router signal");
    this.name = "WatchProbeAbortError";
  }
}

/**
 * 跑后端并把 Router 的 abort 信号翻译成拒绝：探针先按中止收尾回
 * 失败，子进程本体仍由沙箱运行器的墙钟超时兜底强杀（不失控）。
 * 后端 promise 的回调恒挂接，迟到的拒绝不构成未处理拒绝。
 */
function runWithAbort(
  backend: SandboxBackend,
  spec: Parameters<SandboxBackend["run"]>[0],
  signal: AbortSignal,
): Promise<RunOutcome> {
  return new Promise<RunOutcome>((resolve, reject) => {
    let settled = false;
    const finish = (fn: (value: never) => void, value: never): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = (): void => finish(reject, new WatchProbeAbortError() as never);
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    backend.run(spec).then(
      (outcome) => finish(resolve, outcome as never),
      (error: unknown) => finish(reject, error as never),
    );
  });
}

function invalidConfig(message: string): Error {
  return new Error(`createSandboxWatchProbe: ${message}`);
}

/**
 * 组合探针工厂：命令型目标走沙箱，其余目标委托 fallback（缺省本地
 * 探针）。构造期全量校验配置，任一项无效即抛错——装配侧宁可起不
 * 来，也不许带着坏配置回落到无命令探针或无沙箱直执。
 */
export function createSandboxWatchProbe(options: SandboxWatchProbeOptions): WatchProbeFn {
  if (!options || typeof options.cwd !== "string" || options.cwd.length === 0) {
    throw invalidConfig("cwd is required (the probe runs commands inside an explicit directory)");
  }
  let cwdIsDirectory = false;
  try {
    cwdIsDirectory = statSync(options.cwd).isDirectory();
  } catch {
    cwdIsDirectory = false;
  }
  if (!cwdIsDirectory) {
    throw invalidConfig(`cwd does not exist or is not a directory: ${options.cwd}`);
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw invalidConfig(`timeoutMs must be a positive finite number, got ${String(options.timeoutMs)}`);
  }
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw invalidConfig(`maxBytes must be a positive finite number, got ${String(options.maxBytes)}`);
  }
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw invalidConfig(`env key is not a valid variable name: ${JSON.stringify(key)}`);
    }
    if (STRUCTURAL_ENV_KEYS.has(key)) {
      throw invalidConfig(`env may not override structural key ${key} (composed by the sandbox runner)`);
    }
    if (typeof value !== "string") {
      throw invalidConfig(`env value for ${key} must be a string`);
    }
    env[key] = value;
  }
  const hasEnv = Object.keys(env).length > 0;
  const backend = options.backend ?? new ProcessBackend({ maxCaptureBytes: maxBytes });
  const fallback = options.fallback ?? createLocalWatchProbe();
  const onRunSettled = options.onRunSettled;

  return async (target: WatchTarget, { signal }): Promise<WatchProbeOutcome> => {
    if (target.kind !== "command") return fallback(target, { signal });
    if (signal.aborted) {
      return { ok: false, error: "watch-probe: aborted before the command probe ran" };
    }
    // 硬规则（sandbox/policy 同一条文）：危险式样命中即拒执，后端零调用。
    const dangerous = matchDangerousCommand(target.command);
    if (dangerous !== undefined) {
      return {
        ok: false,
        error: `watch-probe: command refused by sandbox hard rule ${dangerous} (dangerous pattern; no approval can authorize it)`,
      };
    }
    let outcome: RunOutcome;
    try {
      outcome = await runWithAbort(
        backend,
        {
          command: ["/bin/sh", "-c", target.command],
          cwd: options.cwd,
          timeoutMs,
          network: "off",
          ...(hasEnv ? { env } : {}),
        },
        signal,
      );
    } catch (error) {
      if (error instanceof WatchProbeAbortError) {
        return {
          ok: false,
          error: "watch-probe: command probe aborted by the router timeout; the run itself stays bounded by the sandbox timeout",
        };
      }
      if (error instanceof SandboxError) {
        // 环境不全／规格非法／容器档未实现：fail-closed 回失败，绝不换路径重试。
        return { ok: false, error: `watch-probe: sandbox ${error.code}: ${error.message}` };
      }
      return { ok: false, error: `watch-probe: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (onRunSettled) {
      try {
        onRunSettled({
          targetRef: `watch:command:${hashWatchContent(target.command).slice(0, 8)}`,
          backendKind: backend.kind,
          exitCode: outcome.exitCode,
          signal: outcome.signal,
          timedOut: outcome.timedOut,
          memoryExceeded: outcome.memoryExceeded,
          captureTruncated: outcome.captureTruncated,
          durationMs: outcome.durationMs,
          network: outcome.network,
        });
      } catch {
        // 留痕钩子抛错不回滚探针裁决（Router 钩子同口径）。
      }
    }
    if (outcome.timedOut) {
      return { ok: false, error: `watch-probe: command timed out after ${timeoutMs} ms (killed by the sandbox)` };
    }
    if (outcome.memoryExceeded) {
      return { ok: false, error: "watch-probe: command exceeded the sandbox memory limit (killed)" };
    }
    if (outcome.captureTruncated) {
      return { ok: false, error: "watch-probe: command output exceeded the sandbox capture limit" };
    }
    if (outcome.exitCode !== 0) {
      const how = outcome.exitCode !== null ? `code ${outcome.exitCode}` : `signal ${outcome.signal ?? "unknown"}`;
      const stderr = outcome.stderr.trim().slice(0, STDERR_EXCERPT_CHARS);
      return {
        ok: false,
        error: `watch-probe: command exited with ${how}${stderr ? `: ${stderr}` : ""}`,
      };
    }
    if (Buffer.byteLength(outcome.stdout, "utf8") > maxBytes) {
      return { ok: false, error: `watch-probe: command output exceeds ${maxBytes} bytes` };
    }
    return { ok: true, text: outcome.stdout };
  };
}
