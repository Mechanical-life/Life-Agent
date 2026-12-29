// 商店目录查询工具 shop_products（B1 商品组件卡，2026-11-20）：
// 托管形态下模型查平台真实商品目录的唯一通道——按关键词搜站点商店
// 内部目录面（回环＋共享密钥，与网关 sites 客户端同一契约），结构化
// 结果回模型；各面驱动从 run 事件流 TOOL_CALL_RESULT 的 details
// （clientDetails，剥离内部指引的商品数据）取 product id 现查现渲染
// 商品组件卡（呈现层不在本工具内；2026-11-23 前 TG 网关解析模型
// 正文 JSON 取数，现已改走 details、正文解析只作旧版回落）。
//
// 装配纪律（干净缺席）：本工具只在装配期配了目录面密钥时才注册
// （server-main 读 AF_SHOP_INTERNAL_SECRET／BW_SHOP_INTERNAL_SECRET，
// 见 registerShopProductsTool 的调用点）。自托管/BYOK 部署没有平台
// 目录面、密钥缺省 → 工具根本不进注册表，模型看不见、不会调用、
// 更不会把错误甩给用户。密钥只在进程内随配置传递，永不落盘/入日志。
//
// 数据纪律：商品名/价格/库存一律是目录面当场返回的原值，本工具不
// 改写、不补全、不缓存；目录无命中就如实回空集，模型据此明说没有
// （平台事实段同口径），绝不许凑数编造。
//
// 浏览模式（1.8.51，T-182 框架侧）：query 改可选——缺省/空 query＝
// 浏览模式，不带 q 调目录面、按目录面既有 page/pageSize 分页约定
// 逐页回全目录＋total。起因：此前 query 强制必填，模型想逛全店只
// 能乱填 "*" 之类占位符，站点旧式子串匹配把目录砍成 total 1、模型
// 误报「店里只有 1 个商品」（站点侧 T-182 已改纯符号查询回全目录，
// 框架侧在此补正经浏览模式）。带 query 的搜索语义与旧版一字不变。
//
// 范围提示（1.8.52）：浏览模式上线后生产实证模型仍只走关键词搜索、
// 并把命中数当目录总数陈述（93 件目录搜到 1 件即断言「只有这一个
// 商品」）。本批在结果里加 note 字段钉死 total 的模式语义（搜索＝
// 命中数、浏览＝目录总数），工具描述同步补目录规模问题的硬口径
// （见 SHOP_SEARCH_SCOPE_NOTE 处注释）。
import type { ToolRegistry } from "./registry.js";
import { cleanLineText as cleanShopText81 } from "../runtime/clean-line-text.js"; /* D134 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { encodeUriComponent } from "../runtime/encode-uri-component.js"; /* D212 */
import { ToolError, type ToolExecutor } from "./types.js";

export interface ShopCatalogConfig {
  /** 站点内部面基址（如 http://127.0.0.1:8899），与网关 BW_SITES_URL 同值。 */
  baseUrl: string;
  /** 商店内部面共享密钥（与站点 BOTSWORK_SHOP_INTERNAL_SECRET 同值）。 */
  secret: string;
  /** 测试注入点；缺省用全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 单次查询超时（毫秒），缺省 8000。 */
  timeoutMs?: number;
}

/** 单次回给模型的商品上限（TG 卡面单轮上限同为 5，两面同口径）。 */
export const SHOP_PRODUCTS_LIMIT = 5;

/**
 * 结果内显式呈现指令（网关批归层残余，2026-11-22）：网关已把商品卡
 * 收敛（群 3/私聊 5＋汇总收尾），但工具结果回给模型时的呈现约束网关
 * 无回注接口、只能框架侧在结果里写明。实证：结果里只有 total 数字
 * 时模型仍把 5 件逐件复述成一大段——必须有明文指令，不许只给数字。
 * 本工具拿不到场景形态（群/私聊），件数按私聊口径 5 截、total 如实
 * 标注，群里更严的 3 件封顶由网关呈现层在卡面侧执行。
 *
 * 按面分流（2026-11-23 回复呈现批）：本指令只对**真的渲卡的面**
 * 成立——网页托管面此前不渲卡，模型却照指令声称「卡片展示了其
 * 中 5 个」，是凭空声称不存在的展示（用户两次实测投诉）。故指引
 * 按运行面（ToolCallContext.surface）二选一：渲卡面用
 * SHOP_PRODUCTS_PRESENTATION（卡面口径）；其余一切面（含未报面）
 * 用 SHOP_PRODUCTS_PRESENTATION_TEXT（文字口径：正文里紧凑交代
 * 商品，不许声称有卡）。某个面只有在它的驱动确实按协议从
 * TOOL_CALL_RESULT.details 渲染了商品卡之后，才许进
 * CARD_RENDERING_SURFACES 名单——名单是呈现事实的登记处，不是
 * 愿望清单。
 */
export const SHOP_PRODUCTS_PRESENTATION =
  "The products in this result are shown to the user as product cards — the cards are the display. In your reply text, mention them only in one brief summary sentence; do not recite the products one by one, and do not repeat their names or prices item by item. Reply in the language the user is writing in.";

/**
 * 文字面呈现指令（2026-11-23）：本面不渲染商品卡，商品信息只能
 * 由回复正文承载——紧凑列出（名称＋价格，一件一行或一句带过），
 * 不许声称卡片/图册已展示；命中多于展示数时如实报总数并指去商店
 * 看全量。与卡面口径的共同点：仍是一份答复、一种语言（见事实段
 * 语言规则），不许先英文复述一遍再换语言重说。
 */
export const SHOP_PRODUCTS_PRESENTATION_TEXT =
  "This surface does not show product cards, so your reply text itself must carry the products: list the shown products compactly in the user's language (name + price, one short line each), state the total count honestly when more products matched than are listed, and point to the store for the full catalog. Never claim that cards or a gallery were shown. Keep it to this one answer — do not repeat it in a second language.";

/** 真渲卡的面名单（见上方分流注释）：TG 网关与网页对话（站点渲卡
 * 2026-11-23 上线、同批切换）从结构化载荷渲卡。 */
export const CARD_RENDERING_SURFACES: ReadonlySet<string> = new Set(["telegram", "web"]);

/**
 * 结果范围提示（1.8.52）：搜索结果被模型误当目录全量的实证修复——
 * 2026-12-02 生产真机：目录共 93 件，用户问商店，模型关键词搜到
 * 1 件后直接断言「商店目录目前只有这一个商品」，追问后仍重复。
 * 事件日志里 shop_products 的历史 query 全是关键词，模型从不走
 * 1.8.51 的无 query 浏览模式。光靠工具描述不够：结果本体里再钉
 * 一条机器可读＋模型可见的 note，明示本结果的 total 语义——搜索
 * 模式下 total 只是**命中数**、不是目录总数；目录总数只有浏览
 * 模式的 total 才是。note 与 presentation 同属写给模型的指引，
 * 只进模型面载荷（text/details），clientDetails 剥离不下发用户面。
 */
export const SHOP_SEARCH_SCOPE_NOTE =
  "Scope note: this is a KEYWORD SEARCH result, not the store's full catalog. The `total` in this result counts only the products matching this query — it is NOT the size of the whole catalog, and the matches are not everything the store sells. Never tell the user the store has only these products, or only this many products, based on a search result. To see or count the whole catalog, call shop_products again with NO query (browse mode): only a browse result's `total` is the catalog's true size.";

/** 浏览模式的范围提示：本结果就是全目录分页，total 即目录总数。 */
export const SHOP_BROWSE_SCOPE_NOTE =
  "Scope note: this IS the full store catalog, returned one page at a time — the `total` in this result is the catalog's true size. If `truncated` is true, more pages follow: call again with the next `page` before describing the whole range.";

/* loop81: shape helpers — model args and the catalog payload are
   both untrusted shapes. A query object used to search for
   "[object Object]", soldOut:"false" rendered as sold out, a
   20-item payload blew through the 5-card cap (the renderer trusts
   shown), total:NaN/-5/2.5 rode into the card tail and the model
   text, and a malformed items field read as "catalog empty". */
const shopCount81 = (v: unknown): number | null => {
  const n = typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

/** 按运行面选呈现指令：名单内的面走卡面口径，其余一律文字口径。 */
export function shopPresentationForSurface(surface: string | undefined): string {
  /* loop81: "WEB" / " web " used to fall to the text instruction
     while the web face was in fact rendering cards. */
  const s = typeof surface === "string" ? surface.trim().toLowerCase() : "";
  return CARD_RENDERING_SURFACES.has(s)
    ? SHOP_PRODUCTS_PRESENTATION
    : SHOP_PRODUCTS_PRESENTATION_TEXT;
}

export interface ShopProductHit {
  id: number;
  name: string;
  price: string;
  category: string;
  stock: number | null;
  soldOut: boolean;
  purchasable: boolean;
}

/** 目录面 productView → 工具结果形状（只取模型与卡面要用的字段）。 */
export function toShopProductHit(view: unknown): ShopProductHit | null {
  if (!view || typeof view !== "object" || Array.isArray(view)) return null;
  const v = view as Record<string, unknown>;
  const id = shopCount81(v.id);
  if (id === null || id <= 0) return null;
  /* loop81: a nameless / object-named row renders as a blank or
     "[object Object]" card with a live Buy button — drop it.
     Flags are true only when literally true ("false" is not sold
     out); stock is a finite non-negative count or unknown. */
  const name = cleanShopText81(v.name, 200);
  if (!name) return null;
  const price = typeof v.priceText === "number" && Number.isFinite(v.priceText)
    ? String(v.priceText) : cleanShopText81(v.priceText, 120);
  return {
    id,
    name,
    price,
    category: cleanShopText81(v.category, 120),
    stock: shopCount81(v.stock),
    soldOut: v.soldOut === true,
    purchasable: v.purchasable === true,
  };
}

/** 把 shop_products 注册进工具注册表（装配侧在配了目录面密钥时调用）。 */
export function registerShopProductsTool(registry: ToolRegistry, config: ShopCatalogConfig): void {
  const base = stripTrailingSlashes(String(config.baseUrl || "")) /* D191 */;
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? 8000;
  /* loop81: assembly errors fail loudly at registration, not as a
     per-call "catalog unavailable" that blames the catalog. */
  let baseOk = false;
  try { const u = new URL(base); baseOk = (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password; } catch { baseOk = false; }
  if (!baseOk) throw new Error("shop_products: baseUrl must be an http(s) URL without credentials");
  if (typeof config.secret !== "string" || !config.secret) throw new Error("shop_products: secret is required");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 120_000) throw new Error("shop_products: timeoutMs must be a positive number up to 120000");
  if (typeof fetchImpl !== "function") throw new Error("shop_products: fetchImpl must be a function");
  const executor: ToolExecutor = async (args, ctx) => {
    // 两种模式（1.8.51）：带 query＝搜索（语义与旧版一字不变，含
    // 缺省页时 URL 与旧版逐字一致）；缺省/空 query＝浏览模式，
    // 不带 q 调目录面、回全目录的一页。page 是目录面既有分页约定
    // （page/pageSize，1 起），搜索与浏览共用。
    /* loop81: explicit-but-wrong args refuse loudly; omitted keeps
       defaults. A pure-symbol query ("*", "%%") is the placeholder
       browse the description forbids — normalise it to a truthful
       browse instead of a search whose note lies about scope. */
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "shop_products needs an arguments object");
    }
    if (args.query !== undefined && args.query !== null && typeof args.query !== "string") {
      throw new ToolError("bad-args", "query must be a string keyword (omit it to browse the catalog)");
    }
    const rawQuery = cleanShopText81(args.query ?? "", 200);
    const browse = rawQuery.length === 0 || /^[^\p{L}\p{N}]+$/u.test(rawQuery);
    const query = browse ? "" : rawQuery;
    const pageArg81 = (v: unknown, label: string, max: number): number | null => {
      if (v === undefined || v === null || v === "") return null;
      const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
      if (!Number.isFinite(n) || n <= 0 || n > max) {
        throw new ToolError("bad-args", `${label} must be a positive number up to ${max}`);
      }
      return Math.floor(n);
    };
    const page = pageArg81(args.page, "page", 100_000) ?? 1;
    const limit = Math.min(SHOP_PRODUCTS_LIMIT, pageArg81(args.limit, "limit", 1000) ?? SHOP_PRODUCTS_LIMIT);
    const pagePart = page > 1 ? `&page=${page}` : "";
    const url = browse
      ? `${base}/internal/shop/catalog?lang=en&pageSize=${limit}${pagePart}`
      : `${base}/internal/shop/catalog?q=${encodeUriComponent(query)}&lang=en&pageSize=${limit}${pagePart}`;
    interface CatalogResponse { ok?: unknown; total?: unknown; items?: unknown }
    let data: CatalogResponse | null = null;
    try {
      const res = await fetchImpl(url, {
        headers: { "x-bw-internal-secret": config.secret },
        signal: abortSignalTimeout(timeoutMs),
        /* loop81: the internal secret header must never ride a
           redirect to another origin (fetch only strips
           Authorization cross-origin, not custom headers). The
           loopback catalog answers directly or not at all. */
        redirect: "error",
      });
      data = (await res.json().catch(() => null)) as CatalogResponse | null;
      if (!res.ok || !data || data.ok !== true || !Array.isArray(data.items)) throw new Error(`catalog http ${res.status}`);
    } catch {
      // 目录面不可达/未配对：模型面诚实失败，指示其如实告知用户，
      // 不许拿编造商品顶替（平台事实段硬规矩同向）。
      throw new ToolError(
        "shop-unavailable",
        "The store catalog is temporarily unavailable, so product lookup failed. Tell the user plainly that the store cannot be checked right now; do not invent products, prices or links.",
      );
    }
    /* loop81: dedupe by id and enforce the card cap here — the
       renderer trusts shown, so an over-long payload used to render
       every row. total is a sane count at least covering what was
       actually shown on this page. */
    const seen81 = new Set<number>();
    const products = (data.items as unknown[])
      .map(toShopProductHit)
      .filter((p): p is ShopProductHit => p !== null && !seen81.has(p.id) && (seen81.add(p.id), true))
      .slice(0, limit);
    const seenThrough81 = (page - 1) * limit + products.length;
    const total = Math.max(shopCount81(data.total) ?? seenThrough81, seenThrough81);
    // truncated＝本页之后是否还有货：第 1 页时与旧口径
    // （total > shown）逐字等价，翻页后按累计已展示数判。
    const truncated = (page - 1) * limit + products.length < total;
    const mode = browse ? "browse" : "search";
    const payload = {
      shop_products: {
        mode,
        query,
        page,
        total,
        shown: products.length,
        truncated,
        note: browse ? SHOP_BROWSE_SCOPE_NOTE : SHOP_SEARCH_SCOPE_NOTE,
        presentation: shopPresentationForSurface(ctx?.surface),
        products,
      },
    };
    // 结构分离（2026-11-23 回复呈现批）：给模型的正文（text）带
    // presentation 与 note 内部指引；给用户面下发的 clientDetails
    // 是同一份商品数据但**剥掉 presentation 与 note**——指引是写给模型的，永远
    // 不进用户可见字段。各面驱动一律从 clientDetails（协议事件
    // TOOL_CALL_RESULT.details）取数渲卡，不再解析模型正文。
    const clientPayload = {
      shop_products: {
        mode,
        query,
        page,
        total,
        shown: products.length,
        truncated,
        products,
      },
    };
    return {
      text: JSON.stringify(payload),
      details: payload,
      clientDetails: clientPayload,
      clientSummary: browse
        ? products.length === 0
          ? total === 0
            ? "The store catalog is empty"
            : `Browsed the store catalog page ${page}: no products on this page (${total} in total)`
          : `Browsing the store catalog: showing ${products.length} of ${total} product${total === 1 ? "" : "s"} (page ${page})`
        : products.length === 0
          ? `No products matched "${query}"`
          : total > products.length
            ? `Found ${total} product${total === 1 ? "" : "s"} for "${query}", showing ${products.length}`
            : `Found ${products.length} product${products.length === 1 ? "" : "s"} for "${query}"`,
    };
  };
  registry.register(
    {
      name: "shop_products",
      description:
        "Search or browse the Bot Work store's real product catalog. Two modes: (1) Search — pass `query` (a keyword from the user's request: brand, product name or category word) to find specific products. (2) Browse — omit `query` (or pass it empty) when the user just wants to look around the store (\"what do you sell?\", \"show me the store\"): you get one page of the whole catalog plus its `total`, and while the result says truncated you can fetch the next chunk with `page` (2, 3, …). Never fake a browse by searching for a placeholder like \"*\" — just leave the query out. HARD RULE for catalog-size questions: when the user asks how many products the store has, asks to see all products / the whole store, or asks whether that is everything (\"is that all?\"), you MUST call this tool with NO query (browse mode) — only a browse result's `total` is the catalog's size. A search result's `total` is only the number of matches for that one keyword: NEVER present a search match count as the size of the catalog, and never tell the user the store carries only the products a search happened to match. Use this whenever the user asks about products, prices or buying something: it is the only source of product truth — never invent products, prices, stock or links. Returns JSON {shop_products:{mode,query,page,total,shown,truncated,note,presentation,products:[{id,name,price,category,stock,soldOut,purchasable}]}} — the result's `note` field states the scope of that result (search match vs full catalog); obey it. How the products reach the user depends on the surface: on card-rendering surfaces (Telegram) they are also shown as product cards automatically; on other surfaces your reply text is the only display. Either way, the result's presentation instruction tells you exactly how to word your reply on this surface — follow it, and never claim a display (cards, gallery) that the presentation instruction does not confirm. An empty products list in search mode means the catalog has no such product — say so plainly; in browse mode it means that catalog page is empty (you paged past the end, or the store is empty).",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Optional. Product keyword from the user's request (brand, product name or category word, e.g. \"Gemini\"). Omit or leave empty to browse the whole catalog instead of searching.",
          },
          limit: {
            type: "integer",
            description: "Max products to return (1-5, default 5).",
          },
          page: {
            type: "integer",
            description: "Catalog page to return, 1-based (default 1). Browse mode pages through the whole catalog with this; search results can be paged the same way.",
          },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    executor,
  );
}
