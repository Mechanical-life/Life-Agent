export {
  AnalysisError,
  ANALYSIS_LIMITS,
  parseDelimited,
  parseJsonTable,
  parseTableFile,
  columnOf,
  type CellValue,
  type ColumnType,
  type DataColumn,
  type DataTable,
} from "./table.js";
export {
  profileTable,
  aggregateTable,
  medianOf,
  minOf,
  maxOf,
  stdOf,
  formatNumber,
  cellText,
  type ColumnProfile,
  type TableProfile,
  type FilterOp,
  type AnalysisFilter,
  type MetricFn,
  type AnalysisMetric,
  type AggregateSpec,
} from "./stats.js";
export { renderChartSvg, type ChartSpec } from "./chart.js";
export {
  buildXlsx,
  buildDocx,
  buildPptx,
  DOC_TABLE_ROW_CAP,
  type DocxReport,
  type PptxReport,
} from "./office.js";
