export type DataRow = Record<string, string | number | null>;

export interface DatasetSchema {
  rows: number;
  columns: string[];
  numeric: string[];
  categorical: string[];
  columnAliases: Record<string, string>;
  sampleRows?: DataRow[];
}

export interface ParsedDataset {
  id: string;
  name: string;
  fileType: "csv" | "excel" | "json" | "xml" | "url" | "paste" | "sample";
  encodingOrSheet: string;
  sheetNames?: string[];
  activeSheet?: string;
  rows: DataRow[];
  schema: DatasetSchema;
  renameMap: Array<{ original: string; normalized: string }>;
}

export interface KpiCardData {
  id: string;
  label: string;
  value: string;
  detail: string;
}

export type AggregationMode = "avg" | "sum" | "count" | "max";

export interface ChartOverrides {
  barCategory?: string;
  barMetric?: string;
  barAgg?: AggregationMode;
  lineCategory?: string;
  lineMetric1?: string;
  lineMetric2?: string;
  pieCategory?: string;
  scatterX?: string;
  scatterY?: string;
}

export interface BarChartModel {
  title: string;
  reason: string;
  xKey: string;
  yKey: string;
  agg: AggregationMode;
  canCrossFilter: boolean;
  data: Array<Record<string, string | number>>;
}

export interface LineChartModel {
  title: string;
  reason: string;
  xKey: string;
  series: Array<{ key: string; label: string; color: string }>;
  data: Array<Record<string, string | number>>;
}

export interface PieChartModel {
  title: string;
  reason: string;
  categoryCol: string | null;
  canCrossFilter: boolean;
  data: Array<{ name: string; value: number; share: number }>;
}

export interface ScatterChartModel {
  title: string;
  reason: string;
  xKey: string;
  yKey: string;
  groupKey?: string;
  groups: string[];
  data: Array<Record<string, string | number>>;
}

export interface DashboardCharts {
  bar: BarChartModel | null;
  line: LineChartModel | null;
  pie: PieChartModel | null;
  scatter: ScatterChartModel | null;
}

export interface ChartInsights {
  overallSummary: string;
  trendInsights: string[];
  followUpQuestions?: string[];
  chartNotes: {
    bar: string;
    line: string;
    pie: string;
    scatter: string;
  };
  source: "gemini" | "local";
}

export interface QueryTimings {
  aiSqlMs: number;
  sqlExecMs: number;
  repaired: boolean;
}

export interface QueryHistoryItem {
  id: string;
  question: string;
  sql: string;
  queryType: string;
  querySource: string;
  detectedLanguage: string;
  plainIntent: string;
  rowCount: number;
  timestamp: string;
  blocked?: boolean;
  error?: string;
}

export interface PinnedQueryItem {
  id: string;
  title: string;
  question: string;
  pinnedAt: string;
}

export interface CrossFilterSelection {
  column: string;
  value: string;
}

export interface FilterState {
  categorical: Record<string, string[]>;
  numeric: Record<string, { enabled: boolean; min: number; max: number }>;
}

export interface ColumnProfile {
  original: string;
  normalized: string;
  type: "numeric" | "categorical";
  nonNullCount: number;
  missingCount: number;
  completenessPct: number;
  uniqueCount: number;
  min?: number;
  median?: number;
  mean?: number;
  max?: number;
  histogram?: number[];
  topValues?: Array<{ label: string; count: number }>;
}
