// 守护进程形态（批 10）：把 BotWorkRuntime 从「库」变成「常驻进程」。
// 职责边界：本类只管进程级关切——数据目录标记盖戳、单实例锁、状态文件
// （含心跳）、优雅停机；崩溃自拉起是系统服务管理器（systemd Restart=/
// launchd KeepAlive/计划任务 RestartOnFailure）的事，定义由 service.ts
// 生成，本类不实现看门狗。进程被强杀后状态文件会残留——readStatus 以
// pid 存活为准判定 stale，接管路径（start 时锁与状态一并回收）在下一次
// 启动完成，轨迹层面的补封由 BotWorkRuntime.start 内的对账负责。

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { BOTWORK_VERSION, BotWorkRuntime, type RemoteAccessOptions } from "./runtime.js";
import { ensureDataDirMarker } from "./marker.js";
import {
  firstRunLocalModelsOptions,
  modelConfigSummary,
  type FirstRunModelConfig,
  type ModelConfigSummary,
} from "./model-config.js";
import type { GovernancePolicy } from "./policy.js";
import type { HardwareProbe } from "./probe.js";
import type { TrustList } from "../plugins/signature.js";
import type { UpdateRing } from "./update.js";

export const DAEMON_STATUS_FILE = "daemon-status.json";
export const DAEMON_LOCK_FILE = "daemon.lock";

export interface DaemonStatusFile {
  kind: "botwork-daemon-status";
  state: "running" | "stopped";
  pid: number;
  runId: string;
  version: string;
  posture: string;
  dataDir: string;
  startedAt: number;
  updatedAt: number;
  /** 本次启动是否回收了上一进程残留的锁（强杀/崩溃后的接管）。 */
  recoveredLock: boolean;
  /**
   * 首装模型配置摘要（身体 B1 收尾接线）：装配了向导 BYOK 配置时
   * 在位——只有 provider/model/tier/verified 与钥末 4 位提示，
   * 永不含钥本体。未装配时字段缺席（与此前状态文件逐字一致）。
   */
  model?: ModelConfigSummary;
  /**
   * 设备通道地址（身体 B4）：openChannel 成功后在位——跨进程
   * 发现面（CLI/向导据此找到守护进程的通道与 loopback 控制
   * 面）。未开通道时字段缺席（与此前状态文件逐字一致）。
   */
  channel?: { host: string; port: number };
}

export type DaemonState = "running" | "stopped" | "stale" | "absent";

export interface DaemonStatus {
  state: DaemonState;
  file: DaemonStatusFile | null;
}

/** pid 存活探测：signal 0 不投递信号、只做存在性/权限检查；EPERM 视为存活。 */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function statusPath(dataDir: string): string {
  return join(dataDir, DAEMON_STATUS_FILE);
}

function lockPath(dataDir: string): string {
  return join(dataDir, DAEMON_LOCK_FILE);
}

function writeJsonAtomic(path: string, value: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  renameSync(tmp, path);
}

function readStatusFile(dataDir: string): DaemonStatusFile | null {
  const path = statusPath(dataDir);
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `BotWorkDaemon: corrupt status file at ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const record = parsed as Partial<DaemonStatusFile> | null;
  if (!record || typeof record !== "object" || record.kind !== "botwork-daemon-status") {
    throw new Error(`BotWorkDaemon: ${path} is not a Bot Work daemon status file`);
  }
  return record as DaemonStatusFile;
}

/** 锁文件里的 pid：JSON {pid} 或裸数字都认（容忍旧形态）；读不出返回 null。 */
function readLockPid(dataDir: string): number | null {
  const path = lockPath(dataDir);
  if (!existsSync(path)) return null;
  const raw = readFileSync(path, "utf8").trim();
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown } | number;
    const pid = typeof parsed === "number" ? parsed : parsed?.pid;
    return Number.isInteger(pid) ? (pid as number) : null;
  } catch {
    const pid = Number(raw);
    return Number.isInteger(pid) ? pid : null;
  }
}

export interface BotWorkDaemonOptions {
  dataDir: string;
  policy?: GovernancePolicy;
  /** 状态文件心跳间隔（ms）；<=0 关闭心跳。缺省 5000。心跳定时器 unref，不单独保活进程。 */
  heartbeatMs?: number;
  /**
   * 签名更新链装配面（身体 B1）：守护进程形态此前从未装配 updates
   * ——透传 BotWorkRuntime.create 的 updates 面（治理口径仍由运行时
   * policy 注入，此处只给安装根/信任名单/灰度环）。未传时行为与
   * 现状逐字一致（runtime.updates 为 null）。
   */
  updates?: { installRoot: string; trust?: TrustList; deviceRing?: UpdateRing };
  /**
   * 首装模型配置（身体 B1 收尾接线）：向导落盘的 BYOK 配置经
   * entry.ts 以 loadFirstRunModelConfig 加载后传入——装配为运行时
   * 本地模型面的云 BYO 兜底链（firstRunLocalModelsOptions），钥与
   * 模型档由此真生效。未传时不装配 localModels、行为与现状逐字
   * 一致（runtime.modelPlan 为 null）。
   */
  modelConfig?: FirstRunModelConfig;
  /** 本地模型装配的硬件探测夹具缝（测试用）；缺省真机探测。 */
  modelConfigProbe?: HardwareProbe;
  /**
   * 遥控连入装配面（身体 B4）：守护进程形态此前从未装配
   * remoteAccess（批 13 通道只在库形态可开）——配对链在真实
   * 形态断裂（B1 X-3）即源于此。透传 BotWorkRuntime.create 的
   * remoteAccess 面；装配后须由调用方在 start() 后显式
   * openChannel() 才真正监听（start 是同步口，监听是异步动作，
   * 不许在同步口里留一个没人等的 Promise）。未传时行为与现
   * 状逐字一致（通道不开）。
   */
  remoteAccess?: RemoteAccessOptions;
}

export class BotWorkDaemon {
  readonly dataDir: string;
  private readonly policy: GovernancePolicy | undefined;
  private readonly updates: BotWorkDaemonOptions["updates"];
  private readonly modelConfig: FirstRunModelConfig | undefined;
  private readonly modelConfigProbe: HardwareProbe | undefined;
  private readonly remoteAccess: RemoteAccessOptions | undefined;
  private readonly heartbeatMs: number;
  private runtimeInstance: BotWorkRuntime | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private statusFile: DaemonStatusFile | null = null;

  constructor(options: BotWorkDaemonOptions) {
    this.dataDir = options.dataDir;
    this.policy = options.policy;
    this.updates = options.updates;
    this.modelConfig = options.modelConfig;
    this.modelConfigProbe = options.modelConfigProbe;
    this.remoteAccess = options.remoteAccess;
    this.heartbeatMs = options.heartbeatMs ?? 5000;
  }

  /** 已装配的首装模型配置摘要；未装配为 null（钥本体永不经此面出）。 */
  get modelSummary(): ModelConfigSummary | null {
    return this.modelConfig !== undefined ? modelConfigSummary(this.modelConfig) : null;
  }

  get running(): boolean {
    return this.runtimeInstance !== null;
  }

  /** 已启动的运行时实例；未启动时抛错（防误用陈旧句柄）。 */
  get runtime(): BotWorkRuntime {
    if (this.runtimeInstance === null) {
      throw new Error("BotWorkDaemon: runtime is not started");
    }
    return this.runtimeInstance;
  }

  start(): this {
    if (this.runtimeInstance !== null) {
      throw new Error("BotWorkDaemon: already running");
    }
    mkdirSync(this.dataDir, { recursive: true });
    // 先验数据目录标记（新格式数据被旧运行时碰到时在锁之前就响亮拒绝）。
    ensureDataDirMarker(this.dataDir, BOTWORK_VERSION);
    const recoveredLock = this.acquireLock();
    let runtime: BotWorkRuntime;
    try {
      runtime = BotWorkRuntime.create({
        dataDir: this.dataDir,
        ...(this.policy !== undefined ? { policy: this.policy } : {}),
        ...(this.updates !== undefined ? { updates: this.updates } : {}),
        ...(this.modelConfig !== undefined
          ? { localModels: firstRunLocalModelsOptions(this.modelConfig, this.modelConfigProbe) }
          : {}),
        ...(this.remoteAccess !== undefined ? { remoteAccess: this.remoteAccess } : {}),
      });
      runtime.start();
    } catch (error) {
      rmSync(lockPath(this.dataDir), { force: true });
      throw error;
    }
    this.runtimeInstance = runtime;
    const now = Date.now();
    this.statusFile = {
      kind: "botwork-daemon-status",
      state: "running",
      pid: process.pid,
      runId: runtime.runId,
      version: BOTWORK_VERSION,
      posture: runtime.policy.posture,
      dataDir: this.dataDir,
      startedAt: now,
      updatedAt: now,
      recoveredLock,
      ...(this.modelSummary !== null ? { model: this.modelSummary } : {}),
    };
    writeJsonAtomic(statusPath(this.dataDir), this.statusFile);
    if (this.heartbeatMs > 0) {
      this.heartbeat = setInterval(() => {
        if (this.statusFile === null) return;
        this.statusFile.updatedAt = Date.now();
        try {
          writeJsonAtomic(statusPath(this.dataDir), this.statusFile);
        } catch {
          // 心跳写失败不拖垮常驻进程：状态文件只是观测面，事实源是事件日志。
        }
      }, this.heartbeatMs);
      this.heartbeat.unref();
    }
    return this;
  }

  /**
   * 打开设备通道（身体 B4）：仅在装配了 remoteAccess 时可用——
   * 未装配响亮抛错（防调用方以为通道已开实则没开，纪律同
   * runtime.startChannel）。监听真正就绪后才把地址写进状态
   * 文件（跨进程发现面不许出现「地址已写、端口未开」的窗口，
   * Fable 复核 2026-11-29 #1.4）；心跳重写状态文件时 channel
   * 字段随 statusFile 对象一并保留。通道随 runtime.stop 关闭。
   */
  async openChannel(): Promise<{ host: string; port: number }> {
    if (this.remoteAccess === undefined) {
      throw new Error("BotWorkDaemon: remoteAccess is not assembled; channel cannot open");
    }
    const address = await this.runtime.startChannel();
    if (this.statusFile !== null) {
      this.statusFile = { ...this.statusFile, channel: address, updatedAt: Date.now() };
      writeJsonAtomic(statusPath(this.dataDir), this.statusFile);
    }
    return address;
  }

  /** 优雅停机（幂等）：停运行时（封存轨迹）→ 状态置 stopped → 释放锁。 */
  stop(reason = "shutdown"): void {
    if (this.runtimeInstance === null) return;
    if (this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    const runtime = this.runtimeInstance;
    this.runtimeInstance = null;
    runtime.stop(reason);
    if (this.statusFile !== null) {
      this.statusFile = { ...this.statusFile, state: "stopped", updatedAt: Date.now() };
      writeJsonAtomic(statusPath(this.dataDir), this.statusFile);
      this.statusFile = null;
    }
    const lockPid = readLockPid(this.dataDir);
    if (lockPid === process.pid) {
      rmSync(lockPath(this.dataDir), { force: true });
    }
  }

  /**
   * 拿锁：锁在且 pid 存活（含本进程 pid——同进程重复启动）→ 抛错；
   * 锁在但 pid 已死 → 回收（强杀残留），返回 recovered=true。
   * 桌面单用户场景下 check-then-write 的竞态窗口可接受（双开同目录本就
   * 是误操作），窗口内最坏结果是第二个进程的运行时 start 撞同一日志——
   * 事件日志的全局序号按进程内计数，仍有串扰风险，故锁失败必须响亮。
   */
  private acquireLock(): boolean {
    const existing = readLockPid(this.dataDir);
    let recovered = false;
    if (existing !== null) {
      if (pidAlive(existing)) {
        throw new Error(
          `BotWorkDaemon: another daemon (pid ${existing}) is already running for data dir ${this.dataDir}`,
        );
      }
      recovered = true;
    }
    writeJsonAtomic(lockPath(this.dataDir), { pid: process.pid, startedAt: Date.now() });
    return recovered;
  }

  /** 读状态（静态）：以 pid 存活校正——文件写 running 但 pid 已死 → stale（强杀残留）。 */
  static readStatus(dataDir: string): DaemonStatus {
    const file = readStatusFile(dataDir);
    if (file === null) return { state: "absent", file: null };
    if (file.state === "running") {
      return { state: pidAlive(file.pid) ? "running" : "stale", file };
    }
    return { state: "stopped", file };
  }

  /**
   * 请求停机：向常驻进程发 SIGTERM 并等它退出（状态变 stopped 或 pid
   * 消失）。没有在跑的守护进程时按「已停」返回 true；超时返回 false。
   */
  static async requestStop(
    dataDir: string,
    options: { timeoutMs?: number; pollMs?: number } = {},
  ): Promise<boolean> {
    const timeoutMs = options.timeoutMs ?? 10_000;
    const pollMs = options.pollMs ?? 100;
    const status = BotWorkDaemon.readStatus(dataDir);
    if (status.state !== "running" || status.file === null) return true;
    const pid = status.file.pid;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      return !pidAlive(pid);
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!pidAlive(pid)) return true;
      const now = BotWorkDaemon.readStatus(dataDir);
      if (now.state === "stopped") return true;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    return !pidAlive(pid);
  }
}
