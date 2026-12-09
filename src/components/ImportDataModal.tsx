import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  Globe,
  Layers,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ParsedDataset } from "../types/bi";
import {
  mergeAppendDatasets,
  normalizeRemoteImportUrl,
  parseStructuredText,
  parseUploadedFile,
  parseWorkbookArrayBuffer,
} from "../utils/datasetParser";
import { formatTitle } from "../utils/chartBuilder";
import { safeFetchJson } from "../utils/safeFetch";

type ImportTab = "file" | "paste" | "url";
type ImportBehavior = "replace" | "append";

interface ImportDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeDataset: ParsedDataset;
  onImportComplete: (dataset: ParsedDataset, fileRef: File | null) => void;
  initialTab?: ImportTab;
}

const SAMPLE_PASTE_DATA = `Region\tCategory\tRevenue\tUnits_Sold\tProfit
North America\tElectronics\t142500\t320\t38400
Europe\tHome & Office\t98400\t275\t24100
Asia Pacific\tElectronics\t164200\t410\t45900
Latin America\tApparel\t61300\t195\t14800`;

export const ImportDataModal: React.FC<ImportDataModalProps> = ({
  isOpen,
  onClose,
  activeDataset,
  onImportComplete,
  initialTab = "file",
}) => {
  const [tab, setTab] = useState<ImportTab>(initialTab);
  const [behavior, setBehavior] = useState<ImportBehavior>("replace");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pasteText, setPasteText] = useState("");
  const [pasteName, setPasteName] = useState("Pasted Table");
  const [urlInput, setUrlInput] = useState("");

  const [previewDataset, setPreviewDataset] = useState<ParsedDataset | null>(null);
  const [previewFileRef, setPreviewFileRef] = useState<File | null>(null);
  const [previewBufferRef, setPreviewBufferRef] = useState<ArrayBuffer | null>(null);
  const [customName, setCustomName] = useState("");

  const modalFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const setPreview = (
    ds: ParsedDataset,
    fileRef: File | null = null,
    bufferRef: ArrayBuffer | null = null
  ) => {
    setPreviewDataset(ds);
    setPreviewFileRef(fileRef);
    setPreviewBufferRef(bufferRef);
    setCustomName(ds.name);
    setError(null);
  };

  const handleFilePicked = async (file: File, requestedSheet?: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const parsed = await parseUploadedFile(file, requestedSheet);
      setPreview(parsed, file, null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not read the selected file."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handlePreviewSheetChange = async (sheetName: string) => {
    setIsLoading(true);
    setError(null);
    try {
      if (previewFileRef) {
        const parsed = await parseUploadedFile(previewFileRef, sheetName);
        setPreview(parsed, previewFileRef, null);
      } else if (previewBufferRef && previewDataset) {
        const parsed = parseWorkbookArrayBuffer(
          previewBufferRef,
          customName || previewDataset.name,
          sheetName,
          "url"
        );
        setPreview(parsed, null, previewBufferRef);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch Excel sheet.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleParsePaste = () => {
    setError(null);
    if (!pasteText.trim()) {
      setError("Paste CSV, Excel/Sheets cells, JSON, XML, or a Markdown table first.");
      return;
    }
    try {
      const parsed = parseStructuredText(
        pasteText,
        pasteName.trim() || "Pasted Dataset",
        "paste"
      );
      setPreview(parsed, null, null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not parse the pasted data."
      );
    }
  };

  const handleFetchUrl = async () => {
    setError(null);
    if (!urlInput.trim()) {
      setError("Enter a public CSV, JSON, XML, Excel, or Google Sheets link.");
      return;
    }

    const { fetchUrl, displayName } = normalizeRemoteImportUrl(urlInput);
    setIsLoading(true);
    try {
      const { res, payload } = await safeFetchJson<{
        kind?: "binary" | "text";
        base64?: string;
        text?: string;
        error?: string;
      }>("/api/dataset/fetch-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: fetchUrl }),
      });
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to fetch remote dataset.");
      }

      if (payload.kind === "binary" && payload.base64) {
        const binary = atob(payload.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const buf = bytes.buffer;
        const parsed = parseWorkbookArrayBuffer(buf, displayName, undefined, "url");
        setPreview(parsed, null, buf);
      } else if (typeof payload.text === "string") {
        const parsed = parseStructuredText(payload.text, displayName, "url");
        setPreview(parsed, null, null);
      } else {
        throw new Error("Unsupported response received from URL.");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not import from the provided URL."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmImport = () => {
    if (!previewDataset) return;
    const namedDataset: ParsedDataset = {
      ...previewDataset,
      name: customName.trim() || previewDataset.name,
    };

    if (behavior === "append") {
      const { merged } = mergeAppendDatasets(activeDataset, namedDataset);
      onImportComplete(merged, null);
    } else {
      onImportComplete(namedDataset, previewFileRef);
    }
    setPreviewDataset(null);
    setPasteText("");
    setUrlInput("");
    onClose();
  };

  const overlapCount = previewDataset
    ? previewDataset.schema.columns.filter((c) =>
        activeDataset.schema.columns.includes(c)
      ).length
    : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 glass-surface shadow-2xl p-6 space-y-5"
          >
            <input
              ref={modalFileRef}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods,.json,.jsonl,.ndjson,.xml,.html,.htm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFilePicked(f);
                e.target.value = "";
              }}
            />

            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  Import Data Hub
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Upload CSV, Excel, JSON, or XML files, paste tables directly from spreadsheets, or import from a URL / Google Sheet.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close import modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Source Mode Tabs & Import Destination Switch */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: "file", label: "Upload File", icon: Upload },
                    { id: "paste", label: "Paste Data", icon: ClipboardPaste },
                    { id: "url", label: "URL / Sheets", icon: Globe },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        setError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        active
                          ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setBehavior("replace")}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    behavior === "replace"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  New Dataset
                </button>
                <button
                  type="button"
                  onClick={() => setBehavior("append")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    behavior === "append"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                  title="Combine incoming rows into the currently loaded dataset"
                >
                  <Layers className="w-3 h-3" />
                  Append Rows
                </button>
              </div>
            </div>

            {/* Tab 1: File Upload */}
            {tab === "file" && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFilePicked(file);
                }}
                onClick={() => modalFileRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    modalFileRef.current?.click();
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? "border-sky-500 bg-sky-50/70 dark:bg-sky-950/30"
                    : "border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:border-sky-500"
                }`}
              >
                <FileSpreadsheet className="w-8 h-8 mx-auto text-sky-500 mb-2.5" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {isLoading ? "Reading file..." : "Drop any data file here or click to browse"}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Supports CSV, TSV, Excel (.xlsx, .xls, .xlsm, .ods), JSON / NDJSON, XML, and HTML tables
                </p>
              </div>
            )}

            {/* Tab 2: Paste Raw Data */}
            {tab === "paste" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={pasteName}
                    onChange={(e) => setPasteName(e.target.value)}
                    placeholder="Dataset name..."
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white w-56 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPasteText(SAMPLE_PASTE_DATA);
                      setPasteName("Regional Sales Sample");
                    }}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Insert sample spreadsheet table
                  </button>
                </div>

                <textarea
                  rows={6}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste cells copied directly from Excel or Google Sheets, CSV lines, JSON array, XML records, or a Markdown table..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleParsePaste}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Preview Pasted Data
                  </button>
                </div>
              </div>
            )}

            {/* Tab 3: Remote URL / Google Sheets */}
            {tab === "url" && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleFetchUrl();
                      }
                    }}
                    placeholder="https://docs.google.com/spreadsheets/d/... or direct .csv / .json / .xlsx URL"
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  />
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleFetchUrl()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Fetching...
                      </>
                    ) : (
                      "Fetch & Preview"
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Paste any public Google Sheets share link (set to &ldquo;Anyone with the link can view&rdquo;), GitHub CSV/JSON URL, or direct API/file link.
                </p>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-red-300 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {/* Parsed Import Preview */}
            {previewDataset && (
              <div className="rounded-xl border border-sky-300/70 dark:border-sky-500/40 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Ready to Load · {previewDataset.encodingOrSheet}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {previewDataset.rows.length.toLocaleString()} rows ·{" "}
                        {previewDataset.schema.columns.length} columns (
                        {previewDataset.schema.numeric.length} numeric,{" "}
                        {previewDataset.schema.categorical.length} categorical)
                      </div>
                    </div>
                  </div>

                  {previewDataset.sheetNames && previewDataset.sheetNames.length > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Sheet:
                      </span>
                      <select
                        value={previewDataset.activeSheet}
                        onChange={(e) => void handlePreviewSheetChange(e.target.value)}
                        className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {previewDataset.sheetNames.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {behavior === "append" && (
                  <div className="text-[11px] text-sky-700 dark:text-sky-300">
                    Append mode: {overlapCount} of {previewDataset.schema.columns.length}{" "}
                    columns match <span className="font-semibold">{activeDataset.name}</span>.
                    Rows will be merged into {activeDataset.rows.length.toLocaleString()} existing rows.
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 shrink-0">
                    Dataset Label:
                  </label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>

                {/* Compact 4-row preview */}
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                        {previewDataset.schema.columns.slice(0, 8).map((col) => (
                          <th
                            key={col}
                            className="px-2.5 py-1.5 text-left font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {formatTitle(col)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {previewDataset.rows.slice(0, 4).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {previewDataset.schema.columns.slice(0, 8).map((col) => (
                            <td
                              key={col}
                              className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 whitespace-nowrap max-w-[140px] truncate"
                            >
                              {row[col] === null || row[col] === undefined
                                ? "—"
                                : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewDataset(null)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Clear Preview
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-sky-500 text-white hover:from-blue-500 hover:to-sky-400 shadow-sm cursor-pointer"
                  >
                    {behavior === "append"
                      ? `Append ${previewDataset.rows.length.toLocaleString()} Rows`
                      : "Analyze in Dashboard"}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
