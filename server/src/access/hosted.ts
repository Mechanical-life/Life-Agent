// 托管原生能力第一批（定版 §2.5「直接接原生」）：
// ①托管搜索/抓取统一工具面——形态随厂商分裂（R6 §⑤ 差异表）：DeepSeek 是
//   独立 REST 工具 API（框架组装结果进上下文）；Qwen Responses 是模型内置
//   工具（以工具定义注入请求）。统一面只收敛这两类，不假装六家一致。
// ②原生 citations 统一渲染——把搜索结果元数据归一为统一 Citation 并渲染，
//   等级如实标注（native/metadata/framework），不用正则从正文猜引用。
import { AccessError, type HttpTransport, type UnifiedCitation, type UnifiedToolDef } from "./types.js";

export interface HostedSearchHit {
  title: string;
  url: string;
  snippet?: string;
  date?: string;
  score?: number;
}

export interface HostedToolsConfig {
  transport: HttpTransport;
  timeoutMs?: number;
}

/** DeepSeek 独立工具 API 的 base（与 chat 同域）。 */
export const DEEPSEEK_TOOLS_BASE = "https://api.deepseek.com";

export class HostedTools {
  private readonly transport: HttpTransport;
  private readonly timeoutMs: number;

  constructor(config: HostedToolsConfig) {
    this.transport = config.transport;
    this.timeoutMs = config.timeoutMs ?? 30000;
  }

  /** DeepSeek Search（POST /v1/tools/search）：结构化结果，框架自拼引用。 */
  async deepseekSearch(
    apiKey: string,
    query: string,
    count: number = 10,
    baseUrl: string = DEEPSEEK_TOOLS_BASE,
  ): Promise<HostedSearchHit[]> {
    const { json } = await this.transport.postJson(`${baseUrl}/v1/tools/search`, {
      headers: { authorization: `Bearer ${apiKey}` },
      body: { query, count },
      timeoutMs: this.timeoutMs,
    });
    return parseSearchHits(json);
  }

  /** DeepSeek Fetch（POST /v1/tools/fetch）：URL 转 Markdown 正文。 */
  async deepseekFetch(
    apiKey: string,
    url: string,
    baseUrl: string = DEEPSEEK_TOOLS_BASE,
  ): Promise<string> {
    const { json } = await this.transport.postJson(`${baseUrl}/v1/tools/fetch`, {
      headers: { authorization: `Bearer ${apiKey}` },
      body: { url },
      timeoutMs: this.timeoutMs,
    });
    const root = (json ?? {}) as Record<string, unknown>;
    if (typeof root.markdown === "string") return root.markdown;
    if (typeof root.content === "string") return root.content;
    throw new AccessError("hosted-fetch-shape", "deepseek fetch: no markdown/content in response");
  }
}

/** 搜索回执 → 命中列表（纯函数，契约用例锁定）。 */
export function parseSearchHits(json: unknown): HostedSearchHit[] {
  const root = (json ?? {}) as Record<string, unknown>;
  const list = Array.isArray(root.results) ? root.results : Array.isArray(root.data) ? root.data : [];
  const hits: HostedSearchHit[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    if (typeof raw.url !== "string") continue;
    const hit: HostedSearchHit = {
      title: typeof raw.title === "string" ? raw.title : raw.url,
      url: raw.url,
    };
    if (typeof raw.snippet === "string") hit.snippet = raw.snippet;
    else if (typeof raw.summary === "string") hit.snippet = raw.summary;
    if (typeof raw.date === "string") hit.date = raw.date;
    if (typeof raw.score === "number") hit.score = raw.score;
    hits.push(hit);
  }
  return hits;
}

/**
 * 内置搜索轨的工具定义注入（如 Qwen Responses 的 web_search/web_extractor
 * 以 hostedTools 名义声明）。返回应写入 UnifiedRequest.hostedTools 的名字。
 */
export function hostedToolNames(vendor: string, track: string, kind: "search" | "fetch"): string[] {
  if (vendor === "qwen" && track === "responses") {
    return kind === "search" ? ["web_search"] : ["web_extractor"];
  }
  return [];
}

/** 框架自有工具面（给无托管搜索的轨兜底：以普通 function 工具暴露）。 */
export function hostedSearchToolDef(): UnifiedToolDef {
  return {
    name: "hosted_search",
    description: "Search the web via the framework hosted search surface.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        count: { type: "number" },
      },
      required: ["query"],
    },
  };
}

/** 搜索命中 → 统一引用（等级 framework：框架自拼，不冒充原生）。 */
export function hitsToCitations(hits: readonly HostedSearchHit[]): UnifiedCitation[] {
  return hits.map((hit) => {
    const citation: UnifiedCitation = { url: hit.url, level: "framework" };
    if (hit.title) citation.title = hit.title;
    if (hit.snippet) citation.snippet = hit.snippet;
    return citation;
  });
}

/**
 * 引用统一渲染：编号脚注（标题＋URL＋等级标注）。等级是诚实面——
 * 非 native 的引用必须让读者看见来源等级（定版降级可见纪律）。
 */
export function renderCitations(citations: readonly UnifiedCitation[]): string {
  if (!citations.length) return "";
  const lines = citations.map((citation, index) => {
    const title = citation.title ?? citation.url;
    const level =
      citation.level === "native" ? "" : citation.level === "metadata" ? " [metadata]" : " [framework-assembled]";
    return `[${index + 1}] ${title} — ${citation.url}${level}`;
  });
  return lines.join("\n");
}
