// 外部 agent 注册表（A2A 出站协作批，框架 1.8.20）：让本方
// agent 能把活委派给 Bot Work 之外的 A2A agent——注册表是这条
// 出站链的目录真源（设计补遗 §二的注册表形状在框架侧的落点：
// 站点侧注册表是内部 agent 的读模型，本表是运营者显式登记的
// 外部 agent 名册，两者同名不同物、不混）。
//
// 安全纪律（逐条钉死，不许绕）：
// - 卡片拉取走 SSRF 纪律：只许 https 公网目标、无带内凭据、
//   私网/本机字面量拒（checkAuxFetchUrl 同一关）；重定向逐跳
//   复验（只跟 GET）、超时与体积有硬上限。卡里声明的 RPC 地址
//   同样必须过同一关——卡是不可信数据，它指哪儿不能直信。
// - 凭据只存引用（authRef＝保险库条目名），取值经装配注入的
//   credentialFor 在构造执行器时内存中完成；凭据值不进本表、
//   不进日志、不进事件、不进任务消息。无凭据配置＝无令牌调用，
//   对方回 401 即如实失败。
// - 登记行为本身是运营者的信任行为（与登记 MCP 服务器同级）：
//   卡面陈述（名字/技能）一律按不可信数据对待——descriptor 只
//   供选人与呈现，远端回的文本产物经 client 层 wrapUntrusted
//   包裹后才回注（client.ts 既有纪律）。
// - 对方任务处于 AUTH_REQUIRED 时，本方只等：审批发生在对方
//   所有者自己的审批面，本方不代批、不回传任何凭据解锁（与
//   入站面的带内凭据拒绝规则互为镜像）。

import { createHash, randomBytes } from "node:crypto";
import { checkAuxFetchUrl } from "../tools/aux-fetch.js";
import type { AgentCapabilityDescriptor, DispatchTaskExecutor } from "../kernel/loop/types.js";
import type { DelegationTargetInfo } from "../kernel/team-dispatch.js";
import { RemoteA2aExecutor } from "./client.js";
import { canonicalizeJson } from "./jcs.js";

/* ================= 记录形状 ================= */

/** 缓存的卡面摘要（刷新时从卡面文档抽取；卡面正文不整存）。 */
export interface CachedAgentCard {
  name: string;
  description?: string;
  version?: string;
  /** 派活地址（卡面 supportedInterfaces 首选；缺省按卡面地址派生）。已过 SSRF 关。 */
  rpcUrl: string;
  skills: { id: string; name: string; description?: string }[];
}

export interface ExternalAgentRecord {
  /** 不可猜引用：ext_＋128 位随机。委派目标寻址唯一键。 */
  ref: string;
  /**
   * 归属主体（注册表接线批）：经站点网关登记的条目钉登记账号的
   * 框架 actor 形（"bw:<站点uid>"，与 hosted-ticket 的映射同源）；
   * 本地装配身份直接登记的条目无此字段（运营者条目）。归属决定
   * 管理面作用域与委派可见性——见 visibleToDelegatingUser。
   */
  ownerId?: string;
  /** 运营者给的名字（呈现用；卡面名在 cachedCard.name，两者可不同）。 */
  name: string;
  /** 卡面文档地址（拉取入口）。 */
  cardUrl: string;
  /** 凭据引用（保险库条目名）；只存引用，永不存值。 */
  authRef?: string;
  enabled: boolean;
  cachedCard?: CachedAgentCard;
  cardFetchedAt?: number;
  /** 卡面文档的 SHA-256（JCS 规范形）——变更侦测与审计锚。 */
  cardDigest?: string;
  /** 最近一次刷新失败的人话原因（刷新成功即清）。 */
  cardError?: string;
  createdAt: number;
  updatedAt: number;
}

/** 持久面缝（protocol.store 实现；测试可给内存实现）。 */
export interface ExternalAgentStore {
  putExternalAgent(record: ExternalAgentRecord): void;
  getExternalAgent(ref: string): ExternalAgentRecord | undefined;
  listExternalAgents(): ExternalAgentRecord[];
  deleteExternalAgent(ref: string): boolean;
}

export class ExternalAgentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ExternalAgentError";
    this.code = code;
  }
}

/**
 * 托管租户 actor 的 userId 前缀（定义侧在 protocol/hosted-ticket.ts
 * 的 HOSTED_USER_PREFIX；本文件不反向依赖 protocol 层，常量在此
 * 镜像并注明同源——两处若改必须同改）。
 */
const HOSTED_USER_PREFIX = "bw:";

/**
 * 委派可见性闸（注册表接线批）：条目有归属时，只有归属本人的委派
 * 可达；运营者条目（无归属）只对非托管身份开放——本地装配形态
 * （userId 缺省或非 "bw:" 前缀）照旧全量可用（1.8.20 行为不变），
 * 托管租户（"bw:<uid>"）永远够不到别人的条目，也够不到运营者
 * 条目。管理面作用域是同一条规则的另一面（路由层按 owner 头判）。
 */
export function externalAgentVisibleToUser(
  record: ExternalAgentRecord,
  userId: string | undefined,
): boolean {
  if (record.ownerId) return userId === record.ownerId;
  return !(typeof userId === "string" && userId.startsWith(HOSTED_USER_PREFIX));
}

/** 注册表变更审计回调（装配侧入事件账；只带 ref/动作/摘要哈希）。 */
export interface ExternalAgentChange {
  action: "created" | "updated" | "deleted" | "refreshed";
  ref: string;
  name?: string;
  cardDigest?: string;
  refreshOk?: boolean;
}

export interface ExternalAgentRegistryOptions {
  store: ExternalAgentStore;
  /**
   * 出网传输：缺省＝带 SSRF 纪律的 guarded fetch（本文件
   * createGuardedA2aFetch）。测试注入假传输回放剧本——注入点
   * 本身即纪律边界：生产装配不许传裸 fetch。
   */
  fetchImpl?: typeof fetch;
  /** 凭据解析（装配接保险库）：authRef → Bearer 令牌本体。 */
  credentialFor?: (authRef: string) => string | undefined;
  now?: () => number;
  onChange?: (info: ExternalAgentChange) => void;
}

/* ================= SSRF 纪律传输 ================= */

export interface GuardedA2aFetchOptions {
  /** 单请求总超时（毫秒）：缺省 15s，硬顶 300s——不许无超时出网。 */
  timeoutMs?: number;
  /** 响应体积上限（字节）：缺省 2MB，硬顶 8MB。 */
  maxBytes?: number;
  /** GET 重定向跟随上限：缺省 3；非 GET 不跟随（原样回 3xx 给调用方响亮失败）。 */
  maxRedirects?: number;
  /** 底层传输（测试缝）：缺省全局 fetch。 */
  fetchImpl?: typeof fetch;
}

/**
 * 超时裁定（纯函数，T-215）：缺省 15s 是卡面拉取的尺；JSON-RPC
 * 通道另有长尺——不少真实 A2A 服务器（含官方 SDK 的非流式
 * SendMessage）会阻塞到任务终局才回响应，15s/60s 都会把「对方
 * 正在干活」误杀成「连不上」。硬顶 300s 覆盖委派同步窗
 * （240s）＋余量；再长的阻塞式提交如实失败，不许无限等。
 */
export function guardedTimeoutMs(requested?: number): number {
  return Math.min(Math.max(1, requested ?? 15_000), 300_000);
}

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * A2A 出站专用传输：每一跳先过 checkAuxFetchUrl（https＋公网＋
 * 无带内凭据）再发请求；GET 手动跟随重定向并逐跳复验；响应流式
 * 读到 maxBytes 即响亮失败（不截断假装完整）；总超时硬顶。
 * 与 aux-fetch 的生产 fetcher 同口径的两份实现——那份是取页形
 * （回 HTML 抽取结果），这份是 fetch 形（回 Response 供 JSON-RPC
 * 客户端消费），形状不同不强行共用，安全关是同一函数。
 */
export function createGuardedA2aFetch(options: GuardedA2aFetchOptions = {}): typeof fetch {
  const timeoutMs = guardedTimeoutMs(options.timeoutMs);
  const maxBytes = Math.min(Math.max(1, options.maxBytes ?? 2 * 1024 * 1024), 8 * 1024 * 1024);
  const maxRedirects = Math.max(0, options.maxRedirects ?? 3);
  const baseFetch = options.fetchImpl ?? fetch;
  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    let current = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    for (let hop = 0; ; hop++) {
      const verdict = checkAuxFetchUrl(current);
      if (!verdict.ok) {
        throw new Error(`refused ${hop === 0 ? "target" : "redirect"}: ${verdict.reason}`);
      }
      const signal = init?.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs);
      const response = await baseFetch(current, { ...init, method, redirect: "manual", signal });
      const location = response.headers.get("location");
      if (REDIRECT_STATUSES.has(response.status) && location && method === "GET") {
        if (hop >= maxRedirects) throw new Error(`too many redirects (>${maxRedirects})`);
        current = new URL(location, current).toString();
        continue;
      }
      if (!response.body) return response;
      // 体积关：流式读到上限即失败——JSON 面没有「截断后继续
      // 解析」的合法形态，半截 JSON 只会变成误导性错误。
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > maxBytes) {
            throw new Error(`response from ${verdict.url.hostname} exceeds ${maxBytes} bytes`);
          }
          chunks.push(value);
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // 读尽/失败后的取消失败无妨。
        }
      }
      const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
      const headers = new Headers(response.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.set("content-length", String(body.byteLength));
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
  };
  return guarded as typeof fetch;
}

/* ================= 卡面解析（纯函数） ================= */

/**
 * 卡面文档 → 缓存摘要：形状宽容读（外部实现参差），但两关不
 * 让——name 必须是非空字符串；rpcUrl 必须过 SSRF 关（卡面声明
 * 的地址是不可信数据，指向私网即整卡作废）。rpcUrl 缺省派生：
 * 卡面地址以 /.well-known/agent-card.json 结尾时剥后缀拼 /a2a，
 * 否则以卡面源拼 /a2a（A2A 规范缺省布局）。
 */
export function summarizeAgentCard(
  cardUrl: string,
  document: unknown,
): { card: CachedAgentCard; digest: string } {
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    throw new ExternalAgentError("card-invalid", "agent card document is not a JSON object");
  }
  const doc = document as Record<string, unknown>;
  const name = typeof doc.name === "string" ? doc.name.trim() : "";
  if (!name) {
    throw new ExternalAgentError("card-invalid", "agent card has no usable name");
  }
  const skills: CachedAgentCard["skills"] = [];
  if (Array.isArray(doc.skills)) {
    for (const raw of doc.skills) {
      if (typeof raw !== "object" || raw === null) continue;
      const skill = raw as Record<string, unknown>;
      const id = typeof skill.id === "string" ? skill.id : "";
      const skillName = typeof skill.name === "string" ? skill.name : "";
      if (!id || !skillName) continue;
      skills.push({
        id,
        name: skillName,
        ...(typeof skill.description === "string" ? { description: skill.description } : {}),
      });
    }
  }
  let rpcUrl: string | undefined;
  if (Array.isArray(doc.supportedInterfaces)) {
    for (const raw of doc.supportedInterfaces) {
      if (typeof raw !== "object" || raw === null) continue;
      const iface = raw as Record<string, unknown>;
      if (typeof iface.url === "string" && iface.url) {
        rpcUrl = iface.url;
        break;
      }
    }
  }
  if (!rpcUrl) {
    const card = new URL(cardUrl);
    if (card.pathname.endsWith("/.well-known/agent-card.json")) {
      card.pathname = `${card.pathname.slice(0, -"/.well-known/agent-card.json".length)}/a2a`;
    } else {
      card.pathname = "/a2a";
    }
    card.search = "";
    card.hash = "";
    rpcUrl = card.toString();
  }
  const rpcVerdict = checkAuxFetchUrl(rpcUrl);
  if (!rpcVerdict.ok) {
    throw new ExternalAgentError(
      "card-invalid",
      `agent card declares a non-public rpc url (${rpcVerdict.reason})`,
    );
  }
  let digest: string;
  try {
    digest = createHash("sha256").update(canonicalizeJson(document)).digest("hex");
  } catch {
    throw new ExternalAgentError("card-invalid", "agent card is not canonicalizable JSON");
  }
  return {
    card: {
      name,
      ...(typeof doc.description === "string" ? { description: doc.description } : {}),
      ...(typeof doc.version === "string" ? { version: doc.version } : {}),
      rpcUrl: rpcVerdict.url.toString(),
      skills,
    },
    digest,
  };
}

/** 卡面地址校验（登记/改址共用）：不过 SSRF 关即响亮拒绝。 */
export function assertPublicCardUrl(cardUrl: string): string {
  const verdict = checkAuxFetchUrl(typeof cardUrl === "string" ? cardUrl.trim() : "");
  if (!verdict.ok) {
    throw new ExternalAgentError("invalid-card-url", `card url refused: ${verdict.reason}`);
  }
  return verdict.url.toString();
}

/* ================= 注册表 ================= */

export class ExternalAgentRegistry {
  private readonly store: ExternalAgentStore;
  private readonly fetchImpl: typeof fetch;
  /**
   * JSON-RPC 专用传输（T-215）：与卡面拉取分开——RPC 对手可能
   * 阻塞到任务终局才回响应（官方 SDK 非流式 SendMessage 实测
   * 如此），须用 300s 长尺；卡面拉取维持 15s 缺省。装配/测试注
   * 入了自定义 fetchImpl 时两面共用注入件（纪律边界不变：生产
   * 装配不许传裸 fetch，两面缺省都是 guarded）。
   */
  private readonly rpcFetchImpl: typeof fetch;
  private readonly credentialFor: ((authRef: string) => string | undefined) | undefined;
  private readonly now: () => number;
  private readonly onChange: ((info: ExternalAgentChange) => void) | undefined;

  constructor(options: ExternalAgentRegistryOptions) {
    this.store = options.store;
    this.fetchImpl = options.fetchImpl ?? createGuardedA2aFetch();
    this.rpcFetchImpl = options.fetchImpl ?? createGuardedA2aFetch({ timeoutMs: 300_000 });
    this.credentialFor = options.credentialFor;
    this.now = options.now ?? Date.now;
    this.onChange = options.onChange;
  }

  private emit(info: ExternalAgentChange): void {
    try {
      this.onChange?.(info);
    } catch {
      // 审计回调故障不回滚注册表事实（事实优先，留痕其次）。
    }
  }

  /** 全量列（本地运营面/装配播报用）；给 ownerId 则只列该归属的条目（网关作用域）。 */
  list(ownerId?: string): ExternalAgentRecord[] {
    const all = this.store.listExternalAgents();
    return ownerId === undefined ? all : all.filter((record) => record.ownerId === ownerId);
  }

  get(ref: string): ExternalAgentRecord | undefined {
    return this.store.getExternalAgent(ref);
  }

  /**
   * 登记一个外部 agent：地址先过 SSRF 关（不过不落行），落行后
   * 立即试拉一次卡——拉失败不回滚登记（运营者可改址/刷新修），
   * 但失败原因落在 cardError 里、随返回值明示，不静默。
   */
  async create(input: {
    name: string;
    cardUrl: string;
    authRef?: string;
    /** 归属主体（网关作用域登记时由路由层按 owner 头钉入；本地登记不带）。 */
    ownerId?: string;
  }): Promise<ExternalAgentRecord> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) throw new ExternalAgentError("invalid-input", "name must be a non-empty string");
    const cardUrl = assertPublicCardUrl(input.cardUrl);
    const authRef = normalizeAuthRef(input.authRef);
    const ownerId = typeof input.ownerId === "string" && input.ownerId ? input.ownerId : undefined;
    const at = this.now();
    const record: ExternalAgentRecord = {
      ref: `ext_${randomBytes(16).toString("base64url")}`,
      ...(ownerId ? { ownerId } : {}),
      name,
      cardUrl,
      ...(authRef ? { authRef } : {}),
      enabled: true,
      createdAt: at,
      updatedAt: at,
    };
    this.store.putExternalAgent(record);
    this.emit({ action: "created", ref: record.ref, name: record.name });
    const { agent } = await this.refresh(record.ref);
    return agent;
  }

  /**
   * 改登记：name/authRef/enabled/cardUrl。改址＝旧缓存作废＋
   * 立即试拉新卡；authRef 传 null 表示清除凭据引用。
   */
  async update(
    ref: string,
    patch: { name?: string; cardUrl?: string; authRef?: string | null; enabled?: boolean },
  ): Promise<ExternalAgentRecord> {
    const record = this.store.getExternalAgent(ref);
    if (!record) throw new ExternalAgentError("not-found", `external agent "${ref}" does not exist`);
    let cardChanged = false;
    if (patch.name !== undefined) {
      const name = typeof patch.name === "string" ? patch.name.trim() : "";
      if (!name) throw new ExternalAgentError("invalid-input", "name must be a non-empty string");
      record.name = name;
    }
    if (patch.cardUrl !== undefined) {
      const cardUrl = assertPublicCardUrl(patch.cardUrl);
      if (cardUrl !== record.cardUrl) {
        record.cardUrl = cardUrl;
        delete record.cachedCard;
        delete record.cardFetchedAt;
        delete record.cardDigest;
        delete record.cardError;
        cardChanged = true;
      }
    }
    if (patch.authRef !== undefined) {
      if (patch.authRef === null) delete record.authRef;
      else record.authRef = requireAuthRef(patch.authRef);
    }
    if (patch.enabled !== undefined) record.enabled = patch.enabled === true;
    record.updatedAt = this.now();
    this.store.putExternalAgent(record);
    this.emit({ action: "updated", ref: record.ref, name: record.name });
    if (cardChanged) {
      const { agent } = await this.refresh(ref);
      return agent;
    }
    return record;
  }

  remove(ref: string): boolean {
    const record = this.store.getExternalAgent(ref);
    if (!record) return false;
    const deleted = this.store.deleteExternalAgent(ref);
    if (deleted) this.emit({ action: "deleted", ref, name: record.name });
    return deleted;
  }

  /**
   * 拉一张卡并解析成摘要（刷新与登记前预览共用同一条路）：地址
   * 先过 SSRF 关、出网走本注册表的纪律传输、解析走
   * summarizeAgentCard。失败一律抛 Error（人话原因与 refresh 的
   * cardError 同串），不落任何行。
   */
  private async loadCard(cardUrl: string): Promise<{ card: CachedAgentCard; digest: string }> {
    const verdict = checkAuxFetchUrl(cardUrl);
    if (!verdict.ok) throw new Error(`card url refused: ${verdict.reason}`);
    let document: unknown;
    try {
      const response = await this.fetchImpl(cardUrl, {
        method: "GET",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`card fetch failed with HTTP ${response.status}`);
      document = (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("card fetch failed")) throw error;
      throw new Error(
        `card fetch failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return summarizeAgentCard(cardUrl, document);
  }

  /**
   * 登记前预览（注册表接线批）：只拉卡回摘要，不登记、不落行——
   * 站点添加表单的「预览」一步走这里，拉卡纪律与正式登记完全
   * 同一条路（guarded fetch＋SSRF 关＋卡面解析），不许站点侧另
   * 起裸 fetch。地址形状不合抛 ExternalAgentError(invalid-card-url)。
   */
  async previewCard(cardUrl: string): Promise<{ card: CachedAgentCard; digest: string }> {
    const checked = assertPublicCardUrl(cardUrl);
    return this.loadCard(checked);
  }

  /**
   * 刷新卡面缓存：拉卡→解析→落缓存。失败时保留旧缓存（有的话）
   * 并把原因写进 cardError、经返回值 refreshError 明示——调用
   * 方（管理面）据此回 502，不许把失败装成成功。
   */
  async refresh(ref: string): Promise<{ agent: ExternalAgentRecord; refreshError?: string }> {
    const record = this.store.getExternalAgent(ref);
    if (!record) throw new ExternalAgentError("not-found", `external agent "${ref}" does not exist`);
    const fail = (message: string): { agent: ExternalAgentRecord; refreshError: string } => {
      record.cardError = message;
      record.updatedAt = this.now();
      this.store.putExternalAgent(record);
      this.emit({ action: "refreshed", ref, refreshOk: false });
      return { agent: record, refreshError: message };
    };
    let loaded: { card: CachedAgentCard; digest: string };
    try {
      loaded = await this.loadCard(record.cardUrl);
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    try {
      const { card, digest } = loaded;
      record.cachedCard = card;
      record.cardDigest = digest;
      record.cardFetchedAt = this.now();
      delete record.cardError;
      record.updatedAt = this.now();
      this.store.putExternalAgent(record);
      this.emit({ action: "refreshed", ref, cardDigest: digest, refreshOk: true });
      return { agent: record };
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 委派目标发现面（TeamDispatcher.describe 的外部段）：只有启
   * 用中且卡面缓存可用的条目可被委派——停用/无卡（从未拉到或
   * 改址未刷新成功且无旧缓存）在发现面缺席，委派在受理点即以
   * 「未知目标」响亮拒绝，不许派到半路才发现没地址。
   */
  describe(ref: string, userId?: string): AgentCapabilityDescriptor | undefined {
    const record = this.store.getExternalAgent(ref);
    if (!record || !record.enabled || !record.cachedCard) return undefined;
    if (!externalAgentVisibleToUser(record, userId)) return undefined;
    return {
      botId: record.ref,
      name: record.cachedCard.name || record.name,
      ...(record.cachedCard.description
        ? { description: record.cachedCard.description.slice(0, 500) }
        : {}),
      skills: record.cachedCard.skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        ...(skill.description ? { description: skill.description } : {}),
      })),
    };
  }

  /**
   * 可委派目标清单（出站真机修复批，TeamDispatcher.roster 的外
   * 部段）：与 describe 严格同判（启用中＋卡面缓存可用＋归属
   * 可见）——清单里有的必须 describe 在册、describe 在册的必
   * 须在清单里，两面不许分叉。名字以登记名为准（用户在设置
   * 页看到、会告诉模型的名字）；卡面名不同则作解析别名（一
   * 句话说明取卡面描述首行，缺省用首个技能名）。
   */
  delegableTargets(userId?: string): DelegationTargetInfo[] {
    const out: DelegationTargetInfo[] = [];
    for (const record of this.store.listExternalAgents()) {
      if (!record.enabled || !record.cachedCard) continue;
      if (!externalAgentVisibleToUser(record, userId)) continue;
      const card = record.cachedCard;
      const firstLine = card.description?.split(/\r?\n/)[0]?.trim();
      const description =
        firstLine || (card.skills[0] ? `Skill: ${card.skills[0].name}` : undefined);
      out.push({
        targetId: record.ref,
        name: record.name,
        ...(card.name && card.name !== record.name ? { alias: card.name } : {}),
        ...(description ? { description: description.slice(0, 120) } : {}),
      });
    }
    return out;
  }

  /**
   * 按条目构造一次委派用的 A2A 客户端执行口：地址取缓存卡面
   * 的 rpcUrl（刷新时已过 SSRF 关）；凭据按 authRef 现解（只活
   * 在执行器内存里）。条目不可委派（停用/无卡）回 undefined，
   * 与 describe 同判——两面不许一面说有、一面说无。
   */
  executorFor(ref: string, userId?: string): DispatchTaskExecutor | undefined {
    const record = this.store.getExternalAgent(ref);
    if (!record || !record.enabled || !record.cachedCard) return undefined;
    if (!externalAgentVisibleToUser(record, userId)) return undefined;
    let bearerToken: string | undefined;
    if (record.authRef && this.credentialFor) {
      try {
        bearerToken = this.credentialFor(record.authRef);
      } catch {
        // 保险库锁定/条目损坏＝无凭据可用：按无令牌调用，对方
        // 401 时如实失败，不许在此处吞成别种错误形态。
        bearerToken = undefined;
      }
    }
    return new RemoteA2aExecutor({
      endpoint: new URL(record.cachedCard.rpcUrl).origin,
      cardUrl: record.cardUrl,
      rpcUrl: record.cachedCard.rpcUrl,
      ...(bearerToken ? { bearerToken } : {}),
      // 注册表路径的信任行为：登记即运营者信任行为（见文件头
      // 纪律）——卡面签名姿态（signed-only）只管独立发现 API，
      // 此处不复跑发现，a2aTrust 只影响 warmup 的验签口径。
      a2aTrust: "warn-unsigned",
      fetchImpl: this.rpcFetchImpl,
    });
  }
}

function normalizeAuthRef(authRef: string | undefined): string | undefined {
  if (authRef === undefined) return undefined;
  return requireAuthRef(authRef);
}

function requireAuthRef(authRef: string): string {
  const trimmed = typeof authRef === "string" ? authRef.trim() : "";
  if (!trimmed) {
    throw new ExternalAgentError("invalid-input", "authRef must be a non-empty string when present");
  }
  return trimmed;
}
