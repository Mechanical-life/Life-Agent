// 工作区浏览面（T-33 G4）：产物卡片桌面与文件树的数据源——
// 列目录/读元信息/取字节，全部经 realpath 复验防穿越：请求路径先
// 词法归一（拒绝对路径与 ..），再 realpath 后断言仍在根内（符号
// 链接跳出根同样拒绝）。只读面：不写、不删、不执行。

import { readdirSync, realpathSync, statSync, type Stats } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join, resolve, sep } from "node:path";

export interface WorkspaceEntry {
  name: string;
  /** 相对根的 POSIX 风格路径。 */
  path: string;
  kind: "dir" | "file";
  size?: number;
  mtimeMs?: number;
  ext?: string;
}

export interface WorkspaceListing {
  /** 当前目录相对路径（""＝根）。 */
  path: string;
  entries: WorkspaceEntry[];
  truncated: boolean;
}

const MAX_ENTRIES = 500;

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".zip": "application/zip",
};

export function workspaceMime(name: string): string {
  return MIME_BY_EXT[extname(name).toLowerCase()] ?? "application/octet-stream";
}

/** 内联安全的类型（图片/纯文本类）；其余一律附件下载（HTML/SVG 例外见调用方）。 */
export function workspaceInlineSafe(name: string): boolean {
  const mime = workspaceMime(name);
  return mime.startsWith("image/") && !mime.includes("svg") || mime.startsWith("text/plain") || mime.startsWith("audio/") || mime.startsWith("video/");
}

export class WorkspacePathError extends Error {
  readonly code = "workspace-path";
}

export class WorkspaceBrowser {
  readonly root: string;

  constructor(root: string) {
    let real = root;
    try {
      real = realpathSync(root);
    } catch {
      /* 根尚不存在时按字面根工作，list 时再响亮失败 */
    }
    this.root = real;
  }

  /**
   * 把请求相对路径解析为根内绝对路径；越界/绝对/穿越一律抛
   * WorkspacePathError。mustExist 时追加 realpath 复验（挡符号链接）。
   */
  resolveInside(rel: string, mustExist = true): string {
    if (typeof rel !== "string" || rel.includes("\0")) throw new WorkspacePathError("bad path");
    const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
    if (isAbsolute(rel) || clean.split("/").some((part) => part === "..")) {
      throw new WorkspacePathError("path escapes workspace root");
    }
    const abs = resolve(join(this.root, clean));
    if (abs !== this.root && !abs.startsWith(this.root + sep)) {
      throw new WorkspacePathError("path escapes workspace root");
    }
    if (mustExist) {
      let real: string;
      try {
        real = realpathSync(abs);
      } catch {
        throw new WorkspacePathError("path does not exist");
      }
      if (real !== this.root && !real.startsWith(this.root + sep)) {
        throw new WorkspacePathError("path escapes workspace root via symlink");
      }
      return real;
    }
    return abs;
  }

  private entryOf(abs: string, relBase: string, name: string, stats: Stats): WorkspaceEntry {
    const isDir = stats.isDirectory();
    return {
      name,
      path: relBase ? `${relBase}/${name}` : name,
      kind: isDir ? "dir" : "file",
      ...(isDir ? {} : { size: stats.size }),
      mtimeMs: stats.mtimeMs,
      ...(isDir ? {} : { ext: extname(name).toLowerCase() }),
    };
  }

  list(rel = ""): WorkspaceListing {
    const abs = this.resolveInside(rel);
    const stats = statSync(abs);
    if (!stats.isDirectory()) throw new WorkspacePathError("not a directory");
    const cleanBase = rel.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const names = readdirSync(abs).sort((a, b) => a.localeCompare(b));
    const entries: WorkspaceEntry[] = [];
    let truncated = false;
    for (const name of names) {
      /* loopcont34: internal metadata is not a user file — hidden
         entries (.bw-snapshots, dotfiles) and inbox/meta.json
         polluted the file tree/library (loopcont33 filtered only
         the library aggregation). List-only: resolve/read paths
         are unchanged, so agent tools keep full access. */
      if (name.startsWith(".")) continue;
      if (name === "meta.json" && /(^|\/)inbox$/.test(cleanBase)) continue;
      if (entries.length >= MAX_ENTRIES) {
        truncated = true;
        break;
      }
      let childStats: Stats;
      try {
        childStats = statSync(join(abs, name));
      } catch {
        continue; // 悬空链接等读不到的条目跳过，不整页失败
      }
      entries.push(this.entryOf(abs, cleanBase, name, childStats));
    }
    entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
    return { path: cleanBase, entries, truncated };
  }

  fileMeta(rel: string): WorkspaceEntry {
    const abs = this.resolveInside(rel);
    const stats = statSync(abs);
    const parts = rel.replace(/\\/g, "/").replace(/^\/+/, "").split("/");
    const name = parts[parts.length - 1] ?? basename(abs);
    const parent = parts.slice(0, -1).join("/");
    return this.entryOf(abs, parent, name, stats);
  }

  async readFile(rel: string): Promise<{ bytes: Buffer; name: string; mime: string }> {
    const abs = this.resolveInside(rel);
    const stats = statSync(abs);
    if (!stats.isFile()) throw new WorkspacePathError("not a file");
    const bytes = await readFile(abs);
    const name = basename(abs);
    return { bytes, name, mime: workspaceMime(name) };
  }
}
