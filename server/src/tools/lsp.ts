// loopcont44: real LSP client (stdio JSON-RPC) — upgrades
// loopcont43 LSP-lite (regex declarations + node --check / tsc) with an
// actual language server when one is installed: publishDiagnostics,
// definition, references, hover, documentSymbol. Zero dependencies,
// zero downloads: the server binary must already exist in the
// workspace (node_modules/.bin) or on PATH; missing = stated honestly
// with an install hint + fallback to code_diagnostics/code_symbols,
// never a fake pass and never a silent install (installing is exec,
// approval-gated elsewhere).
//
// Trust model (for integration): same class as MCP stdio servers —
// an allowlisted binary spawned without a shell, cwd = workspace
// root, scrubbed env, hard timeouts, killed after every query (no
// resident server in v1; per-query spawn costs ~0.3-2s, acceptable
// for agent turns, and avoids cross-tenant state). Network is NOT
// namespace-isolated on this path (unlike sandbox run()); the
// allowlist + env scrub are the boundary, stated in the tool text.
// riskClass at integration: "exec" is the honest class (it runs a
// binary), even though every query is read-only in intent.
//
// Cross-model shape: one flat tool, action enum + path + 1-based
// line/column. Weak models do not need to know LSP method names,
// 0-based positions, or file:// URIs; all conversion happens here.

import { spawn, type ChildProcess } from "node:child_process";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import { accessSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

/* ---------------- framing (LSP base protocol) ---------------- */

export function encodeLspMessage(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), "utf8");
  return Buffer.concat([
    Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"),
    body,
  ]);
}

const MAX_HEADER = 8 * 1024;
const MAX_BODY = 16 * 1024 * 1024;

export class LspFrameParser {
  private buf: Buffer = Buffer.alloc(0);
  private onMessage: (msg: any) => void;
  private onError: (e: Error) => void;
  private failed46 = false; /* loopcont46: error once, then stop */
  constructor(onMessage: (msg: any) => void, onError: (e: Error) => void) {
    this.onMessage = onMessage; this.onError = onError;
  }
  private fail46(e: Error): void {
    if (this.failed46) return;
    this.failed46 = true;
    this.buf = Buffer.alloc(0); /* drop the flood, free memory */
    this.onError(e);
  }
  push(chunk: Buffer): void {
    if (this.failed46) return;
    /* loopcont46: total buffered cap — a valid Content-Length
       header followed by an endless flood (or one giant chunk)
       used to grow buf without bound. */
    if (this.buf.length + chunk.length > MAX_HEADER + MAX_BODY + 64 * 1024) {
      this.fail46(new Error("LSP frame buffer overflow"));
      return;
    }
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const headerEnd = this.buf.indexOf("\r\n\r\n");
      if (headerEnd < 0) {
        if (this.buf.length > MAX_HEADER) this.fail46(new Error("LSP header too large"));
        return;
      }
      const header = this.buf.subarray(0, headerEnd).toString("ascii");
      const m = /content-length:\s*(\d+)/i.exec(header);
      if (!m) { this.fail46(new Error(`LSP frame without Content-Length: ${header.slice(0, 120)}`)); return; }
      const len = Number(m[1]);
      if (!Number.isSafeInteger(len) || len < 0 || len > MAX_BODY) {
        this.fail46(new Error(`LSP frame length out of range: ${m[1]}`)); return;
      }
      const start = headerEnd + 4;
      if (this.buf.length < start + len) return; // wait for the rest
      const body = this.buf.subarray(start, start + len).toString("utf8");
      this.buf = this.buf.subarray(start + len);
      try { this.onMessage(JSON.parse(body)); }
      catch { this.fail46(new Error("LSP frame body is not JSON")); return; }
    }
  }
}

/* ---------------- server allowlist ---------------- */

export interface LspServerSpec {
  label: string;
  command: string;
  args: string[];
  installHint: string;
}

interface LangEntry { languageId: string; servers: LspServerSpec[] }

const TS_SERVER: LspServerSpec = {
  label: "typescript-language-server", command: "typescript-language-server", args: ["--stdio"],
  installHint: "npm i -D typescript typescript-language-server (in the workspace)",
};
const PYRIGHT: LspServerSpec = {
  label: "pyright-langserver", command: "pyright-langserver", args: ["--stdio"],
  installHint: "pip install pyright  (or npm i -D pyright)",
};
const PYLSP: LspServerSpec = {
  label: "pylsp", command: "pylsp", args: [],
  installHint: "pip install python-lsp-server",
};

export const LSP_LANGUAGES: Record<string, LangEntry> = {
  ".ts": { languageId: "typescript", servers: [TS_SERVER] },
  ".mts": { languageId: "typescript", servers: [TS_SERVER] },
  ".cts": { languageId: "typescript", servers: [TS_SERVER] },
  ".tsx": { languageId: "typescriptreact", servers: [TS_SERVER] },
  ".js": { languageId: "javascript", servers: [TS_SERVER] },
  ".mjs": { languageId: "javascript", servers: [TS_SERVER] },
  ".cjs": { languageId: "javascript", servers: [TS_SERVER] },
  ".jsx": { languageId: "javascriptreact", servers: [TS_SERVER] },
  ".py": { languageId: "python", servers: [PYRIGHT, PYLSP] },
  ".go": { languageId: "go", servers: [{ label: "gopls", command: "gopls", args: [], installHint: "go install golang.org/x/tools/gopls@latest" }] },
  ".rs": { languageId: "rust", servers: [{ label: "rust-analyzer", command: "rust-analyzer", args: [], installHint: "rustup component add rust-analyzer" }] },
  ".c": { languageId: "c", servers: [{ label: "clangd", command: "clangd", args: [], installHint: "install clangd from your OS package manager" }] },
  ".cpp": { languageId: "cpp", servers: [{ label: "clangd", command: "clangd", args: [], installHint: "install clangd from your OS package manager" }] },
  ".h": { languageId: "c", servers: [{ label: "clangd", command: "clangd", args: [], installHint: "install clangd from your OS package manager" }] },
  ".lua": { languageId: "lua", servers: [{ label: "lua-language-server", command: "lua-language-server", args: [], installHint: "install lua-language-server from its GitHub releases" }] },
  ".json": { languageId: "json", servers: [{ label: "vscode-json-language-server", command: "vscode-json-language-server", args: ["--stdio"], installHint: "npm i -D vscode-langservers-extracted" }] },
  ".yaml": { languageId: "yaml", servers: [{ label: "yaml-language-server", command: "yaml-language-server", args: ["--stdio"], installHint: "npm i -D yaml-language-server" }] },
  ".yml": { languageId: "yaml", servers: [{ label: "yaml-language-server", command: "yaml-language-server", args: ["--stdio"], installHint: "npm i -D yaml-language-server" }] },
  ".sh": { languageId: "shellscript", servers: [{ label: "bash-language-server", command: "bash-language-server", args: ["start"], installHint: "npm i -D bash-language-server" }] },
};

export type WhichFn = (command: string, root: string) => string | undefined;

/* loopcont45 P1: PATH (system/trusted) servers win over the
   workspace's own node_modules/.bin. Before, a cloned repo's
   same-named .bin script was executed preferentially under a
   standing code_lsp grant, with the approval card showing only
   action/path — the opposite of the code_diagnostics rule (never
   execute workspace binaries). Workspace .bin is now only the
   fallback when no PATH server exists, its source is stated in
   the result, and the approval effect spells the policy out.
   Candidates must be executable files, not just present. */
const executable45 = (p: string): boolean => {
  try { return statSync(p).isFile() && (accessSync(p, constants.X_OK), true); }
  catch { return false; }
};
export const defaultWhich: WhichFn = (command, root) => {
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir) continue;
    const p = join(dir, command);
    if (executable45(p)) return p;
  }
  const local = join(root, "node_modules", ".bin", command);
  if (executable45(local)) return local;
  return undefined;
};

export interface ResolvedServer { spec: LspServerSpec; commandPath: string; languageId: string; source: "path" | "workspace" } /* loopcont45 */

export function resolveLspServer(
  root: string, filePath: string, which: WhichFn = defaultWhich,
): ResolvedServer | { unavailable: string } {
  const entry = LSP_LANGUAGES[extname(filePath).toLowerCase()];
  if (!entry) {
    return { unavailable: `no language server is mapped for "${extname(filePath) || filePath}" — use code_diagnostics/code_symbols instead` };
  }
  for (const spec of entry.servers) {
    const commandPath = which(spec.command, root);
    if (commandPath) return { spec, commandPath, languageId: entry.languageId,
      source: commandPath.startsWith(join(root, "node_modules") + sep) ? "workspace" : "path" };
  }
  const hints = entry.servers.map((s) => `${s.label}: ${s.installHint}`).join("; ");
  return {
    unavailable:
      `no ${entry.languageId} language server is installed (looked on PATH first, then workspace node_modules/.bin). ` +
      `Install one yourself — ${hints} — or use code_diagnostics/code_symbols (LSP-lite) meanwhile. ` +
      `This result is NOT a clean bill of health.`,
  };
}

/* ---------------- env scrub ---------------- */

const ENV_ALLOW = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SystemRoot", "USERPROFILE"];
export function scrubEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ENV_ALLOW) if (env[k]) out[k] = env[k]!;
  return out;
}

/* ---------------- client ---------------- */

export class LspError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

interface Pending { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

export class LspClient {
  private child: ChildProcess;
  private parser: LspFrameParser;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private notifHandlers = new Map<string, ((params: any) => void)[]>();
  private stderrTail = "";
  private dead: Error | undefined;

  constructor(commandPath: string, args: string[], cwd: string) {
    this.child = spawn(commandPath, args, {
      /* loopcont45: HOME points at the workspace (host HOME files
         are not the server's business) and the server gets its own
         process group so close() can kill grandchildren
         (tsserver/cargo) instead of orphaning them. */
      cwd, env: { ...scrubEnv(), HOME: cwd }, shell: false,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.parser = new LspFrameParser(
      (msg) => this.onMessage(msg),
      (e) => this.failAll(e),
    );
    this.child.stdout!.on("data", (c: Buffer) => this.parser.push(c));
    /* loopcont46: stdin had no error listener — writing to a dead
       server raised unhandled EPIPE and could crash the process. */
    this.child.stdin!.on("error", (e) => this.failAll(
      new LspError("lsp-stdin-failed", `language server stdin failed: ${(e as Error).message}`)));
    this.child.stderr!.on("data", (c: Buffer) => {
      this.stderrTail = (this.stderrTail + c.toString("utf8")).slice(-2000);
    });
    this.child.on("error", (e) => this.failAll(new LspError("lsp-spawn-failed", `language server failed to start: ${e.message}`)));
    this.child.on("exit", (code) => {
      if (this.pending.size) {
        this.failAll(new LspError("lsp-exited",
          `language server exited (code ${code})${this.stderrTail ? `; stderr tail: ${this.stderrTail.trim().slice(-400)}` : ""}`));
      }
      this.dead = this.dead ?? new LspError("lsp-exited", `language server exited (code ${code})`);
    });
  }

  private failAll(e: Error): void {
    this.dead = e;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(e); }
    this.pending.clear();
  }

  private onMessage(msg: any): void {
    if (msg && typeof msg === "object" && "id" in msg && ("result" in msg || "error" in msg)) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new LspError("lsp-request-error",
        `language server error ${msg.error.code ?? ""}: ${String(msg.error.message ?? "unknown").slice(0, 300)}`));
      else p.resolve(msg.result ?? null);
      return;
    }
    if (msg?.method && "id" in msg) {
      // Server -> client request. Answer the ones servers actually
      // block on; everything else gets a null result rather than a
      // hang (we advertise minimal capabilities, so a well-behaved
      // server asks for little).
      let result: unknown = null;
      if (msg.method === "workspace/configuration") {
        const items = Array.isArray(msg.params?.items) ? msg.params.items : [];
        result = items.map(() => null);
      } else if (msg.method === "workspace/applyEdit") {
        result = { applied: false, failureReason: "read-only LSP client" };
      }
      this.send({ jsonrpc: "2.0", id: msg.id, result });
      return;
    }
    if (msg?.method) {
      for (const h of this.notifHandlers.get(msg.method) ?? []) {
        try { h(msg.params); } catch { /* handler bugs must not kill the client */ }
      }
    }
  }

  private send(msg: unknown): void {
    if (this.dead) throw this.dead;
    try { this.child.stdin!.write(encodeLspMessage(msg)); }
    catch (e) {
      const err = new LspError("lsp-stdin-failed", `language server stdin failed: ${(e as Error).message}`);
      this.failAll(err);
      throw err;
    }
  }

  notify(method: string, params?: unknown): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  onNotification(method: string, handler: (params: any) => void): void {
    const list = this.notifHandlers.get(method) ?? [];
    list.push(handler);
    this.notifHandlers.set(method, list);
  }

  request(method: string, params: unknown, timeoutMs = 20_000): Promise<any> {
    if (this.dead) return Promise.reject(this.dead);
    const id = this.nextId++;
    return new Promise((resolveP, rejectP) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectP(new LspError("lsp-timeout", `language server did not answer ${method} within ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveP, reject: rejectP, timer });
      try { this.send({ jsonrpc: "2.0", id, method, params }); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); rejectP(e as Error); }
    });
  }

  async close(): Promise<void> {
    /* loopcont47 P1-10: even when the direct child already exited
       (or was signalled but not yet exited), grandchildren
       (tsserver/cargo) may live on — always signal the group. */
    const killGroup45 = (sig: NodeJS.Signals) => {
      try {
        if (process.platform !== "win32" && this.child.pid) process.kill(-this.child.pid, sig);
        else this.child.kill(sig);
      } catch { try { this.child.kill(sig); } catch { /* gone */ } }
    };
    if (this.child.exitCode === null && !this.child.killed) {
      try { await this.request("shutdown", null, 800); } catch { /* best effort */ }
      try { this.notify("exit"); } catch { /* already dead */ }
    }
    killGroup45("SIGTERM");
    if (this.child.exitCode !== null) { killGroup45("SIGKILL"); return; }
    await new Promise<void>((r) => {
      const t = setTimeout(() => { killGroup45("SIGKILL"); r(); }, 1000);
      this.child.once("exit", () => { clearTimeout(t); killGroup45("SIGKILL"); r(); });
    });
  }
}

/* ---------------- normalizers (pure, unit-tested) ---------------- */

export interface LspLocationOut { path: string; line: number; column: number; outsideWorkspace: boolean }

export function normalizeLocations(result: unknown, root: string, cap = 50): LspLocationOut[] {
  const items = result == null ? [] : Array.isArray(result) ? result : [result];
  const out: LspLocationOut[] = [];
  for (const it of items.slice(0, cap)) {
    const uri = it?.uri ?? it?.targetUri;
    const range = it?.range ?? it?.targetSelectionRange ?? it?.targetRange;
    if (typeof uri !== "string" || !range?.start) continue;
    let abs: string;
    try { abs = uri.startsWith("file:") ? fileURLToPath(uri) : uri; } catch { continue; }
    const rel = relative(root, abs);
    /* loopcont47: "..foo" inside the root is not outside; outside
       locations report basename only, never the host path. */
    const outside = rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel);
    out.push({
      path: outside ? abs.split(sep).pop() || abs : rel.split(sep).join("/"),
      line: (range.start.line ?? 0) + 1,
      column: (range.start.character ?? 0) + 1,
      outsideWorkspace: outside,
    });
  }
  return out;
}

export function flattenHover(result: unknown): string {
  const contents = (result as any)?.contents;
  const one = (c: any): string =>
    typeof c === "string" ? c
    : typeof c?.value === "string" ? c.value
    : typeof c?.language === "string" ? `\`\`\`${c.language}\n${c.value ?? ""}\n\`\`\``
    : "";
  const text = Array.isArray(contents) ? contents.map(one).filter(Boolean).join("\n\n") : one(contents);
  return text.slice(0, 4000);
}

const SYMBOL_KINDS = ["", "File", "Module", "Namespace", "Package", "Class", "Method", "Property",
  "Field", "Constructor", "Enum", "Interface", "Function", "Variable", "Constant", "String",
  "Number", "Boolean", "Array", "Object", "Key", "Null", "EnumMember", "Struct", "Event",
  "Operator", "TypeParameter"];

export interface LspSymbolOut { name: string; kind: string; line: number; depth: number }

export function flattenSymbols(result: unknown, cap = 200): LspSymbolOut[] {
  return flattenSymbols47(result, cap).symbols;
}
/* loopcont47 P1-10: depth-cap drops are truncation, stated. */
export function flattenSymbols47(result: unknown, cap = 200):
  { symbols: LspSymbolOut[]; truncated: boolean } {
  const out: LspSymbolOut[] = [];
  let truncated = false;
  const walk = (items: any[], depth: number) => {
    if (depth > 32) { if (items.length) truncated = true; return; }
    for (const s of items) {
      if (out.length >= cap) { truncated = true; return; }
      const line = (s?.selectionRange?.start?.line ?? s?.range?.start?.line ?? s?.location?.range?.start?.line ?? 0) + 1;
      out.push({
        name: String(s?.name ?? "?").slice(0, 200),
        kind: SYMBOL_KINDS[s?.kind] ?? `kind${s?.kind}`,
        line, depth,
      });
      if (Array.isArray(s?.children)) walk(s.children, depth + 1);
    }
  };
  if (Array.isArray(result)) walk(result, 0);
  return { symbols: out, truncated };
}

const SEVERITY = ["", "error", "warning", "info", "hint"];
export interface LspDiagnosticOut { line: number; column: number; severity: string; message: string; source?: string; code?: string }

export function normalizeDiagnostics(diags: unknown, cap = 100): LspDiagnosticOut[] {
  if (!Array.isArray(diags)) return [];
  return diags.slice(0, cap).map((d: any) => ({
    line: (d?.range?.start?.line ?? 0) + 1,
    column: (d?.range?.start?.character ?? 0) + 1,
    severity: SEVERITY[d?.severity ?? 1] ?? "error",
    message: String(d?.message ?? "").slice(0, 500),
    ...(d?.source ? { source: String(d.source).slice(0, 60) } : {}),
    ...(d?.code != null ? { code: String(d.code).slice(0, 60) } : {}),
  }));
}

/* ---------------- one-shot query ---------------- */

export type LspAction = "diagnostics" | "definition" | "references" | "hover" | "symbols";

export interface LspQueryInput {
  root: string;            // workspace root (absolute)
  file: string;            // absolute, must be inside root
  action: LspAction;
  line?: number;           // 1-based, required for definition/references/hover
  column?: number;         // 1-based
  server: ResolvedServer;
  timeoutMs?: number;      // per request, default 20s
  diagnosticsWaitMs?: number; // publish wait, default 6s
}

export interface LspQueryResult {
  action: LspAction;
  server: string;
  text: string;
  details: Record<string, unknown>;
}

export async function queryLsp(input: LspQueryInput): Promise<LspQueryResult> {
  const root = resolve(input.root);
  const file = resolve(input.file);
  const rel = relative(root, file);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new LspError("outside-workspace", `file is outside the workspace: ${input.file}`);
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    throw new LspError("not-found", `file not found: ${rel}`);
  }
  /* loopcont45: didOpen sends the whole file — cap it honestly
     instead of reading a GB-scale file into memory. */
  if (statSync(file).size > 2 * 1024 * 1024) {
    throw new LspError("too-large", `file is over the 2MB LSP cap: ${rel}; use code_diagnostics/code_symbols instead`);
  }
  const needsPos = input.action === "definition" || input.action === "references" || input.action === "hover";
  if (needsPos && (!(input.line! >= 1) || !(input.column! >= 1))) {
    throw new LspError("bad-args", `${input.action} needs 1-based line and column of the identifier`);
  }
  const timeoutMs = input.timeoutMs ?? 20_000;
  const uri = pathToFileURL(file).href;
  const client = new LspClient(input.server.commandPath, input.server.spec.args, root);
  try {
    await client.request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      workspaceFolders: [{ uri: pathToFileURL(root).href, name: "workspace" }],
      capabilities: {
        textDocument: {
          publishDiagnostics: { relatedInformation: false },
          definition: { linkSupport: true },
          references: {},
          hover: { contentFormat: ["markdown", "plaintext"] },
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
        },
        workspace: { configuration: true },
      },
    }, timeoutMs);
    client.notify("initialized", {});

    let latestDiags: unknown;
    let diagsSeen = false;
    let diagResolve: (() => void) | undefined;
    client.onNotification("textDocument/publishDiagnostics", (params: any) => {
      if (params?.uri === uri) {
        latestDiags = params.diagnostics;
        diagsSeen = true;
        diagResolve?.();
      }
    });

    const text = readFileSync(file, "utf8");
    if (text.includes("\0")) throw new LspError("not-text", `file looks binary: ${rel}`);
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: input.server.languageId, version: 1, text },
    });

    const pos = { line: (input.line ?? 1) - 1, character: (input.column ?? 1) - 1 };
    const relPosix = rel.split(sep).join("/");
    const base = { action: input.action, server: input.server.spec.label };

    if (input.action === "diagnostics") {
      const waitMs = input.diagnosticsWaitMs ?? 6000;
      if (!diagsSeen) {
        await Promise.race([
          new Promise<void>((r) => { diagResolve = r; }),
          new Promise<void>((r) => setTimeout(r, waitMs)),
        ]);
      }
      if (diagsSeen) await new Promise((r) => setTimeout(r, 250)); // settle follow-up publishes
      if (!diagsSeen) {
        return { ...base,
          text: `${input.server.spec.label} published no diagnostics for ${relPosix} within ${waitMs}ms — ` +
            `that is "unknown", not "clean". Cross-check with code_diagnostics.`,
          details: { diagnostics: null, published: false } };
      }
      /* loopcont47: a non-array diagnostics payload is unknown,
         never a fake "No diagnostics". */
      if (!Array.isArray(latestDiags)) {
        return { ...base,
          text: `${input.server.spec.label} published a malformed diagnostics payload for ${relPosix} — that is "unknown", not "clean". Cross-check with code_diagnostics.`,
          details: { diagnostics: null, published: false } };
      }
      const diags = normalizeDiagnostics(latestDiags);
      const totalDiags46 = latestDiags.length;
      const lines = diags.map((d) =>
        `${relPosix}:${d.line}:${d.column} ${d.severity}${d.code ? ` [${d.code}]` : ""} ${d.message}`);
      return { ...base,
        text: diags.length
          ? `${totalDiags46} diagnostic(s) from ${base.server}${totalDiags46 > diags.length ? ` (showing first ${diags.length})` : ""}:\n${lines.join("\n")}`
          : `No diagnostics from ${base.server} for ${relPosix}.`,
        details: { diagnostics: diags, published: true,
          truncated: totalDiags46 > diags.length, totalDiagnostics: totalDiags46 } };
    }

    if (input.action === "symbols") {
      const result = await client.request("textDocument/documentSymbol", { textDocument: { uri } }, timeoutMs);
      const flat47 = flattenSymbols47(result);
      const symbols = flat47.symbols;
      const symTrunc46 = flat47.truncated;
      const lines = symbols.map((s) => `${"  ".repeat(s.depth)}${relPosix}:${s.line} ${s.kind} ${s.name}`);
      return { ...base,
        text: symbols.length ? `${symbols.length}${symTrunc46 ? "+" : ""} symbol(s) in ${relPosix}${symTrunc46 ? " (list truncated — cap or nesting depth; more may exist)" : ""}:\n${lines.join("\n")}`
          : `${base.server} reported no symbols in ${relPosix}.`,
        details: { symbols, truncated: symTrunc46 } };
    }

    const method = input.action === "definition" ? "textDocument/definition"
      : input.action === "references" ? "textDocument/references" : "textDocument/hover";
    const params = input.action === "references"
      ? { textDocument: { uri }, position: pos, context: { includeDeclaration: true } }
      : { textDocument: { uri }, position: pos };
    const result = await client.request(method, params, timeoutMs);

    if (input.action === "hover") {
      const hover = flattenHover(result);
      const hoverTrunc46 = hover.length >= 4000;
      return { ...base,
        text: hover ? hover + (hoverTrunc46 ? "\n[hover text truncated at 4000 chars]" : "")
          : `${base.server} has no hover info at ${relPosix}:${input.line}:${input.column}.`,
        details: { hover, truncated: hoverTrunc46 } };
    }
    const locations = normalizeLocations(result, root);
    const totalLoc46 = Array.isArray(result) ? result.length : locations.length;
    const lines = locations.map((l) => `${l.path}:${l.line}:${l.column}${l.outsideWorkspace ? " (outside workspace)" : ""}`);
    return { ...base,
      text: locations.length
        ? `${input.action === "definition" ? "Definition" : "References"} (${totalLoc46}${totalLoc46 > locations.length ? `, showing first ${locations.length}` : ""}):\n${lines.join("\n")}`
        : `${base.server} found no ${input.action} at ${relPosix}:${input.line}:${input.column}.`,
      details: { locations, truncated: totalLoc46 > locations.length, totalLocations: totalLoc46 } };
  } finally {
    await client.close();
  }
}

/* ---------------- tool factory (integration shape) ---------------- */

export interface CodeLspDeps {
  /** Workspace root for this call (integration: guardFor(context).rootReal). */
  rootFor: (context: unknown) => string;
  /** Resolve a model-supplied path inside the workspace (integration: guard.resolveRead). */
  resolveRead: (root: string, path: string) => string;
  which?: WhichFn;
}

export function makeCodeLspTool(deps: CodeLspDeps) {
  return {
    name: "code_lsp",
    description:
      "Ask a real language server about workspace code: action=diagnostics (type/lint errors in one file), " +
      "symbols (outline of one file), or definition/references/hover at a 1-based line+column. " +
      "Needs the language server installed on PATH (preferred) or in the workspace node_modules/.bin (typescript-language-server, " +
      "pyright-langserver, gopls, rust-analyzer, clangd...); when none is installed it says so and gives " +
      "the install command — then use code_diagnostics/code_symbols instead. Note: workspace " +
      "configuration can make some servers run project code (tsserver plugins, build scripts); " +
      "only approve for workspaces you trust. Example: " +
      '{"action":"definition","path":"src/app.ts","line":12,"column":9}.',
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["diagnostics", "definition", "references", "hover", "symbols"] },
        path: { type: "string", description: "Workspace file path" },
        line: { type: "integer", description: "1-based line (definition/references/hover)" },
        column: { type: "integer", description: "1-based column (definition/references/hover)" },
      },
      required: ["action", "path"],
    },
    source: "builtin",
    riskClass: "exec", // spawns an allowlisted binary; queries are read-only in intent
    async execute(args: Record<string, unknown>, context: unknown) {
      const action = String(args.action ?? "") as LspAction;
      if (!["diagnostics", "definition", "references", "hover", "symbols"].includes(action)) {
        throw new LspError("bad-args", "action must be diagnostics|definition|references|hover|symbols");
      }
      const root = deps.rootFor(context);
      const file = deps.resolveRead(root, String(args.path ?? ""));
      const server = resolveLspServer(root, file, deps.which);
      if ("unavailable" in server) {
        return { text: server.unavailable, details: { unavailable: true } };
      }
      const r = await queryLsp({
        root, file, action, server,
        ...(args.line == null ? {} : { line: Number(args.line) }),
        ...(args.column == null ? {} : { column: Number(args.column) }),
      });
      /* loopcont45: server provenance is part of the result. */
      return { text: `${r.text}\n(server: ${server.commandPath} — ${server.source === "workspace" ? "workspace node_modules/.bin, no PATH server found" : "system PATH"})`,
        details: { ...r.details, serverPath: server.commandPath, serverSource: server.source } };
    },
  };
}

/* loopcont44 integration: exec riskClass (it spawns an allowlisted
   binary; queries are read-only in intent, applyEdit is refused).
   Not in Explore/Plan presets. */
export function registerCodeLspTool(
  registry: ToolRegistry,
  deps: { guard: WorkspaceGuard; guardFor?: (context: ToolCallContext) => WorkspaceGuard },
): void {
  const guardFor = (context: ToolCallContext): WorkspaceGuard => deps.guardFor?.(context) ?? deps.guard;
  const tool44 = makeCodeLspTool({
    rootFor: (context) => guardFor(context as ToolCallContext).rootReal,
    resolveRead: (_root, path) => {
      // guard resolved per call below via closure capture is not
      // possible here; rootFor already bound the tenant root, and
      // queryLsp refuses files outside it. Resolve against root.
      return path.startsWith("/") ? path : join(_root, path);
    },
  });
  const executor44: ToolExecutor = async (args, context) => {
    const guard = guardFor(context);
    let file44: string;
    try { file44 = guard.resolveRead(String(args.path ?? "")); }
    catch { throw new ToolError("outside-workspace", `path escapes the workspace: ${String(args.path ?? "")}`); }
    if (!existsSync(file44)) throw new ToolError("not-found", `path not found: ${String(args.path ?? "")}`);
    try {
      return await tool44.execute({ ...args, path: file44 }, context);
    } catch (error) {
      if (error instanceof LspError) throw new ToolError(error.code, error.message);
      throw error;
    }
  };
  registry.register({
    name: tool44.name, description: tool44.description,
    parameters: tool44.parameters as never, source: "builtin", riskClass: "exec",
    /* loopcont45: the card must say a binary will run and where it
       may come from (effectOf sees args only, so it states the
       resolution policy; the result states the actual source). */
    effectOf: (args) => ({
      kind: "exec",
      target: `code_lsp ${String(args.action ?? "")} ${String(args.path ?? "")} — runs an allowlisted language server (system PATH preferred; workspace node_modules/.bin only if no PATH server exists)`,
      irreversible: false,
    }),
  }, executor44);
}
