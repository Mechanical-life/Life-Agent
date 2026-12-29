// 沙箱运行规格叶（D30 解耦）：NetworkMode/RunSpec/RunOutcome 与
// SandboxError 自 runner.ts 逐字迁入，零 import。runner（POSIX 进程档）
// 与 windows-job（Windows Job Object 档）同依赖本叶，互不反向引用——
// 全图最后一对运行时环由此消除。runner import 后原名 re-export，
// 导出面与 SandboxError 类同一性（instanceof）不变；本叶不进
// sandbox/index.ts 公共面（内部接缝）。

export type NetworkMode = "off" | "loopback" | "host" | "allowlist";

export interface RunSpec {
  /** argv 数组（不经 shell 拼接；要 shell 语义显式传 ["/bin/sh","-c",...]）。 */
  command: readonly string[];
  cwd: string;
  /** 显式附加环境变量（宿主 env 不整体继承，防密钥外带；密钥形状的键名一律剥离）。 */
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  /** 进程组 RSS 上限（字节）。 */
  memoryLimitBytes?: number;
  network?: NetworkMode;
  input?: string;
  /**
   * 文件系统隔离（2026-12-13 line C）： "workspace" 时在 mount+pid
   * 命名空间里 chroot 到最小根——只读 /usr、选择性 /etc、工作区
   * 绑定到 /workspace、tmpfs /tmp 与 /proc（仅自身 pid）；宿主
   * /root、其他租户、vault、env 文件在根内根本不存在。不可用时
   * fail-closed 抛 fs-isolation-unavailable，绝不静默降级裸跑。
   * 缺省 "none"（媒体等宿主路径工具保持原行为，逐调用显式 opt-in）。
   */
  fsIsolation?: "workspace" | "none";
  /**
   * loopcont45: extra read-only bind mounts inside the isolated
   * root (host dir -> guest path under /opt/). For platform
   * tooling the workspace must not supply itself — e.g. the
   * platform typescript package at /opt/typescript for
   * code_diagnostics, whose tsconfig is workspace-controlled and
   * therefore must never run with host paths visible. Requires
   * fsIsolation="workspace"; guest paths are validated to /opt/*
   * with no dot segments; a failed bind/remount-ro fails the
   * whole run closed (125), never a writable fallback.
   */
  fsReadOnlyBinds?: readonly { host: string; guest: string }[];
  /**
   * 出网白名单（network="allowlist" 时必填）：host 或 *.domain。
   * 实现＝网络命名空间（仅回环）＋宿主侧 CONNECT/HTTP 代理经
   * unix socket 入根，白名单外与私网解析一律 403——不是全封，
   * 也不是全开。curl/wget/pip/npm 经 *_proxy 环境变量走代理。
   */
  networkAllowlist?: readonly string[];
  /** CPU 秒上限（ulimit -t）；缺省按墙钟超时推导。 */
  cpuLimitSeconds?: number;
}

export interface RunOutcome {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** 任一流的捕获是否因上限被截断（原始字节口径）。 */
  captureTruncated: boolean;
  timedOut: boolean;
  memoryExceeded: boolean;
  durationMs: number;
  network: NetworkMode;
  command: readonly string[];
  /** 执行档名（"process" POSIX 进程档 / "windows-job" Windows Job Object 档）。 */
  tier?: string;
  /** 本次运行的网络是否真被隔离（如实标注，不许假称）。 */
  networkIsolated?: boolean;
  /** 隔离强度与降级披露的人话说明。 */
  isolationNotes?: string[];
  /** 本次运行是否真做了文件系统隔离（chroot 最小根）。 */
  fsIsolated?: boolean;
  /** allowlist 档实际生效的白名单（审计口径）。 */
  networkAllowlist?: string[];
}

export type SandboxErrorCode =
  | "invalid-spec"
  | "network-isolation-unavailable"
  | "fs-isolation-unavailable"
  | "spawn-failed"
  | "not-implemented";

export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  constructor(code: SandboxErrorCode, message: string) {
    super(message);
    this.name = "SandboxError";
    this.code = code;
  }
}

// loop110: env 剥离与 RunSpec 形状校验下沉本叶——POSIX runner 与
// Windows job 两档共用同一口径（此前 Windows 档 spec.env 未剥离、
// 两档脏形状校验不一致：network/fsIsolation 脏值静默降级、
// host+allowlist 冲突静默走宿主网、allowlist 脏条目进代理后
// 在 data 处理器里裸抛打死宿主进程，deep110 A/B/F2/H 实证）。

/** 密钥形状的 env 键名：调用方显式传也不进沙箱（密钥隔离，line C）。 */
const SECRET_ENV_KEY = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|AUTH|PRIVATE|SESSION|COOKIE|JWT|BEARER|DSN|DATABASE_URL|MONGO|REDIS_URL|AMQP|(?:^|_)(?:MNEMONIC|SALT|OTP|WALLET|SIGNING|SEED)(?:_|$))/i;
// loopcont26 + loop110: 动态加载/解释器注入/工具命令执行键——显式
// env 里带 LD_PRELOAD/NODE_OPTIONS/PYTHONPATH/PYTHONBREAKPOINT/
// GOFLAGS(-exec)/GIT_SSH_COMMAND/LESSOPEN/OPENSSL_CONF 等等于在
// 沙箱进程或其子工具启动前注入宿主代码路径，与密钥剥离同级一律
// 不进；TMPDIR/KUBECONFIG/DOCKER_HOST/XDG_RUNTIME_DIR 等把工具
// 指向宿主状态目录的键同列。
const LOADER_ENV_KEY = /^(?:LD_|DYLD_|NODE_OPTIONS$|NODE_PATH$|NODE_EXTRA_CA_CERTS$|PYTHONPATH$|PYTHONSTARTUP$|PYTHONHOME$|PYTHONBREAKPOINT$|RUBYOPT$|RUBYLIB$|GEM_HOME$|GEM_PATH$|PERL5OPT$|PERL5LIB$|PERLLIB$|CLASSPATH$|JAVA_TOOL_OPTIONS$|_JAVA_OPTIONS$|GOFLAGS$|RUSTC_WRAPPER$|RUSTC_WORKSPACE_WRAPPER$|BASH_ENV$|ENV$|ZDOTDIR$|GIT_SSH_COMMAND$|GIT_EXTERNAL_DIFF$|GIT_PAGER$|LESSOPEN$|LESSCLOSE$|PAGER$|MANPAGER$|EDITOR$|VISUAL$|BROWSER$|OPENSSL_CONF$|OPENSSL_MODULES$|CURL_CA_BUNDLE$|SSL_CERT_FILE$|SSL_CERT_DIR$|MYSQL_PWD$|PGPASSFILE$|TMPDIR$|KUBECONFIG$|DOCKER_HOST$|XDG_RUNTIME_DIR$|GPG_AGENT_INFO$)/i;

export function scrubSandboxEnv(
  env: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!env || typeof env !== "object" || Array.isArray(env)) return out;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== "string") continue;
    if (!key || key === "__proto__" || key.includes("=") || key.includes("\0")) continue;
    if (value.includes("\0")) continue;
    if (SECRET_ENV_KEY.test(key) || LOADER_ENV_KEY.test(key)) continue;
    out[key] = value;
  }
  return out;
}

const NETWORK_MODES: ReadonlySet<string> = new Set(["off", "loopback", "host", "allowlist"]);

export interface ValidatedRunSpec {
  allowlist: string[];
  network: NetworkMode;
  fsIsolated: boolean;
  timeoutMs: number;
  memoryLimitBytes: number;
  cpuLimitSeconds: number;
}

function invalidSpec(message: string): SandboxError {
  return new SandboxError("invalid-spec", message);
}

/**
 * 后端构造限额校验（loop110）：maxCaptureBytes 此前不验——NaN/
 * Infinity 时捕获上限永不触发（无界内存），负数全截断；脏
 * defaultNetworkMode 静默当 loopback 跑。构造期响亮拒绝。
 */
export function validateBackendLimits(options: {
  defaultTimeoutMs?: number;
  defaultMemoryLimitBytes?: number;
  maxCaptureBytes?: number;
  defaultNetworkMode?: NetworkMode;
}): { defaultTimeoutMs: number; defaultMemoryLimitBytes: number; maxCaptureBytes: number } {
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
  const defaultMemoryLimitBytes = options.defaultMemoryLimitBytes ?? 256 * 1024 * 1024;
  const maxCaptureBytes = options.maxCaptureBytes ?? 1024 * 1024;
  if (!Number.isFinite(defaultTimeoutMs) || defaultTimeoutMs < 1 || defaultTimeoutMs > 2_147_483_647) {
    throw invalidSpec(`defaultTimeoutMs must be within 1..2147483647, got ${defaultTimeoutMs}`);
  }
  if (!Number.isFinite(defaultMemoryLimitBytes) || defaultMemoryLimitBytes < 1) {
    throw invalidSpec(`defaultMemoryLimitBytes must be a positive finite number, got ${defaultMemoryLimitBytes}`);
  }
  if (!Number.isFinite(maxCaptureBytes) || maxCaptureBytes < 0 || maxCaptureBytes > 64 * 1024 * 1024) {
    throw invalidSpec(`maxCaptureBytes must be within 0..67108864, got ${maxCaptureBytes}`);
  }
  if (options.defaultNetworkMode !== undefined && !NETWORK_MODES.has(options.defaultNetworkMode)) {
    throw invalidSpec(`defaultNetworkMode must be off|loopback|host|allowlist, got ${String(options.defaultNetworkMode).slice(0, 40)}`);
  }
  return { defaultTimeoutMs, defaultMemoryLimitBytes, maxCaptureBytes: Math.floor(maxCaptureBytes) };
}

/**
 * RunSpec 形状校验 + 归一（loop110，两档共用）：脏形状一律
 * invalid-spec 响亮拒绝，绝不静默降级——network/fsIsolation
 * 脏值此前照跑且回执标注假隔离档、host+allowlist 冲突此前
 * 静默走宿主全网、allowlist 字符串此前按字符展开、脏条目
 * 此前进代理后裸抛。合法现行调用不变（空字符串参数放行，
 * 仅 argv[0] 须非空）。
 */
export function validateRunSpec(
  spec: RunSpec,
  defaults: { defaultTimeoutMs: number; defaultMemoryLimitBytes: number; defaultNetworkMode?: NetworkMode },
): ValidatedRunSpec {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw invalidSpec("run spec must be an object");
  }
  if (!Array.isArray(spec.command) || spec.command.length === 0 || spec.command.length > 4096
    || spec.command.some((part) => typeof part !== "string" || part.includes("\0"))
    || (spec.command[0] as string).length === 0) {
    throw invalidSpec("command must be a non-empty argv array of strings (argv[0] non-empty, no NUL bytes)");
  }
  if (typeof spec.cwd !== "string" || spec.cwd.length === 0 || spec.cwd.includes("\0")) {
    throw invalidSpec("cwd must be a non-empty string");
  }
  if (spec.env !== undefined) {
    if (!spec.env || typeof spec.env !== "object" || Array.isArray(spec.env)) {
      throw invalidSpec("env must be an object of name/value pairs");
    }
    const entries = Object.entries(spec.env);
    if (entries.length > 256) throw invalidSpec("env has too many entries (max 256)");
    for (const [key, value] of entries) {
      if (!key || key.length > 128 || key === "__proto__" || key.includes("=") || key.includes("\0")) {
        throw invalidSpec(`invalid env name ${JSON.stringify(key.slice(0, 40))}`);
      }
      if (typeof value !== "string" || value.length > 65_536 || value.includes("\0")) {
        throw invalidSpec(`env.${key.slice(0, 40)} must be a string of at most 65536 chars without NUL bytes`);
      }
    }
  }
  if (spec.input !== undefined && (typeof spec.input !== "string" || spec.input.length > 16 * 1024 * 1024)) {
    throw invalidSpec("input must be a string of at most 16777216 chars");
  }
  if (spec.network !== undefined && !NETWORK_MODES.has(spec.network)) {
    throw invalidSpec(`network must be off|loopback|host|allowlist, got ${String(spec.network).slice(0, 40)}`);
  }
  if (spec.fsIsolation !== undefined && spec.fsIsolation !== "workspace" && spec.fsIsolation !== "none") {
    throw invalidSpec(`fsIsolation must be workspace|none, got ${String(spec.fsIsolation).slice(0, 40)}`);
  }
  if (spec.networkAllowlist !== undefined && !Array.isArray(spec.networkAllowlist)) {
    throw invalidSpec("networkAllowlist must be an array of host strings");
  }
  const allowlist = [...(spec.networkAllowlist ?? [])];
  if (allowlist.length > 256) throw invalidSpec("networkAllowlist has too many entries (max 256)");
  for (const entry of allowlist) {
    if (typeof entry !== "string" || !entry.trim() || entry.length > 253
      || !/^(\*\.)?[A-Za-z0-9._:-]+$/.test(entry.trim())
      || (entry.match(/:/g) ?? []).length === 1) {
      throw invalidSpec(`networkAllowlist entry must be a host or *.domain string, got ${JSON.stringify(String(entry).slice(0, 60))}`);
    }
  }
  if (spec.fsReadOnlyBinds !== undefined && !Array.isArray(spec.fsReadOnlyBinds)) {
    throw invalidSpec("fsReadOnlyBinds must be an array of {host, guest}");
  }
  if ((spec.fsReadOnlyBinds?.length ?? 0) > 64) throw invalidSpec("fsReadOnlyBinds has too many entries (max 64)");
  for (const bind of spec.fsReadOnlyBinds ?? []) {
    if (!bind || typeof bind !== "object" || typeof bind.host !== "string" || typeof bind.guest !== "string") {
      throw invalidSpec("fsReadOnlyBinds entries must be {host: string, guest: string}");
    }
  }
  const network = spec.network ?? (allowlist.length ? "allowlist" : defaults.defaultNetworkMode ?? "off");
  if (allowlist.length && network !== "allowlist") {
    throw invalidSpec(`networkAllowlist conflicts with network=${network}; send one (allowlist egress is never silently dropped)`);
  }
  if (network === "allowlist" && !allowlist.length) {
    throw invalidSpec("network=allowlist requires a non-empty networkAllowlist");
  }
  const fsIsolated = spec.fsIsolation === "workspace";
  if ((spec.fsReadOnlyBinds?.length ?? 0) > 0 && !fsIsolated) {
    throw invalidSpec("fsReadOnlyBinds requires fsIsolation=workspace (binds only exist inside the isolated root)");
  }
  const timeoutMs = spec.timeoutMs ?? defaults.defaultTimeoutMs;
  const memoryLimitBytes = spec.memoryLimitBytes ?? defaults.defaultMemoryLimitBytes;
  // loopcont26: 限额形状先验——NaN/Infinity/负数/超 setTimeout
  // 上限（2^31-1，溢出成 ~1ms 立即强杀）此前或永不超时、或
  // 内存限额永不触发、或 ulimit 拿到 NaN 静默失效。非法即
  // invalid-spec 响亮拒绝，不猜不钳。
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw invalidSpec(`timeoutMs must be within 1..2147483647, got ${timeoutMs}`);
  }
  if (!Number.isFinite(memoryLimitBytes) || memoryLimitBytes < 1) {
    throw invalidSpec(`memoryLimitBytes must be a positive finite number, got ${memoryLimitBytes}`);
  }
  if (spec.cpuLimitSeconds !== undefined
    && (!Number.isFinite(spec.cpuLimitSeconds) || spec.cpuLimitSeconds < 1)) {
    throw invalidSpec(`cpuLimitSeconds must be a positive finite number, got ${spec.cpuLimitSeconds}`);
  }
  const cpuLimitSeconds = Math.max(
    1,
    Math.floor(spec.cpuLimitSeconds ?? Math.ceil(timeoutMs / 1000) + 2),
  );
  return { allowlist, network, fsIsolated, timeoutMs, memoryLimitBytes, cpuLimitSeconds };
}
