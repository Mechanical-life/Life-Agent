// Bot Work 守护进程入口（批 10）：服务管理器与用户共用的命令行面。
// 命令：run（前台常驻，服务定义实际拉起的就是它）/ start（脱离式拉起）/
// stop（SIGTERM 请求优雅停机）/ status / devices（身体 B4：设备名册与
// 配对控制，list 离线折叠、其余经守护进程 loopback 控制面）/ update（身体 B1：不依赖守护
// 进程、经 feed 获取通道跑一轮签名更新检查装配；B1 收尾批补
// update rollback 人工回滚命令面，含 --list 只报不改）/ install / uninstall / version。
// 本文件只做参数解析与进程编排，逻辑都在 daemon.ts（常驻语义）、
// service.ts（服务定义与脚本生成）、paths.ts/marker.ts（落点与标记）。
// install 的本机注册只对当前平台生效；跨平台或 --dry-run 时只把产物
// 落进 staging 目录（部署侧拿去执行/验证），绝不假装已注册。

import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EventLog } from "../kernel/event-log.js";
import type { TrustList } from "../plugins/signature.js";
import { BOTWORK_NAME, BOTWORK_VERSION } from "./runtime.js";
import { BotWorkDaemon } from "./daemon.js";
import { DeviceRegistry } from "./devices.js";
import { loadFirstRunModelConfig } from "./model-config.js";
import { ensureDataDirMarker } from "./marker.js";
import { GOVERNED_POLICY } from "./policy.js";
import { UPDATE_RINGS, UpdateManager, type UpdateRing } from "./update.js";
import { UpdateFetcher } from "./update-fetch.js";
import {
  currentPlatform,
  resolveDataDir,
  resolveLaunchAgentsDir,
  resolveLogsDir,
  resolveSystemdUserDir,
  type DesktopPlatform,
} from "./paths.js";
import {
  LAUNCH_AGENT_LABEL,
  SYSTEMD_UNIT_NAME,
  installArtifacts,
  launchAgentPlist,
  systemdUserUnit,
  type ServiceConfig,
} from "./service.js";

const ENTRY_PATH = fileURLToPath(import.meta.url);

interface CliOptions {
  command: string;
  dataDir?: string;
  platform?: DesktopPlatform;
  artifactsDir?: string;
  dryRun: boolean;
  purge: boolean;
  timeoutMs?: number;
  /** update 命令：feed 基地址覆盖（缺省 env BOTWORK_UPDATE_FEED，再缺省官方地址）。 */
  feed?: string;
  /** update 命令：更新环覆盖（缺省 env BOTWORK_UPDATE_RING，再缺省 "own"）。 */
  ring?: string;
  /** update 子命令：缺省 check（查 feed 装更新）；rollback 为人工回滚命令面。 */
  updateAction?: "check" | "rollback";
  /** update rollback --list：只列可回滚版本，不改任何状态。 */
  list?: boolean;
  /** run 命令（身体 B4）：装配 remoteAccess 并开设备通道；env BOTWORK_REMOTE_ACCESS=1 同义。 */
  remoteAccess?: boolean;
  /** run 命令（身体 B4）：通道监听端口覆盖；env BOTWORK_CHANNEL_PORT 同义。缺省 0（系统分配）。 */
  channelPort?: number;
  /** devices 子命令（身体 B4）：list|pair-code|pair-pending|pair-confirm|pair-reject|revoke。 */
  devicesAction?: string;
  /** devices pair-confirm/pair-reject 的目标 requestId、revoke 的目标 deviceId（位置参数）。 */
  devicesTarget?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const [command = "help", ...rest] = argv;
  const options: CliOptions = { command, dryRun: false, purge: false };
  // update 的子命令是位置参数（update [check|rollback]）：在选项解析
  // 前摘出；其余非选项位置参数响亮报错，不许被当成选项吞掉。
  if (command === "update") {
    const first = rest[0];
    if (first === "check" || first === "rollback") {
      options.updateAction = first;
      rest.shift();
    } else if (first !== undefined && !first.startsWith("-")) {
      throw new Error(`botwork: unknown update action "${first}" (check|rollback)`);
    }
  }
  // devices 的子命令与目标 id 都是位置参数（devices <action> [target]），
  // 同样在选项解析前摘出。
  if (command === "devices") {
    const DEVICE_ACTIONS = ["list", "pair-code", "pair-pending", "pair-confirm", "pair-reject", "revoke"];
    const first = rest[0];
    if (first !== undefined && !first.startsWith("-")) {
      if (!DEVICE_ACTIONS.includes(first)) {
        throw new Error(`botwork: unknown devices action "${first}" (${DEVICE_ACTIONS.join("|")})`);
      }
      options.devicesAction = first;
      rest.shift();
      const target = rest[0];
      if (target !== undefined && !target.startsWith("-")) {
        options.devicesTarget = target;
        rest.shift();
      }
    }
  }
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const take = (): string => {
      if (inline !== undefined) return inline;
      const next = rest[++i];
      if (next === undefined) throw new Error(`botwork: option ${key} requires a value`);
      return next;
    };
    switch (key) {
      case "--data-dir":
        options.dataDir = take();
        break;
      case "--platform": {
        const value = take();
        if (value !== "win32" && value !== "darwin" && value !== "linux") {
          throw new Error(`botwork: unknown platform "${value}" (win32|darwin|linux)`);
        }
        options.platform = value;
        break;
      }
      case "--artifacts-dir":
        options.artifactsDir = take();
        break;
      case "--timeout":
        options.timeoutMs = Number(take());
        break;
      case "--feed":
        options.feed = take();
        break;
      case "--ring":
        options.ring = take();
        break;
      case "--list":
        options.list = true;
        break;
      case "--remote-access":
        options.remoteAccess = true;
        break;
      case "--channel-port":
        options.channelPort = Number(take());
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--purge":
        options.purge = true;
        break;
      default:
        throw new Error(`botwork: unknown option "${arg}"`);
    }
  }
  return options;
}

function resolveDataDirFor(options: CliOptions): string {
  // T-67 同族：--data-dir / BOTWORK_DATA_DIR 可能给相对路径，而
  // install 会把该值原样写进服务配置（服务管理器的 CWD 不定，
  // 相对值到那时必漂移）——在唯一漏斗处统一 absolutize。
  if (options.dataDir) return resolve(options.dataDir);
  const fromEnv = process.env.BOTWORK_DATA_DIR;
  if (fromEnv) return resolve(fromEnv);
  return resolveDataDir(currentPlatform(), process.env, homedir());
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value));
}

/**
 * 安装根解析（身体 B1）：环境变量 BOTWORK_INSTALL_ROOT 优先；否则本
 * 入口文件位于 versions/<semver>/dist/src/runtime/entry.js 形态时取
 * versions 之前的前缀为安装根（装包落盘的 versions/current.json 都
 * 在此根下）；再否则 null（源码树/开发形态下无安装根，不装配更新链）。
 */
function resolveInstallRoot(): string | null {
  const fromEnv = process.env.BOTWORK_INSTALL_ROOT;
  if (fromEnv) return resolve(fromEnv);
  const match = /^(.*)[\\/]versions[\\/]\d+\.\d+\.\d+[\\/]dist[\\/]src[\\/]runtime[\\/]entry\.js$/.exec(
    ENTRY_PATH,
  );
  if (match && match[1]) return match[1];
  return null;
}

/**
 * 更新验签信任名单：读 <installRoot>/update-trust.json（JSON 对象
 * signer → Ed25519 公钥 PEM 字符串）→ Map。文件不存在回空 Map
 * （GOVERNED 口径下空名单＝无包可过验签，fail-closed）；文件损坏/
 * 形状不对响亮抛错，绝不静默当空名单用。
 */
function loadUpdateTrust(installRoot: string): TrustList {
  const path = join(installRoot, "update-trust.json");
  if (!existsSync(path)) return new Map<string, string>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `botwork: corrupt update trust file at ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`botwork: update trust file at ${path} must be a JSON object of signer -> PEM`);
  }
  const trust = new Map<string, string>();
  for (const [signer, pem] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof pem !== "string" || !pem) {
      throw new Error(`botwork: update trust entry "${signer}" at ${path} is not a PEM string`);
    }
    trust.set(signer, pem);
  }
  return trust;
}

/** 更新环解析：合法值才认，其余回落 undefined（调用方决定缺省）。 */
function parseUpdateRing(value: string | undefined): UpdateRing | undefined {
  if (value !== undefined && (UPDATE_RINGS as readonly string[]).includes(value)) {
    return value as UpdateRing;
  }
  return undefined;
}

async function commandRun(options: CliOptions): Promise<number> {
  const dataDir = resolveDataDirFor(options);
  // 安装根可解析时才给守护进程装配更新链（身体 B1）：信任名单自
  // update-trust.json 读、本机环自 BOTWORK_UPDATE_RING（合法值）或
  // 缺省 own；解析不到安装根时不传 updates，行为与此前逐字一致。
  const installRoot = resolveInstallRoot();
  // 首装模型配置（身体 B1 收尾接线）：向导落 <dataDir>/firstrun/
  // model-config.json——文件不存在＝未配置、不传（行为与此前逐字
  // 一致）；存在但损坏/形状不对时加载响亮抛错、经 main 的 catch
  // 打到 stderr 并以 1 退出：绝不带病启动，更不静默丢弃用户的钥
  // 回落到无引擎（那会把「填了钥」伪装成「没填」）。
  const modelConfig = loadFirstRunModelConfig(dataDir) ?? undefined;
  // 遥控连入（身体 B4）：--remote-access 或 env BOTWORK_REMOTE_ACCESS=1
  // 才装配——缺省不开通道，行为与此前逐字一致。desktopControl 恒随
  // remoteAccess 开（本机 CLI/向导要经 loopback 控制面落配对锤）；
  // 端口 --channel-port / env BOTWORK_CHANNEL_PORT，缺省系统分配。
  const remoteAccessOn = options.remoteAccess === true || process.env.BOTWORK_REMOTE_ACCESS === "1";
  const channelPortRaw = options.channelPort ?? Number(process.env.BOTWORK_CHANNEL_PORT ?? "");
  const channelPort =
    Number.isInteger(channelPortRaw) && channelPortRaw > 0 && channelPortRaw <= 65535
      ? channelPortRaw
      : undefined;
  const daemon = new BotWorkDaemon({
    dataDir,
    ...(installRoot !== null
      ? {
          updates: {
            installRoot,
            trust: loadUpdateTrust(installRoot),
            deviceRing: parseUpdateRing(process.env.BOTWORK_UPDATE_RING) ?? "own",
          },
        }
      : {}),
    ...(modelConfig !== undefined ? { modelConfig } : {}),
    ...(remoteAccessOn
      ? { remoteAccess: { desktopControl: true, ...(channelPort !== undefined ? { port: channelPort } : {}) } }
      : {}),
  });
  try {
    daemon.start();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  // 通道在 start 之后显式打开：监听就绪后地址才进状态文件（跨进程
  // 发现面不许有「地址已写、端口未开」的窗口）；打开失败＝本次启
  // 动失败，停掉守护进程响亮退出，不许带病常驻装作通道已开。
  let channel: { host: string; port: number } | undefined;
  if (remoteAccessOn) {
    try {
      channel = await daemon.openChannel();
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      daemon.stop("channel-open-failed");
      return 1;
    }
  }
  printJson({
    status: "running",
    name: BOTWORK_NAME,
    version: BOTWORK_VERSION,
    pid: process.pid,
    runId: daemon.runtime.runId,
    dataDir,
    ...(daemon.modelSummary !== null ? { model: daemon.modelSummary } : {}),
    ...(channel !== undefined ? { channel } : {}),
  });
  // 常驻保活：等待信号。心跳定时器是 unref 的、光 await 一个 Promise 不持有
  // 事件循环（无 ref 句柄时 Node 会直接以 0 退出）——显式挂一个 ref 定时器。
  const keepAlive = setInterval(() => {}, 60_000);
  await new Promise<void>((resolve) => {
    const onSignal = (signal: string) => {
      try {
        daemon.stop(`signal-${signal}`);
      } finally {
        clearInterval(keepAlive);
        resolve();
      }
    };
    process.once("SIGINT", () => onSignal("SIGINT"));
    process.once("SIGTERM", () => onSignal("SIGTERM"));
  });
  return 0;
}

async function commandStart(options: CliOptions): Promise<number> {
  const dataDir = resolveDataDirFor(options);
  const existing = BotWorkDaemon.readStatus(dataDir);
  if (existing.state === "running") {
    printJson({ status: "already-running", pid: existing.file?.pid, dataDir });
    return 0;
  }
  ensureDataDirMarker(dataDir, BOTWORK_VERSION);
  const logsDir = resolveLogsDir(currentPlatform(), dataDir);
  mkdirSync(logsDir, { recursive: true });
  const out = openSync(join(logsDir, "daemon.out.log"), "a");
  const err = openSync(join(logsDir, "daemon.err.log"), "a");
  const child = spawn(
    process.execPath,
    [
      ENTRY_PATH,
      "run",
      "--data-dir",
      dataDir,
      // 通道旗标必须转发给被拉起的 run（合并批实锤：此前 start
      // 解析了 --remote-access 却在 spawn 时丢掉，`botwork start
      // --remote-access` 起来的是无通道守护进程、手机面全哑）。
      ...(options.remoteAccess ? ["--remote-access"] : []),
      ...(options.channelPort !== undefined ? ["--channel-port", String(options.channelPort)] : []),
    ],
    {
      detached: true,
      stdio: ["ignore", out, err],
      env: process.env,
    },
  );
  child.unref();
  let childExit: number | null = null;
  child.on("exit", (code) => {
    childExit = code;
  });
  const deadline = Date.now() + (options.timeoutMs ?? 15_000);
  while (Date.now() < deadline) {
    const status = BotWorkDaemon.readStatus(dataDir);
    if (status.state === "running" && status.file !== null && status.file.pid === child.pid) {
      printJson({ status: "running", pid: child.pid, runId: status.file.runId, dataDir });
      return 0;
    }
    if (childExit !== null) {
      console.error(`botwork: daemon exited early (code ${childExit}); see ${join(logsDir, "daemon.err.log")}`);
      return 1;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  console.error("botwork: daemon did not report running before timeout");
  return 1;
}

async function commandStop(options: CliOptions): Promise<number> {
  const dataDir = resolveDataDirFor(options);
  const stopped = await BotWorkDaemon.requestStop(dataDir, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  printJson({ status: stopped ? "stopped" : "stop-timeout", dataDir });
  return stopped ? 0 : 1;
}

function commandStatus(options: CliOptions): number {
  const dataDir = resolveDataDirFor(options);
  const status = BotWorkDaemon.readStatus(dataDir);
  printJson({ name: BOTWORK_NAME, version: BOTWORK_VERSION, dataDir, ...status });
  return 0;
}

/**
 * 设备配对 CLI（身体 B4）：名册 list 离线可读——名册由事件日志
 * 折叠推导，任何进程对同一 dataDir 折叠出同一本账（跨进程可
 * 读，与向导 runtime-lib 同款读法）。发码/待确认/确认/拒绝/
 * 吊销要对守护进程内存里的 pending 落锤，必须经状态文件发现
 * 通道地址后走 loopback 控制面；守护进程没在跑或没开通道时
 * 响亮报错并给出开法，不许假装办了。
 */
async function commandDevices(options: CliOptions): Promise<number> {
  const dataDir = resolveDataDirFor(options);
  const action = options.devicesAction ?? "list";
  if (action === "list") {
    const events = new EventLog(join(dataDir, "events"));
    events.init();
    const registry = new DeviceRegistry(events, "runtime");
    registry.sync();
    printJson({ ok: true, devices: registry.list() });
    return 0;
  }
  const status = BotWorkDaemon.readStatus(dataDir);
  const channel = status.state === "running" ? status.file?.channel : undefined;
  if (!channel) {
    console.error(
      "botwork: pairing control needs the daemon running with its device channel open — start it with `botwork run --remote-access` (or BOTWORK_REMOTE_ACCESS=1)",
    );
    return 1;
  }
  const base = `http://127.0.0.1:${channel.port}`;
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
    // 状态文件写地址与监听就绪之间不许有窗口（openChannel 序已
    // 保证），但跨进程读到的瞬间守护进程可能正在退出——短重试
    // 只吞连接级失败，HTTP 错误原样呈现。
    let lastError: unknown;
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const response = await fetch(`${base}${path}`, {
          method,
          ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
        });
        const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        return { status: response.status, json };
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  };
  try {
    if (action === "pair-code") {
      const { status: httpStatus, json } = await call("POST", "/v1/pair/issue");
      printJson(json);
      return httpStatus === 200 ? 0 : 1;
    }
    if (action === "pair-pending") {
      const { status: httpStatus, json } = await call("GET", "/v1/pair/pending");
      printJson(json);
      return httpStatus === 200 ? 0 : 1;
    }
    if (action === "pair-confirm" || action === "pair-reject") {
      const requestId = options.devicesTarget;
      if (!requestId) {
        console.error(`botwork: devices ${action} requires a requestId (see devices pair-pending)`);
        return 1;
      }
      const { status: httpStatus, json } = await call("POST", action === "pair-confirm" ? "/v1/pair/confirm" : "/v1/pair/reject", { requestId });
      printJson(json);
      return httpStatus === 200 ? 0 : 1;
    }
    if (action === "revoke") {
      const deviceId = options.devicesTarget;
      if (!deviceId) {
        console.error("botwork: devices revoke requires a deviceId (see devices list)");
        return 1;
      }
      const { status: httpStatus, json } = await call("POST", "/v1/roster/revoke", { deviceId, reason: "revoked via botwork devices CLI" });
      printJson(json);
      return httpStatus === 200 ? 0 : 1;
    }
  } catch (error) {
    console.error(`botwork: cannot reach the daemon channel at ${base}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  console.error(`botwork: unknown devices action "${action}"`);
  return 1;
}

function serviceConfig(dataDir: string, remoteAccess = false, channelPort?: number): ServiceConfig {
  return {
    nodePath: process.execPath,
    entryPath: ENTRY_PATH,
    dataDir,
    remoteAccess,
    ...(channelPort !== undefined ? { channelPort } : {}),
  };
}

function commandInstall(options: CliOptions): number {
  const platform = options.platform ?? currentPlatform();
  const dataDir = resolveDataDirFor(options);
  const cfg = serviceConfig(dataDir, options.remoteAccess === true, options.channelPort);
  // staging 目录在本机文件系统上，必须用本机路径拼接；joinForPlatform 只用于
  // 将活在目标平台上的路径（服务定义/脚本内烘焙的路径）。
  const artifactsDir = options.artifactsDir ?? join(dataDir, "install-artifacts", platform);
  mkdirSync(artifactsDir, { recursive: true });
  for (const artifact of installArtifacts(platform, cfg)) {
    writeFileSync(join(artifactsDir, artifact.name), artifact.content, "utf8");
  }
  const native = platform === currentPlatform() && !options.dryRun;
  if (!native) {
    printJson({
      status: "staged",
      platform,
      artifactsDir,
      note:
        platform === currentPlatform()
          ? "dry-run: artifacts staged only, service not registered"
          : "cross-platform: artifacts staged for deployment-side execution",
    });
    return 0;
  }
  try {
    if (platform === "linux") {
      const unitDir = resolveSystemdUserDir(process.env, homedir());
      mkdirSync(unitDir, { recursive: true });
      writeFileSync(join(unitDir, SYSTEMD_UNIT_NAME), systemdUserUnit(cfg), "utf8");
      execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
      execFileSync("systemctl", ["--user", "enable", "--now", SYSTEMD_UNIT_NAME], { stdio: "inherit" });
    } else if (platform === "darwin") {
      const agentsDir = resolveLaunchAgentsDir(homedir());
      mkdirSync(agentsDir, { recursive: true });
      const plistPath = join(agentsDir, `${LAUNCH_AGENT_LABEL}.plist`);
      writeFileSync(plistPath, launchAgentPlist(cfg), "utf8");
      const uid = process.getuid?.() ?? 0;
      try {
        execFileSync("launchctl", ["bootstrap", `gui/${uid}`, plistPath], { stdio: "inherit" });
      } catch {
        execFileSync("launchctl", ["load", "-w", plistPath], { stdio: "inherit" });
      }
    } else {
      const script = join(artifactsDir, "install.ps1");
      execFileSync(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
        { stdio: "inherit" },
      );
    }
  } catch (error) {
    console.error(
      `botwork: service registration failed (${error instanceof Error ? error.message : String(error)}); artifacts remain in ${artifactsDir}`,
    );
    return 2;
  }
  printJson({ status: "installed", platform, artifactsDir, dataDir });
  return 0;
}

function commandUninstall(options: CliOptions): number {
  const platform = options.platform ?? currentPlatform();
  const dataDir = resolveDataDirFor(options);
  const status = BotWorkDaemon.readStatus(dataDir);
  if (status.state === "running") {
    console.error("botwork: daemon is running; stop it before uninstall");
    return 1;
  }
  const native = platform === currentPlatform() && !options.dryRun;
  if (native) {
    try {
      if (platform === "linux") {
        try {
          execFileSync("systemctl", ["--user", "disable", "--now", SYSTEMD_UNIT_NAME], { stdio: "inherit" });
        } catch {
          // 未启用/已摘除时 disable 报错属正常收尾，继续删文件。
        }
        rmSync(join(resolveSystemdUserDir(process.env, homedir()), SYSTEMD_UNIT_NAME), { force: true });
        try {
          execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
        } catch {
          // 同上。
        }
      } else if (platform === "darwin") {
        const plistPath = join(resolveLaunchAgentsDir(homedir()), `${LAUNCH_AGENT_LABEL}.plist`);
        const uid = process.getuid?.() ?? 0;
        try {
          execFileSync("launchctl", ["bootout", `gui/${uid}/${LAUNCH_AGENT_LABEL}`], { stdio: "inherit" });
        } catch {
          try {
            execFileSync("launchctl", ["unload", "-w", plistPath], { stdio: "inherit" });
          } catch {
            // 同上。
          }
        }
        rmSync(plistPath, { force: true });
      } else {
        const artifactsDir = options.artifactsDir ?? join(dataDir, "install-artifacts", platform);
        const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(artifactsDir, "uninstall.ps1")];
        if (options.purge) args.push("-Purge");
        execFileSync("powershell", args, { stdio: "inherit" });
      }
    } catch (error) {
      console.error(
        `botwork: service removal failed (${error instanceof Error ? error.message : String(error)})`,
      );
      return 2;
    }
  }
  let purged = false;
  if (options.purge && native && platform !== "win32") {
    // Windows 的 purge 在 uninstall.ps1 内完成（见 service.ts），此处只管 POSIX 本机；
    // 非 native（干跑/跨平台）时 purge 不执行——删数据不许被干跑误触。
    rmSync(dataDir, { recursive: true, force: true });
    purged = true;
  }
  printJson({
    status: native ? "uninstalled" : "staged-only",
    platform,
    dataDir,
    dataKept: !purged && !(native && platform === "win32" && options.purge),
  });
  return 0;
}

/**
 * update rollback 命令（身体 B1 收尾批）：人工回滚的命令面——回滚
 * 本体走 UpdateManager.rollback（翻指针＋清状态＋update/rolled-back
 * 入账，reason "manual"），本面只加三件事：
 * - --list：只报当前版本/上一版/待确认版/磁盘已装版本与可否回滚，
 *   不写任何状态、不发事件，退出 0；
 * - 无可回滚目标：status "no-rollback-available" 退出 1（响亮，
 *   不许假装回滚过）；
 * - 回滚后起机确认：目标版本目录的真 entry 以 version 命令拉起
 *   验明其自报版本与目标一致，再以目标版本构造 UpdateManager 跑
 *   一轮 recover()（与守护进程下次启动的对账同一口径）——两步都
 *   过才报 bootConfirmed；任一不过报 "rollback-unconfirmed" 退出
 *   1（指针已翻、事件已入账，事实不掩盖：垫片下次启动会兜底选
 *   最高可运行版本）。守护进程在跑时回滚只翻指针，下次启动生效，
 *   输出里明示 daemonRunning；且加 daemonRestartRequired＋
 *   restartGuidance 给出受控重启路径（botwork stop → start），
 *   不让用户只剩被动等下次启动（Fable P1-4）。
 * 与 update check 同口径：不依赖守护进程、安装根解析不到响亮退出 1。
 */
async function commandUpdateRollback(options: CliOptions): Promise<number> {
  const dataDir = resolveDataDirFor(options);
  const installRoot = resolveInstallRoot();
  if (installRoot === null) {
    console.error(
      "botwork: update rollback: cannot resolve the install root (set BOTWORK_INSTALL_ROOT or run from an installed versions/<version> layout)",
    );
    return 1;
  }
  const events = new EventLog(join(dataDir, "events"));
  events.init();
  const manager = new UpdateManager({
    installRoot,
    dataDir,
    currentVersion: BOTWORK_VERSION,
    trust: loadUpdateTrust(installRoot),
    policy: GOVERNED_POLICY,
    deviceRing: parseUpdateRing(process.env.BOTWORK_UPDATE_RING) ?? "own",
    log: events,
    sessionId: "runtime",
  });
  const current = manager.currentInstalledVersion();
  const snapshot = manager.stateSnapshot();
  const rollbackAvailable =
    existsSync(join(installRoot, "current.json")) &&
    snapshot.previousVersion !== null &&
    snapshot.previousVersion !== current;
  if (options.list) {
    printJson({
      status: "rollback-list",
      current,
      previous: snapshot.previousVersion,
      pending: snapshot.pendingVersion,
      installed: manager.installedVersions(),
      rollbackAvailable,
    });
    return 0;
  }
  const result = manager.rollback();
  if (result.action !== "rolled-back") {
    printJson({ status: "no-rollback-available", current, previous: snapshot.previousVersion });
    return 1;
  }
  const to = result.currentVersion;
  const daemonRunning = BotWorkDaemon.readStatus(dataDir).state === "running";
  // Fable P1-4：守护进程在跑时指针翻了但运行态没翻——机器可读
  // 的「须重启」标记＋可直接执行的受控重启路径，三处输出同口径。
  const daemonRestartRequired = daemonRunning;
  const restartGuidance = daemonRunning
    ? "a daemon is running the previous build and keeps running it until restarted; restart it to apply the rollback now: botwork stop, then botwork start (or restart the Bot Work service)"
    : undefined;
  const entryFile = join(installRoot, "versions", to, "dist", "src", "runtime", "entry.js");
  if (!existsSync(entryFile)) {
    printJson({
      status: "rollback-unconfirmed",
      from: current,
      to,
      bootConfirmed: false,
      reason: `rolled-back version ${to} has no runnable entry at ${entryFile}; the pointer already points at it (event logged) and the launcher will fall back to the highest runnable version on next start`,
      daemonRunning,
      daemonRestartRequired,
      ...(restartGuidance ? { restartGuidance } : {}),
    });
    return 1;
  }
  const boot = spawnSync(process.execPath, [entryFile, "version"], {
    encoding: "utf8",
    timeout: 30_000,
  });
  let bootVersion: unknown = null;
  try {
    bootVersion = (JSON.parse(boot.stdout) as { version?: unknown }).version;
  } catch {
    bootVersion = null;
  }
  if (boot.status !== 0 || bootVersion !== to) {
    printJson({
      status: "rollback-unconfirmed",
      from: current,
      to,
      bootConfirmed: false,
      reason: `rolled-back entry did not report version ${to} (exit ${String(boot.status)})`,
      daemonRunning,
      daemonRestartRequired,
      ...(restartGuidance ? { restartGuidance } : {}),
    });
    return 1;
  }
  const confirm = new UpdateManager({
    installRoot,
    dataDir,
    currentVersion: to,
    trust: loadUpdateTrust(installRoot),
    policy: GOVERNED_POLICY,
    log: events,
    sessionId: "runtime",
  });
  const recover = confirm.recover();
  printJson({
    status: "rolled-back",
    from: current,
    to,
    bootConfirmed: true,
    // bootConfirmed 的语义边界（Fable 复核 2026-11-29 采纳）：只证
    // 「目标版本 entry 能拉起且自报版本一致＋更新状态对账通过」，
    // 不是完整功能验证——输出里明示，防调用方误读为已验全功能。
    bootConfirmScope:
      "target entry loads, reports the target version, and update-state reconciliation passes; not a full functional verification",
    bootVersion,
    recoverAction: recover.action,
    daemonRunning,
    daemonRestartRequired,
    ...(restartGuidance ? { restartGuidance } : {}),
    note: daemonRunning
      ? "a daemon is running the previous build; the rollback takes effect on its next start"
      : "takes effect on the next daemon start",
  });
  return 0;
}

/**
 * update 命令（身体 B1）：不依赖守护进程在跑——自建 EventLog＋
 * UpdateManager＋UpdateFetcher 跑一轮 checkAndApply，结果 JSON 打到
 * stdout；applied/up-to-date 退出 0，rejected/error 退出 1。安装根
 * 解析不到（非安装形态又没给 BOTWORK_INSTALL_ROOT）响亮报错退出 1：
 * 没有安装根就没有指针与版本目录可写，不许假装查过更新。
 * policy 用 GOVERNED_POLICY 缺省口径，与 daemon 缺省一致。
 * 子命令 rollback 走 commandUpdateRollback（人工回滚命令面）。
 */
async function commandUpdate(options: CliOptions): Promise<number> {
  if (options.updateAction === "rollback") return commandUpdateRollback(options);
  const dataDir = resolveDataDirFor(options);
  const installRoot = resolveInstallRoot();
  if (installRoot === null) {
    console.error(
      "botwork: update: cannot resolve the install root (set BOTWORK_INSTALL_ROOT or run from an installed versions/<version> layout)",
    );
    return 1;
  }
  if (options.ring !== undefined && parseUpdateRing(options.ring) === undefined) {
    console.error(`botwork: update: unknown ring "${options.ring}" (own|seed|stable)`);
    return 1;
  }
  const ring =
    parseUpdateRing(options.ring) ?? parseUpdateRing(process.env.BOTWORK_UPDATE_RING) ?? "own";
  const feedBase =
    options.feed ?? process.env.BOTWORK_UPDATE_FEED ?? "https://example.com/download/updates";
  const events = new EventLog(join(dataDir, "events"));
  events.init();
  const manager = new UpdateManager({
    installRoot,
    dataDir,
    currentVersion: BOTWORK_VERSION,
    trust: loadUpdateTrust(installRoot),
    policy: GOVERNED_POLICY,
    deviceRing: ring,
    log: events,
    sessionId: "runtime",
  });
  const fetcher = new UpdateFetcher({
    manager,
    feedBase,
    ring,
    log: events,
    sessionId: "runtime",
    installRoot,
  });
  const result = await fetcher.checkAndApply();
  printJson(result);
  return result.status === "applied" || result.status === "up-to-date" ? 0 : 1;
}

const USAGE = `botwork - ${BOTWORK_NAME} runtime daemon

usage: botwork <command> [options]
  run         run the daemon in the foreground (what service managers launch)
  start       launch the daemon detached and wait until it reports running
  stop        ask the running daemon to stop (SIGTERM) and wait for exit
  status      print daemon status as JSON
  devices     paired-device roster and pairing control:
              list (offline, folds the event log) | pair-code |
              pair-pending | pair-confirm <requestId> |
              pair-reject <requestId> | revoke <deviceId>
              (all but list go through the running daemon's
              loopback control face; run the daemon with
              --remote-access to open its device channel)
  update      check the update feed once and apply a newer signed package
              (does not need the daemon; --feed/--ring override feed and ring)
  update rollback
              roll back to the previously installed version and boot-check
              it (entry loads, version matches, update state reconciles;
              not a full functional verification; --list reports only)
  install     generate install artifacts; register the service on this platform
              (--dry-run or --platform <other> only stages artifacts)
  uninstall   remove the service registration (data kept unless --purge)
  version     print name and version

options:
  --data-dir <dir>     data directory (default: BOTWORK_DATA_DIR or platform default)
  --platform <p>       win32 | darwin | linux (install artifact target)
  --artifacts-dir <d>  where install artifacts are staged
  --dry-run            install: stage artifacts without registering
  --purge              uninstall: also delete the data directory
  --timeout <ms>       start/stop wait budget
  --feed <url>         update: update feed base URL (default: BOTWORK_UPDATE_FEED or official)
  --ring <ring>        update: update ring, own | seed | stable
  --list               update rollback: report candidates only, change nothing
  --remote-access      run: assemble remote access and open the device
                       channel (or env BOTWORK_REMOTE_ACCESS=1);
                       start/install: forwarded into the daemon or
                       service definition they launch
  --channel-port <n>   run: device channel listen port (default: OS-assigned);
                       start: forwarded to the daemon it launches`;

async function main(argv: string[]): Promise<number> {
  const options = parseArgs(argv);
  switch (options.command) {
    case "run":
      return commandRun(options);
    case "start":
      return commandStart(options);
    case "stop":
      return commandStop(options);
    case "status":
      return commandStatus(options);
    case "devices":
      return commandDevices(options);
    case "update":
      return commandUpdate(options);
    case "install":
      return commandInstall(options);
    case "uninstall":
      return commandUninstall(options);
    case "version":
      printJson({ name: BOTWORK_NAME, version: BOTWORK_VERSION });
      return 0;
    case "help":
    case "--help":
    case "-h":
      console.log(USAGE);
      return 0;
    default:
      console.error(`botwork: unknown command "${options.command}"\n\n${USAGE}`);
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
