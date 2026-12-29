// 数据分析引擎·图层（身体 B6-②）：确定性 SVG 图（bar/line/pie）。
// 纯字符串生成、无渲染库——同一输入同一字节。SVG 是文本图：客户
// 端（浏览器/Office 2019+/WPS）可直接显示；进 DOCX/PPTX 时以
// svgBlip 嵌入（见 office.ts 的兼容边界注）。

import { AnalysisError, columnOf, type DataTable } from "./table.js";
import { cellText, formatNumber } from "./stats.js";
import { escXml as esc } from "./xml-escape.js"; /* D132 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { mathSin } from "../runtime/math-sin.js"; /* D233 */
import { mathCos } from "../runtime/math-cos.js"; /* D234 */
import { mathLog10 } from "../runtime/math-log10.js"; /* D235 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */
import { mathCeil } from "../runtime/math-ceil.js"; /* D263 */
import { codePointAt } from "../runtime/code-point-at.js"; /* D272 */
import { toFixedOne } from "../runtime/to-fixed-one.js"; /* D310 */

export interface ChartSpec {
  type: "bar" | "line" | "pie";
  /** 类别列（x 轴/扇区名）。 */
  x: string;
  /** 数值列（y 轴/扇区值），必须为数字列。 */
  y: string;
  title?: string;
}

const PALETTE = [
  "#2456B8",
  "#4C7DD9",
  "#7DA6E8",
  "#2E7D5B",
  "#C77414",
  "#8A4FB5",
  "#B83A5E",
  "#4A6B7C",
  "#7A7A3A",
  "#3A8FB7",
];

/* loop87: a label/title carrying a newline used to land verbatim in
   the SVG text node (forged-line shape in any text extraction of the
   chart, and a blank/whitespace label rendered as nothing at all).
   Flatten whitespace; an empty category reads "(empty)". */
function flatLabel(text: string): string {
  const flat = collapseWhitespace(text) /* D192 */.trim();
  return flat || "(empty)";
}

/* loop87: width-aware truncation with an ellipsis. The old fixed
   16/18-char cuts had no ellipsis (silent loss), still overflowed
   the canvas for CJK titles/legends, and overlapped neighbouring
   axis labels when bands were narrow. Estimate: wide code points
   take the font size, others ~0.55em. */
function textWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    const cp = codePointAt(ch, 0) ?? 0;
    width += cp >= 0x2e80 ? fontSize : fontSize * 0.55;
  }
  return width;
}

function fitText(text: string, budgetPx: number, fontSize: number): string {
  if (textWidth(text, fontSize) <= budgetPx) return text;
  let out = "";
  for (const ch of text) {
    if (textWidth(out + ch, fontSize) + fontSize * 0.55 > budgetPx) break;
    out += ch;
  }
  return out + "…";
}

function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.floor(mathLog10(value));
  const base = 10 ** exp;
  const frac = value / base;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  const result = nice * base;
  /* loop87: niceCeil(1.7e308) overflowed to Infinity and every
     coordinate became NaN — cap at the value itself. */
  return Number.isFinite(result) ? result : value;
}

/* loop87: huge/tiny tick values printed in full (a 21-digit tick
   overflowed the left margin); compact exponential outside the
   readable range, plain formatNumber inside it (unchanged bytes
   for ordinary charts). */
function tickText(value: number): string {
  if (value !== 0 && (mathAbs(value) >= 1e9 || mathAbs(value) < 1e-4)) {
    return value.toExponential(2).replace(/\.?0+e/, "e");
  }
  return formatNumber(value);
}

interface Point {
  label: string;
  /** loop87: null = missing y. The slot stays (bar gap / broken
      line / skipped pie slice) instead of the category silently
      vanishing and the line connecting across the hole. */
  value: number | null;
  /** Numeric x (line charts scale by it; see axesBody). */
  xValue: number | null;
}

function chartPoints(table: DataTable, spec: ChartSpec): Point[] {
  columnOf(table, spec.x);
  const yColumn = columnOf(table, spec.y);
  if (yColumn.type !== "number") {
    throw new AnalysisError("chart-needs-number", `chart y column "${spec.y}" must be numeric, got ${yColumn.type}`);
  }
  const points: Point[] = [];
  let numeric = 0;
  for (const row of table.rows) {
    const y = row[spec.y];
    const value = typeof y === "number" && Number.isFinite(y) ? y : null;
    if (value !== null) numeric++;
    const x = row[spec.x];
    points.push({
      label: flatLabel(cellText(x ?? null)),
      value,
      xValue: typeof x === "number" && Number.isFinite(x) ? x : null,
    });
  }
  if (!numeric) throw new AnalysisError("chart-empty", "no numeric points to chart (all y values are empty)");
  if (points.length > 200) {
    throw new AnalysisError("chart-too-many", `chart has ${points.length} points, limit is 200 (aggregate or limit the table first)`);
  }
  return points;
}

export function renderChartSvg(table: DataTable, spec: ChartSpec): string {
  const points = chartPoints(table, spec);
  const width = 720;
  const height = 440;
  const rawTitle = spec.title?.replace(/\s+/g, " ").trim();
  const title = fitText(rawTitle || `${spec.y} by ${spec.x}`, width - 24, 16);
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif"><rect width="100%" height="100%" fill="#ffffff"/><text x="${width / 2}" y="28" font-size="16" text-anchor="middle" fill="#222222">${esc(title)}</text>`;
  if (spec.type === "pie") return head + pieBody(points, width, height) + "</svg>";
  const xColumn = columnOf(table, spec.x);
  return head + axesBody(points, spec, width, height, xColumn.type === "number") + "</svg>";
}

function axesBody(points: Point[], spec: ChartSpec, width: number, height: number, numericX: boolean): string {
  const left = 64;
  const right = 16;
  const top = 48;
  const bottom = 56;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  // 全负数据时顶格归 0（Fable B6 复核 P2）：否则网格顶线浮在 +1，
  // 柱子全在轴下、图面像空的。
  const rawMax = Math.max(...values, 0);
  const maxY = rawMax > 0 ? niceCeil(rawMax) : 0;
  const minY = Math.min(0, Math.min(...values));
  const allZero = maxY === 0 && minY === 0;
  const span = maxY - minY || 1;
  /* loop87: span overflowed (max 1e308, min -1e308) and yOf went
     NaN across the whole SVG. Halved arithmetic stays finite;
     ordinary ranges keep the exact old formula/bytes. */
  const yOf = Number.isFinite(span)
    ? (v: number) => top + plotH - ((v - minY) / span) * plotH
    : (v: number) => top + plotH - ((v / 2 - minY / 2) / (maxY / 2 - minY / 2)) * plotH;
  let out = "";
  // 网格＋y 刻度（5 档）。
  for (let i = 0; i <= 4; i++) {
    /* loop87: minY + span*i/4 overflowed the same way; the convex
       combination cannot (minY <= 0 <= maxY). All-zero data used to
       invent a 0..1 axis — now only the 0 line is labelled. */
    const value = allZero ? 0 : minY * (1 - i / 4) + maxY * (i / 4);
    const y = allZero ? yOf(0) - (plotH * i) / 4 : yOf(value);
    out += `<line x1="${left}" y1="${y}" x2="${left + plotW}" y2="${y}" stroke="#dddddd"/>`;
    if (!allZero || i === 0) {
      out += `<text x="${left - 8}" y="${y + 4}" font-size="11" text-anchor="end" fill="#555555">${esc(tickText(value))}</text>`;
    }
  }
  out += `<line x1="${left}" y1="${yOf(0)}" x2="${left + plotW}" y2="${yOf(0)}" stroke="#999999"/>`;
  const labelEvery = Math.max(1, mathCeil(points.length / 12));
  const shown = mathCeil(points.length / labelEvery);
  const labelBudget = (cx: number) =>
    clampRange(36, plotW / shown - 4, 2 * Math.min(cx, width - cx) - 4);
  const axisLabel = (point: Point, cx: number) =>
    `<text x="${toFixedOne(cx, 1)}" y="${top + plotH + 18}" font-size="11" text-anchor="middle" fill="#555555">${esc(fitText(point.label, labelBudget(cx), 11))}</text>`;
  if (spec.type === "bar") {
    const band = plotW / points.length;
    const barW = Math.max(2, band * 0.62);
    points.forEach((point, i) => {
      const cx = left + band * i + band / 2;
      if (point.value !== null) {
        const y0 = yOf(Math.max(0, point.value));
        const y1 = yOf(Math.min(0, point.value));
        /* loop87: a zero bar drew a 1px sliver indistinguishable
           from a tiny value; zero is now honestly zero-height,
           non-zero keeps the 1px visibility floor. */
        const barH = point.value === 0 ? 0 : Math.max(1, y1 - y0);
        out += `<rect x="${toFixedOne(cx - barW / 2, 1)}" y="${toFixedOne(y0, 1)}" width="${toFixedOne(barW, 1)}" height="${toFixedOne(barH, 1)}" fill="${PALETTE[i % PALETTE.length]}"/>`;
      }
      if (i % labelEvery === 0) out += axisLabel(point, cx);
    });
  } else {
    /* loop87: a numeric x column used to be plotted equidistant in
       row order (x=10,11,100 looked evenly spaced; unsorted rows
       zig-zagged). Numeric-x lines now sort by x and scale by x
       value; categorical x keeps row order and equal spacing. */
    const ordered = numericX
      ? [...points].sort((a, b) => (a.xValue ?? Infinity) - (b.xValue ?? Infinity))
      : points;
    const xValues = ordered.flatMap((p) => (p.xValue === null ? [] : [p.xValue]));
    const xMin = numericX && xValues.length ? Math.min(...xValues) : 0;
    const xMax = numericX && xValues.length ? Math.max(...xValues) : 0;
    const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;
    const xOf = (point: Point, i: number) => {
      if (!numericX || point.xValue === null) return left + stepX * i;
      if (xMax === xMin) return left + plotW / 2;
      const frac = Number.isFinite(xMax - xMin)
        ? (point.xValue - xMin) / (xMax - xMin)
        : (point.xValue / 2 - xMin / 2) / (xMax / 2 - xMin / 2);
      return left + frac * plotW;
    };
    // Segments break at missing y (loop87) instead of connecting
    // across the hole as if the value were interpolated.
    let segment: string[] = [];
    const flush = () => {
      if (segment.length > 1) {
        out += `<polyline points="${segment.join(" ")}" fill="none" stroke="${PALETTE[0]}" stroke-width="2"/>`;
      }
      segment = [];
    };
    ordered.forEach((point, i) => {
      if (point.value === null || (numericX && point.xValue === null)) {
        flush();
        return;
      }
      segment.push(`${toFixedOne(xOf(point, i), 1)},${toFixedOne(yOf(point.value), 1)}`);
    });
    flush();
    ordered.forEach((point, i) => {
      const x = xOf(point, i);
      if (point.value !== null && !(numericX && point.xValue === null)) {
        out += `<circle cx="${toFixedOne(x, 1)}" cy="${toFixedOne(yOf(point.value), 1)}" r="3" fill="${PALETTE[0]}"/>`;
      }
      if (i % labelEvery === 0) out += axisLabel(point, x);
    });
  }
  return out;
}

function pieBody(points: Point[], width: number, height: number): string {
  const present = points.filter((p): p is Point & { value: number } => p.value !== null);
  const negatives = present.filter((p) => p.value < 0);
  if (negatives.length) {
    throw new AnalysisError("chart-pie-negative", "pie chart values must not be negative");
  }
  const maxValue = Math.max(...present.map((p) => p.value));
  if (maxValue <= 0) throw new AnalysisError("chart-empty", "pie chart total is zero");
  /* loop87: same-name slices merge (a pie is parts of a whole; the
     legend used to list "A" twice with split shares), and shares
     are computed on max-scaled values so 1e308+1e308 no longer
     overflows the total to Infinity and zeroes every slice. */
  const merged: { label: string; scaled: number }[] = [];
  const byLabel = new Map<string, { label: string; scaled: number }>();
  for (const point of present) {
    const existing = byLabel.get(point.label);
    if (existing) existing.scaled += point.value / maxValue;
    else {
      const entry = { label: point.label, scaled: point.value / maxValue };
      byLabel.set(point.label, entry);
      merged.push(entry);
    }
  }
  const total = merged.reduce((a, p) => a + p.scaled, 0);
  const cx = width / 2 - 90;
  const cy = height / 2 + 16;
  const r = Math.min(150, height / 2 - 60);
  /* loop87: the last slice must not reuse the first slice's colour
     when the palette wraps (11th slice was indistinguishable from
     the 1st across the seam). */
  const colorOf = (i: number) =>
    i === merged.length - 1 && i > 0 && i % PALETTE.length === 0
      ? PALETTE[1]
      : PALETTE[i % PALETTE.length];
  let angle = -Math.PI / 2;
  let out = "";
  merged.forEach((point, i) => {
    const frac = point.scaled / total;
    const sweep = frac * Math.PI * 2;
    const x1 = cx + r * mathCos(angle);
    const y1 = cy + r * mathSin(angle);
    const x2 = cx + r * mathCos(angle + sweep);
    const y2 = cy + r * mathSin(angle + sweep);
    const large = sweep > Math.PI ? 1 : 0;
    if (frac >= 1) {
      /* loop87: one non-zero slice among zeroes drew a full-turn
         arc (start == end), which renders as nothing — the pie
         vanished. A whole pie is a circle. */
      out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${colorOf(i)}"/>`;
    } else if (frac > 0) {
      out += `<path d="M ${cx} ${cy} L ${toFixedOne(x1, 1)} ${toFixedOne(y1, 1)} A ${r} ${r} 0 ${large} 1 ${toFixedOne(x2, 1)} ${toFixedOne(y2, 1)} Z" fill="${colorOf(i)}"/>`;
    }
    angle += sweep;
  });
  // 图例（右列）：放不下时最后一个槽位明示剩余条数，不静默丢条目。
  const legendCapacity = Math.max(1, Math.floor((height - 20 - 70) / 20) + 1);
  const legendPoints = merged.length > legendCapacity ? merged.slice(0, legendCapacity - 1) : merged;
  legendPoints.forEach((point, i) => {
    const y = 70 + i * 20;
    const pctValue = (point.scaled / total) * 100;
    /* loop87: a real but tiny slice read "0.0%" (looked absent);
       it now reads "<0.1%". Legend labels fit the column width
       with an ellipsis instead of running off the canvas. */
    const pct = pctValue > 0 && pctValue < 0.05 ? "<0.1" : toFixedOne(pctValue, 1);
    const label = fitText(point.label, 192 - 52, 11);
    out += `<rect x="${width - 210}" y="${y - 10}" width="12" height="12" fill="${colorOf(i)}"/><text x="${width - 192}" y="${y + 1}" font-size="11" fill="#333333">${esc(`${label} ${pct}%`)}</text>`;
  });
  if (legendPoints.length < merged.length) {
    const y = 70 + legendPoints.length * 20;
    out += `<text x="${width - 192}" y="${y + 1}" font-size="11" fill="#555555">+${merged.length - legendPoints.length} more</text>`;
  }
  return out;
}
