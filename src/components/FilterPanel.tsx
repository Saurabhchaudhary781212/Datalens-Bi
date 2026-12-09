import React from "react";
import { RotateCcw } from "lucide-react";
import type { DataRow, DatasetSchema, FilterState } from "../types/bi";
import { formatTitle } from "../utils/chartBuilder";

interface FilterPanelProps {
  rows: DataRow[];
  schema: DatasetSchema;
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onReset: () => void;
}

export const FilterPanel: React.FC<FilterPanelProps> = ({
  rows,
  schema,
  filters,
  onChange,
  onReset,
}) => {
  const categoricalCols = schema.categorical.slice(0, 6).filter((col) => {
    const uniq = new Set<string>();
    for (const r of rows) {
      const v = r[col];
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        uniq.add(String(v));
      }
      if (uniq.size > 25) return false;
    }
    return uniq.size >= 2;
  });

  const numericCols = schema.numeric.slice(0, 4).filter((col) => {
    let min = Infinity;
    let max = -Infinity;
    for (const r of rows) {
      const v = r[col];
      if (typeof v === "number" && Number.isFinite(v)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    return min < max && Number.isFinite(min) && Number.isFinite(max);
  });

  const toggleCategoryValue = (col: string, value: string) => {
    const current = filters.categorical[col] ?? [];
    const nextValues = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    onChange({
      ...filters,
      categorical: {
        ...filters.categorical,
        [col]: nextValues,
      },
    });
  };

  const getNumericBounds = (col: string): { min: number; max: number } => {
    let min = Infinity;
    let max = -Infinity;
    for (const r of rows) {
      const v = r[col];
      if (typeof v === "number" && Number.isFinite(v)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 0, max: 0 };
    }
    return { min, max };
  };

  const toggleNumericRange = (col: string, enabled: boolean) => {
    const bounds = getNumericBounds(col);
    const prev = filters.numeric[col];
    onChange({
      ...filters,
      numeric: {
        ...filters.numeric,
        [col]: {
          enabled,
          min: prev ? prev.min : bounds.min,
          max: prev ? prev.max : bounds.max,
        },
      },
    });
  };

  const updateNumericBound = (
    col: string,
    bound: "min" | "max",
    rawValue: string
  ) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    const bounds = getNumericBounds(col);
    const prev = filters.numeric[col] ?? {
      enabled: true,
      min: bounds.min,
      max: bounds.max,
    };
    onChange({
      ...filters,
      numeric: {
        ...filters.numeric,
        [col]: {
          ...prev,
          enabled: true,
          [bound]: parsed,
        },
      },
    });
  };

  return (
    <section
      aria-label="Dataset Filters"
      className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-5"
    >
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Dataset Filters
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Narrow the active slice before running queries or inspecting charts.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Filters
        </button>
      </div>

      {categoricalCols.length === 0 && numericCols.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 pt-4">
          No filterable categorical or numeric ranges detected in this dataset.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-4">
          {categoricalCols.map((col) => {
            const values = Array.from(
              new Set(
                rows
                  .map((r) => r[col])
                  .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
                  .map((v) => String(v))
              )
            ).sort();
            const selected = filters.categorical[col] ?? [];

            return (
              <div key={col} className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {formatTitle(col)}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {values.map((val) => {
                    const active = selected.includes(val);
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => toggleCategoryValue(col, val)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {numericCols.map((col) => {
            const bounds = getNumericBounds(col);
            const state = filters.numeric[col] ?? {
              enabled: false,
              min: bounds.min,
              max: bounds.max,
            };

            return (
              <div key={col} className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.enabled}
                    onChange={(e) => toggleNumericRange(col, e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                  />
                  <span>{formatTitle(col)} Range</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Min
                    </span>
                    <input
                      type="number"
                      value={state.min}
                      min={bounds.min}
                      max={bounds.max}
                      step="any"
                      disabled={!state.enabled}
                      onChange={(e) => updateNumericBound(col, "min", e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Max
                    </span>
                    <input
                      type="number"
                      value={state.max}
                      min={bounds.min}
                      max={bounds.max}
                      step="any"
                      disabled={!state.enabled}
                      onChange={(e) => updateNumericBound(col, "max", e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
