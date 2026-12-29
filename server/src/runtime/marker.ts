// 数据目录版本标记（批 10）：<dataDir>/botwork.json 是数据目录的
// 「格式身份证」——守护进程每次启动先验标记：格式比本运行时新 → 响亮
// 拒绝（旧程序不许碰新数据）；格式旧 → 按注册的迁移步逐级升级后盖戳；
// 无标记 → 视为本运行时首次落点，写新标记。迁移步以「源格式号 → 步函数」
// 注入（默认空表：格式 1 是首个定版格式，尚无旧格式需要迁移；机制先行，
// 将来升格式时在此登记，不许在启动路径里临时打补丁）。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BOTWORK_NAME } from "./runtime.js";

export const DATA_DIR_MARKER_FILE = "botwork.json";
/** 数据目录格式版本。与轨迹格式/事件 schema 各自独立计版。 */
export const DATA_DIR_FORMAT_VERSION = 1;

export interface DataDirMarker {
  kind: "botwork-data-dir";
  name: string;
  /** 数据目录格式号（整数，见 DATA_DIR_FORMAT_VERSION）。 */
  format: number;
  /** 首次创建该数据目录的运行时版本。 */
  createdWith: string;
  /** 最近一次启动并盖戳的运行时版本。 */
  updatedWith: string;
  createdAt: number;
  updatedAt: number;
}

/** 一步迁移：把数据目录从格式 n 升级到 n+1（就地修改目录内容）。 */
export type DataDirMigration = (dataDir: string) => void;
export type DataDirMigrations = ReadonlyMap<number, DataDirMigration>;

/** 内置迁移表：格式 1 为首版，暂无步。升格式时在此登记并升 DATA_DIR_FORMAT_VERSION。 */
export const BUILTIN_DATA_DIR_MIGRATIONS: DataDirMigrations = new Map();

function markerPath(dataDir: string): string {
  return join(dataDir, DATA_DIR_MARKER_FILE);
}

function writeMarker(dataDir: string, marker: DataDirMarker): void {
  const path = markerPath(dataDir);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(marker, null, 2) + "\n", "utf8");
  renameSync(tmp, path);
}

/** 读标记：文件不存在返回 null；内容损坏/kind 不符/格式号非整数响亮抛错（不静默吞数据问题）。 */
export function readDataDirMarker(dataDir: string): DataDirMarker | null {
  const path = markerPath(dataDir);
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `DataDirMarker: corrupt marker at ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const record = parsed as Partial<DataDirMarker> | null;
  if (!record || typeof record !== "object" || record.kind !== "botwork-data-dir") {
    throw new Error(`DataDirMarker: ${path} is not a Bot Work data-dir marker`);
  }
  if (!Number.isInteger(record.format) || (record.format as number) < 1) {
    throw new Error(`DataDirMarker: marker at ${path} has invalid format ${String(record.format)}`);
  }
  return record as DataDirMarker;
}

export interface EnsureMarkerResult {
  marker: DataDirMarker;
  /** 本次是否新建了标记（首次落点）。 */
  created: boolean;
  /** 本次实际执行的迁移步（源格式号列表，空＝未迁移）。 */
  migratedFrom: number[];
}

/**
 * 启动盖戳：确保数据目录带一份本运行时可读的标记。
 * 格式比本运行时新 → 抛错拒绝启动；旧 → 逐级迁移（缺步抛错，绝不跳级硬闯）；
 * 同版 → 刷新 updatedWith/updatedAt 后返回。
 */
export function ensureDataDirMarker(
  dataDir: string,
  runtimeVersion: string,
  migrations: DataDirMigrations = BUILTIN_DATA_DIR_MIGRATIONS,
  now: number = Date.now(),
): EnsureMarkerResult {
  mkdirSync(dataDir, { recursive: true });
  const existing = readDataDirMarker(dataDir);
  if (existing === null) {
    const marker: DataDirMarker = {
      kind: "botwork-data-dir",
      name: BOTWORK_NAME,
      format: DATA_DIR_FORMAT_VERSION,
      createdWith: runtimeVersion,
      updatedWith: runtimeVersion,
      createdAt: now,
      updatedAt: now,
    };
    writeMarker(dataDir, marker);
    return { marker, created: true, migratedFrom: [] };
  }
  if (existing.format > DATA_DIR_FORMAT_VERSION) {
    throw new Error(
      `DataDirMarker: data dir format ${existing.format} is newer than this runtime supports (${DATA_DIR_FORMAT_VERSION}); upgrade Bot Work instead of running an older runtime against newer data`,
    );
  }
  const migratedFrom: number[] = [];
  for (let v = existing.format; v < DATA_DIR_FORMAT_VERSION; v++) {
    const step = migrations.get(v);
    if (!step) {
      throw new Error(`DataDirMarker: no migration registered from data dir format ${v} to ${v + 1}`);
    }
    step(dataDir);
    migratedFrom.push(v);
  }
  const marker: DataDirMarker = {
    ...existing,
    format: DATA_DIR_FORMAT_VERSION,
    updatedWith: runtimeVersion,
    updatedAt: now,
  };
  writeMarker(dataDir, marker);
  return { marker, created: false, migratedFrom };
}
