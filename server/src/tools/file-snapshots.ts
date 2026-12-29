// 文件写前快照与单文件撤销（ForgeMind 批）：file_write/file_edit/
// file_delete 执行前把目标现状存入工作区 .bw-snapshots/<id>/
// （payload＋meta.json），file_undo 按 path 恢复最近一份（或指定
// id）。撤销本身先快照现状，撤销可再撤销。快照目录不进
// list_dir/search_files/package_project，工具面亦拒绝直写它。
// 上限：单文件 8MB、目录 200 文件/32MB——超限不快照但如实回
// snapshotSkipped，绝不假装可撤销；每工作区保留最近 60 份。
//
// loopcont46 P0-1: .bw-snapshots 本体/<id>/meta.json/payload 此前
// 全程不查 lstat——任一段是软链（指向工作区外）时 mkdir/cp/write
// 跟随链接写到界外，meta.id 未校验时 restore 以 ../../ 形 id 拼
// 路径逃逸。现逐段 lstat：快照区只认真实目录/文件，软链一律拒
// （snapshotBefore 抛错→调用方标 snapshot-failed，不假装可撤销）；
// meta.id 须合格式且与目录名一致；目标树含软链不快照（恢复时不
// 重建指向界外的链接）；prune 只删真实目录，链接只摘链不触目标。
import {
  cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { isEmptyOrDotPathSegment } from "../runtime/value-checks.js"; /* D163 */
import { includesBackslash } from "../runtime/includes-backslash.js"; /* D302 */
import { toStringThirtySix } from "../runtime/to-string-thirty-six.js"; /* D309 */

export const SNAPSHOT_DIR = ".bw-snapshots";
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_DIR_FILES = 200;
const MAX_DIR_BYTES = 32 * 1024 * 1024;
const KEEP = 60;
/* id 形：<base36 时间>-<uuid 前 8 位 hex>，与生成处同形。 */
export const SNAPSHOT_ID_RE46 = /^[a-z0-9]+-[a-f0-9]{8}$/;

export interface SnapshotMeta {
  id: string;
  /** 工作区相对路径（posix）。 */
  path: string;
  existed: boolean;
  isDirectory: boolean;
  tool: string;
  at: number;
  sizeBytes: number;
  sha256?: string;
}

/** 真实目录断言：软链/非目录抛错；不存在则建后复验（防竞态换链）。 */
function ensureRealDir46(abs: string): void {
  try {
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || !st.isDirectory())
      throw new Error(`snapshot path is not a real directory: ${abs}`);
    return;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  mkdirSync(abs);
  const st = lstatSync(abs);
  if (st.isSymbolicLink() || !st.isDirectory())
    throw new Error(`snapshot path is not a real directory: ${abs}`);
}
function isRealDir46(abs: string): boolean {
  try { const st = lstatSync(abs); return !st.isSymbolicLink() && st.isDirectory(); }
  catch { return false; }
}
/* loopcont47 P1-9: iterative walks with depth/entry caps — deep
   trees stack-overflowed, 100k empty dirs never tripped the file
   cap and cpSync blocked the event loop. Over-cap = "too large"
   (snapshot skipped, stated), never a crash. */
const TREE_MAX_DEPTH47 = 32;
const TREE_MAX_ENTRIES47 = 5000;
/* loop79: a path is only snapshot-able in the exact normalised
   posix form listSnapshots/validMeta accept — snapshotBefore used
   to mint metas for "../x" / protected rels that list could never
   return, i.e. a promised undo that did not exist. */
export function validSnapshotRel79(rel: unknown): rel is string {
  if (typeof rel !== "string" || !rel || rel.length > 1024) return false;
  if (rel.startsWith("/") || includesBackslash(rel, "\\") || /[\u0000-\u001f\u007f]/.test(rel)) return false;
  const segs = rel.split("/");
  if (segs.some(isEmptyOrDotPathSegment) /* D163 */) return false;
  const head = segs[0];
  return head !== SNAPSHOT_DIR && head !== ".framework" && head !== ".git";
}
function treeScan47(abs: string):
  { symlink: boolean; special: boolean; files: number; bytes: number; entries: number; overCap: boolean } {
  const out = { symlink: false, special: false, files: 0, bytes: 0, entries: 0, overCap: false };
  const stack: { path: string; depth: number }[] = [{ path: abs, depth: 0 }];
  while (stack.length) {
    const { path, depth } = stack.pop()!;
    let st;
    try { st = lstatSync(path); } catch { continue; }
    if (st.isSymbolicLink()) { out.symlink = true; continue; }
    /* loop79: FIFOs/sockets/devices are not files — cpSync silently
       dropped a FIFO inside a directory snapshot (undo lost it while
       claiming success) and threw on a lone FIFO, orphaning the dir. */
    if (!st.isDirectory() && !st.isFile()) { out.special = true; continue; }
    if (!st.isDirectory()) { out.files++; out.bytes += st.size; continue; }
    if (depth > TREE_MAX_DEPTH47) { out.overCap = true; continue; }
    let kids;
    try { kids = readdirSync(path, { withFileTypes: true }); } catch { continue; }
    for (const e of kids) {
      out.entries++;
      if (out.entries > TREE_MAX_ENTRIES47) { out.overCap = true; return out; }
      if (e.isSymbolicLink()) { out.symlink = true; continue; }
      if (!e.isDirectory() && !e.isFile()) { out.special = true; continue; }
      stack.push({ path: join(path, e.name), depth: depth + 1 });
    }
  }
  return out;
}
function treeHasSymlink46(abs: string): boolean {
  return treeScan47(abs).symlink;
}

function prune(root: string, keepId?: string): void {
  const base = join(root, SNAPSHOT_DIR);
  if (!isRealDir46(base)) return;
  /* loopcont47: symlink entries in the snapshot base are unlinked
     (never followed) — the old isDirectory filter never saw them. */
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (e.isSymbolicLink()) { try { unlinkSync(join(base, e.name)); } catch { /* gone */ } }
  }
  const entries = readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.isSymbolicLink() && SNAPSHOT_ID_RE46.test(e.name))
    .map((e) => ({ name: e.name, mtime: lstatSync(join(base, e.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  /* loop79: never prune the snapshot just created — 60 dirs with
     future mtimes (clock skew / forged) evicted the fresh undo. */
  for (const old of entries.slice(KEEP).filter((e) => e.name !== keepId)) {
    const target = join(base, old.name);
    /* 复验仍是真实目录才递归删；已被换成链接则只摘链。 */
    if (isRealDir46(target)) rmSync(target, { recursive: true, force: true });
    else { try { unlinkSync(target); } catch { /* gone */ } }
  }
}

/** 写前快照：返回 meta；超限/含软链返回 null（调用方如实标注）。 */
export function snapshotBefore(
  root: string, abs: string, rel: string, tool: string,
): SnapshotMeta | null {
  if (!validSnapshotRel79(rel.split(sep).join("/")))
    throw new Error(`snapshot path is not a plain workspace-relative path: ${rel}`);
  /* loop79: existsSync is false for a dangling symlink, so it was
     recorded as "did not exist" and undo deleted the link the user
     had. lstat decides existence; links/special files skip honestly. */
  let lst = null;
  try { lst = lstatSync(abs); } catch { lst = null; }
  const existed = lst !== null;
  let isDirectory = false, sizeBytes = 0;
  if (existed) {
    const st = lst!;
    if (st.isSymbolicLink()) return null; /* 链接本身不快照内容 */
    if (!st.isDirectory() && !st.isFile()) return null; /* FIFO/socket/device */
    isDirectory = st.isDirectory();
    if (isDirectory) {
      const s = treeScan47(abs);
      if (s.symlink || s.special || s.overCap) return null;
      if (s.files > MAX_DIR_FILES || s.bytes > MAX_DIR_BYTES) return null;
      sizeBytes = s.bytes;
    } else {
      if (st.size > MAX_FILE_BYTES) return null;
      sizeBytes = st.size;
    }
  }
  const id = `${toStringThirtySix(Date.now(), 36)}-${randomUUID().slice(0, 8)}`;
  const base = join(root, SNAPSHOT_DIR);
  ensureRealDir46(base); /* .bw-snapshots 是软链→抛错，绝不写界外 */
  const dir = join(base, id);
  mkdirSync(dir);
  if (!isRealDir46(dir)) throw new Error(`snapshot dir is not a real directory: ${dir}`);
  const meta: SnapshotMeta = {
    id, path: rel.split(sep).join("/"), existed, isDirectory, tool,
    at: Date.now(), sizeBytes,
  };
  try {
    if (existed) {
      cpSync(abs, join(dir, "payload"), { recursive: true, dereference: false });
      const pscan = treeScan47(join(dir, "payload"));
      if (pscan.symlink || pscan.special)
        throw new Error("snapshot payload contains a symlink or special file; refusing");
      if (!isDirectory) {
        /* loop79: hash the payload actually stored, not the source
           (which may change between copy and hash). */
        meta.sha256 = createHash("sha256").update(readFileSync(join(dir, "payload"))).digest("hex");
      }
    }
    writeFileSync(join(dir, "meta.json"), JSON.stringify(meta), { encoding: "utf8", flag: "wx" });
  } catch (e) {
    /* loop79: a failed copy left an orphan dir eating a KEEP slot. */
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
    throw e;
  }
  prune(root, id);
  return meta;
}

function validMeta46(raw: unknown, dirName: string): SnapshotMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== "string" || m.id !== dirName || !SNAPSHOT_ID_RE46.test(m.id)) return null;
  /* loop79: "a//b", "./a", backslash and NUL paths, numeric tool and
     string sizeBytes all listed as restorable before. */
  if (!validSnapshotRel79(m.path)) return null;
  if (typeof m.existed !== "boolean" || typeof m.isDirectory !== "boolean") return null;
  if (typeof m.tool !== "string" || !m.tool || m.tool.length > 64) return null;
  if (typeof m.sizeBytes !== "number" || !Number.isFinite(m.sizeBytes) || m.sizeBytes < 0) return null;
  if (m.sha256 !== undefined && (typeof m.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(m.sha256))) return null;
  if (typeof m.at !== "number" || !Number.isFinite(m.at) || m.at <= 0) return null;
  return m as unknown as SnapshotMeta;
}

export function listSnapshots(root: string, rel?: string): SnapshotMeta[] {
  const base = join(root, SNAPSHOT_DIR);
  if (!isRealDir46(base)) return [];
  const out: SnapshotMeta[] = [];
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (!e.isDirectory() || e.isSymbolicLink() || !SNAPSHOT_ID_RE46.test(e.name)) continue;
    try {
      const metaPath = join(base, e.name, "meta.json");
      const mst = lstatSync(metaPath);
      if (mst.isSymbolicLink() || !mst.isFile() || mst.size > 64 * 1024) continue; /* loopcont47 size cap */
      const meta = validMeta46(JSON.parse(readFileSync(metaPath, "utf8")), e.name);
      if (meta && (rel === undefined || meta.path === rel.split(sep).join("/"))) out.push(meta);
    } catch { /* 坏 meta 跳过，不冒充可恢复 */ }
  }
  return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

/** 恢复一份快照到 abs（调用方已过 guard 且先快照现状）。 */
export function restoreSnapshot(root: string, meta: SnapshotMeta, abs: string): void {
  if (!SNAPSHOT_ID_RE46.test(meta.id))
    throw new Error(`invalid snapshot id: ${meta.id}`);
  /* loopcont47: restore rmSyncs the target first — root/protected
     targets refused at this entry too, not only in list filtering. */
  /* loop79: exact ".git"/".framework" slipped past the prefix-only
     check and existed=false restore deleted the whole .git; and
     abs was never checked against meta.path, so a mismatched abs
     deleted/restored over an unrelated victim file. */
  if (!validSnapshotRel79(meta.path) || abs === root)
    throw new Error(`snapshot target is protected: ${meta.path}`);
  const expectedAbs = join(root, ...meta.path.split("/"));
  if (abs !== expectedAbs)
    throw new Error(`snapshot target mismatch: meta is for ${meta.path}, refusing to restore over another path`);
  const base = join(root, SNAPSHOT_DIR);
  const dir = join(base, meta.id);
  if (!isRealDir46(base) || !isRealDir46(dir))
    throw new Error(`snapshot directory is not a real directory: ${meta.id}`);
  if (!meta.existed) {
    /* loop79: "did not exist" snapshots are for files; if the path
       is now a directory tree, shape changed — refuse instead of
       recursively deleting a tree the snapshot never recorded. */
    try {
      const cur = lstatSync(abs);
      if (cur.isDirectory() && !cur.isSymbolicLink())
        throw new Error(`snapshot recorded no file at ${meta.path} but a directory is there now; refusing to delete it`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    rmSync(abs, { recursive: true, force: true });
    return;
  }
  const payload = join(dir, "payload");
  let pst;
  try { pst = lstatSync(payload); } catch { throw new Error(`snapshot payload missing: ${meta.id}`); }
  const pscan47 = treeScan47(payload);
  if (pst.isSymbolicLink() || pscan47.symlink || pscan47.special)
    throw new Error(`snapshot payload contains a symlink or special file; refusing: ${meta.id}`);
  /* loop79: payload shape must match the meta, and a recorded hash
     must verify BEFORE the target is removed — a tampered/corrupt
     payload used to restore silently over the good file. */
  if (pst.isDirectory() !== meta.isDirectory)
    throw new Error(`snapshot payload shape does not match its meta; refusing: ${meta.id}`);
  if (!meta.isDirectory && meta.sha256) {
    const digest = createHash("sha256").update(readFileSync(payload)).digest("hex");
    if (digest !== meta.sha256)
      throw new Error(`snapshot payload failed its integrity check; refusing: ${meta.id}`);
  }
  if (pscan47.overCap || pscan47.bytes > MAX_DIR_BYTES || pscan47.files > MAX_DIR_FILES + 1)
    throw new Error(`snapshot payload is over the restore size cap; refusing: ${meta.id}`);
  /* loop79: create/verify the parent before removing the target, so
     a parent that became a file fails with the target intact. */
  mkdirSync(dirname(abs), { recursive: true });
  rmSync(abs, { recursive: true, force: true });
  cpSync(payload, abs, { recursive: true, dereference: false });
}

export function isSnapshotPath(root: string, abs: string): boolean {
  const rel = relative(root, abs);
  return rel === SNAPSHOT_DIR || rel.startsWith(SNAPSHOT_DIR + sep);
}

/* loop334 Quest 快照回滚预览判定（agent-scan 四.3「补快照回滚
   一格」）：写前快照与 file_undo 早已在，但用户问「改坏了能
   恢复吗」时模型看不见快照清单、不知道恢复会发生什么——只能
   盲调 file_undo（write 级、直接恢复）或凭记忆承诺。本判定
   把「能不能回滚、回滚会怎样」做成确定性只读面：纯函数吃
   快照 meta 表＋当前状态，合成五态（none 无快照不许承诺 /
   same 已与最近快照一致 / restore 可恢复 / remove 恢复＝
   删掉现文件须先问用户 / refused 形状已变恢复会被拒），
   附最近 10 份时间线供挑旧快照。预览本身零写入；真恢复仍
   走 file_undo 既有审批与完整性校验，本判定不构成预授权。 */
export type SnapshotVerdict334 =
  | "none" | "same" | "restore" | "remove" | "refused";

export interface SnapshotCurrent334 {
  exists: boolean;
  isDirectory: boolean;
  sizeBytes: number;
  /** 当前文件 sha256；目录/超限/链接/特殊文件为 null（不可比）。 */
  sha256: string | null;
}

export interface SnapshotEntry334 {
  id: string;
  at: string; /* ISO */
  tool: string;
  existed: boolean;
  isDirectory: boolean;
  sizeBytes: number;
}

export interface SnapshotRollback334 {
  v: 1;
  verdict: SnapshotVerdict334;
  /** 工作区相对路径（消毒后；密钥形整串不回显）。 */
  path: string;
  count: number;
  /** 是否真比对过内容哈希（false＝只凭存在性/形状判定）。 */
  compared: boolean;
  latest: SnapshotEntry334 | null;
  entries: SnapshotEntry334[];
  note: string;
}

const SECRET334 =
  /(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|AKIA[A-Z0-9]{12,}|xox[bap]-[A-Za-z0-9-]{8,}|AIza[A-Za-z0-9_-]{8,})/;

function clean334(s: unknown, cap: number): string {
  if (typeof s !== "string") return "";
  const t = s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, cap);
  return SECRET334.test(t) ? "" : t;
}

/** 当前状态只读探查：lstat 定存在性（悬空链接算存在，与
 *  snapshotBefore 同口径）；文件 ≤8MB 才算哈希（与快照上限
 *  同档），目录只报扫描字节数不算哈希。零写入。 */
export function snapshotCurrent334(abs: string): SnapshotCurrent334 {
  let st;
  try { st = lstatSync(abs); }
  catch { return { exists: false, isDirectory: false, sizeBytes: 0, sha256: null }; }
  if (st.isDirectory() && !st.isSymbolicLink()) {
    const s = treeScan47(abs);
    return { exists: true, isDirectory: true, sizeBytes: s.bytes, sha256: null };
  }
  if (!st.isFile() || st.size > MAX_FILE_BYTES)
    return { exists: true, isDirectory: false,
      sizeBytes: st.isFile() ? st.size : 0, sha256: null };
  try {
    return { exists: true, isDirectory: false, sizeBytes: st.size,
      sha256: createHash("sha256").update(readFileSync(abs)).digest("hex") };
  } catch {
    return { exists: true, isDirectory: false, sizeBytes: st.size, sha256: null };
  }
}

export function snapshotRollbackVerdict334(
  metas: readonly SnapshotMeta[],
  current: SnapshotCurrent334,
  rel: string,
): SnapshotRollback334 {
  const valid = metas
    .filter((m) => m && SNAPSHOT_ID_RE46.test(m.id)
      && Number.isFinite(m.at) && m.at > 0)
    .slice()
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  const entries: SnapshotEntry334[] = valid.slice(0, 10).map((m) => ({
    id: m.id,
    at: new Date(m.at).toISOString(),
    tool: clean334(m.tool, 64),
    existed: m.existed === true,
    isDirectory: m.isDirectory === true,
    sizeBytes: Number.isFinite(m.sizeBytes) && m.sizeBytes >= 0
      ? m.sizeBytes : 0,
  }));
  const latest = entries[0] ?? null;
  const head = valid[0];
  let verdict: SnapshotVerdict334;
  let compared = false;
  let note: string;
  if (!head || !latest) {
    verdict = "none";
    note = "No snapshot exists for this path, so there is nothing to roll back to. Do not promise recovery; offer to fix the current content instead. (Preview only, nothing was changed.)";
  } else if (!head.existed && !current.exists) {
    verdict = "same";
    note = "The latest snapshot recorded that this path did not exist, and it still does not exist. Nothing to roll back. (Preview only, nothing was changed.)";
  } else if (!head.existed && current.isDirectory) {
    verdict = "refused";
    note = "The latest snapshot recorded that this path did not exist, but a directory is there now; file_undo would refuse rather than delete a tree it never recorded. Tell the user and ask how to proceed; do not retry blindly. (Preview only, nothing was changed.)";
  } else if (!head.existed) {
    verdict = "remove";
    note = "Rolling back would DELETE the current file: the latest snapshot recorded that it did not exist before " + (latest.tool || "the earlier write") + ". Confirm with the user before calling file_undo. (Preview only, nothing was changed.)";
  } else if (!current.exists) {
    verdict = "restore";
    note = "The path is missing now and the latest snapshot holds its earlier content; file_undo can restore it. (Preview only, nothing was changed.)";
  } else if (!head.isDirectory && !current.isDirectory
      && typeof head.sha256 === "string" && current.sha256) {
    compared = true;
    if (head.sha256 === current.sha256) {
      verdict = "same";
      note = "The current content is byte-identical to the latest snapshot; rolling back would change nothing. (Preview only, nothing was changed.)";
    } else {
      verdict = "restore";
      note = "The current content differs from the latest snapshot; file_undo would restore the snapshot content (the current state is snapshotted first, so undo stays undoable). (Preview only, nothing was changed.)";
    }
  } else {
    verdict = "restore";
    note = "A snapshot exists and file_undo can restore it, but content could not be hash-compared (directory or over the size cap), so do not claim the current state is identical or different. (Preview only, nothing was changed.)";
  }
  return {
    v: 1, verdict, path: clean334(rel, 200), count: valid.length,
    compared, latest, entries, note,
  };
}
