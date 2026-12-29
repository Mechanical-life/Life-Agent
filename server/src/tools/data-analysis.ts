// 数据分析工具（身体 B6-②，2026-11-30）：analyze_data（画像/
// 聚合/作图，纯计算只读）与 export_analysis（同参数重算后直出
// xlsx/docx/pptx/svg/csv/json）。引擎在 src/analysis/（框架内确
// 定性实现、零宿主依赖——不经 python/pandas，宿主环境不可控时
// 也恒可用；自由计算仍走 code_run）。输入限 .csv/.tsv/.json 表
// 格文件（xlsx 先经 convert_doc 转 CSV），超限/坏形响亮报错。
// loop86-cap hardening (REPORT86-cap, zero-cost): unknown stated
// params (top-level and nested) refuse instead of silently doing a
// different analysis; sortDir without sortBy refuses; cell/column/
// path newlines cannot forge executor result lines; a numeric
// profile whose sum overflows still shows min/max/median/mean;
// CSV export quotes edge-space/empty-string cells and guards the
// | DDE formula form; single-object groupBy/metrics/filters and a
// numeric-string limit are read as stated (all-model shape
// tolerance, no meaning change).

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  ANALYSIS_LIMITS,
  AnalysisError,
  aggregateTable,
  buildDocx,
  buildPptx,
  buildXlsx,
  cellText,
  parseTableFile,
  profileTable,
  renderChartSvg,
  type AggregateSpec,
  type AnalysisFilter,
  type AnalysisMetric,
  type ChartSpec,
  type DataTable,
  type FilterOp,
  type MetricFn,
} from "../analysis/index.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import { extractXlsxSheet40 } from "./personal.js"; /* loopcont40 xlsx sheet selection + formula cache */

export interface DataAnalysisToolDeps {
  guard: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
}

const FILTER_OPS: FilterOp[] = ["eq", "ne", "gt", "gte", "lt", "lte", "contains", "isnull", "notnull"];
const METRIC_FNS: MetricFn[] = ["sum", "avg", "min", "max", "count", "median", "std"];
const TEXT_ROW_CAP = 50;
/** 导出产物字节上限（64 MiB）：zip 为 store 式不压缩，10 万行大表
 * 直出 xlsx 可达数十 MB——超限响亮拒并指引先聚合/限行（Fable B6
 * 复核 P1），不许静默写爆工作区磁盘。 */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

function badArgs(message: string): ToolError {
  return new ToolError("bad-args", message);
}

/* loop86: flatten untrusted text (cells, column names, paths) so a
   newline inside data cannot forge extra executor result lines. */
function flat86(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ");
}
function flatCell86(text: string): string {
  return flat86(text).replace(/\|/g, "\\|");
}
/* loop86: stated-but-ignored params refuse, naming the supported set. */
function rejectUnknown86(args: Record<string, unknown>, allowed: string[], where: string): void {
  const unknown = Object.keys(args).filter((k) => !allowed.includes(k));
  if (unknown.length) {
    throw badArgs(`${where} does not take ${unknown.join(", ")}; supported: ${allowed.join(", ")}`);
  }
}
function checkSheet86(args: Record<string, unknown>): void {
  if (args.sheet === undefined) return;
  const ok = (typeof args.sheet === "string" && args.sheet.trim() !== "")
    || (typeof args.sheet === "number" && Number.isInteger(args.sheet) && args.sheet >= 1);
  if (!ok) throw badArgs("sheet must be a sheet name or 1-based integer index");
}

function stringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || !v)) {
    throw badArgs(`${field} must be an array of non-empty strings`);
  }
  return value as string[];
}

function parseSpec(args: Record<string, unknown>): AggregateSpec {
  const spec: AggregateSpec = { metrics: [] };
  /* loop86: a single stated column/object is read as the one-entry
     list it plainly means, instead of a shape error. */
  const groupBy = stringArray(typeof args.groupBy === "string" ? [args.groupBy] : args.groupBy, "groupBy");
  if (groupBy) {
    if (groupBy.length > 2) throw badArgs("groupBy supports at most 2 columns");
    spec.groupBy = groupBy;
  }
  if (args.metrics !== undefined) {
    const metricsIn = Array.isArray(args.metrics) ? args.metrics
      : args.metrics && typeof args.metrics === "object" ? [args.metrics] : null;
    if (!metricsIn) throw badArgs("metrics must be an array of {column, fn, as?}");
    if (metricsIn.length > 50) throw badArgs("metrics supports at most 50 entries");
    spec.metrics = metricsIn.map((raw, i) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw badArgs(`metrics[${i}] must be an object`);
      const metric = raw as Record<string, unknown>;
      rejectUnknown86(metric, ["column", "fn", "as"], `metrics[${i}]`);
      if (typeof metric.column !== "string" || !metric.column) throw badArgs(`metrics[${i}].column is required`);
      if (!METRIC_FNS.includes(metric.fn as MetricFn)) {
        throw badArgs(`metrics[${i}].fn must be one of ${METRIC_FNS.join("/")}`);
      }
      const out: AnalysisMetric = { column: metric.column, fn: metric.fn as MetricFn };
      if (metric.as !== undefined) {
        if (typeof metric.as !== "string" || !metric.as.trim() || metric.as !== metric.as.trim() || /[\r\n]/.test(metric.as))
          throw badArgs(`metrics[${i}].as must be a non-empty name without edge spaces or newlines`);
        out.as = metric.as;
      }
      return out;
    });
  }
  if (args.filters !== undefined) {
    const filtersIn = Array.isArray(args.filters) ? args.filters
      : args.filters && typeof args.filters === "object" ? [args.filters] : null;
    if (!filtersIn) throw badArgs("filters must be an array of {column, op, value?}");
    if (filtersIn.length > 50) throw badArgs("filters supports at most 50 entries");
    spec.filters = filtersIn.map((raw, i) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw badArgs(`filters[${i}] must be an object`);
      const filter = raw as Record<string, unknown>;
      rejectUnknown86(filter, ["column", "op", "value"], `filters[${i}]`);
      if (typeof filter.column !== "string" || !filter.column) throw badArgs(`filters[${i}].column is required`);
      if (!FILTER_OPS.includes(filter.op as FilterOp)) {
        throw badArgs(`filters[${i}].op must be one of ${FILTER_OPS.join("/")}`);
      }
      const out: AnalysisFilter = { column: filter.column, op: filter.op as FilterOp };
      if (filter.value !== undefined) {
        if (typeof filter.value !== "string" && typeof filter.value !== "number" && typeof filter.value !== "boolean") {
          throw badArgs(`filters[${i}].value must be a string, number or boolean`);
        }
        out.value = filter.value;
      }
      return out;
    });
  }
  if (args.sortBy !== undefined) {
    if (typeof args.sortBy !== "string" || !args.sortBy) throw badArgs("sortBy must be a non-empty string");
    spec.sortBy = args.sortBy;
  }
  if (args.sortDir !== undefined) {
    if (args.sortDir !== "asc" && args.sortDir !== "desc") throw badArgs("sortDir must be asc or desc");
    spec.sortDir = args.sortDir;
  }
  if (args.limit !== undefined) {
    /* loop86: a numeric-string limit ("10") is read as stated;
       garbage still refuses, and aggregateTable enforces a
       positive integer either way. */
    const limit = typeof args.limit === "string" && args.limit.trim() ? Number(args.limit) : args.limit;
    if (typeof limit !== "number" || !Number.isFinite(limit)) throw badArgs("limit must be a number");
    spec.limit = limit;
  }
  if (spec.sortDir && !spec.sortBy) throw badArgs("sortDir needs sortBy (a direction alone sorts nothing)");
  return spec;
}

function parseChart(args: Record<string, unknown>): ChartSpec | undefined {
  /* loop87: chart:null is how models say "no chart" — read as omitted,
     not an error. Type case/alias ("Bar", "column"), padded column
     names and a blank title are read as stated; anything else that
     cannot mean bar/line/pie still refuses by name. */
  if (args.chart === undefined || args.chart === null) return undefined;
  if (typeof args.chart !== "object" || Array.isArray(args.chart)) throw badArgs("chart must be an object {type, x, y, title?}");
  const chart = args.chart as Record<string, unknown>;
  rejectUnknown86(chart, ["type", "x", "y", "title"], "chart");
  const rawType = typeof chart.type === "string" ? chart.type.trim().toLowerCase() : "";
  const type = rawType === "column" ? "bar" : rawType;
  if (type !== "bar" && type !== "line" && type !== "pie") {
    throw badArgs("chart.type must be bar, line or pie");
  }
  if (typeof chart.x !== "string" || !chart.x.trim() || typeof chart.y !== "string" || !chart.y.trim()) {
    throw badArgs("chart.x and chart.y are required column names");
  }
  const spec: ChartSpec = { type, x: chart.x.trim(), y: chart.y.trim() };
  if (chart.title !== undefined && chart.title !== null) {
    if (typeof chart.title !== "string") throw badArgs("chart.title must be a string");
    if (chart.title.trim()) spec.title = chart.title.trim();
  }
  return spec;
}

function loadTable(guard: WorkspaceGuard, path: string, sheet?: string | number):
  { table: DataTable; relPath: string; sheetNote?: string } {
  if (typeof path !== "string" || !path.trim()) throw badArgs("path must be a non-empty string");
  const cleanPath = path.trim();
  let abs: string;
  try {
    abs = guard.resolveRead(cleanPath);
  } catch {
    throw new ToolError("outside-workspace", `path escapes the workspace: ${flat86(cleanPath)}`);
  }
  if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${flat86(cleanPath)}`);
  if (!statSync(abs).isFile()) throw badArgs(`path is not a file: ${flat86(cleanPath)}`);
  const size = statSync(abs).size;
  if (size > ANALYSIS_LIMITS.maxBytes) {
    throw new ToolError(
      "table-too-large",
      `file is ${size} bytes, analysis limit is ${ANALYSIS_LIMITS.maxBytes} bytes`,
    );
  }
  try {
    /* loopcont40: .xlsx reads ONE sheet (sheet arg: name or 1-based
       index; default first sheet + note naming the rest — never a
       silent multi-sheet merge). Formula cells read cached values. */
    if (/\.xlsx$/i.test(cleanPath)) {
      const picked = extractXlsxSheet40(readFileSync(abs), sheet);
      if (!picked.text.trim()) throw new ToolError("unsupported-format", `sheet "${flat86(picked.sheetName)}" in "${flat86(cleanPath)}" is empty`);
      return {
        table: parseTableFile("table.tsv", picked.text),
        relPath: guard.relative(abs),
        ...(picked.note ? { sheetNote: picked.note } : {}),
      };
    }
    if (sheet !== undefined) throw badArgs("sheet only applies to .xlsx files");
    return { table: parseTableFile(cleanPath, readFileSync(abs, "utf8")), relPath: guard.relative(abs) };
  } catch (error) {
    if (error instanceof AnalysisError) throw new ToolError(error.code, error.message);
    throw error;
  }
}

function runAnalysis(table: DataTable, spec: AggregateSpec): DataTable {
  try {
    return aggregateTable(table, spec);
  } catch (error) {
    if (error instanceof AnalysisError) throw new ToolError(error.code, error.message);
    throw error;
  }
}

function hasQuery(spec: AggregateSpec): boolean {
  return Boolean(
    (spec.groupBy && spec.groupBy.length) ||
      spec.metrics.length ||
      (spec.filters && spec.filters.length) ||
      spec.sortBy ||
      spec.limit !== undefined,
  );
}

function tableText(table: DataTable, cap: number): { text: string; shown: number } {
  const lines: string[] = [table.columns.map((c) => flatCell86(c.name)).join(" | ")];
  const shown = Math.min(cap, table.rows.length);
  for (let i = 0; i < shown; i++) {
    const row = table.rows[i] as Record<string, import("../analysis/index.js").CellValue>;
    lines.push(table.columns.map((c) => flatCell86(cellText(row[c.name] ?? null))).join(" | "));
  }
  return { text: lines.join("\n"), shown };
}

function csvText(table: DataTable): string {
  /* loop86: edge-space cells are quoted too — unquoted, a re-read
     trims "  padded  " to "padded" and " " to empty. */
  const quote = (value: string): string =>
    /[",\n\r]/.test(value) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  // 公式注入防线（OWASP CSV Injection）：字符串以 = + - @ \t 起头时
  // 加 ' 前缀，防 Excel/Sheets 打开导出 CSV 时当公式求值。只对字符
  // 串列与列名生效——数值列的负数（如 -5）由类型保证原样导出。
  /* loop86: | starts a DDE formula in some spreadsheet readers. */
  const guardFormula = (value: string): string => (/^[ \t\r]*[=+\-@|\t\r]/.test(value) ? `'${value}` : value);
  const lines = [table.columns.map((c) => quote(guardFormula(c.name))).join(",")];
  for (const row of table.rows) {
    lines.push(
      table.columns
        .map((c) => {
          const raw = row[c.name] ?? null;
          /* loop86: an empty STRING exports as "" so it does not
             collapse into a missing value on re-read. */
          if (raw === "") return '""';
          const text = cellText(raw);
          return quote(typeof raw === "string" ? guardFormula(text) : text);
        })
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}

const SPEC_PROPERTIES = {
  groupBy: { type: "array", items: { type: "string" }, maxItems: 2 },
  metrics: {
    type: "array",
    items: {
      type: "object",
      properties: {
        column: { type: "string" },
        fn: { type: "string", enum: METRIC_FNS },
        as: { type: "string" },
      },
      required: ["column", "fn"],
    },
  },
  filters: {
    type: "array",
    items: {
      type: "object",
      properties: {
        column: { type: "string" },
        op: { type: "string", enum: FILTER_OPS },
        value: {},
      },
      required: ["column", "op"],
    },
  },
  sortBy: { type: "string" },
  sortDir: { type: "string", enum: ["asc", "desc"] },
  limit: { type: "number" },
  chart: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["bar", "line", "pie"] },
      x: { type: "string" },
      y: { type: "string" },
      title: { type: "string" },
    },
    required: ["type", "x", "y"],
  },
} as const;

export function registerDataAnalysisTools(registry: ToolRegistry, deps: DataAnalysisToolDeps): void {
  const guardFor = (context: ToolCallContext): WorkspaceGuard => deps.guardFor?.(context) ?? deps.guard;

  const analyze: ToolExecutor = async (args, ctx) => {
    const guard = guardFor(ctx);
    rejectUnknown86(args, ["path", "sheet", "groupBy", "metrics", "filters", "sortBy", "sortDir", "limit", "chart"], "analyze_data");
    checkSheet86(args);
    const { table, relPath, sheetNote } = loadTable(guard, args.path as string, args.sheet as string | number | undefined);
    const spec = parseSpec(args);
    const chart = parseChart(args);
    let chartSvg: string | undefined;
    if (chart) {
      const chartTable = hasQuery(spec) ? runAnalysis(table, spec) : table;
      try {
        chartSvg = renderChartSvg(chartTable, chart);
      } catch (error) {
        if (error instanceof AnalysisError) throw new ToolError(error.code, error.message);
        throw error;
      }
    }
    if (!hasQuery(spec)) {
      const profile = profileTable(table);
      const lines = [`Table ${flat86(relPath)}: ${profile.rows} rows × ${table.columns.length} columns`];
      for (const column of profile.columns) {
        let line = `- ${flat86(column.name)} (${column.type}): ${column.count} values, ${column.nulls} empty, ${column.unique} unique`;
        /* loop86: gate on min, not mean — when the sum overflows
           the old line hid min/max/median that were known. */
        if (column.min !== undefined) {
          line += `, min ${cellText(column.min)}, max ${cellText(column.max ?? null)}`;
          if (column.mean !== undefined) line += `, mean ${cellText(column.mean)}`;
          line += `, median ${cellText(column.median ?? null)}`;
          if (column.std !== undefined) line += `, std ${cellText(column.std)}`;
          line += column.sum !== undefined ? `, sum ${cellText(column.sum)}` : ", sum overflow (beyond 1.8e308)";
        } else if (column.top?.length) {
          line += `, top: ${column.top.map((t) => `${flat86(t.value)}×${t.count}`).join(", ")}`;
        }
        lines.push(line);
      }
      if (chartSvg) lines.push(`Chart rendered (${chart?.type}: ${flat86(chart?.y ?? "")} by ${flat86(chart?.x ?? "")}) — SVG is in details.chartSvg; save it with export_analysis (format "svg") or embed it via format "docx"/"pptx".`);
      if (sheetNote) lines.push(flat86(sheetNote));
      return {
        text: lines.join("\n"),
        details: { kind: "profile", path: relPath, profile, ...(chartSvg ? { chartSvg } : {}), ...(sheetNote ? { sheetNote } : {}) },
        clientSummary: `已分析 ${flat86(relPath)}（${profile.rows} 行）`,
      };
    }
    const result = runAnalysis(table, spec);
    const { text, shown } = tableText(result, TEXT_ROW_CAP);
    const lines = [
      `Result for ${flat86(relPath)}: ${result.rows.length} rows × ${result.columns.length} columns${shown < result.rows.length ? ` (showing first ${shown})` : ""}`,
      text,
    ];
    if (chartSvg) lines.push(`Chart rendered (${chart?.type}: ${flat86(chart?.y ?? "")} by ${flat86(chart?.x ?? "")}) — SVG is in details.chartSvg; save it with export_analysis (format "svg") or embed it via format "docx"/"pptx".`);
    if (sheetNote) lines.push(flat86(sheetNote));
    return {
      text: lines.join("\n"),
      details: {
        kind: "aggregate",
        path: relPath,
        rows: result.rows.length,
        columns: result.columns.map((c) => c.name),
        preview: result.rows.slice(0, TEXT_ROW_CAP),
        truncated: result.rows.length > TEXT_ROW_CAP,
        ...(chartSvg ? { chartSvg } : {}),
      },
      clientSummary: `已算出 ${result.rows.length} 行结果`,
    };
  };
  registry.register(
    {
      name: "analyze_data",
      description:
        "Analyze a workspace table file (.csv/.tsv/.json/.xlsx direct; xlsx sheet arg picks one sheet by name or 1-based index, formula cells read cached/computed values): with no query args it profiles every column (counts, nulls, unique, min/max/mean/median/std, top values); with groupBy (≤2) + metrics (sum/avg/min/max/count/median/std) + filters it aggregates deterministically in-framework (no host Python/pandas needed). Optional chart {type: bar|line|pie, x, y} renders an SVG returned in details.chartSvg.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", minLength: 1 },
          sheet: { type: "string", description: "xlsx only: sheet name, or 1-based index as a string (e.g. \"2\"); default first sheet (others named in the result)" },
          ...SPEC_PROPERTIES },
        required: ["path"],
      },
      source: "builtin",
      riskClass: "read",
    },
    analyze,
  );

  const exportAnalysis: ToolExecutor = async (args, ctx) => {
    const guard = guardFor(ctx);
    rejectUnknown86(args, ["path", "out", "format", "title", "sheet", "groupBy", "metrics", "filters", "sortBy", "sortDir", "limit", "chart"], "export_analysis");
    const format = String(args.format ?? "").trim().toLowerCase().replace(/^\./, "");
    if (!["xlsx", "docx", "pptx", "svg", "csv", "json"].includes(format)) {
      throw badArgs('format must be one of xlsx/docx/pptx/svg/csv/json');
    }
    if (args.title !== undefined && typeof args.title !== "string") throw badArgs("title must be a string");
    if (typeof args.out !== "string" || !args.out.trim()) throw badArgs("out must be a non-empty string");
    checkSheet86(args);
    const { table, relPath, sheetNote } = loadTable(guard, args.path as string, args.sheet as string | number | undefined);
    const spec = parseSpec(args);
    const chart = parseChart(args);
    // 导出物的 Summary/画像恒描述 result（实际导出的数据），不描述
    // 过滤前的原表——否则读者拿汇总对数据会对不上（双家复核 P1）。
    const result = hasQuery(spec) ? runAnalysis(table, spec) : table;
    const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : `Analysis of ${relPath}`;
    let chartSvg: string | undefined;
    if (chart) {
      try {
        chartSvg = renderChartSvg(result, chart);
      } catch (error) {
        if (error instanceof AnalysisError) throw new ToolError(error.code, error.message);
        throw error;
      }
    }
    let data: Buffer;
    let note: string;
    switch (format) {
      case "xlsx":
        data = buildXlsx([
          { name: "Data", table: result },
          {
            name: "Summary",
            table: {
              columns: [
                { name: "column", type: "string" },
                { name: "type", type: "string" },
                { name: "count", type: "number" },
                { name: "nulls", type: "number" },
                { name: "unique", type: "number" },
                { name: "min", type: "number" },
                { name: "max", type: "number" },
                { name: "mean", type: "number" },
                { name: "median", type: "number" },
                { name: "std", type: "number" },
              ],
              rows: profileTable(result).columns.map((c) => ({
                column: c.name,
                type: c.type,
                count: c.count,
                nulls: c.nulls,
                unique: c.unique,
                min: c.min ?? null,
                max: c.max ?? null,
                mean: c.mean ?? null,
                median: c.median ?? null,
                std: c.std ?? null,
              })),
            },
          },
        ]);
        note = "spreadsheet with Data + Summary sheets";
        break;
      case "docx": {
        const profile = profileTable(result);
        data = buildDocx({
          title,
          profile,
          table: result,
          ...(chartSvg ? { chartSvg } : {}),
          ...(result.rows.length > 100 ? { truncatedRows: result.rows.length } : {}),
        });
        note = "Word report (summary + data table" + (chartSvg ? " + SVG chart; renderers without SVG support show a blank placeholder where the chart is" : "") + ")";
        break;
      }
      case "pptx": {
        const profile = profileTable(result);
        data = buildPptx({
          title,
          profile,
          table: result,
          ...(chartSvg ? { chartSvg, chartTitle: chart?.title ?? `${chart?.y} by ${chart?.x}` } : {}),
        });
        note = "PowerPoint deck (title/summary, data, " + (chartSvg ? "chart slide; renderers without SVG support show a blank placeholder on the chart slide" : "no chart") + ")";
        break;
      }
      case "svg":
        if (!chartSvg) throw badArgs('format "svg" needs a chart spec {type, x, y}');
        data = Buffer.from(chartSvg, "utf8");
        note = "SVG chart";
        break;
      case "csv":
        data = Buffer.from(csvText(result), "utf8");
        note = "CSV table";
        break;
      default:
        data = Buffer.from(JSON.stringify(result.rows, null, 2) + "\n", "utf8");
        note = "JSON rows";
        break;
    }
    if (data.length > MAX_OUTPUT_BYTES) {
      throw new ToolError(
        "output-too-large",
        `export would write ${data.length} bytes (limit ${MAX_OUTPUT_BYTES}); aggregate with groupBy/metrics or add a limit first, or export as csv/json`,
      );
    }
    // loop77: writing CSV bytes into "report.xlsx" (or over the input
    // table itself) silently produced a corrupt/destroyed file.
    let outPath = String(args.out).trim();
    /* loop86: out "sub/" wrote a hidden file named ".csv" inside
       sub, and out ".csv" wrote a dotfile — neither is a name. */
    const baseName = outPath.split(/[\\/]/).pop() ?? "";
    if (!baseName || baseName === "." || baseName === ".." || /^\.[A-Za-z0-9]+$/.test(baseName)) {
      throw badArgs(`out "${flat86(outPath)}" does not name a file; give a file name like "report.${format}"`);
    }
    const extMatch = /\.([A-Za-z0-9]+)$/.exec(outPath);
    if (!extMatch) outPath = `${outPath}.${format}`;
    else if (extMatch[1]!.toLowerCase() !== format) {
      throw badArgs(`out "${outPath}" ends in .${extMatch[1]!.toLowerCase()} but format is ${format}; rename out or change format`);
    }
    let abs: string;
    try {
      abs = guard.resolveWrite(outPath);
    } catch {
      throw new ToolError("outside-workspace", `output path escapes the workspace: ${String(args.out)}`);
    }
    try {
      if (guard.resolveRead(String(args.path)) === abs) {
        throw badArgs("out must differ from the input path; exporting over the source table would destroy it");
      }
    } catch (error) {
      if (error instanceof ToolError) throw error;
    }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, data);
    const relOut = guard.relative(abs);
    return {
      text: `Wrote ${note} to ${flat86(relOut)} (${data.length} bytes, ${result.rows.length} data rows from ${flat86(relPath)}).${sheetNote ? ` ${flat86(sheetNote)}` : ""}`,
      details: { path: relOut, format, bytes: data.length, rows: result.rows.length },
      clientSummary: `已导出 ${flat86(relOut)}`,
    };
  };
  registry.register(
    {
      name: "export_analysis",
      description:
        "Run the same analysis as analyze_data on a workspace table file and write the result out: format xlsx (Data + Summary sheets), docx/pptx (report with summary, data table and optional SVG chart), svg (chart only, needs chart spec), csv or json (result rows). Charts embed as SVG: modern Office/WPS show them; older renderers may show a blank placeholder — the data tables are always included.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", minLength: 1 },
          out: { type: "string", minLength: 1 },
          format: { type: "string", enum: ["xlsx", "docx", "pptx", "svg", "csv", "json"] },
          title: { type: "string" },
          sheet: { type: "string", description: "xlsx input only: sheet name, or 1-based index as a string (e.g. \"2\")" },
          ...SPEC_PROPERTIES,
        },
        required: ["path", "out", "format"],
      },
      source: "builtin",
      riskClass: "write",
    },
    exportAnalysis,
  );
}
