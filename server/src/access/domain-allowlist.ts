// 出网域名白名单（T-84 批二十四，R-8；收批七 U-10.4 登记项）：
// 批七登记时 access 层没有任何运行时 allowlist——供应商地址靠
// vendors 注册表固定，但实例改写（自托管/中转端点）与任何经传
// 输层出网的 URL 都无域名校验。本模块补上：生产传输在真正发
// 请求前先过白名单，不在名单内的域名一律拒绝（fail-closed），
// 且拒绝不许走可重试分类（换一条链重试同一个坏域名没有意义）。
//
// 白名单来源（三路，装配侧组装）：
//  1. 注册表固定面：全部适配器的 officialBaseUrl 主机（批十九
//     目录口径的官方端点；officialBaseUrl 字段注释本就写明
//     「允许清单校验」用途）。
//  2. 运营者显式配置面：ProviderConfigService 里实例的 baseUrl
//     改写——运营者在设置面亲手填的端点即其本人的放行声明，
//     经动态提供面实时读取（改配置不重启即生效/失效）。
//  3. env 追加面：AF_ACCESS_ALLOWED_HOSTS（逗号分隔）——运营者
//     为尚未落实例配置的中转/自托管端点预留的显式放行。
// 三路之外无第四路：模型/工具/插件的任何输入都不许把域名带进
// 白名单——白名单只能由注册表与运营者配置两个面增长。
//
// 匹配语义：条目可带端口（host:port，只匹配该端口）或不带端口
// （裸 host，匹配该主机任意端口）。回环地址在注册表里本就带
// 端口（Ollama 回环端点，见 endpoints.ts OLLAMA_BASE_URL），按带端口条目精确匹配。
//
// 第四面（2026-11-18 终局批政策定版，不是名单来源）：run 级凭据
// 端点定向放行。托管 cred run 的端点（openai-compatible 凭据的
// baseUrl，如 Fable/Mwapi 类中转）不在静态名单内是常态——政策
// 不是把中转域名预先列进名单，而是：网关在 cred 尝试期间经
// AsyncLocalStorage 向守卫声明「本 run 凭据指向的端点」，守卫在
// 名单之外只多认这一个精确主机。两道恒定约束：①该放行对非公网
// 主机（私网/回环/链路本地等，见 isPrivateNetworkHost）恒不
// 生效——凭据把端点指向内网也不许出网，防 SSRF 打内网与云元
// 数据；②作用域只活在本次尝试的异步上下文里，不落任何持久
// 状态、名单本身不因此增长。env 钥路径不设作用域、维持三路
// 名单逐字不变（静态名单里的回环条目如 ollama 槽是运营者装配
// 面，与 cred 放行是两条路，不受约束①影响）。
//
// 钉扎路由（loopfix12fw，收 loopfix11 残留）：约束①原先只判字面
// 主机，域名解析结果不在本层——保存时 sites 侧 pinned 验证过的
// 主机名，run 时裸 fetch 二次解析可被 DNS rebinding 带去私网、
// 307 亦可跟随去回环。故 cred 作用域放行的请求不再走内层裸
// fetch 传输，改走钉扎传输（http.ts createPinnedCredTransport：
// 解析一次、全答案公网、只拨已验证地址、307/308 逐跳重验重钉
// ＋跨源剥凭据头）。白名单面（官方/运营者，含回环槽）仍走内层
// 传输逐字不变——那是运营者亲手声明的端点，与用户凭据端点是
// 两个威胁面。
import { AsyncLocalStorage } from "node:async_hooks";
import { isIP } from "node:net";
import { AccessError, type HttpTransport, type VendorAdapter } from "./types.js";
import { pinnedCredTransport, safeHost } from "./http.js";
import { isPrivateIp } from "./ssrf-pin.js";
import { normalizeEgressHost } from "../kernel/egress.js";

/** 从 URL/裸主机串里抽规范化条目（小写 host 或 host:port）；抽不出回 null。 */
export function allowlistEntryOf(raw: string): string | null {
  const text = String(raw || "").trim().toLowerCase();
  if (!text) return null;
  // 通配条目（loop91）：*.example.com 旧口径静默存成永不命中的条目，
  // 运营者以为已放行实则全拒且无计数。通配语义是政策决策不擅自扩，
  // 明确回 null 走 ignoredStaticCount 留痕。
  if (text.includes("*")) return null;
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    let host = url.hostname;
    if (!host) return null;
    if (host.endsWith(".")) host = host.slice(0, -1); // FQDN 尾点同名（loop91）
    if (!host) return null;
    // 显式端口（loop91）：URL 规范化会吞默认端口（https:443/http:80），
    // 旧口径把「只放 443」悄悄放宽成任意端口。从 authority 原文取
    // 显式端口保住运营者声明的精确口径。
    const authority = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0]!;
    const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
    const explicit = hostPort.startsWith("[")
      ? /^\[[^\]]*\]:(\d+)$/.exec(hostPort)?.[1]
      : /:(\d+)$/.exec(hostPort)?.[1];
    const port = explicit !== undefined ? String(Number(explicit)) : url.port;
    if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
    return port ? `${host}:${port}` : host;
  } catch {
    return null;
  }
}

/** URL 的有效端口（显式或协议默认，loop91 与显式端口条目同口径比）。 */
function effectivePort(parsed: URL): string {
  return parsed.port || (parsed.protocol === "https:" ? "443" : "80");
}

/** 条目集是否命中该 URL（裸 host 任意端口 / host:port 精确有效端口）。 */
function entriesAllow(entries: ReadonlySet<string>, parsed: URL): boolean {
  let host = parsed.hostname.toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host) return false;
  return entries.has(host) || entries.has(`${host}:${effectivePort(parsed)}`);
}

export interface DomainAllowlistOptions {
  /** 静态条目（URL 或主机串，内部规范化；抽不出的忽略并计数）。 */
  staticEntries?: Iterable<string>;
  /** 动态条目提供面：每次校验现读（运营者实例配置的实时视图）。 */
  dynamicEntries?: () => Iterable<string>;
}

export class DomainAllowlist {
  private readonly staticEntries = new Set<string>();
  private readonly dynamicEntries: DomainAllowlistOptions["dynamicEntries"];
  /** 静态面里形状不合被忽略的条目数（装配日志可查，不静默）。 */
  readonly ignoredStaticCount: number;

  constructor(options: DomainAllowlistOptions = {}) {
    let ignored = 0;
    // 字符串误传（loop91）：按单条目处理，不许逐字拆成单字条目。
    const statics =
      typeof options.staticEntries === "string"
        ? [options.staticEntries]
        : options.staticEntries ?? [];
    for (const raw of statics) {
      const entry = allowlistEntryOf(raw);
      if (entry) this.staticEntries.add(entry);
      else ignored += 1;
    }
    this.ignoredStaticCount = ignored;
    this.dynamicEntries = options.dynamicEntries;
  }

  /** 当前全部条目（静态∪动态，规范化去重，排序稳定——日志/测试用）。 */
  entries(): string[] {
    const all = new Set(this.staticEntries);
    const dynamic = this.dynamicEntries?.() ?? [];
    for (const raw of typeof dynamic === "string" ? [dynamic] : dynamic) {
      const entry = allowlistEntryOf(raw);
      if (entry) all.add(entry);
    }
    return [...all].sort();
  }

  /** 该 URL 是否允许出网：解析失败/非 http(s)/不在名单一律 false。 */
  allows(url: string): boolean {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (!parsed.hostname) return false;
    // 动态面抛错（loop91）：fail-closed 回 false 走守卫的 AccessError
    // 拒绝面，不许裸抛穿传输层。
    let entries: Set<string>;
    try {
      entries = new Set(this.entries());
    } catch {
      return false;
    }
    return entriesAllow(entries, parsed);
  }
}

/** 注册表固定面：全部适配器官方端点的主机条目。 */
export function registryAllowlistEntries(
  adapters: ReadonlyMap<string, VendorAdapter>,
): string[] {
  const out: string[] = [];
  for (const adapter of adapters.values()) {
    const entry = allowlistEntryOf(adapter.officialBaseUrl);
    if (entry && !out.includes(entry)) out.push(entry);
  }
  return out;
}

/**
 * 主机是否为非公网地址（私网/回环/链路本地/共享地址空间/未指定）
 * 或 localhost 名。入参应为 URL 解析后的 hostname（WHATWG 规范化
 * 形态：IPv6 已压缩、怪异 IPv4 记法已归一为点分十进制）；抽不出
 * 主机按非公网处理（fail-closed）。普通域名返回 false——本函数只
 * 判字面地址；域名解析结果由钉扎传输在拨号前校验（ssrf-pin，
 * loopfix12fw），两层合起来才是完整的 SSRF 硬线。
 */
export function isPrivateNetworkHost(rawHost: string): boolean {
  let host = String(rawHost || "").trim().toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const kind = isIP(host);
  // 字面量走强口径（ssrf-pin.isPrivateIp，与 sites 同源：文档/基准/
  // 多播/NAT64/6to4/Teredo/映射十六进制形态一并拦）。
  if (kind === 4 || kind === 6) return isPrivateIp(host);
  // 怪异 IPv4 记法（loop91）：127.1 / 0x7f000001 / 0177.0.0.1 /
  // 2130706433 经 WHATWG URL 规范化后是点分十进制——直传本函数的
  // 调用方（push 面）不经 URL 时旧口径判公网。数字形主机先规范化再判。
  if (/^[0-9a-fx.]+$/i.test(host)) {
    try {
      const normalized = new URL(`http://${host}`).hostname;
      if (isIP(normalized) === 4) return isPrivateIp(normalized);
    } catch {
      return true; // 数字形却解析不了：fail-closed。
    }
  }
  return false;
}

// —— run 级凭据端点作用域（见文件头第四面）——网关在 cred 尝试
// 期间声明、守卫在同异步上下文内读取；作用域外恒为空。
const credEndpointScope = new AsyncLocalStorage<ReadonlySet<string>>();

/** 在 fn 的异步上下文内声明本 run 凭据指向的端点（URL/主机串，内部规范化；抽不出的忽略）。 */
export function runWithCredEndpoints<T>(endpoints: Iterable<string>, fn: () => T): T {
  const set = new Set<string>();
  for (const raw of endpoints) {
    const entry = allowlistEntryOf(raw);
    if (entry) set.add(entry);
  }
  return credEndpointScope.run(set, fn);
}

/** 当前异步上下文声明的凭据端点条目（无作用域时 undefined）——测试/诊断用。 */
export function currentCredEndpointEntries(): ReadonlySet<string> | undefined {
  return credEndpointScope.getStore();
}

/**
 * 作用域放行判定：URL 命中当前作用域声明的精确主机（匹配语义与
 * 名单一致：带端口条目精确匹配、裸主机任意端口），且主机为公网
 * （isPrivateNetworkHost 为真恒不放行——这是 SSRF 恒拦线）。
 */
export function credEndpointAllows(url: string): boolean {
  const entries = credEndpointScope.getStore();
  if (!entries || entries.size === 0) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  if (!host) return false;
  if (isPrivateNetworkHost(host)) return false;
  return entriesAllow(entries, parsed);
}

/**
 * 传输守卫：包住一只 HttpTransport，出网前先过白名单。拒绝抛
 * AccessError（code=domain-not-allowlisted、retryable=false）——
 * 网关的 failover 不会对同一坏域名换链重试，错误面直接可见。
 * onDenied 是装配侧的留痕面（事件/日志），抛错不影响拒绝本身。
 */
export function guardTransport(
  transport: HttpTransport,
  allowlist: DomainAllowlist,
  options: {
    onDenied?: (url: string) => void;
    allowCredEndpoints?: boolean;
    /**
     * cred 作用域放行请求的专用传输（loopfix12fw 钉扎路由）：缺省
     * pinnedCredTransport（解析一次＋只拨已验证公网地址）。测试可
     * 注入记录型传输断言路由；生产装配不传、恒钉扎——不许以注入
     * 面把用户凭据端点切回裸 fetch。
     */
    credTransport?: HttpTransport;
    /**
     * 出网足迹钩子（W2-26）：每次尝试在闸点发一条记录（只含规范化
     * host 与结果，永不含 path/query）。与 onDenied 同纪律：钩子抛
     * 错绝不改变放行/拒绝语义。账出自闸本体——不存在「闸放行了
     * 账没记」的双源分叉。
     */
    onEgress?: (info: {
      host: string;
      outcome: "allowed" | "denied";
      via: "allowlist" | "cred-scope";
    }) => void;
  } = {},
): HttpTransport {
  const noteEgress = (
    url: string,
    outcome: "allowed" | "denied",
    via: "allowlist" | "cred-scope",
  ): void => {
    if (!options.onEgress) return;
    try {
      options.onEgress({ host: normalizeEgressHost(url), outcome, via });
    } catch {
      // 足迹面抛错不许反噬闸语义：放行照走、拒绝照抛。
    }
  };
  const check = (url: string): "allowlist" | "cred-scope" => {
    if (allowlist.allows(url)) {
      noteEgress(url, "allowed", "allowlist");
      return "allowlist";
    }
    // 凭据端点定向放行（显式开启时）：名单之外只认当前异步上下文
    // 里声明的本 run 凭据端点，且非公网主机恒不放行（见文件头）。
    if (options.allowCredEndpoints && credEndpointAllows(url)) {
      noteEgress(url, "allowed", "cred-scope");
      return "cred-scope";
    }
    try {
      options.onDenied?.(url);
    } catch {
      // 留痕面抛错不许把拒绝变成放行：照样抛白名单错误。
    }
    noteEgress(url, "denied", "allowlist");
    throw new AccessError(
      "domain-not-allowlisted",
      `POST ${safeHost(url)}: target host is not on the access domain allowlist`,
      { retryable: false },
    );
  };
  return {
    // async 形态与 fetchTransport 的契约一致：拒绝走 rejected
    // promise，永不 sync throw（调用方按 Promise 语义接错）。
    postJson: async (url, init) => {
      // cred 作用域面走钉扎传输（DNS rebinding/重定向 SSRF 封口，
      // 见文件头）；白名单面走内层传输逐字不变。
      const via = check(url);
      return via === "cred-scope"
        ? (options.credTransport ?? pinnedCredTransport).postJson(url, init)
        : transport.postJson(url, init);
    },
    postLines: async function* (url, init) {
      const via = check(url);
      yield* via === "cred-scope"
        ? (options.credTransport ?? pinnedCredTransport).postLines(url, init)
        : transport.postLines(url, init);
    },
  };
}
