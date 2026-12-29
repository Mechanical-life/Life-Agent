// create_document 一等工具（loopcont36）：通用 IR -> docx/xlsx/pptx/pdf。
// 零新依赖（框架零运行时依赖，证据决定不引入 docx/exceljs/pptxgenjs）：
// xlsx 复用 analysis/office.ts buildXlsx（inlineStr 防公式注入），
// docx/pptx 自带最小 OOXML 骨架走 tools/zip.ts buildZipFromBuffers，
// PDF 走韩国远程 Chrome print-to-PDF（pdfPrinter 注入），失败/无浏览器
// 诚实回暂不可用+已给 docx，绝不发坏文件。导出扫 key 命中拒绝生成。
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildXlsx } from "../analysis/office.js";
import type { DataTable } from "../analysis/table.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolAliasPresent as alias90, toolUnknownExtra, type ToolCallContext, type ToolExecutor } from "./types.js";
import { buildZipFromBuffers } from "./zip.js";

export const DOC_LIMITS = { blocks: 500, rows: 5000, cols: 50, slides: 100, textMax: 200000 } as const;

export type DocBlock =
  | { type: "heading"; text: string; level?: number }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] }
  | { type: "table"; name?: string; columns: string[]; rows: unknown[][]; header?: boolean }
  | { type: "slide"; title: string; bullets?: string[]; text?: string };
export interface DocIR { title: string; blocks: DocBlock[] }

/* loop90: the old list missed whole credential families models paste
   into documents (fine-grained GitHub PATs, Google API keys, npm
   tokens, Slack webhooks, JWTs, key=value assignments). Generic
   assignments skip obvious placeholders so docs about config shape
   ("api_key: <your-key>") still export. */
const SECRET_RES = [
  /sk-[A-Za-z0-9_-]{16,}/, /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /Bearer\s+[A-Za-z0-9._-]{20,}/, /ghp_[A-Za-z0-9]{30,}/,
  /github_pat_[A-Za-z0-9_]{20,}/, /AIza[0-9A-Za-z_-]{35}/,
  /npm_[A-Za-z0-9]{36}/, /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
];
const SECRET_ASSIGN90 =
  /(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|secret(?:[_-][a-z]+)*)\s*[:=]\s*["']?([^\s"',;]{16,})/gi;
const PLACEHOLDER90 = /example|your[-_]|xxx|change[-_]?me|redacted|placeholder|^<[^>]+>$|^\$\{/i;
export function scanDocSecrets(text: string): { sample: string }[] {
  const hits: { sample: string }[] = [];
  for (const re of SECRET_RES) {
    const m = text.match(re);
    if (m) hits.push({ sample: `${m[0].slice(0, 4)}…` });
  }
  for (const m of text.matchAll(SECRET_ASSIGN90)) {
    if (!PLACEHOLDER90.test(m[1]!)) { hits.push({ sample: `${m[0].slice(0, 4)}…` }); break; }
  }
  return hits;
}

/* loop90 create_document hardening. Baseline probe: model shapes the
   description invites were refused whole-document (type case/text/
   content field, string blocks, list items as one string, table rows
   as objects, bullets as one string, null optional fields), while
   unknown fields, empty/invisible/bidi titles, empty columns and
   whole credential families passed silently. Aliases now normalize
   without changing meaning, conflicting aliases and unknown fields
   refuse by name, and ordinary IR is byte-identical to loop89. */
const BIDI90 = /[\u202a-\u202e\u2066-\u2069]/;
const INVISIBLE90 = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;
const visible90 = (v: string): boolean => v.replace(INVISIBLE90, "").trim().length > 0;

function docText90(v: unknown, field: string): string {
  let out: string;
  if (typeof v === "string") out = v;
  else if (typeof v === "number" && Number.isFinite(v)) out = String(v);
  else if (typeof v === "boolean") out = String(v);
  else throw new ToolError("bad-args", `${field} must be text (got ${Array.isArray(v) ? "array" : v === null ? "null" : typeof v})`);
  if (out.length > DOC_LIMITS.textMax)
    throw new ToolError("bad-args", `${field} is ${out.length} chars (limit ${DOC_LIMITS.textMax})`);
  if (BIDI90.test(out))
    throw new ToolError("bad-args", `${field} must not contain bidi-override characters`);
  return out;
}

function unknownFields90(b: Record<string, unknown>, allowed: string[], i: number): void {
  const bad = toolUnknownExtra(b, allowed, { countNull: true, countUndefined: true });
  if (bad.length)
    throw new ToolError("bad-args", `block ${i + 1} has unknown field(s) ${bad.join(", ")} (allowed: ${allowed.join(", ")})`);
}

/** List/bullets: array of text-or-{text} items, or one string of lines
    (leading -, •, *, 1. markers stripped). Empty items drop; a list
    with nothing visible refuses with the old wording. */
function listItems90(v: unknown, field: string, cap: number): string[] {
  let raw: unknown[];
  if (typeof v === "string") raw = v.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, ""));
  else if (Array.isArray(v)) raw = v;
  else throw new ToolError("bad-args", `${field} must be an array or a string of lines`);
  if (raw.length > cap)
    throw new ToolError("bad-args", `${field} has ${raw.length} items (limit ${cap}, not silently truncated)`);
  const items: string[] = [];
  for (const [xi, x] of raw.entries()) {
    const item = x !== null && typeof x === "object" && !Array.isArray(x)
      ? alias90(x as Record<string, unknown>, ["text", "content", "label", "title"], `${field}[${xi}]`)
      : x;
    if (item === undefined || item === null) continue;
    const text = docText90(item, `${field}[${xi}]`);
    if (visible90(text)) items.push(text);
  }
  return items;
}

export function validateDocIR(raw: unknown): DocIR {
  const ir = (raw ?? {}) as Record<string, unknown>;
  const badTop = Object.keys(ir).filter((k) => k !== "title" && k !== "blocks");
  if (badTop.length)
    throw new ToolError("bad-args", `unknown document field(s) ${badTop.join(", ")} (allowed: title, blocks)`);
  const title = (ir.title === undefined || ir.title === null ? "" : docText90(ir.title, "title"))
    .replace(/\s+/g, " ").trim();
  if (!visible90(title)) throw new ToolError("bad-args", "create_document needs a title");
  if (!Array.isArray(ir.blocks) || !ir.blocks.length || ir.blocks.length > DOC_LIMITS.blocks)
    throw new ToolError("bad-args", `blocks must be 1-${DOC_LIMITS.blocks} (not silently truncated)`);
  let chars = title.length;
  const blocks: DocBlock[] = [];
  for (const [i, entry] of (ir.blocks as unknown[]).entries()) {
    const b = (typeof entry === "string"
      ? { type: "paragraph", text: entry }
      : (entry ?? {})) as Record<string, unknown>;
    const rawType = alias90(b, ["type", "t"], `block ${i + 1} type`);
    const typeKey = typeof rawType === "string" ? rawType.trim().toLowerCase() : "";
    const impliedLevel = /^h([1-6])$/.test(typeKey) ? Number(typeKey[1]) : undefined;
    const type = impliedLevel !== undefined || typeKey === "h" || typeKey === "heading" ? "heading"
      : ["paragraph", "text", "p", "para", "markdown", "md"].includes(typeKey) ? "paragraph"
      : ["list", "bullets", "bullet", "ul", "ol"].includes(typeKey) ? "list"
      : ["table", "sheet", "spreadsheet"].includes(typeKey) ? "table"
      : typeKey === "slide" ? "slide" : "";
    if (type === "heading" || type === "paragraph") {
      unknownFields90(b, type === "heading"
        ? ["type", "t", "text", "content", "md", "markdown", "body", "title", "level"]
        : ["type", "t", "text", "content", "md", "markdown", "body"], i);
      const rawText = alias90(b, type === "heading"
        ? ["text", "content", "md", "markdown", "body", "title"]
        : ["text", "content", "md", "markdown", "body"], `block ${i + 1} text`);
      const text = rawText === undefined ? "" : docText90(rawText, `block ${i + 1} text`);
      if (!visible90(text)) throw new ToolError("bad-args", `block ${i + 1} needs text`);
      let level90: number | undefined;
      const rawLevel = b.level === null ? undefined : b.level ?? impliedLevel;
      if (type === "heading" && rawLevel !== undefined) {
        const lv = typeof rawLevel === "string" && rawLevel.trim() ? Number(rawLevel) : rawLevel;
        if (typeof lv !== "number" || !Number.isFinite(lv) || lv < 1 || lv > 6)
          throw new ToolError("bad-args", `block ${i + 1} level must be a number 1-6`);
        level90 = Math.min(3, Math.round(lv));
      }
      blocks.push(type === "heading"
        ? { type: "heading", text, ...(level90 !== undefined ? { level: level90 } : {}) }
        : { type: "paragraph", text });
    } else if (type === "list") {
      unknownFields90(b, ["type", "t", "items", "bullets", "points", "text", "content"], i);
      const rawItems = alias90(b, ["items", "bullets", "points", "text", "content"], `block ${i + 1} items`);
      const items = rawItems === undefined ? [] : listItems90(rawItems, `block ${i + 1} items`, 5000);
      if (!items.length) throw new ToolError("bad-args", `block ${i + 1} list needs non-empty items[]`);
      blocks.push({ type: "list", items });
    } else if (type === "table") {
      unknownFields90(b, ["type", "t", "name", "title", "sheet", "columns", "headers", "header", "rows", "data"], i);
      const rawRows = alias90(b, ["rows", "data"], `block ${i + 1} rows`);
      const rowList: unknown[] = rawRows === undefined ? []
        : Array.isArray(rawRows) ? rawRows : [rawRows];
      if (rowList.length > DOC_LIMITS.rows)
        throw new ToolError("bad-args", `block ${i + 1} rows must be <=${DOC_LIMITS.rows} (not silently truncated)`);
      const rawCols = alias90(b, ["columns", "headers"], `block ${i + 1} columns`);
      let colNames: string[] | undefined;
      if (Array.isArray(rawCols) && rawCols.length) {
        colNames = rawCols.map((c, ci) => {
          const v = c !== null && typeof c === "object" && !Array.isArray(c)
            ? alias90(c as Record<string, unknown>, ["name", "title", "label", "header", "text"], `block ${i + 1} columns[${ci}]`)
            : c;
          const name = v === undefined || v === null ? "" : docText90(v, `block ${i + 1} columns[${ci}]`).trim();
          return visible90(name) ? name : `Column ${ci + 1}`;
        });
      } else if (rawCols !== undefined && !Array.isArray(rawCols)) {
        throw new ToolError("bad-args", `block ${i + 1} columns must be 1-${DOC_LIMITS.cols}`);
      }
      if (!colNames) {
        /* No columns given: infer from object-row keys (union, in
           order) or from the first array row's width. */
        const keys: string[] = [];
        for (const r of rowList)
          if (r !== null && typeof r === "object" && !Array.isArray(r))
            for (const k of Object.keys(r as Record<string, unknown>))
              if (!keys.includes(k)) keys.push(k);
        if (keys.length) colNames = keys;
        else if (rowList.length && Array.isArray(rowList[0]))
          colNames = (rowList[0] as unknown[]).map((_, ci) => `Column ${ci + 1}`);
        else throw new ToolError("bad-args", `block ${i + 1} columns must be 1-${DOC_LIMITS.cols}`);
      }
      if (colNames.length > DOC_LIMITS.cols)
        throw new ToolError("bad-args", `block ${i + 1} columns must be 1-${DOC_LIMITS.cols}`);
      const seenCols90 = new Map<string, number>();
      const cols90 = colNames.map((name) => {
        const n = (seenCols90.get(name) ?? 0) + 1;
        seenCols90.set(name, n);
        return n === 1 ? name : `${name} (${n})`;
      });
      const cell90 = (cell: unknown, ri: number, ci: number): unknown => {
        if (cell === null || cell === undefined) return null;
        if (typeof cell === "string") return docText90(cell, `block ${i + 1} row ${ri + 1} col ${ci + 1}`);
        if (typeof cell === "boolean") return cell;
        if (typeof cell === "number") return Number.isFinite(cell) ? cell : String(cell);
        throw new ToolError("bad-args", `block ${i + 1} row ${ri + 1} col ${ci + 1} must be text/number/boolean/null`);
      };
      const rows90 = rowList.map((r, ri) => {
        if (Array.isArray(r)) {
          if (r.length !== colNames!.length)
            throw new ToolError("bad-args", `block ${i + 1} row width != columns`);
          return r.map((cell, ci) => cell90(cell, ri, ci));
        }
        if (r !== null && typeof r === "object") {
          const obj = r as Record<string, unknown>;
          const bad = Object.keys(obj).filter((k) => !colNames!.includes(k));
          if (bad.length)
            throw new ToolError("bad-args", `block ${i + 1} row ${ri + 1} has unknown column(s) ${bad.join(", ")}`);
          return colNames!.map((c, ci) => cell90(obj[c], ri, ci));
        }
        throw new ToolError("bad-args", `block ${i + 1} row ${ri + 1} must be an array or an object keyed by column`);
      });
      let header90: boolean | undefined;
      if (b.header !== undefined && b.header !== null) {
        if (typeof b.header === "boolean") header90 = b.header;
        else if (b.header === "true" || b.header === "false") header90 = b.header === "true";
        else throw new ToolError("bad-args", `block ${i + 1} header must be a boolean`);
      }
      const rawName = alias90(b, ["name", "title", "sheet"], `block ${i + 1} table name`);
      const name90 = rawName === undefined ? undefined
        : docText90(rawName, `block ${i + 1} table name`).trim() || undefined;
      blocks.push({
        type: "table",
        ...(name90 ? { name: name90 } : {}),
        columns: cols90,
        rows: rows90,
        ...(header90 !== undefined ? { header: header90 } : {}),
      });
    } else if (type === "slide") {
      unknownFields90(b, ["type", "t", "title", "heading", "name", "bullets", "items", "points", "text", "body"], i);
      const rawTitle = alias90(b, ["title", "heading", "name"], `slide block ${i + 1} title`);
      const t = (rawTitle === undefined ? "" : docText90(rawTitle, `slide block ${i + 1} title`))
        .replace(/\s+/g, " ").trim();
      if (!visible90(t)) throw new ToolError("bad-args", `slide block ${i + 1} needs a title`);
      const rawBullets = alias90(b, ["bullets", "items", "points"], `slide block ${i + 1} bullets`);
      const bullets = rawBullets === undefined ? undefined
        : listItems90(rawBullets, `slide block ${i + 1} bullets`, 1000);
      const rawText = alias90(b, ["text", "body"], `slide block ${i + 1} text`);
      blocks.push({
        type: "slide", title: t,
        ...(bullets && bullets.length ? { bullets } : {}),
        ...(rawText !== undefined ? { text: docText90(rawText, `slide block ${i + 1} text`) } : {}),
      });
    } else {
      throw new ToolError("bad-args", `block ${i + 1} has unknown type "${String(rawType)}" (heading/paragraph/list/table/slide)`);
    }
    chars += JSON.stringify(blocks[blocks.length - 1]).length;
    if (chars > DOC_LIMITS.textMax)
      throw new ToolError("bad-args", `document text too large (${chars} > ${DOC_LIMITS.textMax} chars)`);
  }
  if (blocks.filter((b) => b.type === "slide").length > DOC_LIMITS.slides)
    throw new ToolError("bad-args", `slides limited to ${DOC_LIMITS.slides}`);
  /* Scan the JSON shape and the bare concatenation, so a credential
     split across adjacent blocks is still caught. */
  const strings90: string[] = [];
  const collect90 = (v: unknown): void => {
    if (typeof v === "string") strings90.push(v);
    else if (Array.isArray(v)) v.forEach(collect90);
    else if (v !== null && typeof v === "object") Object.values(v).forEach(collect90);
  };
  collect90({ title, blocks });
  const secrets = [...scanDocSecrets(JSON.stringify({ title, blocks })),
    ...scanDocSecrets(strings90.join(""))];
  const uniqSecrets = [...new Map(secrets.map((x) => [x.sample, x])).values()];
  if (uniqSecrets.length)
    throw new ToolError("secret-detected",
      `refusing to export: ${uniqSecrets.length} credential-like string(s) found (${uniqSecrets.map((x) => x.sample).join(", ")}). Remove them and retry — documents must never carry keys.`);
  return { title, blocks };
}

const esc = (s: unknown): string => String(s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g, "")
  .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\uFFFD")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CT = (main: string, type: string, extra = ""): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="${main}" ContentType="${type}"/>${extra}</Types>`;
const RELS = (target: string, type: string): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${type}" Target="${target}"/></Relationships>`;
const buf = (s: string): Buffer => Buffer.from(s, "utf8");

export function buildDocDocx(ir: DocIR): Buffer {
  const p = (t: string, style?: string): string =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r>${t.split("\n").map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`).join("<w:br/>")}</w:r></w:p>`;
  const body = [p(ir.title, "Heading1")];
  for (const b of ir.blocks) {
    if (b.type === "heading") body.push(p(b.text, `Heading${Math.min(3, Math.max(1, b.level ?? 2))}`));
    else if (b.type === "paragraph") body.push(p(b.text));
    else if (b.type === "slide") { body.push(p(b.title, "Heading2")); for (const it of b.bullets ?? []) body.push(p(`• ${it}`)); if (b.text) body.push(p(b.text)); }
    else if (b.type === "list") for (const it of b.items) body.push(p(`• ${it}`));
    else if (b.type === "table") {
      const row = (cells: unknown[]): string => `<w:tr>${cells.map((c) => `<w:tc>${p(String(c ?? ""))}</w:tc>`).join("")}</w:tr>`;
      /* loop90: header:false means columns only define width (the
         xlsx contract) — docx/html used to print them as a header
         row anyway. A real header row repeats on every page. */
      const head = b.header === false ? ""
        : `<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.columns.map((c) =>
            `<w:tc><w:tcPr><w:shd w:fill="D9E2F3"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${esc(c)}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`;
      body.push(`<w:tbl><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((x) => `<w:${x} w:val="single" w:sz="4"/>`).join("")}</w:tblBorders></w:tblPr>${head}${b.rows.map(row).join("")}</w:tbl>`);
    }
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${[1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:rPr><w:b/><w:sz w:val="${36 - n * 4}"/></w:rPr></w:style>`).join("")}</w:styles>`;
  return buildZipFromBuffers([
    { name: "[Content_Types].xml", data: buf(CT("/word/document.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml", '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>')) },
    { name: "_rels/.rels", data: buf(RELS("word/document.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument")) },
    { name: "word/document.xml", data: buf(doc) },
    { name: "word/styles.xml", data: buf(styles) },
    { name: "word/_rels/document.xml.rels", data: buf(RELS("styles.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles")) },
  ]);
}

export function buildDocXlsx(ir: DocIR): { data: Buffer; warnings: string[] } {
  const tables = ir.blocks.filter((b): b is Extract<DocBlock, { type: "table" }> => b.type === "table");
  const warnings: string[] = [];
  const sheets = tables.length
    ? tables.map((t, i) => {
        /* loopcont40: formula referencing row 1 while a header row is
           written almost always means the model counted data from A1
           — warn loudly so it can redo with header:false or shifted
           refs instead of shipping a silently wrong sum. */
        if (t.header !== false) {
          for (const row of t.rows) for (const cell of row) {
            if (typeof cell === "string" && /^=/.test(cell)
              && /\$?[A-Z]{1,3}\$?1(?![0-9])/.test(cell.replace(/"[^"]*"|'[^']*'/g, "").toUpperCase()))
              warnings.push(`xlsx-formula-header-row: formula "${cell}" references row 1, which holds the column headers (data starts at row 2). If you meant the first data row, set header:false on the table block or shift the references down one row, then recreate the file.`);
          }
        }
        return {
        name: t.name ?? `Sheet${i + 1}`,
        ...(t.header === false ? { header: false } : {}),
        table: {
          columns: t.columns.map((name) => ({ name, type: "string" as const })),
          rows: t.rows.map((r) => Object.fromEntries(t.columns.map((c, ci) => {
            const v = r[ci];
            return [c, typeof v === "number" || typeof v === "boolean" || v === null ? v : String(v ?? "")];
          }))),
        } as DataTable,
        };
      })
    : (warnings.push("xlsx-no-table: no table block; exported the block list as one sheet."),
      [{
        name: "Document",
        table: {
          columns: [{ name: "Block", type: "string" as const }, { name: "Text", type: "string" as const }],
          rows: ir.blocks.map((b) => ({
            Block: b.type,
            Text: b.type === "list" ? b.items.join("; ")
              : b.type === "slide" ? [b.title, ...(b.bullets ?? []), ...(b.text ? [b.text] : [])].join("; ")
              : b.type === "table" ? b.columns.join(", ") : b.text,
          })),
        } as DataTable,
      }]);
  /* loop90: with a table present, every non-table block used to
     vanish from the xlsx with no warning. Preserve them on a
     leading Document sheet and say so. */
  if (tables.length) {
    const others = ir.blocks.filter((b) => b.type !== "table");
    if (others.length) {
      warnings.push(`xlsx-extra-sheet: ${others.length} non-table block(s) preserved on a "Document" sheet (xlsx sheets hold tables; use docx/pdf for flowing text).`);
      sheets.unshift({
        name: "Document",
        table: {
          columns: [{ name: "Block", type: "string" as const }, { name: "Text", type: "string" as const }],
          rows: others.map((b) => ({
            Block: b.type,
            Text: b.type === "list" ? b.items.join("; ")
              : b.type === "slide" ? [b.title, ...(b.bullets ?? []), ...(b.text ? [b.text] : [])].join("; ")
              : b.text,
          })),
        } as DataTable,
      });
    }
  }
  return { data: buildXlsx(sheets), warnings };
}

export function buildDocPptx(ir: DocIR): { data: Buffer; warnings: string[] } {
  const slides = ir.blocks.filter((b): b is Extract<DocBlock, { type: "slide" }> => b.type === "slide");
  const warnings: string[] = [];
  /* loop90: with a slide present, every non-slide block used to
     vanish from the deck with no warning. Consecutive non-slide
     blocks now group into a preserved slide, in document order. */
  const deck: Extract<DocBlock, { type: "slide" }>[] = [];
  let pending90: string[] = [];
  let grouped90 = 0;
  const flush90 = (): void => {
    if (pending90.length) deck.push({ type: "slide", title: ir.title, bullets: pending90 });
    pending90 = [];
  };
  for (const b of ir.blocks) {
    if (b.type === "slide") { flush90(); deck.push(b); continue; }
    grouped90++;
    pending90.push(...(b.type === "list" ? b.items
      : b.type === "table" ? [...(b.header === false ? [] : [b.columns.join(", ")]),
          ...b.rows.map((r) => r.map((v) => String(v ?? "")).join(", "))]
      : [b.text]).filter(Boolean));
  }
  flush90();
  if (!slides.length)
    warnings.push("pptx-no-slides: no slide blocks; generated a single title slide from the document.");
  else if (grouped90)
    warnings.push(`pptx-extra-slide: ${grouped90} non-slide block(s) preserved as extra slide(s) titled "${ir.title}" (use slide blocks to control the deck).`);
  const box = (id: number, y: number, h: number, text: string, sz: number, bold: boolean): string =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="t${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="${y}"/><a:ext cx="11277600" cy="${h}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${text.split("\n").map((line) => `<a:p><a:r><a:rPr lang="en" sz="${sz}"${bold ? ' b="1"' : ""}/><a:t>${esc(line)}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
  const slideXml = (s: Extract<DocBlock, { type: "slide" }>): string =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${box(2, 365760, 914400, s.title, 3200, true)}${box(3, 1463040, 4572000, [...(s.bullets ?? []).map((b) => `• ${b}`), ...(s.text ? [s.text] : [])].join("\n"), 1800, false)}</p:spTree></p:cSld></p:sld>`;
  const pres = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${deck.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`;
  const presRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${deck.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("")}</Relationships>`;
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;
  const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`;
  const accents = [1, 2, 3, 4, 5, 6].map((n) => `<a:accent${n}><a:srgbClr val="404040"/></a:accent${n}>`).join("");
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="BotWork"><a:themeElements><a:clrScheme name="BotWork"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F1F1F"/></a:dk2><a:lt2><a:srgbClr val="F2F2F2"/></a:lt2>${accents}<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="BotWork"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="BotWork"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const ct = CT("/ppt/presentation.xml", "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    deck.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join(""));
  return {
    warnings,
    data: buildZipFromBuffers([
      { name: "[Content_Types].xml", data: buf(ct) },
      { name: "_rels/.rels", data: buf(RELS("ppt/presentation.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument")) },
      { name: "ppt/presentation.xml", data: buf(pres) },
      { name: "ppt/_rels/presentation.xml.rels", data: buf(presRels) },
      { name: "ppt/slideMasters/slideMaster1.xml", data: buf(master) },
      { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: buf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`) },
      { name: "ppt/slideLayouts/slideLayout1.xml", data: buf(layout) },
      { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: buf(RELS("../slideMasters/slideMaster1.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster")) },
      { name: "ppt/theme/theme1.xml", data: buf(theme) },
      ...deck.map((s, i) => ({ name: `ppt/slides/slide${i + 1}.xml`, data: buf(slideXml(s)) })),
      ...deck.map((_, i) => ({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: buf(RELS("../slideLayouts/slideLayout1.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout")) })),
    ]),
  };
}

/** IR -> 打印 HTML（韩国 Chrome print-to-PDF 用，真字体真排版）。 */
export function docIRToHtml(ir: DocIR): string {
  const parts = [`<h1>${esc(ir.title)}</h1>`];
  for (const b of ir.blocks) {
    if (b.type === "heading") parts.push(`<h${Math.min(3, Math.max(1, b.level ?? 2))}>${esc(b.text)}</h${Math.min(3, Math.max(1, b.level ?? 2))}>`);
    else if (b.type === "paragraph") parts.push(`<p>${esc(b.text).replace(/\n/g, "<br>")}</p>`);
    else if (b.type === "list") parts.push(`<ul>${b.items.map((i) => `<li>${esc(i).replace(/\n/g, "<br>")}</li>`).join("")}</ul>`);
    else if (b.type === "slide") {
      parts.push(`<h2>${esc(b.title)}</h2>`);
      if (b.bullets?.length) parts.push(`<ul>${b.bullets.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`);
      if (b.text) parts.push(`<p>${esc(b.text).replace(/\n/g, "<br>")}</p>`);
    } else if (b.type === "table") {
      parts.push(`<table>${b.header === false ? "" : `<thead><tr>${b.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>`}<tbody>${
        b.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    }
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(ir.title)}</title><style>
body{font-family:"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;color:#111;line-height:1.6;margin:48px;font-size:14px}
h1{font-size:24px}h2{font-size:19px}h3{font-size:16px}
table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #999;padding:6px 8px;text-align:left}
th{background:#f0f0f0}ul{margin:8px 0;padding-left:22px}td,th{overflow-wrap:anywhere;vertical-align:top}
@page{margin:18mm}</style></head><body>${parts.join("\n")}</body></html>`;
}

export interface CreateDocumentDeps {
  guard: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  /** 韩国远程 Chrome 打印；缺席/失败时 PDF 诚实降级 docx。 */
  pdfPrinter?: (html: string) => Promise<Buffer>;
}

const FORMATS = ["docx", "xlsx", "pptx", "pdf"] as const;

export function registerCreateDocumentTool(registry: ToolRegistry, deps: CreateDocumentDeps): void {
  const executor: ToolExecutor = async (args, ctx) => {
    /* loop90: {document:{…}} wrapper, blocks as a JSON string, format
       aliases (.docx/word/excel/powerpoint) and null optionals are
       shapes models actually send; unknown arguments used to be
       silently ignored (an author/footer the model believed was in
       the document simply was not). */
    if (args === null || typeof args !== "object" || Array.isArray(args))
      throw new ToolError("bad-args", "create_document needs an object {title, format, blocks}");
    const badArgs = Object.keys(args).filter((k) =>
      !["title", "format", "blocks", "out", "document"].includes(k));
    if (badArgs.length)
      throw new ToolError("bad-args", `unknown create_document field(s) ${badArgs.join(", ")} (allowed: title, format, blocks, out)`);
    let a: Record<string, unknown> = args;
    if (args.document !== undefined && args.document !== null) {
      if (typeof args.document !== "object" || Array.isArray(args.document))
        throw new ToolError("bad-args", "document must be an object {title, format, blocks, out}");
      const inner = args.document as Record<string, unknown>;
      const badInner = Object.keys(inner).filter((k) =>
        !["title", "format", "blocks", "out"].includes(k));
      if (badInner.length)
        throw new ToolError("bad-args", `unknown document field(s) ${badInner.join(", ")} (allowed: title, format, blocks, out)`);
      for (const k of ["title", "format", "blocks", "out"])
        if (args[k] !== undefined && inner[k] !== undefined
          && JSON.stringify(args[k]) !== JSON.stringify(inner[k]))
          throw new ToolError("bad-args", `conflicting ${k} at top level and inside document; give one`);
      a = { ...inner, ...Object.fromEntries(
        Object.entries(args).filter(([k, v]) => k !== "document" && v !== undefined)) };
    }
    const warnings: string[] = [];
    const rawFormat = String(a.format ?? "").trim().toLowerCase().replace(/^\./, "");
    const FORMAT_ALIAS90: Record<string, string> = {
      word: "docx", excel: "xlsx", spreadsheet: "xlsx",
      powerpoint: "pptx", slides: "pptx", presentation: "pptx",
    };
    const format = FORMAT_ALIAS90[rawFormat] ?? rawFormat;
    if (!(FORMATS as readonly string[]).includes(format))
      throw new ToolError("bad-args", `format must be one of ${FORMATS.join("/")}`);
    if (format !== rawFormat)
      warnings.push(`format-alias: "${rawFormat}" delivered as ${format}.`);
    let rawBlocks: unknown = a.blocks;
    if (typeof rawBlocks === "string") {
      try { rawBlocks = JSON.parse(rawBlocks); }
      catch { throw new ToolError("bad-args", "blocks string is not valid JSON; give blocks as an array"); }
    }
    const ir = validateDocIR({ title: a.title, blocks: rawBlocks });
    const guard = deps.guardFor?.(ctx) ?? deps.guard;
    let data: Buffer;
    let outFormat = format;
    if (format === "docx") data = buildDocDocx(ir);
    else if (format === "xlsx") { const r = buildDocXlsx(ir); data = r.data; warnings.push(...r.warnings); }
    else if (format === "pptx") { const r = buildDocPptx(ir); data = r.data; warnings.push(...r.warnings); }
    else {
      let pdf: Buffer | undefined;
      let pdfError = "";
      if (deps.pdfPrinter) {
        try { pdf = await deps.pdfPrinter(docIRToHtml(ir)); }
        catch (error) { pdfError = error instanceof Error ? error.message : String(error); }
      }
      if (pdf && pdf.subarray(0, 4).toString("latin1") === "%PDF") data = pdf;
      else {
        // 诚实降级：不发坏 PDF，给 docx 并明说 PDF 暂不可用。
        outFormat = "docx";
        data = buildDocDocx(ir);
        warnings.push(`pdf-unavailable: PDF rendering is temporarily unavailable${pdfError ? ` (${pdfError.slice(0, 120)})` : ""}; delivered the same document as .docx instead. Tell the user plainly.`);
      }
    }
    if (data.length > 64 * 1024 * 1024)
      throw new ToolError("output-too-large", `document would be ${data.length} bytes (limit 64MiB); split it or reduce table rows`);
    /* loop90 filename safety: code-point slice (no split emoji),
       control/invisible stripped, trailing dots trimmed, Windows
       reserved names (CON.docx is unopenable on Windows) suffixed. */
    let safe = [...ir.title.replace(/[\\/:*?"<>|]/g, " ")
      .replace(/[\u0000-\u001f\u007f\u200b\u2060\ufeff]/g, "")]
      .slice(0, 80).join("").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "") || "document";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe)) safe = `${safe} document`;
    if (a.out !== undefined && a.out !== null && typeof a.out !== "string")
      throw new ToolError("bad-args", "out must be a string path");
    if (typeof a.out === "string"
      && (/[\u0000-\u001f\u007f]/.test(a.out) || BIDI90.test(a.out)))
      throw new ToolError("bad-args", "out must not contain control or bidi-override characters");
    if (typeof a.out === "string" && scanDocSecrets(a.out).length)
      throw new ToolError("secret-detected", "refusing to export: the out path contains a credential-like string.");
    const requestedRaw = typeof a.out === "string" && a.out.trim() ? a.out.trim() : `${safe}.${outFormat}`;
    const requested = /^\.[a-z0-9]+$/i.test(requestedRaw) ? `${safe}.${outFormat}`
      : requestedRaw.replace(/[. ]+$/, "");
    const reqExt = requested.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    if (reqExt && reqExt !== outFormat)
      warnings.push(`out-extension: requested ".${reqExt}" but the file is ${outFormat}; delivered with a .${outFormat} name.`);
    const outName = requested.toLowerCase().endsWith(`.${outFormat}`) ? requested : `${requested.replace(/\.[a-z0-9]+$/i, "")}.${outFormat}`;
    let abs: string;
    try { abs = guard.resolveWrite(outName); }
    catch { throw new ToolError("outside-workspace", `output path escapes the workspace: ${outName}`); }
    /* Overwrite policy is Liam's call (registered); until then the
       receipt at least says an existing file was replaced. */
    if (existsSync(abs))
      warnings.push(`overwritten-existing: ${outName} already existed and was replaced.`);
    mkdirSync(dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, data);
    renameSync(tmp, abs);
    const rel = guard.relative(abs);
    return {
      text: `Created ${rel} (${outFormat}, ${data.length} bytes) from "${ir.title}" (${ir.blocks.length} blocks). It is in the conversation file card and the file library for preview/download.` +
        (warnings.length ? `\nWarnings: ${warnings.join(" ")}` : ""),
      details: { path: rel, format: outFormat, requestedFormat: format, bytes: data.length, warnings, title: ir.title, blocks: ir.blocks.length },
      clientDetails: { v: 1, kind: "rich-card", title: ir.title, blocks: [{ t: "file", ref: { file: rel } }] },
      clientSummary: `已生成 ${rel}`,
    };
  };
  registry.register({
    name: "create_document",
    description:
      "Create a real document file (docx/xlsx/pptx/pdf) from structured content and deliver it in the conversation (file card + file library preview/download). Blocks: heading {text,level}, paragraph {text}, list {items}, table {columns,rows,name?} (xlsx sheets / docx tables), slide {title,bullets} (pptx). Use table blocks for spreadsheets and slide blocks for decks. In xlsx table cells, a string like '=SUM(B2:B9)' (whitelisted SUM/AVERAGE/COUNT/MAX/MIN/IF/ROUND/ABS or plain cell arithmetic) becomes a real formula cell with a cached value; other =-strings stay text. COORDINATES: by default columns are written as the header in row 1 and data starts at row 2, so formulas must reference row 2 onwards; if the user wants data starting at A1 with no header row, set header:false on the table block (columns then only define width) and reference A1 onwards. Limits: 500 blocks, table 5000 rows x 50 cols, 100 slides — over-limit is refused, never silently truncated. Credential-like strings are refused (documents must never carry keys). PDF is rendered by a real browser; if that is temporarily unavailable you get the same document as docx with an explicit warning — relay that honestly. Table rows may be objects keyed by column name (columns then optional), list items/bullets may be one string of lines, and text/content aliases are accepted; unknown fields are refused by name. Non-table blocks in an xlsx and non-slide blocks in a pptx are preserved (extra sheet/slide) with a warning, never silently dropped; replacing an existing output file is also warned.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1 },
        format: { type: "string", enum: [...FORMATS] },
        out: { type: "string", description: "Optional workspace-relative output path." },
        blocks: {
          type: "array", minItems: 1, maxItems: DOC_LIMITS.blocks,
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["heading", "paragraph", "text", "h1", "h2", "h3", "list", "table", "slide"] },
              text: { type: "string" }, content: { type: "string" }, level: { type: "number" },
              items: { description: "list items: array of strings or one string of lines" },
              name: { type: "string" },
              header: { type: "boolean", description: "xlsx: false = no header row, data starts at A1" },
              columns: { type: "array", description: "column names (optional when rows are objects keyed by column)" },
              rows: { type: "array", description: "rows as arrays, or objects keyed by column name" },
              data: { type: "array", description: "alias of rows" },
              title: { type: "string" },
              bullets: { description: "slide bullets: array of strings or one string of lines" },
            },
            required: ["type"],
          },
        },
      },
      required: ["title", "format", "blocks"],
    },
    source: "builtin",
    riskClass: "write",
  }, executor);
}
