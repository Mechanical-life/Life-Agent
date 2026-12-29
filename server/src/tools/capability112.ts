// loop112 capability batch: table_ops — deterministic transform of an
// INLINE table the user/model already has in chat (CSV / TSV / Markdown
// table / JSON array): convert format, select/drop/rename columns,
// filter rows, sort, dedupe, limit — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 142-tool catalog has analyze_data/export_analysis
// (workspace FILE profile/aggregate/export) and convert_doc (file
// conversion), but nothing for a table pasted in the conversation —
// "把这段 CSV 转成 Markdown 表格 / 只留姓名和金额两列 / 按金额从大到小
// 排 / 去掉重复行 / 筛出状态=已付的行" was hand-edited by the model,
// which breaks quoting, drops rows and mis-sorts numbers as text.
// Exactness rules stated in results: cells stay strings (no silent
// number reformatting); numeric compare/sort only when both sides are
// plain numbers (optional % / thousands commas); empty cells sort last
// in both directions; ragged short rows are padded and counted, rows
// with EXTRA cells refuse (would lose data); duplicate/empty headers
// are disambiguated and noted; CSV/TSV output prefixes spreadsheet
// formula cells (= + - @) with ' and counts them; output is capped at
// 1000 rows with a loud truncation note, never silent.
// Pick-not-type: column names are a known candidate set (the table's
// own header) — an unknown column in select/drop/rename/filter/
// sortBy/dedupeBy refuses listing the available columns instead of
// guessing. Credential-named columns (password/token/secret/api_key/…)
// refuse to be output at all (values never echoed); drop/select them
// away first. Credential-shaped top-level fields refuse as usual.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolNestedKeysGuard, toolOptFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

export interface Table112 { columns: string[]; rows: string[][]; notes: string[] }

const MAX_CHARS112 = 200_000;
const MAX_ROWS112 = 5_000;
const MAX_COLS112 = 100;
const MAX_OUT_ROWS112 = 1_000;

/** Split delimited text (RFC4180-style quoting) into rows of cells. */
export function parseDelimited112(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, i = 0;
  const s = text.replace(/^\uFEFF/, "");
  while (i < s.length) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      cell += c; i++; continue;
    }
    if (c === '"' && cell === "") { quoted = true; i++; continue; }
    if (c === delim) { row.push(cell); cell = ""; i++; continue; }
    if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = []; i++; continue;
    }
    cell += c; i++;
  }
  if (quoted) throw new Error("unterminated quoted cell — check the CSV quoting (a \" opens a quoted cell and needs its closing \")");
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  // Drop fully-empty trailing/interior blank lines, keep count honest.
  return rows.filter((r) => !(r.length === 1 && r[0]!.trim() === ""));
}

/** Sniff the delimiter of CSV-ish text: the candidate whose per-row
 *  cell count is most consistent (>1) across the first rows. */
export function sniffDelimiter112(text: string): string {
  let best = ",", bestScore = -1;
  for (const d of [",", ";", "\t", "|"]) {
    let rows: string[][];
    try { rows = parseDelimited112(text.slice(0, 20_000), d).slice(0, 20); } catch { continue; }
    if (!rows.length) continue;
    const counts = rows.map((r) => r.length);
    const mode = counts.sort((x, y) => counts.filter((c) => c === y).length - counts.filter((c) => c === x).length)[0]!;
    if (mode < 2) continue;
    const score = counts.filter((c) => c === mode).length * 100 + mode;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function parseMarkdown112(text: string): string[][] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  const tableLines = lines.filter((l) => l.includes("|"));
  if (tableLines.length < 2)
    throw new Error("no Markdown table found — need a header row, a |---| separator row, then data rows");
  const splitRow = (l: string): string[] => {
    let s = l;
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const cells: string[] = [];
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (s[i] === "|") { cells.push(cur.trim()); cur = ""; continue; }
      cur += s[i];
    }
    cells.push(cur.trim());
    return cells;
  };
  const sepIdx = tableLines.findIndex((l) => /^[\s|:\-]+$/.test(l) && l.includes("-"));
  if (sepIdx !== 1)
    throw new Error("Markdown table must start with a header row followed by a |---| separator row");
  return [splitRow(tableLines[0]!), ...tableLines.slice(2).map(splitRow)];
}

function cellString112(v: unknown, notes: string[]): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (!notes.includes("nested")) notes.push("nested");
  return JSON.stringify(v);
}

function parseJson112(text: string, header: boolean, notes: string[]): { columns: string[]; rows: string[][] } {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new Error("data is not valid JSON — check brackets/quotes, or set format=csv/tsv/markdown"); }
  if (!Array.isArray(v) || !v.length)
    throw new Error("JSON table must be a non-empty array of objects (or array of arrays)");
  if (v.every((r) => r !== null && typeof r === "object" && !Array.isArray(r))) {
    const columns: string[] = [];
    for (const r of v as Record<string, unknown>[])
      for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
    const rows = (v as Record<string, unknown>[]).map((r) => columns.map((c) => cellString112(r[c], notes)));
    return { columns, rows };
  }
  if (v.every((r) => Array.isArray(r))) {
    const grid = (v as unknown[][]).map((r) => r.map((c) => cellString112(c, notes)));
    if (header) return { columns: grid[0]!, rows: grid.slice(1) };
    const width = Math.max(...grid.map((r) => r.length));
    return { columns: Array.from({ length: width }, (_, i) => `column_${i + 1}`), rows: grid };
  }
  throw new Error("JSON table must be all objects or all arrays — mixed shapes refuse rather than guess");
}

/** Parse inline table text into columns+rows. format: auto|csv|tsv|
 *  markdown|json. Returns notes about every lossy/adjusted step. */
export function parseTable112(data: string, format: string, header: boolean): Table112 & { format: string; delimiter?: string } {
  if (data.length > MAX_CHARS112)
    throw new Error(`table text is ${data.length} chars, over the ${MAX_CHARS112} inline cap — for a big table put it in a workspace file and use analyze_data/export_analysis`);
  const notes: string[] = [];
  let fmt = format;
  if (fmt === "auto") {
    const t = data.trim();
    if (t.startsWith("[") || t.startsWith("{")) fmt = "json";
    else if (/^\s*\|.*\|\s*\r?\n\s*\|?[\s|:\-]+\|?\s*(\r?\n|$)/.test(data) && data.includes("-")) fmt = "markdown";
    else fmt = "csv";
  }
  let columns: string[], rows: string[][], delimiter: string | undefined;
  if (fmt === "json") {
    ({ columns, rows } = parseJson112(data.trim(), header, notes));
  } else if (fmt === "markdown") {
    const grid = parseMarkdown112(data);
    columns = grid[0]!; rows = grid.slice(1);
    if (!header) notes.push("markdown tables always have a header row; header=false ignored");
  } else {
    delimiter = fmt === "tsv" ? "\t" : sniffDelimiter112(data);
    if (/\n[ \t]*\r?\n/.test(data) || /^\s*\n/.test(data)) notes.push("blank lines in the input were ignored");
    const grid = parseDelimited112(data, delimiter);
    if (!grid.length) throw new Error("table text is empty — send the CSV/TSV rows in data");
    if (header) { columns = grid[0]!; rows = grid.slice(1); }
    else {
      const width = Math.max(...grid.map((r) => r.length));
      columns = Array.from({ length: width }, (_, i) => `column_${i + 1}`);
      rows = grid;
    }
  }
  if (columns.length > MAX_COLS112)
    throw new Error(`table has ${columns.length} columns, over the ${MAX_COLS112} cap`);
  if (rows.length > MAX_ROWS112)
    throw new Error(`table has ${rows.length} rows, over the ${MAX_ROWS112} inline cap — use a workspace file with analyze_data`);
  // Header hygiene: trim, empty -> column_N, duplicates disambiguated.
  const seen = new Map<string, number>();
  columns = columns.map((c, i) => {
    let name = c.trim();
    if (name === "") { name = `column_${i + 1}`; notes.push(`empty header at position ${i + 1} named ${name}`); }
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    if (n > 1) { notes.push(`duplicate header "${name}" renamed "${name} (${n})"`); return `${name} (${n})`; }
    return name;
  });
  // Ragged rows: pad short (counted), refuse extra (would lose data).
  let padded = 0;
  rows = rows.map((r, i) => {
    if (r.length > columns.length)
      throw new Error(`row ${i + 1} has ${r.length} cells but the header has ${columns.length} — an unquoted delimiter in a cell? Quote it or fix the row; nothing was done`);
    if (r.length < columns.length) { padded++; return [...r, ...Array(columns.length - r.length).fill("")]; }
    return r;
  });
  if (padded) notes.push(`${padded} short row(s) padded with empty cells`);
  if (notes.includes("nested")) {
    notes.splice(notes.indexOf("nested"), 1);
    notes.push("nested JSON values were stringified into their cells");
  }
  const out: Table112 & { format: string; delimiter?: string } = { columns, rows, notes, format: fmt };
  if (delimiter !== undefined) out.delimiter = delimiter;
  return out;
}

/** Plain-number reading of a cell for compare/sort: optional sign,
 *  thousands commas, trailing %. Null when not a plain number. */
export function cellNumber112(s: string): number | null {
  const t = s.trim().replace(/,/g, "").replace(/%$/, "");
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function compareCells112(a: string, b: string): number {
  const na = cellNumber112(a), nb = cellNumber112(b);
  if (na !== null && nb !== null) return na < nb ? -1 : na > nb ? 1 : 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

const CREDENTIAL_COL112 = /(^|[-_\s])(api[-_]?key|access[-_]?token|auth|authorization|bearer|client[-_]?secret|cookie|cookies|credential|credentials|otp|password|passwd|private[-_]?key|secret|session|token)([-_\s]|$)/i;

export function renderTable112(t: Table112, format: string): { text: string; formulaGuarded: number } {
  let formulaGuarded = 0;
  const guard = (c: string): string => {
    // Formula-shaped only: plain signed numbers (-695, +3.5) stay as-is.
    if (/^[=@\t\r]/.test(c) || /^[+\-][^0-9.]/.test(c)) { formulaGuarded++; return "'" + c; }
    return c;
  };
  if (format === "json") {
    const objs = t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? ""])));
    return { text: JSON.stringify(objs, null, 1), formulaGuarded };
  }
  if (format === "markdown") {
    const esc = (c: string): string => c.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
    const lines = [
      "| " + t.columns.map(esc).join(" | ") + " |",
      "| " + t.columns.map(() => "---").join(" | ") + " |",
      ...t.rows.map((r) => "| " + r.map(esc).join(" | ") + " |"),
    ];
    return { text: lines.join("\n"), formulaGuarded };
  }
  const delim = format === "tsv" ? "\t" : ",";
  const quote = (c: string): string => {
    const g = guard(c);
    return g.includes(delim) || g.includes('"') || /[\r\n]/.test(g)
      ? '"' + g.replace(/"/g, '""') + '"' : g;
  };
  const lines = [t.columns.map(quote).join(delim), ...t.rows.map((r) => r.map(quote).join(delim))];
  return { text: lines.join("\n"), formulaGuarded };
}

const SPEC112: Record<string, string[]> = {
  data: ["data", "text", "input", "table", "csv", "content"],
  format: ["format", "from", "inputFormat", "sourceFormat"],
  outputFormat: ["outputFormat", "to", "output", "targetFormat"],
  header: ["header", "hasHeader", "headerRow"],
  select: ["select", "columns", "fields", "keep"],
  drop: ["drop", "exclude", "removeColumns"],
  rename: ["rename", "renames"],
  filter: ["filter", "filters", "where"],
  sortBy: ["sortBy", "sort", "orderBy"],
  sortDir: ["sortDir", "direction", "order"],
  dedupe: ["dedupe", "distinct", "unique"],
  dedupeBy: ["dedupeBy", "distinctBy", "uniqueBy"],
  limit: ["limit", "maxRows", "top", "count"],
  offset: ["offset", "skip"],
};
const FORMAT112: Record<string, string> = {
  auto: "auto", csv: "csv", tsv: "tsv", tab: "tsv", markdown: "markdown", md: "markdown",
  json: "json", "表格": "markdown", "逗号": "csv", "制表符": "tsv",
};
const FILTER_OP112: Record<string, string> = {
  eq: "eq", "=": "eq", "==": "eq", "等于": "eq", ne: "ne", "!=": "ne", "<>": "ne", "不等于": "ne",
  gt: "gt", ">": "gt", "大于": "gt", gte: "gte", ">=": "gte", "大于等于": "gte",
  lt: "lt", "<": "lt", "小于": "lt", lte: "lte", "<=": "lte", "小于等于": "lte",
  contains: "contains", "包含": "contains", startswith: "startsWith", startsWith: "startsWith", "开头是": "startsWith",
  endswith: "endsWith", endsWith: "endsWith", "结尾是": "endsWith",
  isempty: "isEmpty", isEmpty: "isEmpty", empty: "isEmpty", "为空": "isEmpty",
  notempty: "notEmpty", notEmpty: "notEmpty", "不为空": "notEmpty",
};

export function registerCapability112Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const tableOps: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC112, "table_ops");
    const field = (name: string): unknown => toolSpecField(a, SPEC112, name, "table_ops", "json");

    const dataRaw = field("data");
    if (dataRaw === undefined)
      bad("table_ops needs data: the inline CSV/TSV/Markdown/JSON table text (for a workspace file use analyze_data); nothing was done");
    let data: string;
    if (typeof dataRaw === "string") data = dataRaw;
    else if (Array.isArray(dataRaw)) data = JSON.stringify(dataRaw);
    else bad("data must be the table text (string), or a JSON array of objects/arrays");
    if (data!.trim() === "") bad("data is empty — send the table rows");

    const fmtOf = (name: string, dflt: string): string => {
      const v = field(name);
      if (v === undefined) return dflt;
      if (typeof v !== "string" || !FORMAT112[v.trim().toLowerCase()] && !FORMAT112[v.trim()])
        bad(`${name} must be csv, tsv, markdown, or json${name === "format" ? " (or auto)" : ""}, got "${String(v).slice(0, 40)}"`);
      const f = (FORMAT112[(v as string).trim().toLowerCase()] ?? FORMAT112[(v as string).trim()])!;
      if (name === "outputFormat" && f === "auto") bad("outputFormat must be csv, tsv, markdown, or json (not auto)");
      return f;
    };
    const headerRaw = field("header");
    const header = headerRaw === undefined ? true
      : typeof headerRaw === "boolean" ? headerRaw
      : bad("header must be true or false (does the first row name the columns?)");

    let table: Table112 & { format: string; delimiter?: string };
    try { table = parseTable112(data!, fmtOf("format", "auto"), header!); }
    catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
    const notes = [...table.notes];
    const rowsIn = table.rows.length;
    let columns = [...table.columns];
    let rows = table.rows.map((r) => [...r]);

    const colIndex = (name: unknown, where: string): number => {
      if (typeof name !== "string" || name.trim() === "")
        bad(`${where} column must be a column name string; available columns: ${columns.join(", ")}`);
      const idx = columns.indexOf((name as string).trim());
      if (idx < 0)
        bad(`${where}: no column "${String(name).slice(0, 40)}" — available columns: ${columns.join(", ")} (pick from these; nothing was done)`);
      return idx;
    };
    const nameList = (name: string): string[] | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const list = typeof v === "string" ? v.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
        : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x.trim() : bad(`${name} entries must be column name strings`)))
        : bad(`${name} must be an array of column names (or a comma-separated string)`);
      if (!(list as string[]).length) bad(`${name} is empty — name at least one column, or omit ${name}`);
      return list as string[];
    };

    // filter (AND of conditions) before column shaping, so a filter may
    // use a column that select/drop then removes.
    const filterRaw = field("filter");
    if (filterRaw !== undefined) {
      const conds = Array.isArray(filterRaw) ? filterRaw : [filterRaw];
      if (!conds.length) bad("filter is empty — give {column, op, value} or omit filter");
      for (const c of conds) {
        if (c === null || typeof c !== "object" || Array.isArray(c))
          bad("each filter must be {column, op, value}, e.g. {\"column\":\"状态\",\"op\":\"eq\",\"value\":\"已付\"}");
        const cond = c as Record<string, unknown>;
        toolNestedKeysGuard(Object.keys(cond), ["column", "field", "op", "operator", "value", "val"],
          (k) => `table_ops filter: "${k}" looks like a credential — remove it and retry (nothing was done)`,
          (k) => `filter unknown field "${k}" — a filter is {column, op, value}; nothing was done`);
        const idx = colIndex(cond.column ?? cond.field, "filter");
        const opRaw = cond.op ?? cond.operator ?? "eq";
        const op = typeof opRaw === "string" ? FILTER_OP112[opRaw.trim()] ?? FILTER_OP112[opRaw.trim().toLowerCase()] : undefined;
        if (!op) bad(`filter op must be eq, ne, gt, gte, lt, lte, contains, startsWith, endsWith, isEmpty, or notEmpty, got "${String(opRaw).slice(0, 40)}"`);
        const valRaw = cond.value ?? cond.val;
        if (op !== "isEmpty" && op !== "notEmpty" && valRaw === undefined)
          bad(`filter on "${columns[idx]}" with op=${op} needs a value`);
        const val = valRaw === undefined ? "" : String(valRaw);
        rows = rows.filter((r) => {
          const cell = r[idx]!;
          switch (op) {
            case "eq": return cellNumber112(cell) !== null && cellNumber112(val) !== null
              ? cellNumber112(cell) === cellNumber112(val) : cell === val;
            case "ne": return !(cellNumber112(cell) !== null && cellNumber112(val) !== null
              ? cellNumber112(cell) === cellNumber112(val) : cell === val);
            case "gt": return compareCells112(cell, val) > 0;
            case "gte": return compareCells112(cell, val) >= 0;
            case "lt": return compareCells112(cell, val) < 0;
            case "lte": return compareCells112(cell, val) <= 0;
            case "contains": return cell.includes(val);
            case "startsWith": return cell.startsWith(val);
            case "endsWith": return cell.endsWith(val);
            case "isEmpty": return cell.trim() === "";
            default: return cell.trim() !== "";
          }
        });
      }
    }

    const select = nameList("select");
    const drop = nameList("drop");
    if (select && drop) bad("send select (keep these columns) or drop (remove these), not both — nothing was done");
    if (select) {
      const idxs = select.map((n) => colIndex(n, "select"));
      if (new Set(idxs).size !== idxs.length) bad("select lists a column twice — name each column once");
      columns = idxs.map((i) => columns[i]!);
      rows = rows.map((r) => idxs.map((i) => r[i]!));
    }
    if (drop) {
      const dropIdx = new Set(drop.map((n) => colIndex(n, "drop")));
      if (dropIdx.size >= columns.length) bad("drop would remove every column — keep at least one");
      const keep = columns.map((_, i) => i).filter((i) => !dropIdx.has(i));
      columns = keep.map((i) => columns[i]!);
      rows = rows.map((r) => keep.map((i) => r[i]!));
    }

    const renameRaw = field("rename");
    if (renameRaw !== undefined) {
      if (renameRaw === null || typeof renameRaw !== "object" || Array.isArray(renameRaw))
        bad("rename must be an object {oldName: newName}");
      for (const [oldName, newName] of Object.entries(renameRaw as Record<string, unknown>)) {
        const idx = colIndex(oldName, "rename");
        if (typeof newName !== "string" || newName.trim() === "")
          bad(`rename target for "${oldName}" must be a non-empty string`);
        const target = (newName as string).trim();
        if (columns.some((c, i) => i !== idx && c === target))
          bad(`rename would create a duplicate column "${target}" — pick a distinct name; nothing was done`);
        columns[idx] = target;
      }
    }

    const sortByRaw = field("sortBy");
    const sortDirRaw = field("sortDir");
    if (sortDirRaw !== undefined && sortByRaw === undefined)
      bad("sortDir needs sortBy (which column to sort by) — nothing was done");
    if (sortByRaw !== undefined) {
      const idx = colIndex(sortByRaw, "sortBy");
      let dir = 1;
      if (sortDirRaw !== undefined) {
        const d = typeof sortDirRaw === "string" ? sortDirRaw.trim().toLowerCase() : "";
        if (["asc", "ascending", "升序", "从小到大"].includes(d)) dir = 1;
        else if (["desc", "descending", "降序", "从大到小"].includes(d)) dir = -1;
        else bad(`sortDir must be asc （升序） or desc （降序）, got "${String(sortDirRaw).slice(0, 40)}"`);
      }
      rows = rows.map((r, i) => [r, i] as const).sort((x, y) => {
        const a = x[0][idx]!, b = y[0][idx]!;
        const aEmpty = a.trim() === "", bEmpty = b.trim() === "";
        if (aEmpty !== bEmpty) return aEmpty ? 1 : -1; // empties last, both dirs
        const c = compareCells112(a, b);
        return c !== 0 ? c * dir : x[1] - y[1]; // stable
      }).map(([r]) => r);
    }

    const dedupeRaw = field("dedupe");
    const dedupeBy = nameList("dedupeBy");
    if (dedupeRaw !== undefined && typeof dedupeRaw !== "boolean")
      bad("dedupe must be true or false (or use dedupeBy with column names)");
    if (dedupeRaw === true || dedupeBy) {
      const idxs = dedupeBy ? dedupeBy.map((n) => colIndex(n, "dedupeBy")) : columns.map((_, i) => i);
      const seenKeys = new Set<string>();
      const before = rows.length;
      rows = rows.filter((r) => {
        const key = idxs.map((i) => r[i]).join("\u0000");
        if (seenKeys.has(key)) return false;
        seenKeys.add(key); return true;
      });
      if (rows.length < before) notes.push(`dedupe removed ${before - rows.length} duplicate row(s), kept first occurrence`);
    }

    const { intField } = toolOptFields(field);
    const offset = intField("offset") ?? 0;
    const limit = intField("limit");
    if (limit !== undefined && limit === 0) bad("limit must be at least 1 (omit limit for all rows)");
    if (offset) rows = rows.slice(offset);
    const rowsMatched = rows.length;
    if (limit !== undefined) rows = rows.slice(0, limit);

    // Credential-named columns never leave in output.
    const credCols = columns.filter((c) => CREDENTIAL_COL112.test(c));
    if (credCols.length)
      bad(`column(s) ${credCols.join(", ")} look like credentials — table_ops will not output them; drop them (drop: ${JSON.stringify(credCols)}) or select the other columns, then retry (nothing was done, values not shown)`);

    let truncated = 0;
    if (rows.length > MAX_OUT_ROWS112) {
      truncated = rows.length - MAX_OUT_ROWS112;
      rows = rows.slice(0, MAX_OUT_ROWS112);
    }
    const outFormat = fmtOf("outputFormat", table.format);
    const rendered = renderTable112({ columns, rows, notes }, outFormat);
    if (rendered.formulaGuarded)
      notes.push(`${rendered.formulaGuarded} cell(s) starting with = + - @ were prefixed with ' so a spreadsheet will not run them as formulas`);
    if (truncated)
      notes.push(`output capped at ${MAX_OUT_ROWS112} rows: ${truncated} more row(s) not shown — add filter/limit/offset to page through, or use a workspace file with analyze_data`);
    const delimNote = table.delimiter && table.delimiter !== ","
      ? `, delimiter ${table.delimiter === "\t" ? "TAB" : JSON.stringify(table.delimiter)}` : "";
    const summary = `表格 ${rowsIn} 行 × ${table.columns.length} 列（${table.format}${delimNote}）→ ${rowsMatched} 行匹配、输出 ${rows.length} 行 × ${columns.length} 列（${outFormat}）。` +
      (notes.length ? `\n注意：${notes.join("；")}。` : "");
    return {
      text: `${summary}\n${rendered.text}`,
      details: {
        inputFormat: table.format, outputFormat: outFormat,
        ...(table.delimiter ? { delimiter: table.delimiter } : {}),
        columnsIn: table.columns, columns, rowsIn, rowsMatched,
        rowsOut: rows.length, truncated, notes, table: rendered.text,
      },
    };
  };

  registry.register({
    name: "table_ops",
    description: "Transform an INLINE table pasted in chat （表格转换 CSV转Markdown 筛选 排序 去重 只留几列） — deterministic, never hand-edit rows yourself. data = CSV/TSV/Markdown-table/JSON-array text (format auto-detected; CSV delimiter , ; TAB | sniffed; header=false when the first row is data). Combine in one call: filter [{column,op,value}] op eq/ne/gt/gte/lt/lte/contains/startsWith/endsWith/isEmpty/notEmpty (numeric-aware), select [columns to keep] or drop [columns to remove], rename {old:new}, sortBy+sortDir asc/desc (numbers sort as numbers, empties last, stable), dedupe true or dedupeBy [columns], offset/limit. outputFormat csv/tsv/markdown/json (default: same as input). Unknown column names refuse listing the available columns — pick from the header, do not invent. Credential-named columns (password/token/secret/api_key) are never output; drop them first. For a table in a workspace FILE use analyze_data/export_analysis instead. Caps: 200k chars / 5000 rows in, 1000 rows out (truncation is stated, never silent).",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC112).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            data: "inline table text: CSV, TSV, Markdown table, or JSON array of objects/arrays",
            format: "input format: auto (default), csv, tsv, markdown, or json",
            outputFormat: "output format: csv, tsv, markdown, or json (default: same as input)",
            header: "true (default) when the first row names the columns",
            select: "columns to keep, in this order, e.g. [\"姓名\",\"金额\"]",
            drop: "columns to remove",
            rename: "object {oldName: newName}",
            filter: "one {column, op, value} or an array (AND); op eq/ne/gt/gte/lt/lte/contains/startsWith/endsWith/isEmpty/notEmpty",
            sortBy: "column to sort by (numeric-aware)",
            sortDir: "asc （升序， default) or desc （降序）",
            dedupe: "true to remove exact duplicate rows",
            dedupeBy: "columns whose combination must be unique",
            limit: "max rows to output",
            offset: "rows to skip before limit",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, tableOps);
}
