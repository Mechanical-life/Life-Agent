// CDP 主干（批 6）：自研 Chrome DevTools Protocol 客户端——浏览器级
// WebSocket 连接、Target 会话（flatten）复用、命令/事件双通道。
// 零依赖：WS 客户端用 Node 内建 WebSocket；Chromium 进程以
// --remote-debugging-port=0 拉起，端口经 DevToolsActivePort 文件发现。
// 纪律：CDP 只绑 127.0.0.1 随机端口、每浏览器独立临时 profile 目录，
// 进程退出/回收由 BrowserManager 统一负责（见 manager.ts）。
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

export class CdpError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CdpError";
    this.code = code;
  }
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export type CdpEventHandler = (params: Record<string, unknown>, sessionId?: string) => void;

/** 一条 CDP 连接（浏览器级）；页面会话经 sessionId 复用同一连接。 */
export class CdpConnection {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, PendingCall>();
  private readonly handlers = new Map<string, Set<CdpEventHandler>>();
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event: MessageEvent) => {
      const text = typeof event.data === "string" ? event.data : "";
      if (!text) return;
      let message: {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        sessionId?: string;
        result?: unknown;
        error?: { code?: number; message?: string };
      };
      try {
        message = JSON.parse(text);
      } catch {
        return; // 非 JSON 帧不属于 CDP，忽略
      }
      if (typeof message.id === "number") {
        const call = this.pending.get(message.id);
        if (!call) return;
        this.pending.delete(message.id);
        if (message.error) {
          call.reject(
            new CdpError(
              "cdp-error",
              `CDP error ${message.error.code ?? "?"}: ${message.error.message ?? "unknown"}`,
            ),
          );
        } else {
          call.resolve(message.result);
        }
        return;
      }
      if (typeof message.method === "string") {
        const set = this.handlers.get(message.method);
        if (set) {
          for (const handler of [...set]) {
            try {
              handler(message.params ?? {}, message.sessionId);
            } catch {
              // 事件处理器故障不拖垮连接（与 EventLog 监听纪律同款）。
            }
          }
        }
      }
    });
    ws.addEventListener("close", () => {
      this.closed = true;
      for (const call of this.pending.values()) {
        call.reject(new CdpError("connection-closed", "CDP connection closed"));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string, timeoutMs = 10_000): Promise<CdpConnection> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try { ws.close(); } catch { /* ignore */ }
        reject(new CdpError("connect-timeout", `CDP connect timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(new CdpConnection(ws));
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new CdpError("connect-failed", `CDP connect failed for ${wsUrl}`));
      });
    });
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** 发一条命令；sessionId 存在时打到页面会话（flatten 模式）。 */
  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    if (this.closed) {
      return Promise.reject(new CdpError("connection-closed", "CDP connection is closed"));
    }
    const id = ++this.nextId;
    const payload = JSON.stringify({
      id,
      method,
      params,
      ...(sessionId ? { sessionId } : {}),
    });
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.ws.send(payload);
    });
  }

  /** 订阅协议事件（可选按页面会话过滤）。返回退订函数。 */
  on(method: string, handler: CdpEventHandler, sessionId?: string): () => void {
    const wrapped: CdpEventHandler = (params, sid) => {
      if (sessionId !== undefined && sid !== sessionId) return;
      handler(params, sid);
    };
    let set = this.handlers.get(method);
    if (!set) {
      set = new Set();
      this.handlers.set(method, set);
    }
    set.add(wrapped);
    return () => {
      set.delete(wrapped);
    };
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // 已关闭则无事
    }
    this.closed = true;
  }
}

/** 解析 Chromium 可执行文件：env 优先，其次 Playwright 缓存，再次系统路径。 */
export function resolveChromiumExecutable(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const fromEnv = env.AF_CHROMIUM_PATH;
  // T-67 同族：路径型 env 在消费点 absolutize，相对值不随 CWD 漂移。
  if (fromEnv && existsSync(fromEnv)) return resolve(fromEnv);
  const cacheRoot = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cacheRoot)) {
    const dirs = readdirSync(cacheRoot)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = join(cacheRoot, dir, "chrome-linux64", "chrome");
      if (existsSync(candidate)) return candidate;
    }
    const shells = readdirSync(cacheRoot)
      .filter((name) => /^chromium_headless_shell-\d+$/.test(name))
      .sort()
      .reverse();
    for (const dir of shells) {
      const candidate = join(cacheRoot, dir, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (existsSync(candidate)) return candidate;
    }
  }
  for (const candidate of [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  const which = spawnSync("which", ["chromium", "chromium-browser", "google-chrome"], {
    encoding: "utf8",
  });
  const first = which.stdout?.split("\n").map((line) => line.trim()).find(Boolean);
  return first || undefined;
}

export interface LaunchOptions {
  executable?: string;
  viewport?: { width: number; height: number };
  /** profile 根目录（缺省系统临时目录下新建）。 */
  profileRoot?: string;
  headless?: boolean;
}

export interface LaunchedBrowser {
  child: ChildProcess;
  wsUrl: string;
  userDataDir: string;
  executable: string;
  /** 强杀进程并等待退出（回收路径）。 */
  kill: () => Promise<void>;
}

const LAUNCH_FLAGS = [
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-blink-features=AutomationControlled",
  "--hide-scrollbars",
  "--mute-audio",
  // 本机容器形态以 root/沙箱受限环境运行所需；生产普通用户形态应去掉
  // （见 batch6-threat-surface.md T-6-06 遗留 4）。
  "--no-sandbox",
];

/** 拉起一个 Chromium（按需、非常驻）：随机调试端口＋独立 profile。 */
export async function launchChromium(options: LaunchOptions = {}): Promise<LaunchedBrowser> {
  const executable = options.executable ?? resolveChromiumExecutable();
  if (!executable) {
    throw new CdpError(
      "chromium-not-found",
      "no Chromium executable found (set AF_CHROMIUM_PATH or install Chromium)",
    );
  }
  const viewport = options.viewport ?? { width: 1280, height: 800 };
  const profileBase = options.profileRoot ?? tmpdir();
  const userDataDir = mkdtempSync(join(profileBase, "af-browser-"));
  const headless = options.headless ?? true;
  const child = spawn(
    executable,
    [
      ...(headless ? ["--headless=new"] : []),
      ...LAUNCH_FLAGS,
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      `--window-size=${viewport.width},${viewport.height}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const portFile = join(userDataDir, "DevToolsActivePort");
  const deadline = Date.now() + 15_000;
  let wsUrl: string | undefined;
  let stderrTail = "";
  // spawn 失败（可执行不存在等）经 'error' 事件报告：必须挂监听，
  // 否则 Node 把它抛成未捕获异常；错误收进变量走统一失败路径。
  let spawnError: Error | undefined;
  child.on("error", (error) => {
    spawnError = error;
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
  });
  while (Date.now() < deadline) {
    if (spawnError || child.exitCode !== null) break;
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, "utf8").split("\n").map((line) => line.trim());
      const port = Number(lines[0]);
      const path = lines[1];
      if (Number.isInteger(port) && port > 0 && path) {
        wsUrl = `ws://127.0.0.1:${port}${path}`;
        break;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!wsUrl) {
    try { child.kill("SIGKILL"); } catch { /* ignore */ }
    throw new CdpError(
      "launch-failed",
      spawnError
        ? `Chromium failed to start: ${spawnError.message}`
        : `Chromium did not expose a DevTools endpoint in time (exit=${child.exitCode ?? "running"}): ${stderrTail.slice(-500)}`,
    );
  }
  return {
    child,
    wsUrl,
    userDataDir,
    executable,
    kill: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once("exit", () => resolve());
        child.kill("SIGKILL");
        setTimeout(resolve, 2000).unref?.();
      }),
  };
}
