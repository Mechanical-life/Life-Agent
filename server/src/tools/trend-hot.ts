// 热搜趋势工具 trend_hot（2026-12-19 框架同步批）：用户问热搜/趋势/
// 现在什么火时，模型查平台真实热搜管线的唯一通道——站点 动态
// 同一条管线（four-surfaces trendItems + 喜好排序）的内部面
// （回环＋共享密钥，与 shop_products 同一契约）。此前框架无此
// 工具，模型只能靠 web_search/social_scan 碰运气或凭记忆编榜单。
//
// 装配纪律与 shop_products 相同（干净缺席）：只在装配期配了内部
// 面密钥时注册（server-main shopCatalogSecret 块内）；密钥缺省
// 工具不进注册表。自托管/BYOK 部署没有平台管线，模型看不见。
// 密钥只在进程内随配置传递，永不落盘/入日志/回显。
//
// 数据纪律：条目/热度/来源/抓取时间一律是管线当场返回的原值，
// 本工具不改写、不补全；来源抓取失败或 stale（旧榜单）如实带在
// status 里回模型，模型据此明说，绝不许凑数编造榜单。uid 只取
// 运行上下文 actor 的托管账号 id（bw:<site uid>，同
// file_download_link 纪律），参数永不接受 uid——模型无法替别的
// 账号读喜好排序；拿不到托管身份就不传 uid、回未个性化榜单。
import type { ToolRegistry } from "./registry.js";
import { cleanLineText as cleanTrendText80 } from "../runtime/clean-line-text.js"; /* D134 */
import { isPositiveFinite } from "../runtime/value-checks.js"; /* D190 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D195 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { newURLSearchParams } from "../runtime/url-search-params.js"; /* D242 */
import { sliceZeroTwenty } from "../runtime/slice-zero-twenty.js"; /* D307 */
import { ToolError, type ToolExecutor } from "./types.js";
import { isHostedUserId, HOSTED_USER_PREFIX } from "../protocol/hosted-ticket.js";

export interface TrendHotConfig {
  /** 站点内部面基址（如 http://127.0.0.1:8899），与 shop 工具同值。 */
  baseUrl: string;
  /** 站点内部面共享密钥（与站点 shopInternalSecret 同值）。 */
  secret: string;
  /** 测试注入点；缺省用全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 单次查询超时（毫秒），缺省 20000（管线冷抓多源并行）。 */
  timeoutMs?: number;
}

export const TREND_SOURCES = [
  "all", "x", "weibo", "hn", "github", "reddit", "devto", "bilibili", "zhihu",
] as const;

const SOURCE_ALIASES: Record<string, string> = {
  twitter: "x", "微博": "weibo", weibo_hot: "weibo",
  hackernews: "hn", "hacker-news": "hn", hacker_news: "hn",
  gh: "github", dev: "devto", "dev.to": "devto",
  bili: "bilibili", "哔哩哔哩": "bilibili", "B站": "bilibili", "知乎": "zhihu",
};

/* loop80: shape helpers — pipeline payloads and model args are both
   untrusted shapes; a null item used to crash the tool with a raw
   TypeError, a huge fetchedAt with RangeError, and javascript:/data:
   urls, bidi titles, NaN heat and upstream error strings rode
   verbatim into model text AND clientDetails. */
export function isKnownTrendSource(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const s = trimLowerCase(raw);
  return (TREND_SOURCES as readonly string[]).includes(s)
    || s in SOURCE_ALIASES || raw.trim() in SOURCE_ALIASES;
}
const trendHttpUrl80 = (v: unknown): string =>
  typeof v === "string" && v.length <= 2048 && /^https?:\/\/[^\s]+$/i.test(v) ? v : "";
const trendEpoch80 = (v: unknown): number =>
  isPositiveFinite(v) /* D190 */ && v <= 8.64e15 ? Math.floor(v) : 0;

export function normalizeTrendSource(raw: unknown): string {
  const s = trimLowerCase(String(raw ?? ""));
  if (!s) return "all";
  if ((TREND_SOURCES as readonly string[]).includes(s)) return s;
  return SOURCE_ALIASES[s] || SOURCE_ALIASES[String(raw ?? "").trim()] || "all";
}

export const TREND_HOT_PRESENTATION =
  "Answer from these items only, in the user's language. The items are already shown to the user as tappable cards inside your reply bubble (title/source/heat/cover, tap opens the source) — do NOT repeat the list, do NOT paste bare links or a link pile, and do not re-list every title. Give a brief summary instead: name the source(s) and when the list was fetched (fetchedAt), call out at most the top few items by title in prose, and never add, reorder into a fake ranking, or invent items that are not in this result. If a source's status says ok:false, say plainly that source could not be fetched right now; if items are stale, say they are the last fetched list, not live. If the result is empty, say no trending list could be fetched — do not fill in from memory. Do not name this tool to the user.";

/** 把 trend_hot 注册进工具注册表（装配侧在配了内部面密钥时调用）。 */
export function registerTrendHotTool(registry: ToolRegistry, config: TrendHotConfig): void {
  const base = stripTrailingSlashes(String(config.baseUrl || "")) /* D191 */;
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? 20000;
  /* loop80: assembly errors fail loudly at registration, not as a
     per-call "pipeline unavailable" that blames the pipeline. */
  let baseOk = false;
  try { const u = new URL(base); baseOk = u.protocol === "http:" || u.protocol === "https:"; } catch { baseOk = false; }
  if (!baseOk) throw new Error("trend_hot: baseUrl must be an http(s) URL");
  if (typeof config.secret !== "string" || !config.secret) throw new Error("trend_hot: secret is required");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("trend_hot: timeoutMs must be a positive number");
  const executor: ToolExecutor = async (args, ctx) => {
    /* loop80: an unknown source used to silently become the merged
       "all" list (a typo'd "weiboo" answered with a different list
       than asked); junk query/limit silently changed meaning too.
       Explicit-but-wrong now refuses loudly; omitted keeps defaults. */
    if (args.source !== undefined && args.source !== null
      && !(typeof args.source === "string" && !args.source.trim())
      && !isKnownTrendSource(args.source)) {
      throw new ToolError("bad-args",
        `Unknown trend source ${JSON.stringify(String(args.source).slice(0, 60))}; expected one of ${TREND_SOURCES.join(", ")} (or omit for all).`);
    }
    const source = normalizeTrendSource(args.source);
    if (args.query !== undefined && args.query !== null && typeof args.query !== "string") {
      throw new ToolError("bad-args", "query must be a string keyword");
    }
    const query = cleanTrendText80(args.query ?? "", 200);
    let limit = source === "all" ? 20 : 10;
    if (args.limit !== undefined && args.limit !== null && args.limit !== "") {
      const rawLimit = typeof args.limit === "number" || typeof args.limit === "string"
        ? Number(args.limit) : NaN;
      if (!Number.isFinite(rawLimit) || rawLimit <= 0) {
        throw new ToolError("bad-args", "limit must be a positive number (1-30)");
      }
      limit = clampOneCap(30, Math.floor(rawLimit));
    }
    // query 过滤在工具侧做（管线面只有 source/limit/uid）：带
    // query 时多取一些再过滤，免得榜单前段没命中就误报没有。
    const fetchLimit = query ? 60 : limit;
    const userId = ctx?.actor?.userId;
    const uid = isHostedUserId(userId)
      ? String(userId).slice(HOSTED_USER_PREFIX.length) : "";
    const params = newURLSearchParams({ source, limit: String(fetchLimit) });
    if (/^\d+$/.test(uid)) params.set("uid", uid);
    interface TrendItem {
      title?: unknown; url?: unknown; heat?: unknown; cover?: unknown;
      source?: unknown; sourceName?: unknown; fetchedAt?: unknown; stale?: unknown;
    }
    interface TrendResponse {
      ok?: unknown; personalized?: unknown; fetchedAt?: unknown;
      items?: unknown; status?: unknown;
    }
    let data: TrendResponse | null = null;
    try {
      const res = await fetchImpl(`${base}/internal/trends?${params.toString()}`, {
        headers: { "x-bw-internal-secret": config.secret },
        signal: abortSignalTimeout(timeoutMs),
      });
      data = (await res.json().catch(() => null)) as TrendResponse | null;
      if (!res.ok || !data || data.ok !== true) throw new Error(`trends http ${res.status}`);
    } catch {
      throw new ToolError(
        "trend-unavailable",
        "The trending pipeline is temporarily unavailable, so the current hot list could not be checked. Tell the user plainly that trending topics cannot be fetched right now; do not invent a hot list from memory.",
      );
    }
    /* loop80: sanitise first, then filter/count — matched/shown now
       count only items that can actually render as cards (title +
       http(s) url), duplicates collapse, and status keeps only the
       public fields (upstream error strings stay server-side). */
    const seen80 = new Set<string>();
    const all = (Array.isArray(data.items) ? data.items : [])
      .filter((x): x is TrendItem => !!x && typeof x === "object")
      .map((x) => {
        const cover = trendHttpUrl80(x.cover);
        return {
          title: cleanTrendText80(x.title, 300),
          url: trendHttpUrl80(x.url),
          heat: typeof x.heat === "number" && Number.isFinite(x.heat) && x.heat > 0 ? x.heat : 0,
          ...(cover ? { cover } : {}),
          source: cleanTrendText80(x.source, 60),
          sourceName: cleanTrendText80(x.sourceName, 60),
          fetchedAt: trendEpoch80(x.fetchedAt),
          stale: x.stale === true,
        };
      })
      .filter((x) => {
        if (!x.title || !x.url) return false;
        const k = `${x.url}\n${x.title}`;
        if (seen80.has(k)) return false;
        seen80.add(k);
        return true;
      });
    const filtered = query
      ? all.filter((x) => x.title.toLowerCase().includes(query.toLowerCase()))
      : all;
    const items = filtered.slice(0, limit);
    const status = sliceZeroTwenty((Array.isArray(data.status) ? data.status : [])
      .filter((st): st is Record<string, unknown> => !!st && typeof st === "object"), 0, 20)
      .map((st) => ({
        key: cleanTrendText80(st.key, 60),
        name: cleanTrendText80(st.name, 60),
        ok: st.ok === true,
        fetchedAt: trendEpoch80(st.fetchedAt),
        ...(st.stale === true ? { stale: true } : {}),
      }));
    const fetchedAt = trendEpoch80(data.fetchedAt);
    const payload = {
      trend_hot: {
        source,
        query,
        personalized: data.personalized === true,
        fetchedAt,
        fetchedAtIso: fetchedAt ? isoFromMs(fetchedAt) : "",
        shown: items.length,
        ...(query ? { matched: filtered.length } : {}),
        presentation: TREND_HOT_PRESENTATION,
        items,
        status,
      },
    };
    const clientPayload = {
      trend_hot: {
        source,
        query,
        personalized: data.personalized === true,
        fetchedAt,
        shown: items.length,
        items,
        status,
      },
    };
    const failed = (status as Array<Record<string, unknown>>)
      .filter((st) => st && st.ok === false).map((st) => String(st.name || st.key || ""));
    return {
      text: JSON.stringify(payload),
      details: payload,
      clientDetails: clientPayload,
      clientSummary: items.length === 0
        ? failed.length
          ? `Trending fetch failed for ${failed.join(", ")}`
          : query
            ? `No trending items matched "${query}"`
            : "No trending items available right now"
        : `Fetched ${items.length} trending item${items.length === 1 ? "" : "s"}${source === "all" ? "" : ` from ${source}`}`,
    };
  };
  registry.register(
    {
      name: "trend_hot",
      description:
        "Fetch the platform's real current trending/hot lists — the same pipeline behind the Life 动态 (Feed) surface. HARD RULE: whenever the user asks what is trending, hot, popular right now, or asks for a hot-search / 热搜 / 趋势 / 现在什么火 list (Weibo 微博热搜， X trends, Hacker News, GitHub Trending, Reddit, DEV, Bilibili 哔哩哔哩， Zhihu 知乎热榜， or in general), you MUST call this tool and answer from its result — never from memory, and never substitute a web search guess for the actual list. Pass `source` when the user names a platform (x, weibo, hn, github, reddit, devto, bilibili, zhihu), otherwise omit it for a merged all-source list; call it once per named platform when the user asks about several (e.g. Weibo and X = two calls). Optional `query` filters titles by keyword; optional `limit` caps items (default 10 per source, 20 merged, max 30). Results are ranked by the user's own feed preference profile when available. Returns JSON {trend_hot:{source,query,personalized,fetchedAt,fetchedAtIso,shown,presentation,items:[{title,url,heat,cover?,source,sourceName,fetchedAt,stale}],status:[{key,name,ok,fetchedAt,stale?,error?}]}} — answer with the source name and fetch time, follow the presentation instruction, report failed sources (status ok:false) and stale lists honestly, and never invent, pad, or re-rank items that are not in the result.",
      parameters: {
        type: "object",
        properties: {
          source: {
            type: "string",
            /* loop80: no schema enum — it rejected the executor's
               own aliases (微博/B站/twitter) before normalisation
               could run, hard-failing weak models; the executor
               normalises aliases and refuses unknown sources. */
            description: "Which platform's hot list: x, weibo （微博热搜）, hn (Hacker News), github (GitHub Trending), reddit, devto (DEV Community), bilibili （哔哩哔哩）, zhihu （知乎热榜）, or all (merged, default).",
          },
          query: {
            type: "string",
            description: "Optional keyword filter on titles (e.g. \"AI\"). Omit for the plain hot list.",
          },
          limit: {
            type: "integer",
            description: "Max items to return (1-30; default 10 for one source, 20 for all).",
          },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    executor,
  );
}
