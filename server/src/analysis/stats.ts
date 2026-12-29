// 数据分析引擎·统计层（身体 B6-②）：列画像（profile）与分组聚合。
// 纯函数、无 IO；数值口径：空值不进任何数值统计（count 除外，
// count 数的是非空行），median/std 为总体口径（std 除以 n）。
// loop86-cap hardening (REPORT86-cap, zero-cost): avg/std no longer
// overflow to null on huge-but-finite values (scaled arithmetic);
// a metric named "__proto__" keeps its value instead of vanishing
// into the row prototype; filter operands whose type cannot compare
// with the column refuse instead of silently matching nothing (or
// everything, lexicographically); small numbers keep their digits.

import { AnalysisError, coerceNumericString, columnOf, type CellValue, type DataTable } from "./table.js";
import { compareStrings, isFiniteNumber } from "../runtime/value-checks.js"; /* D168+D176 */
import { setOwn } from "../runtime/set-own.js"; /* D244 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */

export interface ColumnProfile {
  name: string;
  type: string;
  count: number;
  nulls: number;
  unique: number;
  min?: number;
  max?: number;
  sum?: number;
  mean?: number;
  median?: number;
  std?: number;
  top?: { value: string; count: number }[];
}

export interface TableProfile {
  rows: number;
  columns: ColumnProfile[];
}

function numericValues(table: DataTable, name: string): number[] {
  const values: number[] = [];
  for (const row of table.rows) {
    const value = row[name];
    if (isFiniteNumber(value)) values.push(value); /* D176 */
  }
  return values;
}

export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // Halve before adding: (1e308 + 1e308) / 2 overflows to Infinity.
  return sorted.length % 2 ? (sorted[mid] as number) : (sorted[mid - 1] as number) / 2 + (sorted[mid] as number) / 2;
}

/* loop86: sum-then-divide overflowed on [1e308, 1e308] (avg null,
   profile mean/std silently dropped). Summing v/n stays finite
   whenever the true mean is finite. */
export function meanOf86(values: readonly number[]): number {
  if (!values.length) return 0;
  let acc = 0;
  for (const value of values) acc += value / values.length;
  return acc;
}

export function stdOf(values: readonly number[], mean: number): number {
  if (!values.length) return 0;
  /* loop86: scale by the largest deviation first — (1e308)^2 is
     Infinity, so std of [1e308, -1e308] used to come back null
     instead of 1e308. */
  let scale = 0;
  for (const value of values) scale = Math.max(scale, mathAbs(value - mean));
  if (!scale || !Number.isFinite(scale)) return scale === 0 ? 0 : Infinity;
  let acc = 0;
  for (const value of values) {
    const d = (value - mean) / scale;
    acc += d * d;
  }
  return scale * Math.sqrt(acc / values.length);
}

/** 循环求极值：不用 Math.min(...arr) 展开——10 万行上限下展开会撞
 * V8 参数个数顶（Fable B6 复核 P1）。 */
export function minOf(values: readonly number[]): number {
  let out = Infinity;
  for (const value of values) if (value < out) out = value;
  return out;
}

export function maxOf(values: readonly number[]): number {
  let out = -Infinity;
  for (const value of values) if (value > out) out = value;
  return out;
}

export function profileTable(table: DataTable): TableProfile {
  const columns: ColumnProfile[] = table.columns.map((column) => {
    const values = table.rows.map((row) => row[column.name] ?? null);
    const nonNull = values.filter((v) => v !== null);
    const profile: ColumnProfile = {
      name: column.name,
      type: column.type,
      count: nonNull.length,
      nulls: values.length - nonNull.length,
      // loop77: 1 and "1" (and true/"true") are distinct values.
      unique: new Set(nonNull.map((v) => `${typeof v}:${String(v)}`)).size,
    };
    if (column.type === "number") {
      const nums = numericValues(table, column.name);
      if (nums.length) {
        const sum = nums.reduce((a, b) => a + b, 0);
        const mean = meanOf86(nums);
        profile.min = minOf(nums);
        profile.max = maxOf(nums);
        if (Number.isFinite(sum)) profile.sum = sum;
        if (Number.isFinite(mean)) profile.mean = mean;
        profile.median = medianOf(nums);
        const std = stdOf(nums, mean);
        if (Number.isFinite(std)) profile.std = std;
      }
    } else if (column.type === "string" || column.type === "boolean") {
      const counts = new Map<string, number>();
      for (const value of nonNull) {
        const key = `${typeof value}:${String(value)}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      profile.top = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || compareStrings(a[0], b[0])) /* D168 */
        .slice(0, 5)
        .map(([key, count]) => ({ value: key.slice(key.indexOf(":") + 1), count }));
    }
    return profile;
  });
  return { rows: table.rows.length, columns };
}

export type FilterOp = "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "contains" | "isnull" | "notnull";

export interface AnalysisFilter {
  column: string;
  op: FilterOp;
  value?: string | number | boolean;
}

export type MetricFn = "sum" | "avg" | "min" | "max" | "count" | "median" | "std";

export interface AnalysisMetric {
  column: string;
  fn: MetricFn;
  /** 输出列名（缺省 `<column>_<fn>`）。 */
  as?: string;
}

export interface AggregateSpec {
  groupBy?: string[];
  metrics: AnalysisMetric[];
  filters?: AnalysisFilter[];
  sortBy?: string;
  sortDir?: "asc" | "desc";
  limit?: number;
}

function compareCell(a: CellValue, b: CellValue): number {
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  // 码点序（不用 localeCompare）：引擎确定性口径不随 ICU 漂移。
  const sa = String(a);
  const sb = String(b);
  return compareStrings(sa, sb); /* D168 */
}

function applyFilter(row: Record<string, CellValue>, filter: AnalysisFilter): boolean {
  const value = row[filter.column] ?? null;
  // 操作数对齐：数字列遇字符串操作数时，严格数字串先转数值再比
  // （否则 "1000" 会按词典序与数字比大小）；转不动则维持字符串口径。
  const operand: CellValue =
    typeof value === "number" && typeof filter.value === "string"
      ? (coerceNumericString(filter.value) ?? filter.value)
      : typeof filter.value === "boolean"
        ? String(filter.value)
        : (filter.value ?? null);
  switch (filter.op) {
    case "isnull":
      return value === null;
    case "notnull":
      return value !== null;
    case "eq":
      return value !== null && operand !== null && String(value) === String(operand);
    case "ne":
      return value === null || operand === null || String(value) !== String(operand);
    case "contains":
      return value !== null && String(value).includes(String(filter.value ?? ""));
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (value === null || operand === null) return false;
      const cmp = compareCell(value, operand);
      return filter.op === "gt" ? cmp > 0 : filter.op === "gte" ? cmp >= 0 : filter.op === "lt" ? cmp < 0 : cmp <= 0;
    }
  }
}

function metricValue(rows: Record<string, CellValue>[], metric: AnalysisMetric): number | null {
  if (metric.fn === "count") {
    return rows.filter((row) => (row[metric.column] ?? null) !== null).length;
  }
  const nums: number[] = [];
  for (const row of rows) {
    const value = row[metric.column];
    if (isFiniteNumber(value)) nums.push(value); /* D176 */
  }
  if (!nums.length) return null;
  const out = metricRaw77(nums, metric.fn);
  return out !== null && Number.isFinite(out) ? out : null;
}
function metricRaw77(nums: number[], fn: MetricFn): number | null {
  switch (fn) {
    case "sum":
      return nums.reduce((a, b) => a + b, 0);
    case "avg":
      return meanOf86(nums);
    case "min":
      return minOf(nums);
    case "max":
      return maxOf(nums);
    case "median":
      return medianOf(nums);
    case "std":
      return stdOf(nums, meanOf86(nums));
    default:
      return null;
  }
}

/**
 * 过滤 → 分组聚合 → 排序 → 截断。无 groupBy 时：有 metrics 则全表
 * 聚合成一行；无 metrics 则为过滤后的明细行（原列原序）。
 */
export function aggregateTable(table: DataTable, spec: AggregateSpec): DataTable {
  for (const filter of spec.filters ?? []) {
    const column = columnOf(table, filter.column);
    // loop77: contains/eq/... without a value used to match everything
    // (contains "") or nothing, silently.
    if (filter.op === "isnull" || filter.op === "notnull") {
      /* loop86: a stated value next to isnull was silently ignored. */
      if (filter.value !== undefined) {
        throw new AnalysisError("bad-args", `filter on "${filter.column}" with op ${filter.op} takes no value (remove value)`);
      }
      continue;
    }
    if (filter.value === undefined) {
      throw new AnalysisError("bad-args", `filter on "${filter.column}" with op ${filter.op} needs a value`);
    }
    if (typeof filter.value === "number" && !Number.isFinite(filter.value)) {
      throw new AnalysisError("bad-args", `filter on "${filter.column}" value must be finite`);
    }
    /* loop86: operands that cannot compare with the column type
       used to match nothing (eq "abc" on numbers) or compare
       lexicographically (gt 2 on strings) without a word. */
    const ordering = filter.op === "gt" || filter.op === "gte" || filter.op === "lt" || filter.op === "lte";
    if (column.type === "number" && filter.op !== "contains") {
      if (typeof filter.value === "boolean" || (typeof filter.value === "string" && coerceNumericString(filter.value) === null)) {
        throw new AnalysisError("bad-args", `filter on "${filter.column}" compares a numeric column with non-numeric value ${JSON.stringify(filter.value)}; pass a number`);
      }
    }
    if (column.type === "boolean") {
      if (ordering) throw new AnalysisError("bad-args", `filter op ${filter.op} does not apply to boolean column "${filter.column}"; use eq/ne/isnull/notnull`);
      if (filter.op !== "contains" && typeof filter.value !== "boolean" && filter.value !== "true" && filter.value !== "false") {
        throw new AnalysisError("bad-args", `filter on "${filter.column}" compares a boolean column with ${JSON.stringify(filter.value)}; pass true or false`);
      }
    }
    if (column.type === "string" && ordering && typeof filter.value !== "string") {
      throw new AnalysisError("bad-args", `filter on "${filter.column}" with op ${filter.op} compares a text column; pass a string value, not ${typeof filter.value}`);
    }
  }
  if (new Set(spec.groupBy ?? []).size !== (spec.groupBy ?? []).length) {
    throw new AnalysisError("bad-args", "groupBy columns must be distinct");
  }
  for (const name of spec.groupBy ?? []) columnOf(table, name);
  for (const metric of spec.metrics) {
    const column = columnOf(table, metric.column);
    if (metric.fn !== "count" && column.type !== "number") {
      throw new AnalysisError(
        "metric-needs-number",
        `metric ${metric.fn} needs a numeric column; "${metric.column}" is ${column.type}`,
      );
    }
  }
  const filtered = (spec.filters ?? []).length
    ? table.rows.filter((row) => (spec.filters ?? []).every((f) => applyFilter(row, f)))
    : [...table.rows];

  let result: DataTable;
  const groupBy = spec.groupBy ?? [];
  if (!groupBy.length && !spec.metrics.length) {
    result = { columns: table.columns, rows: filtered };
  } else {
    const groups = new Map<string, { keys: Record<string, CellValue>; rows: Record<string, CellValue>[] }>();
    if (groupBy.length) {
      for (const row of filtered) {
        // 分组键用 JSON 元组编码（Fable B6 复核 P1）：分隔符拼接会让
        // ("a b","c") 与 ("a","b c") 撞成同组、算错每组指标。
        const key = JSON.stringify(groupBy.map((name) => row[name] ?? null));
        let group = groups.get(key);
        if (!group) {
          group = { keys: {}, rows: [] };
          for (const name of groupBy) {
            setOwn(group.keys, name, row[name] ?? null); /* D244: __proto__ defineProperty branch == setOwn */
          }
          groups.set(key, group);
        }
        group.rows.push(row);
      }
    } else {
      groups.set("", { keys: {}, rows: filtered });
    }
    const outColumns = [
      ...groupBy.map((name) => ({ name, type: columnOf(table, name).type })),
      ...spec.metrics.map((metric) => ({ name: metric.as ?? `${metric.column}_${metric.fn}`, type: "number" as const })),
    ];
    const seenNames = new Set<string>();
    for (const column of outColumns) {
      if (seenNames.has(column.name)) {
        throw new AnalysisError("bad-table", `duplicate output column "${column.name}" (set a distinct "as" on metrics)`);
      }
      seenNames.add(column.name);
    }
    const outRows = [...groups.values()].map((group) => {
      const row: Record<string, CellValue> = { ...group.keys };
      for (const metric of spec.metrics) {
        const outName = metric.as ?? `${metric.column}_${metric.fn}`;
        const value = metricValue(group.rows, metric);
        /* loop86: as:"__proto__" assigned normally vanished into
           the prototype setter — column existed, value was null. */
        setOwn(row, outName, value); /* D244 */
      }
      return row;
    });
    result = { columns: outColumns, rows: outRows };
  }

  if (spec.sortBy) {
    columnOf(result, spec.sortBy);
    const dir = spec.sortDir === "desc" ? -1 : 1;
    result = {
      columns: result.columns,
      rows: [...result.rows].sort((a, b) => dir * compareCell(a[spec.sortBy!] ?? null, b[spec.sortBy!] ?? null)),
    };
  }
  if (spec.limit !== undefined) {
    if (!Number.isInteger(spec.limit) || spec.limit < 1) {
      throw new AnalysisError("bad-args", "limit must be a positive integer");
    }
    result = { columns: result.columns, rows: result.rows.slice(0, spec.limit) };
  }
  return result;
}

/** 数字呈现：整数原样、小数最多 6 位有效尾数（去尾零），避免浮点噪声刷屏。 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return String(value);
  if (mathAbs(value) < 0.000001) return String(value);
  /* loop86: toFixed(6) printed 0.0000012345 as "0.000001" —
     small magnitudes keep 6 significant digits instead. */
  if (mathAbs(value) < 0.001) return String(Number(value.toPrecision(6)));
  return String(Number(value.toFixed(6)));
}

export function cellText(value: CellValue): string {
  if (value === null) return "";
  if (typeof value === "number") return formatNumber(value);
  return String(value);
}
