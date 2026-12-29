// OpenRouter 专属请求成形面（批二十 MF-12，核销正本采纳）：与
// Anthropic 专轨同级处理——字段全表在此登记、校验与成形只此一处
// （buildWireBody 的 openrouter 分支调用本文件），不许散落到调用方
// 用 extraBody 拼凑（extraBody 是无校验的逃生口，不作数）。
// 字段表与语义（2026-11-13 施工当日回官方页逐字段复核）：
//   openrouter.ai/docs/guides/routing/provider-selection
//   openrouter.ai/docs/guides/features/service-tiers
//   openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion
//
// provider 对象全表（官方序）：
//   order                    string[]  按序试的供应商 slug 列表
//   allow_fallbacks          boolean   主供应商不可用时是否许备选（缺省 true）
//   require_parameters       boolean   只用支持本请求全部参数的供应商
//   data_collection          "allow"|"deny"  是否许会留存数据的供应商
//   zdr                      boolean   只走零数据留存端点
//   enforce_distillable_text boolean   只走允许文本蒸馏的模型
//   only                     string[]  供应商白名单（slug）
//   ignore                   string[]  供应商黑名单（slug）
//   quantizations            string[]  量化档过滤（如 int4/int8/fp8/bf16）
//   sort                     string|{by,partition}  price|throughput|latency；
//                              partition=model（缺省，分组内排序）|none（跨模型全局排序）
//   preferred_min_throughput number|{p50,p75,p90,p99}  偏好最低吞吐（tok/s），
//                              是偏好不是硬门：不达标者降序到队尾而非剔除
//   preferred_max_latency    number|{p50,p75,p90,p99}  偏好最高延迟（秒），同上
//   max_price                {prompt,completion,request,image}  每维最高价
//                              （prompt/completion 为 $/百万 token）
// 互斥纪律（官方语义＋核销裁定）：缺省路由（按价格加权负载均衡）在
// 设了 sort、order、:nitro、:floor 任一时即被旁路——四者都是「我来
// 定顺序」的表态，叠加即许愿打架。本框架成形层把 sort 与 order
// 同时出现判为配置错误响亮抛错；变体后缀与 sort 的关系是超集语义
// （:nitro ⊃ sort=throughput、:floor ⊃ sort=price，还额外放行对应
// service tier 端点），故变体与 sort/order 同配同样抛错。
//
// service_tier（顶层 body 参数，非 provider 对象成员）：官方 API
// 参考枚举 auto|default|fast|flex|priority|scale|ultrafast；fast 是
// priority 的别名、ultrafast 优先 ultrafast 端点并回落 priority/
// default。本层原样透传不改写拼写（上游对三拼写等价处理）。
//
// 模型变体后缀 :nitro / :floor 是 slug 的一部分、不是独立模型条目
// （官方：routing variant，元数据取基模型）。已带冒号后缀的 slug
// （如 :free）再叠变体不在官方文档口径内——响亮抛错，不猜。

import { AccessError } from "./types.js";

export type OpenRouterSortBy = "price" | "throughput" | "latency";

export interface OpenRouterSortObject {
  by: OpenRouterSortBy;
  /** model＝按模型分组内排序（官方缺省）；none＝跨模型全局排序。 */
  partition?: "model" | "none";
}

export type OpenRouterSort = OpenRouterSortBy | OpenRouterSortObject;

/** 分位数门槛：键只许 p50/p75/p90/p99（官方滚动 5 分钟窗统计）。 */
export interface OpenRouterPercentileCutoffs {
  p50?: number;
  p75?: number;
  p90?: number;
  p99?: number;
}

/** 性能偏好门槛：单值＝作用于 p50；对象＝多分位同时满足才进偏好组。 */
export type OpenRouterThreshold = number | OpenRouterPercentileCutoffs;

export interface OpenRouterMaxPrice {
  /** $/百万 prompt token 上限。 */
  prompt?: number;
  /** $/百万 completion token 上限。 */
  completion?: number;
  /** 单请求价格上限（按请求计价的供应商）。 */
  request?: number;
  /** 单图价格上限。 */
  image?: number;
}

/** OpenRouter provider 路由选项（框架侧驼峰形；成形时转官方蛇形）。 */
export interface OpenRouterRoutingOptions {
  order?: string[];
  allowFallbacks?: boolean;
  requireParameters?: boolean;
  dataCollection?: "allow" | "deny";
  zdr?: boolean;
  enforceDistillableText?: boolean;
  only?: string[];
  ignore?: string[];
  quantizations?: string[];
  sort?: OpenRouterSort;
  preferredMinThroughput?: OpenRouterThreshold;
  preferredMaxLatency?: OpenRouterThreshold;
  maxPrice?: OpenRouterMaxPrice;
}

export type OpenRouterServiceTier =
  | "auto"
  | "default"
  | "fast"
  | "flex"
  | "priority"
  | "scale"
  | "ultrafast";

export type OpenRouterModelVariant = "nitro" | "floor";

const SORT_BY: ReadonlySet<string> = new Set(["price", "throughput", "latency"]);
const PERCENTILE_KEYS: ReadonlySet<string> = new Set(["p50", "p75", "p90", "p99"]);

function routingError(detail: string): AccessError {
  return new AccessError("openrouter-routing-invalid", `openrouter routing: ${detail}`, {
    retryable: false,
  });
}

function checkSlugList(field: string, list: string[] | undefined): void {
  if (list === undefined) return;
  if (!Array.isArray(list) || list.length === 0) {
    throw routingError(`"${field}" must be a non-empty array when present`);
  }
  for (const slug of list) {
    if (typeof slug !== "string" || !slug.trim()) {
      throw routingError(`"${field}" entries must be non-empty provider slugs`);
    }
  }
}

function checkThreshold(field: string, value: OpenRouterThreshold | undefined): void {
  if (value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      throw routingError(`"${field}" must be a positive finite number`);
    }
    return;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw routingError(`"${field}" must be a number or a percentile object`);
  }
  const keys = Object.keys(value);
  if (keys.length === 0) throw routingError(`"${field}" percentile object must set at least one cutoff`);
  for (const key of keys) {
    if (!PERCENTILE_KEYS.has(key)) {
      throw routingError(`"${field}" percentile key "${key}" is not one of p50/p75/p90/p99`);
    }
    const cutoff = (value as Record<string, unknown>)[key];
    if (typeof cutoff !== "number" || !Number.isFinite(cutoff) || cutoff <= 0) {
      throw routingError(`"${field}.${key}" must be a positive finite number`);
    }
  }
}

/**
 * 路由选项校验（纯函数，配置错误响亮抛 AccessError、不出网）：
 * sort/order 互斥、only∩ignore 不许相交、名单非空、分位数键与值
 * 合法、max_price 至少一维且非负。
 */
export function validateOpenRouterRouting(options: OpenRouterRoutingOptions): void {
  if (options.sort !== undefined && options.order !== undefined) {
    throw routingError(
      `"sort" and "order" are mutually exclusive (both bypass default routing; stacking them is wish-conflict)`,
    );
  }
  checkSlugList("order", options.order);
  checkSlugList("only", options.only);
  checkSlugList("ignore", options.ignore);
  checkSlugList("quantizations", options.quantizations);
  if (options.only && options.ignore) {
    const ignored = new Set(options.ignore);
    const clash = options.only.find((slug) => ignored.has(slug));
    if (clash !== undefined) {
      throw routingError(`provider "${clash}" appears in both "only" and "ignore"`);
    }
  }
  if (options.dataCollection !== undefined && options.dataCollection !== "allow" && options.dataCollection !== "deny") {
    throw routingError(`"dataCollection" must be "allow" or "deny"`);
  }
  if (options.sort !== undefined) {
    if (typeof options.sort === "string") {
      if (!SORT_BY.has(options.sort)) throw routingError(`"sort" must be price|throughput|latency`);
    } else if (typeof options.sort === "object" && options.sort !== null) {
      if (!SORT_BY.has(options.sort.by)) throw routingError(`"sort.by" must be price|throughput|latency`);
      if (
        options.sort.partition !== undefined &&
        options.sort.partition !== "model" &&
        options.sort.partition !== "none"
      ) {
        throw routingError(`"sort.partition" must be "model" or "none"`);
      }
    } else {
      throw routingError(`"sort" must be a string or an object`);
    }
  }
  checkThreshold("preferredMinThroughput", options.preferredMinThroughput);
  checkThreshold("preferredMaxLatency", options.preferredMaxLatency);
  if (options.maxPrice !== undefined) {
    const dims = ["prompt", "completion", "request", "image"] as const;
    let set = 0;
    for (const dim of dims) {
      const value = options.maxPrice[dim];
      if (value === undefined) continue;
      set++;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw routingError(`"maxPrice.${dim}" must be a non-negative finite number`);
      }
    }
    if (set === 0) throw routingError(`"maxPrice" must set at least one of prompt/completion/request/image`);
  }
}

/**
 * 路由选项 → 线上 provider 对象（纯函数）：只下发已表态的字段，
 * 未表态不下发（官方缺省即我方缺省，不编造愿望）。无任何字段时
 * 返回 undefined（body 里不出现 provider 键）。
 */
export function buildOpenRouterProviderField(
  options: OpenRouterRoutingOptions | undefined,
): Record<string, unknown> | undefined {
  if (!options) return undefined;
  validateOpenRouterRouting(options);
  const provider: Record<string, unknown> = {};
  if (options.order !== undefined) provider.order = [...options.order];
  if (options.allowFallbacks !== undefined) provider.allow_fallbacks = options.allowFallbacks;
  if (options.requireParameters !== undefined) provider.require_parameters = options.requireParameters;
  if (options.dataCollection !== undefined) provider.data_collection = options.dataCollection;
  if (options.zdr !== undefined) provider.zdr = options.zdr;
  if (options.enforceDistillableText !== undefined) {
    provider.enforce_distillable_text = options.enforceDistillableText;
  }
  if (options.only !== undefined) provider.only = [...options.only];
  if (options.ignore !== undefined) provider.ignore = [...options.ignore];
  if (options.quantizations !== undefined) provider.quantizations = [...options.quantizations];
  if (options.sort !== undefined) {
    provider.sort =
      typeof options.sort === "string"
        ? options.sort
        : {
            by: options.sort.by,
            ...(options.sort.partition !== undefined ? { partition: options.sort.partition } : {}),
          };
  }
  if (options.preferredMinThroughput !== undefined) {
    provider.preferred_min_throughput =
      typeof options.preferredMinThroughput === "number"
        ? options.preferredMinThroughput
        : { ...options.preferredMinThroughput };
  }
  if (options.preferredMaxLatency !== undefined) {
    provider.preferred_max_latency =
      typeof options.preferredMaxLatency === "number"
        ? options.preferredMaxLatency
        : { ...options.preferredMaxLatency };
  }
  if (options.maxPrice !== undefined) provider.max_price = { ...options.maxPrice };
  return Object.keys(provider).length > 0 ? provider : undefined;
}

/**
 * 模型变体后缀成形（纯函数）：给基 slug 拼 :nitro/:floor。
 * 已带同变体＝原样；已带异变体或任何冒号后缀（如 :free）＝抛错
 * （叠加语义官方未定，不猜）。variant 未给时原样返回。
 */
export function applyOpenRouterModelVariant(
  model: string,
  variant: OpenRouterModelVariant | undefined,
): string {
  if (variant === undefined) return model;
  const tail = model.slice(model.lastIndexOf("/") + 1);
  if (tail.includes(":")) {
    if (tail.endsWith(`:${variant}`)) return model;
    throw routingError(
      `model "${model}" already carries a slug suffix; variant ":${variant}" cannot be stacked`,
    );
  }
  return `${model}:${variant}`;
}
