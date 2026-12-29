// 更新获取通道（身体 B1）：把签名更新包「怎么到机器上」接在
// UpdateManager.applyUpdate 之前——update.ts 的签名更新链（验签/版本
// 线/装包 pending/启动 recover 对账/人工 rollback）已全齐，唯独获取
// 通道此前留形、包以进程内 UpdatePackage 对象交付；本文件定版 feed
// 协议并实现拉取、预检与交付，UpdateManager 仍不感知包从哪来。
//
// feed 协议（本批定版）：
//   GET {feedBase}/feed-{ring}.json
//     → { format: 1, product: "botwork", version, issuedAt,
//         manifest, signature, package: { url, sha256, size } }
//   - manifest/signature 即目标 UpdatePackage 的清单与签名：客户端在
//     下载包本体之前即可预检版本与环（version/环定向都在 manifest
//     与 feed 顶层字段里），且下载后必须与包内 manifest/signature
//     逐字（stableStringify 深等）一致，不一致不装。
//   - package.url 相对 feedBase 解析（绝对 URL 亦按 URL 规则处理）；
//     包文件本体＝完整 UpdatePackage 的 JSON 字节；package.sha256 /
//     package.size 按包字节核（先核 size、再核 sha256、后解析）。
//   - feed.version ≤ 已安装版本时不下载包本体，直接回 up-to-date。
//
// checkAndApply() 结果口径：applied／rejected 透传 manager.applyUpdate
// 的裁决映射；网络与 feed 错误回 { status: "error", reason, stage }
// 不抛——但 manager 自身抛错（本地状态文件损坏等）照抛，不许伪装成
// 网络错误吞掉。留痕：成功拉取（包字节核验＋feed 对位通过）append
// "update/fetched"（version/sha256/size）；失败 append
// "update/fetch-failed"（reason/stage）。零新依赖（fetch/流读皆平台面）。

import { createHash } from "node:crypto";
import { isPlainObject } from "./is-plain-object.js"; /* D75 */
import { statfsSync } from "node:fs";
import type { EventLog } from "../kernel/event-log.js";
import { stableStringify } from "../tools/validate.js";
import {
  compareVersions,
  validateUpdateManifest,
  type UpdateManager,
  type UpdateManifest,
  type UpdatePackage,
  type UpdateRing,
  type UpdateSignature,
} from "./update.js";

/** feed 里包本体的引用：url 相对 feedBase 解析，sha256/size 按字节核。 */
export interface UpdateFeedPackageRef {
  url: string;
  sha256: string;
  size: number;
}

/** 定版 feed 文档形状（见文件头协议）。 */
export interface UpdateFeed {
  format: 1;
  product: "botwork";
  version: string;
  issuedAt: number;
  manifest: UpdateManifest;
  signature?: UpdateSignature;
  package: UpdateFeedPackageRef;
}

export type UpdateFetchResult =
  | { status: "up-to-date"; version: string }
  | { status: "applied"; from: string; to: string; signatureSkipped: boolean }
  | { status: "rejected"; code: string; reason: string }
  | { status: "error"; reason: string; stage: string };

export interface UpdateFetcherOptions {
  /** 交付目标：版本预检读其 currentInstalledVersion()，装包走其 applyUpdate()。 */
  manager: UpdateManager;
  /** feed 基地址，如 https://example.com/download/updates。 */
  feedBase: string;
  /**
   * 本机所属更新环；缺省 "own"——UpdateManager 未暴露 deviceRing 读法，
   * 获取通道无法从 manager 反读本机环，故在此独立给（装配侧应与
   * manager 的 deviceRing 传同一值）。
   */
  ring?: UpdateRing;
  /** fetch 实现注入（测试/代理面）；缺省 globalThis.fetch。 */
  fetchImpl?: typeof fetch;
  /** 单次请求超时（ms）；缺省 30_000。 */
  timeoutMs?: number;
  /** 包本体大小上限（字节，边读边卡）；缺省 64MB。 */
  maxPackageBytes?: number;
  /**
   * 安装根目录（磁盘预检用）：给定时装包前先核可用空间 ≥ 包字节 ×2
   * （落盘文件＋指针/状态写回的余量），不足回 error 不装；缺省不检。
   * 2026-11-29 Fable 复核采纳项。
   */
  installRoot?: string;
  /** 留痕事件日志；缺省不留痕（manager 自身的装包事件不受此影响）。 */
  log?: EventLog;
  /** 留痕所在会话；缺省 "runtime"。 */
  sessionId?: string;
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const FEED_KEYS = ["format", "product", "version", "issuedAt", "manifest", "signature", "package"] as const;
const PACKAGE_REF_KEYS = ["url", "sha256", "size"] as const;
const SIGNATURE_KEYS = ["signer", "algorithm", "value"] as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** feed 严校验：形状/product/format/版本对位/包引用，任一不过即抛（由调用方映射 error/stage=feed）。 */
function validateFeed(value: unknown): UpdateFeed {
  if (!isPlainObject(value)) {
    throw new Error("update feed must be a plain object");
  }
  for (const key of Object.keys(value)) {
    if (!(FEED_KEYS as readonly string[]).includes(key)) {
      throw new Error(`update feed has unknown key "${key}"`);
    }
  }
  if (value.format !== 1) {
    throw new Error(`update feed format must be 1, got ${String(value.format)}`);
  }
  if (value.product !== "botwork") {
    throw new Error(`update feed product must be "botwork", got ${String(value.product)}`);
  }
  if (typeof value.version !== "string" || !VERSION_PATTERN.test(value.version)) {
    throw new Error(`update feed version must match <num>.<num>.<num>, got ${String(value.version)}`);
  }
  if (typeof value.issuedAt !== "number" || !Number.isFinite(value.issuedAt) || value.issuedAt < 0) {
    throw new Error("update feed issuedAt must be a non-negative finite number");
  }
  const manifestVerdict = validateUpdateManifest(value.manifest);
  if (!manifestVerdict.ok) {
    throw new Error(`update feed manifest is invalid: ${manifestVerdict.issues.join("; ")}`);
  }
  if (manifestVerdict.manifest.version !== value.version) {
    throw new Error(
      `update feed version ${value.version} does not match manifest version ${manifestVerdict.manifest.version}`,
    );
  }
  if (value.signature !== undefined) {
    const signature = value.signature;
    if (!isPlainObject(signature)) {
      throw new Error("update feed signature must be a plain object");
    }
    for (const key of Object.keys(signature)) {
      if (!(SIGNATURE_KEYS as readonly string[]).includes(key)) {
        throw new Error(`update feed signature has unknown key "${key}"`);
      }
    }
    if (
      typeof signature.signer !== "string" ||
      !signature.signer ||
      signature.algorithm !== "ed25519" ||
      typeof signature.value !== "string" ||
      !signature.value
    ) {
      throw new Error("update feed signature block is malformed");
    }
  }
  if (!isPlainObject(value.package)) {
    throw new Error("update feed package must be a plain object");
  }
  for (const key of Object.keys(value.package)) {
    if (!(PACKAGE_REF_KEYS as readonly string[]).includes(key)) {
      throw new Error(`update feed package has unknown key "${key}"`);
    }
  }
  const pkg = value.package;
  if (typeof pkg.url !== "string" || !pkg.url) {
    throw new Error("update feed package.url must be a non-empty string");
  }
  if (typeof pkg.sha256 !== "string" || !SHA256_PATTERN.test(pkg.sha256)) {
    throw new Error("update feed package.sha256 must be 64 lowercase hex chars");
  }
  if (typeof pkg.size !== "number" || !Number.isInteger(pkg.size) || pkg.size < 0) {
    throw new Error("update feed package.size must be a non-negative integer");
  }
  return value as unknown as UpdateFeed;
}

export class UpdateFetcher {
  private readonly manager: UpdateManager;
  private readonly feedBase: string;
  private readonly ring: UpdateRing;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxPackageBytes: number;
  private readonly log: EventLog | undefined;
  private readonly sessionId: string;
  private readonly installRoot: string | undefined;

  constructor(options: UpdateFetcherOptions) {
    this.manager = options.manager;
    // 归一为带尾斜杠的基地址：feed 与 package.url 都相对它解析。
    this.feedBase = options.feedBase.endsWith("/") ? options.feedBase : `${options.feedBase}/`;
    this.ring = options.ring ?? "own";
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxPackageBytes = options.maxPackageBytes ?? 64 * 1024 * 1024;
    this.log = options.log;
    this.sessionId = options.sessionId ?? "runtime";
    this.installRoot = options.installRoot;
  }

  private emitFetched(version: string, sha256: string, size: number): void {
    this.log?.append(this.sessionId, "update/fetched", { version, sha256, size });
  }

  private emitFailed(reason: string, stage: string): void {
    this.log?.append(this.sessionId, "update/fetch-failed", { reason, stage });
  }

  private fail(reason: string, stage: string): UpdateFetchResult {
    this.emitFailed(reason, stage);
    return { status: "error", reason, stage };
  }

  /** 带超时的一次 GET；非 2xx 响亮抛错（由调用方按 stage 映射）。 */
  private async fetchBytes(url: string, maxBytes: number, label: string): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`${label} request to ${url} failed with HTTP ${response.status}`);
      }
      return await this.readBodyLimited(response, maxBytes, label);
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`${label} request to ${url} timed out after ${this.timeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 边读边卡大小上限：流式逐块累计，超限即中止，不把超限包整份读进内存再判。 */
  private async readBodyLimited(
    response: Response,
    maxBytes: number,
    label: string,
  ): Promise<Buffer> {
    const body = response.body as ReadableStream<Uint8Array> | null;
    if (body && typeof body.getReader === "function") {
      const reader = body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new Error(`${label} body exceeds the ${maxBytes}-byte limit`);
          }
          chunks.push(Buffer.from(value));
        }
      }
      return Buffer.concat(chunks);
    }
    // 注入的 fetch 实现可能没有流式 body：回落整读后同样卡上限。
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error(`${label} body exceeds the ${maxBytes}-byte limit`);
    }
    return buffer;
  }

  /**
   * 拉 feed → 版本预检 → 拉包 → 字节核 → feed 对位 → 交付装包。
   * 网络/feed 错误回 error 不抛；manager 自身抛错（本地状态损坏等）照抛。
   */
  async checkAndApply(): Promise<UpdateFetchResult> {
    // 1. 拉 feed 并严校验。
    let feed: UpdateFeed;
    try {
      const feedUrl = new URL(`feed-${this.ring}.json`, this.feedBase).toString();
      const feedBytes = await this.fetchBytes(feedUrl, this.maxPackageBytes, "update feed");
      let parsed: unknown;
      try {
        parsed = JSON.parse(feedBytes.toString("utf8"));
      } catch (error) {
        return this.fail(`update feed is not valid JSON: ${errorMessage(error)}`, "feed");
      }
      feed = validateFeed(parsed);
    } catch (error) {
      return this.fail(errorMessage(error), "feed");
    }

    // 2. 版本预检：feed 版本不高于已安装则不下载包本体。
    // currentInstalledVersion 的本地状态损坏抛错照抛（不在上一个 try 内）。
    const installed = this.manager.currentInstalledVersion();
    if (compareVersions(feed.version, installed) <= 0) {
      return { status: "up-to-date", version: installed };
    }
    if (feed.package.size > this.maxPackageBytes) {
      return this.fail(
        `update package size ${feed.package.size} exceeds the ${this.maxPackageBytes}-byte limit`,
        "package",
      );
    }

    // 3. 拉包本体（相对 feedBase 解析，边读边卡上限）。
    let pkgBytes: Buffer;
    try {
      const pkgUrl = new URL(feed.package.url, this.feedBase).toString();
      pkgBytes = await this.fetchBytes(pkgUrl, this.maxPackageBytes, "update package");
    } catch (error) {
      return this.fail(errorMessage(error), "package");
    }

    // 4. 字节核：size 与 sha256 任一不符回 error 并留痕，绝不解析装包。
    if (pkgBytes.length !== feed.package.size) {
      return this.fail(
        `update package size ${pkgBytes.length} does not match feed size ${feed.package.size}`,
        "package-verify",
      );
    }
    const sha256 = createHash("sha256").update(pkgBytes).digest("hex");
    if (sha256 !== feed.package.sha256) {
      return this.fail(
        `update package sha256 ${sha256} does not match feed sha256 ${feed.package.sha256}`,
        "package-verify",
      );
    }

    // 5. 解析包本体。
    let pkg: UpdatePackage;
    try {
      const parsed = JSON.parse(pkgBytes.toString("utf8")) as unknown;
      if (!isPlainObject(parsed)) {
        throw new Error("update package must be a plain object");
      }
      pkg = parsed as unknown as UpdatePackage;
    } catch (error) {
      return this.fail(`update package is not valid JSON: ${errorMessage(error)}`, "parse");
    }

    // 6. feed 对位：包内 manifest/signature 必须与 feed 逐字深等，不一致不装。
    if (stableStringify(pkg.manifest ?? null) !== stableStringify(feed.manifest)) {
      const reason = "update package manifest does not match the feed manifest";
      this.emitFailed(reason, "manifest-mismatch");
      return { status: "rejected", code: "feed-manifest-mismatch", reason };
    }
    if (stableStringify(pkg.signature ?? null) !== stableStringify(feed.signature ?? null)) {
      const reason = "update package signature does not match the feed signature";
      this.emitFailed(reason, "manifest-mismatch");
      return { status: "rejected", code: "feed-signature-mismatch", reason };
    }

    // 6.5 磁盘预检（给了 installRoot 才检）：装包要落一整份新版本目录，
    // 空间不足时半路失败会把安装根留在 pending 半成品状态——先拦。
    if (this.installRoot) {
      let freeBytes = Number.POSITIVE_INFINITY;
      try {
        const st = statfsSync(this.installRoot);
        freeBytes = st.bavail * st.bsize;
      } catch {
        freeBytes = Number.POSITIVE_INFINITY; // 探测不到不拦，装包自有报错面
      }
      const needBytes = pkgBytes.length * 2;
      if (freeBytes < needBytes) {
        return this.fail(
          `not enough free disk space to install update: need about ${needBytes} bytes, have ${freeBytes}`,
          "disk-preflight",
        );
      }
    }

    // 7. 成功拉取留痕后交付装包，裁决透传映射。
    this.emitFetched(feed.version, sha256, pkgBytes.length);
    const result = this.manager.applyUpdate(pkg);
    if (result.ok) {
      return {
        status: "applied",
        from: result.from,
        to: result.to,
        signatureSkipped: result.signatureSkipped,
      };
    }
    return { status: "rejected", code: result.code, reason: result.reason };
  }
}
