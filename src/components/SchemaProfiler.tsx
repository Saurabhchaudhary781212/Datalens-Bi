import React, { useMemo } from "react";
import type { DataRow, DatasetSchema } from "../types/bi";
import { computeColumnProfiles, formatMetricValue } from "../utils/chartBuilder";

interface SchemaProfilerProps {
  rows: DataRow[];
  schema: DatasetSchema;
  renameMap: Array<{ original: string; normalized: string }>;
  onAskAboutColumn: (columnName: string) => void;
}

export const SchemaProfiler: React.FC<SchemaProfilerProps> = ({
  rows,
  schema,
  renameMap,
  onAskAboutColumn,
}) => {
  const profiles = useMemo(
    () => computeColumnProfiles(rows, schema, renameMap),
    [rows, schema, renameMap]
  );

  const avgCompleteness = useMemo(() => {
    if (profiles.length === 0) return 100;
    const sum = profiles.reduce((acc, p) => acc + p.completenessPct, 0);
    return Math.round((sum / profiles.length) * 10) / 10;
  }, [profiles]);

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Fields
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {profiles.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Numeric Measures
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {schema.numeric.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Categorical Dimensions
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {schema.categorical.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Avg Completeness
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {avgCompleteness}%
          </div>
        </div>
      </section>

      {/* Automated Profiler Table */}
      <section className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Automated Schema &amp; Statistical Profiler
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Inspect normalized SQL field mappings, completeness, distributions, and click any field to query it directly.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600 dark:text-slate-300">
                  Original Header
                </th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600 dark:text-slate-300">
                  Normalized Field
                </th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600 dark:text-slate-300">
                  Type
                </th>
                <th className="px-4 py-2.5 text-right font-semibold text-slate-600 dark:text-slate-300">
                  Unique
                </th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600 dark:text-slate-300">
                  Completeness
                </th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600 dark:text-slate-300">
                  Distribution &amp; Range
                </th>
                <th className="px-4 py-2.5 text-right font-semibold text-slate-600 dark:text-slate-300">
                  Quick Query
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {profiles.map((col) => {
                const histMax =
                  col.histogram && col.histogram.length > 0
                    ? Math.max(...col.histogram, 1)
                    : 1;

                return (
                  <tr
                    key={col.normalized}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {col.original}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {col.normalized}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {col.type === "numeric" ? "Numeric" : "Category"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {col.uniqueCount.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              col.completenessPct >= 95
                                ? "bg-emerald-600"
                                : col.completenessPct >= 75
                                ? "bg-amber-500"
                                : "bg-red-600"
                            }`}
                            style={{ width: `${col.completenessPct}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {col.completenessPct}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[230px]">
                      {col.type === "numeric" && col.histogram ? (
                        <div className="flex items-center gap-3">
                          <div
                            className="flex items-end gap-0.5 h-6 w-20 shrink-0"
                            aria-label="Value distribution histogram"
                          >
                            {col.histogram.map((count, i) => (
                              <div
                                key={i}
                                className="flex-1 bg-blue-600/80 dark:bg-blue-500/80 rounded-t-[2px]"
                                style={{
                                  height: `${Math.max(12, Math.round((count / histMax) * 100))}%`,
                                }}
                              />
                            ))}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            Min {formatMetricValue(col.min)} · Avg{" "}
                            {formatMetricValue(col.mean)} · Max{" "}
                            {formatMetricValue(col.max)}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                          {col.topValues && col.topValues.length > 0
                            ? col.topValues
                                .map((t) => `${t.label} (${t.count})`)
                                .join(" · ")
                            : "—"}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onAskAboutColumn(col.normalized)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                      >
                        Analyze
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
