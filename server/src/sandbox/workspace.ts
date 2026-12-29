// 工作区守卫：全部文件工具路径的统一收口（批 3 威胁面 T-3-01…T-3-05）。
// 口径：路径先词法规范化断言落在工作区根内，再对已存在目标（读）或父
// 目录（写）做 realpath 解析断言，防符号链接逃逸；`.git` 子树写拒、
// 框架配置子树（默认 `.framework/`）读写全拒；read-only 档任何写拒。
// 本文件只做路径裁决，不做任何 IO 执行（执行在 tools 层经管线进入）。

import { existsSync, lstatSync, readlinkSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";

export type WorkspaceTier = "read-only" | "workspace-write" | "container";

export interface WorkspacePolicy {
  /** 工作区根（绝对路径，构造时 realpath 化）。 */
  root: string;
  tier: WorkspaceTier;
  /** 框架配置子树名（根下第一段）：读写全拒。默认 `.framework`。 */
  configDirName?: string;
  /** 版本控制子树名：写拒、读许。默认 `.git`。 */
  gitDirName?: string;
}

export type WorkspaceErrorCode =
  | "invalid-path"
  | "outside-workspace"
  | "symlink-escape"
  | "config-denied"
  | "git-write-denied"
  | "tier-read-only";

export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;
  constructor(code: WorkspaceErrorCode, message: string) {
    super(message);
    this.name = "WorkspaceError";
    this.code = code;
  }
}

const DEFAULT_CONFIG_DIR = ".framework";
const DEFAULT_GIT_DIR = ".git";

export class WorkspaceGuard {
  readonly policy: Required<WorkspacePolicy>;
  /** realpath 后的根目录（一切断言以此为准）。 */
  readonly rootReal: string;
  /** loop87: lexical root as configured (may be a symlink alias of rootReal). */
  private readonly rootLexical: string;

  constructor(policy: WorkspacePolicy) {
    if (!policy || typeof policy !== "object" || !policy.root || !isAbsolute(policy.root)) {
      throw new WorkspaceError("invalid-path", "workspace root must be an absolute path");
    }
    // loop87: a garbage tier used to pass construction and then fail
    // open on every write (only exact "read-only" was checked).
    if (policy.tier !== "read-only" && policy.tier !== "workspace-write" && policy.tier !== "container") {
      throw new WorkspaceError("invalid-path", `workspace tier is invalid: ${String(policy.tier)}`);
    }
    if (!existsSync(policy.root)) {
      throw new WorkspaceError("invalid-path", `workspace root does not exist: ${policy.root}`);
    }
    // loop87: a file as root made every child path lexically "inside"
    // a non-directory; refuse at construction.
    if (!statSync(policy.root).isDirectory()) {
      throw new WorkspaceError("invalid-path", `workspace root is not a directory: ${policy.root}`);
    }
    this.rootReal = realpathSync(policy.root);
    this.rootLexical = resolve(policy.root);
    // loopcont26: 子树名必须是单段名——含分隔符/为空时 firstSegment
    // 永不命中，配置/.git 保护会静默失效；构造期响亮拒绝。
    for (const [label, name] of [
      ["configDirName", policy.configDirName ?? DEFAULT_CONFIG_DIR],
      ["gitDirName", policy.gitDirName ?? DEFAULT_GIT_DIR],
    ] as const) {
      if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\") || name.includes("\0")) {
        throw new WorkspaceError("invalid-path", `${label} must be a single path segment`);
      }
    }
    // loop87: frozen — guard.policy.tier mutation must not silently
    // re-tier a live guard (read-only downgrade/upgrade by alias).
    this.policy = Object.freeze({
      root: this.rootReal,
      tier: policy.tier,
      configDirName: policy.configDirName ?? DEFAULT_CONFIG_DIR,
      gitDirName: policy.gitDirName ?? DEFAULT_GIT_DIR,
    });
  }

  get tier(): WorkspaceTier {
    return this.policy.tier;
  }

  /** 绝对路径 → 工作区相对路径（展示/日志用）；根外路径原样返回。 */
  relative(absPath: string): string {
    const rel = relative(this.rootReal, absPath);
    return rel === "" ? "." : rel;
  }

  /** 词法规范化＋根内断言（不触碰文件系统）。 */
  private lexicalResolve(input: string): string {
    if (typeof input !== "string" || input.length === 0 || input.includes("\0")) {
      throw new WorkspaceError("invalid-path", "path must be a non-empty string without NUL");
    }
    let candidate = resolve(isAbsolute(input) ? input : join(this.rootReal, input));
    // loop87: paths spelled through the configured root alias (root
    // itself a symlink) map onto rootReal instead of false-escaping.
    if (this.rootLexical !== this.rootReal) {
      if (candidate === this.rootLexical) candidate = this.rootReal;
      else if (candidate.startsWith(this.rootLexical + sep)) {
        candidate = join(this.rootReal, candidate.slice(this.rootLexical.length + 1));
      }
    }
    if (candidate !== this.rootReal && !candidate.startsWith(this.rootReal + sep)) {
      throw new WorkspaceError(
        "outside-workspace",
        `path escapes the workspace: ${input}`,
      );
    }
    return normalize(candidate);
  }

  private firstSegment(absPath: string): string {
    const rel = relative(this.rootReal, absPath);
    return rel.split(sep)[0] ?? "";
  }

  private assertNotConfig(absPath: string, op: "read" | "write"): void {
    if (this.firstSegment(absPath) === this.policy.configDirName) {
      throw new WorkspaceError(
        "config-denied",
        `framework configuration subtree is not accessible via tools (${op} denied)`,
      );
    }
  }

  /**
   * 把已解析的真实路径与目标对齐：从 candidate 向上找最近的已存在祖先，
   * realpath 后拼回剩余段，断言结果仍在根内（符号链接逃逸在此现形）。
   */
  private realResolve(candidate: string): string {
    /* loopcont45 P0: existsSync is false for a DANGLING symlink, so
       the old upward walk treated `out -> /outside/new-file` as a
       plain nonexistent segment and returned the link path itself;
       the downstream write then followed the link and created the
       file outside the workspace (approval card showed an inside
       path). Walk segment by segment with lstat instead: every
       symlink segment (dangling or not, final or parent) has its
       target resolved lexically and asserted inside the root, and
       the returned path is the real target — never a link the
       writer would follow. Chains are followed with a loop cap. */
    let current = candidate;
    for (let hop = 0; hop < 40; hop++) {
      const rel = relative(this.rootReal, current);
      const parts = rel === "" ? [] : rel.split(sep);
      let acc = this.rootReal;
      let rewrote = false;
      for (let i = 0; i < parts.length; i++) {
        acc = join(acc, parts[i]!);
        let st;
        try { st = lstatSync(acc); } catch {
          /* Nonexistent segment: the verified prefix is link-free
             and inside the root, so the lexical tail is safe. */
          return join(acc, ...parts.slice(i + 1));
        }
        if (st.isSymbolicLink()) {
          const target = resolve(dirname(acc), readlinkSync(acc));
          if (target !== this.rootReal && !target.startsWith(this.rootReal + sep)) {
            throw new WorkspaceError(
              "symlink-escape",
              `path resolves outside the workspace through a symlink: ${candidate}`,
            );
          }
          current = join(target, ...parts.slice(i + 1));
          rewrote = true;
          break;
        }
      }
      if (!rewrote) return current;
    }
    throw new WorkspaceError(
      "symlink-escape",
      `path resolves through too many symlinks (loop?): ${candidate}`,
    );
  }

  /**
   * loop87: hardlink alias of a protected file. A hardlink inside the
   * workspace to .framework/* (read+write) or .git/* (write) has a
   * clean lexical path and is not a symlink, so every earlier check
   * passed while the bytes were the protected file's. Only files
   * with nlink>1 pay the scan; the protected subtree scan is capped
   * and cap-overflow fails closed for such files. Symlinks inside the
   * protected subtree are not followed.
   */
  private assertNotHardlinkProtected(absPath: string, op: "read" | "write"): void {
    let st;
    try { st = lstatSync(absPath); } catch { return; }
    if (!st.isFile() || st.nlink <= 1) return;
    const targets: { dir: string; code: WorkspaceErrorCode }[] = [
      { dir: join(this.rootReal, this.policy.configDirName), code: "config-denied" },
    ];
    if (op === "write") {
      targets.push({ dir: join(this.rootReal, this.policy.gitDirName), code: "git-write-denied" });
    }
    for (const { dir, code } of targets) {
      if (!existsSync(dir)) continue;
      let seen = 0;
      const stack = [dir];
      while (stack.length) {
        const cur = stack.pop()!;
        let entries;
        try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
        for (const entry of entries) {
          if (++seen > 10000) {
            throw new WorkspaceError(code, "protected subtree too large to verify hardlink alias; denied fail-closed");
          }
          const child = join(cur, entry.name);
          if (entry.isDirectory()) stack.push(child);
          else if (entry.isFile()) {
            try {
              const cst = lstatSync(child);
              if (cst.dev === st.dev && cst.ino === st.ino && child !== absPath) {
                throw new WorkspaceError(code, `path is a hardlink alias of a protected file (${op} denied)`);
              }
            } catch (error) {
              if (error instanceof WorkspaceError) throw error;
            }
          }
        }
      }
    }
  }

  /** 解析一个可读路径：根内＋非配置子树＋软链不逃逸，返回真实绝对路径。 */
  resolveRead(input: string): string {
    const candidate = this.lexicalResolve(input);
    this.assertNotConfig(candidate, "read");
    const resolved = this.realResolve(candidate);
    // loopcont26: 软链指向根内 .framework 时词法面看不见——解析后
    // 必须再查一遍，否则 link -> .framework 即绕过配置子树全拒。
    this.assertNotConfig(resolved, "read");
    this.assertNotHardlinkProtected(resolved, "read");
    return resolved;
  }

  /** 解析一个可写路径：在读的全部断言之外加档位与 .git 写保护。 */
  resolveWrite(input: string): string {
    if (this.policy.tier === "read-only") {
      throw new WorkspaceError("tier-read-only", "workspace tier is read-only: writes are denied");
    }
    const candidate = this.lexicalResolve(input);
    this.assertNotConfig(candidate, "write");
    if (this.firstSegment(candidate) === this.policy.gitDirName) {
      throw new WorkspaceError(
        "git-write-denied",
        "the .git subtree is read-only for tools: writes are denied",
      );
    }
    const resolved = this.realResolve(candidate);
    // loopcont26: 同上，软链指向根内 .framework/.git 的写面复查。
    this.assertNotConfig(resolved, "write");
    if (this.firstSegment(resolved) === this.policy.gitDirName) {
      throw new WorkspaceError(
        "git-write-denied",
        "the .git subtree is read-only for tools: writes are denied",
      );
    }
    this.assertNotHardlinkProtected(resolved, "write");
    return resolved;
  }

  /**
   * loopcont45: delete resolution. Deleting a symlink itself never
   * touches its target, so a dangling (or outward) link inside the
   * workspace must be deletable as a link — resolveWrite would map
   * it to its (possibly outside/nonexistent) target and refuse or
   * report not-found, stranding the link. Parent chain still goes
   * through realResolve; only the final link segment is exempt.
   */
  resolveDelete(input: string): string {
    if (this.policy.tier === "read-only") {
      throw new WorkspaceError("tier-read-only", "workspace tier is read-only: writes are denied");
    }
    const candidate = this.lexicalResolve(input);
    // loop87: the root itself is never deletable at guard level
    // (executor already refused; defense in depth for other callers).
    if (candidate === this.rootReal) {
      throw new WorkspaceError("invalid-path", "the workspace root itself cannot be deleted");
    }
    this.assertNotConfig(candidate, "write");
    if (this.firstSegment(candidate) === this.policy.gitDirName) {
      throw new WorkspaceError("git-write-denied", "the .git subtree is read-only for tools: writes are denied");
    }
    let isLink = false;
    try { isLink = lstatSync(candidate).isSymbolicLink(); } catch { /* absent */ }
    if (!isLink) return this.resolveWrite(input);
    if (candidate === this.rootReal) return candidate;
    /* loopcont46: parent-chain recheck result was DISCARDED and the
       lexical candidate returned — a parent symlink to outside /
       .framework / .git made the delete follow it out. Use the
       resolved parent + basename, and re-run config/git checks on
       the resolved path. */
    const resolvedParent = this.realResolve(dirname(candidate));
    const resolved = join(resolvedParent, candidate.slice(dirname(candidate).length + 1));
    this.assertNotConfig(resolved, "write");
    if (this.firstSegment(resolved) === this.policy.gitDirName) {
      throw new WorkspaceError("git-write-denied", "the .git subtree is read-only for tools: writes are denied");
    }
    return resolved;
  }

  /** shell/代码执行的 cwd：恒为工作区根（真实路径）。 */
  cwd(): string {
    return this.rootReal;
  }
}
