// 工作区持久存文件（2026-11-23 框架批）：文件页把文件直存进
// 机器人工作区 inbox/ 的持久通道——与暂存上传（UploadStore，
// 30 分钟 TTL、内存索引）严格分开：本通道纯盘面、无索引、目录
// 即账本，框架重启不丢；落盘语义与 run 附件物化完全一致（清洗
// 名、同名同尺寸复用、同名异尺寸 -2/-3、永不覆盖），落盘函数
// 与 server-main 的 materializeUpload 共用同一实现
// （storeBytesInInbox），两路同名同尺寸命中同一 path。
//
// 口径（用户 2026-11-22 23:42 裁定）：
//   - 单文件上限 50MB，独立配置键，绝不继承暂存的
//     UPLOAD_MAX_BYTES（10MB 只管 TG 对话/暂存链）；
//   - per-user 配额 200MB 只是现阶段缺省值：做成可调配置，并
//     预留按订阅档位分档的取值结构（userQuotaTiers）；per-user
//     总量主闸在站点侧（站点才有 user→bots 全图），框架侧提供
//     本模块的配置解析/档位解析器＋per-tenant 后备闸兜底；
//   - 计量按存量现查（扫盘面实际字节），与暂存流量账严禁混账：
//     usage 只报本根盘面存量，字段独立（storedBytes/storedFiles）。
// 后备闸：per-tenant 根存量硬顶 500MB、inbox 文件数 400（单
// 目录列表上限 500 留余量），与站点主闸并存、取先到者。

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  classifyAttachment,
  cleanAttachmentName,
  safeUploadMime,
  type AttachmentClassification,
} from "./uploads.js";
import { WorkspaceBrowser, WorkspacePathError } from "./workspace-browser.js";

export interface WorkspacePersistConfig {
  /** 单文件上限（字节）：持久通道独立取值，缺省 50MB。 */
  maxFileBytes: number;
  /** per-tenant 根存量硬顶（字节）：框架后备闸，缺省 500MB。 */
  tenantCapBytes: number;
  /** inbox 文件数上限（每 bot）：缺省 400。 */
  botFileLimit: number;
  /** per-user 存量配额缺省档（字节）：缺省 200MB，现阶段值、可调。 */
  userQuotaBytes: number;
  /**
   * per-user 配额的订阅档位表（档位名→字节）：为按档位分档放大
   * 预留的口径——v1 只实现缺省档，档位表解析与解析器就位，站点
   * 主闸接档位时直接取 resolveWorkspaceUserQuotaBytes 的结果。
   */
  userQuotaTiers: Record<string, number>;
}

export const WORKSPACE_PERSIST_DEFAULTS: WorkspacePersistConfig = {
  maxFileBytes: 50 * 1024 * 1024,
  tenantCapBytes: 500 * 1024 * 1024,
  botFileLimit: 400,
  userQuotaBytes: 200 * 1024 * 1024,
  userQuotaTiers: {},
};

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.floor(value);
}

/**
 * 从 env 解析持久通道配置（AF_WORKSPACE_PERSIST_* /
 * AF_WORKSPACE_TENANT_CAP_BYTES / AF_WORKSPACE_BOT_FILE_LIMIT /
 * AF_WORKSPACE_USER_QUOTA_*）。坏值回落缺省并经 onWarn 响亮告警
 * （与 AF_WHISPER_TIMEOUT_MS 的解析纪律同例：不静默吞配置错误）。
 */
export function workspacePersistConfigFromEnv(
  env: Record<string, string | undefined>,
  onWarn: (message: string) => void = () => {},
): WorkspacePersistConfig {
  const config: WorkspacePersistConfig = {
    ...WORKSPACE_PERSIST_DEFAULTS,
    userQuotaTiers: {},
  };
  const numericKeys: [string, keyof WorkspacePersistConfig][] = [
    ["AF_WORKSPACE_PERSIST_MAX_FILE_BYTES", "maxFileBytes"],
    ["AF_WORKSPACE_TENANT_CAP_BYTES", "tenantCapBytes"],
    ["AF_WORKSPACE_BOT_FILE_LIMIT", "botFileLimit"],
    ["AF_WORKSPACE_USER_QUOTA_BYTES", "userQuotaBytes"],
  ];
  for (const [envKey, field] of numericKeys) {
    const raw = env[envKey];
    if (raw === undefined) continue;
    const parsed = parsePositiveInt(raw);
    if (parsed === undefined) {
      onWarn(
        `${envKey}="${raw}" is not a positive number; falling back to the workspace persist default (${String(WORKSPACE_PERSIST_DEFAULTS[field])})`,
      );
      continue;
    }
    (config[field] as number) = parsed;
  }
  const tiersRaw = env.AF_WORKSPACE_USER_QUOTA_TIERS;
  if (tiersRaw !== undefined && tiersRaw.trim()) {
    try {
      const parsed = JSON.parse(tiersRaw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      const tiers: Record<string, number> = {};
      for (const [tier, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
          throw new Error(`tier "${tier}" is not a positive byte count`);
        }
        tiers[tier] = Math.floor(value);
      }
      config.userQuotaTiers = tiers;
    } catch (error) {
      onWarn(
        `AF_WORKSPACE_USER_QUOTA_TIERS is not a valid tier→bytes JSON map (${error instanceof Error ? error.message : String(error)}); ignoring the tier table`,
      );
    }
  }
  return config;
}

/** per-user 配额解析：命中档位表用档位值，未命中/未给档位回缺省档。 */
export function resolveWorkspaceUserQuotaBytes(
  config: WorkspacePersistConfig,
  tier?: string,
): number {
  if (tier && Object.prototype.hasOwnProperty.call(config.userQuotaTiers, tier)) {
    return config.userQuotaTiers[tier]!;
  }
  return config.userQuotaBytes;
}

export type WorkspaceWriterErrorCode =
  | "upload-too-large"
  | "workspace-quota"
  | "workspace-file-count"
  | "workspace-not-file"
  | "not-found";

export class WorkspaceWriterError extends Error {
  readonly code: WorkspaceWriterErrorCode;
  readonly status: number;
  readonly cap?: number;

  constructor(code: WorkspaceWriterErrorCode, status: number, message: string, cap?: number) {
    super(message);
    this.code = code;
    this.status = status;
    if (cap !== undefined) this.cap = cap;
  }
}

/**
 * 共享落盘（与 materializeUpload 合一的实现）：字节落进 inbox，
 * 清洗名、同名同尺寸视为同一文件直接复用、同名异尺寸加 -2/-3
 * 序号、永不覆盖既有文件。返回最终文件名与是否复用既有文件。
 */
export function storeBytesInInbox(
  inboxAbs: string,
  name: string,
  bytes: Buffer,
): { fileName: string; reused: boolean } {
  mkdirSync(inboxAbs, { recursive: true });
  const clean = cleanAttachmentName(name);
  const dot = clean.lastIndexOf(".");
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : "";
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? clean : `${stem}-${n}${ext}`;
    const abs = join(inboxAbs, candidate);
    try {
      writeFileSync(abs, bytes, { flag: "wx" });
      return { fileName: candidate, reused: false };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      /* loop114: same name + same SIZE was treated as the same
         file — uploading BBBB over AAAA reported success and
         silently kept AAAA. Reuse only on identical bytes, and
         never through a symlink (lstat, regular file only): a
         planted link named like the upload was "reused" and the
         new bytes discarded. */
      try {
        const st = lstatSync(abs);
        if (st.isFile() && st.size === bytes.length && readFileSync(abs).equals(bytes)) {
          return { fileName: candidate, reused: true };
        }
      } catch { /* unreadable candidate: fall through to -n */ }
    }
  }
}

export interface WorkspaceStoredFile {
  /** 相对工作区根的路径（恒在 inbox/ 下）。 */
  path: string;
  name: string;
  size: number;
  mime: string;
  classification: AttachmentClassification;
  /** 同名同尺寸重传命中既有文件（未重复落盘、未重复占量）。 */
  reused: boolean;
}

export interface WorkspaceUsage {
  /** 本根盘面存量（字节）——与暂存流量账无关的独立计量。 */
  storedBytes: number;
  /** 本根盘面文件数（全根递归）。 */
  storedFiles: number;
  /** inbox/ 内的文件数（文件数闸的计量面）。 */
  inboxFiles: number;
  /** 遍历触顶截断（条数/深度上限），数字为下限估计。 */
  truncated: boolean;
  quota: {
    maxFileBytes: number;
    tenantCapBytes: number;
    botFileLimit: number;
    /** per-user 缺省档（站点主闸求和判闸的参照值，随 usage 一并给）。 */
    userQuotaBytes: number;
  };
}

const MAX_USAGE_ENTRIES = 20_000;
const MAX_USAGE_DEPTH = 32;

export interface WorkspaceWriterHooks {
  onStored?: (file: WorkspaceStoredFile) => void;
  onDeleted?: (info: { path: string; size: number }) => void;
}

/**
 * per-actor 工作区写面：根由装配按 actor 定死（租户根或缺省根），
 * 请求参数定不了根。写只落 inbox/（不收 path）；删经
 * WorkspaceBrowser.resolveInside 复验（与读面同一套防穿越）。
 */
export class WorkspaceWriter {
  readonly root: string;
  readonly config: WorkspacePersistConfig;
  private readonly browser: WorkspaceBrowser;
  private readonly hooks: WorkspaceWriterHooks;

  constructor(
    root: string,
    config: WorkspacePersistConfig,
    hooks: WorkspaceWriterHooks = {},
    browser?: WorkspaceBrowser,
  ) {
    this.root = root;
    this.config = config;
    this.hooks = hooks;
    this.browser = browser ?? new WorkspaceBrowser(root);
  }

  private get inboxAbs(): string {
    return join(this.root, "inbox");
  }

  /** inbox 内现有文件数（只计普通文件条目）。 */
  inboxFileCount(): number {
    if (!existsSync(this.inboxAbs)) return 0;
    let count = 0;
    for (const name of readdirSync(this.inboxAbs)) {
      try {
        if (lstatSync(join(this.inboxAbs, name)).isFile()) count++;
      } catch {
        /* 悬空条目跳过 */
      }
    }
    return count;
  }

  /** 全根递归存量现查：不跟随符号链接，条数/深度触顶置 truncated。 */
  usage(): WorkspaceUsage {
    let bytes = 0;
    let files = 0;
    let seen = 0;
    let truncated = false;
    const walk = (dir: string, depth: number): void => {
      if (truncated) return;
      if (depth > MAX_USAGE_DEPTH) {
        truncated = true;
        return;
      }
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return;
      }
      for (const name of names) {
        if (seen >= MAX_USAGE_ENTRIES) {
          truncated = true;
          return;
        }
        seen++;
        const abs = join(dir, name);
        let stats;
        try {
          stats = lstatSync(abs);
        } catch {
          continue;
        }
        if (stats.isDirectory()) {
          walk(abs, depth + 1);
        } else if (stats.isFile()) {
          files++;
          bytes += stats.size;
        }
      }
    };
    if (existsSync(this.root)) walk(this.root, 0);
    return {
      storedBytes: bytes,
      storedFiles: files,
      inboxFiles: this.inboxFileCount(),
      truncated,
      quota: {
        maxFileBytes: this.config.maxFileBytes,
        tenantCapBytes: this.config.tenantCapBytes,
        botFileLimit: this.config.botFileLimit,
        userQuotaBytes: this.config.userQuotaBytes,
      },
    };
  }

  /**
   * 持久存入 inbox/。闸序：单文件上限（413）→ 同名同尺寸复用
   * （幂等，不占新量、不受文件数/存量闸拦）→ 文件数闸（429）→
   * 租户存量后备闸（429）→ 落盘。
   */
  store(input: { name: string; mime?: string; bytes: Buffer }): WorkspaceStoredFile {
    const { bytes } = input;
    /* loop114: a non-Buffer slipped past the length cap with a
       character count and wrote as text. */
    if (!Buffer.isBuffer(bytes)) {
      throw new WorkspaceWriterError("upload-too-large", 400, "bytes must be a Buffer");
    }
    if (bytes.length > this.config.maxFileBytes) {
      throw new WorkspaceWriterError(
        "upload-too-large",
        413,
        `file exceeds the ${this.config.maxFileBytes} byte persistent-store cap (${bytes.length} bytes)`,
        this.config.maxFileBytes,
      );
    }
    const clean = cleanAttachmentName(input.name);
    // 复用预检：清洗名本体已在 inbox 且同尺寸＝同一文件，直接回
    // 既有条目（与 storeBytesInInbox 的 n=1 语义一致）。
    const existingAbs = join(this.inboxAbs, clean);
    /* loop114: identical-bytes reuse only (see storeBytesInInbox);
       a same-size different file must land as -2, not vanish. */
    let identical = false;
    try {
      const st = lstatSync(existingAbs);
      identical = st.isFile() && st.size === bytes.length &&
        readFileSync(existingAbs).equals(bytes);
    } catch { identical = false; }
    if (identical) {
      const reused: WorkspaceStoredFile = {
        path: `inbox/${clean}`,
        name: clean,
        size: bytes.length,
        mime: safeUploadMime(input.mime),
        classification: classifyAttachment(clean, input.mime),
        reused: true,
      };
      this.hooks.onStored?.(reused);
      return reused;
    }
    if (this.inboxFileCount() >= this.config.botFileLimit) {
      throw new WorkspaceWriterError(
        "workspace-file-count",
        429,
        `inbox already holds ${this.config.botFileLimit} files`,
        this.config.botFileLimit,
      );
    }
    const usage = this.usage();
    if (usage.storedBytes + bytes.length > this.config.tenantCapBytes) {
      throw new WorkspaceWriterError(
        "workspace-quota",
        429,
        `workspace stored bytes ${usage.storedBytes} + ${bytes.length} exceed the ${this.config.tenantCapBytes} byte tenant cap`,
        this.config.tenantCapBytes,
      );
    }
    const landed = storeBytesInInbox(this.inboxAbs, input.name, bytes);
    const stored: WorkspaceStoredFile = {
      path: `inbox/${landed.fileName}`,
      name: landed.fileName,
      size: bytes.length,
      mime: safeUploadMime(input.mime),
      classification: classifyAttachment(landed.fileName, input.mime),
      reused: landed.reused,
    };
    this.hooks.onStored?.(stored);
    return stored;
  }

  /**
   * 删除一个文件（v1 只删文件不删目录）。路径经读面同一套
   * resolveInside(mustExist=true) 复验：穿越/符号链接跳出回
   * WorkspacePathError（调用方映射 400 workspace-path）；查无
   * 404 not-found；目标是目录 400 workspace-not-file。
   */
  remove(rel: string): { deleted: string; size: number } {
    let abs: string;
    try {
      abs = this.browser.resolveInside(rel, true);
    } catch (error) {
      if (error instanceof WorkspacePathError && error.message === "path does not exist") {
        throw new WorkspaceWriterError("not-found", 404, `no such workspace file: ${rel}`);
      }
      throw error;
    }
    const stats = statSync(abs);
    if (!stats.isFile()) {
      throw new WorkspaceWriterError(
        "workspace-not-file",
        400,
        `only files can be deleted, not directories: ${rel}`,
      );
    }
    const size = stats.size;
    rmSync(abs, { force: true });
    const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
    this.hooks.onDeleted?.({ path: clean, size });
    return { deleted: clean, size };
  }

  /** 落盘字节直读（测试与内部核对用；对外读面走 WorkspaceBrowser）。 */
  readStored(rel: string): Buffer {
    return readFileSync(this.browser.resolveInside(rel, true));
  }
}
