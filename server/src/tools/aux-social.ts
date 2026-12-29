// 社会信号扫描与简报提交（T-84 第二波批二十七，W2-27 / P-五
// 20）：深度研究（网页型，批八）之外的社会信号面——它查资料、
// 此面听口碑。形态借 last30days（MIT）的「多平台并行扫＋互动热
// 度排序＋带引用综合」，只借形态不搬代码，本文件全部自研、零
// 新依赖。三件：
//   - 平台登记表 SOCIAL_PLATFORMS（唯一事实源）：direct＝免 key
//     结构化端点（Hacker News Algolia / Reddit 公开 JSON /
//     Bluesky 公开 AppView），unavailable＝如实登记缺口与原因
//     （需付费 API 或无开放端点），后续凭据波次按同表升 kind；
//   - social_scan 工具：过社会台账扫描闸后并行调各 direct 适配
//     器，候选交台账过 30 天窗口/去重/热度/成钉；平台失败逐个
//     如实回执、互不拖垮；点名 unavailable 平台只回 reason，不
//     发请求、不计 failed。取数一律经注入的页面 fetcher（装配
//     侧已包装的生产单实例：逐跳 SSRF 校验＋超时＋字节上限＋
//     W2-26 出网足迹发账同源），适配器不自起 fetch、不带凭据；
//   - social_brief 工具：社会模式的提交关口——与 research_
//     report 同构（托管 not-found 拒、零钉/坏引用/零引用三拒、
//     参考文献节由系统按钉表生成），落盘工作区 social/。
// 诚实边界：三适配器的解析/窗口/成钉全链以假 fetcher 在真缝钉
// 住；真实端点回包成色（Reddit 403 率、端点形状漂移）本机出口
// 验不了，归整波出包批盒子实测，不冒充真打（设计 §九）。
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import {
  compareSocialPins,
  socialReferencesSection,
  SOCIAL_WINDOW_DAYS,
  type SocialLedger,
  type SocialPostCandidate,
  type SocialTimeBasis,
} from "../runtime/social-research.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import {
  auxAlias98,
  auxBad98,
  auxProp98,
  auxLedgerSubmitExecutor,
  auxText98,
  auxUnknown98,
  AUX_FETCH_DEFAULT_MAX_BYTES,
  AUX_FETCH_DEFAULT_TIMEOUT_MS,
  AUX_FETCH_MAX_BYTES,
  AUX_FETCH_MAX_TIMEOUT_MS,
  auxToolAllowedForActor,
  clampAuxOption82,
  cleanAuxLine82,
  cleanAuxUrl82 as cleanSocialUrl82,
  type AuxPageFetcher,
} from "./aux-fetch.js";

/* ================= 平台登记表（唯一事实源） ================= */

/** 登记表版本（数据变更即升版；状态面与文档以此对版）。 */
export const SOCIAL_PLATFORM_TABLE_VERSION = "social-platforms-v1";

export interface SocialPlatformEntry {
  id: string;
  labelZh: string;
  labelEn: string;
  /** direct＝免 key 结构化端点已实现适配器；unavailable＝缺口登记。 */
  kind: "direct" | "unavailable";
  /** direct 平台的发布时间语义（posted/indexed）。 */
  timeBasis: SocialTimeBasis;
  /** direct 平台的端点主机（文档/状态面呈现；适配器 URL 的事实源在适配器内）。 */
  endpointHost: string;
  /** unavailable 必填：缺口成因（点名回执与文档逐字引用）。 */
  reason?: string;
}

/* loop82: frozen table+entries — a caller could flip a direct
   platform to unavailable or append a fake direct platform. */
export const SOCIAL_PLATFORMS: readonly SocialPlatformEntry[] = Object.freeze(([
  { id: "hackernews", labelZh: "Hacker News", labelEn: "Hacker News", kind: "direct", timeBasis: "posted", endpointHost: "hn.algolia.com" },
  { id: "reddit", labelZh: "Reddit", labelEn: "Reddit", kind: "direct", timeBasis: "posted", endpointHost: "www.reddit.com" },
  { id: "bluesky", labelZh: "Bluesky", labelEn: "Bluesky", kind: "direct", timeBasis: "indexed", endpointHost: "public.api.bsky.app" },
  {
    id: "x", labelZh: "X（推特）", labelEn: "X (Twitter)", kind: "unavailable", timeBasis: "posted", endpointHost: "api.x.com",
    reason: "official API is paid; no keyless structured endpoint",
  },
  {
    id: "youtube", labelZh: "YouTube", labelEn: "YouTube", kind: "unavailable", timeBasis: "posted", endpointHost: "www.googleapis.com",
    reason: "engagement and comment data require a Data API key",
  },
  {
    id: "zhihu", labelZh: "知乎", labelEn: "Zhihu", kind: "unavailable", timeBasis: "posted", endpointHost: "www.zhihu.com",
    reason: "no open keyless structured search endpoint",
  },
  {
    id: "weibo", labelZh: "微博", labelEn: "Weibo", kind: "unavailable", timeBasis: "posted", endpointHost: "weibo.com",
    reason: "no open keyless structured search endpoint",
  },
  {
    id: "xiaohongshu", labelZh: "小红书", labelEn: "Xiaohongshu (RED)", kind: "unavailable", timeBasis: "posted", endpointHost: "www.xiaohongshu.com",
    reason: "no open keyless structured search endpoint",
  },
] as SocialPlatformEntry[]).map((entry) => Object.freeze(entry)));

export function socialPlatformEntry(id: string): SocialPlatformEntry | null {
  /* loop82: "Reddit" / " reddit " used to miss the table. */
  if (typeof id !== "string") return null;
  const wanted = id.trim().toLowerCase();
  return SOCIAL_PLATFORMS.find((entry) => entry.id === wanted) ?? null;
}

/* ================= 适配器缝与解析器（纯函数） ================= */

export interface SocialAdapterFetchOptions {
  sinceMs: number;
  fetchPage: AuxPageFetcher;
  timeoutMs: number;
  maxBytes: number;
}

export interface SocialPlatformAdapter {
  readonly platform: string;
  search(query: string, options: SocialAdapterFetchOptions): Promise<SocialPostCandidate[]>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asCount(value: unknown): number {
  const n = asFiniteNumber(value);
  /* loop82: cap absurd engagement (1e18) so heat/order stay sane. */
  return n === null ? 0 : Math.min(999_999_999, Math.max(0, Math.floor(n)));
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function socialEpochMs82(sec: unknown): number | null {
  const n = asFiniteNumber(sec);
  if (n === null) return null;
  const ms = Math.floor(n * 1000);
  return ms > 0 && ms < 4_102_444_800_000 ? ms : null; // before 2100
}
function cleanCandidate82(c: SocialPostCandidate): SocialPostCandidate | null {
  const url = cleanSocialUrl82(c.url);
  if (!url) return null;
  if (typeof c.publishedAt !== "number" || !Number.isFinite(c.publishedAt) || c.publishedAt <= 0 || c.publishedAt >= 4_102_444_800_000) return null;
  return {
    ...c,
    url,
    author: cleanAuxLine82(c.author, 100) || null,
    title: cleanAuxLine82(c.title, 300) || null,
    text: cleanAuxLine82(c.text, 2000),
    publishedAt: Math.floor(c.publishedAt),
    engagement: {
      likes: asCount(c.engagement?.likes),
      comments: asCount(c.engagement?.comments),
      shares: asCount(c.engagement?.shares),
    },
  };
}

/** Hacker News（Algolia search_by_date）回包解析（纯函数）：畸形条目逐条丢弃。 */
export function parseHnAlgoliaJson(root: unknown): SocialPostCandidate[] {
  const record = asRecord(root);
  const hits = Array.isArray(record?.hits) ? record.hits : [];
  const out: SocialPostCandidate[] = [];
  for (const raw of hits) {
    const hit = asRecord(raw);
    if (!hit) continue;
    const objectId = typeof hit.objectID === "string" && hit.objectID.trim() ? hit.objectID.trim() : null;
    const publishedAt = socialEpochMs82(hit.created_at_i);
    if (!objectId || publishedAt === null) continue;
    const external = cleanSocialUrl82(hit.url);
    const candidate = cleanCandidate82({
      platform: "hackernews",
      url: external ?? `https://news.ycombinator.com/item?id=${encodeURIComponent(objectId)}`,
      author: asText(hit.author),
      title: asText(hit.title),
      text: asText(hit.story_text) ?? asText(hit.title) ?? "",
      publishedAt,
      timeBasis: "posted",
      engagement: {
        likes: asCount(hit.points),
        comments: asCount(hit.num_comments),
        shares: 0,
      },
    });
    if (candidate) out.push(candidate);
  }
  return out;
}

/** Reddit 公开 search.json 回包解析（纯函数）：只认 t3 帖，畸形条目逐条丢弃。 */
export function parseRedditSearchJson(root: unknown): SocialPostCandidate[] {
  const data = asRecord(asRecord(root)?.data);
  const children = Array.isArray(data?.children) ? data.children : [];
  const out: SocialPostCandidate[] = [];
  for (const raw of children) {
    const child = asRecord(raw);
    if (!child || child.kind !== "t3") continue;
    const post = asRecord(child.data);
    if (!post) continue;
    const permalink = asText(post.permalink);
    const publishedAt = socialEpochMs82(post.created_utc);
    /* loop82: permalink must be a same-host path — "//evil/…" and
       absolute URLs used to be glued onto reddit.com verbatim. */
    if (!permalink || publishedAt === null) continue;
    if (!/^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(permalink)) continue;
    const candidate = cleanCandidate82({
      platform: "reddit",
      url: `https://www.reddit.com${permalink}`,
      author: asText(post.author),
      title: asText(post.title),
      text: asText(post.selftext) ?? asText(post.title) ?? "",
      publishedAt,
      timeBasis: "posted",
      engagement: {
        likes: asCount(post.ups),
        comments: asCount(post.num_comments),
        shares: 0,
      },
    });
    if (candidate) out.push(candidate);
  }
  return out;
}

/** Bluesky 公开 searchPosts 回包解析（纯函数）：publishedAt 取 indexedAt（平台索引时刻）。 */
export function parseBlueskySearchJson(root: unknown): SocialPostCandidate[] {
  const record = asRecord(root);
  const posts = Array.isArray(record?.posts) ? record.posts : [];
  const out: SocialPostCandidate[] = [];
  for (const raw of posts) {
    const post = asRecord(raw);
    if (!post) continue;
    const uri = asText(post.uri);
    const handle = asText(asRecord(post.author)?.handle);
    const indexedAt = asText(post.indexedAt);
    if (!uri || !handle || !indexedAt) continue;
    const rkey = uri.split("/").pop();
    const publishedMs = Date.parse(indexedAt);
    /* loop82: handle/rkey are path segments — "../../evil" used to
       build a traversing profile URL. */
    if (!rkey || !/^[a-z0-9._~-]+$/i.test(rkey) || rkey.includes("..")) continue;
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(handle)) continue;
    if (!Number.isFinite(publishedMs) || publishedMs <= 0 || publishedMs >= 4_102_444_800_000) continue;
    const text = asText(asRecord(post.record)?.text) ?? "";
    const candidate = cleanCandidate82({
      platform: "bluesky",
      url: `https://bsky.app/profile/${handle}/post/${rkey}`,
      author: handle,
      title: null,
      text,
      publishedAt: publishedMs,
      timeBasis: "indexed",
      engagement: {
        likes: asCount(post.likeCount),
        comments: asCount(post.replyCount),
        shares: asCount(post.repostCount) + asCount(post.quoteCount),
      },
    });
    if (candidate) out.push(candidate);
  }
  return out;
}

async function fetchJson(
  options: SocialAdapterFetchOptions,
  url: string,
): Promise<unknown> {
  const fetched = await options.fetchPage(url, {
    timeoutMs: clampAuxOption82(options.timeoutMs, AUX_FETCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_MAX_TIMEOUT_MS),
    maxBytes: clampAuxOption82(options.maxBytes, AUX_FETCH_DEFAULT_MAX_BYTES, AUX_FETCH_MAX_BYTES),
  });
  /* loop82: junk fetcher shapes fail as a platform failure, typed. */
  if (!fetched || typeof fetched !== "object" || typeof fetched.html !== "string" || typeof fetched.status !== "number" || !Number.isFinite(fetched.status)) {
    throw new Error("platform endpoint fetcher returned a malformed result");
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    throw new Error(`platform endpoint answered HTTP ${Math.floor(fetched.status)}`);
  }
  try {
    return JSON.parse(fetched.html) as unknown;
  } catch {
    throw new Error("platform endpoint answered an unparseable body");
  }
}

/** 三个 direct 适配器（端点为登记表内常量＋编码 query，host 不可被 query 注入改变）。 */
export function createSocialAdapters(): SocialPlatformAdapter[] {
  return [
    {
      platform: "hackernews",
      async search(query, options) {
        /* loop82: NaN sinceMs used to send created_at_i>NaN / crash
           Bluesky toISOString; fall back to the 30-day window. */
        const sinceMs = typeof options.sinceMs === "number" && Number.isFinite(options.sinceMs) && options.sinceMs > 0
          ? options.sinceMs
          : Date.now() - 30 * 24 * 60 * 60 * 1000;
        const sinceSec = Math.floor(sinceMs / 1000);
        const url =
          `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}` +
          `&tags=story&numericFilters=${encodeURIComponent(`created_at_i>${sinceSec}`)}&hitsPerPage=30`;
        return parseHnAlgoliaJson(await fetchJson(options, url));
      },
    },
    {
      platform: "reddit",
      async search(query, options) {
        const url =
          `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}` +
          `&sort=top&t=month&limit=50&raw_json=1`;
        return parseRedditSearchJson(await fetchJson(options, url));
      },
    },
    {
      platform: "bluesky",
      async search(query, options) {
        const sinceMs = typeof options.sinceMs === "number" && Number.isFinite(options.sinceMs) && options.sinceMs > 0
          ? options.sinceMs
          : Date.now() - 30 * 24 * 60 * 60 * 1000;
        const since = new Date(sinceMs).toISOString();
        const url =
          `https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}` +
          `&sort=top&since=${encodeURIComponent(since)}&limit=50`;
        return parseBlueskySearchJson(await fetchJson(options, url));
      },
    },
  ];
}


/* loop99: social_scan parameter surface. Baseline probe (loop98
   dist, real SocialLedger, fake adapters, zero network): query
   aliases q/keyword dropped ("needs a query"); platform singular,
   a comma-string platforms value, display names ("Hacker News",
   "知乎") and aliases hn/bsky/twitter/小红书/all all refused as
   unknown platforms; unknown days:7/limit:5 silently ignored, so
   the model believed a 7-day/5-post scan ran when the fixed 30-day
   window and per-platform caps applied; a 600-char query silently
   truncated to 500 before reaching the adapters; a fullwidth query
   went out unfolded. Aliases/display names fold to registered ids,
   "all" means every registered platform (unavailable ones report
   their registered reason, no fetch), unknown/conflicting fields
   refuse by name before the scan gate is consumed, and an over-long
   query refuses instead of truncating. Ordinary canonical calls
   (query + platforms id array) return identical text/details. */
const SOCIAL_PLATFORM_ALIASES99: Readonly<Record<string, string>> = Object.freeze({
  hackernews: "hackernews", "hacker news": "hackernews", hn: "hackernews",
  reddit: "reddit",
  bluesky: "bluesky", "blue sky": "bluesky", bsky: "bluesky",
  x: "x", twitter: "x", "x twitter": "x", "推特": "x",
  youtube: "youtube", yt: "youtube", "油管": "youtube",
  zhihu: "zhihu", "知乎": "zhihu",
  weibo: "weibo", "微博": "weibo",
  xiaohongshu: "xiaohongshu", "小红书": "xiaohongshu", red: "xiaohongshu",
});
function socialPlatformIds99(raw: unknown): string[] {
  const items: unknown[] = Array.isArray(raw) ? raw
    : typeof raw === "string" ? raw.split(/[,，、;；|/]+/)
    : [raw];
  const ids: string[] = [];
  for (const item of items) {
    let name: unknown = item;
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      name = rec.id ?? rec.name ?? rec.platform;
    }
    if (typeof name !== "string")
      throw new ToolError("bad-args", "social_scan platforms must be an array of platform ids");
    const key = name.normalize("NFKC").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
    if (!key) continue;
    if (key === "all" || key === "全部" || key === "所有") {
      for (const entry of SOCIAL_PLATFORMS) if (!ids.includes(entry.id)) ids.push(entry.id);
      continue;
    }
    const id = SOCIAL_PLATFORM_ALIASES99[key];
    if (!id) {
      throw new ToolError(
        "bad-args",
        `unknown social platform "${cleanAuxLine82(name, 80)}" — registered: ${SOCIAL_PLATFORMS.map((e) => e.id).join(", ")}`,
      );
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/* ================= 工具注册 ================= */

export interface AuxSocialDeps {
  /** 社会台账注入；未注入时两工具报 social-not-active（scan）/social-not-active（brief）。 */
  socialLedger?: SocialLedger;
  /** 取页注入（装配传已包装的生产单实例）；未注入时 scan 报 social-fetch-unavailable。 */
  fetchPage?: AuxPageFetcher;
  /** 适配器覆盖（测试缝）；缺省 createSocialAdapters()。 */
  adapters?: SocialPlatformAdapter[];
  /** 简报落盘守卫；缺省用 guardFor 解析、再缺省不可用。 */
  guard?: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  timeoutMs?: number;
  maxBytes?: number;
}

export function registerAuxSocialTools(registry: ToolRegistry, deps: AuxSocialDeps = {}): void {
  const timeoutMs = clampAuxOption82(deps.timeoutMs, AUX_FETCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_MAX_TIMEOUT_MS);
  const maxBytes = clampAuxOption82(deps.maxBytes, AUX_FETCH_DEFAULT_MAX_BYTES, AUX_FETCH_MAX_BYTES);
  const adapters = deps.adapters ?? createSocialAdapters();

  const socialScan: ToolExecutor = async (args, context) => {
    if (!auxToolAllowedForActor("social_scan", context.actor)) {
      // 与 aux 分级闸同形态：只说不存在，不泄露装配构成。
      throw new ToolError("not-found", "tool not available in this context");
    }
    const ledger = deps.socialLedger;
    if (!ledger) {
      throw new ToolError(
        "social-not-active",
        "social-signal research is not available in this assembly (no social ledger configured)",
      );
    }
    /* loop82: args=null bare-TypeError; query echoed unbounded.
       loop99: q/keyword/topic aliases and fullwidth folding, platform
       singular/comma-string/display-name/alias folding, unknown
       days/limit/language refuse by name, >500-char query refuses
       instead of silently truncating — all before the scan gate. */
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ToolError("bad-args", "social_scan needs a query");
    auxUnknown98("social_scan", args, [
      "query", "q", "keyword", "keywords", "term", "terms", "topic", "search", "searchQuery", "search_query",
      "platforms", "platform", "sources", "source", "networks",
    ], {
      days: "the window is fixed at the last 30 days; a days field is not supported",
      window: "the window is fixed at the last 30 days; a window field is not supported",
      timeRange: "the window is fixed at the last 30 days; time filtering is not supported",
      since: "the window is fixed at the last 30 days; a since field is not supported",
      limit: "per-platform pin caps are fixed by the run; a limit field is not supported",
      maxResults: "per-platform pin caps are fixed by the run; a maxResults field is not supported",
      count: "per-platform pin caps are fixed by the run; a count field is not supported",
      language: "language filtering is not supported; write the query in the target language",
      lang: "language filtering is not supported; write the query in the target language",
      region: "region filtering is not supported",
      sort: "results are ranked by heat inside the scan; a sort field is not supported",
    });
    const queryRaw99 = auxText98(
      auxAlias98(args, ["query", "q", "keyword", "keywords", "term", "terms", "topic", "search", "searchQuery", "search_query"], "query"),
      "social_scan query",
    );
    const query = queryRaw99 ? cleanAuxLine82(queryRaw99, 10000) : "";
    if (!query) throw new ToolError("bad-args", "social_scan needs a query");
    if (query.length > 500)
      auxBad98(`social_scan query is too long (${query.length} chars, max 500); shorten it — long queries are refused, not truncated`);
    // 平台选择：缺省全部 direct；点名须在登记表内，未登记响亮拒。
    let requested: SocialPlatformEntry[] = SOCIAL_PLATFORMS.filter((entry) => entry.kind === "direct");
    const platformFields99 = ["platforms", "platform", "sources", "source", "networks"]
      .filter((field) => args[field] !== undefined && args[field] !== null);
    if (platformFields99.length) {
      const sets99 = platformFields99.map((field) => socialPlatformIds99(args[field]));
      const first99 = sets99[0]!;
      if (sets99.some((ids) => ids.length !== first99.length || ids.some((id) => !first99.includes(id))))
        auxBad98(`conflicting platforms fields ${platformFields99.join("/")} carry different platform sets; send one`);
      if (!first99.length) throw new ToolError("bad-args", "social_scan platforms must not be empty");
      requested = first99.map((id) => socialPlatformEntry(id)!);
    }
    // 扫描闸先行：无活跃社会 run / 触顶都在取数动作发生前响亮拒绝。
    const gate = ledger.gateScan(context.sessionId);
    if (gate === "inactive") {
      throw new ToolError(
        "social-not-active",
        "no social-signal research run is active for this session — social_scan only works inside a social-signal run",
      );
    }
    if (gate === "capped") {
      throw new ToolError(
        "social-scan-cap",
        `social scan budget exhausted for this run (${ledger.limits.maxScans} scans); write the brief with the posts already pinned`,
      );
    }
    if (!deps.fetchPage) {
      throw new ToolError(
        "social-fetch-unavailable",
        "social scan is not available in this assembly (no page fetcher configured)",
      );
    }
    const fetchPage = deps.fetchPage;
    const sinceMs = Date.now() - SOCIAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const directRequested = requested.filter((entry) => entry.kind === "direct");
    const unavailableRequested = requested.filter((entry) => entry.kind === "unavailable");
    // 并行扫：逐平台成败隔离，一平台之败不拖垮整次扫描。
    const settled = await Promise.allSettled(
      directRequested.map(async (entry) => {
        const adapter = adapters.find((a) => a.platform === entry.id);
        if (!adapter) throw new Error(`no adapter registered for ${entry.id}`);
        const rawPosts = await adapter.search(query, { sinceMs, fetchPage, timeoutMs, maxBytes });
        /* loop82: adapter shape untrusted — non-array silently became
           4 undated drops, null candidates crashed the ledger, and a
           spoofed platform field miscounted kept rows. Force the
           platform to the adapter's own and clean every candidate. */
        if (!Array.isArray(rawPosts)) throw new Error(`adapter for ${entry.id} returned a malformed result`);
        const posts: SocialPostCandidate[] = [];
        for (const raw of rawPosts) {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
          const cleaned = cleanCandidate82({ ...(raw as SocialPostCandidate), platform: entry.id });
          if (cleaned) posts.push(cleaned);
        }
        return { entry, posts };
      }),
    );
    const candidates: SocialPostCandidate[] = [];
    const rows: { platform: string; status: string; kept: number; reason?: string }[] = [];
    settled.forEach((result, i) => {
      const entry = directRequested[i]!;
      if (result.status === "fulfilled") {
        candidates.push(...result.value.posts);
        rows.push({ platform: entry.id, status: "ok", kept: 0 });
      } else {
        rows.push({
          platform: entry.id,
          status: "failed",
          kept: 0,
          /* loop82: adapter errors could forge status lines. */
          reason: cleanAuxLine82(result.reason instanceof Error ? result.reason.message : String(result.reason), 300),
        });
      }
    });
    for (const entry of unavailableRequested) {
      rows.push({
        platform: entry.id,
        status: "unavailable",
        kept: 0,
        ...(entry.reason ? { reason: entry.reason } : {}),
      });
    }
    const outcome = ledger.notePosts(context.sessionId, candidates);
    if (!outcome) {
      throw new ToolError("social-not-active", "social run ended while scanning");
    }
    for (const row of rows) {
      row.kept =
        outcome.pinnedNew.filter((pin) => pin.platform === row.platform).length +
        outcome.pinnedUpdated.filter((pin) => pin.platform === row.platform).length;
    }
    ledger.noteScan(context.sessionId, {
      queryChars: query.length,
      perPlatform: rows,
      outcome,
    });
    const lines = [
      `Social scan for "${query}" (window: last ${SOCIAL_WINDOW_DAYS} days; scan ${ledger.active(context.sessionId)?.scans ?? "?"} of ${ledger.limits.maxScans}):`,
    ];
    for (const row of rows) {
      if (row.status === "ok") lines.push(`- ${row.platform}: ok, ${row.kept} post(s) pinned`);
      else if (row.status === "unavailable") lines.push(`- ${row.platform}: unavailable — ${row.reason ?? "registered gap"}`);
      else lines.push(`- ${row.platform}: FAILED — ${row.reason ?? "unknown error"}`);
    }
    const fresh = [...outcome.pinnedNew, ...outcome.pinnedUpdated].sort(compareSocialPins);
    if (fresh.length) {
      lines.push("Pinned posts (heat order — heat ranks inside this scan only):");
      for (const pin of fresh) {
        const when = new Date(pin.publishedAt).toISOString().slice(0, 10);
        const basis = pin.timeBasis === "indexed" ? " (indexed)" : "";
        const updated = outcome.pinnedUpdated.some((p) => p.index === pin.index) ? " (updated)" : "";
        lines.push(
          `[${pin.index}] ${pin.platform} · ${when}${basis} · heat ${pin.heat} · likes ${pin.engagement.likes} / comments ${pin.engagement.comments} / shares ${pin.engagement.shares}${updated}`,
        );
        if (pin.title) lines.push(`    ${pin.title}`);
        lines.push(`    ${pin.url}`);
      }
    } else {
      lines.push("No posts were pinned by this scan.");
    }
    const dropped =
      outcome.droppedStale + outcome.droppedUndated + outcome.droppedFuture + outcome.droppedOverflow + outcome.droppedPlatformCap;
    if (dropped > 0) {
      lines.push(
        `Dropped: ${outcome.droppedStale} older than ${SOCIAL_WINDOW_DAYS} days, ${outcome.droppedUndated} without a usable date, ${outcome.droppedFuture} future-dated, ${outcome.droppedPlatformCap} beyond the per-platform cap, ${outcome.droppedOverflow} beyond the pin cap.`,
      );
    }
    lines.push("Only pinned posts may be cited as [n] in the brief. Engagement counts are each platform's own measure; heat is a within-scan ranking signal, not proof.");
    return {
      text: lines.join("\n"),
      details: {
        query,
        platforms: rows,
        pinnedNew: outcome.pinnedNew,
        pinnedUpdated: outcome.pinnedUpdated,
        droppedStale: outcome.droppedStale,
        droppedUndated: outcome.droppedUndated,
        droppedFuture: outcome.droppedFuture,
        droppedOverflow: outcome.droppedOverflow,
        droppedPlatformCap: outcome.droppedPlatformCap,
      },
    };
  };
  registry.register(
    {
      name: "social_scan",
      description:
        "Scan registered social platforms in parallel for real posts from the last 30 days on a topic, inside a social-signal research run. Returns the posts pinned by this scan in heat order with their citation numbers, per-platform status (a failed or unavailable platform is reported plainly), and drop counts. Only pinned posts may be cited in the brief; never invent a post, URL, or engagement count. Aliases q/keyword/topic and platform (singular, comma string, display names like Hacker News/知乎, hn/bsky/twitter) are accepted; unknown fields (days/limit/language) are refused by name — the 30-day window and pin caps are fixed.",
      parameters: {
        type: "object",
        properties: {
          query: auxProp98("Topic to listen for, max 500 chars (aliases: q, keyword, topic)"),
          q: auxProp98("Alias of query"), keyword: auxProp98("Alias of query"),
          keywords: auxProp98("Alias of query"), term: auxProp98("Alias of query"),
          terms: auxProp98("Alias of query"), topic: auxProp98("Alias of query"),
          search: auxProp98("Alias of query"),
          searchQuery: auxProp98("Alias of query"),
          search_query: auxProp98("Alias of query"),
          platforms: auxProp98("Optional subset of registered platform ids (default: all direct platforms); a comma string, display names and hn/bsky/twitter aliases fold; 'all' means every registered platform"),
          platform: auxProp98("Alias of platforms (a single platform name/id)"),
          sources: auxProp98("Alias of platforms"), source: auxProp98("Alias of platforms"),
          networks: auxProp98("Alias of platforms"),
        },
        required: [],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只读扫描公开社交内容归 read 级
      // 免审批（见 aux-search 同批注）；产出简报的 social_brief
      // 是 write 级、维持原样。
      riskClass: "read",
    },
    socialScan,
  );

  const socialBrief: ToolExecutor = auxLedgerSubmitExecutor({
    tool: "social_brief",
    notActiveCode: "social-not-active",
    notActiveMessage:
      "no social-signal research run is active for this session — social_brief only works inside a social-signal run",
    noSourcesMessage:
      "no post has been pinned yet — scan at least one platform with social_scan before submitting a brief",
    badCitationsMessage: (bad, pinCount) =>
      `brief cites post numbers that were never pinned: ${bad.map((n) => `[${n}]`).join(", ")} — only ${pinCount} post(s) are pinned ([1]..[${pinCount}]); fix the citations and resubmit`,
    citationMissingMessage:
      "the brief cites no pinned post at all — cite the posts you used inline as [n]",
    dir: "social",
    slugFallback: "brief",
    savedLines: (savedPath, pinCount) => [
      `Social brief saved to workspace: ${savedPath}`,
      `Citations verified against ${pinCount} pinned post(s); the references section was generated from the pin ledger in heat order.`,
      "Now give the user a short summary of the signal in chat and finish.",
    ],
    ledger: () => {
      const ledger = deps.socialLedger;
      return ledger
        ? {
            validate: (sessionId, markdown) => ledger.validateBrief(sessionId, markdown),
            pinsOf: (sessionId) => ledger.pinsOf(sessionId),
            noteSaved: (sessionId, path) => ledger.noteBriefSaved(sessionId, path),
          }
        : undefined;
    },
    guard: (context) => deps.guardFor?.(context) ?? deps.guard,
    referencesSection: socialReferencesSection,
  });
  registry.register(
    {
      name: "social_brief",
      description:
        "Submit the final brief of a social-signal research run: a title and a markdown body citing pinned posts inline as [n]. Every citation is checked against the posts actually pinned by social_scan this run — citations to unpinned numbers are rejected and must be fixed and resubmitted. On success the brief is saved into the workspace under social/ with a references section generated from the pin ledger. Aliases name/heading and content/body/text are accepted; unknown fields (format html, path, citations) are refused by name instead of silently ignored.",
      parameters: {
        type: "object",
        properties: {
          title: auxProp98("Brief title, max 300 chars (aliases: name, heading)"),
          name: auxProp98("Alias of title"), heading: auxProp98("Alias of title"),
          headline: auxProp98("Alias of title"), subject: auxProp98("Alias of title"),
          markdown: auxProp98("Brief body in markdown, citing pinned posts as [n] (aliases: body, content, text; an array of section strings joins)"),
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
    socialBrief,
  );
}
