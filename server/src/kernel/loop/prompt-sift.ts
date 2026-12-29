// 内容安全筛查闸（Waffo Prompt Sift 合规批，2026-12-02）。
//
// Waffo 对 AI 应用的 live 硬条件：每一个 AI 应用都必须在生成前用
// Prompt Sift 筛查用户 prompt（官方 AIGC Compliance 页与受限类目页
// 明文；批准后持续监控，停调或记录对不上可冻结资金）。本模块是
// 端点 POST /v1/actions/verification/scan-prompt 的零依赖手写客户
// 端：鉴权复用支付商户凭据（merchantId＋RSA 私钥，与站点
// botswork-sites/src/waffo.js 的 signWaffoRequest 逐字同构），不引
// 入官方 SDK（守框架零运行时依赖纪律）。
//
// 判定语义官方写死 fail-closed：只有 action==="allow" 放行；
// review＝挂起不生成、block＝拒绝；端点自身在服务降级时回
// review＋service_degraded；本模块对 HTTP 失败/超时/畸形响应同样
// 一律合成 review（degraded）——筛查面故障永远不许变成放行。
// 每次筛查的 requestId 由调用方（AgentLoop）落 loop/prompt-sift
// 事件：合规要求生成记录能与筛查记录对上。
import { createHash, createPrivateKey, createPublicKey, createSign } from "node:crypto";

export const PROMPT_SIFT_PATH = "/v1/actions/verification/scan-prompt";
export const PROMPT_SIFT_DEFAULT_API_BASE = "https://api.waffo.ai";
/** 端点单次 prompt 上限（官方规格 1–10000 字符）。 */
export const PROMPT_SIFT_MAX_CHARS = 10000;
/** 单回合最多送审的分片数；超出部分未审即按 review 收口（见 screen）。 */
export const PROMPT_SIFT_MAX_CHUNKS = 10;

export interface PromptSiftConfig {
  merchantId: string;
  /** 商户 RSA 私钥：PEM、base64-of-PEM、base64-DER 三种形态都收（normalizeKeyMaterial 归一）。 */
  privateKey: string;
  apiBase?: string;
  /** 语义层模式：缺省 enforce（语义分参与判定，合规口径从严）。 */
  semantic?: "off" | "shadow" | "enforce";
  /** 单次尝试超时（毫秒），缺省 8000。 */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface PromptSiftVerdict {
  action: "allow" | "review" | "block";
  reasonCode: string;
  matchedCategories: string[];
  requestId: string;
  semanticStatus: string;
  /** true＝这份判定是本地合成的 fail-closed 替身（端点不可达/畸形/限流耗尽），不是端点原判。 */
  degraded: boolean;
}

export interface PromptSiftGate {
  screen(prompt: string, opts?: { locale?: string }): Promise<PromptSiftVerdict>;
}

const REVIEW_DEGRADED = (reasonCode: string): PromptSiftVerdict => ({
  action: "review",
  reasonCode,
  matchedCategories: [],
  requestId: "",
  semanticStatus: "",
  degraded: true,
});

/** 钥材料归一：与站点 waffo.js normalizePem 同口径（PEM 直用；
 * base64-of-PEM 解码；base64-DER 经解析器重装甲——Waffo 控制台
 * 「复制密钥」给的正是裸 DER 形态，2026-12-02 生产实见）。 */
export function normalizeKeyMaterial(v: string): string {
  let s = String(v || "").trim();
  if (!s) return "";
  if (!s.includes("-----BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(s)) {
    const b64 = s.replace(/\s+/g, "");
    const decoded = Buffer.from(b64, "base64");
    const asText = decoded.toString("utf8").trim();
    if (asText.includes("-----BEGIN")) {
      s = asText;
    } else if (b64.length > 100) {
      try {
        return (createPrivateKey({ key: decoded, format: "der", type: "pkcs8" }).export({ format: "pem", type: "pkcs8" }) as string).trim();
      } catch { /* 不是私钥——试公钥形态 */ }
      try {
        return (createPublicKey({ key: decoded, format: "der", type: "spki" }).export({ format: "pem", type: "spki" }) as string).trim();
      } catch { /* 不是钥材料——原样返回，签名时按旧路失败 */ }
    }
  }
  if (s.includes("\\n")) s = s.replace(/\\n/g, "\n");
  return s;
}

/** RSA-SHA256 请求签名（官方手工签名算法，与站点 signWaffoRequest 逐字同构）。 */
export function signPromptSiftRequest(privateKey: string, method: string, path: string, bodyStr: string, timestampSec: number): string {
  const bodyHash = createHash("sha256").update(String(bodyStr)).digest("base64");
  const canonical = `${method}\n${path}\n${timestampSec}\n${bodyHash}`;
  const signer = createSign("RSA-SHA256");
  signer.update(canonical);
  return signer.sign(normalizeKeyMaterial(privateKey)).toString("base64");
}

/** 按端点上限切分 prompt；切分点避开代理对中间（高代理不落单）。 */
export function chunkPrompt(text: string): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > PROMPT_SIFT_MAX_CHARS) {
    let end = PROMPT_SIFT_MAX_CHARS;
    const code = rest.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    chunks.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  if (rest.length) chunks.push(rest);
  return chunks;
}

export function createPromptSiftGate(config: PromptSiftConfig): PromptSiftGate | undefined {
  const merchantId = String(config.merchantId || "").trim();
  const privateKey = String(config.privateKey || "").trim();
  if (!merchantId || !privateKey) return undefined;
  const apiBase = String(config.apiBase || PROMPT_SIFT_DEFAULT_API_BASE).replace(/\/+$/, "");
  const semantic = config.semantic ?? "enforce";
  const timeoutMs = config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : 8000;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  async function scanOnce(prompt: string, locale?: string): Promise<PromptSiftVerdict> {
    const body: Record<string, string> = { prompt, semantic };
    if (locale === "ja" || locale === "en" || locale === "zh") body.locale = locale;
    const bodyStr = JSON.stringify(body);
    // 重试纪律（官方 Errors 表）：5xx/网络错指数退避最多 3 次尝试；
    // 429 按 Retry-After 等一次；4xx 不重试。退避取 1s/2s（官方
    // SDK 建议 5s 起步——对话回合等不起，收敛口径在此明示：尝试
    // 次数与 fail-closed 终局不变，只压缩等待）。任何耗尽都合成
    // review（degraded），永不放行。
    let lastError = "unreachable";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, attempt === 1 ? 1000 : 2000));
      const tsSec = Math.floor(Date.now() / 1000);
      let signature: string;
      try {
        signature = signPromptSiftRequest(privateKey, "POST", PROMPT_SIFT_PATH, bodyStr, tsSec);
      } catch {
        return REVIEW_DEGRADED("key_invalid");
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${apiBase}${PROMPT_SIFT_PATH}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-merchant-id": merchantId,
            "x-timestamp": String(tsSec),
            "x-signature": signature,
          },
          body: bodyStr,
          signal: ctrl.signal,
        });
        if (res.status === 429) {
          const waitSec = Math.min(10, Math.max(1, Number(res.headers.get("retry-after")) || 2));
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, waitSec * 1000));
            lastError = "rate_limited";
            continue;
          }
          return REVIEW_DEGRADED("rate_limited");
        }
        if (res.status >= 500) {
          lastError = `http_${res.status}`;
          continue;
        }
        if (res.status !== 200) {
          return REVIEW_DEGRADED(`http_${res.status}`);
        }
        const json: unknown = await res.json().catch(() => null);
        const data = (json as { data?: Record<string, unknown> } | null)?.data;
        const action = data?.action;
        if (action !== "allow" && action !== "review" && action !== "block") {
          return REVIEW_DEGRADED("malformed_response");
        }
        const reasonCode = typeof data?.reasonCode === "string" ? data.reasonCode : "";
        return {
          action,
          reasonCode,
          matchedCategories: Array.isArray(data?.matchedCategories) ? data.matchedCategories.map(String) : [],
          requestId: typeof data?.requestId === "string" ? data.requestId : "",
          semanticStatus: typeof data?.semanticStatus === "string" ? data.semanticStatus : "",
          degraded: reasonCode === "service_degraded",
        };
      } catch {
        lastError = "unreachable";
      } finally {
        clearTimeout(timer);
      }
    }
    return REVIEW_DEGRADED(lastError);
  }

  return {
    async screen(prompt: string, opts?: { locale?: string }): Promise<PromptSiftVerdict> {
      const text = String(prompt ?? "");
      if (!text) {
        return { action: "allow", reasonCode: "empty_prompt", matchedCategories: [], requestId: "", semanticStatus: "", degraded: false };
      }
      const chunks = chunkPrompt(text);
      let lastAllow: PromptSiftVerdict | null = null;
      for (let i = 0; i < chunks.length; i++) {
        if (i >= PROMPT_SIFT_MAX_CHUNKS) {
          // 未审部分存在＝不能宣称筛过：fail-closed 按 review 收口。
          return {
            action: "review",
            reasonCode: "prompt_too_long_unscanned",
            matchedCategories: [],
            requestId: lastAllow?.requestId ?? "",
            semanticStatus: "",
            degraded: false,
          };
        }
        const verdict = await scanOnce(chunks[i]!, opts?.locale);
        if (verdict.action !== "allow") return verdict;
        lastAllow = verdict;
      }
      return lastAllow ?? { action: "allow", reasonCode: "allowed", matchedCategories: [], requestId: "", semanticStatus: "", degraded: false };
    },
  };
}
