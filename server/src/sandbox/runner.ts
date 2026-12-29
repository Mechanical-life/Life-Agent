// 沙箱运行器：进程级隔离执行面（批 3 威胁面 T-3-06/T-3-07）。
// 隔离形态（如实标注）：独立进程组＋网络命名空间＋资源限额；与宿主同
// uid、无 seccomp/uid 映射——是进程档而非强安全边界，真不可信代码走
// container/E2B（二期，见 ContainerBackend 的接口留形）。
// 资源限额：墙钟超时强杀进程组（SIGKILL，含子孙）；RSS 按进程组采样
// 轮询，超限杀组；并发配额不在本层——由管线经批 1 JobRegistry 按
// owner 排队（硬条款 9 的统一配额面）。

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { createServer, connect, isIP, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  WindowsProcessBackend,
  type SpawnPowerShell,
  type WindowsNetworkPolicy,
} from "./windows-job.js";
import {
  SandboxError,
  scrubSandboxEnv,
  validateBackendLimits,
  validateRunSpec,
  type NetworkMode,
  type RunOutcome,
  type RunSpec,
  type SandboxErrorCode,
} from "./run-spec.js";

export {
  SandboxError,
  scrubSandboxEnv,
  type NetworkMode,
  type RunOutcome,
  type RunSpec,
  type SandboxErrorCode,
};

export interface SandboxBackend {
  readonly kind: string;
  run(spec: RunSpec): Promise<RunOutcome>;
}

export interface ProcessBackendOptions {
  defaultTimeoutMs?: number;
  defaultMemoryLimitBytes?: number;
  /** 单流捕获上限（字节）。 */
  maxCaptureBytes?: number;
  /**
   * 缺省网络档（T-84 批四十一，治理 sandbox 旋钮的消费点）：RunSpec
   * 未明示 network 时用此值；再缺省为 "off"。装配按策略填——
   * standard→"off"（隔离），relaxed→"host"（放宽、无命名空间）。
   * 单次 RunSpec 明示值永远优先于本缺省（收紧方向的显式指定不被
   * 装配缺省盖掉）。
   */
  defaultNetworkMode?: NetworkMode;
  /** 每次运行终局回调（管线以此入事件日志 sandbox/run）。 */
  onSettled?: (outcome: RunOutcome) => void;
  /**
   * 有效平台覆盖（缺省 process.platform）：为 "win32" 时 run() 委托
   * WindowsProcessBackend（Job Object 档）；其余走 POSIX 路径，行为
   * 逐字不变。可注入主要为可测性（Linux 上以假 spawn 验 Windows 档）。
   */
  platform?: string;
  /**
   * Windows 档网络策略：本档做不到网络隔离——"downgrade"（缺省）
   * 照跑并在 RunOutcome 如实披露实际网络为 host；"strict" 在要求
   * 隔离（off/loopback）时以 network-isolation-unavailable fail-closed。
   */
  windowsNetworkPolicy?: WindowsNetworkPolicy;
  /** Windows 档可测缝：透传给内部 WindowsProcessBackend。 */
  spawnPowerShell?: SpawnPowerShell;
}

const RSS_POLL_MS = 25;
/** 强杀进程组后等 'close' 的宽限（毫秒）：过期强制落定，见 killGroup 注。 */
const KILL_SETTLE_GRACE_MS = 500;

const BASE_ENV: Readonly<Record<string, string>> = {
  PATH: "/opt:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  LANG: "C.UTF-8",
};

// loop110: scrubSandboxEnv 下沉 run-spec 叶与 Windows 档共用
// （此前 Windows 档 spec.env 未剥离，密钥/loader 键直达作业）。

/** 白名单匹配：精确 host 或 *.domain（不含裸 domain 本身的通配误放）。 */
export function hostAllowed(host: string, allowlist: readonly string[]): boolean {
  if (typeof host !== "string" || !Array.isArray(allowlist)) return false;
  const h = host.toLowerCase().replace(/\.$/, "");
  return allowlist.some((entry) => {
    if (typeof entry !== "string") return false;
    const e = entry.toLowerCase().trim().replace(/\.$/, "");
    if (!e) return false;
    if (e.startsWith("*.")) return h.endsWith(e.slice(1)) && h !== e.slice(2);
    return h === e;
  });
}

function isPrivateIp(ip: string): boolean {
  // loop110: IPv6 全形判定——此前除 ::1/fe80/fc/fd 外的 IPv6
  // 一律落进 IPv4 分支判私网（公网 v6 全拒、可用性假阴性），
  // v4-mapped/NAT64 嵌入私网靠 NaN 误打误撞才拦住。
  if (ip.includes(":")) {
    const v6 = ip.toLowerCase();
    if (v6 === "::1" || v6 === "::") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6)
      ?? /^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    if (mapped) return isPrivateIp(mapped[1] as string);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v6);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1] as string, 16);
      const lo = parseInt(mappedHex[2] as string, 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    const first = parseInt(v6.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (v6.startsWith("2001:db8:") || v6 === "2001:db8::") return true; // documentation
    return false;
  }
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) ||
    // loopcont26: 协议保留/基准/组播段同样非公网（与 aux-fetch 同表）
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * 白名单出网代理（宿主侧，unix socket）：只认 CONNECT 与绝对 URI
 * 的 HTTP 代理请求；host 过白名单、解析到私网一律拒（白名单里
 * 明写 localhost/127.0.0.1 时除外——调用方显式要回环才给回环）。
 * 解析后连 IP 本体，防 DNS rebinding 二次解析换址。
 */
export function startAllowlistProxy(
  socketPath: string,
  allowlist: readonly string[],
): Promise<Server> {
  // loop110: 脏条目在建代理时响亮拒绝——此前 [123] 等到首个请求
  // 进 data 处理器才裸抛 TypeError 打死宿主进程（deep110 F2）。
  if (!Array.isArray(allowlist) || allowlist.some((e) => typeof e !== "string" || !e.trim())) {
    throw new SandboxError("invalid-spec", "allowlist entries must be non-empty host strings");
  }
  const server = createServer((client: Socket) => {
    // loop110: 请求头未齐的慢滴连接此前无超时无限挂（slowloris，
    // deep110 F）；30s 未齐头即断，拨号后由 120s 空闲超时接管。
    client.setTimeout(30_000, () => client.destroy());
    let buf = Buffer.alloc(0);
    const onData = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk]);
      const headEnd = buf.indexOf("\r\n\r\n");
      if (headEnd < 0) {
        if (buf.length > 16384) client.destroy();
        return;
      }
      client.off("data", onData);
      const head = buf.subarray(0, headEnd).toString("latin1");
      const rest = buf.subarray(headEnd + 4);
      const firstLine = head.split("\r\n")[0] ?? "";
      const deny = (why: string): void => {
        client.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n\r\nsandbox egress denied: ${why}\n`);
      };
      let host = "";
      let port = 443;
      let connectMode = false;
      const connectMatch = /^CONNECT\s+(\[[^\]\s]+\]|[^:\s]+):(\d+)\s+/i.exec(firstLine);
      const httpMatch = /^[A-Z]+\s+(https?):\/\/(\[[^\]\s]+\]|[^/:\s]+)(?::(\d+))?/i.exec(firstLine);
      if (connectMatch) {
        connectMode = true;
        host = connectMatch[1] as string;
        port = Number(connectMatch[2]);
      } else if (httpMatch) {
        host = httpMatch[2] as string;
        port = httpMatch[3] ? Number(httpMatch[3]) : httpMatch[1] === "https" ? 443 : 80;
      } else {
        deny("only CONNECT / absolute-URI proxy requests are accepted");
        return;
      }
      // loopcont26: 端口越界此前直达 net.connect 同步抛错，穿透
      // data 处理器打死宿主进程；先验后拨。
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        deny(`invalid port ${port}`);
        return;
      }
      if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
      if (!hostAllowed(host, allowlist)) {
        deny(`host ${host} is not on the sandbox network allowlist`);
        return;
      }
      const literalLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
      const dial = (ips: string[]): void => {
        // loop110: 任一解析地址为私网即全拒（防 rebinding 混答
        // 一公一私），公网地址逐个试拨、连不上换下一个（此前
        // 只拨排序首个，首个黑洞即整请求死）。
        if (!literalLoopback && ips.some((ip) => isPrivateIp(ip))) {
          deny(`host ${host} resolves to a private address`);
          return;
        }
        let index = 0;
        const attempt = (): void => {
          const ip = ips[index] as string;
          let connected = false;
          const upstream = connect(port, ip, () => {
            connected = true;
            if (connectMode) {
              client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
              if (rest.length) upstream.write(rest);
            } else {
              upstream.write(buf);
            }
            client.pipe(upstream);
            upstream.pipe(client);
          });
          upstream.on("error", () => {
            if (!connected && index + 1 < ips.length) { index++; attempt(); }
            else client.destroy();
          });
          client.on("error", () => upstream.destroy());
          // loopcont26: 上游/客户端半开连接不许无限挂（代理 socket
          // 与连接对象泄漏）；空闲 120s 双向销毁。
          upstream.setTimeout(120_000, () => { upstream.destroy(); client.destroy(); });
          client.setTimeout(120_000, () => { client.destroy(); upstream.destroy(); });
        };
        attempt();
      };
      if (isIP(host)) dial([host]);
      else {
        lookup(host, { all: true }, (error, addresses) => {
          if (error || !addresses.length) {
            deny(`cannot resolve ${host}`);
            return;
          }
          const sorted = [...addresses].sort((x, y) => x.family - y.family);
          dial(sorted.map((a) => a.address));
        });
      }
    };
    client.on("data", onData);
    client.on("error", () => client.destroy());
  });
  // loop110: 连接数有帽——此前无界 accept，沙箱内洪水可耗宿主 fd。
  server.maxConnections = 256;
  return new Promise((resolveServer, rejectServer) => {
    server.once("error", rejectServer);
    server.listen(socketPath, () => resolveServer(server));
  });
}

/**
 * chroot 最小根装配脚本（在 unshare -mnpf 的 mount/pid 命名空间
 * 内以 sh 执行；位置参数：工作区、根挂载点、代理目录或空、
 * CPU 秒、node 二进制或空，其后为真实 argv）。任一步失败以
 * 标记行 + 125 退出，运行器据此 fail-closed 抛错，绝不裸跑。
 */
const FS_SETUP_SCRIPT = `
fail() { echo "BW_SANDBOX_SETUP_FAILED: $1" >&2; exit 125; }
WS="$1"; ROOT="$2"; PROXYDIR="$3"; CPU="$4"; NODEBIN="$5"; NBINDS="$6"; TOKEN="$7"; shift 7
# loop110: 装配期 PATH 钉死系统目录——spec.env 的 PATH 此前直达
# 装配脚本，工作区放假 mount/chroot 即可让装配"成功"而命令裸跑
# 或根本不跑、回执却标 fsIsolated（deep110 A3 同族）。命令的
# PATH 在 exec 前恢复（相对命令名查找语义不变）。
SAVED_PATH="$PATH"; PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; export PATH
CHROOT="$(command -v chroot)" || fail no-chroot
[ -n "$CHROOT" ] || fail no-chroot
mount -t tmpfs -o mode=755,size=64m tmpfs "$ROOT" || fail tmpfs-root
mkdir -p "$ROOT/usr" "$ROOT/etc" "$ROOT/workspace" "$ROOT/tmp" "$ROOT/dev" "$ROOT/proc" "$ROOT/opt" "$ROOT/run" || fail mkdir
mount --bind /usr "$ROOT/usr" || fail bind-usr
mount -o remount,bind,ro "$ROOT/usr" || fail ro-usr
ln -s usr/bin "$ROOT/bin"; ln -s usr/sbin "$ROOT/sbin"
ln -s usr/lib "$ROOT/lib"; ln -s usr/lib64 "$ROOT/lib64" 2>/dev/null || true
for f in resolv.conf hosts nsswitch.conf passwd group localtime; do
  if [ -e "/etc/$f" ]; then touch "$ROOT/etc/$f"; mount --bind "/etc/$f" "$ROOT/etc/$f" 2>/dev/null && mount -o remount,bind,ro "$ROOT/etc/$f" 2>/dev/null || true; fi
done
for d in ssl ca-certificates alternatives; do
  if [ -d "/etc/$d" ]; then mkdir -p "$ROOT/etc/$d"; mount --bind "/etc/$d" "$ROOT/etc/$d" 2>/dev/null && mount -o remount,bind,ro "$ROOT/etc/$d" 2>/dev/null || true; fi
done
if [ -n "$NODEBIN" ] && [ -f "$NODEBIN" ]; then
  touch "$ROOT/opt/node"; mount --bind "$NODEBIN" "$ROOT/opt/node" || fail bind-node
  mount -o remount,bind,ro "$ROOT/opt/node" 2>/dev/null || true
fi
# loopcont45: NBINDS host/guest pairs follow, then the real argv.
# Bind+remount-ro each BEFORE chroot; any failure is fail-closed.
BI=0
while [ "$BI" -lt "$NBINDS" ]; do
  BH="$1"; BG="$2"; shift 2
  mkdir -p "$ROOT$BG" || fail bind-extra-mkdir
  mount --bind "$BH" "$ROOT$BG" || fail bind-extra
  mount -o remount,bind,ro "$ROOT$BG" || fail ro-bind-extra
  BI=$((BI + 1))
done
mount --bind "$WS" "$ROOT/workspace" || fail bind-workspace
mount -t tmpfs -o mode=1777,size=256m tmpfs "$ROOT/tmp" || fail tmpfs-tmp
mount -t proc proc "$ROOT/proc" 2>/dev/null || true
mount -t tmpfs -o mode=755,size=1m tmpfs "$ROOT/dev" || fail tmpfs-dev
for d in null zero full random urandom tty; do
  touch "$ROOT/dev/$d"; mount --bind "/dev/$d" "$ROOT/dev/$d" 2>/dev/null || true
done
ln -s /proc/self/fd "$ROOT/dev/fd" 2>/dev/null || true
if [ -n "$PROXYDIR" ]; then
  mkdir -p "$ROOT/run/bw-proxy"
  mount --bind "$PROXYDIR" "$ROOT/run/bw-proxy" || fail bind-proxy
  # loop110: 代理目录只读重挂——此前沙箱内可删 proxy.sock 断
  # 自己的出网、可往宿主 tmp 目录写文件填盘（deep110 G2）。
  mount -o remount,bind,ro "$ROOT/run/bw-proxy" || fail ro-proxy
  ip link set lo up 2>/dev/null || true
  # 转发器必须进 chroot 跑：socket 路径 /run/bw-proxy 只在根内存在。
  "$CHROOT" "$ROOT" /usr/bin/python3 -c '
import socket, threading, sys, traceback
srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", 18080)); srv.listen(64)
def pipe(a, b):
    try:
        while True:
            data = a.recv(65536)
            if not data: break
            b.sendall(data)
    except OSError: pass
    finally:
        try: b.shutdown(socket.SHUT_WR)
        except OSError: pass
def handle(c):
    try:
        u = socket.socket(socket.AF_UNIX); u.connect("/run/bw-proxy/proxy.sock")
    except OSError:
        traceback.print_exc(file=open("/tmp/bw-fwd.log","a")); c.close(); return
    threading.Thread(target=pipe, args=(c, u), daemon=True).start()
    pipe(u, c); c.close(); u.close()
while True:
    c, _ = srv.accept()
    threading.Thread(target=handle, args=(c,), daemon=True).start()
' &
  # 等转发器监听就绪再放行命令，免首个 curl 撞上连接拒绝。
  /usr/bin/python3 -c '
import socket, time
for _ in range(50):
    try:
        socket.create_connection(("127.0.0.1", 18080), timeout=0.2).close(); break
    except OSError:
        time.sleep(0.04)
' 2>/dev/null || true
fi
ulimit -t "$CPU" 2>/dev/null || true
ulimit -f 524288 2>/dev/null || true
ulimit -n 1024 2>/dev/null || true
export HOME=/workspace
# loop110: 就绪标记带每运行随机 token——运行器据此确认隔离真
# 建立；命令伪造 BW_SANDBOX_SETUP_FAILED 不再冒充装配失败，
# unshare 本身失败（无标记）也不再冒充命令退出码（deep110 G）。
echo "BW_SANDBOX_READY:$TOKEN" >&2
PATH="$SAVED_PATH"; export PATH
exec "$CHROOT" "$ROOT" /bin/sh -c 'cd /workspace || exit 125; exec "$@"' bw-sandbox "$@"
`;

let unshareBin: string | null | undefined;
let ipAvailable: boolean | undefined;

function checkBinary(name: string): boolean {
  const probe = spawnSync(name, name === "unshare" ? ["--version"] : ["-V"], {
    stdio: "ignore",
  });
  return !probe.error;
}

/**
 * loop110: unshare 只认固定系统目录的绝对路径——此前 argv[0]
 * 裸名经 spec.env 的 PATH 解析，工作区放一个假 unshare 即可
 * 完全绕过网络/文件隔离、回执仍标已隔离（deep110 A2/A3，
 * shell_exec 的 env+工作区写权限模型全有）。固定目录没有即
 * fail-closed，绝不回落 PATH 查找。
 */
function resolveUnshare(): string | null {
  if (unshareBin === undefined) {
    unshareBin = ["/usr/bin/unshare", "/bin/unshare", "/usr/sbin/unshare", "/sbin/unshare"]
      .find((candidate) => existsSync(candidate)) ?? null;
  }
  return unshareBin;
}

/** 进程组 RSS 合计（字节）：扫 /proc 同组进程的 VmRSS。 */
function groupRssBytes(pgid: number): number {
  let totalKb = 0;
  let pids: string[];
  try {
    pids = readdirSync("/proc");
  } catch {
    return 0;
  }
  for (const pid of pids) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const closeParen = stat.lastIndexOf(")");
      if (closeParen < 0) continue;
      const fields = stat.slice(closeParen + 2).split(" ");
      const pgrp = Number(fields[2]); // state(0) ppid(1) pgrp(2)
      if (pgrp !== pgid) continue;
      const status = readFileSync(`/proc/${pid}/status`, "utf8");
      const match = /VmRSS:\s+(\d+)\s*kB/.exec(status);
      if (match) totalKb += Number(match[1]);
    } catch {
      // 进程在采样间隙退出：跳过
    }
  }
  return totalKb * 1024;
}

export class ProcessBackend implements SandboxBackend {
  readonly kind = "process";
  private readonly defaultTimeoutMs: number;
  private readonly defaultMemoryLimitBytes: number;
  private readonly maxCaptureBytes: number;
  private readonly defaultNetworkMode: NetworkMode | undefined;
  private readonly onSettled: ((outcome: RunOutcome) => void) | undefined;
  private readonly platform: string;
  private readonly windowsBackend: WindowsProcessBackend | undefined;

  constructor(options: ProcessBackendOptions = {}) {
    const limits = validateBackendLimits(options);
    this.defaultTimeoutMs = limits.defaultTimeoutMs;
    this.defaultMemoryLimitBytes = limits.defaultMemoryLimitBytes;
    this.maxCaptureBytes = limits.maxCaptureBytes;
    if (options.onSettled !== undefined && typeof options.onSettled !== "function") {
      throw new SandboxError("invalid-spec", "onSettled must be a function");
    }
    if (options.platform !== undefined && (typeof options.platform !== "string" || !options.platform)) {
      throw new SandboxError("invalid-spec", "platform must be a non-empty string");
    }
    this.defaultNetworkMode = options.defaultNetworkMode;
    this.onSettled = options.onSettled;
    this.platform = options.platform ?? process.platform;
    if (this.platform === "win32") {
      // Windows 委托：onSettled 不透传——终局回调由本层统一发一次。
      this.windowsBackend = new WindowsProcessBackend({
        defaultTimeoutMs: this.defaultTimeoutMs,
        defaultMemoryLimitBytes: this.defaultMemoryLimitBytes,
        maxCaptureBytes: this.maxCaptureBytes,
        ...(this.defaultNetworkMode !== undefined ? { defaultNetworkMode: this.defaultNetworkMode } : {}),
        ...(options.windowsNetworkPolicy !== undefined ? { windowsNetworkPolicy: options.windowsNetworkPolicy } : {}),
        ...(options.spawnPowerShell !== undefined ? { spawnPowerShell: options.spawnPowerShell } : {}),
      });
    }
  }

  private wrapForNetwork(argv: string[], network: NetworkMode, readyToken: string): string[] {
    if (network === "host") return argv;
    const unshare = resolveUnshare();
    if (!unshare) {
      throw new SandboxError(
        "network-isolation-unavailable",
        "network isolation requested but `unshare` is unavailable in fixed system paths; refusing to run without it (fail-closed)",
      );
    }
    // loop110: 命名空间内先发带 token 的就绪标记再 exec 命令——
    // unshare 失败（权限/不存在）时无标记，运行器据此抛
    // network-isolation-unavailable，不再把 unshare 的退出码
    // 冒充命令结果且回执标已隔离。
    const ready = `echo "BW_SANDBOX_READY:${readyToken}" >&2; exec "$@"`;
    if (network === "off") return [unshare, "-n", "/bin/sh", "-c", ready, "sh", ...argv];
    // loopback：新命名空间内拉起 lo，仅回环可达（白名单模拟档的底座）。
    // 拉起 lo 需要对新命名空间的 CAP_NET_ADMIN：以 -U -r 进用户命名
    // 空间映射 root 后获得（本机实测：裸 -n 下 ip link set 被 EPERM）。
    if (ipAvailable === undefined) ipAvailable = checkBinary("ip");
    if (!ipAvailable) {
      throw new SandboxError(
        "network-isolation-unavailable",
        "loopback mode needs the `ip` tool to raise lo inside the namespace",
      );
    }
    // loop110: ip 查找钉死系统 PATH（spec.env PATH 可放假 ip），
    // 拉 lo 失败即无就绪标记 fail-closed（此前失败静默照跑、
    // 回执标 loopback 已隔离而 lo 实际没起）。
    return [
      unshare, "-Urn", "/bin/sh", "-c",
      `S="$PATH"; PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; ip link set lo up 2>/dev/null || exit 125; PATH="$S"; ${ready}`,
      "sh", ...argv,
    ];
  }

  /** onSettled 观察者抛错不许吞掉已完成的运行结果（loop110）。 */
  private emitSettled(outcome: RunOutcome): void {
    try { this.onSettled?.(outcome); } catch { /* 事件日志失败不改运行结局 */ }
  }

  async run(spec: RunSpec): Promise<RunOutcome> {
    // loop110: 形状校验两档共用且在 Windows 委托之前——脏
    // network/fsIsolation/allowlist/限额不再静默降级照跑。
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
    if (this.windowsBackend) {
      const outcome = await this.windowsBackend.run(spec);
      this.emitSettled(outcome);
      return outcome;
    }
    const { allowlist, network, fsIsolated, timeoutMs, cpuLimitSeconds } = validated;
    const memoryLimit = validated.memoryLimitBytes;
    if (network === "allowlist" && !fsIsolated) {
      throw new SandboxError(
        "invalid-spec",
        "network=allowlist requires fsIsolation=workspace (the egress proxy socket is bind-mounted into the isolated root)",
      );
    }
    // loop110: 每运行随机就绪 token（隔离档必有）——装配/命名
    // 空间真建立才发出，运行器据此 fail-closed，见 FS_SETUP_SCRIPT。
    const readyToken = fsIsolated || network !== "host" ? randomBytes(12).toString("hex") : "";
    // —— 文件系统隔离装配（line C）：mount+pid(+net) 命名空间内
    // chroot 最小根；不可用 fail-closed，绝不静默裸跑。——
    let rootfsDir: string | undefined;
    let proxyDir: string | undefined;
    let proxyServer: Server | undefined;
    let argv: string[];
    if (fsIsolated) {
      if (this.platform !== "linux") {
        throw new SandboxError(
          "fs-isolation-unavailable",
          `fsIsolation=workspace needs Linux mount namespaces (platform=${this.platform}); refusing to run unisolated`,
        );
      }
      const unshare = resolveUnshare();
      if (!unshare) {
        throw new SandboxError(
          "fs-isolation-unavailable",
          "fsIsolation=workspace requested but `unshare` is unavailable in fixed system paths; refusing to run unisolated (fail-closed)",
        );
      }
      const command = [...spec.command];
      // code_run 的 node 是宿主 nvm 路径，根内不存在：绑定到
      // /opt/node 并改写 argv[0]；其余宿主绝对路径不进根。
      const nodeBin = command[0] === process.execPath ? process.execPath : "";
      if (nodeBin) command[0] = "/opt/node";
      const binds45 = [...(spec.fsReadOnlyBinds ?? [])];
      // loop110: binds 先验后建临时目录/代理——此前校验失败时
      // 已启动的代理 server 与临时目录泄漏不回收。
      for (const b of binds45) {
        if (!/^\/opt\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(b.guest)
          || b.guest.split("/").includes("..") || !b.host.startsWith("/") || !existsSync(b.host)) {
          throw new SandboxError("invalid-spec",
            `fsReadOnlyBinds guest must be a clean /opt/* path and host an existing absolute path: ${b.guest} <- ${b.host}`);
        }
      }
      rootfsDir = mkdtempSync(join(tmpdir(), "bw-rootfs-"));
      try {
        if (network === "allowlist") {
          proxyDir = mkdtempSync(join(tmpdir(), "bw-proxy-"));
          proxyServer = await startAllowlistProxy(join(proxyDir, "proxy.sock"), allowlist);
        }
      } catch (error) {
        if (rootfsDir) rmSync(rootfsDir, { recursive: true, force: true });
        if (proxyDir) rmSync(proxyDir, { recursive: true, force: true });
        throw error;
      }
      // loop110: 加 -U -r 用户命名空间——裸 -mnpf 下 ip link set
      // lo up EPERM（lo 拉不起来），allowlist 转发器绑 127.0.0.1
      // 后命令根本连不上，allowlist 正向出网在基线即断（存量
      // 用例只测拒绝面未发现，deep110/unit 实证）；非 root 桌面
      // 装配 mount 同样靠 userns 才成立。loopback 档早已 -Urn。
      const flags = network === "host" ? "-Umpfr" : "-Umnpfr";
      argv = [
        unshare, flags, "/bin/sh", "-c", FS_SETUP_SCRIPT, "bw-sandbox",
        spec.cwd, rootfsDir, proxyDir ?? "", String(cpuLimitSeconds), nodeBin,
        String(binds45.length), readyToken,
        ...binds45.flatMap((b) => [b.host, b.guest]),
        ...command,
      ];
    } else {
      let inner = [...spec.command];
      if (spec.cpuLimitSeconds !== undefined) {
        // loop110: cpuLimitSeconds 此前只在 fs 隔离装配脚本里
        // 生效，非隔离档静默忽略（deep110 B2 ulimit unlimited）。
        // 非隔离档以 sh ulimit 包裹同口径强制（CPU/文件大小/
        // fd 数与隔离档一致）；命令不存在仍 spawn-failed，不
        // 冒充 sh 的 127。
        const argv0 = inner[0] as string;
        const pathDirs = (scrubSandboxEnv(spec.env).PATH ?? (BASE_ENV.PATH as string)).split(":");
        const found = argv0.includes("/")
          ? existsSync(argv0)
          : pathDirs.some((dir) => dir && existsSync(join(dir, argv0)));
        if (!found) {
          throw new SandboxError("spawn-failed", `spawn failed: command not found: ${argv0.slice(0, 120)}`);
        }
        inner = ["/bin/sh", "-c",
          'ulimit -t "$1" 2>/dev/null; ulimit -f 524288 2>/dev/null; ulimit -n 1024 2>/dev/null; shift; exec "$@"',
          "bw-sandbox", String(cpuLimitSeconds), ...inner];
      }
      argv = this.wrapForNetwork(inner, network, readyToken);
    }
    const startedAt = Date.now();
    let readySeen110 = false;

    let outcome: RunOutcome;
    try {
      outcome = await new Promise<RunOutcome>((resolveOutcome, rejectOutcome) => {
      let child: ChildProcess;
      try {
        child = spawn(argv[0]!, argv.slice(1), {
          cwd: spec.cwd,
          env: {
            ...BASE_ENV,
            HOME: fsIsolated ? "/workspace" : spec.cwd,
            ...scrubSandboxEnv(spec.env),
            ...(network === "allowlist"
              ? {
                  http_proxy: "http://127.0.0.1:18080",
                  https_proxy: "http://127.0.0.1:18080",
                  HTTP_PROXY: "http://127.0.0.1:18080",
                  HTTPS_PROXY: "http://127.0.0.1:18080",
                  no_proxy: "localhost,127.0.0.1",
                  NO_PROXY: "localhost,127.0.0.1",
                  // loop110: all_proxy 同钉代理——此前 spec.env
                  // 的 all_proxy 可把认它的工具指向别处。
                  all_proxy: "http://127.0.0.1:18080",
                  ALL_PROXY: "http://127.0.0.1:18080",
                }
              : {}),
          },
          detached: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (error) {
        rejectOutcome(
          new SandboxError("spawn-failed", `spawn failed: ${error instanceof Error ? error.message : String(error)}`),
        );
        return;
      }
      const pid = child.pid;
      // loop110: 捕获按原始字节计帽（此前按 UTF-16 字符计，
      // 中文输出实际可达帽的 3 倍字节）；StringDecoder 解码
      // 防多字节字符跨 chunk 撕裂。帽外字节只计数不留存。
      interface Capture { chunks: Buffer[]; kept: number; seen: number }
      const mkCapture = (): Capture => ({ chunks: [], kept: 0, seen: 0 });
      const outCap = mkCapture();
      const errCap = mkCapture();
      let captureTruncated = false;
      let errHead = "";
      const readyMarker = readyToken ? `BW_SANDBOX_READY:${readyToken}` : "";
      let timedOut = false;
      let memoryExceeded = false;
      let settled = false;
      // 子进程本体的退出事实（'exit' 先于 'close' 到达）：强杀后的
      // 兜底落定以此为准，本体未退出时按 SIGKILL 记。
      let exitSeen = false;
      let exitCodeSeen: number | null = null;
      let exitSignalSeen: NodeJS.Signals | null = null;
      let graceTimer: NodeJS.Timeout | undefined;

      const decodeCapture = (cap: Capture): string => {
        const decoder = new StringDecoder("utf8");
        let text = decoder.write(Buffer.concat(cap.chunks, cap.kept));
        if (cap.seen <= this.maxCaptureBytes) text += decoder.end();
        return text;
      };
      const buildOutcome = (exitCode: number | null, signal: NodeJS.Signals | null): RunOutcome => ({
        exitCode,
        signal,
        stdout: decodeCapture(outCap),
        // 就绪标记是装配面内部信号，不进命令 stderr 回执。
        stderr: readyMarker
          ? decodeCapture(errCap).replace(`${readyMarker}\n`, "")
          : decodeCapture(errCap),
        captureTruncated,
        timedOut,
        memoryExceeded,
        durationMs: Date.now() - startedAt,
        network,
        command: [...spec.command],
        tier: "process",
        networkIsolated: network !== "host",
        fsIsolated,
        ...(network === "allowlist" ? { networkAllowlist: allowlist } : {}),
        isolationNotes: [
          ...(fsIsolated
            ? ["filesystem isolation: mount+pid namespace, chroot minimal root (read-only /usr, workspace at /workspace, tmpfs /tmp; host /root, other tenants and secrets do not exist inside)."]
            : ["no filesystem isolation requested for this run (host paths visible to the command)."]),
          ...(network === "host"
            ? ["host network requested: no network isolation (networkIsolated=false)."]
            : network === "allowlist"
              ? [`egress allowlist via host proxy: ${allowlist.join(", ")} (all other hosts and private addresses denied).`]
              : ["network namespace isolation via unshare (off: no interfaces; loopback: lo only)."]),
        ],
      });
      const settle = (outcome: RunOutcome): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poller);
        if (graceTimer !== undefined) clearTimeout(graceTimer);
        resolveOutcome(outcome);
      };
      const killGroup = (): void => {
        if (pid !== undefined) {
          try {
            process.kill(-pid, "SIGKILL");
          } catch {
            try {
              child.kill("SIGKILL");
            } catch { /* 已退出 */ }
          }
        }
        // 落定兜底（挂死探针定性，2026-11-29）：'close' 要等全部继
        // 承了 stdio 管道的进程都关掉写端才触发；命令若以 setsid 等
        // 手段把子孙送出进程组并继续攥着管道，强杀够不到它，
        // 'close' 永不来、run() 永不落定（实测 setsid sleep 30 在
        // 2s 超时后仍拖到 30s 自然退出才落定，长命守护进程即永久
        // 挂死）。强杀后给一个宽限期，等不到 'close' 就销毁流并以
        // 已捕获输出＋已知退出事实强制落定；正常路径（'close' 在
        // 宽限内到达）行为逐字不变。
        if (graceTimer === undefined && !settled) {
          graceTimer = setTimeout(() => {
            try { child.stdout?.destroy(); } catch { /* 已关 */ }
            try { child.stderr?.destroy(); } catch { /* 已关 */ }
            try { child.stdin?.destroy(); } catch { /* 已关 */ }
            settle(buildOutcome(exitSeen ? exitCodeSeen : null, exitSeen ? exitSignalSeen : "SIGKILL"));
          }, KILL_SETTLE_GRACE_MS);
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        killGroup();
      }, timeoutMs);
      const poller = setInterval(() => {
        if (pid === undefined) return;
        if (groupRssBytes(pid) > memoryLimit) {
          memoryExceeded = true;
          killGroup();
        }
      }, RSS_POLL_MS);

      const collect = (cap: Capture, chunk: Buffer): void => {
        cap.seen += chunk.length;
        if (cap.kept < this.maxCaptureBytes) {
          const take = chunk.subarray(0, this.maxCaptureBytes - cap.kept);
          cap.chunks.push(take);
          cap.kept += take.length;
        }
        if (cap.seen > this.maxCaptureBytes) captureTruncated = true;
      };
      child.stdout?.on("data", (chunk: Buffer) => collect(outCap, chunk));
      child.stderr?.on("data", (chunk: Buffer) => {
        // 就绪标记在原始流头检测（捕获帽再小也不误判装配失败）。
        if (readyMarker && errHead.length < 8192) {
          errHead = (errHead + chunk.toString("latin1")).slice(0, 8192);
          if (errHead.includes(readyMarker)) readySeen110 = true;
        }
        collect(errCap, chunk);
      });
      child.on("exit", (exitCode, signal) => {
        exitSeen = true;
        exitCodeSeen = exitCode;
        exitSignalSeen = signal;
      });
      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poller);
        if (graceTimer !== undefined) clearTimeout(graceTimer);
        rejectOutcome(new SandboxError("spawn-failed", `spawn failed: ${error.message}`));
      });
      child.on("close", (exitCode, signal) => {
        // loop110: 本体退出后强杀进程组残留——此前命令后台起
        // 的子进程（sleep/守护）在 run() 返回后继续活在宿主上
        // 无人回收（deep110 D）；setsid 逃组者仍够不到（登记，
        // fs 隔离档 pid 命名空间随 init 死亡全清）。
        if (pid !== undefined) {
          try { process.kill(-pid, "SIGKILL"); } catch { /* 组已空 */ }
        }
        settle(buildOutcome(exitCode, signal));
      });
      // loopcont26: 子进程先退出时 stdin 写端 EPIPE 无监听会以
      // uncaughtException 打死宿主；吞掉写端错误，结局以
      // exit/close 为准。
      child.stdin?.on("error", () => undefined);
      if (spec.input !== undefined) child.stdin?.end(spec.input);
      else child.stdin?.end();
      });
    } finally {
      // 挂载随命名空间死亡自动消失；宿主侧只剩空目录与代理 socket。
      proxyServer?.close();
      if (rootfsDir) rmSync(rootfsDir, { recursive: true, force: true });
      if (proxyDir) rmSync(proxyDir, { recursive: true, force: true });
    }
    if (readyToken && !readySeen110) {
      throw new SandboxError(
        fsIsolated ? "fs-isolation-unavailable" : "network-isolation-unavailable",
        `sandbox isolation setup did not confirm (${outcome.stderr.trim().slice(0, 200)}); refusing to report an unisolated run as isolated`,
      );
    }

    this.emitSettled(outcome);
    return outcome;
  }
}

/**
 * container 档后端：仅接口留形（一期不实现，定版 §2.7）。
 * 调用即抛 not-implemented——fail-closed 的响亮失败，绝不静默降级到
 * 进程档冒充容器隔离。
 */
export class ContainerBackend implements SandboxBackend {
  readonly kind = "container";
  constructor(
    readonly config: {
      image: string;
      networkAllowlist: readonly string[];
      memoryLimitBytes?: number;
    },
  ) {}
  async run(_spec: RunSpec): Promise<RunOutcome> {
    throw new SandboxError(
      "not-implemented",
      "container sandbox tier is interface-only in phase 1 (no container runtime); refusing to run",
    );
  }
}

export interface SandboxTierInfo {
  platform: string;
  /** 档名：POSIX "process" / Windows "windows-job"。 */
  tier: string;
  /** 进程组能力（杀组含子孙的机制）。 */
  processGroup: string;
  /** 内存限额能力（强制方式）。 */
  memoryLimit: string;
  /** 网络隔离能力（如实：Windows 档为 none）。 */
  networkIsolation: string;
  /** 人话说明。 */
  note: string;
}

/**
 * 沙箱档能力描述符（按平台）：四项能力如实标注——Windows 档进程组与
 * 内存限额是真的（Job Object），网络隔离是假的做不到，描述符明说，
 * 与 RunOutcome 的披露口径一致。
 */
export function sandboxTierInfo(platform: string = process.platform): SandboxTierInfo {
  if (platform === "win32") {
    return {
      platform,
      tier: "windows-job",
      processGroup: "job-object (KILL_ON_JOB_CLOSE + TerminateJobObject kills the whole job, children included)",
      memoryLimit: "os-enforced (JOB_OBJECT_LIMIT_PROCESS_MEMORY) + PeakJobMemoryUsed polling termination",
      networkIsolation: "none (host network; downgrade-with-disclosure by default, strict policy fails closed)",
      note: "Windows 档：进程组强杀与内存限额由 Job Object 真实强制，墙钟超时齐备；网络隔离做不到——缺省降级照跑并如实披露实际为宿主网络，strict 档要求隔离时直接拒绝执行。",
    };
  }
  return {
    platform,
    tier: "process",
    processGroup: "posix-process-group (detached group, SIGKILL to the group, children included)",
    memoryLimit: "polling (process-group RSS sampled from /proc; over-limit kills the group)",
    networkIsolation: "namespace (unshare: off = no network, loopback = lo only, allowlist = lo + host egress proxy with host allowlist, host = no isolation)",
    note: "POSIX 档：独立进程组＋unshare 网络命名空间＋进程组 RSS 轮询限额；fsIsolation=workspace 时另加 mount+pid 命名空间 chroot 最小根（工作区外路径不存在）与 CPU/文件大小 ulimit；与宿主同 uid、无 seccomp，仍是进程档而非容器级强边界。",
  };
}

/** 按工作区档位选后端：container → 留形后端（调用即拒）；其余 → 进程后端（win32 时其内部委托 Windows 档）。 */
export function backendForTier(
  tier: "read-only" | "workspace-write" | "container",
  options: ProcessBackendOptions & { containerImage?: string } = {},
): SandboxBackend {
  // loop110: 脏 tier 此前静默落进程档（deep110 B3）——装配写错
  // 档名必须响亮拒绝，不许把 container 意图降成进程档照跑。
  if (tier !== "read-only" && tier !== "workspace-write" && tier !== "container") {
    throw new SandboxError("invalid-spec", `unknown sandbox tier: ${String(tier).slice(0, 40)}`);
  }
  if (tier === "container") {
    return new ContainerBackend({
      image: options.containerImage ?? "unconfigured",
      networkAllowlist: [],
    });
  }
  return new ProcessBackend(options);
}

/**
 * 出网白名单的「接口模拟」后端（验收口径）：一期无 container 运行时，
 * 以进程后端的 loopback 命名空间形态验证白名单语义——白名单仅含回环
 * 地址时，子进程可达回环、不可达外部。白名单含回环以外的条目时直接
 * 拒绝（模拟边界如实：本档模拟不了任意主机白名单）。
 */
export function createAllowlistSimulationBackend(
  allowlist: readonly string[],
  options: ProcessBackendOptions = {},
): SandboxBackend {
  if (!Array.isArray(allowlist) || allowlist.some((h) => typeof h !== "string")) {
    throw new SandboxError("invalid-spec", "allowlist simulation entries must be host strings");
  }
  const nonLoopback = allowlist.filter(
    (host) => host !== "127.0.0.1" && host !== "localhost" && host !== "::1",
  );
  if (nonLoopback.length) {
    throw new SandboxError(
      "not-implemented",
      `allowlist simulation only covers loopback entries in phase 1; cannot simulate: ${nonLoopback.join(", ")}`,
    );
  }
  const inner = new ProcessBackend(options);
  return {
    kind: "allowlist-simulation",
    // loop110: 模拟档钉 loopback 时摘掉 allowlist 字段——
    // network+allowlist 冲突校验下不摘会误拒合法模拟调用。
    run: (spec) => {
      const { networkAllowlist: _dropped, ...rest } = spec;
      return inner.run({ ...rest, network: "loopback" });
    },
  };
}
