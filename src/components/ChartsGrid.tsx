import React, { useState } from "react";
import { Maximize2, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  AggregationMode,
  ChartInsights,
  ChartOverrides,
  CrossFilterSelection,
  DashboardCharts,
  DatasetSchema,
} from "../types/bi";
import { formatMetricValue, formatTitle } from "../utils/chartBuilder";

interface ChartsGridProps {
  charts: DashboardCharts;
  insights: ChartInsights;
  schema: DatasetSchema;
  overrides: ChartOverrides;
  onOverridesChange: (next: ChartOverrides) => void;
  crossFilter: CrossFilterSelection | null;
  onCrossFilter: (selection: CrossFilterSelection) => void;
  isDark: boolean;
  isLoadingAi?: boolean;
}

type ExpandedChartKey = "bar" | "line" | "pie" | "scatter" | null;

const CHART_PALETTE = [
  "#38bdf8",
  "#3b82f6",
  "#10b981",
  "#8b5cf6",
  "#f59e0b",
  "#06b6d4",
  "#ec4899",
];

function compactNumberFormatter(val: unknown): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? "");
  if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num * 100) / 100);
}

export const ChartsGrid: React.FC<ChartsGridProps> = ({
  charts,
  insights,
  schema,
  overrides,
  onOverridesChange,
  crossFilter,
  onCrossFilter,
  isDark,
  isLoadingAi = false,
}) => {
  const [expandedChart, setExpandedChart] = useState<ExpandedChartKey>(null);
  const [lineStyle, setLineStyle] = useState<"area" | "line">("area");

  const gridColor = isDark
    ? "rgba(148, 163, 184, 0.12)"
    : "rgba(15, 23, 42, 0.07)";
  const tickColor = isDark ? "#94a3b8" : "#64748b";
  const tooltipStyle: React.CSSProperties = {
    backgroundColor: isDark ? "rgba(9, 14, 26, 0.94)" : "rgba(255, 255, 255, 0.96)",
    border: isDark ? "1px solid rgba(56, 189, 248, 0.25)" : "1px solid #dbe4f0",
    borderRadius: "10px",
    color: isDark ? "#f8fafc" : "#0f172a",
    fontSize: "12px",
    fontVariantNumeric: "tabular-nums",
    backdropFilter: "blur(8px)",
    boxShadow: isDark
      ? "0 12px 32px rgba(0, 0, 0, 0.45)"
      : "0 10px 26px rgba(15, 23, 42, 0.10)",
  };

  const selectClass =
    "px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500 max-w-[130px] truncate cursor-pointer transition-colors";

  const cardClass =
    "group relative rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-5 flex flex-col transition-all duration-200 hover:border-sky-400/50 dark:hover:border-sky-500/40";

  const categoricalOptions = schema.categorical.slice(0, 12);
  const numericOptions = schema.numeric.slice(0, 16);

  const renderBarChart = (heightClass: string) => {
    if (!charts.bar || charts.bar.data.length === 0) {
      return (
        <div
          className={`${heightClass} flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg`}
        >
          Not enough numeric or categorical values for a bar chart.
        </div>
      );
    }

    const activeCatCol = charts.bar.xKey;
    return (
      <div className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={charts.bar.data}
            margin={{ top: 10, right: 14, left: 4, bottom: 10 }}
          >
            <defs>
              {CHART_PALETTE.map((hex, i) => (
                <linearGradient
                  key={`bar-grad-${i}`}
                  id={`barGrad-${i}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={hex} stopOpacity={0.95} />
                  <stop offset="100%" stopColor={hex} stopOpacity={0.55} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
            <XAxis
              dataKey={charts.bar.xKey}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={compactNumberFormatter}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              cursor={{
                fill: isDark ? "rgba(56, 189, 248, 0.06)" : "rgba(37, 99, 235, 0.05)",
              }}
              formatter={(value) => [
                formatMetricValue(Number(value)),
                formatTitle(charts.bar!.yKey),
              ]}
            />
            <Bar
              dataKey={charts.bar.yKey}
              radius={[6, 6, 0, 0]}
              maxBarSize={54}
              className={charts.bar.canCrossFilter ? "cursor-pointer" : ""}
              onClick={(_entry, idx) => {
                if (!charts.bar?.canCrossFilter) return;
                const row = charts.bar.data[idx];
                const val = row?.[activeCatCol];
                if (val !== undefined && val !== null) {
                  onCrossFilter({ column: activeCatCol, value: String(val) });
                }
              }}
            >
              {charts.bar.data.map((entry, idx) => {
                const entryVal = String(entry[activeCatCol] ?? "");
                const isSelected =
                  crossFilter &&
                  crossFilter.column === activeCatCol &&
                  crossFilter.value === entryVal;
                const isDimmed =
                  crossFilter &&
                  crossFilter.column === activeCatCol &&
                  crossFilter.value !== entryVal;
                return (
                  <Cell
                    key={`bar-cell-${idx}`}
                    fill={`url(#barGrad-${idx % CHART_PALETTE.length})`}
                    fillOpacity={isDimmed ? 0.25 : 1}
                    stroke={isSelected ? (isDark ? "#e0f2fe" : "#0f172a") : "none"}
                    strokeWidth={isSelected ? 2 : 0}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  };

  const renderLineOrAreaChart = (heightClass: string) => {
    if (!charts.line || charts.line.data.length === 0) {
      return (
        <div
          className={`${heightClass} flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg`}
        >
          Not enough sequential or multi-metric records for a trend chart.
        </div>
      );
    }

    if (lineStyle === "area") {
      return (
        <div className={`${heightClass} w-full`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={charts.line.data}
              margin={{ top: 10, right: 14, left: 4, bottom: 10 }}
            >
              <defs>
                {charts.line.series.map((s, idx) => {
                  const strokeHex = idx === 0 ? "#38bdf8" : "#10b981";
                  return (
                    <linearGradient
                      key={`area-grad-${s.key}`}
                      id={`areaGrad-${idx}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor={strokeHex} stopOpacity={0.38} />
                      <stop offset="95%" stopColor={strokeHex} stopOpacity={0.02} />
                    </linearGradient>
                  );
                })}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey={charts.line.xKey}
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={{ stroke: gridColor }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={compactNumberFormatter}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value, name) => [
                  formatMetricValue(Number(value)),
                  String(name),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              {charts.line.series.map((s, idx) => {
                const strokeHex = idx === 0 ? "#38bdf8" : "#10b981";
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={strokeHex}
                    strokeWidth={2.5}
                    fill={`url(#areaGrad-${idx})`}
                    dot={{ r: 3, strokeWidth: 2, fill: strokeHex }}
                    activeDot={{ r: 5 }}
                  />
                );
              })}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );
    }

    return (
      <div className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={charts.line.data}
            margin={{ top: 10, right: 14, left: 4, bottom: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
            <XAxis
              dataKey={charts.line.xKey}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={compactNumberFormatter}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => [
                formatMetricValue(Number(value)),
                String(name),
              ]}
            />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
            {charts.line.series.map((s, idx) => {
              const strokeHex = idx === 0 ? "#38bdf8" : "#10b981";
              return (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={strokeHex}
                  strokeWidth={2.5}
                  dot={{ r: 3.5, strokeWidth: 2 }}
                  activeDot={{ r: 5.5 }}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  };

  const renderPieChart = (heightClass: string, large = false) => {
    if (!charts.pie || charts.pie.data.length === 0) {
      return (
        <div
          className={`${heightClass} flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg`}
        >
          Not enough categorical or bracketed data for a share chart.
        </div>
      );
    }
    const pieCat = charts.pie.categoryCol;
    const totalCount = charts.pie.data.reduce((sum, d) => sum + d.value, 0);
    const activeSlice =
      pieCat && crossFilter && crossFilter.column === pieCat
        ? charts.pie.data.find((d) => d.name === crossFilter.value)
        : null;

    return (
      <div className={`${heightClass} w-full relative`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={charts.pie.data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="46%"
              innerRadius={large ? 86 : 58}
              outerRadius={large ? 132 : 86}
              paddingAngle={3}
              cornerRadius={4}
              className={charts.pie.canCrossFilter ? "cursor-pointer" : ""}
              onClick={(entry) => {
                if (!charts.pie?.canCrossFilter || !pieCat) return;
                const val = entry?.name;
                if (val !== undefined && val !== null) {
                  onCrossFilter({ column: pieCat, value: String(val) });
                }
              }}
            >
              {charts.pie.data.map((entry, idx) => {
                const isSelected =
                  pieCat &&
                  crossFilter &&
                  crossFilter.column === pieCat &&
                  crossFilter.value === entry.name;
                const isDimmed =
                  pieCat &&
                  crossFilter &&
                  crossFilter.column === pieCat &&
                  crossFilter.value !== entry.name;
                return (
                  <Cell
                    key={`pie-cell-${idx}`}
                    fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                    fillOpacity={isDimmed ? 0.28 : 1}
                    stroke={isSelected ? (isDark ? "#ffffff" : "#0f172a") : "none"}
                    strokeWidth={isSelected ? 2 : 0}
                  />
                );
              })}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name, item) => {
                const share = item?.payload?.share;
                return [
                  `${Number(value).toLocaleString()} (${share}%)`,
                  String(name),
                ];
              }}
            />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
          </PieChart>
        </ResponsiveContainer>

        {/* Centered Donut Readout */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-7">
          <div className="text-center">
            <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {activeSlice
                ? `${activeSlice.share}%`
                : totalCount.toLocaleString()}
            </div>
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 max-w-[84px] truncate">
              {activeSlice ? activeSlice.name : "Total"}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderScatterChart = (heightClass: string) => {
    if (!charts.scatter || charts.scatter.data.length === 0) {
      return (
        <div
          className={`${heightClass} flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg`}
        >
          Requires at least two varying numeric columns for a correlation plot.
        </div>
      );
    }
    return (
      <div className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 14, left: 4, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
            <XAxis
              type="number"
              dataKey={charts.scatter.xKey}
              name={formatTitle(charts.scatter.xKey)}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
              tickFormatter={compactNumberFormatter}
            />
            <YAxis
              type="number"
              dataKey={charts.scatter.yKey}
              name={formatTitle(charts.scatter.yKey)}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={compactNumberFormatter}
            />
            <Tooltip
              cursor={{ strokeDasharray: "3 3", stroke: "#38bdf8" }}
              contentStyle={tooltipStyle}
              formatter={(value, name) => [
                formatMetricValue(Number(value)),
                String(name),
              ]}
            />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
            {charts.scatter.groups.map((grp, idx) => {
              const groupRows = charts.scatter!.data.filter(
                (d) => String(d[charts.scatter!.groupKey ?? "group"]) === grp
              );
              return (
                <Scatter
                  key={grp}
                  name={grp}
                  data={groupRows}
                  fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                  fillOpacity={0.82}
                />
              );
            })}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. Bar Chart */}
        <motion.article
          data-chart-export="bar"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className={cardClass}
        >
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {charts.bar ? charts.bar.title : "Category Comparison (Bar)"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {charts.bar?.reason || "Compare values across categories."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpandedChart("bar")}
              className="p-1.5 rounded-md text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Expand bar chart"
              title="Expand chart"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {categoricalOptions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <select
                aria-label="Bar chart category"
                value={overrides.barCategory || charts.bar?.xKey || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, barCategory: e.target.value })
                }
                className={selectClass}
              >
                {categoricalOptions.map((c) => (
                  <option key={c} value={c}>
                    By: {formatTitle(c)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Bar chart aggregation"
                value={overrides.barAgg || charts.bar?.agg || "avg"}
                onChange={(e) =>
                  onOverridesChange({
                    ...overrides,
                    barAgg: e.target.value as AggregationMode,
                  })
                }
                className={selectClass}
              >
                <option value="avg">Avg</option>
                <option value="sum">Sum</option>
                <option value="max">Max</option>
                <option value="count">Count</option>
              </select>

              {(overrides.barAgg || charts.bar?.agg) !== "count" &&
                numericOptions.length > 0 && (
                  <select
                    aria-label="Bar chart metric"
                    value={overrides.barMetric || charts.bar?.yKey || ""}
                    onChange={(e) =>
                      onOverridesChange({ ...overrides, barMetric: e.target.value })
                    }
                    className={selectClass}
                  >
                    {numericOptions.map((m) => (
                      <option key={m} value={m}>
                        {formatTitle(m)}
                      </option>
                    ))}
                  </select>
                )}
            </div>
          )}

          {renderBarChart("h-[260px]")}

          <p
            className={`mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs leading-relaxed text-slate-600 dark:text-slate-300 ${
              isLoadingAi ? "opacity-60" : ""
            }`}
          >
            {insights.chartNotes.bar}
          </p>
        </motion.article>

        {/* 2. Trend / Area Chart */}
        <motion.article
          data-chart-export="line"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04 }}
          className={cardClass}
        >
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {charts.line ? charts.line.title : "Trend & Multi-Metric View"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {charts.line?.reason || "Compare metrics across segments or order."}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <div className="inline-flex rounded-md p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setLineStyle("area")}
                  className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors cursor-pointer ${
                    lineStyle === "area"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  Area
                </button>
                <button
                  type="button"
                  onClick={() => setLineStyle("line")}
                  className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors cursor-pointer ${
                    lineStyle === "line"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  Line
                </button>
              </div>
              <button
                type="button"
                onClick={() => setExpandedChart("line")}
                className="p-1.5 rounded-md text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Expand trend chart"
                title="Expand chart"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {categoricalOptions.length > 0 && numericOptions.length >= 2 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <select
                aria-label="Trend chart category"
                value={overrides.lineCategory || charts.line?.xKey || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, lineCategory: e.target.value })
                }
                className={selectClass}
              >
                {categoricalOptions.map((c) => (
                  <option key={c} value={c}>
                    By: {formatTitle(c)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Trend chart primary metric"
                value={overrides.lineMetric1 || charts.line?.series[0]?.key || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, lineMetric1: e.target.value })
                }
                className={selectClass}
              >
                {numericOptions.map((m) => (
                  <option key={m} value={m}>
                    1: {formatTitle(m)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Trend chart secondary metric"
                value={overrides.lineMetric2 || charts.line?.series[1]?.key || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, lineMetric2: e.target.value })
                }
                className={selectClass}
              >
                {numericOptions.map((m) => (
                  <option key={m} value={m}>
                    2: {formatTitle(m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {renderLineOrAreaChart("h-[260px]")}

          <p
            className={`mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs leading-relaxed text-slate-600 dark:text-slate-300 ${
              isLoadingAi ? "opacity-60" : ""
            }`}
          >
            {insights.chartNotes.line}
          </p>
        </motion.article>

        {/* 3. Donut Composition Chart */}
        <motion.article
          data-chart-export="pie"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          className={cardClass}
        >
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {charts.pie ? charts.pie.title : "Segment Composition"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {charts.pie?.reason || "Show part-to-whole composition."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpandedChart("pie")}
              className="p-1.5 rounded-md text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Expand composition chart"
              title="Expand chart"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {categoricalOptions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <select
                aria-label="Composition chart category"
                value={overrides.pieCategory || charts.pie?.categoryCol || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, pieCategory: e.target.value })
                }
                className={selectClass}
              >
                {categoricalOptions.map((c) => (
                  <option key={c} value={c}>
                    Segment: {formatTitle(c)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {renderPieChart("h-[260px]")}

          <p
            className={`mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs leading-relaxed text-slate-600 dark:text-slate-300 ${
              isLoadingAi ? "opacity-60" : ""
            }`}
          >
            {insights.chartNotes.pie}
          </p>
        </motion.article>

        {/* 4. Scatter Correlation Chart */}
        <motion.article
          data-chart-export="scatter"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          className={cardClass}
        >
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {charts.scatter ? charts.scatter.title : "Correlation Analysis (Scatter)"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {charts.scatter?.reason ||
                  "Check relationship between two numeric fields."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpandedChart("scatter")}
              className="p-1.5 rounded-md text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Expand scatter chart"
              title="Expand chart"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {numericOptions.length >= 2 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <select
                aria-label="Scatter chart X axis"
                value={overrides.scatterX || charts.scatter?.xKey || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, scatterX: e.target.value })
                }
                className={selectClass}
              >
                {numericOptions.map((m) => (
                  <option key={m} value={m}>
                    X: {formatTitle(m)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Scatter chart Y axis"
                value={overrides.scatterY || charts.scatter?.yKey || ""}
                onChange={(e) =>
                  onOverridesChange({ ...overrides, scatterY: e.target.value })
                }
                className={selectClass}
              >
                {numericOptions.map((m) => (
                  <option key={m} value={m}>
                    Y: {formatTitle(m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {renderScatterChart("h-[260px]")}

          <p
            className={`mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs leading-relaxed text-slate-600 dark:text-slate-300 ${
              isLoadingAi ? "opacity-60" : ""
            }`}
          >
            {insights.chartNotes.scatter}
          </p>
        </motion.article>
      </div>

      {/* Expanded Full-Focus Chart Modal */}
      <AnimatePresence>
        {expandedChart && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setExpandedChart(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 glass-surface p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {expandedChart === "bar" && (charts.bar?.title || "Bar Chart")}
                    {expandedChart === "line" && (charts.line?.title || "Trend Chart")}
                    {expandedChart === "pie" && (charts.pie?.title || "Composition Chart")}
                    {expandedChart === "scatter" &&
                      (charts.scatter?.title || "Scatter Plot")}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {expandedChart === "bar" && insights.chartNotes.bar}
                    {expandedChart === "line" && insights.chartNotes.line}
                    {expandedChart === "pie" && insights.chartNotes.pie}
                    {expandedChart === "scatter" && insights.chartNotes.scatter}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedChart(null)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  aria-label="Close expanded chart"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {expandedChart === "bar" && renderBarChart("h-[420px]")}
              {expandedChart === "line" && renderLineOrAreaChart("h-[420px]")}
              {expandedChart === "pie" && renderPieChart("h-[420px]", true)}
              {expandedChart === "scatter" && renderScatterChart("h-[420px]")}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
