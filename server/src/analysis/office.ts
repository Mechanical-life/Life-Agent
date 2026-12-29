// 数据分析引擎·直出层（身体 B6-②）：XLSX / DOCX / PPTX 最小合法
// 写出器。零依赖：zip 走 tools/zip.ts 的 buildZipFromBuffers，XML
// 全部手写最小骨架（Office Open XML 必需部件齐全，样式从简）。
// 兼容边界（如实）：图表以 SVG 经 svgBlip 扩展嵌入 DOCX/PPTX——
// 现代 Office（2019+）/WPS/新版 LibreOffice 显示 SVG 本体；不支
// 持 svgBlip 的旧渲染器显示 1x1 透明 PNG 兜底（图不可见但文件
// 合法、数据表俱全）。XLSX 不写原生 chart XML（易写坏且各家渲
// 染不一），图面走 SVG/DOCX/PPTX，表格文件含数据与汇总两表。

import { buildZipFromBuffers } from "../tools/zip.js";
import { cellText, type TableProfile } from "./stats.js";
import { AnalysisError, type DataTable } from "./table.js";
import { escXml as esc } from "./xml-escape.js"; /* D132 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { mathTrunc } from "../runtime/math-trunc.js"; /* D211 */
import { arrayFrom } from "../runtime/array-from.js"; /* D225 */
import { stringFromCharCode } from "../runtime/string-from-char-code.js"; /* D238 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */
import { charCodeAt } from "../runtime/char-code-at.js"; /* D273 */

/* loop86-cap hardening (REPORT86-cap, zero-cost): esc now strips
   XML-illegal control chars / lone surrogates like chart.ts and
   create-document.ts already did — one \u0000 cell used to make
   the whole xlsx/docx/pptx unparseable; sheet names dedupe
   case-insensitively (Excel forbids Data+data), "History" and
   edge apostrophes are renamed, 31-char slicing is code-point
   safe; inlineStr keeps edge spaces; over-long cells refuse
   instead of shipping a file Excel must repair; docx/pptx cell
   newlines become real breaks instead of vanishing. */
function colLetter(index: number): string {
  let out = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = stringFromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** 1x1 透明 PNG（svgBlip 的旧渲染器兜底图）。 */
const FALLBACK_PNG = bufferFrom(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/* ---------------- XLSX ---------------- */

/* loopcont39: formula cells, whitelist only. A string cell starting
   with "=" becomes a real <f> node ONLY for safe aggregate functions /
   plain cell arithmetic; anything else stays inlineStr text (formula
   injection stays impossible). */
export function safeFormula39(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("=") || value.length > 200) return null;
  const body = value.slice(1).trim();
  if (!/^[A-Za-z0-9_$:,.()+\-*/<>= ]+$/.test(body)) return null;
  if (/^(SUM|AVERAGE|COUNT|COUNTA|MAX|MIN|ROUND|ABS|IF)\(/i.test(body)) return body;
  if (/^[A-Z]{1,3}\d+(\s*[-+*/]\s*([A-Z]{1,3}\d+|\d+(\.\d+)?))+$/.test(body)) return body;
  return null;
}


/* loopcont40: deterministic evaluator for whitelisted formulas.
   Used to (a) write the cached <v> next to <f> so previews and
   analyze_data read a value, and (b) compute formula cells that
   arrive without a cache. Structure only — unknown functions or
   non-numeric refs return null, never a guessed number. */
export function evalFormula40(
  formula: string,
  getCell: (ref: string) => number | null,
): number | null {
  const src = formula.replace(/^=/, "").trim().toUpperCase();
  if (!src || src.length > 200) return null;
  let pos = 0;
  const peek = () => src[pos] ?? "";
  const skipWs = () => { while (peek() === " ") pos++; };
  function parseExpr(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== "+" && op !== "-") return left;
      pos++;
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
  }
  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== "*" && op !== "/") return left;
      pos++;
      const right = parseFactor();
      if (right === null || (op === "/" && right === 0)) return null;
      left = op === "*" ? left * right : left / right;
    }
  }
  function rangeValues(a: string, b: string): number[] | null {
    const ma = /^([A-Z]{1,3})(\d+)$/.exec(a);
    const mb = /^([A-Z]{1,3})(\d+)$/.exec(b);
    if (!ma || !mb) return null;
    const colOf = (letters: string) => {
      let c = 0;
      for (const ch of letters) c = c * 26 + (charCodeAt(ch, 0) - 64);
      return c;
    };
    const c1 = colOf(ma[1]!), c2 = colOf(mb[1]!);
    const r1 = Number(ma[2]), r2 = Number(mb[2]);
    if (mathAbs(c2 - c1) > 50 || mathAbs(r2 - r1) > 5000) return null;
    const out: number[] = [];
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
        const v = getCell(`${colLetter(c - 1)}${r}`);
        if (v !== null && Number.isFinite(v)) out.push(v);
      }
    }
    return out;
  }
  function parseFactor(): number | null {
    skipWs();
    if (peek() === "-") { pos++; const v = parseFactor(); return v === null ? null : -v; }
    if (peek() === "+") { pos++; return parseFactor(); }
    if (peek() === "(") {
      pos++;
      const v = parseExpr();
      skipWs();
      if (peek() !== ")") return null;
      pos++;
      return v;
    }
    const rest = src.slice(pos);
    const fn = /^(SUM|AVERAGE|COUNT|COUNTA|MAX|MIN|ROUND|ABS|IF)\(/.exec(rest);
    if (fn) {
      pos += fn[0].length;
      const name = fn[1]!;
      if (name === "ABS" || name === "ROUND") {
        const v = parseExpr();
        if (v === null) return null;
        let digits = 0;
        skipWs();
        if (peek() === ",") { pos++; const d = parseExpr(); if (d === null) return null; digits = mathTrunc(d); skipWs(); }
        if (peek() !== ")") return null;
        pos++;
        if (name === "ABS") return mathAbs(v);
        const f = 10 ** digits;
        return Math.round(v * f) / f;
      }
      if (name === "IF") {
        const left = parseExpr();
        if (left === null) return null;
        skipWs();
        const cmp = /^(>=|<=|<>|>|<|=)/.exec(src.slice(pos));
        if (!cmp) return null;
        pos += cmp[0].length;
        const right = parseExpr();
        if (right === null) return null;
        skipWs();
        if (peek() !== ",") return null;
        pos++;
        const whenTrue = parseExpr();
        if (whenTrue === null) return null;
        skipWs();
        let whenFalse = 0;
        if (peek() === ",") { pos++; const f = parseExpr(); if (f === null) return null; whenFalse = f; skipWs(); }
        if (peek() !== ")") return null;
        pos++;
        const ok = cmp[0] === ">" ? left > right : cmp[0] === "<" ? left < right
          : cmp[0] === ">=" ? left >= right : cmp[0] === "<=" ? left <= right
          : cmp[0] === "<>" ? left !== right : left === right;
        return ok ? whenTrue : whenFalse;
      }
      const values: number[] = [];
      for (;;) {
        skipWs();
        const range = /^([A-Z]{1,3}\d+):([A-Z]{1,3}\d+)/.exec(src.slice(pos));
        if (range) {
          pos += range[0].length;
          const vals = rangeValues(range[1]!, range[2]!);
          if (!vals) return null;
          values.push(...vals);
        } else {
          const v = parseExpr();
          if (v === null) return null;
          values.push(v);
        }
        skipWs();
        if (peek() === ",") { pos++; continue; }
        break;
      }
      if (peek() !== ")") return null;
      pos++;
      if (name === "COUNT" || name === "COUNTA") return values.length;
      if (!values.length) return name === "SUM" ? 0 : null;
      if (name === "SUM") return values.reduce((a, b) => a + b, 0);
      if (name === "AVERAGE") return values.reduce((a, b) => a + b, 0) / values.length;
      if (name === "MAX") return Math.max(...values);
      if (name === "MIN") return Math.min(...values);
      return null;
    }
    const numM = /^\d+(\.\d+)?/.exec(rest);
    if (numM) { pos += numM[0].length; return Number(numM[0]); }
    const refM = /^[A-Z]{1,3}\d+/.exec(rest);
    if (refM) {
      pos += refM[0].length;
      const v = getCell(refM[0]);
      return v !== null && Number.isFinite(v) ? v : null;
    }
    return null;
  }
  const result = parseExpr();
  skipWs();
  if (result === null || pos !== src.length || !Number.isFinite(result)) return null;
  return result;
}

/* loop86: Excel caps a cell at 32767 chars — beyond that the file
   opens with a repair prompt. Refuse loudly instead. Edge spaces
   need xml:space="preserve" or readers trim them away. */
function inlineStr86(value: string): string {
  if (value.length > 32767) {
    throw new AnalysisError("cell-too-long", `a cell holds ${value.length} chars, over the Excel limit of 32767; shorten or split that cell before exporting xlsx`);
  }
  const preserve = /^\s|\s$/.test(value) ? ' xml:space="preserve"' : "";
  return `<is><t${preserve}>${esc(value)}</t></is>`;
}

function sheetXml(table: DataTable, header = true): string {
  const rows: string[] = [];
  const firstDataRow = header ? 2 : 1; /* loopcont40 header:false = data starts at A1 */
  if (header) {
    const headerCells = table.columns
      .map((col, i) => `<c r="${colLetter(i)}1" t="inlineStr">${inlineStr86(col.name)}</c>`)
      .join("");
    rows.push(`<row r="1">${headerCells}</row>`);
  }
  /* loopcont40: numeric grid for formula cached values. */
  const grid = new Map<string, number>();
  table.rows.forEach((row, r) => {
    table.columns.forEach((col, i) => {
      const v = row[col.name];
      if (typeof v === "number" && Number.isFinite(v))
        grid.set(`${colLetter(i)}${r + firstDataRow}`, v);
    });
  });
  const numericOf = (ref: string, depth: number): number | null => {
    const hit = grid.get(ref.toUpperCase());
    if (hit !== undefined) return hit;
    if (depth > 8) return null;
    const m = /^([A-Z]{1,3})(\d+)$/.exec(ref.toUpperCase());
    if (!m) return null;
    let col = 0;
    for (const ch of m[1]!) col = col * 26 + (charCodeAt(ch, 0) - 64);
    const rowIdx = Number(m[2]) - firstDataRow;
    const colDef = table.columns[col - 1];
    if (!colDef || rowIdx < 0 || rowIdx >= table.rows.length) return null;
    const raw = table.rows[rowIdx]![colDef.name];
    const f = safeFormula39(raw);
    return f ? evalFormula40(f, (r2) => numericOf(r2, depth + 1)) : null;
  };
  table.rows.forEach((row, r) => {
    const cells = table.columns
      .map((col, i) => {
        const value = row[col.name] ?? null;
        const ref = `${colLetter(i)}${r + firstDataRow}`;
        if (value === null) return "";
        if (typeof value === "number") return `<c r="${ref}"><v>${value}</v></c>`;
        if (typeof value === "boolean") return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
        const formula39 = safeFormula39(value);
        if (formula39) {
          const cached = evalFormula40(formula39, (r2) => numericOf(r2, 0));
          return cached !== null
            ? `<c r="${ref}"><f>${esc(formula39)}</f><v>${cached}</v></c>`
            : `<c r="${ref}"><f>${esc(formula39)}</f></c>`;
        }
        return `<c r="${ref}" t="inlineStr">${inlineStr86(value)}</c>`;
      })
      .join("");
    rows.push(`<row r="${r + firstDataRow}">${cells}</row>`);
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join("")}</sheetData></worksheet>`;
}

function sheetName(raw: string, index: number): string {
  /* loop86: Excel also forbids leading/trailing apostrophes and
     the reserved name "History"; slice by code point so an emoji
     at the 31-char edge is not split into a lone surrogate. */
  const cleaned = raw.replace(/[[\]:*?/\\]/g, " ").trim().replace(/^'+|'+$/g, "").trim();
  const name = [...cleaned].slice(0, 31).join("").trim();
  if (!name) return `Sheet${index + 1}`;
  return /^history$/i.test(name) ? "History (sheet)" : name;
}

export function buildXlsx(sheets: { name: string; table: DataTable; header?: boolean }[]): Buffer {
  // 清洗后撞名去重（"a/b" 与 "a b" 都清洗成 "a b" 时 Excel 会弹
  // 修复框，Fable B6 复核 P1）：追加序号、仍守 31 字上限。
  /* loop86: Excel sheet names are case-insensitive — "Data" and
     "data" in one workbook is a repair prompt, so dedupe folded. */
  const usedNames = new Set<string>();
  const names = sheets.map((sheet, i) => {
    let name = sheetName(sheet.name, i);
    if (usedNames.has(name.toLowerCase())) {
      let n = 2;
      let candidate = `${[...name].slice(0, 27).join("")} (${n})`;
      while (usedNames.has(candidate.toLowerCase())) {
        n++;
        candidate = `${[...name].slice(0, 27).join("")} (${n})`;
      }
      name = candidate;
    }
    usedNames.add(name.toLowerCase());
    return name;
  });
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((name, i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`;
  return buildZipFromBuffers([
    { name: "[Content_Types].xml", data: bufferFrom(contentTypes, "utf8") },
    { name: "_rels/.rels", data: bufferFrom(rels, "utf8") },
    { name: "xl/workbook.xml", data: bufferFrom(workbook, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: bufferFrom(workbookRels, "utf8") },
    { name: "xl/styles.xml", data: bufferFrom(styles, "utf8") },
    ...sheets.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: bufferFrom(sheetXml(sheet.table, sheet.header !== false), "utf8"),
    })),
  ]);
}

/* ---------------- 共享：表格 → 词/幻灯片 XML ---------------- */

export const DOC_TABLE_ROW_CAP = 100;

function profileLines(profile: TableProfile): string[] {
  const lines = [`Rows: ${profile.rows}`];
  for (const column of profile.columns) {
    let line = `${collapseWhitespace(column.name) /* D192 */} (${column.type}): ${column.count} values, ${column.nulls} empty, ${column.unique} unique`;
    if (column.mean !== undefined) {
      line += `, min ${cellText(column.min ?? null)}, max ${cellText(column.max ?? null)}, mean ${cellText(column.mean)}`;
    }
    lines.push(line);
  }
  return lines;
}

/* ---------------- DOCX ---------------- */

/* loop86: a raw \n inside <w:t>/<a:t> is collapsed by readers —
   multi-line cell text silently lost its line breaks. */
function docxRuns86(text: string, alwaysPreserve = false): string {
  return text.split("\n").map((line) => {
    const preserve = alwaysPreserve || /^\s|\s$/.test(line) ? ' xml:space="preserve"' : "";
    return `<w:t${preserve}>${esc(line)}</w:t>`;
  }).join("<w:br/>");
}

function docxTable(table: DataTable): string {
  const rows = table.rows.slice(0, DOC_TABLE_ROW_CAP);
  const headerCells = table.columns
    .map(
      (col) =>
        `<w:tc><w:tcPr><w:shd w:fill="D9E2F3"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr>${docxRuns86(col.name)}</w:r></w:p></w:tc>`,
    )
    .join("");
  const bodyRows = rows
    .map(
      (row) =>
        `<w:tr>${table.columns.map((col) => `<w:tc><w:p><w:r>${docxRuns86(cellText(row[col.name] ?? null))}</w:r></w:p></w:tc>`).join("")}</w:tr>`,
    )
    .join("");
  const grid = table.columns.map(() => `<w:gridCol w:w="1800"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/><w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/></w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid><w:tr>${headerCells}</w:tr>${bodyRows}</w:tbl>`;
}

function docxParagraph(text: string, style?: string): string {
  return `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r>${docxRuns86(text, true)}</w:r></w:p>`;
}

function docxChartDrawing(): string {
  const cx = 6_600_000;
  const cy = 4_030_000;
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="chart.svg"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="chart.svg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdSvg"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

export interface DocxReport {
  title: string;
  profile: TableProfile;
  table: DataTable;
  chartSvg?: string;
  /** 表格行数被 DOC_TABLE_ROW_CAP 截断时为原行数。 */
  truncatedRows?: number;
}

export function buildDocx(report: DocxReport): Buffer {
  const hasChart = typeof report.chartSvg === "string";
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${hasChart ? `<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/fallback.png"/><Relationship Id="rIdSvg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart.svg"/>` : ""}</Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="21"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style></w:styles>`;
  const body: string[] = [
    docxParagraph(report.title, "Heading1"),
    docxParagraph("Summary", "Heading2"),
    ...profileLines(report.profile).map((line) => docxParagraph(line)),
  ];
  if (hasChart) {
    body.push(docxParagraph("Chart", "Heading2"), docxChartDrawing());
  }
  body.push(docxParagraph("Data", "Heading2"), docxTable(report.table));
  if (report.truncatedRows !== undefined) {
    body.push(docxParagraph(`(Table truncated: showing first ${DOC_TABLE_ROW_CAP} of ${report.truncatedRows} rows. Full data is in the source/CSV export.)`));
  }
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const parts: { name: string; data: Buffer }[] = [
    { name: "[Content_Types].xml", data: bufferFrom(contentTypes, "utf8") },
    { name: "_rels/.rels", data: bufferFrom(rels, "utf8") },
    { name: "word/document.xml", data: bufferFrom(document, "utf8") },
    { name: "word/styles.xml", data: bufferFrom(styles, "utf8") },
    { name: "word/_rels/document.xml.rels", data: bufferFrom(docRels, "utf8") },
  ];
  if (hasChart) {
    parts.push(
      { name: "word/media/chart.svg", data: bufferFrom(report.chartSvg as string, "utf8") },
      { name: "word/media/fallback.png", data: FALLBACK_PNG },
    );
  }
  return buildZipFromBuffers(parts);
}

/* ---------------- PPTX ---------------- */

const SLIDE_W = 12_192_000;
const SLIDE_H = 6_858_000;

function pptxTextBox(id: number, name: string, x: number, y: number, w: number, h: number, text: string, size: number, bold: boolean): string {
  const paras = text.split("\n").map((line) => `<a:p><a:r><a:rPr lang="en-US" sz="${size}"${bold ? ' b="1"' : ""}/><a:t>${esc(line)}</a:t></a:r></a:p>`).join("");
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
}

/* loop86: same newline rule inside pptx table cells. */
function pptxCellParas86(text: string, bold: boolean): string {
  return text.split("\n").map((line) => `<a:p><a:r><a:rPr lang="en-US" sz="1200"${bold ? ' b="1"' : ""}/><a:t>${esc(line)}</a:t></a:r></a:p>`).join("");
}

function pptxSlideXml(shapes: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

export const PPTX_TABLE_ROW_CAP = 20;

function pptxTableShape(table: DataTable): string {
  const rows = table.rows.slice(0, PPTX_TABLE_ROW_CAP);
  const colCount = Math.max(1, table.columns.length);
  const totalW = SLIDE_W - 914_400;
  const colW = Math.floor(totalW / colCount);
  const grid = table.columns.map(() => `<a:gridCol w="${colW}"/>`).join("");
  const headerRow = `<a:tr h="370000">${table.columns.map((col) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${pptxCellParas86(col.name, true)}</a:txBody><a:tcPr><a:ln><a:solidFill><a:srgbClr val="999999"/></a:solidFill></a:ln><a:solidFill><a:srgbClr val="D9E2F3"/></a:solidFill></a:tcPr></a:tc>`).join("")}</a:tr>`;
  const bodyRows = rows
    .map(
      (row) =>
        `<a:tr h="320000">${table.columns.map((col) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${pptxCellParas86(cellText(row[col.name] ?? null), false)}</a:txBody><a:tcPr><a:ln><a:solidFill><a:srgbClr val="999999"/></a:solidFill></a:ln></a:tcPr></a:tc>`).join("")}</a:tr>`,
    )
    .join("");
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="10" name="Data table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="457200" y="1371600"/><a:ext cx="${totalW}" cy="4800000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid>${grid}</a:tblGrid>${headerRow}${bodyRows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function pptxPictureShape(): string {
  const cx = SLIDE_W - 1_828_800;
  const cy = 4_500_000;
  return `<p:pic><p:nvPicPr><p:cNvPr id="10" name="chart.svg"><a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{00000000-0000-0000-0000-000000000001}"/></a:ext></a:extLst></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdSvg"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="914400" y="1371600"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

export interface PptxReport {
  title: string;
  profile: TableProfile;
  table: DataTable;
  chartSvg?: string;
  chartTitle?: string;
}

export function buildPptx(report: PptxReport): Buffer {
  const hasChart = typeof report.chartSvg === "string";
  const slideCount = hasChart ? 3 : 2;
  const slideIds = arrayFrom({ length: slideCount }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
  const presentation = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideIds}</p:sldIdLst><p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}" type="wide"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${arrayFrom({ length: slideCount }, (_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("")}<Relationship Id="rId${slideCount + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>`;
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
  const masterRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`;
  const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const layoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`;
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="BotWork"><a:themeElements><a:clrScheme name="BotWork"><a:dk1><a:srgbClr val="1F1F1F"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="333333"/></a:dk2><a:lt2><a:srgbClr val="F2F2F2"/></a:lt2><a:accent1><a:srgbClr val="2456B8"/></a:accent1><a:accent2><a:srgbClr val="4C7DD9"/></a:accent2><a:accent3><a:srgbClr val="2E7D5B"/></a:accent3><a:accent4><a:srgbClr val="C77414"/></a:accent4><a:accent5><a:srgbClr val="8A4FB5"/></a:accent5><a:accent6><a:srgbClr val="B83A5E"/></a:accent6><a:hlink><a:srgbClr val="2456B8"/></a:hlink><a:folHlink><a:srgbClr val="8A4FB5"/></a:folHlink></a:clrScheme><a:fontScheme name="BotWork"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="BotWork"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const slideRels = (withMedia: boolean) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${withMedia ? `<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/fallback.png"/><Relationship Id="rIdSvg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart.svg"/>` : ""}</Relationships>`;
  /* loop86: code-point-safe 600-char cap with a visible ellipsis
     (the old UTF-16 slice could split an emoji and hid the cut). */
  const summaryRaw = profileLines(report.profile).join(" · ");
  const summaryText = [...summaryRaw].length > 600 ? `${[...summaryRaw].slice(0, 599).join("")}…` : summaryRaw;
  const slide1 = pptxSlideXml(
    pptxTextBox(2, "Title", 457_200, 1_828_800, SLIDE_W - 914_400, 1_200_000, report.title, 4000, true) +
      pptxTextBox(3, "Summary", 457_200, 3_200_000, SLIDE_W - 914_400, 1_800_000, summaryText, 1600, false),
  );
  const slide2 = pptxSlideXml(
    pptxTextBox(2, "Data title", 457_200, 274_320, SLIDE_W - 914_400, 700_000, "Data", 2800, true) +
      pptxTableShape(report.table) +
      (report.table.rows.length > PPTX_TABLE_ROW_CAP
        ? pptxTextBox(11, "Truncation note", 457_200, 6_250_000, SLIDE_W - 914_400, 400_000, `(Table truncated: showing first ${PPTX_TABLE_ROW_CAP} of ${report.table.rows.length} rows. Full data is in the source/CSV export.)`, 1200, false)
        : ""),
  );
  const slides: { xml: string; media: boolean }[] = [
    { xml: slide1, media: false },
    { xml: slide2, media: false },
  ];
  if (hasChart) {
    slides.push({
      xml: pptxSlideXml(
        pptxTextBox(2, "Chart title", 457_200, 274_320, SLIDE_W - 914_400, 700_000, report.chartTitle ?? "Chart", 2800, true) +
          pptxPictureShape(),
      ),
      media: true,
    });
  }
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`;
  const parts: { name: string; data: Buffer }[] = [
    { name: "[Content_Types].xml", data: bufferFrom(contentTypes, "utf8") },
    { name: "_rels/.rels", data: bufferFrom(rels, "utf8") },
    { name: "ppt/presentation.xml", data: bufferFrom(presentation, "utf8") },
    { name: "ppt/_rels/presentation.xml.rels", data: bufferFrom(presentationRels, "utf8") },
    { name: "ppt/slideMasters/slideMaster1.xml", data: bufferFrom(master, "utf8") },
    { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: bufferFrom(masterRels, "utf8") },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: bufferFrom(layout, "utf8") },
    { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: bufferFrom(layoutRels, "utf8") },
    { name: "ppt/theme/theme1.xml", data: bufferFrom(theme, "utf8") },
  ];
  slides.forEach((slide, i) => {
    parts.push(
      { name: `ppt/slides/slide${i + 1}.xml`, data: bufferFrom(slide.xml, "utf8") },
      { name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: bufferFrom(slideRels(slide.media), "utf8") },
    );
  });
  if (hasChart) {
    parts.push(
      { name: "ppt/media/chart.svg", data: bufferFrom(report.chartSvg as string, "utf8") },
      { name: "ppt/media/fallback.png", data: FALLBACK_PNG },
    );
  }
  return buildZipFromBuffers(parts);
}
