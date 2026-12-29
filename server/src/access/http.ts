// 出网传输默认实现（fetch）与 HTTP 错误分类。
// 分类口径（借 FCC failover 两级语义之「先重试后切换」设计，独立实现）：
// 429/5xx/超时/网络错误＝可重试（耗尽后由网关切下一链条目）；其余 4xx＝
// 请求本身的问题，切换无益，直接失败。状态逐项入日志原因码。
// 限流特判（TG 稳定性修复批，2026-11-23）：部分上游（如 Fable 中转）
// 把限流回成 403＋{"error":{"type":"rate_limit_error"}} 而非标准 429——
// 只看状态码会把它误判成鉴权失败、绕过重试与兜底链整单杀死。故在
// 本层按错误体结构化字段（error.type/code）与 Retry-After 头二次
// 判定：命中即归限流类（code=upstream-rate-limit、可重试），并把
// 上游明示的等待秒数（头/错误体数值字段/错误体 message 的
// "try again in N seconds" 句式）解析成 retryAfterMs 随错误上抛，
// 网关据此等待重试。真鉴权 403（authentication_error 等）不命中、
// 维持 upstream-client-error 原判。
import { createBrotliDecompress, createGunzip, createInflate, type Gunzip } from "node:zlib";
import type { IncomingMessage } from "node:http";
import { AccessError, type HttpTransport } from "./types.js";
import { classifyProviderError, providerClassRetryable } from "./compat.js";
import { isTimeoutError } from "./timeout-error.js"; /* D119 */
import { clipText as truncate } from "../runtime/clip-text.js"; /* D122 */
import { urlHostOrNull } from "../runtime/url-host.js"; /* D140 */
import { errorMessage } from "../runtime/value-checks.js"; /* D187 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D195 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { dateParse } from "../runtime/date-parse.js"; /* D215 */
import { bufferConcat } from "../runtime/buffer-concat.js"; /* D216 */
import { promiseRace } from "../runtime/promise-race.js"; /* D222 */
import { newTextDecoder } from "../runtime/text-decoder.js"; /* D246 */
import { textDecoderDecode } from "../runtime/text-decoder-decode.js"; /* D278 */
import { textDecoderDecodeStream } from "../runtime/text-decoder-decode-stream.js"; /* D281 */
import { newAbortController } from "../runtime/abort-controller.js"; /* D247 */
import { newURL } from "../runtime/new-url.js"; /* D249 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */
import { fetchValue } from "../runtime/fetch-value.js"; /* D264 */
import { includesNewline } from "../runtime/includes-newline.js"; /* D299 */
import { responseText } from "../runtime/response-text.js"; /* D313 */
import {
  SsrfPinError,
  pinnedRequest,
  resolvePublicAddresses,
  type LookupFn,
  type PinnedAddress,
  type PinnedRequestOptions,
} from "./ssrf-pin.js";

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 529 || status === 408 || (status >= 500 && status <= 599);
}

/** 限流等待封顶：上游让等再久，单次重试间隔也不超过 30 秒。 */
export const RATE_LIMIT_WAIT_CAP_MS = 30_000;

/** 错误体里表明显流的结构化 type/code 取值（小写归一后比对）。 */
const RATE_LIMIT_TYPE_TOKENS: ReadonlySet<string> = new Set([
  "rate_limit_error",
  "rate_limit_exceeded",
  "rate_limit",
  "too_many_requests",
  "too_many_requests_error",
]);

export interface RateLimitSignal {
  hit: boolean;
  retryAfterMs?: number;
}

type HeaderBag = Headers | Record<string, string> | undefined;

function headerValue(headers: HeaderBag, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const record = headers as Record<string, string>;
  for (const key of Object.keys(record)) {
    if (key.toLowerCase() === name) return record[key];
  }
  return undefined;
}

/** Retry-After 头：秒数形或 HTTP-date 形，解析成毫秒（已封顶）。 */
function retryAfterHeaderMs(headers: HeaderBag): number | undefined {
  const raw = headerValue(headers, "retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), RATE_LIMIT_WAIT_CAP_MS);
  }
  const at = dateParse(raw);
  if (!numberIsNaN(at)) {
    return Math.min(Math.max(0, at - Date.now()), RATE_LIMIT_WAIT_CAP_MS);
  }
  return undefined;
}

/**
 * 限流信号解析（纯函数）：错误体 JSON 的 error.type/error.code 命中
 * 限流取值，或 403/429 携带 Retry-After 头，即判限流。等待秒数取
 * 顺序：错误体数值字段（retry_after/retryAfter，秒）→ 错误体
 * message 的 "try again in N seconds" 句式 → Retry-After 头。
 */
export function rateLimitSignal(status: number, bodyText: string, headers?: HeaderBag): RateLimitSignal {
  const headerMs = retryAfterHeaderMs(headers);
  let bodyHit = false;
  let bodyMs: number | undefined;
  if (bodyText) {
    try {
      const parsed: unknown = JSON.parse(bodyText);
      const root = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
      const err =
        root.error && typeof root.error === "object"
          ? (root.error as Record<string, unknown>)
          : root;
      for (const field of [err.type, err.code, root.type]) {
        if (typeof field === "string" && RATE_LIMIT_TYPE_TOKENS.has(trimLowerCase(field))) {
          bodyHit = true;
        }
      }
      for (const candidate of [err.retry_after, err.retryAfter, root.retry_after]) {
        if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0) {
          bodyMs = Math.min(Math.round(candidate * 1000), RATE_LIMIT_WAIT_CAP_MS);
          break;
        }
      }
      if (bodyMs === undefined && typeof err.message === "string") {
        const m = /try again in (\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i.exec(err.message)
          ?? /retry after (\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i.exec(err.message);
        if (m) bodyMs = Math.min(Math.round(Number(m[1]) * 1000), RATE_LIMIT_WAIT_CAP_MS);
      }
    } catch {
      // 错误体非 JSON：只剩头信号可用（下方按状态＋头判定）。
    }
  }
  const hit = bodyHit || (headerMs !== undefined && (status === 403 || status === 429));
  if (!hit) return { hit: false };
  const retryAfterMs = bodyMs ?? headerMs;
  return { hit: true, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) };
}

export function httpError(
  status: number,
  bodyText: string,
  where: string,
  headers?: HeaderBag,
): AccessError {
  const message = `${where}: HTTP ${status}${bodyText ? `: ${truncate(bodyText, 300)}` : ""}`;
  const signal = rateLimitSignal(status, bodyText, headers);
  // loopcont36: 统一分类挂上错误（compat 自愈/网关 unknown 重试/
  // 失败面共用一份口径）；quota/auth/badreq 不因状态码误重试。
  const headerRecord: Record<string, string> = {};
  const ra = headerValue(headers, "retry-after");
  if (ra) headerRecord["retry-after"] = ra;
  const classified = classifyProviderError({ status, body: bodyText, headers: headerRecord });
  const compatFields = {
    providerClass: classified.class,
    repairAction: classified.action,
    ...(classified.param ? { repairParam: classified.param } : {}),
    ...(classified.renameTo ? { repairRenameTo: classified.renameTo } : {}),
  };
  if (signal.hit || classified.class === "rate-limit") {
    const retryAfterMs = signal.retryAfterMs ?? classified.retryAfterMs;
    return new AccessError("upstream-rate-limit", message, {
      status,
      retryable: true,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      ...compatFields,
    });
  }
  const retryable = providerClassRetryable(classified.class) || isRetryableStatus(status);
  return new AccessError(
    retryable ? "upstream-retryable" : "upstream-client-error",
    message,
    { status, retryable, ...compatFields },
  );
}

/* D119: isTimeoutError 收口 access/timeout-error 叶。 */

/** 把传输层抛错统一成 AccessError（超时/网络＝可重试，其余原样包装）。 */
export function wrapTransportError(error: unknown, where: string): AccessError {
  if (error instanceof AccessError) return error;
  if (isTimeoutError(error)) {
    return new AccessError("upstream-timeout", `${where}: request timed out`, { retryable: true });
  }
  const message = errorMessage(error) /* D187 */;
  return new AccessError("upstream-network", `${where}: ${message}`, { retryable: true });
}

async function withTimeout<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = newAbortController();
  let timedOut = false;
  const timer = setTimeoutValue(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onOuterAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", onOuterAbort, { once: true });
  }
  try {
    return await run(controller.signal);
  } catch (error) {
    // 本地定时器触发的超时统一成 TimeoutError（否则 abort reason 是普通
    // Error，分类器会误判为网络错误，failover 原因码失真）；外部 signal
    // 的取消不算超时，原样上抛。
    if (timedOut) throw new DOMException(`timed out after ${timeoutMs}ms`, "TimeoutError");
    throw error;
  } finally {
    clearTimeoutValue(timer);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

/** 默认传输：Node fetch。仅供生产装配；测试注入假传输或本地 mock。 */
export const fetchTransport: HttpTransport = {
  async postJson(url, init) {
    try {
      const response = await withTimeout(init.timeoutMs, init.signal, (signal) =>
        fetchValue(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...init.headers },
          body: JSON.stringify(init.body),
          signal,
        }),
      );
      const text = await responseText(response);
      let json: unknown = null;
      if (text.trim()) {
        try {
          json = JSON.parse(text);
        } catch {
          throw httpError(response.status, text, `POST ${safeHost(url)}`, response.headers);
        }
      }
      if (!response.ok) throw httpError(response.status, text, `POST ${safeHost(url)}`, response.headers);
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });
      return { status: response.status, json, headers };
    } catch (error) {
      throw wrapTransportError(error, `POST ${safeHost(url)}`);
    }
  },

  async *postLines(url, init) {
    let response: Response;
    try {
      response = await withTimeout(init.timeoutMs, init.signal, (signal) =>
        fetchValue(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...init.headers },
          body: JSON.stringify(init.body),
          signal,
        }),
      );
    } catch (error) {
      throw wrapTransportError(error, `POST ${safeHost(url)}`);
    }
    if (!response.ok) {
      const text = await responseText(response).catch(() => "");
      throw httpError(response.status, text, `POST ${safeHost(url)}`, response.headers);
    }
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = newTextDecoder();
    let buffer = "";
    /* loopcont32: withTimeout only covered response headers — an
       abort during body streaming did nothing until the next chunk
       (stop lagged seconds behind provider batching). Cancel the
       reader on abort so read() settles immediately. */
    const onAbort32 = () => { void reader.cancel(init.signal?.reason).catch(() => {}); };
    if (init.signal) {
      if (init.signal.aborted) onAbort32();
      else init.signal.addEventListener("abort", onAbort32, { once: true });
    }
    try {
      for (;;) {
        if (init.signal?.aborted) {
          throw init.signal.reason instanceof Error
            ? init.signal.reason
            : new DOMException("aborted", "AbortError");
        }
        const { done, value } = await reader.read();
        if (done) break;
        buffer += textDecoderDecodeStream(decoder, value, { stream: true });
        let index: number;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index).trim();
          buffer = buffer.slice(index + 1);
          if (line) yield line;
        }
      }
      const tail = buffer.trim();
      if (tail) yield tail;
    } catch (error) {
      throw wrapTransportError(error, `POST ${safeHost(url)}`);
    } finally {
      init.signal?.removeEventListener("abort", onAbort32);
    }
  },
};

/** 日志/错误消息里只露主机名，不露完整 URL（路径可能含敏感参数）。
 * D140: 本体收口 runtime/url-host urlHostOrNull（与 runtime/
 * scorecard 私有 safeHost 同体双副本，仅回退异），原名导出
 * 包装与 "(invalid-url)" 回退保留，调用点零改。 */
export function safeHost(url: string): string {
  return urlHostOrNull(url) ?? "(invalid-url)";
}

// —— 凭据端点钉扎传输（loopfix12fw，收 loopfix11 残留）——
// 自定义 baseUrl（BYOK 中转）run 时出网的专用传输：主机只解析一次、
// 每个答案必须公网、TCP 只拨已验证地址（ssrf-pin），关掉保存时
// pinned 验证与 run 时裸 fetch 二次解析之间的 DNS-rebinding 窗口。
// 重定向只跟 307/308（方法＋body 按规范保留），逐跳同等重验＋重钉；
// 跨源或 https→http 降级时剥凭据头（用户为一家中转填的钥不许被
// 307 递给另一家）。301/302/303 不跟随：fetch 会把 POST 降成 GET，
// 对聊天端点无意义，且 sites 保存验证本就拒重定向端点——原样以
// 客户端错误上抛。官方/运营者白名单面不走这里（guardTransport
// 路由，见 domain-allowlist.ts），行为逐字不变。
const PINNED_MAX_REDIRECTS = 3;
/** postJson 响应体上限：自定义端点不许以无界 body 撑爆进程内存。 */
const PINNED_JSON_MAX_BYTES = 32 * 1024 * 1024;
/** postLines 单行缓冲上限（无换行的慢滴流同理封顶）。 */
const PINNED_LINE_MAX_CHARS = 8 * 1024 * 1024;
const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set([
  "authorization",
  "x-api-key",
  "cookie",
  "proxy-authorization",
]);

export interface PinnedCredTransportDeps {
  /** DNS 解析注入面（测试）；生产缺省 dns.lookup。 */
  lookupFn?: LookupFn;
  /** 钉扎拨号注入面（测试记录已验证地址集）；生产缺省 pinnedRequest。 */
  pinnedRequestImpl?: (
    url: URL,
    addresses: readonly PinnedAddress[],
    options: PinnedRequestOptions,
  ) => Promise<IncomingMessage>;
}

function stripCrossOriginHeaders(
  headers: Record<string, string>,
  from: URL,
  to: URL,
): Record<string, string> {
  const downgrade = from.protocol === "https:" && to.protocol !== "https:";
  if (from.origin === to.origin && !downgrade) return { ...headers };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!CREDENTIAL_HEADERS.has(k.toLowerCase())) out[k] = v;
  }
  return out;
}

function decodedStream(res: IncomingMessage): NodeJS.ReadableStream {
  const enc = String(res.headers["content-encoding"] || "").toLowerCase();
  if (!enc) return res;
  let decoder: Gunzip | null = null;
  if (/\bgzip\b/.test(enc)) decoder = createGunzip();
  else if (/\bdeflate\b/.test(enc)) decoder = createInflate();
  else if (/\bbr\b/.test(enc)) decoder = createBrotliDecompress();
  if (!decoder) return res;
  res.on("error", (e) => decoder!.destroy(e));
  return res.pipe(decoder);
}

async function readPinnedText(res: IncomingMessage, maxBytes: number): Promise<string> {
  const stream = decodedStream(res);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > maxBytes) {
      res.destroy();
      throw new AccessError(
        "upstream-client-error",
        `response body too large (exceeds ${maxBytes} bytes)`,
        { retryable: false },
      );
    }
    chunks.push(chunk);
  }
  return bufferConcat(chunks).toString("utf8");
}

function pinnedHeadersRecord(res: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(res.headers)) {
    if (value !== undefined) headers[key] = Array.isArray(value) ? value.join(", ") : value;
  }
  return headers;
}

/**
 * 造一只钉扎传输。timeoutMs 是连接＋响应头的总钟（含 DNS 与全部
 * 重定向跳，逐跳只剩余额度）；body 流式读取不占此钟、靠 signal
 * 取消，与 fetchTransport 同口径。错误分类与 fetchTransport 一致
 * （httpError/wrapTransportError），SSRF 拒绝为 domain-not-allowlisted
 * 不可重试（与守卫拒绝同码，failover 不换链重试同一坏端点）。
 */
export function createPinnedCredTransport(deps: PinnedCredTransportDeps = {}): HttpTransport {
  const dial = deps.pinnedRequestImpl ?? pinnedRequest;

  async function pinnedPost(
    url: string,
    init: { headers: Record<string, string>; body: unknown; timeoutMs: number; signal?: AbortSignal },
  ): Promise<{ res: IncomingMessage; finalUrl: URL }> {
    const payload = bufferFrom(JSON.stringify(init.body) ?? "null", "utf8");
    const deadline = Date.now() + init.timeoutMs;
    let current: URL;
    try {
      current = new URL(url);
    } catch {
      throw new AccessError("domain-not-allowlisted", `POST ${safeHost(url)}: invalid target url`, {
        retryable: false,
      });
    }
    let hopHeaders: Record<string, string> = {
      "content-type": "application/json",
      ...init.headers,
    };
    for (let hop = 0; ; hop++) {
      if (
        (current.protocol !== "https:" && current.protocol !== "http:") ||
        current.username ||
        current.password ||
        !current.hostname
      ) {
        throw new AccessError(
          "domain-not-allowlisted",
          `POST ${safeHost(current.href)}: target url is not a public http(s) endpoint`,
          { retryable: false },
        );
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new AccessError("upstream-timeout", `POST ${safeHost(current.href)}: request timed out`, {
          retryable: true,
        });
      }
      let addresses: PinnedAddress[];
      try {
        // DNS 解析本身不吃 signal：与超时/取消竞速，否则慢解析能
        // 把总钟拖穿（推演 E3/E4 钉住此面）。
        addresses = await promiseRace([
          resolvePublicAddresses(current.hostname, deps.lookupFn),
          newPromise<never>((_resolve, reject) => {
            const timer = setTimeoutValue(
              () => reject(new DOMException(`timed out after ${remaining}ms`, "TimeoutError")),
              remaining,
            );
            timer.unref?.();
            if (init.signal) {
              if (init.signal.aborted) {
                clearTimeoutValue(timer);
                reject(
                  init.signal.reason instanceof Error
                    ? init.signal.reason
                    : new DOMException("aborted", "AbortError"),
                );
              } else {
                init.signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeoutValue(timer);
                    reject(
                      init.signal!.reason instanceof Error
                        ? init.signal!.reason
                        : new DOMException("aborted", "AbortError"),
                    );
                  },
                  { once: true },
                );
              }
            }
          }),
        ]);
      } catch (error) {
        if (error instanceof SsrfPinError && error.code === "private-address") {
          throw new AccessError(
            "domain-not-allowlisted",
            `POST ${safeHost(current.href)}: target host resolves to a non-public address`,
            { retryable: false },
          );
        }
        throw wrapTransportError(error, `POST ${safeHost(current.href)}`);
      }
      let res: IncomingMessage;
      try {
        res = await dial(current, addresses, {
          method: "POST",
          headers: { ...hopHeaders, "content-length": String(payload.byteLength) },
          body: payload,
          timeoutMs: Math.max(1, deadline - Date.now()),
          ...(init.signal ? { signal: init.signal } : {}),
        });
      } catch (error) {
        throw wrapTransportError(error, `POST ${safeHost(current.href)}`);
      }
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if ((status === 307 || status === 308) && location) {
        res.destroy();
        if (hop >= PINNED_MAX_REDIRECTS) {
          throw new AccessError(
            "upstream-redirect",
            `POST ${safeHost(url)}: exceeded ${PINNED_MAX_REDIRECTS} redirects`,
            { retryable: false },
          );
        }
        let next: URL;
        try {
          next = newURL(location, current.href);
        } catch {
          throw new AccessError("upstream-redirect", `POST ${safeHost(url)}: invalid redirect location`, {
            retryable: false,
          });
        }
        hopHeaders = stripCrossOriginHeaders(hopHeaders, current, next);
        current = next;
        continue;
      }
      return { res, finalUrl: current };
    }
  }

  return {
    async postJson(url, init) {
      const { res, finalUrl } = await pinnedPost(url, init);
      const status = res.statusCode ?? 0;
      let text: string;
      try {
        text = await readPinnedText(res, PINNED_JSON_MAX_BYTES);
      } catch (error) {
        if (error instanceof AccessError) throw error;
        throw wrapTransportError(error, `POST ${safeHost(finalUrl.href)}`);
      }
      let json: unknown = null;
      if (text.trim()) {
        try {
          json = JSON.parse(text);
        } catch {
          throw httpError(status, text, `POST ${safeHost(finalUrl.href)}`, pinnedHeadersRecord(res));
        }
      }
      if (status < 200 || status >= 300) {
        throw httpError(status, text, `POST ${safeHost(finalUrl.href)}`, pinnedHeadersRecord(res));
      }
      return { status, json, headers: pinnedHeadersRecord(res) };
    },

    async *postLines(url, init) {
      const { res, finalUrl } = await pinnedPost(url, init);
      const status = res.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        const text = await readPinnedText(res, 1024 * 1024).catch(() => "");
        throw httpError(status, text, `POST ${safeHost(finalUrl.href)}`, pinnedHeadersRecord(res));
      }
      const stream = decodedStream(res);
      const decoder = newTextDecoder();
      let buffer = "";
      try {
        for await (const chunk of stream as AsyncIterable<Buffer>) {
          buffer += textDecoderDecodeStream(decoder, chunk, { stream: true });
          if (buffer.length > PINNED_LINE_MAX_CHARS && !includesNewline(buffer, "\n")) {
            res.destroy();
            throw new AccessError(
              "upstream-client-error",
              `response line too large (exceeds ${PINNED_LINE_MAX_CHARS} chars)`,
              { retryable: false },
            );
          }
          let index: number;
          while ((index = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, index).trim();
            buffer = buffer.slice(index + 1);
            if (line) yield line;
          }
        }
        const tail = (buffer + textDecoderDecode(decoder)).trim();
        if (tail) yield tail;
      } catch (error) {
        if (error instanceof AccessError) throw error;
        throw wrapTransportError(error, `POST ${safeHost(finalUrl.href)}`);
      }
    },
  };
}

/** 生产单例：自定义 baseUrl 凭据端点的钉扎传输（guardTransport 路由）。 */
export const pinnedCredTransport: HttpTransport = createPinnedCredTransport();
