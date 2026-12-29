// Windows 进程档后端（身体 B1 定版）：Job Objects 进程组＋OS 内存
// 限额＋墙钟超时。隔离强度如实分级——
//   做到：进程组强杀（JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE＋
//         TerminateJobObject，含子孙）、内存限额由 OS 强制
//         （JOB_OBJECT_LIMIT_PROCESS_MEMORY）＋轮询
//         PeakJobMemoryUsed 超限终止、墙钟超时。
//   做不到：网络隔离。Windows 本档没有网络命名空间等价物，目标进程
//         实际走宿主网络。缺省策略 downgrade：照跑，但 RunOutcome
//         如实标注 effective network="host"、networkIsolated=false，
//         并在 isolationNotes 明文披露；strict 策略下，要求隔离
//         （off/loopback）而不可得时以 network-isolation-unavailable
//         fail-closed 拒绝执行。不许假称隔离。
// 零运行时依赖：只用 Node 内置模块＋Windows 自带 powershell.exe
// （Add-Type 内嵌 C# P/Invoke 调 kernel32 Job Object API）。
//
// 运行规格与 SandboxError 取自零 import 叶 run-spec.ts（D30）：
// 与 runner.ts 无循环引用，错误类同一性经叶保持（instanceof 不变）。

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SandboxError,
  scrubSandboxEnv,
  validateBackendLimits,
  validateRunSpec,
  type NetworkMode,
  type RunOutcome,
  type RunSpec,
} from "./run-spec.js";

export type WindowsNetworkPolicy = "downgrade" | "strict";

/** 写入临时目录、交给 PowerShell 作业脚本的作业规格（JSON 落盘）。 */
export interface WindowsJobSpec {
  argv: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
  timeoutMs: number;
  memoryLimitBytes: number;
  stdoutPath: string;
  stderrPath: string;
  resultPath: string;
  /** 单流落盘上限（字节，含 1 字节截断探针由脚本侧 +1）。 */
  maxCaptureBytes: number;
  input?: string;
}

/** PowerShell 作业脚本退出后写回的 result JSON。 */
export interface WindowsJobResult {
  exitCode: number | null;
  timedOut: boolean;
  memoryExceeded: boolean;
  spawnError?: string | null;
}

/** 可测缝：缺省真 spawn powershell.exe；测试注入假实现写 result/stdout/stderr 文件。 */
export type SpawnPowerShell = (scriptPath: string, specPath: string) => Promise<void>;

export interface WindowsProcessBackendOptions {
  defaultTimeoutMs?: number;
  defaultMemoryLimitBytes?: number;
  /** 单流捕获上限（字节）。 */
  maxCaptureBytes?: number;
  /** RunSpec 未明示 network 时的缺省（与 ProcessBackend 同语义）。 */
  defaultNetworkMode?: NetworkMode;
  windowsNetworkPolicy?: WindowsNetworkPolicy;
  spawnPowerShell?: SpawnPowerShell;
  onSettled?: (outcome: RunOutcome) => void;
  /** 测试/装配可覆盖宿主 env 来源；缺省 process.env。 */
  hostEnv?: Readonly<Record<string, string | undefined>>;
}


export const WINDOWS_TIER = "windows-job";

export const WINDOWS_NETWORK_DOWNGRADE_NOTE =
  "windows-job tier has NO network isolation: the process runs on the host network " +
  "(requested network mode downgraded to \"host\"; networkIsolated=false). " +
  "Use windowsNetworkPolicy=\"strict\" to fail closed instead.";

/**
 * PowerShell 作业脚本（单测可断言其内容）：Add-Type 内嵌 C# P/Invoke
 * 调 CreateJobObject / SetInformationJobObject / AssignProcessToJobObject /
 * TerminateJobObject；用 System.Diagnostics.Process 启动目标并把标准
 * 输出/错误以流拷贝落盘（不经管道逐行读，避免管道填满死锁）；100–250ms
 * 轮询等待，超时或 PeakJobMemoryUsed 超限额即 TerminateJobObject。
 */
export function buildWindowsJobScript(): string {
  return `
param([Parameter(Mandatory=$true)][string]$Spec)
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class JobNative {
    // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000
    public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    // JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100
    public const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100;
    public const int JobObjectExtendedLimitInformation = 9;

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct IO_COUNTERS {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetInformationJobObject(IntPtr hJob, int infoClass, IntPtr lpJobObjectInformation, uint cbJobObjectInformationLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool QueryInformationJobObject(IntPtr hJob, int infoClass, IntPtr lpJobObjectInformation, uint cbJobObjectInformationLength, IntPtr lpReturnLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool CloseHandle(IntPtr hObject);

    // loop110: 输出落盘有帽——此前 CopyToAsync 无界写临时文件，
    // 命令狂吐 stdout 可在超时前填满宿主盘。超帽部分继续排空
    // 丢弃（不堵管道），只落盘 limit 字节。
    public static System.Threading.Tasks.Task CopyCappedAsync(System.IO.Stream src, System.IO.Stream dst, long limit) {
        return System.Threading.Tasks.Task.Run(async () => {
            byte[] buf = new byte[65536];
            long kept = 0;
            int read;
            while ((read = await src.ReadAsync(buf, 0, buf.Length)) > 0) {
                if (kept < limit) {
                    int take = (int)Math.Min(read, limit - kept);
                    await dst.WriteAsync(buf, 0, take);
                    kept += take;
                }
            }
        });
    }

    public static ulong QueryPeakJobMemoryUsed(IntPtr hJob) {
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
        IntPtr ptr = Marshal.AllocHGlobal(size);
        try {
            Marshal.StructureToPtr(info, ptr, false);
            if (!QueryInformationJobObject(hJob, JobObjectExtendedLimitInformation, ptr, (uint)size, IntPtr.Zero)) return 0;
            info = (JOBOBJECT_EXTENDED_LIMIT_INFORMATION)Marshal.PtrToStructure(ptr, typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            return info.PeakJobMemoryUsed.ToUInt64();
        } finally {
            Marshal.FreeHGlobal(ptr);
        }
    }
}
"@

function Quote-Arg([string]$a) {
    if ($a -notmatch '[\\s"]') { return $a }
    return '"' + ($a -replace '(\\*)"', '$1$1\\"' -replace '(\\+)$', '$1$1') + '"'
}

$spec = Get-Content -Raw -LiteralPath $Spec | ConvertFrom-Json
$result = @{ exitCode = $null; timedOut = $false; memoryExceeded = $false; spawnError = $null }
$job = [IntPtr]::Zero
try {
    $job = [JobNative]::CreateJobObject([IntPtr]::Zero, $null)
    if ($job -eq [IntPtr]::Zero) { throw "CreateJobObject failed" }

    $info = New-Object JobNative+JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    $info.BasicLimitInformation.LimitFlags = [JobNative]::JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE -bor [JobNative]::JOB_OBJECT_LIMIT_PROCESS_MEMORY
    $info.ProcessMemoryLimit = [UIntPtr]::new([uint64]$spec.memoryLimitBytes)
    $size = [Runtime.InteropServices.Marshal]::SizeOf($info)
    $ptr = [Runtime.InteropServices.Marshal]::AllocHGlobal($size)
    try {
        [Runtime.InteropServices.Marshal]::StructureToPtr($info, $ptr, $false)
        if (-not [JobNative]::SetInformationJobObject($job, [JobNative]::JobObjectExtendedLimitInformation, $ptr, [uint32]$size)) {
            throw "SetInformationJobObject failed"
        }
    } finally {
        [Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
    }

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = [string]$spec.argv[0]
    $argParts = @()
    for ($i = 1; $i -lt $spec.argv.Count; $i++) { $argParts += (Quote-Arg ([string]$spec.argv[$i])) }
    $psi.Arguments = ($argParts -join " ")
    $psi.WorkingDirectory = [string]$spec.cwd
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardInput = $true
    $psi.CreateNoWindow = $true
    foreach ($prop in $spec.env.PSObject.Properties) {
        $psi.EnvironmentVariables[[string]$prop.Name] = [string]$prop.Value
    }

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    if (-not $proc.Start()) { throw "process start failed" }
    if (-not [JobNative]::AssignProcessToJobObject($job, $proc.Handle)) {
        throw "AssignProcessToJobObject failed"
    }

    # 输出以流拷贝落盘（不逐行读管道，避免管道填满死锁）。
    $outStream = [System.IO.File]::Create([string]$spec.stdoutPath)
    $errStream = [System.IO.File]::Create([string]$spec.stderrPath)
    $outCopy = [JobNative]::CopyCappedAsync($proc.StandardOutput.BaseStream, $outStream, [int64]$spec.maxCaptureBytes + 1)
    $errCopy = [JobNative]::CopyCappedAsync($proc.StandardError.BaseStream, $errStream, [int64]$spec.maxCaptureBytes + 1)
    if ($null -ne $spec.input) {
        $proc.StandardInput.Write([string]$spec.input)
    }
    $proc.StandardInput.Close()

    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $proc.HasExited) {
        if ($watch.ElapsedMilliseconds -gt [int64]$spec.timeoutMs) {
            $result.timedOut = $true
            [void][JobNative]::TerminateJobObject($job, 1)
            break
        }
        $peak = [JobNative]::QueryPeakJobMemoryUsed($job)
        if ($peak -gt [uint64]$spec.memoryLimitBytes) {
            $result.memoryExceeded = $true
            [void][JobNative]::TerminateJobObject($job, 1)
            break
        }
        Start-Sleep -Milliseconds 150
    }
    $proc.WaitForExit()
    try { $outCopy.Wait(2000) | Out-Null } catch {}
    try { $errCopy.Wait(2000) | Out-Null } catch {}
    $outStream.Dispose()
    $errStream.Dispose()
    try { $result.exitCode = $proc.ExitCode } catch { $result.exitCode = $null }
} catch {
    $result.spawnError = $_.Exception.Message
} finally {
    if ($job -ne [IntPtr]::Zero) { [void][JobNative]::CloseHandle($job) }
    ($result | ConvertTo-Json -Compress) | Set-Content -LiteralPath ([string]$spec.resultPath) -Encoding UTF8
}
`.trim();
}

/** 缺省真 spawn：powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <script> -Spec <specPath>。 */
function defaultSpawnPowerShell(scriptPath: string, specPath: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-Spec", specPath],
      { stdio: "ignore" },
    );
    child.on("error", (error) => {
      rejectPromise(new SandboxError("spawn-failed", `powershell.exe spawn failed: ${error.message}`));
    });
    child.on("close", () => resolvePromise());
  });
}

export class WindowsProcessBackend {
  readonly kind = WINDOWS_TIER;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMemoryLimitBytes: number;
  private readonly maxCaptureBytes: number;
  private readonly defaultNetworkMode: NetworkMode | undefined;
  private readonly windowsNetworkPolicy: WindowsNetworkPolicy;
  private readonly spawnPowerShell: SpawnPowerShell;
  private readonly onSettled: ((outcome: RunOutcome) => void) | undefined;
  private readonly hostEnv: Readonly<Record<string, string | undefined>>;

  constructor(options: WindowsProcessBackendOptions = {}) {
    const limits = validateBackendLimits(options);
    this.defaultTimeoutMs = limits.defaultTimeoutMs;
    this.defaultMemoryLimitBytes = limits.defaultMemoryLimitBytes;
    this.maxCaptureBytes = limits.maxCaptureBytes;
    this.defaultNetworkMode = options.defaultNetworkMode;
    if (options.windowsNetworkPolicy !== undefined
      && options.windowsNetworkPolicy !== "downgrade" && options.windowsNetworkPolicy !== "strict") {
      throw new SandboxError("invalid-spec", `windowsNetworkPolicy must be downgrade|strict, got ${String(options.windowsNetworkPolicy).slice(0, 40)}`);
    }
    if (options.spawnPowerShell !== undefined && typeof options.spawnPowerShell !== "function") {
      throw new SandboxError("invalid-spec", "spawnPowerShell must be a function");
    }
    if (options.onSettled !== undefined && typeof options.onSettled !== "function") {
      throw new SandboxError("invalid-spec", "onSettled must be a function");
    }
    this.windowsNetworkPolicy = options.windowsNetworkPolicy ?? "downgrade";
    this.spawnPowerShell = options.spawnPowerShell ?? defaultSpawnPowerShell;
    this.onSettled = options.onSettled;
    this.hostEnv = options.hostEnv ?? process.env;
  }

  /**
   * Windows 基础 env 白名单。与 POSIX BASE_ENV 的差异：POSIX 档把
   * PATH 写死为系统目录（宿主 PATH 不可信、可能夹带投毒目录）；
   * Windows 上工具链（node/npm/git 等）几乎全靠宿主 PATH 定位，
   * 写死会让「命令手」半残，故 PATH 沿宿主——这是可用性取舍，
   * 在此明文记录。其余只放系统定位必需项，密钥类宿主变量不继承。
   */
  private buildEnv(spec: RunSpec, tempDir: string): Record<string, string> {
    const env: Record<string, string> = {};
    if (this.hostEnv.PATH) env.PATH = this.hostEnv.PATH;
    if (this.hostEnv.SystemRoot) env.SystemRoot = this.hostEnv.SystemRoot;
    if (this.hostEnv.windir) env.windir = this.hostEnv.windir;
    if (this.hostEnv.ComSpec) env.ComSpec = this.hostEnv.ComSpec;
    // PATHEXT 决定 .cmd/.bat 垫片（如 npm.cmd）的可解析性，缺了靠垫片的
    // 工具链在作业内找不到命令（2026-11-29 Fable 复核采纳项）。
    env.PATHEXT = this.hostEnv.PATHEXT ?? ".COM;.EXE;.BAT;.CMD";
    // loop110: spec.env 与 POSIX 档同口径剥离（此前密钥/loader
    // 键直达作业，deep110 H），且结构键在剥离后强制回填——
    // spec.env 改 PATH/HOME/TEMP/SystemRoot 不再生效。
    const merged = { ...env, ...scrubSandboxEnv(spec.env) };
    if (this.hostEnv.PATH) merged.PATH = this.hostEnv.PATH;
    if (this.hostEnv.SystemRoot) merged.SystemRoot = this.hostEnv.SystemRoot;
    if (this.hostEnv.windir) merged.windir = this.hostEnv.windir;
    if (this.hostEnv.ComSpec) merged.ComSpec = this.hostEnv.ComSpec;
    merged.PATHEXT = env.PATHEXT;
    merged.TEMP = tempDir;
    merged.TMP = tempDir;
    merged.HOME = spec.cwd;
    return merged;
  }

  async run(spec: RunSpec): Promise<RunOutcome> {
    // loop110: 形状校验与 POSIX 档共用（脏 network/限额/allowlist
    // 此前在本档或照跑或以 null 进 spec.json）。
    const validated = validateRunSpec(spec, {
      defaultTimeoutMs: this.defaultTimeoutMs,
      defaultMemoryLimitBytes: this.defaultMemoryLimitBytes,
      ...(this.defaultNetworkMode !== undefined ? { defaultNetworkMode: this.defaultNetworkMode } : {}),
    });
    let cwdIsDirectory = false;
    try { cwdIsDirectory = statSync(spec.cwd).isDirectory(); } catch { cwdIsDirectory = false; }
    if (!cwdIsDirectory) {
      throw new SandboxError("invalid-spec", `cwd does not exist or is not a directory: ${spec.cwd}`);
    }
    // loop110: fs 隔离本档做不到——此前 fsIsolation=workspace
    // 静默忽略、命令在宿主文件系统裸跑且回执不披露（deep110 H）。
    // 与 strict 网络同口径 fail-closed，不做静默降级。
    if (validated.fsIsolated) {
      throw new SandboxError(
        "fs-isolation-unavailable",
        "fsIsolation=workspace is not available on the windows-job tier; refusing to run unisolated (fail-closed)",
      );
    }
    const requestedNetwork = validated.network;
    if (requestedNetwork !== "host" && this.windowsNetworkPolicy === "strict") {
      throw new SandboxError(
        "network-isolation-unavailable",
        `network isolation requested ("${requestedNetwork}") but the windows-job tier cannot isolate network; refusing to run (strict policy, fail-closed)`,
      );
    }
    const timeoutMs = validated.timeoutMs;
    const memoryLimit = validated.memoryLimitBytes;
    const startedAt = Date.now();

    const tempDir = mkdtempSync(join(tmpdir(), "bw-winjob-"));
    try {
      const scriptPath = join(tempDir, "job.ps1");
      const specPath = join(tempDir, "spec.json");
      const stdoutPath = join(tempDir, "stdout.bin");
      const stderrPath = join(tempDir, "stderr.bin");
      const resultPath = join(tempDir, "result.json");
      writeFileSync(scriptPath, buildWindowsJobScript(), "utf8");
      const jobSpec: WindowsJobSpec = {
        argv: [...spec.command],
        cwd: spec.cwd,
        env: this.buildEnv(spec, tempDir),
        timeoutMs,
        memoryLimitBytes: memoryLimit,
        stdoutPath,
        stderrPath,
        resultPath,
        maxCaptureBytes: this.maxCaptureBytes,
        ...(spec.input !== undefined ? { input: spec.input } : {}),
      };
      writeFileSync(specPath, JSON.stringify(jobSpec), "utf8");

      // loop110: PowerShell 宿主挂死时 run() 此前永不落定
      // （deep110 H）——作业超时 + 15s 宽限（PS 启动/拷贝收尾）
      // 后响亮失败；底层 PS 进程的回收仍靠其自身作业超时。
      await Promise.race([
        this.spawnPowerShell(scriptPath, specPath),
        new Promise<never>((_resolve, reject) => {
          const timer = setTimeout(
            () => reject(new SandboxError("spawn-failed", `windows job host did not finish within ${timeoutMs + 15_000}ms`)),
            timeoutMs + 15_000,
          );
          timer.unref?.();
        }),
      ]);

      if (!existsSync(resultPath)) {
        throw new SandboxError("spawn-failed", "windows job produced no result file (powershell host failed)");
      }
      let result: WindowsJobResult;
      try {
        result = JSON.parse(readFileSync(resultPath, "utf8")) as WindowsJobResult;
      } catch {
        throw new SandboxError("spawn-failed", "windows job result file is not valid JSON");
      }
      // loop110: result 形状先验——脏类型此前原样进 RunOutcome
      // （exitCode="0"/timedOut="yes"，deep110 H）。
      if (!result || typeof result !== "object"
        || !(result.exitCode === null || Number.isInteger(result.exitCode))
        || typeof result.timedOut !== "boolean"
        || typeof result.memoryExceeded !== "boolean"
        || !(result.spawnError === undefined || result.spawnError === null || typeof result.spawnError === "string")) {
        throw new SandboxError("spawn-failed", "windows job result file has an invalid shape");
      }
      if (result.spawnError) {
        throw new SandboxError("spawn-failed", `windows job spawn failed: ${result.spawnError}`);
      }
      // 捕获上限与截断标记语义与 ProcessBackend.collect 对齐：单流超
      // 上限即截断并置 captureTruncated。口径差异（注释标明）：POSIX
      // collect 按解码后字符串长度近似字节，本档直接按文件原始字节
      // 截断——同为近似口径，多字节字符边界处可能差几个字节。
      const readCapped = (path: string): { text: string; truncated: boolean } => {
        if (!existsSync(path)) return { text: "", truncated: false };
        // loop110: 只读帽+1 字节——此前整文件读进内存再截断，
        // 落盘文件多大宿主内存就吃多大。
        const fd = openSync(path, "r");
        try {
          const size = statSync(path).size;
          const want = Math.min(size, this.maxCaptureBytes + 1);
          const buf = Buffer.alloc(want);
          const read = want > 0 ? readSync(fd, buf, 0, want, 0) : 0;
          const kept = buf.subarray(0, Math.min(read, this.maxCaptureBytes));
          return { text: kept.toString("utf8"), truncated: size > this.maxCaptureBytes };
        } finally {
          closeSync(fd);
        }
      };
      const out = readCapped(stdoutPath);
      const err = readCapped(stderrPath);

      const isolationNotes: string[] = [];
      if (requestedNetwork !== "host") isolationNotes.push(WINDOWS_NETWORK_DOWNGRADE_NOTE);
      else isolationNotes.push("host network requested explicitly; windows-job tier has no network isolation (networkIsolated=false).");
      isolationNotes.push(
        "windows-job tier: Job Object process group (KILL_ON_JOB_CLOSE + TerminateJobObject), " +
        "OS-enforced process memory limit (JOB_OBJECT_LIMIT_PROCESS_MEMORY) with PeakJobMemoryUsed polling, wall-clock timeout.",
      );

      const outcome: RunOutcome = {
        exitCode: result.exitCode,
        signal: null,
        stdout: out.text,
        stderr: err.text,
        captureTruncated: out.truncated || err.truncated,
        timedOut: result.timedOut,
        memoryExceeded: result.memoryExceeded,
        durationMs: Date.now() - startedAt,
        // 有效网络如实标注：本档无隔离，实际恒为 host。
        network: "host",
        command: [...spec.command],
        tier: WINDOWS_TIER,
        networkIsolated: false,
        fsIsolated: false,
        ...(validated.allowlist.length ? { networkAllowlist: validated.allowlist } : {}),
        isolationNotes,
      };
      // loop110: onSettled 观察者抛错不吞已完成结果（同 POSIX 档）。
      try { this.onSettled?.(outcome); } catch { /* 事件日志失败不改运行结局 */ }
      return outcome;
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
