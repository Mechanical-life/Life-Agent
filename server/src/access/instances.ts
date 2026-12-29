// 供应商实例注册表（同家多行，T-26 转交项）：目录条目是「一家」
// 的事实（catalog-data），实例是用户实际配置的一行——同一家可以
// 并存多行（不同 key 引用、不同端点改写、不同标签），每行有唯一
// 实例 id。框架其余面（网关链、槽位指派）按实例 id 引用一行，
// 不再按 vendor 独占。此前全框架按 vendor/track 键控，一家只能
// 一行，本模块补上实例层。
//
// 凭据纪律：实例只记 keyRef（保险库/env 引用），永不记明文；
// 千帆 appid 是实例标识（非密钥），随实例存并在解析时落成请求头。

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getProviderCatalogEntry } from "./catalog-data.js";

export interface ProviderInstance {
  /** 实例唯一 id（多行的键）：字母/数字开头，其后可含 . _ -。 */
  id: string;
  /** 目录条目 id（多行共享同一 catalogId）。 */
  catalogId: string;
  /** 面向用户的行标签（如「千帆·生产」「千帆·测试」）。 */
  label: string;
  /** 端点改写（自托管/代理）；缺席用目录端点。 */
  baseUrl?: string;
  /** 凭据引用（保险库条目名或 env 引用）；永不是明文密钥。 */
  keyRef?: string;
  /** 百度千帆应用 id：解析时落成 `appid` 请求头（T-26 转交项 3）。 */
  appid?: string;
  /** Vertex AI 项目 id（端点模板 {project} 填充）。 */
  project?: string;
  /** Vertex AI 区域（端点模板 {location} 填充）。 */
  location?: string;
  /** 本行可用的模型清单改写；缺席用目录种子清单。 */
  models?: readonly string[];
}

export class ProviderInstanceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ProviderInstanceError";
    this.code = code;
  }
}

const INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** project/location 进端点模板路径段：只认标识形状，防 ../?#@ 改写端点。 */
const TEMPLATE_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * 实例端点形状（loopcont27）：http/https、无内嵌凭据、无
 * query/fragment（拼址 `${base}${path}` 会把路径吞进查询串）；
 * Vertex 模板占位 {project}/{location} 允许，其余花括号拒绝；
 * 尾随斜杠剥除归一。返回归一值，非法抛 invalid-instance-field。
 */
export function normalizeInstanceBaseUrl(id: string, raw: string): string {
  const value = raw.trim();
  if (value.length > 2048) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "baseUrl" is too long`,
    );
  }
  const probe = value.replaceAll("{project}", "project").replaceAll("{location}", "location");
  if (probe.includes("{") || probe.includes("}")) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "baseUrl" contains an unknown template placeholder`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(probe);
  } catch {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "baseUrl" is not a valid URL`,
    );
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "baseUrl" must be an http(s) URL without embedded credentials, query or fragment`,
    );
  }
  return value.replace(/\/+$/, "");
}

export function validateProviderInstance(input: ProviderInstance): ProviderInstance {
  if (!input || typeof input !== "object") {
    throw new ProviderInstanceError("invalid-instance", "provider instance must be an object");
  }
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!INSTANCE_ID_PATTERN.test(id) || id.length > 128) {
    throw new ProviderInstanceError(
      "invalid-instance-id",
      `provider instance id "${input.id}" is not usable — start with a letter or digit; letters, digits, ".", "_" and "-" after that`,
    );
  }
  const catalogId = typeof input.catalogId === "string" ? input.catalogId.trim() : "";
  if (!getProviderCatalogEntry(catalogId)) {
    throw new ProviderInstanceError(
      "unknown-catalog",
      `provider instance "${id}" points at unknown catalog entry "${input.catalogId}" — add the row from the provider catalog`,
    );
  }
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || label.length > 200 || /[\u0000-\u001f\u007f]/.test(label)) {
    throw new ProviderInstanceError("invalid-label", `provider instance "${id}" needs a label`);
  }
  const out: ProviderInstance = { id, catalogId, label };
  for (const field of ["baseUrl", "keyRef", "appid", "project", "location"] as const) {
    const value = input[field];
    if (value !== undefined) {
      if (typeof value !== "string" || !value.trim()) {
        throw new ProviderInstanceError(
          "invalid-instance-field",
          `provider instance "${id}" field "${field}" must be a non-empty string when present`,
        );
      }
      out[field] = value.trim();
    }
  }
  if (out.baseUrl !== undefined) out.baseUrl = normalizeInstanceBaseUrl(id, out.baseUrl);
  // loopcont27: provider:<id> 形 keyRef 只许指向本行——此前一行可
  // 借另一行的保险库钥打自己的端点（跨实例串钥）；vault:/env 类
  // 通用引用形态保留（provider-config 只消费 provider: 前缀）。
  if (out.keyRef?.startsWith("provider:") && out.keyRef !== `provider:${id}`) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "keyRef" must reference its own vault entry`,
    );
  }
  if (out.keyRef !== undefined && (out.keyRef.length > 256 || /\s/.test(out.keyRef))) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "keyRef" is not a usable reference`,
    );
  }
  for (const field of ["project", "location"] as const) {
    if (out[field] !== undefined && !TEMPLATE_SEGMENT_PATTERN.test(out[field]!)) {
      throw new ProviderInstanceError(
        "invalid-instance-field",
        `provider instance "${id}" field "${field}" must be a plain identifier (it is substituted into the endpoint URL)`,
      );
    }
  }
  if (out.appid !== undefined && (out.appid.length > 256 || /[\s\u0000-\u001f\u007f]/.test(out.appid))) {
    throw new ProviderInstanceError(
      "invalid-instance-field",
      `provider instance "${id}" field "appid" must not contain whitespace (it becomes a request header)`,
    );
  }
  if (input.models !== undefined) {
    if (
      !Array.isArray(input.models) ||
      input.models.length > 512 ||
      input.models.some(
        (m) => typeof m !== "string" || !m.trim() || m.trim().length > 512 || /[\u0000-\u001f\u007f]/.test(m),
      )
    ) {
      throw new ProviderInstanceError(
        "invalid-instance-field",
        `provider instance "${id}" field "models" must be an array of non-empty model ids`,
      );
    }
    // loopcont27: 去重定序——重复型号此前进模型清单/槽位面重复出现。
    out.models = [...new Set(input.models.map((m) => (m as string).trim()))];
  }
  return out;
}

/** 实例存储注入面：装配侧决定落盘位置与时机。 */
export interface ProviderInstanceStore {
  loadAll(): Promise<ProviderInstance[]>;
  saveAll(instances: readonly ProviderInstance[]): Promise<void>;
}

export class InMemoryProviderInstanceStore implements ProviderInstanceStore {
  private rows: ProviderInstance[];
  constructor(initial: readonly ProviderInstance[] = []) {
    this.rows = [...initial];
  }
  async loadAll(): Promise<ProviderInstance[]> {
    return [...this.rows];
  }
  async saveAll(instances: readonly ProviderInstance[]): Promise<void> {
    this.rows = [...instances];
  }
}

/** 文件存储：单个 JSON 数组文件（原子性由装配侧的写入时机保证，本面只做整表替换）。 */
export class FileProviderInstanceStore implements ProviderInstanceStore {
  private readonly filePath: string;
  constructor(dir: string) {
    this.filePath = join(dir, "provider-instances.json");
  }
  async loadAll(): Promise<ProviderInstance[]> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    // loopcont27: 非数组此前回 []，下一次 saveAll 就把整表静默清掉；
    // 形状不对响亮抛，宁可配置面打不开也不丢全部实例。
    if (!Array.isArray(parsed)) {
      throw new ProviderInstanceError(
        "invalid-instance-store",
        `provider instance store at ${this.filePath} is not a JSON array`,
      );
    }
    const out: ProviderInstance[] = [];
    const seen = new Set<string>();
    for (const row of parsed) {
      try {
        const valid = validateProviderInstance(row as ProviderInstance);
        // loopcont27: 重复 id 行此前让 Registry 构造整表抛错；坏行
        // 宽容口径下首行胜、后行跳过。
        if (seen.has(valid.id)) continue;
        seen.add(valid.id);
        out.push(valid);
      } catch {
        // 坏行跳过（与浏览器时间线坏行宽容同口径）：一行脏数据不拖垮整表。
      }
    }
    return out;
  }
  async saveAll(instances: readonly ProviderInstance[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    // loopcont27: 原子写（tmp+rename，0600）——此前直写截断，崩溃/
    // 并发写会把整表打成半截 JSON，下次打开全表不可用。
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(instances, null, 2), { encoding: "utf8", mode: 0o600 });
    await rename(tmp, this.filePath);
  }
}

/**
 * 实例注册表：多行并存的单一关口。add 时校验＋查重（同 id 拒绝，
 * 同 catalogId 任意多行）；remove 后 id 可复用。
 */
export class ProviderInstanceRegistry {
  private readonly byId = new Map<string, ProviderInstance>();

  constructor(initial: readonly ProviderInstance[] = []) {
    for (const instance of initial) this.add(instance);
  }

  static async open(store: ProviderInstanceStore): Promise<ProviderInstanceRegistry> {
    return new ProviderInstanceRegistry(await store.loadAll());
  }

  async persistTo(store: ProviderInstanceStore): Promise<void> {
    await store.saveAll(this.list());
  }

  add(input: ProviderInstance): ProviderInstance {
    const instance = validateProviderInstance(input);
    if (this.byId.has(instance.id)) {
      throw new ProviderInstanceError(
        "duplicate-instance-id",
        `provider instance id "${instance.id}" already exists — give the new row its own id (rows of the same provider share the catalog entry, not the id)`,
      );
    }
    this.byId.set(instance.id, instance);
    return instance;
  }

  get(id: string): ProviderInstance | undefined {
    return this.byId.get(id);
  }

  /** 全部行；给定 catalogId 时只回该家的行（多行形态的读面）。 */
  list(catalogId?: string): ProviderInstance[] {
    const all = [...this.byId.values()];
    return catalogId ? all.filter((row) => row.catalogId === catalogId) : all;
  }

  remove(id: string): boolean {
    return this.byId.delete(id);
  }

  get size(): number {
    return this.byId.size;
  }
}

export interface ResolvedInstanceCall {
  instanceId: string;
  catalogId: string;
  /** 网关适配器键的 vendor 段：原生 vendor 优先，否则目录 id 本身（装配侧按此键登记兼容适配器）。 */
  vendor: string;
  track: "chat";
  baseUrl: string;
  keyRef?: string;
  /** 实例级请求头（现行只有千帆 appid；装配侧原样放进 ChainEntry.headers）。 */
  headers: Record<string, string>;
  models: readonly string[];
}

/**
 * 实例 → 一次可调用的解析：端点（行改写 > 目录端点；Vertex 模板以
 * 行内 project/location 填充，填不满响亮报错）、请求头（appid）、
 * 模型清单（行改写 > 目录种子）。
 */
export function resolveInstanceCall(instance: ProviderInstance): ResolvedInstanceCall {
  const valid = validateProviderInstance(instance);
  const entry = getProviderCatalogEntry(valid.catalogId)!;
  let baseUrl = valid.baseUrl ?? entry.baseUrl;
  if (baseUrl.includes("{") || baseUrl.includes("}")) {
    baseUrl = baseUrl
      .replaceAll("{project}", encodeURIComponent(valid.project ?? ""))
      .replaceAll("{location}", encodeURIComponent(valid.location ?? ""));
    if (!valid.project || !valid.location || baseUrl.includes("{") || baseUrl.includes("}")) {
      throw new ProviderInstanceError(
        "endpoint-incomplete",
        `provider instance "${valid.id}" (${valid.catalogId}) endpoint needs a project and a location — set them on the row or give the row a full baseUrl override`,
      );
    }
  }
  if (!baseUrl) {
    throw new ProviderInstanceError(
      "endpoint-missing",
      `provider instance "${valid.id}" (${valid.catalogId}) has no endpoint — set a baseUrl on the row`,
    );
  }
  const headers: Record<string, string> = {};
  if (valid.appid) headers.appid = valid.appid;
  return {
    instanceId: valid.id,
    catalogId: valid.catalogId,
    vendor: entry.nativeVendor ?? entry.id,
    track: "chat",
    baseUrl,
    ...(valid.keyRef !== undefined ? { keyRef: valid.keyRef } : {}),
    headers,
    models: valid.models ?? entry.models,
  };
}
