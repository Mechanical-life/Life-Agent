// 供应商配置服务（T-33 G1）：供应商页的数据真源——目录（静态）
// ＋同家多行实例（FileProviderInstanceStore 持久化）＋功能槽位
// 分工表（计划文件持久化）＋默认实例。密钥纪律：key 只经保险库
// 存取（ref＝provider:<instanceId>），本服务永不返回明文，视图
// 只给 hasKey/keyHint（末 4 位掩码）。保险库未就绪时带 key 的
// 保存响亮拒绝（vault-unavailable），不落明文、不假装存好。
// 装配演进：server-main 启动时经 defaultRoute() 读默认实例——
// 能映射到网关原生供应商且凭据可得时，网关路由改走配置库；
// 无默认实例时行为与 env 装配逐字节一致（凭据解析仍走 env/
// 插件宿主原路，本服务只在 credentialFor 命中默认实例时供钥）。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { PROVIDER_CATALOG, getProviderCatalogEntry, type ProviderCatalogEntry } from "./catalog-data.js";
import {
  FileProviderInstanceStore,
  ProviderInstanceRegistry,
  resolveInstanceCall,
  validateProviderInstance,
  type ProviderInstance,
} from "./instances.js";
import {
  CAPABILITY_SLOTS,
  pickInstanceBaseUrl,
  sanitizeSlotAssignments,
  type CapabilitySlot,
  type SlotAssignmentTable,
  type SlotAssignments,
} from "./slots.js";
import { countApiKeys, resolveApiKey, VENDOR_SPECS } from "./vendors.js";
import type { PersistentVault } from "./vault.js";
import {
  VertexTokenCustodian,
  fetchVertexTokenTransport,
  parseVertexServiceAccount,
  type VertexTokenTransport,
} from "./vertex.js";
import { normalizeEgressHost } from "../kernel/egress.js";

/** Vertex 令牌交换的出网足迹回调（装配侧落 egress 账；只记 host）。 */
export interface VertexEgressInfo {
  host: string;
  outcome: "allowed";
  via: "operator-config";
}

/** Vertex 实例状态面（不含令牌与服务账号原文）。 */
export interface VertexInstanceStatus {
  configured: boolean;
  clientEmail?: string;
  projectId?: string;
  tokenExpiresAt?: number;
  issue?: string;
}

export class ProviderConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ProviderConfigError";
    this.code = code;
  }
}

export interface ProviderInstanceView {
  id: string;
  catalogId: string;
  label: string;
  baseUrl?: string;
  appid?: string;
  project?: string;
  location?: string;
  models: readonly string[];
  hasKey: boolean;
  keyHint?: string;
  isDefault: boolean;
  /** Vertex 直连实例的令牌托管状态（仅 vertex 条目实例在场）。 */
  vertex?: VertexInstanceStatus;
}

export interface ProviderCatalogView {
  id: string;
  labelZh: string;
  labelEn: string;
  accessType: string;
  protocol: ProviderCatalogEntry["protocol"];
  protocols: readonly ProviderCatalogEntry["protocols"][number][];
  baseUrl: string;
  consoleUrl: string;
  nativeVendor?: string;
  hasPreset: boolean;
  local: boolean;
  status: "configured" | "not-configured";
  statusDetail: string;
  instances: ProviderInstanceView[];
  /** 目录种子∪全部实例改写的模型并集（去重定序）。 */
  models: string[];
}

export type SlotTableView = Record<string, Record<CapabilitySlot, string>>;

interface ProviderDefaultsFile {
  version: 1;
  defaultInstanceId?: string;
  slots: Record<string, Record<CapabilitySlot, string>>;
}

export const VAULT_KEY_REF_PREFIX = "provider:";

export class ProviderConfigService {
  readonly registry: ProviderInstanceRegistry;
  private readonly store: FileProviderInstanceStore;
  private readonly defaultsPath: string;
  private slots: Record<string, Record<CapabilitySlot, string>> = {};
  private defaultInstanceId: string | undefined;
  private readonly vault: PersistentVault | undefined;
  private readonly vertexTransport: VertexTokenTransport | undefined;
  private readonly onVertexEgress: ((info: VertexEgressInfo) => void) | undefined;
  private readonly vertexCustodians = new Map<string, VertexTokenCustodian>();
  private readonly vertexIssues = new Map<string, string>();

  private constructor(options: {
    dir: string;
    vault?: PersistentVault;
    registry: ProviderInstanceRegistry;
    store: FileProviderInstanceStore;
    vertexTransport?: VertexTokenTransport;
    onVertexEgress?: (info: VertexEgressInfo) => void;
  }) {
    this.vault = options.vault;
    this.vertexTransport = options.vertexTransport;
    this.onVertexEgress = options.onVertexEgress;
    this.registry = options.registry;
    this.store = options.store;
    this.defaultsPath = join(options.dir, "provider-defaults.json");
    if (existsSync(this.defaultsPath)) {
      let parsed: ProviderDefaultsFile;
      try {
        parsed = JSON.parse(readFileSync(this.defaultsPath, "utf8")) as ProviderDefaultsFile;
      } catch {
        throw new ProviderConfigError(
          "bad-defaults",
          `provider config: defaults file at ${this.defaultsPath} is not valid JSON`,
        );
      }
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        parsed.version !== 1 ||
        (parsed.defaultInstanceId !== undefined && typeof parsed.defaultInstanceId !== "string") ||
        (parsed.slots !== undefined &&
          (typeof parsed.slots !== "object" || parsed.slots === null || Array.isArray(parsed.slots)))
      ) {
        throw new ProviderConfigError(
          "bad-defaults",
          `provider config: unrecognized defaults file at ${this.defaultsPath}`,
        );
      }
      if (parsed.defaultInstanceId && this.registry.get(parsed.defaultInstanceId)) {
        this.defaultInstanceId = parsed.defaultInstanceId;
      }
      for (const [providerId, caps] of Object.entries(parsed.slots ?? {})) {
        const clean = this.sanitizeFor(providerId, caps);
        if (clean) this.slots[providerId] = clean;
      }
    }
  }

  static async open(options: {
    dir: string;
    vault?: PersistentVault;
    vertexTransport?: VertexTokenTransport;
    onVertexEgress?: (info: VertexEgressInfo) => void;
  }): Promise<ProviderConfigService> {
    const store = new FileProviderInstanceStore(options.dir);
    const registry = await ProviderInstanceRegistry.open(store);
    return new ProviderConfigService({ ...options, registry, store });
  }

  get vaultReady(): boolean {
    return this.vault !== undefined && !this.vault.locked;
  }

  get defaultId(): string | undefined {
    return this.defaultInstanceId;
  }

  getInstance(id: string): ProviderInstance | undefined {
    return this.registry.get(id);
  }

  /** 某家的有效模型清单：目录种子∪全部实例改写。 */
  private modelsFor(catalogId: string): string[] {
    const entry = getProviderCatalogEntry(catalogId);
    const models = new Set<string>(entry?.models ?? []);
    for (const instance of this.registry.list(catalogId)) {
      for (const model of instance.models ?? []) models.add(model);
    }
    return [...models];
  }

  private sanitizeFor(providerId: string, caps: unknown): Record<CapabilitySlot, string> | null {
    if (!getProviderCatalogEntry(providerId)) return null;
    return sanitizeSlotAssignments(caps, this.modelsFor(providerId));
  }

  private instanceView(instance: ProviderInstance): ProviderInstanceView {
    const entry = getProviderCatalogEntry(instance.catalogId);
    let keyHint: string | undefined;
    // loopcont27: hasKey 以可读真值为准——keyRef 在场但保险库条目
    // 已丢/损坏时此前仍报有钥，页面显示已配置、调用才缺钥；单条
    // 损坏也不许打死整张目录视图。
    let hasKey = Boolean(instance.keyRef);
    if (instance.keyRef?.startsWith(VAULT_KEY_REF_PREFIX) && this.vaultReady) {
      try {
        const key = this.vault!.get(instance.keyRef);
        hasKey = Boolean(key);
        // Vertex 实例的保险库值是服务账号 JSON 而非钥：末位掩码既无
        // 意义也可能误导，改走 vertex 状态面。
        if (!this.isVertexInstance(instance) && key && key.length >= 4) {
          keyHint = `••••${key.slice(-4)}`;
        }
      } catch {
        hasKey = false;
      }
    }
    return {
      id: instance.id,
      catalogId: instance.catalogId,
      label: instance.label,
      ...(instance.baseUrl ? { baseUrl: instance.baseUrl } : {}),
      ...(instance.appid ? { appid: instance.appid } : {}),
      ...(instance.project ? { project: instance.project } : {}),
      ...(instance.location ? { location: instance.location } : {}),
      models: instance.models ?? entry?.models ?? [],
      hasKey,
      ...(keyHint ? { keyHint } : {}),
      isDefault: instance.id === this.defaultInstanceId,
      ...(this.isVertexInstance(instance) ? { vertex: this.vertexStatus(instance) } : {}),
    };
  }

  instanceViewById(id: string): ProviderInstanceView | undefined {
    const instance = this.registry.get(id);
    return instance ? this.instanceView(instance) : undefined;
  }

  /** 目录全表＋每家状态（配置维度，不打网络）。 */
  catalogViews(env: NodeJS.ProcessEnv = process.env): ProviderCatalogView[] {
    return PROVIDER_CATALOG.map((entry) => {
      const instances = this.registry.list(entry.id);
      const spec = entry.nativeVendor ? VENDOR_SPECS[entry.nativeVendor] : undefined;
      let status: ProviderCatalogView["status"] = "not-configured";
      let statusDetail = "no instance configured yet";
      if (instances.length > 0) {
        status = "configured";
        statusDetail = `${instances.length} configured row(s)`;
      } else if (entry.nativeVendor && countApiKeys(entry.nativeVendor, env) > 0) {
        status = "configured";
        statusDetail = "key available from server environment";
      } else if (spec?.local || entry.accessType === "local") {
        statusDetail = "local runtime — reachability lives in diagnostics";
      }
      return {
        id: entry.id,
        labelZh: entry.labelZh,
        labelEn: entry.labelEn,
        accessType: entry.accessType,
        protocol: entry.protocol,
        protocols: entry.protocols,
        baseUrl: entry.baseUrl,
        consoleUrl: entry.consoleUrl,
        ...(entry.nativeVendor ? { nativeVendor: entry.nativeVendor } : {}),
        hasPreset: Boolean(entry.preset),
        local: Boolean(spec?.local) || entry.accessType === "local",
        status,
        statusDetail,
        instances: instances.map((instance) => this.instanceView(instance)),
        models: this.modelsFor(entry.id),
      };
    });
  }

  /**
   * 新建/更新实例（id 给出且存在＝更新）。apiKey 语义：非空串→
   * 入保险库换 keyRef；空串→清除密钥；缺省→保留原 keyRef。
   */
  async upsertInstance(input: {
    id?: string;
    catalogId: string;
    label: string;
    baseUrl?: string;
    appid?: string;
    project?: string;
    location?: string;
    models?: string[];
    apiKey?: string;
  }): Promise<ProviderInstanceView> {
    const entry = getProviderCatalogEntry(input.catalogId);
    if (!entry) throw new ProviderConfigError("unknown-catalog", `unknown provider "${input.catalogId}"`);
    const label = String(input.label ?? "").trim();
    if (!label) throw new ProviderConfigError("bad-label", "instance label is required");
    const existing = input.id ? this.registry.get(input.id) : undefined;
    if (input.id && !existing) {
      throw new ProviderConfigError("unknown-instance", `unknown instance "${input.id}"`);
    }
    // loopcont27: 已有行不许改 catalogId——此前改家时原 keyRef
    // 原样保留，A 家的钥会被打到 B 家端点（跨厂商串钥）；换家
    // 请新建行、删旧行。
    if (existing && existing.catalogId !== input.catalogId) {
      throw new ProviderConfigError(
        "catalog-immutable",
        `instance "${existing.id}" belongs to provider "${existing.catalogId}" and cannot be moved to "${input.catalogId}"; create a new row instead`,
      );
    }
    const id = existing?.id ?? `inst-${randomUUID().slice(0, 8)}`;

    // loopcont27: 先校验行形状再动保险库——此前 baseUrl/models
    // 非法时钥已入/已删保险库，行却没存上（假存好/误删钥）。
    let keyRef = existing?.keyRef;
    let trimmedKey: string | undefined;
    if (input.apiKey !== undefined) {
      if (!this.vaultReady) {
        throw new ProviderConfigError(
          "vault-unavailable",
          "the credential vault is not available on this server (start it with AF_VAULT_PASSWORD); keys are never stored in plain text",
        );
      }
      trimmedKey = input.apiKey.trim();
      // Vertex 行存服务账号 JSON（内部空白合法）；普通钥内部空白
      // 多为粘贴串行，进鉴权头必爆，响亮拒绝。
      if (trimmedKey && entry.id !== "vertex" && /\s/.test(trimmedKey)) {
        throw new ProviderConfigError("bad-key", "apiKey must not contain whitespace");
      }
      if (trimmedKey.length > 65536) {
        throw new ProviderConfigError("bad-key", "apiKey is too long");
      }
      keyRef = trimmedKey ? `${VAULT_KEY_REF_PREFIX}${id}` : undefined;
      // 原 keyRef 是通用引用（vault:/env 类）且本次清钥：只清本行
      // 引用，不动通用条目本体。
      if (!trimmedKey && existing?.keyRef && !existing.keyRef.startsWith(VAULT_KEY_REF_PREFIX)) {
        keyRef = undefined;
      }
    }

    const candidate: ProviderInstance = {
      id,
      catalogId: input.catalogId,
      label,
      ...(input.baseUrl !== undefined ? (input.baseUrl.trim() ? { baseUrl: input.baseUrl } : {}) : existing?.baseUrl ? { baseUrl: existing.baseUrl } : {}),
      ...(keyRef ? { keyRef } : {}),
      ...(input.appid !== undefined ? (input.appid.trim() ? { appid: input.appid } : {}) : existing?.appid ? { appid: existing.appid } : {}),
      ...(input.project !== undefined ? (input.project.trim() ? { project: input.project } : {}) : existing?.project ? { project: existing.project } : {}),
      ...(input.location !== undefined ? (input.location.trim() ? { location: input.location } : {}) : existing?.location ? { location: existing.location } : {}),
      ...(input.models !== undefined ? { models: input.models } : existing?.models ? { models: existing.models } : {}),
    };
    const row = validateProviderInstance(candidate);

    // 保险库变更带回滚快照：后续任一步失败恢复原钥/原行。
    const ref = `${VAULT_KEY_REF_PREFIX}${id}`;
    let vaultTouched = false;
    let previousSecret: string | undefined;
    if (input.apiKey !== undefined) {
      previousSecret = this.vault!.get(ref);
      if (trimmedKey) this.vault!.set(ref, trimmedKey);
      else this.vault!.remove(ref);
      vaultTouched = true;
    }
    const previousSlots = structuredClone(this.slots);
    const rollback = async (): Promise<void> => {
      this.slots = previousSlots;
      this.registry.remove(id);
      if (existing) this.registry.add(existing);
      if (vaultTouched) {
        if (previousSecret !== undefined) this.vault!.set(ref, previousSecret);
        else this.vault!.remove(ref);
      }
      await this.registry.persistTo(this.store).catch(() => undefined);
    };
    try {
      if (existing) this.registry.remove(id);
      this.registry.add(row);
      await this.registry.persistTo(this.store);
      this.resanitizeSlots();
      this.flushDefaults();
    } catch (error) {
      await rollback();
      throw error;
    }
    // loopcont27: 行/钥变更后 Vertex 托管与问题记录必须失效——
    // 此前换服务账号后仍用旧托管的令牌，删行后托管也残留。
    this.vertexCustodians.delete(id);
    this.vertexIssues.delete(id);
    return this.instanceView(row);
  }

  async removeInstance(id: string): Promise<boolean> {
    const instance = this.registry.get(id);
    if (!instance) return false;
    const vaultRef = instance.keyRef?.startsWith(VAULT_KEY_REF_PREFIX)
      ? instance.keyRef
      : undefined;
    // loopcont27: 保险库不可用时删行会把秘密孤儿留在库里（行没了
    // 再无入口清）；响亮拒绝，先解锁再删。
    if (vaultRef && !this.vaultReady) {
      throw new ProviderConfigError(
        "vault-unavailable",
        "the credential vault is not available on this server; unlock it before deleting an instance that holds a stored key",
      );
    }
    const previousSecret = vaultRef ? this.vault!.get(vaultRef) : undefined;
    const previousDefault = this.defaultInstanceId;
    const previousSlots = structuredClone(this.slots);
    try {
      if (vaultRef) this.vault!.remove(vaultRef);
      this.registry.remove(id);
      if (this.defaultInstanceId === id) this.defaultInstanceId = undefined;
      await this.registry.persistTo(this.store);
      this.resanitizeSlots();
      this.flushDefaults();
    } catch (error) {
      if (!this.registry.get(id)) this.registry.add(instance);
      this.defaultInstanceId = previousDefault;
      this.slots = previousSlots;
      if (vaultRef && previousSecret !== undefined) this.vault!.set(vaultRef, previousSecret);
      await this.registry.persistTo(this.store).catch(() => undefined);
      throw error;
    }
    this.vertexCustodians.delete(id);
    this.vertexIssues.delete(id);
    return true;
  }

  setDefaultInstance(id: string | undefined): void {
    if (id !== undefined && !this.registry.get(id)) {
      throw new ProviderConfigError("unknown-instance", `unknown instance "${id}"`);
    }
    const previous = this.defaultInstanceId;
    this.defaultInstanceId = id;
    try {
      this.flushDefaults();
    } catch (error) {
      this.defaultInstanceId = previous;
      throw error;
    }
  }

  /** 槽位表读面：全槽位形状（空串＝未指派），只含出现过的供应商。 */
  slotTable(): SlotTableView {
    return structuredClone(this.slots);
  }

  /** 写某家的槽位指派；返回消毒后实际落盘的形状（前端以此回显）。 */
  setSlotsFor(providerId: string, caps: unknown): Record<CapabilitySlot, string> {
    const clean = this.sanitizeFor(providerId, caps);
    if (!clean) throw new ProviderConfigError("unknown-catalog", `unknown provider "${providerId}"`);
    const previous = structuredClone(this.slots);
    if (Object.values(clean).every((value) => value === "")) delete this.slots[providerId];
    else this.slots[providerId] = clean;
    try {
      this.flushDefaults();
    } catch (error) {
      this.slots = previous;
      throw error;
    }
    return clean;
  }

  /** 槽位解析（与 FunctionalRouter 同口径，但认实例改写模型与实例自填端点）。 */
  resolveSlots(): Partial<Record<CapabilitySlot, { providerId: string; model: string; baseUrl: string; nativeVendor?: string }>> {
    const table: SlotAssignmentTable = this.slots;
    const routerTable: Record<string, SlotAssignments> = {};
    for (const [providerId, caps] of Object.entries(table)) {
      const picked: SlotAssignments = {};
      for (const slot of CAPABILITY_SLOTS) if (caps[slot]) picked[slot] = caps[slot];
      routerTable[providerId] = picked;
    }
    const out: Partial<Record<CapabilitySlot, { providerId: string; model: string; baseUrl: string; nativeVendor?: string }>> = {};
    for (const slot of CAPABILITY_SLOTS) {
      for (const [providerId, assignments] of Object.entries(routerTable)) {
        const model = assignments[slot];
        if (!model) continue;
        const entry = getProviderCatalogEntry(providerId);
        if (!entry || !this.modelsFor(providerId).includes(model)) continue;
        out[slot] = {
          providerId,
          model,
          // E-02：实例自填端点优先于目录值（pickInstanceBaseUrl 取值序）
          baseUrl: pickInstanceBaseUrl(
            entry.baseUrl,
            this.registry.list(providerId).map((instance) => ({
              ...(instance.baseUrl ? { baseUrl: instance.baseUrl } : {}),
              isDefault: instance.id === this.defaultInstanceId,
            })),
          ),
          ...(entry.nativeVendor ? { nativeVendor: entry.nativeVendor } : {}),
        };
        break;
      }
    }
    return out;
  }

  /** 目录条目为 vertex 的实例（Vertex 直连面）。 */
  isVertexInstance(instance: ProviderInstance): boolean {
    return getProviderCatalogEntry(instance.catalogId)?.id === "vertex";
  }

  /**
   * Vertex 令牌托管（按实例懒建）：保险库里存的是服务账号 JSON
   * （与普通实例同走 keyRef 通道，不新开凭据面），托管负责签名
   * 断言→换取→缓存。建不起来（钥读不到/JSON 形状不对）记问题回
   * undefined，调用方按缺钥诚实回落——绝不拿 SA JSON 冒充调用钥。
   */
  private vertexCustodianFor(instance: ProviderInstance): VertexTokenCustodian | undefined {
    const existing = this.vertexCustodians.get(instance.id);
    if (existing) return existing;
    if (this.vertexIssues.has(instance.id)) return undefined;
    let saJson: string | undefined;
    if (instance.keyRef?.startsWith(VAULT_KEY_REF_PREFIX) && this.vaultReady) {
      saJson = this.vault!.get(instance.keyRef) ?? undefined;
    }
    if (!saJson) {
      this.vertexIssues.set(
        instance.id,
        "no readable service account credential (vault locked or key missing)",
      );
      return undefined;
    }
    let account;
    try {
      account = parseVertexServiceAccount(saJson);
    } catch (error) {
      this.vertexIssues.set(instance.id, error instanceof Error ? error.message : String(error));
      return undefined;
    }
    const baseTransport = this.vertexTransport ?? fetchVertexTokenTransport;
    const onVertexEgress = this.onVertexEgress;
    const transport: VertexTokenTransport = {
      postForm: async (url, formBody, timeoutMs) => {
        // 出网足迹（W2-26 补覆盖，vertex-direct 自未覆盖清单除名）：
        // 令牌交换也是出网——每次尝试发一条（只记 host，不记表单/
        // 令牌）；钩子异常不许改变换取语义。
        try {
          onVertexEgress?.({
            host: normalizeEgressHost(url),
            outcome: "allowed",
            via: "operator-config",
          });
        } catch {
          /* footprint hook must not change exchange semantics */
        }
        return baseTransport.postForm(url, formBody, timeoutMs);
      },
    };
    const custodian = new VertexTokenCustodian({ account, transport });
    this.vertexCustodians.set(instance.id, custodian);
    return custodian;
  }

  /** 装配期预热：为全部 vertex 实例换取首枚令牌（失败逐行记账不连坐）。 */
  async primeVertexTokens(): Promise<{ instanceId: string; ok: boolean; detail: string }[]> {
    const out: { instanceId: string; ok: boolean; detail: string }[] = [];
    for (const instance of this.registry.list()) {
      if (!this.isVertexInstance(instance)) continue;
      const custodian = this.vertexCustodianFor(instance);
      if (!custodian) {
        out.push({
          instanceId: instance.id,
          ok: false,
          detail: this.vertexIssues.get(instance.id) ?? "unavailable",
        });
        continue;
      }
      try {
        await custodian.getAccessToken();
        const status = custodian.status();
        out.push({
          instanceId: instance.id,
          ok: true,
          detail: `${status.clientEmail}${status.projectId ? ` (${status.projectId})` : ""}`,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.vertexIssues.set(instance.id, message);
        out.push({ instanceId: instance.id, ok: false, detail: message });
      }
    }
    return out;
  }

  /** 周期刷新入口（装配侧定时调用）：临期令牌提前换新，失败记账不抛。 */
  async refreshVertexTokens(): Promise<void> {
    for (const instance of this.registry.list()) {
      if (!this.isVertexInstance(instance)) continue;
      const custodian = this.vertexCustodianFor(instance);
      if (!custodian) continue;
      try {
        await custodian.getAccessToken();
      } catch (error) {
        this.vertexIssues.set(
          instance.id,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
  }

  /** Vertex 实例状态面（只回配置态/账号标识/项目/到期/问题，不回令牌）。 */
  vertexStatus(instance: ProviderInstance): VertexInstanceStatus {
    if (!this.isVertexInstance(instance)) return { configured: false };
    const issue = this.vertexIssues.get(instance.id);
    const custodian = this.vertexCustodians.get(instance.id);
    if (!custodian) {
      return { configured: false, ...(issue ? { issue } : {}) };
    }
    const status = custodian.status();
    return {
      configured: true,
      clientEmail: status.clientEmail,
      ...(status.projectId ? { projectId: status.projectId } : {}),
      ...(status.tokenExpiresAt ? { tokenExpiresAt: status.tokenExpiresAt } : {}),
      ...(issue ? { issue } : {}),
    };
  }

  /** 某实例调用要用的明文 key（仅供出网调用瞬间使用，永不入日志/响应）。 */
  keyForInstance(instance: ProviderInstance, env: NodeJS.ProcessEnv = process.env): string | undefined {
    if (this.isVertexInstance(instance)) {
      // Vertex 直连：调用钥是托管换出的短期 access_token，不是保
      // 险库里的 SA JSON。同步取缓存（装配期已预热、装配侧定时刷
      // 新）；缓存临期/缺失时触发后台换取、本次按缺钥回落。
      const custodian = this.vertexCustodianFor(instance);
      if (!custodian) return undefined;
      const token = custodian.peekAccessToken();
      if (!token) {
        void custodian.getAccessToken().catch((error: unknown) => {
          this.vertexIssues.set(
            instance.id,
            error instanceof Error ? error.message : String(error),
          );
        });
      }
      return token;
    }
    if (instance.keyRef?.startsWith(VAULT_KEY_REF_PREFIX)) {
      // loopcont27: 行已配自有钥但保险库锁定/条目丢失时，此前静默
      // 回落服务器 env 钥——用户以为烧自己的钥、实际烧平台钥
      // （串钥误账）。配了 keyRef 就只认它，读不到＝缺钥。
      if (!this.vaultReady) return undefined;
      const key = this.vault!.get(instance.keyRef);
      return key || undefined;
    }
    if (instance.keyRef) return undefined;
    const entry = getProviderCatalogEntry(instance.catalogId);
    if (entry?.nativeVendor) return resolveApiKey(entry.nativeVendor, 0, env);
    return undefined;
  }

  /** 某实例的生效端点（行改写>目录端点，Vertex 模板填充）。 */
  callFor(instance: ProviderInstance) {
    return resolveInstanceCall(instance);
  }

  /**
   * 装配演进：默认实例能映射到网关原生供应商且凭据可得时给出
   * 路由；否则 undefined（装配回落 env 口径）。
   */
  defaultRoute(env: NodeJS.ProcessEnv = process.env):
    | { vendor: string; track: string; model: string; instanceId: string }
    | undefined {
    const instance = this.defaultInstanceId ? this.registry.get(this.defaultInstanceId) : undefined;
    if (!instance) return undefined;
    let call;
    try {
      call = resolveInstanceCall(instance);
    } catch {
      return undefined;
    }
    const spec = VENDOR_SPECS[call.vendor];
    if (!spec) return undefined;
    if (!spec.local && !this.keyForInstance(instance, env) && countApiKeys(call.vendor, env) === 0) {
      return undefined;
    }
    const entry = getProviderCatalogEntry(instance.catalogId);
    const preferred = entry?.preset?.model;
    const model = preferred && call.models.includes(preferred) ? preferred : call.models[0];
    if (!model) return undefined;
    return { vendor: call.vendor, track: call.track, model, instanceId: instance.id };
  }

  /** 网关 credentialResolver 适配：默认实例命中该 vendor 时供钥。 */
  credentialFor(vendor: string, env: NodeJS.ProcessEnv = process.env): readonly string[] | undefined {
    const route = this.defaultRoute(env);
    if (!route || route.vendor !== vendor) return undefined;
    const instance = this.registry.get(route.instanceId);
    if (!instance) return undefined;
    const key = this.keyForInstance(instance, env);
    return key ? [key] : undefined;
  }

  private resanitizeSlots(): void {
    for (const providerId of Object.keys(this.slots)) {
      const clean = this.sanitizeFor(providerId, this.slots[providerId]);
      if (!clean || Object.values(clean).every((value) => value === "")) delete this.slots[providerId];
      else this.slots[providerId] = clean;
    }
  }

  private flushDefaults(): void {
    mkdirSync(dirname(this.defaultsPath), { recursive: true });
    const payload: ProviderDefaultsFile = {
      version: 1,
      ...(this.defaultInstanceId ? { defaultInstanceId: this.defaultInstanceId } : {}),
      slots: this.slots,
    };
    const tmp = `${this.defaultsPath}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    renameSync(tmp, this.defaultsPath);
  }
}
