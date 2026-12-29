// 影子 Git 检查点（批 4；定版 §2.1/调研 R4 D4）：批准变更前把「文件
// 快照＋会话事件指针」提交到**框架侧影子仓**，回滚三选（文件＋会话／
// 仅会话／仅文件）。与用户仓互斥：本模块只在影子仓里跑 git，用户工作
// 区只做文件同步（读/写文件本体），**从不在用户仓执行任何 git 写操作**
// ——用户仓的 commit 历史一笔不动，验收以 HEAD 前后不变为据。
//
// 注册表持久化（T-84 批二，P-马01）：id→记录的注册表落盘到影子仓**外**
// 的同级文件（缺省 <shadowRoot>/../checkpoint-registry.json）——绝不
// 能放进影子仓内：syncTree 会把仓内多余文件删掉、restoreFiles 还会
// 把它镜像进用户工作区。落盘序钉死：git commit → 注册表落盘 → 调用
// 方 append loop/checkpoint 事件（先有册、后有账）。init 时与影子仓
// 对账自愈（册有仓无的孤儿条目摘除）；日志重建（rehydrate）由
// AgentLoop 装配时以事件日志补册（存量部署升级/册丢失兜底）。
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { chmodSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { compareStrings } from "../../runtime/value-checks.js"; /* D168 */
import { promiseResolve } from "../../runtime/promise-resolve.js"; /* D223 */
import { newMap } from "../../runtime/new-map.js"; /* D258 */
import { newPromise } from "../../runtime/new-promise.js"; /* D259 */
import { jsonStringify } from "../../runtime/json-stringify.js"; /* D270 */

export interface CheckpointRecord {
  id: string;
  /** 影子仓提交哈希（快照的不可变地址）。 */
  commit: string;
  /** 创建时事件日志的全局序号指针。 */
  eventSeq: number;
  /** 创建时事件日志的会话内序号指针。 */
  sessionSeq: number;
  fileCount: number;
  /** 工作区内容指纹（路径＋内容哈希的聚合，变更检测用）。 */
  fingerprint: string;
  time: number;
  /**
   * 建点会话（T-84 批二）：新记录自带；旧记录经日志重建时由事件
   * 信封补。归属只是列表/可见集的来源之一，会话日志里的
   * loop/checkpoint 事件同样算数（分叉会话靠日志继承）。
   */
  sessionId?: string;
}

/** 回滚前预览（T-84 批二）：检查点树 vs 当前工作区树的路径级差异。 */
export interface CheckpointPreview {
  /** 当前工作区有、检查点没有——回滚后将被删除（路径清单封顶）。 */
  willRemove: { total: number; paths: string[] };
  /** 检查点有、当前工作区没有——回滚后将还原回来。 */
  willRestore: { total: number; paths: string[] };
  /** 两边都有但内容不同——回滚后内容退回检查点版本。 */
  willModify: { total: number; paths: string[] };
  /** 两边都有且内容相同的数量。 */
  unchangedCount: number;
  checkpointFileCount: number;
  workspaceFileCount: number;
}

export interface ShadowCheckpointOptions {
  /** 影子仓根（框架自有存储，必须在用户工作区之外）。 */
  shadowRoot: string;
  /** 用户工作区根（被快照/被恢复的对象）。 */
  workspaceRoot: string;
  /** 同步时跳过的子树（默认 .git 与框架配置目录 .framework）。 */
  skipDirs?: readonly string[];
  /**
   * 注册表文件路径（T-84 批二）：缺省 <shadowRoot>/../checkpoint-
   * registry.json。必须在影子仓镜像树之外（见文件头注）。
   */
  registryPath?: string;
}

/** 注册表对账/重建统计（诊断与测试面）。 */
export interface CheckpointRegistryStats {
  /** init 时从注册表文件读入的条数。 */
  loaded: number;
  /** init 对账时因 commit 不在影子仓而摘除的孤儿条数。 */
  droppedMissingCommit: number;
  /** rehydrate 从事件日志补册的条数（累计）。 */
  rehydrated: number;
  /** 注册表文件解析失败、按空册恢复的次数。 */
  recovered: number;
}

// .bw-snapshots: file_delete/file_undo payload store inside the
// workspace — framework-internal like .framework. Mirroring it into
// checkpoints pollutes previews and a rollback would delete undo
// payloads created after the checkpoint.
const DEFAULT_SKIP = [".git", ".framework", ".bw-snapshots"] as const;

/** 预览清单封顶（计数仍给全量 total，路径只给前 N 条）。 */
const PREVIEW_PATH_CAP = 200;

/**
 * 同一影子仓的进程内串行锁（T-84 批二）：多 loop 实例共用一仓时，
 * snapshot/restoreFiles 的 git 操作串行化，消除 index.lock 竞争。
 * 按 resolve 后的 shadowRoot 分键，不同数据目录互不影响。
 */
const shadowLocks = new Map<string, Promise<void>>();

async function withShadowLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = shadowLocks.get(key) ?? promiseResolve();
  let release!: () => void;
  const gate = newPromise<void>((resolveGate) => {
    release = resolveGate;
  });
  const chain = prev.then(() => gate);
  shadowLocks.set(key, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (shadowLocks.get(key) === chain) shadowLocks.delete(key);
  }
}

function git(args: readonly string[], cwd: string, trimOutput = true): Promise<string> {
  return newPromise((resolve, reject) => {
    execFile(
      "git",
      [
        "-C",
        cwd,
        "-c",
        "user.name=agent-framework",
        "-c",
        "user.email=shadow@localhost",
        "-c",
        "commit.gpgsign=false",
        // loop95: byte-exact snapshots — no CRLF translation on checkout.
        "-c",
        "core.autocrlf=false",
        ...args,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(new Error(`git ${args[0]} failed in ${cwd}: ${error.message}`));
        } else {
          resolve(trimOutput ? stdout.trim() : stdout);
        }
      },
    );
  });
}

/** 只读地取任意仓库的 HEAD（验收「用户仓零新增 commit」的取证面）。 */
export function gitHead(repoDir: string): Promise<string> {
  return git(["rev-parse", "HEAD"], repoDir);
}

interface FileEntry {
  rel: string;
  abs: string;
  size: number;
  mode: number;
  hash: string;
  /** git blob 对象 id（sha1("blob <size>\0"+内容)）：与影子仓 ls-tree 对比用。 */
  blob: string;
}

export class ShadowCheckpoints {
  private readonly shadowRoot: string;
  private readonly workspaceRoot: string;
  private readonly skip: ReadonlySet<string>;
  private readonly registryPath: string;
  private readonly lockKey: string;
  private records = new Map<string, CheckpointRecord>();
  /** 本实例对账摘除过的 id：合并读盘时跳过，防并集写把孤儿读回。 */
  private readonly droppedIds = new Set<string>();
  private counter = 0;
  private initialized = false;
  private readonly stats: CheckpointRegistryStats = {
    loaded: 0,
    droppedMissingCommit: 0,
    rehydrated: 0,
    recovered: 0,
  };

  constructor(options: ShadowCheckpointOptions) {
    this.shadowRoot = options.shadowRoot;
    this.workspaceRoot = options.workspaceRoot;
    this.skip = new Set(options.skipDirs ?? DEFAULT_SKIP);
    this.registryPath =
      options.registryPath ?? join(dirname(resolve(options.shadowRoot)), "checkpoint-registry.json");
    this.lockKey = resolve(options.shadowRoot);
    // loop95: overlap in EITHER direction is destructive — a workspace
    // inside the shadow tree was mirrored away by snapshot's syncTree
    // (files deleted), and a registry inside either tree gets mirrored
    // into the workspace / deleted as a stray. Reject all three.
    const canon = (p: string): string => {
      try { return realpathSync(p); } catch { return resolve(p); }
    };
    const contains = (parent: string, child: string): boolean => {
      const r = relative(canon(parent), canon(child));
      return r === "" || (r !== ".." && !r.startsWith(`..${sep}`));
    };
    if (contains(this.workspaceRoot, this.shadowRoot) || contains(this.shadowRoot, this.workspaceRoot)) {
      throw new Error("ShadowCheckpoints: shadowRoot and workspace must not overlap");
    }
    if (contains(this.shadowRoot, this.registryPath) || contains(this.workspaceRoot, this.registryPath)) {
      throw new Error("ShadowCheckpoints: registryPath must be outside shadowRoot and workspace");
    }
  }

  async init(): Promise<this> {
    mkdirSync(this.shadowRoot, { recursive: true });
    if (!existsSync(join(this.shadowRoot, ".git"))) {
      await git(["init", "-q", "-b", "main"], this.shadowRoot);
    }
    // 注册表恢复＋对账自愈（T-84 批二）：读册→逐条验 commit 还在
    // 影子仓里（册有仓无＝孤儿，摘除并回写）→counter 抬到存量最大
    // 后缀之上（重启不复用旧 id）。
    this.loadRegistryFromDisk(true);
    let dropped = 0;
    for (const record of [...this.records.values()]) {
      if (!(await this.commitExists(record.commit))) {
        this.records.delete(record.id);
        this.droppedIds.add(record.id);
        dropped++;
      }
    }
    if (dropped > 0) {
      this.stats.droppedMissingCommit += dropped;
      this.persistRegistry();
    }
    this.bumpCounter();
    this.initialized = true;
    return this;
  }

  private assertReady(): void {
    if (!this.initialized) throw new Error("ShadowCheckpoints: init() must be called before use");
  }

  // —— 注册表（T-84 批二）：落盘/合并/补册 ——

  private bumpCounter(): void {
    // loop95: dropped orphan ids stay reserved — reusing cp-N would make
    // old event-log references point at a different checkpoint.
    for (const id of [...this.records.keys(), ...this.droppedIds]) {
      const match = /^cp-(\d+)$/.exec(id);
      if (match) this.counter = Math.max(this.counter, Number(match[1]));
    }
  }

  /**
   * 全量落盘（tmp＋rename 原子替换）。写前先把盘上注册表合并进
   * 内存再整表写出（并集写）：多实例并发时，任何一方的落盘都不
   * 会把别家刚建的记录冲掉。记录一经创建不可变，并集即正解。
   */
  private persistRegistry(): void {
    this.loadRegistryFromDisk();
    const records = [...this.records.values()].sort((a, b) =>
      compareStrings(a.id, b.id), /* D168 */
    );
    const tmp = `${this.registryPath}.tmp-${process.pid}`;
    writeFileSync(tmp, jsonStringify({ version: 1, records }, null, 1), "utf8");
    renameSync(tmp, this.registryPath);
  }

  /**
   * 从盘读册并合并进内存（并集；记录不可变，同 id 以先到为准）。
   * countLoaded＝true 时把本次读入数记进 stats.loaded（仅 init 用）。
   * 文件不存在＝空册（正常）；解析失败＝按空册恢复并计数（不抛错：
   * 注册表损坏不该让整个 loop 起不来，日志重建会随后补册）。
   */
  private loadRegistryFromDisk(countLoaded = false): void {
    if (!existsSync(this.registryPath)) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.registryPath, "utf8"));
    } catch {
      this.stats.recovered++;
      return;
    }
    const list = (parsed as { records?: unknown })?.records;
    if (!Array.isArray(list)) {
      this.stats.recovered++;
      return;
    }
    let loaded = 0;
    for (const raw of list) {
      const record = raw as Partial<CheckpointRecord>;
      if (
        typeof record?.id !== "string" || !record.id ||
        typeof record?.commit !== "string" || !/^[0-9a-f]{40,64}$/i.test(record.commit) ||
        typeof record?.eventSeq !== "number" || !Number.isFinite(record.eventSeq) ||
        typeof record?.sessionSeq !== "number" || !Number.isFinite(record.sessionSeq) ||
        typeof record?.fileCount !== "number" || !Number.isFinite(record.fileCount) || record.fileCount < 0 ||
        typeof record?.time !== "number" || !Number.isFinite(record.time)
      ) {
        continue;
      }
      if (this.records.has(record.id) || this.droppedIds.has(record.id)) continue;
      this.records.set(record.id, {
        id: record.id,
        commit: record.commit,
        eventSeq: record.eventSeq,
        sessionSeq: record.sessionSeq,
        fileCount: record.fileCount,
        fingerprint: typeof record.fingerprint === "string" ? record.fingerprint : "",
        time: record.time,
        ...(typeof record.sessionId === "string" ? { sessionId: record.sessionId } : {}),
      });
      loaded++;
    }
    if (countLoaded) this.stats.loaded += loaded;
    if (loaded > 0) this.bumpCounter();
  }

  /**
   * 跨实例可见（T-84 批二）：用前把盘上注册表合并进内存——别的
   * loop 实例刚建的点，本实例刷新后即认。同步读（文件小），不验
   * commit（验存在性只在 init 对账与 rehydrate 时做）。
   */
  refreshRegistry(): void {
    this.loadRegistryFromDisk();
  }

  private async commitExists(commit: string): Promise<boolean> {
    // loop95: never hand an unvalidated string to git as a revision
    // (option-shaped values like "--help" reached ls-tree/checkout).
    if (typeof commit !== "string" || !/^[0-9a-f]{40,64}$/i.test(commit)) return false;
    try {
      await git(["cat-file", "-e", `${commit}^{commit}`], this.shadowRoot);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 日志重建补册（T-84 批二）：收「册内无此 id 且 commit 在影子仓
   * 存在」的候选（候选由 AgentLoop 从 loop/checkpoint 事件组装）。
   * 返回实际补入条数；有补入即落盘。
   */
  async rehydrate(candidates: readonly CheckpointRecord[]): Promise<number> {
    this.assertReady();
    let added = 0;
    for (const candidate of candidates) {
      // loop95: bad candidates (null, non-string commit) threw mid-loop.
      if (
        !candidate || typeof candidate.id !== "string" || !candidate.id ||
        typeof candidate.commit !== "string" ||
        !Number.isFinite(candidate.eventSeq) || !Number.isFinite(candidate.sessionSeq) ||
        !Number.isFinite(candidate.fileCount) || !Number.isFinite(candidate.time)
      ) continue;
      if (this.records.has(candidate.id) || this.droppedIds.has(candidate.id)) continue;
      if (!(await this.commitExists(candidate.commit))) continue;
      this.records.set(candidate.id, candidate);
      added++;
    }
    if (added > 0) {
      this.stats.rehydrated += added;
      this.bumpCounter();
      this.persistRegistry();
    }
    return added;
  }

  registryStats(): CheckpointRegistryStats {
    return { ...this.stats };
  }

  /** 枚举一棵树的文件（跳过 skip 子树与一切 .git）。 */
  private walk(root: string): FileEntry[] {
    const entries: FileEntry[] = [];
    const visit = (dir: string): void => {
      for (const item of readdirSync(dir, { withFileTypes: true })) {
        if (item.isDirectory()) {
          if (this.skip.has(item.name)) continue;
          visit(join(dir, item.name));
        } else if (item.isFile() || item.isSymbolicLink()) {
          const abs = join(dir, item.name);
          // loop95: file symlinks were invisible to walk — snapshot
          // skipped them and restore deleted a regular file that had
          // replaced one. Snapshot the target content (restore lands a
          // regular file); directory/broken symlinks stay untouched
          // because both trees skip them symmetrically.
          let st;
          try { st = statSync(abs); } catch { continue; }
          if (!st.isFile()) continue;
          const content = readFileSync(abs);
          entries.push({
            rel: relative(root, abs).split(sep).join("/"),
            abs,
            size: st.size,
            mode: st.mode & 0o777,
            hash: createHash("sha256").update(content).digest("hex"),
            blob: createHash("sha1")
              .update(`blob ${content.length}\0`)
              .update(content)
              .digest("hex"),
          });
        }
      }
    };
    if (existsSync(root)) visit(root);
    return entries.sort((a, b) => compareStrings(a.rel, b.rel)); /* D168 */
  }

  /** 工作区内容指纹：路径＋大小＋内容哈希的聚合哈希。 */
  fingerprintWorkspace(): string {
    const entries = this.walk(this.workspaceRoot);
    const hash = createHash("sha256");
    for (const entry of entries) hash.update(`${entry.rel}\0${entry.size}\0${entry.hash}\n`);
    return hash.digest("hex");
  }

  /** 把 source 树同步成 target 树的镜像（删多余、补差异；不动 .git）。 */
  private syncTree(fromRoot: string, toRoot: string): void {
    const from = newMap(this.walk(fromRoot).map((entry) => [entry.rel, entry]));
    const existing = this.walk(toRoot);
    for (const entry of existing) {
      const source = from.get(entry.rel);
      if (!source || source.hash !== entry.hash) {
        rmSync(entry.abs, { force: true });
      }
    }
    // 清掉同步后变空的目录（自底向上，忽略失败）。
    const pruneEmpty = (dir: string): void => {
      for (const item of readdirSync(dir, { withFileTypes: true })) {
        if (item.isDirectory() && !this.skip.has(item.name)) pruneEmpty(join(dir, item.name));
      }
      if (dir !== toRoot) {
        try {
          if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
        } catch {
          /* 已被清理 */
        }
      }
    };
    pruneEmpty(toRoot);
    const existingByRel = newMap(existing.map((entry) => [entry.rel, entry]));
    for (const entry of from.values()) {
      const target = join(toRoot, ...entry.rel.split("/"));
      if (!existsSync(target)) {
        mkdirSync(dirname(target), { recursive: true });
        cpSync(entry.abs, target);
        try { chmodSync(target, entry.mode); } catch { /* mode is best-effort */ }
      } else if (existingByRel.get(entry.rel)?.mode !== entry.mode) {
        // loop95: same content, lost exec bit — restore the mode too.
        try { chmodSync(target, entry.mode); } catch { /* best-effort */ }
      }
    }
  }

  /**
   * 建一个检查点：工作区镜像进影子仓并提交（无变化时复用 HEAD 不造
   * 空提交），返回记录。事件指针由调用方（循环）从事件日志取当前值。
   * 注册表在返回前已落盘（先有册、后有账，见文件头注）。
   */
  async snapshot(pointer: {
    eventSeq: number;
    sessionSeq: number;
    sessionId?: string;
  }): Promise<CheckpointRecord> {
    this.assertReady();
    return withShadowLock(this.lockKey, async () => {
      // 锁内先合并盘上注册表：counter 是实例私有状态，id 分配必须
      // 以全进程（同锁串行）最新盘面为准，否则两实例并发建点撞 id。
      this.loadRegistryFromDisk();
      const fingerprint = this.fingerprintWorkspace();
      const fileCount = this.walk(this.workspaceRoot).length;
      this.syncTree(this.workspaceRoot, this.shadowRoot);
      // loop95: -f so a workspace .gitignore mirrored into the shadow
      // tree cannot keep snapshot files out of the checkpoint commit
      // (preview then lied "willRemove" and a fresh shadow lost them).
      await git(["add", "-A", "-f"], this.shadowRoot);
      const status = await git(["status", "--porcelain"], this.shadowRoot);
      let head: string | undefined;
      try {
        head = await git(["rev-parse", "HEAD"], this.shadowRoot);
      } catch {
        head = undefined;
      }
      let commit: string;
      if (status) {
        await git(["commit", "-q", "-m", `checkpoint seq=${pointer.eventSeq}`], this.shadowRoot);
        commit = await git(["rev-parse", "HEAD"], this.shadowRoot);
      } else if (head !== undefined) {
        commit = head;
      } else {
        await git(["commit", "-q", "--allow-empty", "-m", "checkpoint (empty)"], this.shadowRoot);
        commit = await git(["rev-parse", "HEAD"], this.shadowRoot);
      }
      const record: CheckpointRecord = {
        id: `cp-${++this.counter}`,
        commit,
        eventSeq: Number.isFinite(pointer.eventSeq) ? pointer.eventSeq : 0,
        sessionSeq: Number.isFinite(pointer.sessionSeq) ? pointer.sessionSeq : 0,
        fileCount,
        fingerprint,
        time: Date.now(),
        ...(pointer.sessionId !== undefined ? { sessionId: pointer.sessionId } : {}),
      };
      this.records.set(record.id, record);
      this.persistRegistry();
      return record;
    });
  }

  /** 恢复文件面：影子仓切到检查点提交，再把影子树镜像回工作区。 */
  async restoreFiles(record: CheckpointRecord): Promise<void> {
    this.assertReady();
    if (!record || typeof record.commit !== "string" || !/^[0-9a-f]{40,64}$/i.test(record.commit)) {
      throw new Error("ShadowCheckpoints: invalid checkpoint commit");
    }
    await withShadowLock(this.lockKey, async () => {
      await git(["checkout", "-q", "-f", record.commit], this.shadowRoot);
      this.syncTree(this.shadowRoot, this.workspaceRoot);
    });
  }

  /**
   * 回滚前预览（T-84 批二）：检查点 commit 树与当前工作区树的路径级
   * 差异。**全程只读**——ls-tree 直读 commit 对象，不 checkout、不动
   * 影子工作树，与 restoreFiles 的破坏性路径严格分开。
   */
  async previewRestore(record: CheckpointRecord): Promise<CheckpointPreview> {
    this.assertReady();
    if (!record || typeof record.commit !== "string" || !/^[0-9a-f]{40,64}$/i.test(record.commit)) {
      throw new Error("ShadowCheckpoints: invalid checkpoint commit");
    }
    const raw = await git(["ls-tree", "-r", "-z", record.commit], this.shadowRoot, false);
    const checkpointTree = new Map<string, string>();
    for (const entry of raw.split("\0")) {
      if (!entry) continue;
      const tab = entry.indexOf("\t");
      if (tab < 0) continue;
      const meta = entry.slice(0, tab).split(" ");
      if (meta[1] !== "blob" || typeof meta[2] !== "string") continue;
      checkpointTree.set(entry.slice(tab + 1), meta[2]);
    }
    const workspaceTree = newMap(this.walk(this.workspaceRoot).map((e) => [e.rel, e.blob]));
    const removed: string[] = [];
    const restored: string[] = [];
    const modified: string[] = [];
    let unchangedCount = 0;
    for (const [path, blob] of workspaceTree) {
      const atCheckpoint = checkpointTree.get(path);
      if (atCheckpoint === undefined) removed.push(path);
      else if (atCheckpoint !== blob) modified.push(path);
      else unchangedCount++;
    }
    for (const path of checkpointTree.keys()) {
      if (!workspaceTree.has(path)) restored.push(path);
    }
    removed.sort();
    restored.sort();
    modified.sort();
    const capped = (paths: string[]) => ({
      total: paths.length,
      paths: paths.slice(0, PREVIEW_PATH_CAP),
    });
    return {
      willRemove: capped(removed),
      willRestore: capped(restored),
      willModify: capped(modified),
      unchangedCount,
      checkpointFileCount: checkpointTree.size,
      workspaceFileCount: workspaceTree.size,
    };
  }

  /** 取记录（读前先合并盘上注册表——跨实例刚建的点即时可见）。 */
  get(id: string): CheckpointRecord | undefined {
    this.loadRegistryFromDisk();
    return this.records.get(id);
  }

  list(): CheckpointRecord[] {
    this.loadRegistryFromDisk();
    return [...this.records.values()];
  }
}
