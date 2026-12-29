// 辅助模块 A6 检索与研究提交（T-84 特色批八，P-肢01）：补齐深
// 探实锤的前置缺口——我方此前只有 web_fetch（单件取页）没有
// web_search（多路检索）。本文件三件：
//   - 检索缝 WebSearchProvider＋两个免 key 实现：DuckDuckGo
//     HTML 端点（缺省）与自托管 SearXNG JSON 端点（装配 env
//     AF_SEARCH_ENDPOINT 切换）。取页一律走与 web_fetch 同一个
//     注入 fetcher（逐跳 URL 安全关＋超时＋字节上限），不另开
//     网络口子；解析是纯函数，零真实网络可测。
//   - web_search 工具：read-single 级（与 web_fetch 同级，托管
//     可用），进工具管线同路治理。失败响亮：provider 未注入
//     search-unavailable、取页/解析失败 search-failed、零结果
//     如实回空——不许编造结果。研究模式下经台账检索闸计数，
//     触顶以 research-search-cap 响亮拒绝。
//   - Tavily 兜底（2026-11-24 机主令）：主源（DDG/SearXNG）抛
//     错或零结果时，才经可选注入的 fallbackSearchProvider 再试
//     一次（生产装配为 Tavily 基础档，key 只走 env
//     TAVILY_API_KEY）；未注入（无 key）时整条兜底不存在、行
//     为与从前逐字一致。兜底也失败/零结果时回主源原本的失
//     败/空语义，不许兜底错误冒充新失败、更不许假成功。兜底
//     命中在回执 details 标 source:"tavily-fallback" 备查触发
//     率；研究台账按工具调用计一次（兜底是同一次检索的第二
//     腿，不另计）。
//   - research_report 工具：研究模式的提交关口——正文 [n] 引用
//     逐条对位台账来源钉，坏引用/零钉/零引用各自响亮拒绝；通
//     过后正文＋系统按钉表生成的参考文献节落盘工作区
//     research/。托管 actor not-found 拒（研究报告落用户本机
//     工作区是本地形态能力，研究 run 在协议层另对托管关闭）。
// 许可证口径：GPT-Researcher（Apache-2.0）只借形态不抄码，本
// 文件全部自研、零新依赖。

import type { WorkspaceGuard } from "../sandbox/workspace.js";
import {
  researchReferencesSection,
  type ResearchLedger,
} from "../runtime/research.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import {
  AUX_FETCH_DEFAULT_MAX_BYTES,
  auxAlias98,
  auxBad98,
  auxInt98,
  auxProp98,
  auxLedgerSubmitExecutor,
  auxText98,
  auxUnknown98,
  AUX_FETCH_DEFAULT_TIMEOUT_MS,
  auxToolAllowedForActor,
  checkAuxFetchUrl,
  clampAuxOption82,
  cleanAuxLine82,
  cleanAuxUrl82 as cleanSearchUrl82,
  decodeAuxEntities82 as decodeEntities,
  type AuxPageFetcher,
} from "./aux-fetch.js";

/* ================= 检索缝与结果形状 ================= */

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchProvider {
  /** 实现标识（ddg-html / searxng），进工具回执 details 备查。 */
  readonly id: string;
  search(query: string, options: { limit: number }): Promise<WebSearchResult[]>;
}

export const WEB_SEARCH_DEFAULT_LIMIT = 8;
export const WEB_SEARCH_MAX_LIMIT = 20;

function searchLimit82(limit: unknown): number {
  if (typeof limit !== "number" || Number.isNaN(limit)) return WEB_SEARCH_DEFAULT_LIMIT;
  if (!Number.isFinite(limit)) return 100;
  return Math.min(Math.max(0, Math.floor(limit)), 100);
}
function cleanSearchResults82(rows: unknown, limit: number): WebSearchResult[] {
  if (!Array.isArray(rows)) return [];
  const cap = searchLimit82(limit);
  const seen = new Set<string>();
  const out: WebSearchResult[] = [];
  for (const row of rows) {
    if (out.length >= cap) break;
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as { title?: unknown; url?: unknown; snippet?: unknown };
    const url = cleanSearchUrl82(r.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      title: cleanAuxLine82(r.title, 300),
      url,
      snippet: cleanAuxLine82(r.snippet, 1000),
    });
  }
  return out;
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** DDG 跳转链接解码：uddg 参数是真实目标；解不出/非 http(s) 回 null（条目丢弃）。 */
function decodeDdgHref(href: string): string | null {
  /* loop82: href entities (&amp;) were left literal in the URL. */
  let raw = decodeEntities(href).trim();
  if (raw.startsWith("//")) raw = `https:${raw}`;
  try {
    const url = new URL(raw);
    const uddg = url.searchParams.get("uddg");
    return cleanSearchUrl82(uddg ?? raw);
  } catch {
    return null;
  }
}

/**
 * DuckDuckGo HTML 结果页解析（纯函数）：result__a 锚（标题＋跳
 * 转链）与 result__snippet 锚按出现序配对；标题/摘要去标签解
 * 实体；链接解不出真实 http(s) 目标的条目丢弃。页面结构漂移
 * 时回空数组——调用方按零结果诚实呈现（details.parseEmpty），
 * 不冒充失败、不编造条目。
 */
export function parseDuckDuckGoHtml(html: string, limit: number): WebSearchResult[] {
  const raw = String(html ?? "");
  /* loop82: pair each anchor with the first snippet AFTER it (before
     the next anchor) — index pairing misattributed snippets when a
     result had none; single-quoted hrefs were invisible. */
  const anchors: { href: string; title: string; at: number }[] = [];
  for (const match of raw.matchAll(/<a\b[^>]*class=(?:"[^"]*result__a[^"]*"|'[^']*result__a[^']*')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const tag = match[0].slice(0, match[0].indexOf(">") + 1);
    const href = /href="([^"]+)"/i.exec(tag)?.[1] ?? /href='([^']+)'/i.exec(tag)?.[1] ?? "";
    anchors.push({ href, title: stripTags(match[1] ?? ""), at: match.index ?? 0 });
  }
  const snippets: { text: string; at: number }[] = [];
  for (const match of raw.matchAll(/<a\b[^>]*class=(?:"[^"]*result__snippet[^"]*"|'[^']*result__snippet[^']*')[^>]*>([\s\S]*?)<\/a>/gi)) {
    snippets.push({ text: stripTags(match[1] ?? ""), at: match.index ?? 0 });
  }
  const rows: WebSearchResult[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const url = decodeDdgHref(anchors[i]!.href);
    if (!url) continue;
    const nextAt = i + 1 < anchors.length ? anchors[i + 1]!.at : Number.POSITIVE_INFINITY;
    const snippet = snippets.find((s) => s.at > anchors[i]!.at && s.at < nextAt)?.text ?? "";
    rows.push({ title: anchors[i]!.title, url, snippet });
  }
  return cleanSearchResults82(rows, limit);
}

/* D64: SearXNG/Tavily 结果 JSON 同形解析单点 (两导出名委托此体)。 */
function parseSearchResultsJson(payload: unknown, limit: number): WebSearchResult[] {
  const rows = (payload as { results?: unknown })?.results;
  if (!Array.isArray(rows)) return [];
  return cleanSearchResults82(
    rows.map((row) =>
      row && typeof row === "object"
        ? { title: (row as { title?: unknown }).title, url: (row as { url?: unknown }).url, snippet: (row as { content?: unknown }).content }
        : row,
    ),
    limit,
  );
}

/** SearXNG JSON 解析（纯函数）：results[].{title,url,content}，形状不合的条目丢弃。 */
export function parseSearxngJson(payload: unknown, limit: number): WebSearchResult[] {
  return parseSearchResultsJson(payload, limit);
}

async function fetchSearchPage(
  fetchPage: AuxPageFetcher | undefined,
  url: string,
): Promise<{ status: number; html: string }> {
  if (!fetchPage) throw new Error("no page fetcher configured for search");
  const fetched = await fetchPage(url, {
    timeoutMs: AUX_FETCH_DEFAULT_TIMEOUT_MS,
    maxBytes: AUX_FETCH_DEFAULT_MAX_BYTES,
  });
  /* loop82: junk fetcher shapes crash typed, not untyped. */
  if (!fetched || typeof fetched !== "object" || typeof fetched.html !== "string" || typeof fetched.status !== "number" || !Number.isFinite(fetched.status)) {
    throw new Error("search page fetcher returned a malformed result");
  }
  const page = { status: fetched.status, html: fetched.html };
  if (page.status < 200 || page.status >= 300) throw new Error(`search endpoint answered HTTP ${Math.floor(page.status)}`);
  return page;
}

/* D64: SearXNG/Tavily 响应 JSON 文本解析单点 (文案前缀由站传入)。 */
function searchJsonPayload(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} did not answer JSON`);
  }
}

/** 缺省免 key 检索：DuckDuckGo HTML 端点（经注入 fetcher 取页）。 */
export function createDuckDuckGoSearchProvider(fetchPage?: AuxPageFetcher): WebSearchProvider {
  return {
    id: "ddg-html",
    async search(query, { limit }) {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const page = await fetchSearchPage(fetchPage, url);
      return parseDuckDuckGoHtml(page.html, limit);
    },
  };
}

/** 可配免 key 检索：自托管 SearXNG（基址装配期校验 https 公网）。 */
export function createSearxngSearchProvider(baseUrl: string, fetchPage?: AuxPageFetcher): WebSearchProvider {
  const verdict = checkAuxFetchUrl(baseUrl);
  if (!verdict.ok) {
    throw new Error(`AF_SEARCH_ENDPOINT refused: ${verdict.reason}`);
  }
  /* loop82: a base with ?query/#fragment used to build nonsense URLs
     (…/base?x=1/search?…) silently — refuse at assembly. */
  if (verdict.url.search || verdict.url.hash) {
    throw new Error("AF_SEARCH_ENDPOINT refused: base URL must not carry a query string or fragment");
  }
  const base = `${verdict.url.origin}${verdict.url.pathname.replace(/\/+$/, "")}`;
  return {
    id: "searxng",
    async search(query, { limit }) {
      const url = `${base}/search?q=${encodeURIComponent(query)}&format=json`;
      const page = await fetchSearchPage(fetchPage, url);
      return parseSearxngJson(searchJsonPayload(page.html, "search endpoint"), limit);
    },
  };
}

/* ================= Tavily 兜底检索（付费 API，只作第二腿） ================= */

export const TAVILY_SEARCH_API_URL = "https://api.tavily.com/search";
export const TAVILY_SEARCH_DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Tavily HTTP 注入缝：与 AuxPageFetcher 分开——Tavily 是带凭据
 * 的 POST JSON API，不走取页器的 GET/SSRF 逐跳面（端点是编译期
 * 固定常量、非用户输入，无 SSRF 面）。测试注入假实现回放，零
 * 真网；生产实现为下方 createFetchTavilySearchHttp。
 */
export type TavilySearchHttp = (request: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}) => Promise<{ status: number; body: string }>;

/** 生产 Tavily 传输：原生 fetch POST，硬超时（AbortSignal），不带任何多余头。 */
export function createFetchTavilySearchHttp(): TavilySearchHttp {
  return async ({ url, headers, body, timeoutMs }) => {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body,
      /* loop82: NaN timeout used to RangeError inside AbortSignal. */
      signal: AbortSignal.timeout(clampAuxOption82(timeoutMs, TAVILY_SEARCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_DEFAULT_TIMEOUT_MS)),
    });
    return { status: response.status, body: await response.text() };
  };
}

/** Tavily JSON 解析（纯函数）：results[].{title,url,content}，形状不合的条目丢弃。 */
export function parseTavilyJson(payload: unknown, limit: number): WebSearchResult[] {
  return parseSearchResultsJson(payload, limit);
}

/**
 * Tavily 兜底 provider 工厂：key 只从 options.apiKey 或 env
 * TAVILY_API_KEY 读；两者皆无/空白时回 null——调用方据此不注
 * 入兜底，web_search 行为与未配 key 时逐字一致（静默禁用）。
 * 请求只用基础档（search_depth basic、不取 answer/raw），
 * max_results 与主源 limit 对齐，不开高级档烧钱。key 只进
 * Authorization 头，不进任何错误信息/日志。
 */
export function createTavilySearchProvider(
  options: { apiKey?: string; http?: TavilySearchHttp; timeoutMs?: number } = {},
): WebSearchProvider | null {
  const apiKey = (options.apiKey ?? process.env.TAVILY_API_KEY ?? "").trim();
  /* loop82: a key with inner whitespace/newline is a broken config —
     treat as unconfigured instead of building an injectable header. */
  if (!apiKey || /[\s\u0000-\u001f\u007f]/.test(apiKey)) return null;
  const http = options.http ?? createFetchTavilySearchHttp();
  const timeoutMs = clampAuxOption82(options.timeoutMs, TAVILY_SEARCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_DEFAULT_TIMEOUT_MS);
  return {
    id: "tavily",
    async search(query, { limit }) {
      const response = await http({
        url: TAVILY_SEARCH_API_URL,
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          query,
          search_depth: "basic",
          max_results: Math.min(Math.max(1, searchLimit82(limit)), WEB_SEARCH_MAX_LIMIT),
          include_answer: false,
          include_raw_content: false,
        }),
        timeoutMs,
      });
      if (!response || typeof response !== "object" || typeof response.body !== "string" || typeof response.status !== "number" || !Number.isFinite(response.status)) {
        throw new Error("tavily search transport returned a malformed result");
      }
      if (response.status < 200 || response.status >= 300) throw new Error(`tavily search answered HTTP ${Math.floor(response.status)}`);
      return parseTavilyJson(searchJsonPayload(response.body, "tavily search"), limit);
    },
  };
}

/* ================= 工具注册 ================= */

export interface AuxSearchDeps {
  /** 检索实现注入（装配提供）；未注入时 web_search 响亮报 search-unavailable。 */
  searchProvider?: WebSearchProvider;
  /**
   * 兜底检索注入（可选，生产为 Tavily）：仅主源抛错或零结果时
   * 才被调用；未注入时不存在兜底，web_search 行为与从前一致。
   */
  fallbackSearchProvider?: WebSearchProvider;
  /** 研究台账注入；未注入时研究闸恒 plain、research_report 报 research-not-active。 */
  researchLedger?: ResearchLedger;
  /** 报告落盘守卫；缺省用 guardFor 解析、再缺省不可用。 */
  guard?: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
}

export function registerAuxSearchTools(registry: ToolRegistry, deps: AuxSearchDeps = {}): void {
  const webSearch: ToolExecutor = async (args, context) => {
    if (!auxToolAllowedForActor("web_search", context.actor)) {
      // 与 aux 分级闸同形态：只说不存在，不泄露装配构成。
      throw new ToolError("not-found", "tool not available in this context");
    }
    /* loop82: args=null bare-TypeError; query newlines/bidi echoed
       verbatim. loop98: q/keyword/terms and maxResults/count/topK
       aliases fold, "5"/fullwidth limits fold, out-of-range limits
       refuse instead of silently clamping to 1/20, a >500-char
       query refuses instead of silently truncating, and unknown
       fields (site/language/timeRange/offset...) refuse by name
       instead of silently returning unfiltered results the model
       believes are filtered. */
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ToolError("bad-args", "web_search needs a query");
    auxUnknown98("web_search", args, [
      "query", "q", "keyword", "keywords", "term", "terms", "search", "searchQuery", "search_query",
      "limit", "maxResults", "max_results", "count", "topK", "top_k",
      "numResults", "num_results", "n",
    ], {
      site: "site filtering is not a field; put site:example.com inside the query text",
      domain: "site filtering is not a field; put site:example.com inside the query text",
      language: "language filtering is not supported; write the query in the target language",
      lang: "language filtering is not supported; write the query in the target language",
      locale: "language filtering is not supported; write the query in the target language",
      region: "region filtering is not supported",
      timeRange: "time filtering is not supported; put the date or year in the query text",
      freshness: "time filtering is not supported; put the date or year in the query text",
      offset: "paging is not supported; raise limit (max 20) or refine the query",
      page: "paging is not supported; raise limit (max 20) or refine the query",
    });
    const queryRaw98 = auxText98(
      auxAlias98(args, ["query", "q", "keyword", "keywords", "term", "terms", "search", "searchQuery", "search_query"], "query"),
      "web_search query",
    );
    const query = queryRaw98 ? cleanAuxLine82(queryRaw98, 10000) : "";
    if (!query) throw new ToolError("bad-args", "web_search needs a query");
    if (query.length > 500)
      auxBad98(`web_search query is too long (${query.length} chars, max 500); shorten it — long queries are refused, not truncated`);
    const limit = auxInt98(
      auxAlias98(args, ["limit", "maxResults", "max_results", "count", "topK", "top_k", "numResults", "num_results", "n"], "limit"),
      "web_search limit", 1, WEB_SEARCH_MAX_LIMIT,
    ) ?? WEB_SEARCH_DEFAULT_LIMIT;
    // 研究闸先行：触顶在检索动作发生前响亮拒绝（不白跑网络）。
    const ledger = deps.researchLedger;
    if (ledger && ledger.gateSearch(context.sessionId) === "capped") {
      throw new ToolError(
        "research-search-cap",
        `research search budget exhausted for this run (${ledger.limits.maxSearches} searches); wrap up the report with the sources already pinned`,
      );
    }
    if (!deps.searchProvider) {
      throw new ToolError(
        "search-unavailable",
        "web search is not available in this assembly (no search provider configured)",
      );
    }
    const primary = deps.searchProvider;
    let results: WebSearchResult[] | null = null;
    let primaryError: unknown = null;
    let rawCount98 = 0; /* loop98: provider overflow is stated, not silent */
    try {
      const raw = await primary.search(query, { limit });
      /* loop82: provider shape is untrusted — non-array used to crash
         untyped, junk entries/URLs reached the model verbatim. */
      if (!Array.isArray(raw)) throw new Error("search provider returned a malformed result");
      rawCount98 = raw.length;
      results = cleanSearchResults82(raw, limit);
    } catch (error) {
      primaryError = error;
    }
    // 兜底腿：主源抛错或零结果才走；兜底也无果时回主源语义
    // （抛错→原 search-failed 带主源错误；零结果→原空回执），
    // 兜底自身的错误不冒头、不吞主源信息。研究台账已在上方按
    // 本次调用计过一次，兜底不另计。
    let servedBy = primary;
    let fallbackReason: "primary-error" | "primary-empty" | null = null;
    let fallbackAttempted = false;
    if ((results === null || results.length === 0) && deps.fallbackSearchProvider) {
      fallbackAttempted = true;
      try {
        const rawFallback = await deps.fallbackSearchProvider.search(query, { limit });
        if (!Array.isArray(rawFallback)) throw new Error("fallback search provider returned a malformed result");
        rawCount98 = rawFallback.length;
        const fallbackResults = cleanSearchResults82(rawFallback, limit);
        if (fallbackResults.length > 0) {
          results = fallbackResults;
          servedBy = deps.fallbackSearchProvider;
          fallbackReason = primaryError ? "primary-error" : "primary-empty";
        }
      } catch {
        // 兜底失败静默落回主源语义（见上方注）。
      }
    }
    if (primaryError && servedBy === primary) {
      throw new ToolError(
        "search-failed",
        `search failed for "${query}": ${cleanAuxLine82(primaryError instanceof Error ? primaryError.message : String(primaryError), 300)}`,
      );
    }
    /* loop82: provider ids are assembly strings, still one-lined. */
    const primaryId82 = cleanAuxLine82(primary.id, 64) || "provider";
    const servedId82 = cleanAuxLine82(servedBy.id, 64) || "provider";
    if (!results || !results.length) {
      return {
        text: `No results for "${query}" (provider: ${primaryId82}). Try different terms — do not invent results.`,
        details: {
          query,
          provider: primaryId82,
          results: [],
          parseEmpty: true,
          ...(fallbackAttempted && deps.fallbackSearchProvider
            ? { fallbackAttempted: cleanAuxLine82(deps.fallbackSearchProvider.id, 64) || "provider" }
            : {}),
        },
      };
    }
    const lines = [
      fallbackReason
        ? `Search results for "${query}" (provider: ${servedId82}, source: ${servedId82}-fallback — primary ${primaryId82} ${fallbackReason === "primary-error" ? "failed" : "returned no results"}):`
        : `Search results for "${query}" (provider: ${servedId82}):`,
    ];
    results.forEach((result, i) => {
      lines.push(`${i + 1}. ${result.title || "(untitled)"}`);
      lines.push(`   ${result.url}`);
      if (result.snippet) lines.push(`   ${result.snippet}`);
    });
    if (rawCount98 > limit)
      lines.push(`Note: the provider returned ${rawCount98} results; showing the first ${results.length} (limit ${limit}).`);
    lines.push("Snippets are leads, not evidence — read a page with web_fetch before citing it.");
    return {
      text: lines.join("\n"),
      details: {
        query,
        provider: servedId82,
        results,
        ...(fallbackReason
          ? { source: `${servedId82}-fallback`, primaryProvider: primaryId82, fallbackReason }
          : {}),
        ...(rawCount98 > limit ? { resultsTruncated: true } : {}),
      },
    };
  };
  registry.register(
    {
      name: "web_search",
      description:
        "Search the public web and get back a list of results (title, URL, snippet) for a query. Snippets are leads only — use web_fetch to read a result page in full before relying on or citing it. If search is unavailable or finds nothing, the tool says so plainly; never invent results. Aliases q/keyword/maxResults/count are accepted; unknown fields (site/language/timeRange/offset) are refused by name instead of silently ignored — put site:example.com or dates inside the query text.",
      parameters: {
        type: "object",
        properties: {
          query: auxProp98("Search query text, max 500 chars (aliases: q, keyword, terms)"),
          q: auxProp98("Alias of query"), keyword: auxProp98("Alias of query"),
          keywords: auxProp98("Alias of query"), term: auxProp98("Alias of query"),
          terms: auxProp98("Alias of query (a term array joins with spaces)"),
          search: auxProp98("Alias of query"),
          searchQuery: auxProp98("Alias of query"),
          search_query: auxProp98("Alias of query"),
          limit: auxProp98("Max results to return, whole number 1-20 (default 8; aliases: maxResults, count, topK)"),
          maxResults: auxProp98("Alias of limit"),
          max_results: auxProp98("Alias of limit"),
          count: auxProp98("Alias of limit"), topK: auxProp98("Alias of limit"),
          top_k: auxProp98("Alias of limit"),
          numResults: auxProp98("Alias of limit"),
          num_results: auxProp98("Alias of limit"), n: auxProp98("Alias of limit"),
        },
        required: [],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只读公共信息检索——无外部副作用、
      // 不动用户数据，与本文件头注的 read-single 级一致，归 read
      // 级免审批；原 external 级使策略默认表逐次弹卡且该类永不
      // 晋升，用户无从豁免（生产实锤：机主单日被迫逐次批准）。
      riskClass: "read",
    },
    webSearch,
  );

  const researchReport: ToolExecutor = auxLedgerSubmitExecutor({
    tool: "research_report",
    notActiveCode: "research-not-active",
    notActiveMessage:
      "no research run is active for this session — research_report only works inside a deep-research run",
    noSourcesMessage:
      "no source has been pinned yet — fetch at least one source with web_fetch before submitting a report",
    badCitationsMessage: (bad, pinCount) =>
      `report cites source numbers that were never pinned: ${bad.map((n) => `[${n}]`).join(", ")} — only ${pinCount} source(s) are pinned ([1]..[${pinCount}]); fix the citations and resubmit`,
    citationMissingMessage:
      "the report cites no pinned source at all — cite the sources you used inline as [n]",
    dir: "research",
    slugFallback: "report",
    savedLines: (savedPath, pinCount) => [
      `Research report saved to workspace: ${savedPath}`,
      `Citations verified against ${pinCount} pinned source(s); the references section was generated from the pin ledger.`,
      "Now give the user a short summary of the findings in chat and finish.",
    ],
    ledger: () => {
      const ledger = deps.researchLedger;
      return ledger
        ? {
            validate: (sessionId, markdown) => ledger.validateReport(sessionId, markdown),
            pinsOf: (sessionId) => ledger.pinsOf(sessionId),
            noteSaved: (sessionId, path) => ledger.noteReportSaved(sessionId, path),
          }
        : undefined;
    },
    guard: (context) => deps.guardFor?.(context) ?? deps.guard,
    referencesSection: researchReferencesSection,
  });
  registry.register(
    {
      name: "research_report",
      description:
        "Submit the final report of a deep-research run: a title and a markdown body citing pinned sources inline as [n]. Every citation is checked against the sources actually fetched with web_fetch this run — citations to unpinned numbers are rejected and must be fixed and resubmitted. On success the report is saved into the workspace under research/ with a references section generated from the pin ledger. Aliases name/heading and content/body/text are accepted; unknown fields (format pdf, path, citations) are refused by name instead of silently ignored.",
      parameters: {
        type: "object",
        properties: {
          title: auxProp98("Report title, max 300 chars (aliases: name, heading)"),
          name: auxProp98("Alias of title"), heading: auxProp98("Alias of title"),
          headline: auxProp98("Alias of title"), subject: auxProp98("Alias of title"),
          markdown: auxProp98("Report body in markdown, citing pinned sources as [n] (aliases: body, content, text; an array of section strings joins)"),
          body: auxProp98("Alias of markdown"), content: auxProp98("Alias of markdown"),
          text: auxProp98("Alias of markdown"), report: auxProp98("Alias of markdown"),
          brief: auxProp98("Alias of markdown"), md: auxProp98("Alias of markdown"),
          format: auxProp98("Only markdown/md; any other format is refused by name"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    researchReport,
  );
}
