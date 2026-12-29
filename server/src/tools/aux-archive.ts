// 辅助模块 A4 增量去重账本（T-84 批四十七，设计 §二 F3/§四）：
// 批量采集的唯一自有持久状态——已采条目（归一 URL＋内容哈希）
// 跨批留存，下一批同 URL 直接跳过。落盘纪律与技能/包名册同形：
// 落 `data/aux-archive.json`（与 data/skills.json、data/packages
// .json、data/botmail.json 同级，备份迁移须一并带走）；整表原子
// 替换（临时文件＋rename）；文件不存在＝空账首启；存在但解析/
// 校验不过一律响亮抛错、拒绝带病启动（fail-closed）。每次记账
// 后经 onPersist 整表落盘（写失败由装配侧记录，内存账本不回滚，
// 下一次记账整表重写自愈，与名册一致性取舍相同）。

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { cleanAuxLine83OrNull as clean83, normalizeAuxUrl } from "./aux-fetch.js"; /* D118 */
import { errorMessage } from "../runtime/value-checks.js"; /* D184 */
import { nowIso } from "../runtime/now-iso.js"; /* D189 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { dateParse } from "../runtime/date-parse.js"; /* D215 */
import { includesBackslash } from "../runtime/includes-backslash.js"; /* D302 */
import { toStringThirtySix } from "../runtime/to-string-thirty-six.js"; /* D309 */

export interface AuxArchiveEntry {
  /** 归一后的 URL（账本主键）。 */
  url: string;
  /** 内容指纹（sha256 hex）：网页件＝抽取正文哈希，视频件＝归一元数据哈希。 */
  contentHash: string;
  /** 平台 id（平台表命中时）；通用网页为 null。 */
  platformId: string | null;
  /** 条目标题（网页标题/视频标题，缺失为 null）。 */
  title: string | null;
  /** 获取路径：web＝F1 网页获取，video＝F2 外部件元数据/字幕。 */
  route: "web" | "video";
  /** 产物在 actor 工作区内的相对路径（落盘时）；未落盘为 undefined。 */
  savedPath?: string;
  /** 首次采到的时刻（ISO）。 */
  fetchedAt: string;
}

export interface AuxArchiveSnapshot {
  version: 1;
  entries: AuxArchiveEntry[];
}

function ledgerKey(rawUrl: string): string {
  try {
    return normalizeAuxUrl(rawUrl);
  } catch {
    return String(rawUrl).trim();
  }
}

/* loop83: record()/restore used to accept anything (bad hash, object
   title, javascript: URL, ../../ savedPath, junk date) and persist it,
   after which loadAuxArchiveLedger fail-closed refused to start — one
   dirty video title could brick the ledger. Validate at the door,
   normalize the URL key (credentials stripped, tracking params gone,
   so utm variants dedupe), and hand out copies so callers cannot
   poison the in-memory ledger through a returned reference. */
/* D118: clean83 收口 aux-fetch cleanAuxLine83OrNull (null 口径不变)。 */
function ledgerUrl83(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2048) return null;
  try {
    const normalized = normalizeAuxUrl(raw);
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return normalized;
  } catch {
    return null;
  }
}
function safeSavedPath83(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 512) return null;
  if (raw.startsWith("/") || includesBackslash(raw, "\\") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw.split("/").some((seg) => seg === ".." || seg === "")) return null;
  return raw;
}
function validDate83(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 64) return null;
  const at = dateParse(raw);
  return Number.isFinite(at) ? isoFromMs(at) : null;
}

function validateEntry(raw: unknown, index: number): AuxArchiveEntry {
  const fail = (why: string): never => {
    throw new Error(`AuxArchiveLedger: persisted entry #${index} is invalid (${why}); refusing to start with a corrupt archive ledger`);
  };
  if (!raw || typeof raw !== "object") fail("not an object");
  const record = raw as Record<string, unknown>;
  const url = ledgerUrl83(record.url);
  if (!url) fail("url is not a usable http(s) URL");
  if (typeof record.contentHash !== "string" || !/^[0-9a-f]{64}$/.test(record.contentHash)) fail("contentHash is not a sha256 hex digest");
  if (record.platformId !== null && (typeof record.platformId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(record.platformId))) fail("platformId must be a short id or null");
  if (record.title !== null && typeof record.title !== "string") fail("title must be a string or null");
  if (record.route !== "web" && record.route !== "video") fail("route must be web|video");
  const savedPath = record.savedPath === undefined ? undefined : safeSavedPath83(record.savedPath);
  if (record.savedPath !== undefined && !savedPath) fail("savedPath must be a safe relative path");
  const fetchedAt = validDate83(record.fetchedAt);
  if (!fetchedAt) fail("fetchedAt is not a valid date");
  return {
    url: url as string,
    contentHash: record.contentHash as string,
    platformId: record.platformId as string | null,
    title: clean83(record.title, 300),
    route: record.route as "web" | "video",
    ...(savedPath ? { savedPath } : {}),
    fetchedAt: fetchedAt as string,
  };
}

export class AuxArchiveLedger {
  private entries = new Map<string, AuxArchiveEntry>();
  private readonly onPersist: ((ledger: AuxArchiveLedger) => void) | undefined;

  constructor(options: { onPersist?: (ledger: AuxArchiveLedger) => void } = {}) {
    this.onPersist = typeof options?.onPersist === "function" ? options.onPersist : undefined;
  }

  get size(): number {
    return this.entries.size;
  }

  /** 已采判定：入参可为原始或归一 URL（内部统一归一后查）。 */
  get(rawUrl: string): AuxArchiveEntry | undefined {
    if (typeof rawUrl !== "string") return undefined;
    const hit = this.entries.get(ledgerKey(rawUrl));
    return hit ? { ...hit } : undefined;
  }

  has(rawUrl: string): boolean {
    return this.get(rawUrl) !== undefined;
  }

  /**
   * 记账：同 URL 已有条目时保留首次 fetchedAt、更新哈希/标题/
   * 路径（refresh 重采的语义）；记账后触发 onPersist 整表落盘。
   */
  record(input: Omit<AuxArchiveEntry, "url" | "fetchedAt"> & { url: string; fetchedAt?: string }): AuxArchiveEntry {
    const refuse = (why: string): never => {
      throw new Error(`AuxArchiveLedger: record refused (${why})`);
    };
    if (!input || typeof input !== "object") refuse("not an object");
    const key = ledgerUrl83(input.url);
    if (!key) refuse("url is not a usable http(s) URL");
    if (typeof input.contentHash !== "string" || !/^[0-9a-f]{64}$/.test(input.contentHash)) refuse("contentHash is not a sha256 hex digest");
    if (input.platformId !== null && (typeof input.platformId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(input.platformId))) refuse("platformId must be a short id or null");
    if (input.title !== null && typeof input.title !== "string") refuse("title must be a string or null");
    if (input.route !== "web" && input.route !== "video") refuse("route must be web|video");
    const savedPath = input.savedPath === undefined ? undefined : safeSavedPath83(input.savedPath);
    if (input.savedPath !== undefined && !savedPath) refuse("savedPath must be a safe relative path");
    const fetchedAt = input.fetchedAt === undefined ? undefined : validDate83(input.fetchedAt);
    if (input.fetchedAt !== undefined && !fetchedAt) refuse("fetchedAt is not a valid date");
    const existing = this.entries.get(key as string);
    const entry: AuxArchiveEntry = {
      url: key as string,
      contentHash: input.contentHash,
      platformId: input.platformId,
      title: clean83(input.title, 300),
      route: input.route,
      ...(savedPath ? { savedPath } : {}),
      fetchedAt: existing?.fetchedAt ?? fetchedAt ?? nowIso() /* D189 */,
    };
    this.entries.set(key as string, entry);
    this.onPersist?.(this);
    return { ...entry };
  }

  list(): AuxArchiveEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  snapshot(): AuxArchiveSnapshot {
    return { version: 1, entries: this.list() };
  }

  /** 全量恢复（载入面专用）：形状/哈希任一不符响亮抛错；不触发 onPersist（载入不是变更）。 */
  restoreFrom(snapshot: AuxArchiveSnapshot): void {
    if (!snapshot || typeof snapshot !== "object" || snapshot.version !== 1 || !Array.isArray(snapshot.entries)) {
      throw new Error("AuxArchiveLedger: persisted archive ledger has an unsupported shape; refusing to start with a corrupt archive ledger");
    }
    const restored = new Map<string, AuxArchiveEntry>();
    snapshot.entries.forEach((raw, index) => {
      const entry = validateEntry(raw, index);
      if (restored.has(entry.url)) {
        throw new Error(`AuxArchiveLedger: persisted archive ledger lists ${entry.url} twice; refusing to start with a corrupt archive ledger`);
      }
      restored.set(entry.url, entry);
    });
    this.entries = restored;
  }
}

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistAuxArchiveLedger(filePath: string, ledger: AuxArchiveLedger): void {
  const snapshot = ledger.snapshot();
  // loop83: never write a ledger the loader would refuse at next start.
  snapshot.entries.forEach((entry, index) => validateEntry(entry, index));
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${toStringThirtySix(Date.now(), 36)}`;
  try {
    writeFileSync(tmp, prettyJson(snapshot), { encoding: "utf8", mode: 0o600 });
    renameSync(tmp, filePath);
  } finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * 载入账本：文件不存在返回空账（不建文件）；存在则解析＋全量
 * 校验，坏文件响亮抛错。onPersist 以 (ledger) 形参回传本实例，
 * 装配侧的落盘闭包不许在构造期引用未落定的绑定。
 */
export function loadAuxArchiveLedger(
  filePath: string,
  options: { onPersist?: (ledger: AuxArchiveLedger) => void } = {},
): AuxArchiveLedger {
  let wired: AuxArchiveLedger | undefined;
  const ledger = new AuxArchiveLedger({
    onPersist: () => {
      if (wired && typeof options?.onPersist === "function") options.onPersist(wired);
    },
  });
  wired = ledger;
  if (!existsSync(filePath)) return ledger;
  let text: string;
  try {
    if (statSync(filePath).size > 16 * 1024 * 1024) {
      throw new Error("file exceeds the 16MB ledger cap");
    }
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    throw new Error(
      `AuxArchiveLedger: persisted archive ledger at ${filePath} cannot be read (${errorMessage(error)}); refusing to start with a corrupt archive ledger`, /* D184 */
    );
  }
  let parsed: AuxArchiveSnapshot;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, "")) as AuxArchiveSnapshot;
  } catch (error) {
    throw new Error(
      `AuxArchiveLedger: persisted archive ledger at ${filePath} is not valid JSON (${errorMessage(error)}); refusing to start with a corrupt archive ledger`, /* D184 */
    );
  }
  ledger.restoreFrom(parsed);
  return ledger;
}
