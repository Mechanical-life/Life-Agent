// 供应商连接测试（SA 迁移批一，M-12）：对位 SA 的
// /api/providers/test 与 /api/providers/fetch-models——保存前先验
// key 与端点真能通。形态：GET {baseUrl}/models 拉清单（兼作拉取
// 模型列表），可选再对指定模型发一条 max_tokens=1 的最小对话
// ping。凭据只经参数注入（装配侧从保险库/env 按 ref 解析后传入），
// 本模块不读 env、不落盘、错误一律人话化（状态码→可读理由），
// 响应正文不回传（防把上游回显里的敏感内容带出面）。

import { parseModelMetadata, type ModelMetadata } from "./capability-runtime.js";
import { isTimeoutError } from "./timeout-error.js"; /* D119 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { responseText } from "../runtime/response-text.js"; /* D313 */

export interface ConnectionTestOptions {
  baseUrl: string;
  apiKey?: string;
  /** 给定则在拉清单后追加一条最小对话 ping。 */
  pingModel?: string;
  timeoutMs?: number;
  /** 测试注入点（单测/夹具）；缺省用全局 fetch。 */
  fetchImpl?: typeof fetch;
}

export interface ConnectionTestResult {
  ok: boolean;
  /** /models 拉到的模型 id 清单（失败时为空数组）。 */
  models: string[];
  /** /models 元数据吸收面（T-230 U1）：逐型号明示字段。 */
  modelMetadata?: ModelMetadata[];
  latencyMs: number;
  /** ping 阶段是否执行过（未要求 ping 时缺席）。 */
  pinged?: boolean;
  /** 失败时的人话理由（含状态码）；成功时缺席。 */
  error?: string;
  /** 失败机器码：http-<status>／network／timeout／bad-shape／ping-failed／bad-url／bad-key。 */
  code?: string;
}

const MAX_MODELS = 1000;
const MAX_BODY_CHARS = 2_000_000;

/** loopcont27: 端点形状与 BYOK 凭据同口径——内嵌凭据/query/fragment
 * 会让 /models 拼址落错处、凭据随 URL 进错误面。非法回 null。 */
function normalizeBaseUrl(raw: string): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }
  return stripTrailingSlashes(value) /* D191 */;
}

function saneTimeoutMs(raw: number | undefined): number {
  // loopcont27: NaN/Infinity/负数此前直达 AbortSignal.timeout 抛错
  // 被误报 network；钳到 [100ms, 60s]，非法回缺省 15s。
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return 15_000;
  return Math.min(60_000, Math.max(100, Math.floor(raw)));
}

function humanHttpError(status: number): string {
  if (status === 401 || status === 403) return `key was rejected by the provider (HTTP ${status})`;
  if (status === 404) return "endpoint not found (HTTP 404) — check the base URL";
  if (status === 429) return "rate limited by the provider (HTTP 429) — the endpoint is reachable";
  if (status >= 500) return `provider server error (HTTP ${status})`;
  return `unexpected HTTP ${status} from provider`;
}

export async function testProviderConnection(
  options: ConnectionTestOptions,
): Promise<ConnectionTestResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = saneTimeoutMs(options.timeoutMs);
  const base = normalizeBaseUrl(options.baseUrl);
  if (base === null) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: "base URL must be an http(s) URL without embedded credentials, query or fragment",
      code: "bad-url",
    };
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  const apiKey = options.apiKey?.trim();
  if (apiKey && /\s/.test(apiKey)) {
    // loopcont27: 钥含空白不静默丢弃后无钥测试（会误报端点问题）。
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: "apiKey must not contain whitespace",
      code: "bad-key",
    };
  }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const started = Date.now();
  const elapsed = () => Date.now() - started;

  let models: string[];
  let modelMetadata: ConnectionTestResult["modelMetadata"];
  try {
    const response = await fetchImpl(`${base}/models`, {
      method: "GET",
      headers,
      signal: abortSignalTimeout(timeoutMs),
    });
    if (!response.ok) {
      return {
        ok: false,
        models: [],
        latencyMs: elapsed(),
        error: humanHttpError(response.status),
        code: `http-${response.status}`,
      };
    }
    // loopcont27: 响应体上限——上游回超大清单此前整包入内存解析。
    const text = await responseText(response);
    if (text.length > MAX_BODY_CHARS) {
      return {
        ok: false,
        models: [],
        latencyMs: elapsed(),
        error: "provider returned an oversized model list",
        code: "bad-shape",
      };
    }
    let json: { data?: unknown };
    try {
      json = JSON.parse(text) as { data?: unknown };
    } catch {
      return {
        ok: false,
        models: [],
        latencyMs: elapsed(),
        error: "provider returned a model list in an unexpected shape",
        code: "bad-shape",
      };
    }
    if (!Array.isArray(json?.data)) {
      return {
        ok: false,
        models: [],
        latencyMs: elapsed(),
        error: "provider returned a model list in an unexpected shape",
        code: "bad-shape",
      };
    }
    const seen = new Set<string>();
    modelMetadata = [];
    for (const item of json.data) {
      const meta = parseModelMetadata(item);
      if (!meta || seen.has(meta.id)) continue;
      seen.add(meta.id);
      modelMetadata.push(meta);
      if (modelMetadata.length >= MAX_MODELS) break;
    }
    models = modelMetadata.map((meta) => meta.id);
  } catch (error) {
    const isTimeout = isTimeoutError(error); /* D119 */
    return {
      ok: false,
      models: [],
      latencyMs: elapsed(),
      error: isTimeout
        ? `no answer within ${Math.round(timeoutMs / 1000)}s — check the base URL and network`
        : "cannot reach the provider endpoint — check the base URL and network",
      code: isTimeout ? "timeout" : "network",
    };
  }

  if (options.pingModel) {
    try {
      const response = await fetchImpl(`${base}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: options.pingModel,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
        }),
        signal: abortSignalTimeout(timeoutMs),
      });
      if (!response.ok) {
        return {
          ok: false,
          models,
          latencyMs: elapsed(),
          pinged: true,
          error: `model list loaded, but the test chat failed: ${humanHttpError(response.status)}`,
          ...(modelMetadata ? { modelMetadata } : {}),
          code: "ping-failed",
        };
      }
    } catch (error) {
      return {
        ok: false,
        models,
        ...(modelMetadata ? { modelMetadata } : {}),
        latencyMs: elapsed(),
        pinged: true,
        error: "model list loaded, but the test chat did not complete — check the base URL and network",
        code: "ping-failed",
      };
    }
    return { ok: true, models, ...(modelMetadata ? { modelMetadata } : {}), latencyMs: elapsed(), pinged: true };
  }

  return { ok: true, models, ...(modelMetadata ? { modelMetadata } : {}), latencyMs: elapsed() };
}
