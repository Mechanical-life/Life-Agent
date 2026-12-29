// 旁路输出取回工具（T-84 第二波批十五，W2-15；设计 §三 R-3/R-4，
// 协议 §28）：output_search（按行检索命中片段）与 output_read（窗口
// 读，误召回/零命中时的全量取回保证路径）。仅在装配注入 OutputVault
// 时注册——未启用旁路时工具面不存在，引用块也从不出现，两面同开同关。
//
// 前置序（两工具共享 resolveEntry）：vault.access 内部恒为
// 存在性 → readCheck（W2-20 清单校验点）→ 作用域（产出会话＋bot）。
// 失败一律 ToolError 响亮回（执行器错误终局，与 file_read not-found
// 同例）：output-not-found / output-evicted / output-scope / 清单码。
// 每次取回（含失败）落 tool/output-retrieved 事件，只记规模与码、
// 永不记正文与查询词。

import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { OutputVault, OutputVaultEntry } from "./output-vault.js";
import { wrapUntrusted } from "./mcp.js";
import { ToolError, toolAliasChecked, toolUnknownExtra, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";

/** search 回程总长上限（钉死）：含行号与分隔，超限按命中序截断。 */
export const OUTPUT_SEARCH_MAX_CHARS = 4000;
/** search 单次命中处数上限（钉死）。 */
export const OUTPUT_SEARCH_MAX_SNIPPETS = 10;
/** read 单回字符上限（钉死）：低于旁路阈值 8000，防递归旁路。 */
export const OUTPUT_READ_MAX_CHARS = 6000;
/** read 单回行数上限（钉死）。 */
export const OUTPUT_READ_MAX_LINES = 200;

export interface OutputToolsDeps {
  vault: OutputVault;
  log: EventLog;
}

export function registerOutputTools(registry: ToolRegistry, deps: OutputToolsDeps): void {
  const { vault, log } = deps;

  const resolveEntry = (
    ref: string,
    mode: "search" | "read",
    context: ToolCallContext,
  ): OutputVaultEntry => {
    const access = vault.access(ref, mode, {
      sessionId: context.sessionId,
      ...(context.actor ? { actor: context.actor } : {}),
    });
    if (access.kind === "missing") {
      log.append(
        context.sessionId,
        EventTypes.ToolOutputRetrieved,
        { ref, mode, code: access.code },
        context.actor,
      );
      throw new ToolError(
        access.code,
        access.code === "output-evicted"
          ? `stored output ${ref} was evicted from the local output vault (capacity); it is no longer retrievable`
          : access.code === "output-revoked" /* loop78 */
            ? `stored output ${ref} was withheld by a hook rule and is not retrievable`
            : `no stored output for reference "${ref}"`,
      );
    }
    if (access.kind === "denied") {
      log.append(
        context.sessionId,
        EventTypes.ToolOutputRetrieved,
        { ref, mode, code: access.code },
        context.actor,
      );
      throw new ToolError(access.code, access.reason);
    }
    return access.entry;
  };

  const finishText = (
    entry: OutputVaultEntry,
    mode: "search" | "read",
    context: ToolCallContext,
    text: string,
    extra: { hits?: number; totalMatches?: number },
  ): { text: string } => {
    const wrapped = entry.meta.untrusted
      ? wrapUntrusted(entry.meta.sourceLabel ?? "unknown", text)
      : text;
    log.append(
      context.sessionId,
      EventTypes.ToolOutputRetrieved,
      {
        ref: entry.meta.ref,
        mode,
        ...(extra.hits !== undefined ? { hits: extra.hits } : {}),
        ...(extra.totalMatches !== undefined ? { totalMatches: extra.totalMatches } : {}),
        returnedChars: wrapped.length,
      },
      context.actor,
    );
    return { text: wrapped };
  };

  /* loop93: alias shapes (id/q/context/start/limit/endLine/range),
     numeric strings and null optionals were refused by the schema
     or silently IGNORED by the executor (context:0 still showed
     context, endLine:4 read to the end, limit did nothing) — a
     silent wrong window is worse than a refusal. Unknown fields
     now refuse by name; aliases fold, conflicts refuse. */
  const BIDI93 = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/;
  const CTRL93 = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
  const bad93 = (msg: string): never => { throw new ToolError("invalid-args", msg); };
  const REF_NAMES93 = ["ref", "id", "reference", "outputRef", "output_ref", "refId", "ref_id"];
  function alias93(args: Record<string, unknown>, names: string[], what: string,
    canon: (v: unknown) => string = (v) => JSON.stringify(v) ?? ""): unknown {
    const r = toolAliasChecked(args, names, what, { canon });
    if (r.error) bad93(r.error);
    return r.value;
  }
  function unknown93(args: Record<string, unknown>, allowed: string[], tool: string): void {
    const extra = toolUnknownExtra(args, allowed, { countNull: true });
    if (extra.length)
      bad93(`unknown ${tool} field(s) ${extra.join(", ")} — allowed: ${allowed.join(", ")}`);
  }
  const refOf93 = (args: Record<string, unknown>, tool: string): string => {
    const v = alias93(args, REF_NAMES93, "ref");
    if (typeof v !== "string" || !v.trim())
      bad93(`${tool} requires a ref (out-…) from a bypassed output`);
    /* loop93: "[out-…]", "ref: out-…", upper-case and sentence-
       wrapped copies were not-found; scope is still vault-checked,
       so extracting the one canonical token is safe. Two distinct
       refs refuse rather than guess. Non-canonical strings pass
       through trimmed (legacy/test refs, vault decides). */
    const tokens = [...new Set((v as string).match(/out-[0-9a-f]{16}/gi)?.map((t) => t.toLowerCase()) ?? [])];
    if (tokens.length > 1) bad93(`${tool} ref names ${tokens.length} different outputs; send one ref`);
    return tokens.length === 1 ? tokens[0]! : (v as string).trim();
  };
  const int93 = (v: unknown, name: string, dflt: number | undefined, lo: number, hi: number): number | undefined => {
    if (v === undefined || v === null) return dflt;
    let n: number | undefined;
    if (typeof v === "number" && Number.isInteger(v)) n = v;
    else if (typeof v === "string" && /^[+-]?\d+$/.test(v.normalize("NFKC").trim()))
      n = Number(v.normalize("NFKC").trim());
    if (n === undefined || !Number.isSafeInteger(n) || n < lo || n > hi)
      bad93(`${name} must be a whole number between ${lo} and ${hi === Number.MAX_SAFE_INTEGER ? "a large bound" : hi}`);
    return n;
  };
  const intCanon93 = (v: unknown): string => {
    const n = int93(v, "value", undefined, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    return n === undefined ? "" : String(n);
  };
  const query93 = (args: Record<string, unknown>): string => {
    const raw = alias93(args, ["query", "q", "keyword", "keywords", "term", "terms", "search", "text"],
      "query", (v) => Array.isArray(v) ? v.map(String).join(" ") : String(v));
    const joined = Array.isArray(raw) ? raw.map((x) => {
      if (typeof x !== "string" && typeof x !== "number") bad93("output_search query terms must be strings");
      return String(x);
    }).join(" ") : typeof raw === "number" ? String(raw)
      : typeof raw === "string" ? raw : undefined;
    if (joined === undefined) bad93("output_search requires a non-empty query");
    /* loop93: newline/bidi in the query forged header lines in the
       no-match echo; a 5000-char query echoed whole (bloat). Terms
       split on list separators, quotes strip, echo is normalized. */
    if (BIDI93.test(joined!) || CTRL93.test(joined!))
      bad93("output_search query must not contain bidi/control characters");
    if (joined!.length > 500) bad93("output_search query is too long (max 500 chars); send fewer terms");
    const terms = joined!.split(/[\s,;，；、]+/)
      .map((t) => t.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, ""))
      .filter((t) => t.replace(/[\u200b-\u200d\ufeff\u00ad]/g, "").length > 0);
    if (!terms.length) bad93("output_search requires a non-empty visible query");
    if (terms.length > 20) bad93("output_search takes at most 20 query terms");
    return terms.join(" ");
  };
  const outputSearch: ToolExecutor = async (args, context) => {
    unknown93(args, [...REF_NAMES93, "query", "q", "keyword", "keywords", "term", "terms",
      "search", "text", "contextLines", "context", "context_lines", "around", "linesAround"], "output_search");
    const ref = refOf93(args, "output_search");
    const query = query93(args);
    const contextLines = int93(alias93(args,
      ["contextLines", "context", "context_lines", "around", "linesAround"], "contextLines", intCanon93),
      "contextLines", 2, 0, 5)!;
    const entry = resolveEntry(ref, "search", context);
    const hits = vault.searchLines(entry, query, contextLines);
    if (hits.length === 0) {
      return finishText(
        entry,
        "search",
        context,
        `output_search: no lines in ${ref} matched "${query}". The full output (${entry.meta.lines} lines) remains stored — use output_read to scan it by line ranges.`,
        { hits: 0, totalMatches: 0 },
      );
    }
    const header = `[output_search ${ref} · ${hits.length} matched line(s) of ${entry.meta.lines}]`;
    /* loop78: overlapping context windows repeated the same lines,
       and a hit on one very long line showed ZERO snippets (block
       over cap) — a dead end. Merge overlaps; long lines are
       windowed around the first matching term. */
    const merged78: { from: number; to: number; lineNo: number }[] = [];
    for (const hit of hits) {
      const last78 = merged78[merged78.length - 1];
      if (last78 && hit.from <= last78.to + 1) last78.to = Math.max(last78.to, hit.to);
      else merged78.push({ ...hit });
    }
    const terms78 = query.split(/\s+/).filter(Boolean)
      .map((t) => t.normalize("NFKC").toLowerCase());
    const lineFor78 = (ln: number): string => {
      const line = entry.lines[ln - 1] ?? "";
      if (line.length <= 600) return `${ln}: ${line}`;
      const lower = line.normalize("NFKC").toLowerCase();
      let at = -1;
      for (const term of terms78) { const i = lower.indexOf(term); if (i >= 0 && (at < 0 || i < at)) at = i; }
      /* loop93: window edges split surrogate pairs (lone halves). */
      let start = Math.min(Math.max(0, (at < 0 ? 0 : at) - 200), line.length);
      if (start > 0 && /[\uDC00-\uDFFF]/.test(line[start] ?? "")) start--;
      let end = Math.min(line.length, start + 600);
      if (end > start && /[\uD800-\uDBFF]/.test(line[end - 1] ?? "")) end--;
      const seg = line.slice(start, end);
      return `${ln}: ${start > 0 ? "…" : ""}${seg}${end < line.length ? "…" : ""} [line is ${line.length} chars; output_read startLine=${ln} startChar=${start} for more]`;
    };
    /* loop93: a single merged block cut at the cap showed NO
       truncation note (300 hits, text ended mid-line silently),
       and the footer could push past the cap. Build, then rebuild
       reserving the footer; cut surrogate-safe. */
    const build93 = (cap: number) => {
      let text = header; let shown = 0; let truncated = false;
      for (const hit of merged78) {
        if (shown >= OUTPUT_SEARCH_MAX_SNIPPETS) break;
        const blockLines: string[] = [];
        for (let ln = hit.from; ln <= hit.to; ln++) blockLines.push(lineFor78(ln));
        const block = `${shown > 0 ? "\n…\n" : "\n"}${blockLines.join("\n")}`;
        if (text.length + block.length > cap) {
          if (shown === 0) {
            let cut = block.slice(0, Math.max(0, cap - text.length));
            if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
            text += cut; shown++; truncated = true;
          }
          break;
        }
        text += block; shown++;
      }
      return { text, shown, truncated };
    };
    let built = build93(OUTPUT_SEARCH_MAX_CHARS);
    const footer93 = (shown: number) =>
      `\n[${hits.length} matched line(s) in ${merged78.length} block(s), ${shown} shown; narrow the query or use output_read]`;
    if (built.shown < merged78.length || built.truncated) {
      let foot = footer93(built.shown);
      if (built.text.length + foot.length > OUTPUT_SEARCH_MAX_CHARS) {
        built = build93(OUTPUT_SEARCH_MAX_CHARS - foot.length);
        foot = footer93(built.shown);
      }
      built = { ...built, text: built.text + foot };
    }
    return finishText(entry, "search", context, built.text,
      { hits: built.shown, totalMatches: hits.length });
  };

  const range93 = (args: Record<string, unknown>): { start?: number; end?: number } => {
    /* loop93: range/lines "3-4", [3,4], {start,end} shapes. A bare
       number/string-number `lines` is maxLines, handled by caller. */
    const raw = alias93(args, ["range", "lineRange", "line_range"], "range");
    const linesRaw = args.lines;
    const src = raw !== undefined ? raw
      : (typeof linesRaw === "string" && !/^[+-]?\d+$/.test(linesRaw.normalize("NFKC").trim()))
        || Array.isArray(linesRaw)
        || (linesRaw !== null && typeof linesRaw === "object") ? linesRaw : undefined;
    if (src === undefined || src === null) return {};
    let a: unknown; let b: unknown;
    if (typeof src === "string") {
      const m = src.normalize("NFKC").trim().match(/^(\d+)\s*(?:-|\.\.|~|to)\s*(\d+)$/i);
      if (!m) bad93(`output_read range must look like "3-4", got ${JSON.stringify(src)}`);
      a = m![1]; b = m![2];
    } else if (Array.isArray(src)) {
      if (src.length !== 2) bad93("output_read range array must be [startLine, endLine]");
      [a, b] = src;
    } else if (typeof src === "object") {
      const r = src as Record<string, unknown>;
      a = alias93(r, ["start", "from", "startLine", "start_line"], "range start", intCanon93);
      b = alias93(r, ["end", "to", "endLine", "end_line"], "range end", intCanon93);
      if (a === undefined && b === undefined) bad93("output_read range object needs start and/or end");
    } else bad93("output_read range must be \"3-4\", [3,4] or {start, end}");
    return {
      ...(a !== undefined ? { start: int93(a, "range start", undefined, 1, Number.MAX_SAFE_INTEGER)! } : {}),
      ...(b !== undefined ? { end: int93(b, "range end", undefined, 1, Number.MAX_SAFE_INTEGER)! } : {}),
    };
  };

  const outputRead: ToolExecutor = async (args, context) => {
    unknown93(args, [...REF_NAMES93, "startLine", "start", "from", "start_line", "fromLine", "line",
      "endLine", "end", "to", "end_line", "toLine", "maxLines", "limit", "count", "numLines",
      "max_lines", "lines", "range", "lineRange", "line_range",
      "startChar", "charOffset", "start_char"], "output_read");
    const ref = refOf93(args, "output_read");
    const range = range93(args);
    const startArg = int93(alias93(args,
      ["startLine", "start", "from", "start_line", "fromLine", "line"], "startLine", intCanon93),
      "startLine", undefined, 1, Number.MAX_SAFE_INTEGER);
    if (startArg !== undefined && range.start !== undefined && startArg !== range.start)
      bad93("conflicting startLine and range start carry different values; send one");
    const startLine = startArg ?? range.start ?? 1;
    const endArg = int93(alias93(args,
      ["endLine", "end", "to", "end_line", "toLine"], "endLine", intCanon93),
      "endLine", undefined, 1, Number.MAX_SAFE_INTEGER);
    if (endArg !== undefined && range.end !== undefined && endArg !== range.end)
      bad93("conflicting endLine and range end carry different values; send one");
    const endLine = endArg ?? range.end;
    if (endLine !== undefined && endLine < startLine)
      bad93(`endLine ${endLine} is before startLine ${startLine}`);
    const linesAsMax = (typeof args.lines === "number"
      || (typeof args.lines === "string" && /^[+-]?\d+$/.test(args.lines.normalize("NFKC").trim())))
      ? args.lines : undefined;
    const maxArg = int93(alias93({ ...args, ...(linesAsMax !== undefined ? { lines: linesAsMax } : { lines: undefined }) },
      ["maxLines", "limit", "count", "numLines", "max_lines", "lines"], "maxLines", intCanon93),
      "maxLines", undefined, 1, OUTPUT_READ_MAX_LINES);
    /* loop93: endLine was silently ignored (read to the end);
       honour it, capped by maxLines/200 with the usual
       continuation footer. */
    const span = endLine !== undefined ? endLine - startLine + 1 : undefined;
    const maxLines = Math.min(maxArg ?? span ?? 100, span ?? OUTPUT_READ_MAX_LINES, OUTPUT_READ_MAX_LINES);
    /* loop78: startChar continues INSIDE one very long line — the
       old hard slice made the rest of the line unreachable. */
    let startChar = int93(alias93(args, ["startChar", "charOffset", "start_char"],
      "startChar", intCanon93), "startChar", 0, 0, Number.MAX_SAFE_INTEGER)!;
    const entry = resolveEntry(ref, "read", context);
    const total = entry.lines.length;
    if (total === 0) {
      /* loop93: startLine=999 on an empty output reported
         "lines 0-998 of 0" as success. */
      if (startLine > 1) bad93(`startLine ${startLine} is past the end (the stored output is empty)`);
      if (startChar > 0) bad93("startChar is past the end (the stored output is empty)");
      return finishText(entry, "read", context,
        `[${ref} · lines 0-0 of 0]\n[stored output is empty]`, {});
    }
    if (startLine > total)
      bad93(`startLine ${startLine} is past the end (${total} lines); read within 1-${total}`);
    const firstLine = entry.lines[startLine - 1] ?? "";
    /* loop93: startChar past the line silently returned an empty
       line as success; inside a surrogate pair it emitted a lone
       half. Refuse past-end, back up to the pair start. */
    if (startChar > 0 && startChar >= firstLine.length)
      bad93(`startChar ${startChar} is at/past the end of line ${startLine} (${firstLine.length} chars); continue with startLine=${startLine + 1}`);
    if (startChar > 0 && /[\uDC00-\uDFFF]/.test(firstLine[startChar] ?? "")) startChar--;
    /* loop93: the 6000 cap counted content only — header+footer
       pushed returns to 6128. Pick, measure, shrink until the
       whole return fits; small reads are byte-identical. */
    const pick93 = (budget: number) => {
      const picked: string[] = [];
      let pickedChars = 0;
      let lastLine = startLine - 1;
      let partial: { line: number; from: number; to: number; lineChars: number } | null = null;
      for (let ln = startLine; ln <= total && picked.length < maxLines; ln++) {
        const full = entry.lines[ln - 1] ?? "";
        const from = ln === startLine ? Math.min(startChar, full.length) : 0;
        const line = full.slice(from);
        const joiner = picked.length === 0 ? 0 : 1;
        if (pickedChars + joiner + line.length > budget) {
          if (picked.length === 0) {
            let cut = line.slice(0, Math.max(0, budget));
            if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
            picked.push(cut);
            lastLine = ln;
            partial = { line: ln, from, to: from + cut.length, lineChars: full.length };
          }
          break;
        }
        picked.push(line);
        pickedChars += joiner + line.length;
        lastLine = ln;
        if (from > 0) partial = { line: ln, from, to: full.length, lineChars: full.length };
      }
      let text = `[${ref} · lines ${picked.length ? startLine : 0}-${lastLine} of ${total}]\n${picked.join("\n")}`;
      if (partial && partial.from > 0)
        text += `\n[line ${partial.line} shown from char ${partial.from}; its beginning is omitted — startChar=0 reads it whole]`;
      if (partial && partial.to < partial.lineChars) {
        text += `\n[line ${partial.line} continues; continue with startLine=${partial.line} startChar=${partial.to} (${partial.lineChars} chars on that line)]`;
      } else if (lastLine < total) {
        text += `\n[more lines remain; continue with startLine=${lastLine + 1}]`;
      }
      return text;
    };
    let budget = OUTPUT_READ_MAX_CHARS;
    let text = pick93(budget);
    while (text.length > OUTPUT_READ_MAX_CHARS && budget > 0) {
      budget -= text.length - OUTPUT_READ_MAX_CHARS;
      text = pick93(Math.max(0, budget));
    }
    return finishText(entry, "read", context, text, {});
  };

  /* loop93: description-only properties (loop92 precedent) — typed
     required/enum made the pipeline refuse alias/numeric-string/
     null shapes before the executor; executor validates by name.
     Unknown top-level keys still fail closed in the pipeline. */
  const refProps93 = Object.fromEntries(REF_NAMES93.map((n) => [n,
    { description: n === "ref" ? "Stored-output reference like out-… (wrapped/labelled copies accepted)." : "Alias of ref." }]));
  registry.register(
    {
      name: "output_search",
      description:
        "Search a bypassed (oversized) tool output stored under a reference like out-… for lines containing ALL query terms (case/width-insensitive; query may be a term list). Returns matching lines with context and line numbers. Only outputs produced in this session can be searched. Aliases id/q/context accepted.",
      parameters: {
        type: "object",
        properties: {
          ...refProps93,
          query: { description: "Search terms (string, number, or array of terms; max 500 chars / 20 terms)." },
          q: { description: "Alias of query." },
          keyword: { description: "Alias of query." },
          keywords: { description: "Alias of query." },
          term: { description: "Alias of query." },
          terms: { description: "Alias of query." },
          search: { description: "Alias of query." },
          text: { description: "Alias of query." },
          contextLines: { description: "Context lines around each hit, 0-5 (default 2)." },
          context: { description: "Alias of contextLines." },
          context_lines: { description: "Alias of contextLines." },
          around: { description: "Alias of contextLines." },
          linesAround: { description: "Alias of contextLines." },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    outputSearch,
  );

  registry.register(
    {
      name: "output_read",
      description:
        "Read a window of a bypassed (oversized) tool output stored under a reference like out-… (default 100 lines, max 200; endLine/range \"3-4\" accepted; startChar continues inside one very long line). Use it to scan the full output by line ranges when output_search does not find what you need. Only outputs produced in this session can be read. Aliases id/start/limit accepted.",
      parameters: {
        type: "object",
        properties: {
          ...refProps93,
          startLine: { description: "First line, 1-based (default 1)." },
          start: { description: "Alias of startLine." },
          from: { description: "Alias of startLine." },
          start_line: { description: "Alias of startLine." },
          fromLine: { description: "Alias of startLine." },
          line: { description: "Alias of startLine." },
          endLine: { description: "Last line, inclusive (capped at 200 lines per read)." },
          end: { description: "Alias of endLine." },
          to: { description: "Alias of endLine." },
          end_line: { description: "Alias of endLine." },
          toLine: { description: "Alias of endLine." },
          maxLines: { description: "Max lines to return, 1-200 (default 100)." },
          limit: { description: "Alias of maxLines." },
          count: { description: "Alias of maxLines." },
          numLines: { description: "Alias of maxLines." },
          max_lines: { description: "Alias of maxLines." },
          lines: { description: "Max lines (number) or a range like \"3-4\" / [3,4]." },
          range: { description: "Line range: \"3-4\", [3,4] or {start, end}." },
          lineRange: { description: "Alias of range." },
          line_range: { description: "Alias of range." },
          startChar: { description: "Char offset inside startLine (continue a long line)." },
          charOffset: { description: "Alias of startChar." },
          start_char: { description: "Alias of startChar." },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    outputRead,
  );
}
