import React, { useMemo, useState } from "react";
import { ArrowUpDown, Download, FileSpreadsheet, FileText, Search } from "lucide-react";
import type { DataRow } from "../types/bi";
import { formatMetricValue, formatTitle } from "../utils/chartBuilder";

interface DataTableExplorerProps {
  rows: DataRow[];
  columns: string[];
  numericColumns: string[];
  title?: string;
  subtitle?: string;
  onDownloadCsv: () => void;
  onDownloadExcel: () => void;
  onDownloadHtml?: () => void;
  onDownloadPdf?: () => void;
  isExportingPdf?: boolean;
  maxPreviewRows?: number;
}

export const DataTableExplorer: React.FC<DataTableExplorerProps> = ({
  rows,
  columns,
  numericColumns,
  title = "Data Explorer",
  subtitle,
  onDownloadCsv,
  onDownloadExcel,
  onDownloadHtml,
  onDownloadPdf,
  isExportingPdf = false,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const numericSet = useMemo(() => new Set(numericColumns), [numericColumns]);

  const filteredAndSorted = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    let result = rows;
    if (query) {
      result = rows.filter((row) =>
        columns.some((col) => {
          const val = row[col];
          return val !== null && val !== undefined && String(val).toLowerCase().includes(query);
        })
      );
    }
    if (sortCol) {
      result = [...result].sort((a, b) => {
        const va = a[sortCol];
        const vb = b[sortCol];
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === "number" && typeof vb === "number") {
          return sortDir === "asc" ? va - vb : vb - va;
        }
        const sa = String(va).toLowerCase();
        const sb = String(vb).toLowerCase();
        if (sa < sb) return sortDir === "asc" ? -1 : 1;
        if (sa > sb) return sortDir === "asc" ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [rows, columns, searchTerm, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows = filteredAndSorted.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
    setPage(1);
  };

  return (
    <section className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface overflow-hidden">
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {subtitle ||
              `${filteredAndSorted.length.toLocaleString()} matching rows across ${columns.length} columns`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Search table rows..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-48"
            />
          </div>

          <button
            type="button"
            onClick={onDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={onDownloadExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>

          {onDownloadHtml && (
            <button
              type="button"
              onClick={onDownloadHtml}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              HTML Report
            </button>
          )}

          {onDownloadPdf && (
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={onDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-sky-500 text-white hover:from-blue-500 hover:to-sky-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {isExportingPdf ? "Building PDF..." : "PDF Report"}
            </button>
          )}
        </div>
      </div>

      {visibleRows.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No records match your current search or filters.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                {columns.map((col) => {
                  const isNumeric = numericSet.has(col);
                  return (
                    <th
                      key={col}
                      onClick={() => handleSort(col)}
                      className={`px-4 py-2.5 font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap hover:text-slate-900 dark:hover:text-white ${
                        isNumeric ? "text-right" : "text-left"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>{formatTitle(col)}</span>
                        <ArrowUpDown className="w-3 h-3 opacity-45" />
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {visibleRows.map((row, idx) => (
                <tr
                  key={idx}
                  className="h-10 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {columns.map((col) => {
                    const val = row[col];
                    const isNum = typeof val === "number" && Number.isFinite(val);
                    return (
                      <td
                        key={col}
                        className={`px-4 py-2 whitespace-nowrap text-slate-700 dark:text-slate-200 ${
                          isNum || numericSet.has(col)
                            ? "text-right font-mono tabular-nums"
                            : "text-left"
                        }`}
                      >
                        {val === null || val === undefined || val === ""
                          ? "—"
                          : isNum
                          ? formatMetricValue(val)
                          : String(val)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
