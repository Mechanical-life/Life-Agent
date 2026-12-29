// 签名更新链（批 15）：Bot Work 自更新的验签、版本线与装包/回滚核心。
// 签名域隔离：更新包签名域为 "botwork-update-v1"，与批 7 插件验签
// （"agent-framework-plugin-v1"）、批 13 设备签名（"botwork-device-v1"）
// 互不通用——同一把密钥在别的面签出的签名喂到本面必然 signature-invalid，
// 签名不可跨面复用（范式同 plugins/signature.ts：Ed25519＋stableStringify
// 规范载荷＋三码裁决，但载荷域独立）。
// 版本线（floor）纪律：floor 只升不降，且落盘在验签通过之后、与装包
// 裁决解耦——一个因版本门/环门被拒的包，只要验签通过且携带更高 floor，
// floor 照常生效（新版可能装不上，但「低于此线不许运行」的线先钉住）；
// policy.signature==="off" 时装配自担，floor 照常落（source 记 "unsigned"
// 或签名方名）。floor 的运行期裁决见 assessVersionFloor：enforce 才拦。
// 装包确认语义（pending）：提交先写 update-state.json 记 pendingVersion
// 再翻 current.json 指针；新版本进程启动后须由 recover() 对账——
// pendingVersion 与正在运行的版本一致＝新版真的跑起来了（confirmed，
// 清 pending）；不一致＝新版没跑起来/被换回，指针翻回 previousVersion
// （rolled-back 并入账）。人工 rollback() 同面翻回上一版。
// 状态文件纪律（marker.ts 同款）：current.json / update-state.json /
// floor.json 损坏一律响亮抛错、绝不静默归零或重建；全部落盘走
// tmp＋rename 原子写，进程中途被杀不留半截文件。
// 包的交付形态：本批包以进程内对象（UpdatePackage，文件内容 base64）
// 交付本模块——获取通道（控制面拉取/本地文件导入）留形，后续批次在
// UpdateManager.applyUpdate 之前接线，本模块不感知包从哪来。

import { createHash } from "node:crypto";
import { isPlainObject } from "./is-plain-object.js"; /* D75 */
import { compareStrings, errorMessage } from "./value-checks.js"; /* D167+D178 */
import { writeJsonAtomic } from "./persist-guard.js"; /* D115 */
import { bufferFrom } from "./buffer-from.js"; /* D257 */
import { includesBackslash } from "./includes-backslash.js"; /* D302 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { EventLog } from "../kernel/event-log.js";
import { EventTypes } from "../kernel/events.js";
import { signEd25519Payload, verifyEd25519Signature, type TrustList } from "../plugins/signature.js";
import { stableStringify } from "../tools/validate.js";
import type { GovernancePolicy } from "./policy.js";

/** 更新包签名域前缀：与插件/设备等其他签名面隔离，签名不可跨面复用。 */
export const UPDATE_SIGNING_DOMAIN = "botwork-update-v1";
/** 更新包清单格式版本。 */
export const UPDATE_FORMAT = 1;

/** 更新通道环：own＝本机/自有、seed＝种子用户、stable＝全量稳定。 */
export type UpdateRing = "own" | "seed" | "stable";
export const UPDATE_RINGS: readonly UpdateRing[] = ["own", "seed", "stable"];

export interface UpdateFileEntry {
  path: string;
  sha256: string;
  size: number;
}

export interface UpdateManifest {
  format: 1;
  product: "botwork";
  version: string;
  issuedAt: number;
  files: UpdateFileEntry[];
  floorVersion?: string;
  targetRings?: UpdateRing[];
}

export interface UpdateSignature {
  signer: string;
  algorithm: "ed25519";
  value: string;
}

export interface UpdatePackage {
  manifest: UpdateManifest;
  signature?: UpdateSignature;
  /** path -> base64 编码的文件内容（进程内交付形态）。 */
  files: Record<string, string>;
}

export type UpdateVerifyVerdict =
  | { ok: true; signer: string }
  | {
      ok: false;
      code: "signature-missing" | "signer-untrusted" | "signature-invalid";
      reason: string;
    };

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function isVersionString(value: unknown): value is string {
  return typeof value === "string" && VERSION_PATTERN.test(value);
}

/** 严格版本比较：只接受 ^\d+\.\d+\.\d+$，数字段逐段比较；非法格式抛错。 */
export function compareVersions(a: string, b: string): number {
  if (!isVersionString(a)) {
    throw new Error(`compareVersions: invalid version "${String(a)}" (expected <num>.<num>.<num>)`);
  }
  if (!isVersionString(b)) {
    throw new Error(`compareVersions: invalid version "${String(b)}" (expected <num>.<num>.<num>)`);
  }
  const partsA = a.split(".").map((part) => Number(part));
  const partsB = b.split(".").map((part) => Number(part));
  for (let i = 0; i < 3; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 签名载荷：域前缀＋manifest 规范化全文（键递归排序，与批 7 同范式、域不同）。 */
export function updateSigningPayload(manifest: UpdateManifest): string {
  return `${UPDATE_SIGNING_DOMAIN}\n${stableStringify(manifest)}`;
}

export function signUpdateManifest(
  manifest: UpdateManifest,
  signer: string,
  privateKeyPem: string,
): UpdateSignature {
  return signEd25519Payload(() => updateSigningPayload(manifest), signer, privateKeyPem, "signUpdateManifest");
}

/**
 * 验签裁决（批 7 同范式三码）：无签名 signature-missing、签名方不在信任
 * 名单 signer-untrusted、签名与清单不符/材料畸形 signature-invalid。
 * 信任名单缺省即空名单语义由调用方把关：空名单下任何签名都 untrusted。
 */
export function verifyUpdatePackage(pkg: UpdatePackage, trust: TrustList): UpdateVerifyVerdict {
  return verifyEd25519Signature(pkg?.signature, trust, () => updateSigningPayload(pkg.manifest));
}

const MANIFEST_KEYS = ["format", "product", "version", "issuedAt", "files", "floorVersion", "targetRings"] as const;
const FILE_ENTRY_KEYS = ["path", "sha256", "size"] as const;

/** 更新文件路径校验：必须相对、禁绝对、禁 .. / . 段、禁空段与反斜杠。 */
function checkUpdatePath(path: unknown, label: string, issues: string[]): void {
  if (typeof path !== "string" || !path) {
    issues.push(`${label}: path must be a non-empty string`);
    return;
  }
  if (path.startsWith("/") || path.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(path)) {
    issues.push(`${label}: path "${path}" must be relative, not absolute`);
    return;
  }
  if (includesBackslash(path, "\\")) {
    issues.push(`${label}: path "${path}" must use "/" separators`);
    return;
  }
  for (const segment of path.split("/")) {
    if (segment === "") {
      issues.push(`${label}: path "${path}" contains an empty segment`);
      return;
    }
    if (segment === "..") {
      issues.push(`${label}: path "${path}" must not contain ".."`);
      return;
    }
    if (segment === ".") {
      issues.push(`${label}: path "${path}" must not contain "." segments`);
      return;
    }
  }
}

/**
 * 清单严校验（纯函数）：format/product/version 格式/issuedAt/files 路径
 * （相对、禁 .. 与绝对、禁重复）/sha256 64hex 小写/size 非负整数/
 * floorVersion 格式/targetRings 枚举；未知键拒。
 */
export function validateUpdateManifest(
  value: unknown,
): { ok: true; manifest: UpdateManifest } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!isPlainObject(value)) {
    return { ok: false, issues: ["update manifest must be a plain object"] };
  }
  for (const key of Object.keys(value)) {
    if (!(MANIFEST_KEYS as readonly string[]).includes(key)) {
      issues.push(`unknown key "${key}"`);
    }
  }
  if (value.format !== UPDATE_FORMAT) {
    issues.push(`format must be ${UPDATE_FORMAT}, got ${String(value.format)}`);
  }
  if (value.product !== "botwork") {
    issues.push(`product must be "botwork", got ${String(value.product)}`);
  }
  if (!isVersionString(value.version)) {
    issues.push(`version must match <num>.<num>.<num>, got ${String(value.version)}`);
  }
  if (typeof value.issuedAt !== "number" || !Number.isFinite(value.issuedAt) || value.issuedAt < 0) {
    issues.push("issuedAt must be a non-negative finite number");
  }
  if (value.floorVersion !== undefined && !isVersionString(value.floorVersion)) {
    issues.push(`floorVersion must match <num>.<num>.<num>, got ${String(value.floorVersion)}`);
  }
  if (value.targetRings !== undefined) {
    if (!Array.isArray(value.targetRings)) {
      issues.push("targetRings must be an array of update rings");
    } else {
      const seenRings = new Set<string>();
      for (const ring of value.targetRings) {
        if (typeof ring !== "string" || !(UPDATE_RINGS as readonly string[]).includes(ring)) {
          issues.push(`targetRings contains unknown ring ${String(ring)}`);
        } else if (seenRings.has(ring)) {
          issues.push(`targetRings contains duplicate ring "${ring}"`);
        }
        if (typeof ring === "string") seenRings.add(ring);
      }
    }
  }
  if (!Array.isArray(value.files)) {
    issues.push("files must be an array");
  } else {
    const seenPaths = new Set<string>();
    value.files.forEach((entry, index) => {
      const label = `files[${index}]`;
      if (!isPlainObject(entry)) {
        issues.push(`${label}: file entry must be a plain object`);
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!(FILE_ENTRY_KEYS as readonly string[]).includes(key)) {
          issues.push(`${label}: unknown key "${key}"`);
        }
      }
      checkUpdatePath(entry.path, label, issues);
      if (typeof entry.path === "string") {
        if (seenPaths.has(entry.path)) {
          issues.push(`${label}: duplicate path "${entry.path}"`);
        }
        seenPaths.add(entry.path);
      }
      if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256)) {
        issues.push(`${label}: sha256 must be 64 lowercase hex chars`);
      }
      if (typeof entry.size !== "number" || !Number.isInteger(entry.size) || entry.size < 0) {
        issues.push(`${label}: size must be a non-negative integer`);
      }
    });
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, manifest: value as unknown as UpdateManifest };
}

/**
 * 组包：逐文件算 sha256/size 组清单（按路径排序，组包结果确定性），
 * 再签名。清单先过 validateUpdateManifest 自检，不过抛错不产包。
 */
export function buildUpdatePackage(
  input: {
    version: string;
    files: ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>;
    floorVersion?: string;
    targetRings?: UpdateRing[];
    issuedAt?: number;
  },
  signer: string,
  privateKeyPem: string,
): UpdatePackage {
  const rawEntries: [string, Uint8Array][] =
    input.files instanceof Map
      ? [...input.files.entries()]
      : Object.entries(input.files as Record<string, Uint8Array>);
  rawEntries.sort(([a], [b]) => compareStrings(a, b)); /* D167 */
  const entries: UpdateFileEntry[] = [];
  const files: Record<string, string> = {};
  for (const [path, bytes] of rawEntries) {
    const buffer = Buffer.from(bytes);
    entries.push({
      path,
      sha256: createHash("sha256").update(buffer).digest("hex"),
      size: buffer.length,
    });
    files[path] = buffer.toString("base64");
  }
  const manifest: UpdateManifest = {
    format: UPDATE_FORMAT,
    product: "botwork",
    version: input.version,
    issuedAt: input.issuedAt ?? Date.now(),
    files: entries,
    ...(input.floorVersion !== undefined ? { floorVersion: input.floorVersion } : {}),
    ...(input.targetRings !== undefined ? { targetRings: [...input.targetRings] } : {}),
  };
  const verdict = validateUpdateManifest(manifest);
  if (!verdict.ok) {
    throw new Error(`buildUpdatePackage: refusing to build invalid package: ${verdict.issues.join("; ")}`);
  }
  return { manifest, signature: signUpdateManifest(manifest, signer, privateKeyPem), files };
}

export interface VersionFloorAssessment {
  running: string;
  floor: string | null;
  belowFloor: boolean;
  restricted: boolean;
  mode: "enforce" | "advisory";
}

/**
 * 版本线文件的唯一读口（批四十三抽出，与 UpdateManager.floorVersion
 * 同源同口径）：读 <dataDir>/update/floor.json；无文件返回 null；
 * 损坏响亮抛错、不静默归零。未装配 UpdateManager 的装配面（如
 * server-main 的执行闸接线）经此读同一份线，判定不许有第二份实现。
 */
export function readVersionFloorFile(dataDir: string): string | null {
  const path = join(dataDir, "update", "floor.json");
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `UpdateManager: corrupt floor file at ${path}: ${errorMessage(error)}`,
    );
  }
  const record = parsed as Partial<FloorFile> | null;
  if (
    !record ||
    typeof record !== "object" ||
    record.format !== UPDATE_FORMAT ||
    !isVersionString(record.floorVersion)
  ) {
    throw new Error(`UpdateManager: floor file at ${path} has unsupported or corrupt format`);
  }
  return record.floorVersion;
}

/**
 * 版本线裁决（纯函数）：belowFloor＝running 严格低于 floor；
 * restricted＝belowFloor 且策略 versionFloor 为 enforce（advisory 只告警不拦）。
 */
export function assessVersionFloor(
  running: string,
  floor: string | null,
  policy: GovernancePolicy,
): VersionFloorAssessment {
  const mode = policy.versionFloor;
  const belowFloor = floor !== null && compareVersions(running, floor) < 0;
  return { running, floor, belowFloor, restricted: belowFloor && mode === "enforce", mode };
}

export type UpdateRejectCode =
  | "manifest-invalid"
  | "signature-missing"
  | "signer-untrusted"
  | "signature-invalid"
  | "version-rollback"
  | "version-not-newer"
  | "ring-not-targeted"
  | "content-mismatch";

export type UpdateApplyResult =
  | { ok: true; from: string; to: string; signatureSkipped: boolean }
  | { ok: false; code: UpdateRejectCode; reason: string };

export interface UpdateRecoverResult {
  action: "none" | "confirmed" | "rolled-back";
  pendingVersion: string | null;
  currentVersion: string;
}

export interface UpdateManagerOptions {
  installRoot: string;
  /** floor 状态落 <dataDir>/update/floor.json。 */
  dataDir: string;
  /**
   * 「正在运行的版本」；缺省见 UpdateManager 的 FALLBACK_RUNNING_VERSION
   * 说明——本文件不 import runtime.ts（runtime.ts 装配将 import 本文件，
   * 反向引会成环），缺省用字面量兜底，装配时应由 B 路显式传 BOTWORK_VERSION。
   */
  currentVersion?: string;
  trust?: TrustList;
  policy: GovernancePolicy;
  /** 本机所属更新环；缺省 "own"。 */
  deviceRing?: UpdateRing;
  log?: EventLog;
  /** 事件所在会话；缺省 "runtime"。 */
  sessionId?: string;
  now?: () => number;
}

/**
 * 缺省运行版本字面量兜底：与 runtime.ts 的 BOTWORK_VERSION 当前值
 * （"0.3.1"，框架 1.8.47 同批升版）一致。本文件不反向 import
 * runtime.ts 防循环导入——BOTWORK_VERSION 升版时，装配侧（B 路）
 * 显式传 currentVersion 为准，此字面量仅在无人传参时兜底，升版时
 * 须同步核对此值（runtime-update.test.ts 有同步钉死断言）。
 */
const FALLBACK_RUNNING_VERSION = "0.3.1";

interface CurrentPointer {
  version: string;
  updatedAt: number;
}

interface UpdateState {
  format: 1;
  previousVersion: string | null;
  pendingVersion: string | null;
}

interface FloorFile {
  format: 1;
  floorVersion: string;
  updatedAt: number;
  source: string;
}

export class UpdateManager {
  private readonly installRoot: string;
  private readonly dataDir: string;
  private readonly running: string;
  private readonly trust: TrustList;
  private readonly policy: GovernancePolicy;
  private readonly deviceRing: UpdateRing;
  private readonly log: EventLog | undefined;
  private readonly sessionId: string;
  private readonly now: () => number;

  constructor(options: UpdateManagerOptions) {
    this.installRoot = options.installRoot;
    this.dataDir = options.dataDir;
    this.running = options.currentVersion ?? FALLBACK_RUNNING_VERSION;
    if (!isVersionString(this.running)) {
      throw new Error(`UpdateManager: currentVersion "${this.running}" is not a valid version`);
    }
    this.trust = options.trust ?? new Map<string, string>();
    this.policy = options.policy;
    this.deviceRing = options.deviceRing ?? "own";
    this.log = options.log;
    this.sessionId = options.sessionId ?? "runtime";
    this.now = options.now ?? Date.now;
  }

  runningVersion(): string {
    return this.running;
  }

  /**
   * 更新状态只读快照（身体 B1 收尾批，rollback 命令面消费）：无状态
   * 文件时两字段皆 null；状态损坏与 readUpdateState 同口径响亮抛错。
   * 只读——不写状态、不发事件。
   */
  stateSnapshot(): { previousVersion: string | null; pendingVersion: string | null } {
    const state = this.readUpdateState();
    return {
      previousVersion: state?.previousVersion ?? null,
      pendingVersion: state?.pendingVersion ?? null,
    };
  }

  /**
   * 磁盘上已安装的版本目录（<installRoot>/versions 下的 semver 目录
   * 名，升序）；versions 目录不存在时为空数组。只认目录名形状，
   * 不验内容完整性（起机确认由调用方对目标版本单独做）。
   */
  installedVersions(): string[] {
    const dir = join(this.installRoot, "versions");
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && isVersionString(entry.name))
      .map((entry) => entry.name)
      .sort(compareVersions);
  }

  private currentPointerPath(): string {
    return join(this.installRoot, "current.json");
  }

  private updateStatePath(): string {
    return join(this.installRoot, "update-state.json");
  }

  private floorPath(): string {
    return join(this.dataDir, "update", "floor.json");
  }

  private emit(type: string, data: unknown): void {
    this.log?.append(this.sessionId, type, data, undefined, this.now());
  }

  private reject(
    code: UpdateRejectCode,
    reason: string,
    version: string | undefined,
  ): UpdateApplyResult {
    const data: Record<string, unknown> = { code, reason };
    if (version !== undefined) data.version = version;
    this.emit(EventTypes.UpdateRejected, data);
    return { ok: false, code, reason };
  }

  /** 当前已安装版本：读 current.json 指针；无指针回落运行版本；指针损坏响亮抛错。 */
  currentInstalledVersion(): string {
    const path = this.currentPointerPath();
    if (!existsSync(path)) return this.running;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      throw new Error(
        `UpdateManager: corrupt current pointer at ${path}: ${errorMessage(error)}`,
      );
    }
    const record = parsed as Partial<CurrentPointer> | null;
    if (!record || typeof record !== "object" || !isVersionString(record.version)) {
      throw new Error(`UpdateManager: current pointer at ${path} has invalid version ${String(record?.version)}`);
    }
    return record.version;
  }

  private writeCurrentPointer(version: string): void {
    const pointer: CurrentPointer = { version, updatedAt: this.now() };
    writeJsonAtomic(this.currentPointerPath(), pointer);
  }

  /** 当前版本线：读 floor.json；无文件返回 null；损坏响亮抛错，不静默归零。 */
  floorVersion(): string | null {
    return readVersionFloorFile(this.dataDir);
  }

  assessFloor(): VersionFloorAssessment {
    return assessVersionFloor(this.running, this.floorVersion(), this.policy);
  }

  private readUpdateState(): UpdateState | null {
    const path = this.updateStatePath();
    if (!existsSync(path)) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      throw new Error(
        `UpdateManager: corrupt update state at ${path}: ${errorMessage(error)}`,
      );
    }
    const record = parsed as Partial<UpdateState> | null;
    const versionOrNull = (v: unknown): boolean => v === null || isVersionString(v);
    if (
      !record ||
      typeof record !== "object" ||
      record.format !== UPDATE_FORMAT ||
      !versionOrNull(record.previousVersion) ||
      !versionOrNull(record.pendingVersion)
    ) {
      throw new Error(`UpdateManager: update state at ${path} has unsupported or corrupt format`);
    }
    return {
      format: UPDATE_FORMAT,
      previousVersion: record.previousVersion ?? null,
      pendingVersion: record.pendingVersion ?? null,
    };
  }

  private writeUpdateState(state: UpdateState): void {
    writeJsonAtomic(this.updateStatePath(), state);
  }

  /**
   * 装包：顺序钉死不许调——清单校验→验签门→版本线落盘（与装包裁决
   * 解耦）→版本门→环门→暂存验货→提交（先记 pending 再翻指针）。
   * 所有 reject 都入账（update/rejected）；损坏的状态文件响亮抛错不入 reject。
   */
  applyUpdate(pkg: UpdatePackage): UpdateApplyResult {
    const rawManifest: unknown = isPlainObject(pkg) ? (pkg as { manifest?: unknown }).manifest : undefined;
    const versionHint =
      isPlainObject(rawManifest) && typeof rawManifest.version === "string"
        ? rawManifest.version
        : undefined;

    // 1. 清单严校验。
    const validated = validateUpdateManifest(rawManifest);
    if (!validated.ok) {
      return this.reject("manifest-invalid", validated.issues.join("; "), versionHint);
    }
    const manifest = validated.manifest;

    // 2. 验签门：required 按三码裁决；off 跳过验签并全程标记 signatureSkipped。
    let signatureSkipped = false;
    let signer = "unsigned";
    if (this.policy.signature === "off") {
      signatureSkipped = true;
      const sig = pkg.signature;
      if (sig && typeof sig.signer === "string" && sig.signer) signer = sig.signer;
    } else {
      const verdict = verifyUpdatePackage(pkg, this.trust);
      if (!verdict.ok) {
        return this.reject(verdict.code, verdict.reason, manifest.version);
      }
      signer = verdict.signer;
    }

    // 3. 版本线落盘（验签通过后、与后续装包裁决解耦）：只升不降。
    if (manifest.floorVersion !== undefined) {
      const currentFloor = this.floorVersion();
      if (currentFloor === null || compareVersions(manifest.floorVersion, currentFloor) > 0) {
        const floorFile: FloorFile = {
          format: UPDATE_FORMAT,
          floorVersion: manifest.floorVersion,
          updatedAt: this.now(),
          source: signer,
        };
        writeJsonAtomic(this.floorPath(), floorFile);
        this.emit(EventTypes.UpdateFloorUpdated, {
          floor: manifest.floorVersion,
          previousFloor: currentFloor,
        });
      }
    }

    // 4. 版本门：低于已安装＝回滚、高于才放行、同版不算更新。
    const installed = this.currentInstalledVersion();
    const cmp = compareVersions(manifest.version, installed);
    if (cmp < 0) {
      return this.reject(
        "version-rollback",
        `update version ${manifest.version} is older than installed ${installed}`,
        manifest.version,
      );
    }
    if (cmp === 0) {
      return this.reject(
        "version-not-newer",
        `update version ${manifest.version} is not newer than installed ${installed}`,
        manifest.version,
      );
    }

    // 5. 环门：清单定向了环且本机不在其中则拒（floor 已在第 3 步生效）。
    if (manifest.targetRings !== undefined && !manifest.targetRings.includes(this.deviceRing)) {
      return this.reject(
        "ring-not-targeted",
        `update ${manifest.version} targets rings [${manifest.targetRings.join(", ")}], this device is on "${this.deviceRing}"`,
        manifest.version,
      );
    }

    // 6. 暂存验货：包内文件须与清单恰好同集，逐文件 size/sha256 核对。
    const stagingDir = join(this.installRoot, "staging", manifest.version);
    const cleanupStaging = (): void => {
      rmSync(stagingDir, { recursive: true, force: true });
    };
    const pkgFiles: Record<string, string> = isPlainObject(pkg.files) ? pkg.files : {};
    const manifestPaths = new Set(manifest.files.map((entry) => entry.path));
    const pkgPaths = Object.keys(pkgFiles);
    if (
      pkgPaths.length !== manifestPaths.size ||
      pkgPaths.some((path) => !manifestPaths.has(path))
    ) {
      cleanupStaging();
      return this.reject(
        "content-mismatch",
        `package files do not match manifest file set for ${manifest.version}`,
        manifest.version,
      );
    }
    const decoded = new Map<string, Buffer>();
    for (const entry of manifest.files) {
      const b64 = pkgFiles[entry.path];
      if (typeof b64 !== "string") {
        cleanupStaging();
        return this.reject(
          "content-mismatch",
          `package file "${entry.path}" is missing or not base64 text`,
          manifest.version,
        );
      }
      const buffer = bufferFrom(b64, "base64");
      if (buffer.length !== entry.size) {
        cleanupStaging();
        return this.reject(
          "content-mismatch",
          `package file "${entry.path}" size ${buffer.length} does not match manifest size ${entry.size}`,
          manifest.version,
        );
      }
      const sha = createHash("sha256").update(buffer).digest("hex");
      if (sha !== entry.sha256) {
        cleanupStaging();
        return this.reject(
          "content-mismatch",
          `package file "${entry.path}" sha256 does not match manifest`,
          manifest.version,
        );
      }
      decoded.set(entry.path, buffer);
    }
    cleanupStaging();
    mkdirSync(stagingDir, { recursive: true });
    for (const entry of manifest.files) {
      const target = join(stagingDir, ...entry.path.split("/"));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, decoded.get(entry.path)!);
    }

    // 7. 提交：暂存改名落 versions/ → 先写 pending 状态 → 再翻指针 → 入账。
    const destDir = join(this.installRoot, "versions", manifest.version);
    rmSync(destDir, { recursive: true, force: true });
    mkdirSync(dirname(destDir), { recursive: true });
    renameSync(stagingDir, destDir);
    this.writeUpdateState({
      format: UPDATE_FORMAT,
      previousVersion: installed,
      pendingVersion: manifest.version,
    });
    this.writeCurrentPointer(manifest.version);
    this.emit(EventTypes.UpdateApplied, {
      from: installed,
      to: manifest.version,
      signatureSkipped,
    });
    return { ok: true, from: installed, to: manifest.version, signatureSkipped };
  }

  /**
   * 启动对账：pending 与运行版本一致＝新版确认（清 pending，不发事件）；
   * 不一致＝新版未确认，指针翻回上一版并入账 rolled-back。
   * 无状态文件/无 pending 时 action "none"；状态损坏响亮抛错。
   */
  recover(): UpdateRecoverResult {
    const state = this.readUpdateState();
    if (state === null || state.pendingVersion === null) {
      return {
        action: "none",
        pendingVersion: null,
        currentVersion: this.currentInstalledVersion(),
      };
    }
    const pending = state.pendingVersion;
    if (pending === this.running) {
      this.writeUpdateState({
        format: UPDATE_FORMAT,
        previousVersion: state.previousVersion,
        pendingVersion: null,
      });
      return { action: "confirmed", pendingVersion: pending, currentVersion: this.currentInstalledVersion() };
    }
    const previous = state.previousVersion;
    if (previous === null) {
      rmSync(this.currentPointerPath(), { force: true });
    } else {
      this.writeCurrentPointer(previous);
    }
    this.writeUpdateState({ format: UPDATE_FORMAT, previousVersion: null, pendingVersion: null });
    this.emit(EventTypes.UpdateRolledBack, {
      from: pending,
      to: previous,
      reason: "unconfirmed-restart",
    });
    return { action: "rolled-back", pendingVersion: pending, currentVersion: this.currentInstalledVersion() };
  }

  /**
   * 人工回滚：指针在位且账上有非空、不同于当前指针的 previousVersion
   * 时翻回上一版、清状态、入账（reason "manual"）；否则 action "none"。
   */
  rollback(): UpdateRecoverResult {
    const state = this.readUpdateState();
    const currentVersion = this.currentInstalledVersion();
    if (
      state === null ||
      !existsSync(this.currentPointerPath()) ||
      state.previousVersion === null ||
      state.previousVersion === currentVersion
    ) {
      return { action: "none", pendingVersion: state?.pendingVersion ?? null, currentVersion };
    }
    const to = state.previousVersion;
    this.writeCurrentPointer(to);
    this.writeUpdateState({ format: UPDATE_FORMAT, previousVersion: null, pendingVersion: null });
    this.emit(EventTypes.UpdateRolledBack, { from: currentVersion, to, reason: "manual" });
    return { action: "rolled-back", pendingVersion: state.pendingVersion, currentVersion: to };
  }
}
