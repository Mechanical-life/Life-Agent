// Vertex AI 令牌托管（T-26 转交项 4）：Google Cloud 服务账号 JSON
// 只进保险库，运行时由本托管面换取短期访问令牌——读入 SA JSON、
// 以其私钥签 JWT（RS256，node:crypto 自研实现，零依赖）、向
// Google OAuth 端点换 access_token 并缓存至过期前。
// 纪律：私钥与令牌永不入日志/错误/状态面；状态面只回「已配置＋
// 账号标识＋项目＋令牌到期」，与全线凭据纪律一致。

import { createSign } from "node:crypto";
import { getProviderCatalogEntry } from "./catalog-data.js";

export const VERTEX_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const VERTEX_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const TOKEN_LIFETIME_SEC = 3600;

export interface VertexServiceAccount {
  clientEmail: string;
  privateKeyPem: string;
  projectId?: string;
}

export class VertexError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "VertexError";
    this.code = code;
  }
}

/**
 * 解析服务账号 JSON（对象或 JSON 字符串）。校验只看形状，错误只
 * 点字段名、绝不回显任何字段值（私钥材料不许出现在任何消息里）。
 */
export function parseVertexServiceAccount(input: unknown): VertexServiceAccount {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new VertexError(
        "invalid-service-account",
        "service account credential is not valid JSON — paste the full JSON key file issued by Google Cloud",
      );
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new VertexError(
      "invalid-service-account",
      "service account credential must be a JSON object (the key file issued by Google Cloud)",
    );
  }
  const record = parsed as Record<string, unknown>;
  const clientEmail = typeof record.client_email === "string" ? record.client_email.trim() : "";
  if (!clientEmail.includes("@")) {
    throw new VertexError(
      "invalid-service-account",
      "service account credential is missing a usable client_email field",
    );
  }
  const privateKey = typeof record.private_key === "string" ? record.private_key : "";
  if (
    !privateKey.startsWith("-----BEGIN PRIVATE KEY-----") &&
    !privateKey.startsWith("-----BEGIN RSA PRIVATE KEY-----")
  ) {
    throw new VertexError(
      "invalid-service-account",
      "service account credential is missing a usable private_key field (PEM)",
    );
  }
  const projectId =
    typeof record.project_id === "string" && record.project_id.trim()
      ? record.project_id.trim()
      : undefined;
  return {
    clientEmail,
    privateKeyPem: privateKey,
    ...(projectId !== undefined ? { projectId } : {}),
  };
}

/** 令牌端点传输注入（表单 POST；默认走全局 fetch，测试以桩代之）。 */
export interface VertexTokenTransport {
  postForm(
    url: string,
    formBody: string,
    timeoutMs: number,
  ): Promise<{ status: number; json: unknown }>;
}

export const fetchVertexTokenTransport: VertexTokenTransport = {
  async postForm(url, formBody, timeoutMs) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: formBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    return { status: response.status, json };
  },
};

function base64Url(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

/** 组 JWT 并以 SA 私钥 RS256 签名（断言本身即换令牌的凭据，不落盘）。 */
export function buildVertexJwt(account: VertexServiceAccount, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: VERTEX_SCOPE,
      aud: VERTEX_TOKEN_URL,
      iat,
      exp: iat + TOKEN_LIFETIME_SEC,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  signer.end();
  const signature = signer.sign(account.privateKeyPem).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

export interface VertexCustodianStatus {
  configured: true;
  clientEmail: string;
  projectId?: string;
  /** 当前缓存令牌的到期时刻（epoch ms）；尚未换取时缺席。 */
  tokenExpiresAt?: number;
}

export interface VertexTokenCustodianOptions {
  account: VertexServiceAccount;
  transport?: VertexTokenTransport;
  /** 时钟注入（测试/回放）；缺省 Date.now。 */
  now?: () => number;
  /** 提前刷新余量（毫秒），缺省 60 秒。 */
  refreshSkewMs?: number;
  timeoutMs?: number;
}

/**
 * 令牌托管：缓存＋到期前刷新＋并发合流（同一时刻只发一次换取）。
 * 令牌只经 getAccessToken() 的返回值短暂出现，调用方用完即弃，
 * 不许落盘（与 AdapterCallContext 的凭据纪律同款）。
 */
export class VertexTokenCustodian {
  private readonly account: VertexServiceAccount;
  private readonly transport: VertexTokenTransport;
  private readonly now: () => number;
  private readonly refreshSkewMs: number;
  private readonly timeoutMs: number;
  private cached: { token: string; expiresAt: number } | null = null;
  private inflight: Promise<string> | null = null;

  constructor(options: VertexTokenCustodianOptions) {
    this.account = options.account;
    this.transport = options.transport ?? fetchVertexTokenTransport;
    this.now = options.now ?? Date.now;
    this.refreshSkewMs = options.refreshSkewMs ?? 60_000;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  /** 同步窥视缓存（同步凭据解析面用）：新鲜才回令牌，临期/无
   * 缓存回 undefined——换取是异步的，同步面宁可报缺钥也不阻塞。 */
  peekAccessToken(): string | undefined {
    if (this.cached && this.now() < this.cached.expiresAt - this.refreshSkewMs) {
      return this.cached.token;
    }
    return undefined;
  }

  status(): VertexCustodianStatus {
    return {
      configured: true,
      clientEmail: this.account.clientEmail,
      ...(this.account.projectId !== undefined ? { projectId: this.account.projectId } : {}),
      ...(this.cached ? { tokenExpiresAt: this.cached.expiresAt } : {}),
    };
  }

  async getAccessToken(): Promise<string> {
    if (this.cached && this.now() < this.cached.expiresAt - this.refreshSkewMs) {
      return this.cached.token;
    }
    if (!this.inflight) {
      this.inflight = this.exchange().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  private async exchange(): Promise<string> {
    const jwt = buildVertexJwt(this.account, this.now());
    const form = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString();
    let response: { status: number; json: unknown };
    try {
      response = await this.transport.postForm(VERTEX_TOKEN_URL, form, this.timeoutMs);
    } catch (error) {
      throw new VertexError(
        "vertex-token-network",
        `could not reach the Google token endpoint: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new VertexError(
        "vertex-token-rejected",
        `Google rejected the service account token exchange (HTTP ${response.status}) — check that the service account is enabled and its key is current`,
      );
    }
    const body = response.json as { access_token?: unknown; expires_in?: unknown } | null;
    if (!body || typeof body.access_token !== "string" || !body.access_token) {
      throw new VertexError(
        "vertex-token-bad-response",
        "Google token endpoint answered without an access_token — try again; if it persists, re-issue the service account key",
      );
    }
    const expiresInSec =
      typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : TOKEN_LIFETIME_SEC;
    this.cached = { token: body.access_token, expiresAt: this.now() + expiresInSec * 1000 };
    return body.access_token;
  }
}

/** Vertex 目录端点模板填充（实例解析同款规则的独立入口，供目录面单独使用）。 */
export function vertexBaseUrl(project: string, location: string): string {
  const entry = getProviderCatalogEntry("vertex");
  if (!entry) throw new VertexError("vertex-catalog-missing", "vertex catalog entry is missing");
  if (!project.trim() || !location.trim()) {
    throw new VertexError(
      "endpoint-incomplete",
      "Vertex endpoint needs both a project and a location",
    );
  }
  return entry.baseUrl
    .replaceAll("{project}", project.trim())
    .replaceAll("{location}", location.trim());
}
