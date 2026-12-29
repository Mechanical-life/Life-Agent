// 内置工具第一批（批 3）：文件读（窗口化默认 100 行）/写/编辑、目录、
// 搜索（只列命中文件）、shell 执行、代码运行。
// 全部文件路径先过 WorkspaceGuard（resolveRead/resolveWrite），全部
// 进程执行经 SandboxRunner；执行器本身不做审批（那是管线的阶段）。

import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readSync,
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url"; /* loopcont44 trusted tsc resolution */
import { buildZip, type ZipEntryInput } from "./zip.js";
import { SandboxError, scrubSandboxEnv, type NetworkMode, type SandboxBackend } from "../sandbox/runner.js"; /* loop97 */
import { WorkspaceError, type WorkspaceGuard } from "../sandbox/workspace.js";
import { ToolError, toolAliasChecked, toolAliasFolded as alias96, toolBadArgs as bad96, toolBoolArg, toolUnknownFields as unknown96, type ToolCallContext, type ToolExecutor } from "./types.js";
import {
  SNAPSHOT_DIR, isSnapshotPath, listSnapshots, restoreSnapshot, snapshotBefore,
  snapshotCurrent334, snapshotRollbackVerdict334, /* loop334 */
} from "./file-snapshots.js";
import type { ToolRegistry } from "./registry.js";
import type { JsonSchema } from "./validate.js"; /* loop96 */
import { stripInvisibleText as strip96 } from "../runtime/strip-invisible-text.js"; /* D135 */
import { errorMessage } from "../runtime/value-checks.js"; /* D184 */
import { utf8ByteLength } from "../runtime/utf8-byte-length.js"; /* D203 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { bufferAlloc } from "../runtime/buffer-alloc.js"; /* D221 */
import { arrayFrom } from "../runtime/array-from.js"; /* D225 */
import { promiseAll } from "../runtime/promise-all.js"; /* D228 */

export interface BuiltinDeps {
  guard: WorkspaceGuard;
  /**
   * 逐调用工作区守卫解析（T-108 批三十）：装配层按调用 actor 给出
   * 租户根守卫（如托管用户的 tenants/<botId>）；缺省恒用 guard
   * （本地自用形态原样）。文件/shell/code/打包全部内置工具同口。
   */
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  backend: SandboxBackend;
  /**
   * 执行面缺省网络档（T-84 批四十一，治理 sandbox 旋钮的装配落
   * 点）：装配按策略填（standard→"off"、relaxed→"host"）；缺省
   * "off"（隔离），与历史写死行为一致。
   */
  sandboxNetwork?: NetworkMode;
  /**
   * 出网白名单（line C）：非空且 sandboxNetwork 非 host 时，
   * shell/code 走 allowlist 档（代理只放行这些 host），而不是
   * 全封或全开。装配侧按治理姿态填缺省表，env 可覆写。
   */
  sandboxNetworkAllowlist?: readonly string[];
  /** shell/code 的默认超时与内存（可被单次参数收紧，不可放宽）。 */
  defaultTimeoutMs?: number;
  defaultMemoryLimitBytes?: number;
}

const READ_DEFAULT_LINES = 100;
const READ_MAX_LINES = 1000;
const SEARCH_MAX_RESULTS = 100;
const SEARCH_MAX_FILE_BYTES = 512 * 1024;

/* loopcont39: minimal glob (*, **, ?) for list_dir/search_files. */
export function globToRegExp39(glob: string): RegExp {
  /* loop96: {a,b} alternation and [abc]/[!abc] classes are standard
     glob; before, *.{ts,js} matched literally and returned a false
     empty listing/search. Unterminated {/[ stay literal. */
  const parse = (g: string, stop: string): [string, number] => {
    let out = "";
    let i = 0;
    while (i < g.length) {
      const c = g[i]!;
      if (stop.includes(c)) break;
      if (c === "*") {
        if (g[i + 1] === "*") { out += ".*"; i += 2; if (g[i] === "/") i++; }
        else { out += "[^/]*"; i++; }
      } else if (c === "?") { out += "[^/]"; i++; }
      else if (c === "{") {
        const alts: string[] = [];
        let j = i + 1, closed = false;
        while (j <= g.length) {
          const [part, used] = parse(g.slice(j), ",}");
          alts.push(part); j += used;
          if (g[j] === ",") { j++; continue; }
          if (g[j] === "}") { closed = true; j++; }
          break;
        }
        if (closed && alts.length > 1) { out += `(?:${alts.join("|")})`; i = j; }
        else { out += "\\{"; i++; }
      } else if (c === "[") {
        let j = i + 1;
        if (g[j] === "!" || g[j] === "^") j++;
        if (g[j] === "]") j++;
        while (j < g.length && g[j] !== "]") j++;
        if (j < g.length && j > i + 1) {
          let body = g.slice(i + 1, j);
          const neg = body.startsWith("!") || body.startsWith("^");
          if (neg) body = body.slice(1);
          body = body.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
          out += `[${neg ? "^" : ""}${body}]`; i = j + 1;
        } else { out += "\\["; i++; }
      } else { out += c.replace(/[.+^${}()|\\]/g, "\\$&"); i++; }
    }
    return [out, i];
  };
  return new RegExp("^" + parse(glob, "")[0] + "$");
}
export function globMatch39(glob: string, path: string): boolean {
  if (!glob.includes("/")) return globToRegExp39(glob).test(path.split("/").pop() ?? path);
  return globToRegExp39(glob).test(path);
}

function guardFailure(error: unknown): ToolError {
  if (error instanceof WorkspaceError) return new ToolError(error.code, error.message);
  return new ToolError("io-error", errorMessage(error)); /* D184 */
}

function runText(
  stdout: string,
  stderr: string,
  footer: string | undefined,
): string {
  let text = stdout;
  if (stderr) text += `${text ? "\n" : ""}[stderr]\n${stderr}`;
  if (footer) text += `${text ? "\n" : ""}${footer}`;
  return text;
}

interface RunFooterInfo {
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  memoryExceeded: boolean;
}

function runFooter(info: RunFooterInfo): string | undefined {
  const notes: string[] = [];
  if (info.timedOut) notes.push("killed: timeout");
  if (info.memoryExceeded) notes.push("killed: memory limit exceeded");
  if (!info.timedOut && !info.memoryExceeded) {
    if (info.signal) notes.push(`terminated by signal ${info.signal}`);
    else if (info.exitCode !== 0) notes.push(`exit code ${info.exitCode ?? "unknown"}`);
  }
  return notes.length ? `[${notes.join("; ")}]` : undefined;
}


/* loopcont43 LSP-lite pure parsers (unit-tested by extraction). */
export interface Diag43 { file: string; line: number; col: number; severity: string; message: string }
export const PY_CHECK43 = [
  "import json,sys",
  "src=open(sys.argv[1],encoding='utf-8',errors='replace').read()",
  "try:",
  " compile(src,sys.argv[1],'exec')",
  "except SyntaxError as e:",
  " print(json.dumps({'line':e.lineno or 1,'col':e.offset or 1,'message':e.msg or 'syntax error'}))",
  " sys.exit(1)",
].join("\n");
export function parsePyCheck43(stdout: string): Omit<Diag43, "file"> | null {
  try {
    const o = JSON.parse(stdout.trim()) as Record<string, unknown>;
    if (typeof o.message !== "string") return null;
    return { line: Number(o.line) || 1, col: Number(o.col) || 1,
      severity: "error", message: o.message };
  } catch { return null; }
}
export function parseNodeCheck43(stderr: string, file: string): Diag43 {
  const lines = stderr.split("\n");
  let line = 1, col = 1;
  const head = /:(\d+)(?::(\d+))?\s*$/.exec((lines[0] ?? "").trim());
  if (head) { line = Number(head[1]) || 1; col = Number(head[2]) || 1; }
  const caret = lines.findIndex((l) => /^\s*\^/.test(l));
  if (caret >= 0) col = lines[caret]!.indexOf("^") + 1;
  const errLine = lines.find((l) => /Error/.test(l)) ?? lines.find((l) => l.trim()) ?? "syntax error";
  return { file, line, col, severity: "error", message: errLine.trim().slice(0, 300) };
}
export function parseTsc43(output: string, rootReal: string): Diag43[] {
  const out: Diag43[] = [];
  for (const raw of output.split("\n")) {
    const m = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(raw.trim());
    if (!m) continue;
    let file = m[1]!;
    if (file.startsWith(rootReal)) file = file.slice(rootReal.length).replace(/^\//, "");
    out.push({ file, line: Number(m[2]) || 1, col: Number(m[3]) || 1,
      severity: m[4]!, message: `${m[5]}: ${m[6]}`.slice(0, 300) });
    /* loopcont47 P1-7: cap AFTER hidden-subtree filtering in the
       caller (parse cap 5000 here) — first-100-hidden used to crowd
       out real diagnostics and report a false clean. */
    if (out.length >= 5000) break;
  }
  return out;
}
export function extractSymbols43(text: string): { name: string; kind: string; line: number }[] {
  const patterns: [RegExp, string][] = [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/, "function"],
    [/^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, "class"], /* loop96 */
    [/^\s*(?:export\s+)?(?:declare\s+)?(?:interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/, "type"], /* loop96 */
    [/^\s*(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:<[^>]*>\s*)?(?:\(|function)/, "function"], /* loop96 */
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, "variable"],
    [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, "function"],
    [/^\s*class\s+([A-Za-z_]\w*)/, "class"],
  ];
  const out: { name: string; kind: string; line: number }[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const [re, kind] of patterns) {
      const m = re.exec(lines[i]!);
      if (m) { out.push({ name: m[1]!, kind, line: i + 1 }); break; }
    }
  }
  return out;
}

/* loop96: builtins read-only five (file_read/list_dir/search_files/
   code_diagnostics/code_symbols) — never in the cap hardening
   rotation; write/exec tools in this file are untouched. Baseline
   probe: every alias (file/start_line/limit/dir/query/name) was
   refused by schema or silently IGNORED by the executor giving
   wrong results (window ignored, dir ignored -> whole root listed,
   query -> false empty search, caseSensitive/ignoreCase ignored,
   recursive:"true" silently one level, maxEntries:0 silently 500,
   code_diagnostics path:123 silently checked the whole workspace);
   unknown fields (encoding/depth/sort/severity/limit) silently
   dropped; brace globs matched nothing; empty search pattern
   matched every line; file_read rendered 250k chars for 50 long
   lines, binary garbage with NULs, a phantom line for empty files
   and "lines 0-98 of 5" past EOF. Aliases fold, conflicts and
   unknown fields refuse by name, ranges refuse instead of silently
   clamping/defaulting, renders are capped with the truncation
   stated. Ordinary canonical calls return byte-identical text. */
const range96 = (what: string, min: number, max: number): string =>
  max > 1e9 ? `${what} must be a positive whole number`
    : `${what} must be a whole number between ${min} and ${max}`;
function int96(v: unknown, what: string, min: number, max: number): number | undefined {
  if (v === undefined) return undefined;
  let n: number;
  if (typeof v === "number" && Number.isFinite(v)) n = v;
  else if (typeof v === "string" && /^[+-]?\d+$/.test(v.normalize("NFKC").trim()))
    n = Number(v.normalize("NFKC").trim());
  else return bad96(range96(what, min, max));
  if (!Number.isInteger(n) || n < min || n > max)
    bad96(`${range96(what, min, max)} (got ${String(v)})`);
  return n;
}
const bool96 = (v: unknown, what: string): boolean | undefined =>
  toolBoolArg(v, what, { zh: true }); /* D79 */
/** Path text: single-element array unwraps; numbers refuse by name
    (a numeric path silently widened code_diagnostics to the whole
    workspace); bidi/zero-width copy artefacts are stripped. */
function pathText96(v: unknown, what = "path"): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (v.length === 1) return pathText96(v[0], what);
    return bad96(`${what} must be a single path string`);
  }
  if (typeof v !== "string") return bad96(`${what} must be a path string`);
  const t = strip96(v).replace(/[\u0000-\u001f\u007f]/g, "").trim(); /* NUL would throw in fs */
  return t ? t : undefined;
}
/** Resolve a model-supplied path, folding copy shapes ONLY when the
    literal path does not exist: surrounding quotes/backticks,
    Windows backslashes, and (file tools) a trailing :line[:col]
    suffix, which also yields the line. A literal existing file
    always wins; workspace escape errors stay the guard's. */
function resolve96(
  guard: WorkspaceGuard, raw: string, lineSuffix = false,
): { abs: string; path: string; line?: number | undefined } {
  const unquote = (p: string) =>
    (/^"[^"]*"$/.test(p) || /^'[^']*'$/.test(p) || /^`[^`]*`$/.test(p)) ? p.slice(1, -1).trim() : p;
  const cands: { path: string; line?: number }[] = [{ path: raw }];
  const folded = unquote(raw).replace(/\\/g, "/");
  if (folded !== raw) cands.push({ path: folded });
  if (lineSuffix) {
    for (const base of [...cands]) {
      const m = /^(.+?):(\d+)(?::\d+)?$/.exec(base.path);
      if (m && Number(m[2]) >= 1) cands.push({ path: unquote(m[1]!), line: Number(m[2]) });
    }
  }
  let firstResolved: { abs: string; path: string; line?: number | undefined } | undefined;
  let firstError: unknown;
  for (const c of cands) {
    let abs: string;
    try { abs = guard.resolveRead(c.path); }
    catch (error) { firstError ??= error; continue; }
    firstResolved ??= { abs, path: c.path, line: c.line };
    if (existsSync(abs)) return { abs, path: c.path, line: c.line };
  }
  if (firstResolved) return firstResolved;
  throw guardFailure(firstError);
}
/** Glob field: string or array of strings (union); >200 chars
    refuses instead of the old silent slice that changed the pattern. */
function globList96(v: unknown): string[] {
  if (v === undefined) return [];
  const items = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") bad96("glob must be a string or an array of strings");
    const g = strip96(item).trim();
    if (!g) continue;
    if (g.length > 200) bad96("glob is too long (max 200 chars)");
    try { globToRegExp39(g); } catch { bad96(`invalid glob "${g}"`); }
    out.push(g);
  }
  return out;
}
const globAny96 = (globs: string[], path: string): boolean =>
  globs.length === 0 || globs.some((g) => globMatch39(g, path));
const prop96 = (description: string): JsonSchema => ({ description });
/* loop97: builtins write/exec eight (file_write/file_edit/shell_exec/
   code_run/file_delete/file_rename/file_undo/package_project) — the
   write side loop96 explicitly left untouched, never in the cap
   rotation. Baseline probe (loop96 dist, temp workspace): aliases
   wrote/deleted/restored a file literally named "undefined"
   (file/text/cmd/src/dest/snapshot_id all ignored), missing content
   wrote the text "undefined", object content wrote "[object
   Object]", append:true silently OVERWROTE, overwrite:false silently
   overwrote, replaceAll/occurrence silently ignored, shell cwd/
   timeout(sec)/stdin/env silently ignored (timeoutMs:-5 passed to
   the backend), code_run ran javascript/js/Node/ruby AS PYTHON
   (any non-"node" fell through), recursive:false still deleted a
   directory tree, snapshot_id ignored restored the LATEST snapshot
   instead of the named one, package path/exclude ignored packaged
   the whole workspace, name "x.zip" made "x.zip.zip". Aliases fold
   or the option really works; unknown/conflicting/out-of-range
   refuse by name; ordinary canonical calls return identical text. */
/** Present alias value where "" is a real value (content/newText);
    null/undefined = omitted; differing aliases refuse. */
function present97(args: Record<string, unknown>, names: string[], what: string): unknown {
  const r = toolAliasChecked(args, names, what,
    { canon: (v) => (typeof v === "string" ? v : JSON.stringify(v) ?? "") });
  if (r.error) bad96(r.error);
  return r.value;
}
/** Text field: strings pass, numbers/booleans fold to their text
    (content:123 wrote "123" before and still does); objects/arrays
    refuse instead of writing "[object Object]"/comma-joins. */
function str97(v: unknown, what: string, max: number): string | undefined {
  if (v === undefined) return undefined;
  let t: string;
  if (typeof v === "string") t = v;
  else if (typeof v === "number" && Number.isFinite(v)) t = String(v);
  else if (typeof v === "boolean") t = String(v);
  else return bad96(`${what} must be a string`);
  if (t.length > max) bad96(`${what} is too long (max ${max} chars)`);
  return t;
}
/** Write-side path: quotes/backslashes fold ONLY when the literal
    path does not exist (a literal existing file always wins, as in
    loop96 reads); a folded candidate that escapes the workspace is
    dropped when the literal resolves inside. */
function writePath97(
  guard: WorkspaceGuard, raw: string,
  resolve: (p: string) => string,
): { abs: string; path: string } {
  const unquote = (p: string) =>
    (/^"[^"]*"$/.test(p) || /^'[^']*'$/.test(p) || /^`[^`]*`$/.test(p)) ? p.slice(1, -1).trim() : p;
  const cands = [raw];
  const folded = unquote(raw).replace(/\\/g, "/");
  if (folded !== raw) cands.push(folded);
  const resolved: { abs: string; path: string }[] = [];
  let firstError: unknown;
  for (const c of cands) {
    try { resolved.push({ abs: resolve(c), path: c }); }
    catch (error) { firstError ??= error; }
  }
  if (!resolved.length) throw guardFailure(firstError);
  for (const r of resolved) {
    try { lstatSync(r.abs); return r; } catch { /* not existing */ }
  }
  return resolved[resolved.length - 1]!;
}
function snapNote97(snap: { snapshotId?: string; snapshotSkipped?: string }): string {
  if (snap.snapshotId) return ` (snapshot ${snap.snapshotId}, undo with file_undo)`;
  return snap.snapshotSkipped === "snapshot-failed"
    ? " (no snapshot: snapshot failed — not undoable)"
    : " (no snapshot: too large)";
}
/** IO failure without leaking the host path (EISDIR used to return
    the absolute workspace path to the model). */
function io97(error: unknown, rel: string): ToolError {
  const code = (error as NodeJS.ErrnoException)?.code;
  return new ToolError("io-error", `${code ? code + ": " : ""}cannot access ${rel}`);
}
interface RunOpts97 {
  cwdRel?: string | undefined;
  timeoutMs?: number | undefined;
  cappedNote?: string | undefined;
  env?: Record<string, string> | undefined;
  input?: string | undefined;
}
const RUN_OPT_FIELDS97 = ["cwd", "dir", "workingDirectory", "working_directory",
  "timeoutMs", "timeout_ms", "timeout", "timeoutSec", "timeoutSeconds", "timeout_seconds",
  "stdin", "input", "env", "environment"];
/** Shared shell/code options, all real: cwd (validated in-workspace
    directory; applied by cd/chdir inside the run — passing it as the
    sandbox cwd would bind only that subtree as /workspace and hide
    the rest), timeout in ms or seconds (range refuses, policy cap
    stated instead of silent), stdin, env (secret/loader keys refuse
    by name instead of the sandbox silently stripping them). */
function runOpts97(
  guard: WorkspaceGuard, args: Record<string, unknown>,
  defaultTimeoutMs: number | undefined,
): RunOpts97 {
  const out: RunOpts97 = {};
  const rawCwd = pathText96(alias96(args,
    ["cwd", "dir", "workingDirectory", "working_directory"], "cwd"), "cwd");
  if (rawCwd && rawCwd !== ".") {
    const resolved = resolve96(guard, rawCwd);
    if (!existsSync(resolved.abs))
      throw new ToolError("not-found", `cwd not found: ${resolved.path}`);
    if (!statSync(resolved.abs).isDirectory())
      throw new ToolError("not-a-directory", `cwd is not a directory: ${resolved.path}`);
    out.cwdRel = guard.relative(resolved.abs);
  }
  const msRaw = alias96(args, ["timeoutMs", "timeout_ms"], "timeoutMs");
  const secRaw = alias96(args,
    ["timeout", "timeoutSec", "timeoutSeconds", "timeout_seconds"], "timeout");
  let reqMs: number | undefined;
  if (msRaw !== undefined) reqMs = int96(msRaw, "timeoutMs", 100, 300_000);
  if (secRaw !== undefined) {
    const sec = typeof secRaw === "string"
      ? Number(secRaw.normalize("NFKC").trim()) : secRaw;
    if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0)
      bad96("timeout must be a positive number of seconds");
    const secMs = Math.round((sec as number) * 1000);
    if (reqMs !== undefined && reqMs !== secMs)
      bad96(`conflicting timeoutMs ${reqMs} and timeout ${sec}s; send one`);
    reqMs = int96(secMs, "timeoutMs", 100, 300_000);
  }
  if (reqMs !== undefined) {
    if (defaultTimeoutMs !== undefined && reqMs > defaultTimeoutMs) {
      out.timeoutMs = defaultTimeoutMs;
      out.cappedNote = `[timeout capped at ${defaultTimeoutMs}ms by policy (requested ${reqMs}ms)]`;
    } else out.timeoutMs = reqMs;
  } else if (defaultTimeoutMs !== undefined) out.timeoutMs = defaultTimeoutMs;
  const stdin = str97(present97(args, ["stdin", "input"], "stdin"), "stdin", 65_536);
  if (stdin) out.input = stdin;
  const envRaw = present97(args, ["env", "environment"], "env");
  if (envRaw !== undefined) {
    if (typeof envRaw !== "object" || Array.isArray(envRaw))
      bad96("env must be an object of name/value pairs");
    const entries = Object.entries(envRaw as Record<string, unknown>);
    if (entries.length > 32) bad96("env has too many entries (max 32)");
    const env: Record<string, string> = {};
    for (const [k, v] of entries) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) bad96(`invalid env name "${k}"`);
      env[k] = str97(v, `env.${k}`, 4096) ?? "";
    }
    const kept = scrubSandboxEnv(env);
    const stripped = Object.keys(env).filter((k) => !(k in kept));
    if (stripped.length)
      bad96(`env ${stripped.join(", ")} would be stripped by the sandbox (secret/loader keys never enter it); remove them`);
    if (entries.length) out.env = env;
  }
  return out;
}
function capRun97(text: string): string {
  return text.length > 60_000
    ? text.slice(0, 60_000) + "\n[output truncated at 60000 chars]"
    : text;
}


export function registerBuiltinTools(registry: ToolRegistry, deps: BuiltinDeps): void {
  const { guard, backend } = deps;
  const guardFor = (context: ToolCallContext): WorkspaceGuard =>
    deps.guardFor?.(context) ?? guard;
  // 写前快照（ForgeMind 批）：.bw-snapshots 本体拒绝工具直写；
  // 快照失败/超限不挡原操作，但回执如实标注不可撤销。
  const snap = (guard: WorkspaceGuard, abs: string, tool: string) => {
    if (isSnapshotPath(guard.rootReal, abs)) {
      throw new ToolError("protected-path", `${SNAPSHOT_DIR} is managed by file snapshots and cannot be written directly`);
    }
    try {
      const meta = snapshotBefore(guard.rootReal, abs, guard.relative(abs), tool);
      return meta ? { snapshotId: meta.id } : { snapshotSkipped: "too-large" as const };
    } catch {
      return { snapshotSkipped: "snapshot-failed" as const };
    }
  };

  const fileRead: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "filepath", "filename",
      "startLine", "start_line", "fromLine", "line", "start",
      "maxLines", "max_lines", "limit", "lines", "count",
      "endLine", "end_line", "toLine",
      "snapshots", "snapshot", "versions"]); /* loop334 */
    const rawPath = pathText96(alias96(args, ["path", "file", "filepath", "filename"], "path"));
    if (!rawPath) bad96("file_read needs a path");
    /* loop334 Quest 快照回滚预览：snapshots=true 只读列快照
       时间线＋回滚判定（details.snapshot334 卡面），零写入、
       不开审批；文件已删/是目录也能查（普通读会 not-found/
       not-a-file，预览面正是为「改坏了/删没了能恢复吗」而设）。
       与行窗口参数同给明拒，不静默忽略。真恢复仍走 file_undo。 */
    const snapPreview334 = bool96(alias96(args,
      ["snapshots", "snapshot", "versions"], "snapshots"), "snapshots");
    if (snapPreview334) {
      for (const k of ["startLine", "start_line", "fromLine", "line", "start",
        "maxLines", "max_lines", "limit", "lines", "count",
        "endLine", "end_line", "toLine"]) {
        if (args[k] !== undefined)
          bad96(`snapshots preview does not take ${k}; send path with snapshots=true only`);
      }
      const { abs } = resolve96(guard, rawPath);
      if (abs === guard.rootReal || isSnapshotPath(guard.rootReal, abs))
        throw new ToolError("protected-path",
          "the workspace root and the snapshot store have no rollback preview");
      const rel = guard.relative(abs).split(sep).join("/");
      const verdict = snapshotRollbackVerdict334(
        listSnapshots(guard.rootReal, rel),
        snapshotCurrent334(abs), rel);
      const lines = [
        `Rollback preview for ${rel}: ${verdict.verdict} (${verdict.count} snapshot(s))`,
        verdict.note,
      ];
      for (const e of verdict.entries) {
        lines.push(`- ${e.id} ${e.at} via ${e.tool || "?"} ${e.existed ? `${e.sizeBytes} bytes${e.isDirectory ? " (directory)" : ""}` : "(did not exist)"}`);
      }
      if (verdict.count > verdict.entries.length)
        lines.push(`(${verdict.count - verdict.entries.length} older snapshot(s) not listed)`);
      return { text: lines.join("\n"), details: { snapshot334: verdict } };
    }
    const resolved = resolve96(guard, rawPath, true);
    const abs = resolved.abs;
    if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${resolved.path}`);
    if (!statSync(abs).isFile()) throw new ToolError("not-a-file", `not a regular file: ${resolved.path}`);
    const startArg = int96(alias96(args,
      ["startLine", "start_line", "fromLine", "line", "start"], "startLine"),
      "startLine", 1, Number.MAX_SAFE_INTEGER);
    if (startArg !== undefined && resolved.line !== undefined && startArg !== resolved.line)
      bad96(`conflicting startLine ${startArg} and path suffix :${resolved.line}; send one`);
    const startLine = startArg ?? resolved.line ?? 1;
    const endLine = int96(alias96(args, ["endLine", "end_line", "toLine"], "endLine"),
      "endLine", 1, Number.MAX_SAFE_INTEGER);
    let maxLines = int96(alias96(args,
      ["maxLines", "max_lines", "limit", "lines", "count"], "maxLines"),
      "maxLines", 1, READ_MAX_LINES);
    if (endLine !== undefined) {
      if (endLine < startLine)
        bad96(`endLine ${endLine} is before startLine ${startLine}`);
      const span = endLine - startLine + 1;
      if (span > READ_MAX_LINES)
        bad96(`requested ${span} lines; maxLines is capped at ${READ_MAX_LINES} per read — page with startLine`);
      if (maxLines !== undefined && maxLines !== span)
        bad96(`conflicting maxLines ${maxLines} and endLine span ${span}; send one`);
      maxLines = span;
    }
    maxLines ??= READ_DEFAULT_LINES;
    // loopcont26 streaming window (see git history): only window
    // lines are kept, total lines still counted. loop96: NUL bytes
    // refuse as binary instead of rendering garbage; CRLF/BOM are
    // normalised for display; a line over 4000 chars and a render
    // over 60000 chars truncate WITH a stated marker (50 long lines
    // used to return 250k chars into the model context).
    const slice: string[] = [];
    let totalLines = 0;
    let pending = "";
    let sawBytes = false;
    const pushLine96 = (raw: string): void => {
      let line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      if (totalLines === 1 && line.startsWith("\ufeff")) line = line.slice(1);
      if (line.length > 4000) line = line.slice(0, 4000) + "…[line truncated]";
      slice.push(line);
    };
    const fd = openSync(abs, "r");
    try {
      const buf = bufferAlloc(64 * 1024);
      for (;;) {
        const read = readSync(fd, buf, 0, buf.length, null);
        if (read === 0) break;
        sawBytes = true;
        if (buf.subarray(0, read).includes(0))
          throw new ToolError("binary-file",
            `${guard.relative(abs)} looks binary (contains NUL bytes); file_read returns text only`);
        pending += buf.subarray(0, read).toString("utf8");
        let idx: number;
        while ((idx = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, idx);
          pending = pending.slice(idx + 1);
          totalLines++;
          if (totalLines >= startLine && slice.length < maxLines) pushLine96(line);
        }
        if (pending.length > 200_000) pending = pending.slice(0, 200_000);
      }
    } finally {
      closeSync(fd);
    }
    if (pending.length > 0) {
      totalLines++;
      if (totalLines >= startLine && slice.length < maxLines) pushLine96(pending);
    }
    if (!sawBytes) {
      return { text: `[${guard.relative(abs)} · lines 0-0 of 0]\n(empty file)` };
    }
    // Char cap across the window, cut on a line boundary.
    const shown: string[] = [];
    let chars = 0, charCapped = false;
    for (const line of slice) {
      if (shown.length && chars + line.length + 1 > 60_000) { charCapped = true; break; }
      shown.push(line); chars += line.length + 1;
    }
    const endShown = shown.length ? startLine + shown.length - 1 : 0;
    const header = `[${guard.relative(abs)} · lines ${shown.length ? startLine : 0}-${endShown} of ${totalLines}]`;
    let text = `${header}\n${shown.join("\n")}`;
    if (charCapped)
      text += `\n[output truncated at 60000 chars; continue with startLine=${startLine + shown.length}]`;
    else if (!shown.length && startLine > totalLines)
      text += `\n[startLine ${startLine} is past the end of the file (${totalLines} lines)]`;
    return { text };
  };
  registry.register(
    {
      name: "file_read",
      description:
        "Read a text file inside the workspace, windowed (default 100 lines, max 1000; long lines and total output truncate with a stated marker). Paths are confined to the workspace; a path:line suffix, backslashes and surrounding quotes are folded when the literal path does not exist. With snapshots=true it instead returns a read-only rollback preview: the snapshot timeline for the path plus a verdict on what file_undo would do (none/same/restore/remove/refused) — use it first when the user asks 能恢复到改之前吗 / 改坏了能回滚吗 / can you roll this back, and never promise recovery before previewing. Aliases file/start_line/limit/endLine/versions are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file path (aliases: file, filepath)"),
          file: prop96("Alias of path"), filepath: prop96("Alias of path"),
          filename: prop96("Alias of path"),
          startLine: prop96("First line, 1-based (aliases: start_line, fromLine)"),
          start_line: prop96("Alias of startLine"), fromLine: prop96("Alias of startLine"),
          line: prop96("Alias of startLine"), start: prop96("Alias of startLine"),
          maxLines: prop96("Lines to return, 1-1000 (aliases: limit, lines)"),
          max_lines: prop96("Alias of maxLines"), limit: prop96("Alias of maxLines"),
          lines: prop96("Alias of maxLines"), count: prop96("Alias of maxLines"),
          endLine: prop96("Last line, inclusive; alternative to maxLines (alias: end_line)"),
          end_line: prop96("Alias of endLine"), toLine: prop96("Alias of endLine"),
          snapshots: prop96("true = read-only rollback preview (snapshot timeline + verdict) instead of file content (aliases: snapshot, versions)"), /* loop334 */
          snapshot: prop96("Alias of snapshots"), versions: prop96("Alias of snapshots"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    fileRead,
  );

  const fileWrite: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "filepath", "filename",
      "content", "text", "body", "append", "overwrite", "mode",
      "createDirs", "createDirectories", "mkdir", "makeDirs",
      "encoding", "charset"]);
    const rawPath = pathText96(alias96(args,
      ["path", "file", "filepath", "filename"], "path"));
    if (!rawPath) bad96("file_write needs a path");
    const content = str97(present97(args, ["content", "text", "body"], "content"),
      "content", 1024 * 1024);
    if (content === undefined) bad96("file_write needs content (send \"\" for an empty file)");
    const encoding = str97(alias96(args, ["encoding", "charset"], "encoding"), "encoding", 32);
    if (encoding !== undefined && !/^utf-?8$/i.test(encoding.trim()))
      bad96(`encoding "${encoding}" is not supported; file_write writes UTF-8 text`);
    let append = bool96(args.append, "append") ?? false;
    let overwrite = bool96(args.overwrite, "overwrite");
    const mode = str97(args.mode, "mode", 16)?.trim().toLowerCase();
    if (mode !== undefined) {
      const m = { overwrite: "overwrite", w: "overwrite", append: "append", a: "append",
        create: "create", "create-only": "create", x: "create" }[mode];
      if (!m) bad96(`mode must be overwrite, append or create (got "${mode}")`);
      if (m === "append" && args.append !== undefined && !append)
        bad96("conflicting mode append and append=false; send one");
      if (m === "overwrite" && overwrite === false)
        bad96("conflicting mode overwrite and overwrite=false; send one");
      if (m === "create" && append)
        bad96("conflicting mode create and append=true; send one");
      if (m === "append") append = true;
      if (m === "create") overwrite = false;
    }
    if (append && overwrite === false)
      bad96("conflicting append=true and overwrite=false; send one");
    const createDirs = bool96(alias96(args,
      ["createDirs", "createDirectories", "mkdir", "makeDirs"], "createDirs"),
      "createDirs") ?? true;
    const { abs } = writePath97(guard, rawPath, (p) => guard.resolveWrite(p));
    const rel = guard.relative(abs);
    let exists = false;
    try {
      const st = lstatSync(abs);
      exists = true;
      if (st.isDirectory())
        throw new ToolError("is-directory", `path is a directory: ${rel}`);
    } catch (error) {
      if (error instanceof ToolError) throw error;
    }
    if (exists && overwrite === false)
      throw new ToolError("already-exists",
        `file already exists and overwrite=false: ${rel}`);
    if (!createDirs && !existsSync(dirname(abs)))
      throw new ToolError("not-found",
        `parent directory does not exist and createDirs=false: ${rel}`);
    const snapshot = snap(guard, abs, "file_write");
    try {
      mkdirSync(dirname(abs), { recursive: true });
      if (append) appendFileSync(abs, content, "utf8");
      else writeFileSync(abs, content, "utf8");
    } catch (error) { throw io97(error, rel); }
    return {
      text: `${append ? "appended" : "wrote"} ${utf8ByteLength(content)} bytes to ${rel}${snapNote97(snapshot)}`,
      details: { ...snapshot },
    };
  };
  registry.register(
    {
      name: "file_write",
      description: "Write (create or overwrite) a UTF-8 text file inside the workspace; append=true appends, overwrite=false refuses an existing file, mode is overwrite/append/create. Aliases file/text are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file path (aliases: file, filepath)"),
          file: prop96("Alias of path"), filepath: prop96("Alias of path"),
          filename: prop96("Alias of path"),
          content: prop96("Full file content, max 1M chars (aliases: text, body)"),
          text: prop96("Alias of content"), body: prop96("Alias of content"),
          append: prop96("Append instead of overwriting"),
          overwrite: prop96("false = refuse if the file already exists"),
          mode: prop96("overwrite, append or create"),
          createDirs: prop96("Create parent directories (default true)"),
          createDirectories: prop96("Alias of createDirs"),
          mkdir: prop96("Alias of createDirs"), makeDirs: prop96("Alias of createDirs"),
          encoding: prop96("Only utf8 is supported"),
          charset: prop96("Alias of encoding"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    fileWrite,
  );

  const fileEdit: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "filepath", "filename",
      "oldText", "old_text", "old", "search", "find",
      "newText", "new_text", "new", "replace", "replacement",
      "replaceAll", "replace_all", "all", "occurrence"]);
    const rawPath = pathText96(alias96(args,
      ["path", "file", "filepath", "filename"], "path"));
    if (!rawPath) bad96("file_edit needs a path");
    const oldText = str97(present97(args,
      ["oldText", "old_text", "old", "search", "find"], "oldText"),
      "oldText", 1024 * 1024);
    if (!oldText) bad96("file_edit needs a non-empty oldText");
    const newText = str97(present97(args,
      ["newText", "new_text", "new", "replace", "replacement"], "newText"),
      "newText", 1024 * 1024);
    if (newText === undefined)
      bad96("file_edit needs newText (send \"\" to delete the matched text)");
    const replaceAll = bool96(alias96(args,
      ["replaceAll", "replace_all", "all"], "replaceAll"), "replaceAll") ?? false;
    const occurrence = int96(args.occurrence, "occurrence", 1, Number.MAX_SAFE_INTEGER);
    if (replaceAll && occurrence !== undefined)
      bad96("conflicting replaceAll and occurrence; send one");
    const { abs, path } = writePath97(guard, rawPath, (p) => guard.resolveWrite(p));
    if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${path}`);
    if (statSync(abs).isDirectory())
      throw new ToolError("is-directory", `path is a directory: ${guard.relative(abs)}`);
    if (statSync(abs).size > 16 * 1024 * 1024)
      throw new ToolError("too-large",
        `${guard.relative(abs)} is over 16MB; file_edit works on smaller text files`);
    let content: string;
    try { content = readFileSync(abs, "utf8"); }
    catch (error) { throw io97(error, guard.relative(abs)); }
    if (content.includes("\0"))
      throw new ToolError("binary-file",
        `${guard.relative(abs)} looks binary (contains NUL bytes); file_edit works on text only`);
    const starts: number[] = [];
    for (let i = content.indexOf(oldText); i >= 0; i = content.indexOf(oldText, i + oldText.length))
      starts.push(i);
    if (starts.length === 0) {
      throw new ToolError("edit-not-found", "oldText does not occur in the file; no edit applied");
    }
    if (!replaceAll && occurrence === undefined && starts.length > 1) {
      throw new ToolError(
        "edit-ambiguous",
        `oldText occurs ${starts.length} times; refusing to guess — provide a longer, unique oldText, or occurrence/replaceAll`,
      );
    }
    if (occurrence !== undefined && occurrence > starts.length)
      bad96(`occurrence ${occurrence} is past the ${starts.length} occurrence(s) of oldText`);
    const snapshot = snap(guard, abs, "file_edit");
    let next: string;
    let count: number;
    if (replaceAll) {
      count = starts.length;
      next = content.split(oldText).join(newText);
    } else {
      count = 1;
      const at = starts[(occurrence ?? 1) - 1]!;
      next = content.slice(0, at) + newText + content.slice(at + oldText.length);
    }
    try { writeFileSync(abs, next, "utf8"); }
    catch (error) { throw io97(error, guard.relative(abs)); }
    return {
      text: `edited ${guard.relative(abs)} (${count} replacement${count === 1 ? "" : "s"})${snapNote97(snapshot)}`,
      details: { ...snapshot },
    };
  };
  registry.register(
    {
      name: "file_edit",
      description: "Replace one unique occurrence of oldText with newText in a workspace file; replaceAll=true replaces every occurrence, occurrence=N replaces the Nth. Aliases old_text/search and new_text/replace are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file path (aliases: file, filepath)"),
          file: prop96("Alias of path"), filepath: prop96("Alias of path"),
          filename: prop96("Alias of path"),
          oldText: prop96("Exact text to replace (aliases: old_text, search)"),
          old_text: prop96("Alias of oldText"), old: prop96("Alias of oldText"),
          search: prop96("Alias of oldText"), find: prop96("Alias of oldText"),
          newText: prop96("Replacement text; \"\" deletes (aliases: new_text, replace)"),
          new_text: prop96("Alias of newText"), new: prop96("Alias of newText"),
          replace: prop96("Alias of newText"), replacement: prop96("Alias of newText"),
          replaceAll: prop96("Replace every occurrence"),
          replace_all: prop96("Alias of replaceAll"), all: prop96("Alias of replaceAll"),
          occurrence: prop96("Replace only the Nth occurrence (1-based)"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    fileEdit,
  );

  const listDir: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "dir", "directory", "folder",
      "recursive", "recurse", "deep", "glob", "pattern", "filter", "include",
      "maxEntries", "max_entries", "limit", "max"]);
    const rawPath = pathText96(alias96(args, ["path", "dir", "directory", "folder"], "path")) ?? ".";
    const resolved = resolve96(guard, rawPath);
    const abs = resolved.abs;
    if (!existsSync(abs)) throw new ToolError("not-found", `directory not found: ${resolved.path}`);
    if (!statSync(abs).isDirectory()) throw new ToolError("not-a-directory", `not a directory: ${resolved.path}`);
    const globs = globList96(alias96(args, ["glob", "pattern", "filter", "include"], "glob"));
    const recursiveArg = bool96(alias96(args, ["recursive", "recurse", "deep"], "recursive"), "recursive");
    // Explicit recursive=false is respected even with a glob (the old
    // shape forced recursion and returned deeper entries than asked).
    const recursive = recursiveArg ?? globs.length > 0;
    const maxEntries = int96(alias96(args,
      ["maxEntries", "max_entries", "limit", "max"], "maxEntries"),
      "maxEntries", 1, 2000) ?? 500;
    const skip = new Set([guard.policy.configDirName, guard.policy.gitDirName, "node_modules", SNAPSHOT_DIR]);
    const out: string[] = [];
    let capped = false;
    let chars = 0;
    let seenAny = false;
    const walk = (dir: string, rel: string, depth: number): void => {
      if (capped || depth > 16) return;
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        seenAny = true;
        if (skip.has(entry.name)) continue;
        const r = rel ? `${rel}/${entry.name}` : entry.name;
        const isDir = entry.isDirectory();
        if (globAny96(globs, r)) {
          let size = "";
          if (!isDir) { try { size = `\t${statSync(join(dir, entry.name)).size}`; } catch { /* race */ } }
          const row = isDir ? `${r}/` : `${r}${size}`;
          if (out.length >= maxEntries || (out.length && chars + row.length + 1 > 60_000)) {
            capped = true; return;
          }
          out.push(row); chars += row.length + 1;
        }
        if (recursive && isDir) walk(join(dir, entry.name), r, depth + 1);
        if (capped) return;
      }
    };
    walk(abs, "", 0);
    if (!out.length) {
      return {
        text: globs.length
          ? `(no entries match glob ${globs.map((g) => `"${g}"`).join(", ")} under ${guard.relative(abs) || "."})`
          : seenAny ? "(no entries)" : "(empty directory)",
        details: { count: 0, capped: false },
      };
    }
    return {
      text: out.join("\n") + (capped ? `\n[truncated at ${out.length} entries; narrow with path/glob]` : ""),
      details: { count: out.length, capped },
    };
  };
  registry.register(
    {
      name: "list_dir",
      description: "List a workspace directory. Default: one level, names only (dirs end with /). recursive=true walks subdirectories (relative paths + file sizes); glob filters (e.g. \"**/*.ts\", \"*.{ts,js}\" or an array of globs, implies recursive unless recursive=false); maxEntries caps output (default 500, truncation is stated). Aliases dir/pattern/limit are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace directory (default: root; aliases: dir, directory)"),
          dir: prop96("Alias of path"), directory: prop96("Alias of path"),
          folder: prop96("Alias of path"),
          recursive: prop96("Walk subdirectories (aliases: recurse, deep)"),
          recurse: prop96("Alias of recursive"), deep: prop96("Alias of recursive"),
          glob: prop96("Glob filter or array of globs, e.g. **/*.ts (aliases: pattern, filter)"),
          pattern: prop96("Alias of glob"), filter: prop96("Alias of glob"),
          include: prop96("Alias of glob"),
          maxEntries: prop96("Cap on entries returned, 1-2000 (alias: limit)"),
          max_entries: prop96("Alias of maxEntries"), limit: prop96("Alias of maxEntries"),
          max: prop96("Alias of maxEntries"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    listDir,
  );

  const searchFiles: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["pattern", "query", "q", "text", "search", "keyword",
      "regex", "isRegex", "useRegex", "path", "dir", "directory", "scope", "file",
      "glob", "include", "filter", "contextLines", "context_lines", "context",
      "maxHits", "max_hits", "limit", "maxResults", "max",
      "caseSensitive", "case_sensitive", "ignoreCase", "caseInsensitive"]);
    const patternRaw = alias96(args,
      ["pattern", "query", "q", "text", "search", "keyword"], "pattern");
    if (patternRaw === undefined) bad96("search_files needs a pattern");
    const patternItems = Array.isArray(patternRaw) ? patternRaw : [patternRaw];
    const patterns: string[] = [];
    for (const item of patternItems) {
      if (typeof item !== "string" && !(typeof item === "number" && Number.isFinite(item)))
        bad96("pattern must be a string (or an array of strings for any-of search)");
      const pat = strip96(String(item));
      if (!pat) bad96("pattern must not be empty (an empty pattern matches every line)");
      if (pat.length > 500) throw new ToolError("invalid-pattern", "search pattern is too long (max 500 chars)");
      patterns.push(pat);
    }
    const useRegex = bool96(alias96(args, ["regex", "isRegex", "useRegex"], "regex"), "regex") ?? false;
    const caseSensitive = bool96(alias96(args,
      ["caseSensitive", "case_sensitive"], "caseSensitive"), "caseSensitive");
    const ignoreCase = bool96(alias96(args,
      ["ignoreCase", "caseInsensitive"], "ignoreCase"), "ignoreCase");
    if (caseSensitive !== undefined && ignoreCase !== undefined && caseSensitive === ignoreCase)
      bad96("conflicting caseSensitive and ignoreCase; send one");
    let insensitive = ignoreCase ?? (caseSensitive !== undefined ? !caseSensitive : false);
    let matcher: (line: string) => boolean;
    if (useRegex) {
      let source = patterns.map((pat) => `(?:${pat})`).join("|");
      let flags = "";
      // /pattern/flags delimiter shape folds when regex=true.
      const delim = patterns.length === 1
        ? /^\/(.+)\/([ims]*)$/.exec(patterns[0]!) : null;
      if (delim) { source = delim[1]!; flags = delim[2]!; }
      if (insensitive && !flags.includes("i")) flags += "i";
      if (flags.includes("i")) insensitive = true;
      let regex: RegExp;
      try { regex = new RegExp(source, flags); }
      catch { throw new ToolError("invalid-pattern", `invalid regular expression: ${patterns.join(" | ")}`); }
      matcher = (line) => regex.test(line);
    } else if (insensitive) {
      const needles = patterns.map((pat) => pat.toLowerCase());
      matcher = (line) => {
        const hay = line.toLowerCase();
        return needles.some((n) => hay.includes(n));
      };
    } else {
      matcher = (line) => patterns.some((pat) => line.includes(pat));
    }
    /* loopcont39 grep shape retained: path:line:text + context.
       loop96: maxHits counts MATCH lines (context lines used to eat
       the cap), binary/oversize skips are stated instead of a false
       "no hits", and an empty result says so. */
    const contextLines = int96(alias96(args,
      ["contextLines", "context_lines", "context"], "contextLines"),
      "contextLines", 0, 3) ?? 0;
    const maxHits = int96(alias96(args,
      ["maxHits", "max_hits", "limit", "maxResults", "max"], "maxHits"),
      "maxHits", 1, 500) ?? 200;
    const globs = globList96(alias96(args, ["glob", "include", "filter"], "glob"));
    const root = guard.cwd();
    let startDir = root;
    const rawPath = pathText96(alias96(args,
      ["path", "dir", "directory", "scope", "file"], "path"));
    if (rawPath) {
      const resolved = resolve96(guard, rawPath, true);
      startDir = resolved.abs;
      if (!existsSync(startDir)) throw new ToolError("not-found", `path not found: ${resolved.path}`);
    }
    const skipDirs = new Set([guard.policy.gitDirName, guard.policy.configDirName, "node_modules", SNAPSHOT_DIR]);
    const hits: string[] = [];
    let matchCount = 0;
    let capped = false;
    let skipped = 0;
    const scanFile = (full: string): void => {
      const rel = relative(root, full).split(sep).join("/");
      if (!globAny96(globs, rel)) return;
      let buffer: Buffer;
      try {
        if (statSync(full).size > SEARCH_MAX_FILE_BYTES) { skipped++; return; }
        buffer = readFileSync(full);
      } catch { return; }
      if (buffer.includes(0)) { skipped++; return; }
      const lines = buffer.toString("utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!matcher(lines[i]!)) continue;
        if (matchCount >= maxHits) { capped = true; return; }
        matchCount++;
        for (let c = Math.max(0, i - contextLines); c < i; c++)
          hits.push(`${rel}:${c + 1}- ${lines[c]!.slice(0, 300)}`);
        hits.push(`${rel}:${i + 1}: ${lines[i]!.slice(0, 300)}`);
        for (let c = i + 1; c <= Math.min(lines.length - 1, i + contextLines); c++)
          hits.push(`${rel}:${c + 1}- ${lines[c]!.slice(0, 300)}`);
      }
    };
    const walk = (dir: string, depth = 0): void => {
      if (capped || depth > 32) return;
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (capped) return;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) walk(full, depth + 1); }
        else if (entry.isFile()) scanFile(full);
      }
    };
    if (statSync(startDir).isDirectory()) walk(startDir);
    else if (globs.length && !globAny96(globs, relative(root, startDir).split(sep).join("/"))) {
      return {
        text: `(no matches — glob ${globs.map((g) => `"${g}"`).join(", ")} does not match ${relative(root, startDir).split(sep).join("/")})`,
        details: { count: 0, capped: false },
      };
    } else scanFile(startDir);
    const notes: string[] = [];
    if (capped) notes.push(`[truncated at ${maxHits} hits; narrow with path/glob]`);
    if (skipped) notes.push(`[${skipped} file(s) skipped as binary or over 512KB — not searched]`);
    return {
      text: (hits.length ? hits.join("\n") : "(no matches)")
        + (notes.length ? `\n${notes.join("\n")}` : ""),
      details: { count: hits.length, capped },
    };
  };
  registry.register(
    {
      name: "search_files",
      description: "Search workspace text files (substring, or regex with regex=true; an array pattern matches any of them; ignoreCase/caseSensitive control case) and return hit lines as path:line: text. Optional: path (file or subdirectory to scope), glob (e.g. **/*.ts, *.{ts,js}, or an array), contextLines 0-3 (context lines marked path:line-), maxHits (default 200 match lines, truncation stated; binary/oversize skips are stated). Aliases query/limit/context are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          pattern: prop96("Substring or regex to find; array = any-of (aliases: query, q)"),
          query: prop96("Alias of pattern"), q: prop96("Alias of pattern"),
          text: prop96("Alias of pattern"), search: prop96("Alias of pattern"),
          keyword: prop96("Alias of pattern"),
          regex: prop96("Treat pattern as a regular expression (alias: isRegex)"),
          isRegex: prop96("Alias of regex"), useRegex: prop96("Alias of regex"),
          path: prop96("Scope to this workspace file/directory (aliases: dir, scope)"),
          dir: prop96("Alias of path"), directory: prop96("Alias of path"),
          scope: prop96("Alias of path"), file: prop96("Alias of path"),
          glob: prop96("Only files matching this glob or array of globs (alias: include)"),
          include: prop96("Alias of glob"), filter: prop96("Alias of glob"),
          contextLines: prop96("Context lines around each hit, 0-3 (alias: context)"),
          context_lines: prop96("Alias of contextLines"), context: prop96("Alias of contextLines"),
          maxHits: prop96("Cap on match lines returned, 1-500 (aliases: limit, maxResults)"),
          max_hits: prop96("Alias of maxHits"), limit: prop96("Alias of maxHits"),
          maxResults: prop96("Alias of maxHits"), max: prop96("Alias of maxHits"),
          caseSensitive: prop96("Default true; false = case-insensitive"),
          case_sensitive: prop96("Alias of caseSensitive"),
          ignoreCase: prop96("True = case-insensitive search"),
          caseInsensitive: prop96("Alias of ignoreCase"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    searchFiles,
  );

  // D65: shell_exec/code_run 共用同一沙箱运行＋回执收口（选项与
  // 回执表达式逐字搬移：网络档/超时/env/stdin/内存与 outcome 字段
  // 读序同旧双副本；文件内 helper，不导出）。
  const runSandbox65 = async (
    command: string[], guard: WorkspaceGuard, opts: RunOpts97,
  ) => {
    const outcome = await backend.run({
      command,
      cwd: guard.cwd(),
      fsIsolation: "workspace",
      ...(deps.sandboxNetwork === "host"
        ? { network: "host" as const }
        : deps.sandboxNetworkAllowlist?.length
          ? { network: "allowlist" as const, networkAllowlist: deps.sandboxNetworkAllowlist }
          : { network: deps.sandboxNetwork ?? "off" }),
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      ...(opts.env ? { env: opts.env } : {}),
      ...(opts.input !== undefined ? { input: opts.input } : {}),
      ...(deps.defaultMemoryLimitBytes !== undefined
        ? { memoryLimitBytes: deps.defaultMemoryLimitBytes }
        : {}),
    });
    let text = capRun97(runText(outcome.stdout, outcome.stderr, runFooter(outcome)));
    if (opts.cappedNote) text += `${text ? "\n" : ""}${opts.cappedNote}`;
    return {
      text,
      details: {
        exitCode: outcome.exitCode,
        signal: outcome.signal,
        timedOut: outcome.timedOut,
        memoryExceeded: outcome.memoryExceeded,
      },
    };
  };

  const shellExec: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["command", "cmd", "script", ...RUN_OPT_FIELDS97]);
    const command = str97(present97(args, ["command", "cmd", "script"], "command"),
      "command", 16 * 1024);
    if (!command || !command.trim()) bad96("shell_exec needs a non-empty command");
    const opts = runOpts97(guard, args, deps.defaultTimeoutMs);
    const effective = opts.cwdRel
      ? `cd -- '${opts.cwdRel.replace(/'/g, `'\\''`)}' && (\n${command}\n)`
      : command;
    return runSandbox65(["/bin/sh", "-c", effective], guard, opts);
  };
  registry.register(
    {
      name: "shell_exec",
      description: `Run a shell command inside the sandbox (isolated root: only the workspace at /workspace is visible, host files and other users' data do not exist inside; network ${deps.sandboxNetwork === "host" ? "host (sandbox relaxed by governance policy)" : deps.sandboxNetworkAllowlist?.length ? `allowlist only (${deps.sandboxNetworkAllowlist.join(", ")}) via proxy env` : "off"}; time/CPU/memory/output limits apply). Optional cwd (workspace subdirectory), timeoutMs or timeout (seconds), stdin, env. Aliases cmd/script are accepted; unknown fields are refused by name.`,
      parameters: {
        type: "object",
        properties: {
          command: prop96("Shell command to run (aliases: cmd, script)"),
          cmd: prop96("Alias of command"), script: prop96("Alias of command"),
          cwd: prop96("Workspace subdirectory to run in (alias: dir)"),
          dir: prop96("Alias of cwd"),
          workingDirectory: prop96("Alias of cwd"),
          working_directory: prop96("Alias of cwd"),
          timeoutMs: prop96("Timeout in ms, 100-300000 (alias: timeout_ms)"),
          timeout_ms: prop96("Alias of timeoutMs"),
          timeout: prop96("Timeout in seconds (aliases: timeoutSec)"),
          timeoutSec: prop96("Alias of timeout"),
          timeoutSeconds: prop96("Alias of timeout"),
          timeout_seconds: prop96("Alias of timeout"),
          stdin: prop96("Text fed to the command's stdin (alias: input)"),
          input: prop96("Alias of stdin"),
          env: prop96("Extra environment variables (alias: environment)"),
          environment: prop96("Alias of env"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "exec",
    },
    shellExec,
  );

  const codeRun: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["language", "lang", "code", "source", "snippet", "script",
      ...RUN_OPT_FIELDS97]);
    const langRaw = str97(alias96(args, ["language", "lang"], "language"), "language", 32);
    if (!langRaw) bad96("code_run needs a language (node or python)");
    const langKey = langRaw.trim().toLowerCase().replace(/^\./, "");
    const language = {
      node: "node", nodejs: "node", js: "node", javascript: "node", mjs: "node",
      python: "python", python3: "python", py: "python",
    }[langKey];
    if (!language)
      bad96(`language "${langRaw}" is not supported; code_run runs node or python (use shell_exec for other interpreters)`);
    const code = str97(present97(args, ["code", "source", "snippet", "script"], "code"),
      "code", 64 * 1024);
    if (!code || !code.trim()) bad96("code_run needs non-empty code");
    const opts = runOpts97(guard, args, deps.defaultTimeoutMs);
    let effective = code;
    if (opts.cwdRel) {
      if (language === "python" && /^\s*(?:#[^\n]*\n\s*)*(?:from\s+__future__\s+import)/.test(code))
        bad96("cwd cannot combine with a __future__ import in python code; chdir inside the code instead");
      effective = language === "node"
        ? `process.chdir(${JSON.stringify(opts.cwdRel)});` + code
        : `import os as _bw_os97; _bw_os97.chdir(${JSON.stringify(opts.cwdRel)});` + code;
    }
    const argv =
      language === "node"
        ? [process.execPath, "--input-type=module", "-e", effective]
        : ["python3", "-c", effective];
    return runSandbox65(argv, guard, opts);
  };
  registry.register(
    {
      name: "code_run",
      description: `Run a code snippet (node or python; js/javascript/py fold to the same) inside the sandbox (isolated root: only the workspace at /workspace is visible; network ${deps.sandboxNetwork === "host" ? "host (sandbox relaxed by governance policy)" : deps.sandboxNetworkAllowlist?.length ? `allowlist only (${deps.sandboxNetworkAllowlist.join(", ")}) via proxy env` : "off"}; limits apply). Optional cwd, timeoutMs or timeout (seconds), stdin, env. Aliases lang/source are accepted; unknown fields and unsupported languages are refused by name.`,
      parameters: {
        type: "object",
        properties: {
          language: prop96("node or python (js/javascript/py accepted; alias: lang)"),
          lang: prop96("Alias of language"),
          code: prop96("Code to run (aliases: source, snippet)"),
          source: prop96("Alias of code"), snippet: prop96("Alias of code"),
          script: prop96("Alias of code"),
          cwd: prop96("Workspace subdirectory to run in (alias: dir)"),
          dir: prop96("Alias of cwd"),
          workingDirectory: prop96("Alias of cwd"),
          working_directory: prop96("Alias of cwd"),
          timeoutMs: prop96("Timeout in ms, 100-300000 (alias: timeout_ms)"),
          timeout_ms: prop96("Alias of timeoutMs"),
          timeout: prop96("Timeout in seconds (aliases: timeoutSec)"),
          timeoutSec: prop96("Alias of timeout"),
          timeoutSeconds: prop96("Alias of timeout"),
          timeout_seconds: prop96("Alias of timeout"),
          stdin: prop96("Text fed to stdin (alias: input)"),
          input: prop96("Alias of stdin"),
          env: prop96("Extra environment variables (alias: environment)"),
          environment: prop96("Alias of env"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "exec",
    },
    codeRun,
  );

  // —— SA 迁移批一（M-29/M-28）：删除/重命名/打包导出 ——
  // 删除与重命名都先过 WorkspaceGuard 的写侧解析（出界即拒），
  // 风险档 write（审批口径由策略层裁：SA 口径 delete 留卡——框架
  // 的审批策略按 riskClass＋工具名在装配侧配置，本层不写死）。

  const fileDelete: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "filepath", "filename",
      "recursive", "recurse", "force"]);
    const rawPath = pathText96(alias96(args,
      ["path", "file", "filepath", "filename"], "path"));
    if (!rawPath) bad96("file_delete needs a path");
    const recursive = bool96(alias96(args, ["recursive", "recurse"], "recursive"),
      "recursive");
    const force = bool96(args.force, "force") ?? false;
    const { abs, path } = writePath97(guard, rawPath, (p) => guard.resolveDelete(p));
    // loopcont26: path="." 解析到工作区根本体，递归删除即整区
    // 抹除且快照必然 too-large 跳过、无撤销——根目录永不许删。
    if (abs === guard.rootReal) {
      throw new ToolError("protected-path", "the workspace root itself cannot be deleted");
    }
    let stat;
    try { stat = lstatSync(abs); }
    catch {
      if (force) return { text: `already absent: ${path} (force)`, details: {} };
      throw new ToolError("not-found", `file not found: ${path}`);
    }
    const isDir = stat.isDirectory() && !stat.isSymbolicLink();
    if (isDir && recursive === false && readdirSync(abs).length > 0)
      throw new ToolError("not-empty",
        `${guard.relative(abs)} is a non-empty directory and recursive=false; nothing deleted`);
    const snapshot = snap(guard, abs, "file_delete");
    try { rmSync(abs, { recursive: isDir, force: false }); }
    catch (error) { throw io97(error, guard.relative(abs)); }
    return {
      text: `deleted ${guard.relative(abs)}${stat.isDirectory() ? " (directory, recursively)" : ""}${snapNote97(snapshot)}`,
      details: { ...snapshot },
    };
  };
  registry.register(
    {
      name: "file_delete",
      description: "Delete a file or directory inside the workspace; recursive=false refuses a non-empty directory, force=true treats an absent path as already deleted. A pre-delete snapshot is taken when size allows (undo with file_undo); approval policy applies. Aliases file/filepath are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace path to delete (aliases: file, filepath)"),
          file: prop96("Alias of path"), filepath: prop96("Alias of path"),
          filename: prop96("Alias of path"),
          recursive: prop96("false = refuse a non-empty directory (alias: recurse)"),
          recurse: prop96("Alias of recursive"),
          force: prop96("true = an absent path counts as already deleted"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    fileDelete,
  );

  const fileRename: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["from", "src", "source", "oldPath", "path",
      "to", "dest", "destination", "newPath", "target",
      "overwrite", "createDirs", "createDirectories", "mkdir", "makeDirs"]);
    const rawFrom = pathText96(alias96(args,
      ["from", "src", "source", "oldPath", "path"], "from"), "from");
    const rawTo = pathText96(alias96(args,
      ["to", "dest", "destination", "newPath", "target"], "to"), "to");
    if (!rawFrom) bad96("file_rename needs a from path");
    if (!rawTo) bad96("file_rename needs a to path");
    const overwrite = bool96(args.overwrite, "overwrite") ?? false;
    const createDirs = bool96(alias96(args,
      ["createDirs", "createDirectories", "mkdir", "makeDirs"], "createDirs"),
      "createDirs") ?? true;
    const from = writePath97(guard, rawFrom, (p) => guard.resolveWrite(p));
    const to = writePath97(guard, rawTo, (p) => guard.resolveWrite(p));
    const absFrom = from.abs;
    const absTo = to.abs;
    // loopcont26: 改名此前不查快照区与根目录——可把 .bw-snapshots
    // 整个搬走/把文件搬进快照区冒充快照，也可搬工作区根本体。
    if (absFrom === guard.rootReal || absTo === guard.rootReal) {
      throw new ToolError("protected-path", "the workspace root itself cannot be renamed");
    }
    if (isSnapshotPath(guard.rootReal, absFrom) || isSnapshotPath(guard.rootReal, absTo)) {
      throw new ToolError("protected-path", `${SNAPSHOT_DIR} is managed by file snapshots and cannot be renamed into or out of`);
    }
    if (absFrom === absTo)
      bad96(`from and to are the same path: ${guard.relative(absFrom)}`);
    /* loopcont45: lstat, not existsSync — a dangling link is a real
       directory entry (renamable source, occupied target). */
    const lexists45 = (x: string) => { try { lstatSync(x); return true; } catch { return false; } };
    if (!lexists45(absFrom)) throw new ToolError("not-found", `file not found: ${from.path}`);
    let note = "";
    let details: Record<string, unknown> = {};
    if (lexists45(absTo)) {
      if (!overwrite) throw new ToolError("already-exists", `target already exists: ${to.path}`);
      const targetStat = lstatSync(absTo);
      if (targetStat.isDirectory() && !targetStat.isSymbolicLink())
        throw new ToolError("is-directory",
          `target is a directory and overwrite only replaces files: ${to.path}`);
      const snapshot = snap(guard, absTo, "file_rename");
      try { rmSync(absTo, { force: false }); }
      catch (error) { throw io97(error, guard.relative(absTo)); }
      note = ` (overwrote existing target${snapNote97(snapshot).replace(/^ \(/, ", ").replace(/\)$/, "")})`;
      details = { ...snapshot };
    }
    if (!createDirs && !existsSync(dirname(absTo)))
      throw new ToolError("not-found",
        `parent directory does not exist and createDirs=false: ${to.path}`);
    try {
      mkdirSync(dirname(absTo), { recursive: true });
      renameSync(absFrom, absTo);
    } catch (error) { throw io97(error, guard.relative(absTo)); }
    return {
      text: `renamed ${guard.relative(absFrom)} -> ${guard.relative(absTo)}${note}`,
      ...(objectKeyCount(details) ? { details } : {}),
    };
  };
  registry.register(
    {
      name: "file_rename",
      description: "Rename or move a file/directory inside the workspace. Refuses to overwrite an existing target unless overwrite=true (files only; the overwritten target is snapshotted first). Aliases src/dest and path/newPath are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          from: prop96("Current workspace path (aliases: src, source, path)"),
          src: prop96("Alias of from"), source: prop96("Alias of from"),
          oldPath: prop96("Alias of from"), path: prop96("Alias of from"),
          to: prop96("New workspace path (aliases: dest, destination, newPath)"),
          dest: prop96("Alias of to"), destination: prop96("Alias of to"),
          newPath: prop96("Alias of to"), target: prop96("Alias of to"),
          overwrite: prop96("Replace an existing target file (snapshotted first)"),
          createDirs: prop96("Create parent directories (default true)"),
          createDirectories: prop96("Alias of createDirs"),
          mkdir: prop96("Alias of createDirs"), makeDirs: prop96("Alias of createDirs"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    fileRename,
  );

  const fileUndo: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "filepath", "filename",
      "snapshotId", "snapshot_id", "id", "snapshot"]);
    const rawPath = pathText96(alias96(args,
      ["path", "file", "filepath", "filename"], "path"));
    if (!rawPath) bad96("file_undo needs a path");
    const wantedRaw = present97(args,
      ["snapshotId", "snapshot_id", "id", "snapshot"], "snapshotId");
    let wanted: string | undefined;
    if (wantedRaw !== undefined) {
      if (typeof wantedRaw !== "string" || !wantedRaw.trim())
        bad96("snapshotId must be the snapshot id string from the earlier write/edit/delete result");
      wanted = wantedRaw.trim();
    }
    const { abs } = writePath97(guard, rawPath, (p) => guard.resolveWrite(p));
    if (isSnapshotPath(guard.rootReal, abs)) {
      throw new ToolError("protected-path", `${SNAPSHOT_DIR} cannot be an undo target`);
    }
    /* loopcont47 P1-9: undo of the workspace root itself would
       rmSync-recursive the whole workspace. */
    if (abs === guard.rootReal) {
      throw new ToolError("protected-path", "the workspace root itself cannot be an undo target");
    }
    const rel = guard.relative(abs);
    const candidates = listSnapshots(guard.rootReal, rel);
    const meta = wanted ? candidates.find((m) => m.id === wanted) : candidates[0];
    if (!meta)
      throw new ToolError("no-snapshot", wanted
        ? `no snapshot ${wanted} for ${rel} (${candidates.length} snapshot(s) available)`
        : `no snapshot available for ${rel}`);
    // 撤销前先快照现状：撤销本身可再撤销。
    const before = snap(guard, abs, "file_undo");
    restoreSnapshot(guard.rootReal, meta, abs);
    return {
      text: meta.existed
        ? `restored ${rel} from snapshot ${meta.id} (${meta.tool}, ${isoFromMs(meta.at)})`
        : `removed ${rel} (snapshot ${meta.id} recorded it did not exist before ${meta.tool})`,
      details: { restoredSnapshotId: meta.id, ...before },
    };
  };
  registry.register(
    {
      name: "file_undo",
      description:
        "Undo the last file_write/file_edit/file_delete on a workspace file by restoring its pre-write snapshot (or a specific snapshotId; an unknown id refuses instead of restoring the latest). Preview first with file_read snapshots=true when the user asks whether rollback is possible, and confirm with the user when the preview verdict is remove (rollback deletes the current file). The current state is snapshotted first, so undo is itself undoable. Aliases file/snapshot_id are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file path (aliases: file, filepath)"),
          file: prop96("Alias of path"), filepath: prop96("Alias of path"),
          filename: prop96("Alias of path"),
          snapshotId: prop96("Specific snapshot to restore (aliases: snapshot_id, id)"),
          snapshot_id: prop96("Alias of snapshotId"),
          id: prop96("Alias of snapshotId"),
          snapshot: prop96("Alias of snapshotId"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    fileUndo,
  );

  const PACKAGE_MAX_FILES = 2000;
  const PACKAGE_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
  // loopcont26: .framework（框架配置子树，读写全拒面）此前不在
  // 跳过表——打包导出会把配置/凭据材料一并打进 zip。按守卫的
  // configDirName 动态跳过（见 walk 内判定）。
  const PACKAGE_SKIP_DIRS = new Set(["node_modules", ".git", ".svn", ".hg", SNAPSHOT_DIR]);

  const packageProject: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["name", "output", "archive", "filename",
      "path", "dir", "source", "subdir",
      "include", "exclude", "overwrite"]);
    const nameRaw = str97(alias96(args,
      ["name", "output", "archive", "filename"], "name"), "name", 128);
    let name = nameRaw?.trim() ? nameRaw.trim() : "project";
    if (/\.zip$/i.test(name)) name = name.slice(0, -4);
    if (!name || name === "." || name === ".." || name.length > 100
      || !/^[A-Za-z0-9._-]+$/.test(name)) {
      throw new ToolError("bad-name", `package name must be a plain file name, got: ${nameRaw ?? name}`);
    }
    const overwrite = bool96(args.overwrite, "overwrite");
    const includes = globList96(args.include);
    const excludes = globList96(args.exclude);
    const root = guard.cwd();
    const rawPath = pathText96(alias96(args,
      ["path", "dir", "source", "subdir"], "path"));
    let startDir = root;
    let sourceRel = "";
    if (rawPath && rawPath !== ".") {
      const resolved = resolve96(guard, rawPath);
      if (!existsSync(resolved.abs))
        throw new ToolError("not-found", `path not found: ${resolved.path}`);
      if (!statSync(resolved.abs).isDirectory())
        throw new ToolError("not-a-directory", `path is not a directory: ${resolved.path}`);
      startDir = resolved.abs;
      sourceRel = guard.relative(startDir);
    }
    const outAbs = join(root, `${name}.zip`);
    if (overwrite === false && existsSync(outAbs))
      throw new ToolError("already-exists",
        `${name}.zip already exists and overwrite=false`);
    const entries: ZipEntryInput[] = [];
    let totalBytes = 0;
    let skipped = 0;
    const walk = (dir: string): void => {
      for (const item of readdirSync(dir, { withFileTypes: true })) {
        const abs = join(dir, item.name);
        const rel = relative(startDir, abs).split(sep).join("/");
        if (item.isDirectory()) {
          if (PACKAGE_SKIP_DIRS.has(item.name) || item.name === guard.policy.configDirName) {
            // Internal snapshot/config dirs skip silently (stating
            // them every package is noise); user dirs count.
            if (item.name !== SNAPSHOT_DIR && item.name !== guard.policy.configDirName)
              skipped++;
            continue;
          }
          walk(abs);
          continue;
        }
        if (!item.isFile()) { skipped++; continue; }
        if (abs === outAbs) continue; // 不把上次的包再包进去
        if (excludes.length && globAny96(excludes, rel)) { skipped++; continue; }
        if (includes.length && !globAny96(includes, rel)) { skipped++; continue; }
        const size = statSync(abs).size;
        totalBytes += size;
        if (totalBytes > PACKAGE_MAX_TOTAL_BYTES) {
          throw new ToolError("too-large", `workspace exceeds the ${PACKAGE_MAX_TOTAL_BYTES} byte package cap`);
        }
        entries.push({ name: rel, absPath: abs });
        if (entries.length > PACKAGE_MAX_FILES) {
          throw new ToolError("too-many-files", `workspace exceeds the ${PACKAGE_MAX_FILES} file package cap`);
        }
      }
    };
    walk(startDir);
    if (!entries.length)
      throw new ToolError("nothing-to-package",
        `nothing to package${sourceRel ? ` under ${sourceRel}` : ""}${includes.length || excludes.length ? " after include/exclude filters" : ""}; no zip written`);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const zip = buildZip(entries);
    try { writeFileSync(outAbs, zip); }
    catch (error) { throw io97(error, `${name}.zip`); }
    return {
      text: `packaged ${entries.length} files (${totalBytes} bytes)${sourceRel ? ` from ${sourceRel}/` : ""} into ${name}.zip (${zip.length} bytes)${skipped ? `; skipped ${skipped} entr${skipped === 1 ? "y" : "ies"} (node_modules/.git/snapshots/symlinks/filters)` : ""}`,
      details: {
        files: entries.length, sourceBytes: totalBytes, zipBytes: zip.length,
        ...(skipped ? { skipped } : {}),
        ...(sourceRel ? { sourceDir: sourceRel } : {}),
      },
    };
  };
  registry.register(
    {
      name: "package_project",
      description:
        "Package the workspace (or a path subdirectory) into a .zip at the workspace root, honouring include/exclude globs (skips node_modules/.git/snapshots/symlinks and the package itself, and says how many entries were skipped; size/file caps apply). Aliases output/dir are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          name: prop96("Package name without .zip (aliases: output, archive)"),
          output: prop96("Alias of name"), archive: prop96("Alias of name"),
          filename: prop96("Alias of name"),
          path: prop96("Package only this workspace subdirectory (aliases: dir, source)"),
          dir: prop96("Alias of path"), source: prop96("Alias of path"),
          subdir: prop96("Alias of path"),
          include: prop96("Only files matching this glob or array of globs"),
          exclude: prop96("Skip files matching this glob or array of globs"),
          overwrite: prop96("false = refuse if the .zip already exists"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    packageProject,
  );

  /* ---------------- loopcont43: LSP-lite ----------------
     code_diagnostics + code_symbols (REPORT42-exp A1). No resident
     language server (multi-tenant sandbox model): deterministic
     checkers already on the box, argv through the sandbox backend,
     network off. A missing checker is stated, never a fake pass. */
  const DIAG_EXTS43 = new Set(["js", "mjs", "cjs", "py", "json", "ts", "tsx", "mts", "cts"]);
  const collectCodeFiles43 = (guard: WorkspaceGuard, startAbs: string, cap: number)
    : { files: string[]; truncated: boolean; skippedOversize44: number } => {
    const skip = new Set([guard.policy.gitDirName, guard.policy.configDirName, "node_modules", SNAPSHOT_DIR]);
    const files: string[] = [];
    let truncated = false;
    let skippedOversize44 = 0; /* loopcont44: oversize skips are stated, not silent */
    const consider = (full: string): void => {
      const ext = (full.split(".").pop() ?? "").toLowerCase();
      if (!DIAG_EXTS43.has(ext)) return;
      try { if (statSync(full).size > SEARCH_MAX_FILE_BYTES) { skippedOversize44 += 1; return; } } catch { return; }
      if (files.length >= cap) { truncated = true; return; }
      files.push(full);
    };
    let seen47 = 0;
    const walk = (dir: string, depth = 0): void => {
      if (depth > 32) { truncated = true; return; } /* loopcont47: stated, not silent */
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (++seen47 > 20000) { truncated = true; return; }
        const full = join(dir, entry.name);
        if (entry.isDirectory()) { if (!skip.has(entry.name)) walk(full, depth + 1); }
        else if (entry.isFile()) consider(full);
      }
    };
    if (statSync(startAbs).isDirectory()) walk(startAbs); else consider(startAbs);
    files.sort();
    return { files, truncated, skippedOversize44 };
  };
  /* loopcont44 P0: the TypeScript checker is the PLATFORM's own
     tsc (botwork's installed typescript), never a binary from the
     workspace. The old code executed
     <workspace>/node_modules/typescript/bin/tsc at read riskClass
     inside the Explore/Plan presets — a planted fake tsc was
     arbitrary code execution with host paths visible. A workspace
     without platform tsc gets an honest unavailable note. */
  const trustedTsc44 = (): string | null => {
    const here44 = dirname(fileURLToPath(import.meta.url));
    for (const cand44 of [
      join(here44, "..", "..", "node_modules", "typescript", "bin", "tsc"),
      join(here44, "..", "..", "..", "node_modules", "typescript", "bin", "tsc"),
    ]) {
      try {
        const pkg44 = JSON.parse(readFileSync(join(dirname(cand44), "..", "package.json"), "utf8")) as { name?: string };
        if (pkg44.name === "typescript" && existsSync(cand44)) return cand44;
      } catch { /* keep looking */ }
    }
    return null;
  };
  const runChecker43 = async (guard: WorkspaceGuard, argv: string[], timeoutMs: number) => {
    /* loopcont44: node/python checkers run fs-isolated (workspace
       at /workspace, host paths do not exist) with argv paths
       mapped into the root; isolation unavailable = checker
       unavailable, never a silent unisolated run. */
    const mapped44 = argv.map((a) => a === guard.rootReal ? "/workspace"
      : a.startsWith(guard.rootReal + sep) ? "/workspace/" + a.slice(guard.rootReal.length + 1).split(sep).join("/") : a);
    try {
      const out44 = await backend.run({
        command: mapped44, cwd: guard.cwd(), network: "off", timeoutMs,
        fsIsolation: "workspace",
      });
      // loop110: 装配失败由后端以 fs-isolation-unavailable 抛错
      // （就绪 token 确认），命令伪造标记+125 不再冒充装配失败。
      return out44;
    } catch (error) {
      if (error instanceof SandboxError
        && (error.code === "spawn-failed" || error.code === "fs-isolation-unavailable")) return null;
      throw error;
    }
  };

  const codeDiagnostics: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    /* loop96: alias/unknown/non-string path face. Before, {file:…}
       and {path:123} silently checked the WHOLE workspace and
       reported its result as the requested file's. */
    unknown96(args, ["path", "file", "dir", "directory", "scope", "target"]);
    let startAbs = guard.cwd();
    const rawPath96 = pathText96(alias96(args,
      ["path", "file", "dir", "directory", "scope", "target"], "path"));
    if (rawPath96) {
      const resolved = resolve96(guard, rawPath96, true);
      startAbs = resolved.abs;
      if (!existsSync(startAbs)) throw new ToolError("not-found", `path not found: ${resolved.path}`);
    }
    const { files, truncated, skippedOversize44 } = collectCodeFiles43(guard, startAbs, 60);
    if (!files.length) {
      return {
        text: `No checkable files found (supported: .js/.mjs/.cjs via node --check, .py via py_compile, .json via parse, .ts/.tsx via the platform tsc).${skippedOversize44 ? ` ${skippedOversize44} file(s) were skipped as too large to check.` : ""} Nothing was checked — this is not a pass.`,
        details: { diagnostics: [], checkedFiles: 0, truncated, skippedOversize: skippedOversize44 },
      };
    }
    const diags: Diag43[] = [];
    const checkersMissing = new Set<string>();
    const rel = (abs: string) => guard.relative(abs).split(sep).join("/");
    const tsFiles: string[] = [];
    /* loopcont44: 4-way concurrency with a 60s total budget (60
       serial spawns x 15s could hang a turn for many minutes);
       files past the budget are stated as unchecked. */
    const deadline44 = Date.now() + 60_000;
    let unchecked44 = 0;
    /* loopcont46: count files a checker actually ran on — checker-
       missing (node/python) files used to inflate "checked". */
    let checked46 = 0;
    /* loopcont47 P1-7: scrub hidden-subtree paths anywhere in the
       message (custom config/git dir names included). */
    const scrubNames47 = [guard.policy.configDirName, SNAPSHOT_DIR,
      guard.policy.gitDirName, "node_modules"]
      .filter(Boolean).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const scrubDiag46 = (s: string) => s
      .replace(new RegExp(`(^|[\\s'"(=/])(?:${scrubNames47})(?:/[^\\s'"]*)?`, "g"), "$1[hidden]")
      .split(guard.rootReal).join("[workspace]")
      .split("/workspace/").join("");
    const checkOne44 = async (abs: string): Promise<void> => {
      if (Date.now() > deadline44) { unchecked44 += 1; return; }
      const ext = (abs.split(".").pop() ?? "").toLowerCase();
      if (ext === "json") {
        checked46 += 1;
        try { JSON.parse(readFileSync(abs, "utf8")); }
        catch (error) {
          const msg = errorMessage(error); /* D184 */
          const pos = /position (\d+)/.exec(msg);
          let line = 1, col = 1;
          if (pos) {
            const upto = readFileSync(abs, "utf8").slice(0, Number(pos[1]));
            line = upto.split("\n").length;
            col = upto.length - upto.lastIndexOf("\n");
          }
          diags.push({ file: rel(abs), line, col, severity: "error", message: scrubDiag46(`invalid JSON: ${msg}`) });
        }
      } else if (ext === "py") {
        const out = await runChecker43(guard, ["python3", "-c", PY_CHECK43, abs], 15_000);
        if (!out) { checkersMissing.add("python3"); return; }
        checked46 += 1;
        if (out.exitCode !== 0) {
          const parsed = parsePyCheck43(out.stdout);
          diags.push(parsed
            ? { file: rel(abs), ...parsed, message: scrubDiag46(parsed.message) }
            : { file: rel(abs), line: 1, col: 1, severity: "error", message: scrubDiag46((out.stderr || out.stdout).slice(0, 300)) });
        }
      } else if (ext === "ts" || ext === "tsx" || ext === "mts" || ext === "cts") {
        tsFiles.push(abs);
      } else {
        const out = await runChecker43(guard, [process.execPath, "--check", abs], 15_000);
        if (!out) { checkersMissing.add("node"); return; }
        checked46 += 1;
        if (out.exitCode !== 0) {
          const nd47 = parseNodeCheck43(out.stderr, rel(abs));
          diags.push({ ...nd47, message: scrubDiag46(nd47.message) });
        }
      }
    };
    let nextFile44 = 0;
    await promiseAll(arrayFrom({ length: Math.min(4, files.length) }, async () => {
      while (nextFile44 < files.length) await checkOne44(files[nextFile44++]!);
    }));
    let outsideDiag44 = 0;
    let tsUnchecked45 = 0; /* loopcont45 */
    if (tsFiles.length) {
      /* loopcont44 P0: platform tsc only (see trustedTsc44) — a
         workspace-supplied tsc is never executed. Trusted binary,
         network off, --noEmit; diagnostics outside the workspace
         (tsconfig include escaping the root) are counted, not
         echoed. */
      const tscBin = trustedTsc44();
      if (!tscBin) {
        tsUnchecked45 = tsFiles.length;
        checkersMissing.add("typescript (platform tsc unavailable)");
      } else {
        let tsconfig: string | null = null;
        for (let dir = dirname(tsFiles[0]!); ; dir = dirname(dir)) {
          const cand = join(dir, "tsconfig.json");
          if (existsSync(cand)) { tsconfig = cand; break; }
          if (dir === guard.rootReal || dirname(dir) === dir) break;
        }
        /* loopcont45 P0: the trusted tsc binary was safe, but the
           workspace tsconfig it reads was not — incremental +
           tsBuildInfoFile pointing outside the workspace made this
           read-class tool WRITE outside (verified), and
           extends/include/typeRoots/paths could read host paths.
           tsc now runs fs-isolated like the node/python checkers:
           workspace at /workspace, the platform typescript package
           bind-mounted read-only at /opt/typescript, host paths do
           not exist inside. --incremental false as belt-and-braces.
           Isolation unavailable = checker unavailable, never a
           bare run. */
        const mapWs45 = (a: string) => a === guard.rootReal ? "/workspace"
          : a.startsWith(guard.rootReal + sep)
            ? "/workspace/" + a.slice(guard.rootReal.length + 1).split(sep).join("/") : a;
        const argv = tsconfig
          ? [process.execPath, "/opt/typescript/bin/tsc", "--noEmit", "--pretty", "false",
             "--incremental", "false", "-p", mapWs45(tsconfig)]
          : [process.execPath, "/opt/typescript/bin/tsc", "--noEmit", "--pretty", "false",
             "--incremental", "false", "--skipLibCheck",
             "--target", "es2022", "--module", "nodenext", "--moduleResolution", "nodenext",
             ...tsFiles.map(mapWs45)];
        let out: Awaited<ReturnType<typeof backend.run>> | null = null;
        try {
          out = await backend.run({
            command: argv, cwd: guard.cwd(), network: "off", timeoutMs: 120_000,
            fsIsolation: "workspace",
            fsReadOnlyBinds: [{ host: dirname(dirname(tscBin)), guest: "/opt/typescript" }],
          });
        } catch (error) {
          if (!(error instanceof SandboxError
            && (error.code === "spawn-failed" || error.code === "fs-isolation-unavailable"))) throw error;
        }
        if (!out) { tsUnchecked45 = tsFiles.length; checkersMissing.add("typescript"); }
        else {
          const parsed = parseTsc43(`${out.stdout}\n${out.stderr}`, "/workspace"); /* loopcont45 isolated root */
          /* loopcont47 P1-7: a tsc config error (exit !=0, zero
             parseable diagnostics) checked nothing — do not count
             the ts files as checked. */
          if (out.exitCode === 0 || parsed.length) checked46 += tsFiles.length;
          else tsUnchecked45 = tsFiles.length;
          for (const d44 of parsed) {
            /* loopcont46: tsconfig include can sweep .framework /
               .bw-snapshots / .git / node_modules — count, never echo. */
            const seg46 = d44.file.split("/")[0];
            if (d44.file.startsWith("/") || d44.file.startsWith("..")
              || seg46 === guard.policy.configDirName || seg46 === SNAPSHOT_DIR
              || seg46 === guard.policy.gitDirName || seg46 === "node_modules") outsideDiag44 += 1;
            else diags.push({ ...d44, message: scrubDiag46(d44.message) });
          }
          if (out.exitCode !== 0 && !parsed.length)
            diags.push({ file: rel(tsFiles[0]!), line: 1, col: 1, severity: "error",
              message: `tsc failed without parseable diagnostics: ${scrubDiag46((out.stderr || out.stdout).slice(0, 300))}` });
        }
      }
    }
    const capped = diags.slice(0, 100);
    const lines = capped.map((d) => `${d.file}:${d.line}:${d.col} ${d.severity} ${d.message}`);
    /* loopcont45/46: summary counts files a checker actually ran
       on (budget-unchecked and checker-missing excluded). */
    const checked45 = checked46;
    const summary = diags.length
      ? `${diags.length} diagnostic(s) in ${checked45} checked file(s)${diags.length > 100 ? " (showing first 100)" : ""}:`
      : `No diagnostics in ${checked45} checked file(s) (syntax/type check only — not a full lint or test run).`;
    const notes: string[] = [];
    if (truncated) notes.push("File list truncated at 60; pass a narrower path to check the rest.");
    if (skippedOversize44) notes.push(`${skippedOversize44} file(s) skipped as too large to check — not verified.`);
    if (unchecked44) notes.push(`${unchecked44} file(s) not checked within the 60s budget — pass a narrower path.`);
    if (outsideDiag44) notes.push(`${outsideDiag44} diagnostic(s) fell outside the requested workspace scope (tsconfig includes more than the path) and are not listed.`);
    if (tsUnchecked45 && !checkersMissing.size)
      notes.push(`${tsUnchecked45} TypeScript file(s) were NOT verified (tsc configuration error — see diagnostic above).`);
    if (checkersMissing.size)
      notes.push(`Checker unavailable, those files were NOT verified: ${[...checkersMissing].join(", ")}.`);
    return {
      text: [summary, ...lines, ...notes].join("\n"),
      details: { diagnostics: capped, checkedFiles: checked45, truncated,
        skippedOversize: skippedOversize44, unchecked: unchecked44,
        checkersMissing: [...checkersMissing] },
    };
  };
  registry.register(
    {
      name: "code_diagnostics",
      description: "Check workspace code for syntax/type errors (LSP-lite): .js/.mjs/.cjs via node --check, .py via py_compile, .json via parse, .ts/.tsx via the platform's own tsc --noEmit (a workspace-supplied tsc is never executed; stated as unavailable when the platform checker is missing — never a fake pass). Optional path scopes to a file/directory; without it up to 60 files across the workspace are checked. Returns file:line:col diagnostics (max 100). Run this after editing code, before claiming it works. Aliases file/dir/scope are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file or directory to check (default: whole workspace; aliases: file, dir, scope)"),
          file: prop96("Alias of path"), dir: prop96("Alias of path"),
          directory: prop96("Alias of path"), scope: prop96("Alias of path"),
          target: prop96("Alias of path"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    codeDiagnostics,
  );

  const codeSymbols: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    unknown96(args, ["path", "file", "dir", "directory", "scope",
      "query", "name", "symbol", "identifier",
      "limit", "maxResults", "max"]);
    const queryRaw = alias96(args, ["query", "name", "symbol", "identifier"], "query");
    let query = "";
    if (queryRaw !== undefined) {
      if (typeof queryRaw !== "string")
        bad96("query must be a single identifier string (function/class/variable name)");
      // Fold copy shapes: quotes/backticks, call parens, qualified
      // a.b / A::b (last segment is the declared name).
      query = strip96(queryRaw).trim()
        .replace(/^[`"']+|[`"']+$/g, "")
        .replace(/\(\s*\)\s*$/, "")
        .split(/\.|::/).pop()!.trim();
      if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(query))
        bad96("query must be a single identifier (function/class/variable name)");
    }
    const rawPath = pathText96(alias96(args,
      ["path", "file", "dir", "directory", "scope"], "path"));
    if (!query && !rawPath)
      throw new ToolError("bad-args", "code_symbols needs a path (list its declarations) or a query (find definitions + references)");
    const limit = int96(alias96(args, ["limit", "maxResults", "max"], "limit"),
      "limit", 1, 200) ?? 200;
    let startAbs = guard.cwd();
    if (rawPath) {
      const resolved = resolve96(guard, rawPath, true);
      startAbs = resolved.abs;
      if (!existsSync(startAbs)) throw new ToolError("not-found", `path not found: ${resolved.path}`);
    }
    const { files, truncated } = collectCodeFiles43(guard, startAbs, query ? 200 : 60);
    const rel = (abs: string) => guard.relative(abs).split(sep).join("/");
    const defs: string[] = [];
    const refs: string[] = [];
    let defsCapped = false;
    for (const abs of files) {
      let text: string;
      try { text = readFileSync(abs, "utf8"); } catch { continue; }
      if (text.includes("\0")) continue;
      for (const sym of extractSymbols43(text)) {
        if (query && sym.name !== query) continue;
        if (defs.length >= limit) { defsCapped = true; break; }
        defs.push(`${rel(abs)}:${sym.line} ${sym.kind} ${sym.name}`);
      }
      if (query && refs.length < 50) {
        const word = new RegExp(
          `(?<![\\p{L}\\p{N}_$])${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_$])`, "u");
        const lines = text.split("\n");
        for (let i = 0; i < lines.length && refs.length < 50; i++)
          if (word.test(lines[i]!)) refs.push(`${rel(abs)}:${i + 1}: ${lines[i]!.trim().slice(0, 200)}`);
      }
    }
    const parts: string[] = [];
    parts.push(query
      ? `Definitions of ${query} (${defs.length}):\n${defs.join("\n") || "(none found — declaration-pattern search, may miss dynamic definitions)"}`
      : `Declarations (${defs.length}):\n${defs.join("\n") || "(none found)"}`);
    if (query) parts.push(`References (${refs.length}${refs.length >= 50 ? ", capped" : ""}):\n${refs.join("\n") || "(none)"}`);
    if (defsCapped) parts.push(`[definitions truncated at ${limit}; narrow with path]`);
    if (truncated) parts.push("[file list truncated; narrow with path]");
    return {
      text: parts.join("\n\n"),
      details: { definitions: defs.length, references: refs.length, truncated: truncated || defsCapped },
    };
  };
  registry.register(
    {
      name: "code_symbols",
      description: "Find code declarations (LSP-lite): with path, list functions/classes/exports declared in that file/directory; with query (one identifier; qualified a.b and call shape a() fold to the name), find its definitions and references across the workspace as file:line. Optional limit caps definitions listed (1-200). Deterministic declaration patterns for JS/TS/Python — dynamic definitions may be missed, which the result states. Aliases name/symbol/file are accepted; unknown fields are refused by name.",
      parameters: {
        type: "object",
        properties: {
          path: prop96("Workspace file/directory to list declarations from (aliases: file, dir)"),
          file: prop96("Alias of path"), dir: prop96("Alias of path"),
          directory: prop96("Alias of path"), scope: prop96("Alias of path"),
          query: prop96("Identifier to find definitions + references for (aliases: name, symbol)"),
          name: prop96("Alias of query"), symbol: prop96("Alias of query"),
          identifier: prop96("Alias of query"),
          limit: prop96("Cap on definitions listed, 1-200 (alias: maxResults)"),
          maxResults: prop96("Alias of limit"), max: prop96("Alias of limit"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    codeSymbols,
  );

}
