// 数据分析引擎·表格层（身体 B6-②，2026-11-30）：CSV/TSV/JSON 表格
// 的解析与类型推断。框架内确定性实现、零宿主依赖——不经 python/
// pandas（宿主装没装不可控），同一输入永远同一输出，单测可钉。
// 纪律：超限/坏形一律响亮抛 AnalysisError（带机器码），不截断
// 假装、不猜格式；类型推断只认严格数字形，含千分位逗号的数字串
// 在引号内按数字读，百分号/货币符号不剥（按字符串处理，明示）。
// loop86-cap hardening (REPORT86-cap, zero-cost): semicolon/pipe/tab
// CSVs no longer collapse into one silent column (delimiter sniffed
// from the header line, European decimal commas read in ;-mode);
// NDJSON (.ndjson/.jsonl, or lines inside .json) and {data:[...]}
// wrappers parse; NA/null/- tokens in an otherwise numeric/boolean
// column read as empty instead of poisoning the column to string;
// .5 and 5. are numbers; JSON rows wider than the header refuse
// like CSV instead of silently dropping cells, missing JSON cells
// are null not "".

export type CellValue = string | number | boolean | null;
export type ColumnType = "number" | "boolean" | "string" | "empty";

export interface DataColumn {
  name: string;
  type: ColumnType;
}

export interface DataTable {
  columns: DataColumn[];
  rows: Record<string, CellValue>[];
}

export class AnalysisError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AnalysisError";
    this.code = code;
  }
}

export const ANALYSIS_LIMITS = {
  /** 输入文件字节上限（16 MiB）。 */
  maxBytes: 16 * 1024 * 1024,
  /** 解析行数上限（表头不计）。 */
  maxRows: 100_000,
  /** 列数上限。 */
  maxColumns: 64,
} as const;

const NUMBER_RE = /^[+-]?((\d{1,3}(,\d{3})+|\d+)(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
/* loop86: missing-value spellings real exports use. Only rescued in
   a column whose other cells are all number/boolean (see finishTable)
   so a category column that legitimately contains "NA" is untouched. */
const NULL_TOKENS86 = new Set(["na", "n/a", "#n/a", "null", "nan", "nil", "none", "-", "—", "–"]);

/**
 * 严格数字串 → 数值（与单元格类型推断同一口径，含千分位逗号）；
 * 不是严格数字形回 null。供过滤器把字符串操作数与数字列对齐
 * （Fable B6 复核 P1：防 "1000" 按词典序比较数字列）。
 */
export function coerceNumericString(value: string): number | null {
  const text = value.trim();
  if (!NUMBER_RE.test(text)) return null;
  const n = Number(text.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseCell(raw: string, quoted = false, decimalComma = false): CellValue {
  const text = raw.trim();
  if (text === "") return quoted && raw !== "" ? raw : null;
  /* loop86: ;-delimited (European Excel) files write 1,5 and
     1.234,56 — in that mode a comma is the decimal mark, not a
     thousands separator. Leading-zero IDs stay strings. */
  if (decimalComma && !/^[+-]?0\d/.test(text)) {
    if (/^[+-]?\d+,\d+$/.test(text)) return Number(text.replace(",", "."));
    if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text))
      return Number(text.replace(/\./g, "").replace(",", "."));
  }
  if (NUMBER_RE.test(text)) {
    // loop77: "00123" is an ID, not 123; a 16+ digit integer loses
    // precision as a double; 1e999 is not a finite number. All three
    // stay strings so profiles/metrics refuse loudly instead of
    // reporting silently wrong numbers.
    if (/^[+-]?0\d/.test(text)) return quoted ? raw : text;
    const digits = text.replace(/[^0-9]/g, "").replace(/^0+/, "");
    if (!/[.eE]/.test(text) && digits.length > 15) return quoted ? raw : text;
    const n = Number(text.replace(/,/g, ""));
    if (Number.isFinite(n)) return n;
    return quoted ? raw : text;
  }
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
  // Quoted fields keep their exact spacing; unquoted are trimmed.
  return quoted ? raw : text;
}

function typeOfCell(value: CellValue): ColumnType | null {
  if (value === null) return null;
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function inferColumns(names: string[], rows: Record<string, CellValue>[]): DataColumn[] {
  return names.map((name) => {
    let type: ColumnType = "empty";
    for (const row of rows) {
      const cellType = typeOfCell(row[name] ?? null);
      if (!cellType) continue;
      if (type === "empty") type = cellType;
      else if (type !== cellType) {
        type = "string";
        break;
      }
    }
    return { name, type };
  });
}

function finishTable(names: string[], rawRows: (string | CellValue)[][], quotedRows?: boolean[][], typed = false, decimalComma = false): DataTable {
  if (names.length > ANALYSIS_LIMITS.maxColumns) {
    throw new AnalysisError("table-too-wide", `table has ${names.length} columns, limit is ${ANALYSIS_LIMITS.maxColumns}`);
  }
  const seen = new Set<string>();
  for (const name of names) {
    if (!name) throw new AnalysisError("bad-table", "table has an empty column name");
    if (seen.has(name)) throw new AnalysisError("bad-table", `duplicate column name "${name}"`);
    seen.add(name);
  }
  if (rawRows.length > ANALYSIS_LIMITS.maxRows) {
    throw new AnalysisError("table-too-large", `table has ${rawRows.length} rows, limit is ${ANALYSIS_LIMITS.maxRows}`);
  }
  const rows = rawRows.map((cells, r) => {
    const row: Record<string, CellValue> = {};
    names.forEach((name, i) => {
      /* loop86: a missing JSON cell is null, not "" ("" made the
         column string-typed and counted as a real value). */
      const cell = cells[i] ?? (typed ? null : "");
      const value = !typed && typeof cell === "string" ? parseCell(cell, quotedRows?.[r]?.[i] ?? false, decimalComma) : cell;
      // loop77: a "__proto__" column assigned normally mutates the row
      // prototype and the data vanishes from every later read.
      if (name === "__proto__") {
        Object.defineProperty(row, name, { value, enumerable: true, writable: true, configurable: true });
      } else row[name] = value;
    });
    return row;
  });
  /* loop86: rescue NA/null/- tokens in an otherwise numeric or
     boolean column (unquoted delimited cells only — a quoted "NA"
     or a JSON string "NA" was stated as text and stays text). */
  if (!typed) {
    names.forEach((name, i) => {
      const kinds = new Set<string>();
      let tokens = 0;
      rows.forEach((row, r) => {
        const v = row[name] ?? null;
        if (v === null) return;
        if (typeof v === "string" && !(quotedRows?.[r]?.[i] ?? false) && NULL_TOKENS86.has(v.trim().toLowerCase())) tokens++;
        else kinds.add(typeof v);
      });
      if (tokens && kinds.size === 1 && (kinds.has("number") || kinds.has("boolean"))) {
        rows.forEach((row, r) => {
          const v = row[name] ?? null;
          if (typeof v === "string" && !(quotedRows?.[r]?.[i] ?? false) && NULL_TOKENS86.has(v.trim().toLowerCase()))
            row[name] = null;
        });
      }
    });
  }
  return { columns: inferColumns(names, rows), rows };
}

/** CSV/TSV 解析（引号/转义/引号内换行按 RFC 4180 子集）。 */
export function parseDelimited(text: string, delimiter: "," | "\t" | ";" | "|"): DataTable {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const records: string[][] = [];
  const quotedRecords: boolean[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  let fieldStarted = false;
  let fieldQuoted = false;
  let afterQuote = false;
  let quotedRecord: boolean[] = [];
  const pushField = () => {
    record.push(field);
    quotedRecord.push(fieldQuoted);
    field = "";
    fieldStarted = false;
    fieldQuoted = false;
    afterQuote = false;
  };
  const pushRecord = () => {
    pushField();
    records.push(record);
    quotedRecords.push(quotedRecord);
    record = [];
    quotedRecord = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (afterQuote && ch !== delimiter && ch !== "\r" && ch !== "\n") {
      // loop77: `"x"junk` used to merge into "xjunk" silently.
      throw new AnalysisError("bad-table", "unexpected characters after a closing quote in delimited text");
    }
    if (ch === '"' && !fieldStarted && field === "") {
      inQuotes = true;
      fieldStarted = true;
      fieldQuoted = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      pushRecord();
    } else if (ch === "\n") {
      pushRecord();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new AnalysisError("bad-table", "unterminated quoted field in delimited text");
  if (field !== "" || record.length > 0 || fieldStarted) pushRecord();
  // 空行不算数据行（末尾换行或行间空行）；显式 ",," 全空行保留。
  for (let i = records.length - 1; i >= 1; i--) {
    if (records[i]!.length === 1 && records[i]![0]!.trim() === "") {
      records.splice(i, 1);
      quotedRecords.splice(i, 1);
    }
  }
  if (!records.length) throw new AnalysisError("bad-table", "no header row found");
  const header = records[0]!.map((c) => c.trim());
  const body = records.slice(1);
  for (const row of body) {
    if (row.length > header.length) {
      throw new AnalysisError("bad-table", `row has ${row.length} fields but header has ${header.length}`);
    }
  }
  return finishTable(header, body, quotedRecords.slice(1), false, delimiter === ";");
}

/** loop77: JSON cells keep their JSON type — the string "123" is not
 * the number 123, "" is not null, "true" is not a boolean. Nested
 * values serialize to JSON text. */
function jsonCell77(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean" || typeof value === "string") return value;
  return JSON.stringify(value) ?? null;
}

/** JSON 表格：对象数组（键并集为列）或数组的数组（首行为表头）。 */
export function parseJsonTable(text: string): DataTable {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* loop86: NDJSON saved as .json (one object per line) is a
       common export shape — read it instead of refusing. */
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const objs: unknown[] = [];
    let ndjson = lines.length > 0;
    for (const line of lines) {
      try {
        const v: unknown = JSON.parse(line);
        if (!v || typeof v !== "object" || Array.isArray(v)) { ndjson = false; break; }
        objs.push(v);
      } catch { ndjson = false; break; }
    }
    if (!ndjson) throw new AnalysisError("bad-table", "file is not valid JSON or NDJSON (one JSON object per line)");
    parsed = objs;
  }
  /* loop86: API-export wrappers {data:[...]} / {rows:[...]} etc. */
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const key of ["data", "rows", "records", "items", "results"]) {
      const v = (parsed as Record<string, unknown>)[key];
      if (Array.isArray(v)) { parsed = v; break; }
    }
  }
  /* loop86: a lone JSON object (incl. a one-line .ndjson) is a
     one-row table, not an error. */
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)
      && Object.keys(parsed as Record<string, unknown>).length) {
    parsed = [parsed];
  }
  if (!Array.isArray(parsed)) {
    throw new AnalysisError("bad-table", "JSON table must be an array of objects, an array of arrays, NDJSON lines, or an object with a data/rows/records/items/results array");
  }
  if (parsed.length === 0) throw new AnalysisError("bad-table", "JSON table is empty (no header/records)");
  if (Array.isArray(parsed[0])) {
    const header = (parsed[0] as unknown[]).map((c) => String(c ?? "").trim());
    if (!header.length) throw new AnalysisError("bad-table", "JSON table header row is empty");
    const body = (parsed as unknown[]).slice(1).map((row, i) => {
      if (!Array.isArray(row)) {
        throw new AnalysisError("bad-table", `JSON table row ${i + 2} must be an array like the header row`);
      }
      /* loop86: wider than the header used to drop cells silently
         (CSV already refused); shorter pads with null. */
      if (row.length > header.length) {
        throw new AnalysisError("bad-table", `JSON table row ${i + 2} has ${row.length} fields but header has ${header.length}`);
      }
      return row.map(jsonCell77);
    });
    return finishTable(header, body, undefined, true);
  }
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new AnalysisError("bad-table", "JSON table rows must be objects");
    }
    for (const key of Object.keys(item as Record<string, unknown>)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(key);
      }
    }
  }
  const body = (parsed as Record<string, unknown>[]).map((item) =>
    names.map((name) => jsonCell77(item[name])),
  );
  return finishTable(names, body, undefined, true);
}

/** 按扩展名分发解析；无法判定时响亮拒（不猜）。 */
export function parseTableFile(fileName: string, text: string): DataTable {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) {
    /* loop86: a .csv whose header uses ; | or tab (European Excel,
       log exports) used to parse as ONE column named "a;b" with
       every row a joined string — silently wrong profile/metrics.
       Sniff unquoted delimiters on the header line only; a header
       with commas keeps comma parsing exactly as before. */
    const head = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/, 1)[0] ?? "";
    const counts = { ",": 0, ";": 0, "|": 0, "\t": 0 } as Record<string, number>;
    let inQ = false;
    for (const ch of head) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch in counts) counts[ch] = (counts[ch] ?? 0) + 1;
    }
    if (!counts[","]) {
      if (counts[";"]) return parseDelimited(text, ";");
      if (counts["|"]) return parseDelimited(text, "|");
      if (counts["\t"]) return parseDelimited(text, "\t");
    }
    return parseDelimited(text, ",");
  }
  if (lower.endsWith(".tsv") || lower.endsWith(".tab")) return parseDelimited(text, "\t");
  if (lower.endsWith(".json") || lower.endsWith(".ndjson") || lower.endsWith(".jsonl")) return parseJsonTable(text);
  throw new AnalysisError(
    "unsupported-format",
    `cannot analyze "${fileName.replace(/\s+/g, " ")}": supported inputs are .csv, .tsv, .json and .ndjson tables (convert spreadsheets to CSV first, e.g. with convert_doc)`,
  );
}

export function columnOf(table: DataTable, name: string): DataColumn {
  const column = table.columns.find((c) => c.name === name);
  if (!column) {
    /* loop86: a column name (or the requested name) containing a
       newline forged extra lines in the executor text. */
    const flat = (s: string) => s.replace(/\s+/g, " ");
    throw new AnalysisError(
      "column-not-found",
      `column "${flat(name)}" does not exist; available columns: ${table.columns.map((c) => flat(c.name)).join(", ")}`,
    );
  }
  return column;
}
