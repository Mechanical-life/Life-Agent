// 远程浏览器后端（T-155 接线批）：host-b 分配服务客户端——按令牌
// 分配带围栏的 headless Chrome 会话，CDP 连接指向服务返回的会话
// 专属转发口。对接契约见 krlite-browser-service-report-2026-11-29
// 第七节：POST /sessions → GET {cdpHttpBase}/json/version → 改写
// webSocketDebuggerUrl 的源为 connect.host:connect.port → 现有
// CdpConnection；任务结束显式 DELETE，不只等服务端空闲回收。
//
// 失败纪律（响亮失败）：后端不可达/鉴权失败/名额满一律抛带明确
// code 的 BrowserError，文案说清「远程浏览器后端出问题」——绝不
// 静默降级成本地拉起或「没有浏览器」。令牌只经 Authorization 头
// 发送，永不入日志/错误文案。
import { BrowserError } from "./session.js";
import { sleep } from "../runtime/sleep.js"; /* D124 */
import { errorMessage } from "../runtime/value-checks.js"; /* D185 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { encodeUriComponent } from "../runtime/encode-uri-component.js"; /* D212 */
import { fetchValue } from "../runtime/fetch-value.js"; /* D264 */
import { responseText } from "../runtime/response-text.js"; /* D313 */
import type {
  RemoteBrowserAllocatorPort,
  RemoteBrowserHandle,
} from "./remote-allocator.js";
export type { RemoteBrowserHandle } from "./remote-allocator.js";

export interface RemoteBrowserConfig {
  /** 分配 API 基址，如 http://browser-allocator.example.invalid:8901（仅 tailnet 可达）。 */
  apiBase: string;
  /** 分配 API 令牌（装配层自令牌文件读入；空串＝未配齐，分配时响亮报错）。 */
  token: string;
  /** 单次分配 HTTP 请求超时（缺省 30s：韩美往返＋Chrome 冷启动在服务端等齐才回）。 */
  allocateTimeoutMs?: number;
  /** /json/version 探测超时（缺省 20s）。 */
  versionTimeoutMs?: number;
  /** 名额满（429）退避序列：总等待约 30s 后响亮报 busy（缺省 1/2/4/8/15s）。 */
  busyRetryDelaysMs?: readonly number[];
  /** 透传给服务端的会话空闲回收（缺省用服务端缺省 10 分钟）。 */
  idleMs?: number;
  /** 透传给服务端的会话最长存活（缺省用服务端缺省 30 分钟）。 */
  maxLifeMs?: number;
}

const DEFAULT_BUSY_DELAYS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000];

/** 把 CDP 自报的 ws 源（127.0.0.1:<cdpPort>）改写为转发口 host:port，路径不变。 */
export function rewriteWsOrigin(wsUrl: string, host: string, port: number): string {
  const parsed = new URL(wsUrl);
  parsed.hostname = host;
  parsed.port = String(port);
  return parsed.toString();
}

export class RemoteBrowserAllocator implements RemoteBrowserAllocatorPort {
  private readonly apiBase: string;
  private readonly token: string;
  private readonly allocateTimeoutMs: number;
  private readonly versionTimeoutMs: number;
  private readonly busyRetryDelaysMs: readonly number[];
  private readonly idleMs: number | undefined;
  private readonly maxLifeMs: number | undefined;

  constructor(config: RemoteBrowserConfig) {
    this.apiBase = stripTrailingSlashes(config.apiBase) /* D191 */;
    this.token = config.token;
    this.allocateTimeoutMs = config.allocateTimeoutMs ?? 30_000;
    this.versionTimeoutMs = config.versionTimeoutMs ?? 20_000;
    this.busyRetryDelaysMs = config.busyRetryDelaysMs ?? DEFAULT_BUSY_DELAYS;
    this.idleMs = config.idleMs;
    this.maxLifeMs = config.maxLifeMs;
  }

  private get hostLabel(): string {
    try {
      return new URL(this.apiBase).host;
    } catch {
      return this.apiBase;
    }
  }

  private async request(
    method: string,
    path: string,
    timeoutMs: number,
    body?: Record<string, unknown>,
  ): Promise<{ status: number; json: Record<string, unknown> | undefined }> {
    let response: Response;
    try {
      response = await fetchValue(`${this.apiBase}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: abortSignalTimeout(timeoutMs),
      });
    } catch (error) {
      throw new BrowserError(
        "remote-browser-unreachable",
        `remote browser backend at ${this.hostLabel} is unreachable (${errorMessage(error) /* D185 */}). ` +
          "The browser itself exists — its remote backend is down or the network path to it is broken. Retry later; do not tell the user this bot has no browser.",
      );
    }
    const text = await responseText(response).catch(() => "");
    let json: Record<string, unknown> | undefined;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    } catch {
      json = undefined;
    }
    return { status: response.status, json };
  }

  /** 分配一个远程会话并解析出可直连的 CDP wsUrl。 */
  async allocate(profileKey?: string): Promise<RemoteBrowserHandle> {
    if (!this.token) {
      throw new BrowserError(
        "remote-browser-misconfigured",
        "remote browser backend is configured but its access token could not be loaded (token file missing or empty). " +
          "This is a deployment configuration problem — report it as such; do not tell the user this bot has no browser.",
      );
    }
    const body: Record<string, unknown> = {
      // Phase 4 per-user persistent profile: an opaque hash key only
      // (never a raw user/bot id); the backend keeps that profile dir
      // across sessions and falls back to a temp profile when busy.
      ...(profileKey && /^[a-f0-9]{32,64}$/.test(profileKey) ? { profileKey } : {}),
      ...(this.idleMs !== undefined ? { idleMs: this.idleMs } : {}),
      ...(this.maxLifeMs !== undefined ? { maxLifeMs: this.maxLifeMs } : {}),
    };
    let allocated: { id: string; cdpHttpBase: string; host: string; port: number; browserVersion?: string } | undefined;
    for (let attempt = 0; ; attempt++) {
      const { status, json } = await this.request("POST", "/sessions", this.allocateTimeoutMs, body);
      if (status === 429) {
        const delay = this.busyRetryDelaysMs[attempt];
        if (delay === undefined) {
          throw new BrowserError(
            "remote-browser-busy",
            `remote browser backend at ${this.hostLabel} has all its session slots in use and stayed busy through the retry window. ` +
              "Ask the user to retry in a little while; do not tell them this bot has no browser.",
          );
        }
        await sleep(delay);
        continue;
      }
      if (status === 401 || status === 403) {
        throw new BrowserError(
          "remote-browser-auth",
          `remote browser backend at ${this.hostLabel} rejected the access token (HTTP ${status}). ` +
            "This is a deployment configuration problem — report it as such; do not tell the user this bot has no browser.",
        );
      }
      if (status !== 201 || !json || typeof json.id !== "string") {
        const detail = json && typeof json.error === "string" ? json.error : `HTTP ${status}`;
        throw new BrowserError(
          "remote-browser-failed",
          `remote browser backend at ${this.hostLabel} failed to allocate a session: ${detail}`,
        );
      }
      const connect = json.connect as { host?: unknown; port?: unknown; cdpHttpBase?: unknown } | undefined;
      if (
        !connect ||
        typeof connect.host !== "string" ||
        typeof connect.port !== "number" ||
        typeof connect.cdpHttpBase !== "string"
      ) {
        throw new BrowserError(
          "remote-browser-failed",
          `remote browser backend at ${this.hostLabel} returned a malformed session allocation (missing connect info)`,
        );
      }
      allocated = {
        id: json.id,
        cdpHttpBase: connect.cdpHttpBase,
        host: connect.host,
        port: connect.port,
        ...(typeof json.browserVersion === "string" ? { browserVersion: json.browserVersion } : {}),
      };
      break;
    }

    // 经转发口取浏览器级 ws 地址：/json/version 的 webSocketDebuggerUrl
    // 源是 host-b 本机 127.0.0.1:<cdpPort>，必须改写为转发 host:port。
    let wsUrl: string;
    try {
      const version = await this.fetchVersion(allocated.cdpHttpBase);
      const raw = version.webSocketDebuggerUrl;
      if (typeof raw !== "string" || !raw) {
        throw new Error("response carries no webSocketDebuggerUrl");
      }
      wsUrl = rewriteWsOrigin(raw, allocated.host, allocated.port);
    } catch (error) {
      await this.releaseQuiet(allocated.id);
      throw new BrowserError(
        "remote-browser-unreachable",
        `remote browser session ${allocated.id} was allocated at ${this.hostLabel} but its CDP endpoint did not answer (${errorMessage(error) /* D185 */}). ` +
          "The session was released again. This is a backend/network failure — retry later; do not tell the user this bot has no browser.",
      );
    }

    let released = false;
    const id = allocated.id;
    return {
      remoteSessionId: id,
      wsUrl,
      browserVersion: allocated.browserVersion,
      release: async () => {
        if (released) return;
        released = true;
        await this.releaseQuiet(id);
      },
    };
  }

  private async fetchVersion(cdpHttpBase: string): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchValue(`${stripTrailingSlashes(cdpHttpBase) /* D191 */}/json/version`, {
        signal: abortSignalTimeout(this.versionTimeoutMs),
      });
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
    if (response.status !== 200) {
      throw new Error(`GET /json/version answered HTTP ${response.status}`);
    }
    return (await response.json()) as Record<string, unknown>;
  }

  private async releaseQuiet(id: string): Promise<void> {
    // 释放失败不许把关闭路径拖死（服务端 reaper 兜底），但也不许
    // 静默（1.8.33）：DELETE 发不出/被拒一律 stderr 留痕——会话 id
    // 与状态可复盘，令牌永不入日志。404＝服务端已收走，算已释放。
    try {
      const response = await fetchValue(`${this.apiBase}/sessions/${encodeUriComponent(id)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${this.token}` },
        signal: abortSignalTimeout(10_000),
      });
      if (!response.ok && response.status !== 404) {
        console.error(
          `browser: remote session release rejected (session=${id} at ${this.hostLabel}): HTTP ${response.status}; the server-side reaper remains the backstop`,
        );
      }
    } catch (error) {
      console.error(
        `browser: remote session release failed (session=${id} at ${this.hostLabel}): ${errorMessage(error) /* D185 */}; the server-side reaper remains the backstop`,
      );
    }
  }

  /** 健康探针（装配自检/测试用；失败抛 BrowserError 同族）。 */
  async health(): Promise<{ sessions: number; maxSessions: number }> {
    const { status, json } = await this.request("GET", "/health", 10_000);
    if (status !== 200 || !json) {
      throw new BrowserError(
        "remote-browser-failed",
        `remote browser backend at ${this.hostLabel} health check answered HTTP ${status}`,
      );
    }
    return {
      sessions: typeof json.sessions === "number" ? json.sessions : -1,
      maxSessions: typeof json.maxSessions === "number" ? json.maxSessions : -1,
    };
  }
}
