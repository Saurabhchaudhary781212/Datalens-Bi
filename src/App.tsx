import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  ClipboardPaste,
  Database,
  FileDown,
  FileSpreadsheet,
  Filter,
  Globe,
  History,
  Menu,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type {
  ChartInsights,
  ChartOverrides,
  CrossFilterSelection,
  DataRow,
  FilterState,
  ParsedDataset,
  PinnedQueryItem,
  QueryHistoryItem,
  QueryTimings,
} from "./types/bi";
import {
  buildCustomerBehaviourSample,
  buildRetailSalesSample,
} from "./data/sampleDatasets";
import {
  applyDatasetFilters,
  deriveSchemaFromRows,
  parseUploadedFile,
} from "./utils/datasetParser";
import {
  buildDashboardCharts,
  buildKpiCards,
  computeLocalInsights,
  formatTitle,
} from "./utils/chartBuilder";
import {
  downloadCsv,
  downloadExcel,
  downloadHtmlReport,
  downloadPdfReport,
} from "./utils/exportReport";
import { safeFetchJson } from "./utils/safeFetch";
import { FilterPanel } from "./components/FilterPanel";
import { ChartsGrid } from "./components/ChartsGrid";
import { DataTableExplorer } from "./components/DataTableExplorer";
import { SchemaProfiler } from "./components/SchemaProfiler";
import { CommandPromptBox } from "./components/CommandPromptBox";
import { ImportDataModal } from "./components/ImportDataModal";

type ActiveTab = "dashboard" | "explorer" | "profiler";

const LANGUAGE_OPTIONS = [
  "Auto",
  "English",
  "Hindi",
  "Spanish",
  "French",
  "German",
  "Arabic",
  "Japanese",
];

const EMPTY_FILTERS: FilterState = {
  categorical: {},
  numeric: {},
};

export default function App() {
  const initialDataset = useMemo(() => buildCustomerBehaviourSample(), []);

  const [dataset, setDataset] = useState<ParsedDataset>(initialDataset);
  const [uploadedFileRef, setUploadedFileRef] = useState<File | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [isDark, setIsDark] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [preferredLanguage, setPreferredLanguage] = useState<string>("Auto");

  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [crossFilter, setCrossFilter] = useState<CrossFilterSelection | null>(null);
  const [chartOverrides, setChartOverrides] = useState<ChartOverrides>({});

  const [questionInput, setQuestionInput] = useState("");
  const [activeQuestion, setActiveQuestion] = useState(
    "Create a customer behavior dashboard"
  );
  const [activeSql, setActiveSql] = useState("SELECT * FROM dataframe LIMIT 500");
  const [editableSql, setEditableSql] = useState("SELECT * FROM dataframe LIMIT 500");
  const [isEditingSql, setIsEditingSql] = useState(false);

  const [queryType, setQueryType] = useState("dashboard");
  const [querySource, setQuerySource] = useState("auto_dashboard");
  const [plainIntent, setPlainIntent] = useState(
    "Showing an overview of all active records across key metrics and segments."
  );
  const [detectedLanguage, setDetectedLanguage] = useState("English");
  const [lastTimings, setLastTimings] = useState<QueryTimings | null>(null);

  const [queryResultRows, setQueryResultRows] = useState<DataRow[] | null>(null);
  const [queryResultColumns, setQueryResultColumns] = useState<string[] | null>(null);
  const [queryBlockedReason, setQueryBlockedReason] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isRunningQuery, setIsRunningQuery] = useState(false);
  const [isGeneratingAiInsights, setIsGeneratingAiInsights] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalTab, setImportModalTab] = useState<"file" | "paste" | "url">("file");
  const [aiInsights, setAiInsights] = useState<ChartInsights | null>(null);
  const [queryHistory, setQueryHistory] = useState<QueryHistoryItem[]>([]);
  const [pinnedViews, setPinnedViews] = useState<PinnedQueryItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const questionInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("dashboard");
        questionInputRef.current?.focus();
      } else if (!isTyping && e.key === "/") {
        e.preventDefault();
        setActiveTab("dashboard");
        questionInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    setEditableSql(activeSql);
  }, [activeSql]);

  const syncDatasetToServer = useCallback(async (ds: ParsedDataset) => {
    try {
      await fetch("/api/dataset/load", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          datasetId: ds.id,
          columns: ds.schema.columns,
          numeric: ds.schema.numeric,
          rows: ds.rows,
        }),
      });
    } catch {
      // Non-fatal; query endpoint recovers transparently if needed
    }
  }, []);

  useEffect(() => {
    void syncDatasetToServer(dataset);
  }, [dataset, syncDatasetToServer]);

  const filteredRows = useMemo(
    () => applyDatasetFilters(dataset.rows, filters),
    [dataset.rows, filters]
  );

  const hasActiveFilters = useMemo(() => {
    const hasCat = Object.values(filters.categorical).some((arr) => arr.length > 0);
    const hasNum = Object.values(filters.numeric).some((n) => n.enabled);
    return hasCat || hasNum;
  }, [filters]);

  const hasChartOverrides = useMemo(
    () => Object.values(chartOverrides).some((v) => v !== undefined && v !== ""),
    [chartOverrides]
  );

  // Base rows before cross-filtering
  const baseDisplayRows = useMemo(() => {
    if (queryResultRows !== null) return queryResultRows;
    return filteredRows.slice(0, 500);
  }, [queryResultRows, filteredRows]);

  // Apply click-to-cross-filter interactively without losing chart selection
  const displayRows = useMemo(() => {
    if (!crossFilter) return baseDisplayRows;
    return baseDisplayRows.filter((row) => {
      const val = row[crossFilter.column];
      const normalized =
        val === null || val === undefined ? "Unknown" : String(val);
      return normalized === crossFilter.value;
    });
  }, [baseDisplayRows, crossFilter]);

  const displayColumns = useMemo(() => {
    if (queryResultColumns && queryResultColumns.length > 0) {
      return queryResultColumns;
    }
    return dataset.schema.columns;
  }, [queryResultColumns, dataset.schema.columns]);

  const displaySchema = useMemo(
    () => deriveSchemaFromRows(displayRows, dataset.schema.columnAliases),
    [displayRows, dataset.schema.columnAliases]
  );

  const baseSchemaForChartControls = useMemo(
    () => deriveSchemaFromRows(baseDisplayRows, dataset.schema.columnAliases),
    [baseDisplayRows, dataset.schema.columnAliases]
  );

  const kpis = useMemo(() => buildKpiCards(displayRows), [displayRows]);
  const charts = useMemo(
    () => buildDashboardCharts(displayRows, chartOverrides),
    [displayRows, chartOverrides]
  );
  const localInsights = useMemo(
    () => computeLocalInsights(displayRows),
    [displayRows]
  );
  const activeInsights = aiInsights ?? localInsights;

  const samplePrompts = useMemo(() => {
    const cols = dataset.schema.columns;
    if (cols.includes("shopping_preference") && cols.includes("monthly_income")) {
      return [
        "Create a customer behavior dashboard",
        "Average monthly income by shopping preference",
        "Compare avg online spend vs avg store spend by city tier",
        "Top 10 customers by monthly income",
        "किस शॉपिंग प्रेफरेंस की औसत मासिक आय सबसे ज्यादा है?",
        "Compara el gasto online y en tienda por género",
      ];
    }
    if (cols.includes("revenue") && cols.includes("region")) {
      return [
        "Create an executive sales dashboard",
        "Total revenue and profit by region",
        "Top 5 product categories by units sold",
        "Compare marketing spend vs profit by sales channel",
        "किस क्षेत्र में सबसे ज्यादा रेवेन्यू हुआ है?",
      ];
    }
    const firstNum = dataset.schema.numeric[0];
    const firstCat = dataset.schema.categorical[0];
    const prompts = ["Create an overview dashboard of this dataset"];
    if (firstCat && firstNum) {
      prompts.push(
        `Average ${formatTitle(firstNum).toLowerCase()} by ${formatTitle(firstCat).toLowerCase()}`
      );
      prompts.push(
        `Top 10 records by ${formatTitle(firstNum).toLowerCase()}`
      );
    } else if (firstNum) {
      prompts.push(`Top 10 records by ${formatTitle(firstNum).toLowerCase()}`);
    }
    if (dataset.schema.numeric.length >= 2) {
      prompts.push(
        `Compare ${formatTitle(dataset.schema.numeric[0]).toLowerCase()} vs ${formatTitle(dataset.schema.numeric[1]).toLowerCase()}`
      );
    }
    return prompts;
  }, [dataset.schema]);

  const activateNewDataset = useCallback((nextDs: ParsedDataset, fileObj: File | null) => {
    setDataset(nextDs);
    setUploadedFileRef(fileObj);
    setFilters(EMPTY_FILTERS);
    setCrossFilter(null);
    setChartOverrides({});
    setQueryResultRows(null);
    setQueryResultColumns(null);
    setQueryBlockedReason(null);
    setQueryError(null);
    setUploadError(null);
    setAiInsights(null);
    setLastTimings(null);
    setIsEditingSql(false);
    setActiveQuestion(`Create an overview dashboard for ${nextDs.name}`);
    setActiveSql("SELECT * FROM dataframe LIMIT 500");
    setQueryType("dashboard");
    setQuerySource("auto_dashboard");
    setPlainIntent(
      `Showing an overview of ${nextDs.rows.length.toLocaleString()} records from ${nextDs.name}.`
    );
    setQuestionInput("");
  }, []);

  const handleFileSelected = async (file: File) => {
    setUploadError(null);
    try {
      const parsed = await parseUploadedFile(file);
      activateNewDataset(parsed, file);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Could not read the uploaded file."
      );
    }
  };

  const handleSheetChange = async (sheetName: string) => {
    if (!uploadedFileRef) return;
    setUploadError(null);
    try {
      const parsed = await parseUploadedFile(uploadedFileRef, sheetName);
      activateNewDataset(parsed, uploadedFileRef);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Could not switch Excel sheet."
      );
    }
  };

  const handleToggleCrossFilter = (selection: CrossFilterSelection) => {
    setCrossFilter((prev) => {
      if (
        prev &&
        prev.column === selection.column &&
        prev.value === selection.value
      ) {
        return null;
      }
      return selection;
    });
  };

  const handleRunQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q) return;

    setQuestionInput(q);
    setActiveQuestion(q);
    setQueryError(null);
    setFallbackNotice(null);
    setQueryBlockedReason(null);
    setCrossFilter(null);
    setChartOverrides({});
    setIsEditingSql(false);

    const isAutoDashboard =
      /\b(create|build|show)\b/i.test(q) && /\bdashboard\b/i.test(q);

    if (isAutoDashboard) {
      setQueryResultRows(null);
      setQueryResultColumns(null);
      setActiveSql("SELECT * FROM dataframe LIMIT 500");
      setQueryType("dashboard");
      setQuerySource("auto_dashboard");
      setLastTimings(null);
      setPlainIntent("Showing full interactive overview dashboard for the active dataset.");
      setAiInsights(null);
      setQueryHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          sql: "SELECT * FROM dataframe LIMIT 500",
          queryType: "dashboard",
          querySource: "auto_dashboard",
          detectedLanguage: preferredLanguage === "Auto" ? "English" : preferredLanguage,
          plainIntent: "Full dataset overview dashboard",
          rowCount: filteredRows.length,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
        ...prev.slice(0, 14),
      ]);
      void handleExplainCurrentSlice(q, filteredRows.slice(0, 500), true);
      return;
    }

    setIsRunningQuery(true);
    try {
      const schemaForQuery = deriveSchemaFromRows(
        filteredRows,
        dataset.schema.columnAliases
      );
      const firstAttempt = await safeFetchJson<Record<string, any>>(
        "/api/ai/query",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            datasetId: hasActiveFilters ? undefined : dataset.id,
            rows: hasActiveFilters ? filteredRows : undefined,
            schema: schemaForQuery,
            question: q,
            preferredLanguage,
          }),
        }
      );

      let response = firstAttempt.res;
      let payload = firstAttempt.payload;

      if (response.status === 409 && payload?.code === "DATASET_CACHE_MISS") {
        await syncDatasetToServer(dataset);
        const retryAttempt = await safeFetchJson<Record<string, any>>(
          "/api/ai/query",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              rows: filteredRows,
              schema: schemaForQuery,
              question: q,
              preferredLanguage,
            }),
          }
        );
        response = retryAttempt.res;
        payload = retryAttempt.payload;
        if (!response.ok) {
          throw new Error(payload?.error || "Failed to execute AI query.");
        }
      } else if (!response.ok) {
        throw new Error(payload?.error || "Failed to execute AI query.");
      }

      if (payload.blocked) {
        setQueryBlockedReason(
          payload.reason ||
            "Your question does not match columns in this dataset. Please ask using available data fields."
        );
        setDetectedLanguage(payload.detectedLanguage || "English");
        setLastTimings(null);
        setQueryHistory((prev) => [
          {
            id: `${Date.now()}`,
            question: q,
            sql: "",
            queryType: "blocked",
            querySource: "validation",
            detectedLanguage: payload.detectedLanguage || "English",
            plainIntent: payload.reason || "Out of scope question",
            rowCount: 0,
            timestamp: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
            blocked: true,
          },
          ...prev.slice(0, 14),
        ]);
        return;
      }

      const nextRows: DataRow[] = Array.isArray(payload.resultRows)
        ? payload.resultRows
        : [];
      const nextCols: string[] = Array.isArray(payload.resultColumns)
        ? payload.resultColumns
        : nextRows.length > 0
        ? Object.keys(nextRows[0])
        : dataset.schema.columns;

      setQueryResultRows(nextRows);
      setQueryResultColumns(nextCols);
      setActiveSql(payload.sql || "");
      setQueryType(payload.queryType || "table");
      setQuerySource(payload.querySource || "gemini");
      setDetectedLanguage(payload.detectedLanguage || "English");
      setPlainIntent(payload.plainIntent || "");
      setFallbackNotice(payload.fallbackNotice || null);
      setLastTimings(payload.timings || null);

      if (payload.insights) {
        setAiInsights({
          overallSummary: payload.insights.overallSummary,
          trendInsights: payload.insights.trendInsights || [],
          followUpQuestions: payload.insights.followUpQuestions || [],
          chartNotes: payload.insights.chartNotes,
          source: "gemini",
        });
      } else {
        setAiInsights(null);
      }

      setQueryHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          sql: payload.sql || "",
          queryType: payload.queryType || "table",
          querySource: payload.querySource || "gemini",
          detectedLanguage: payload.detectedLanguage || "English",
          plainIntent: payload.plainIntent || "",
          rowCount: nextRows.length,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      setQueryError(
        err instanceof Error ? err.message : "Could not process your question."
      );
    } finally {
      setIsRunningQuery(false);
    }
  };

  const handleRunCustomSql = async () => {
    const sqlText = editableSql.trim();
    if (!sqlText) return;

    setIsRunningQuery(true);
    setQueryError(null);
    setQueryBlockedReason(null);
    setCrossFilter(null);
    setChartOverrides({});

    try {
      const schemaForQuery = deriveSchemaFromRows(
        filteredRows,
        dataset.schema.columnAliases
      );
      const firstSql = await safeFetchJson<Record<string, any>>(
        "/api/sql/execute",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            datasetId: hasActiveFilters ? undefined : dataset.id,
            rows: hasActiveFilters ? filteredRows : undefined,
            schema: schemaForQuery,
            sql: sqlText,
          }),
        }
      );

      let res = firstSql.res;
      let payload = firstSql.payload;

      if (res.status === 409 && payload?.code === "DATASET_CACHE_MISS") {
        await syncDatasetToServer(dataset);
        const retrySql = await safeFetchJson<Record<string, any>>(
          "/api/sql/execute",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              rows: filteredRows,
              schema: schemaForQuery,
              sql: sqlText,
            }),
          }
        );
        res = retrySql.res;
        payload = retrySql.payload;
      }

      if (!res.ok) {
        throw new Error(payload?.error || "SQL execution error.");
      }
      const nextRows: DataRow[] = Array.isArray(payload.resultRows)
        ? payload.resultRows
        : [];
      const nextCols: string[] = Array.isArray(payload.resultColumns)
        ? payload.resultColumns
        : nextRows.length > 0
        ? Object.keys(nextRows[0])
        : dataset.schema.columns;

      setQueryResultRows(nextRows);
      setQueryResultColumns(nextCols);
      setActiveSql(payload.sql || sqlText);
      setQueryType("custom_sql");
      setQuerySource("manual_sql");
      setPlainIntent("Executed custom read-only SQL query against the active dataset.");
      setLastTimings(payload.timings || null);
      setIsEditingSql(false);
      setAiInsights(null);
    } catch (err) {
      setQueryError(
        err instanceof Error ? err.message : "Failed to run SQL query."
      );
    } finally {
      setIsRunningQuery(false);
    }
  };

  const handleExplainCurrentSlice = async (
    customQuestion?: string,
    customRows?: DataRow[],
    silentOnQuota = false
  ) => {
    const targetRows = customRows ?? displayRows;
    if (targetRows.length === 0) return;

    setIsGeneratingAiInsights(true);
    if (!silentOnQuota) {
      setQueryError(null);
    }
    try {
      const schemaForExplain = deriveSchemaFromRows(
        targetRows,
        dataset.schema.columnAliases
      );
      const { res, payload } = await safeFetchJson<Record<string, any>>(
        "/api/ai/explain",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            schema: schemaForExplain,
            sampleRows: targetRows.slice(0, 40),
            totalRowCount: targetRows.length,
            question: customQuestion || activeQuestion,
            sql: activeSql,
            preferredLanguage,
          }),
        }
      );
      if (!res.ok) {
        throw new Error(payload?.error || "Unable to generate AI summary.");
      }
      if (payload.insights) {
        setAiInsights({
          overallSummary: payload.insights.overallSummary,
          trendInsights: payload.insights.trendInsights || [],
          followUpQuestions: payload.insights.followUpQuestions || [],
          chartNotes: payload.insights.chartNotes,
          source: "gemini",
        });
      }
    } catch (err) {
      if (!silentOnQuota) {
        setQueryError(
          err instanceof Error ? err.message : "Unable to generate AI insights."
        );
      }
    } finally {
      setIsGeneratingAiInsights(false);
    }
  };

  const handleResetToOverview = () => {
    setFilters(EMPTY_FILTERS);
    setCrossFilter(null);
    setChartOverrides({});
    setQueryResultRows(null);
    setQueryResultColumns(null);
    setQueryBlockedReason(null);
    setQueryError(null);
    setFallbackNotice(null);
    setAiInsights(null);
    setLastTimings(null);
    setIsEditingSql(false);
    setActiveQuestion(`Create an overview dashboard for ${dataset.name}`);
    setActiveSql("SELECT * FROM dataframe LIMIT 500");
    setQueryType("dashboard");
    setQuerySource("auto_dashboard");
    setPlainIntent("Showing an overview of all active records across key metrics and segments.");
  };

  const handlePinCurrentQuery = () => {
    const q = activeQuestion.trim();
    if (!q) return;
    setPinnedViews((prev) => {
      if (prev.some((p) => p.question.toLowerCase() === q.toLowerCase())) {
        return prev;
      }
      return [
        {
          id: `${Date.now()}`,
          title: q.length > 42 ? `${q.slice(0, 42)}...` : q,
          question: q,
          pinnedAt: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
        ...prev.slice(0, 7),
      ];
    });
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void handleFileSelected(dropped);
    }
  };

  const openImportModal = (tab: "file" | "paste" | "url" = "file") => {
    setImportModalTab(tab);
    setImportModalOpen(true);
  };

  const handleDownloadPdfReport = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    setQueryError(null);
    try {
      await downloadPdfReport({
        datasetName: dataset.name,
        question: activeQuestion,
        plainIntent,
        sql: activeSql,
        queryType,
        querySource,
        detectedLanguage,
        kpis,
        charts,
        insights: activeInsights,
        rows: displayRows,
        columns: displayColumns,
      });
    } catch (err) {
      setQueryError(
        err instanceof Error ? err.message : "Failed to generate PDF report."
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const isCurrentPinned = pinnedViews.some(
    (p) => p.question.toLowerCase() === activeQuestion.trim().toLowerCase()
  );

  return (
    <div className="min-h-screen futuristic-canvas text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods,.json,.jsonl,.ndjson,.xml,.html,.htm"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileSelected(file);
          e.target.value = "";
        }}
      />

      <ImportDataModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        activeDataset={dataset}
        initialTab={importModalTab}
        onImportComplete={(nextDs, fileRef) => {
          activateNewDataset(nextDs, fileRef);
          setActiveTab("dashboard");
        }}
      />

      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 dark:border-slate-800/80 glass-surface px-4 lg:px-6 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            className="lg:hidden p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            aria-label="Toggle workspace sidebar"
          >
            <Menu className="w-4 h-4" />
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("dashboard");
            }}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            DataLens BI
          </a>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("dashboard")}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === "dashboard"
                ? "text-slate-900 dark:text-white border-sky-500"
                : "text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("explorer")}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === "explorer"
                ? "text-slate-900 dark:text-white border-sky-500"
                : "text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            Data Explorer
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("profiler")}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeTab === "profiler"
                ? "text-slate-900 dark:text-white border-sky-500"
                : "text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            Schema &amp; Profiler
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => openImportModal("file")}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 rounded-lg shadow-sm shadow-sky-500/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Data
          </button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {mobileSidebarOpen && (
          <div
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-30 lg:hidden"
          />
        )}

        {/* Workspace Sidebar */}
        <aside
          className={`fixed lg:static inset-y-0 left-0 z-40 w-[268px] shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 glass-surface flex flex-col justify-between transition-transform duration-200 ${
            mobileSidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          }`}
        >
          <div className="p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center justify-between lg:hidden pb-2 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-semibold">Workspace</span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="md:hidden space-y-1">
              {(
                [
                  { id: "dashboard", label: "Dashboard" },
                  { id: "explorer", label: "Data Explorer" },
                  { id: "profiler", label: "Schema & Profiler" },
                ] as Array<{ id: ActiveTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setMobileSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium ${
                    activeTab === tab.id
                      ? "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Dataset Source Dropzone */}
            <div>
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Dataset Source
              </h2>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDropFile}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    fileInputRef.current?.click();
                  }
                }}
                className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-blue-500 dark:hover:border-blue-500 p-4 text-center cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-5 h-5 mx-auto text-blue-600 dark:text-blue-400 mb-1.5" />
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Drop CSV, Excel, JSON, or XML
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  .csv, .xlsx, .json, .xml supported
                </p>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => openImportModal("paste")}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-500/50 transition-colors cursor-pointer"
                >
                  <ClipboardPaste className="w-3 h-3 text-sky-500" />
                  Paste Table
                </button>
                <button
                  type="button"
                  onClick={() => openImportModal("url")}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-500/50 transition-colors cursor-pointer"
                >
                  <Globe className="w-3 h-3 text-sky-500" />
                  URL / Sheets
                </button>
              </div>

              {uploadError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                  {uploadError}
                </p>
              )}

              {dataset.sheetNames && dataset.sheetNames.length > 1 && (
                <div className="mt-3">
                  <label
                    htmlFor="sheet-select"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Excel Sheet
                  </label>
                  <select
                    id="sheet-select"
                    value={dataset.activeSheet}
                    onChange={(e) => void handleSheetChange(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {dataset.sheetNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-3 space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Sample Datasets
                </span>
                <button
                  type="button"
                  onClick={() =>
                    activateNewDataset(buildCustomerBehaviourSample(), null)
                  }
                  className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md border transition-colors cursor-pointer flex items-center gap-2 ${
                    dataset.id === "sample-customer-behaviour"
                      ? "border-blue-600/40 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-medium"
                      : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  <Database className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Customer Behaviour (CSV)</span>
                </button>
                <button
                  type="button"
                  onClick={() => activateNewDataset(buildRetailSalesSample(), null)}
                  className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md border transition-colors cursor-pointer flex items-center gap-2 ${
                    dataset.id === "sample-retail-sales"
                      ? "border-blue-600/40 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-medium"
                      : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  <Database className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Global Retail Sales (Excel)</span>
                </button>
              </div>
            </div>

            {/* Language & Appearance */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <label
                  htmlFor="lang-select"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5"
                >
                  <Globe className="w-3.5 h-3.5 text-slate-500" />
                  <span>Response Language</span>
                </label>
                <select
                  id="lang-select"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang === "Auto" ? "Auto-detect from question" : lang}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                  Appearance
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsDark(false)}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      !isDark
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    Light
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDark(true)}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      isDark
                        ? "bg-slate-900 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    Dark
                  </button>
                </div>
              </div>
            </div>

            {/* Pinned Presentation Views */}
            {pinnedViews.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  <Bookmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Pinned Views</span>
                </div>
                <div className="space-y-1.5">
                  {pinnedViews.map((pin) => (
                    <div
                      key={pin.id}
                      className="flex items-center justify-between gap-1.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("dashboard");
                          void handleRunQuestion(pin.question);
                        }}
                        className="text-left text-xs font-medium text-slate-800 dark:text-slate-200 truncate flex-1 cursor-pointer"
                        title={pin.question}
                      >
                        {pin.title}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPinnedViews((prev) =>
                            prev.filter((item) => item.id !== pin.id)
                          )
                        }
                        className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        aria-label="Remove pinned view"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Question History */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                <History className="w-3.5 h-3.5 text-slate-500" />
                <span>Question History</span>
              </div>
              {queryHistory.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Questions you ask will appear here for one-click replay.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {queryHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab("dashboard");
                        void handleRunQuestion(item.question);
                      }}
                      className="w-full text-left p-2 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                        {item.question}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5 tabular-nums">
                        <span>{item.detectedLanguage}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.rowCount.toLocaleString()} rows</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.timestamp}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-5 lg:p-7 max-w-[1280px] mx-auto w-full space-y-6">
          {/* Active Dataset Header & Workspace Toolbar */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                {dataset.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                <span>{filteredRows.length.toLocaleString()} active rows</span>
                <span aria-hidden="true">·</span>
                <span>{dataset.schema.columns.length} columns</span>
                <span aria-hidden="true">·</span>
                <span>{dataset.encodingOrSheet}</span>
                {hasActiveFilters && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-600 dark:text-blue-400 font-medium">
                      Filtered from {dataset.rows.length.toLocaleString()}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showFilters || hasActiveFilters
                    ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                {showFilters ? "Hide Filters" : "Filters"}
              </button>

              {hasChartOverrides && (
                <button
                  type="button"
                  onClick={() => setChartOverrides({})}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Charts
                </button>
              )}

              {(hasActiveFilters || queryResultRows !== null || crossFilter !== null) && (
                <button
                  type="button"
                  onClick={handleResetToOverview}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset View
                </button>
              )}

              <button
                type="button"
                disabled={isGeneratingAiInsights || displayRows.length === 0}
                onClick={() => void handleExplainCurrentSlice()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {isGeneratingAiInsights ? "Analyzing..." : "Explain with AI"}
              </button>

              <button
                type="button"
                disabled={isExportingPdf || displayRows.length === 0}
                onClick={() => void handleDownloadPdfReport()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-950/70 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                {isExportingPdf ? "Generating PDF..." : "Download PDF Report"}
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {showFilters && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.16 }}
              >
                <FilterPanel
                  rows={dataset.rows}
                  schema={dataset.schema}
                  filters={filters}
                  onChange={(next) => {
                    setFilters(next);
                    setCrossFilter(null);
                    setQueryResultRows(null);
                    setQueryResultColumns(null);
                  }}
                  onReset={handleResetToOverview}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {activeTab === "dashboard" && (
            <>
              <CommandPromptBox
                questionInput={questionInput}
                onQuestionInputChange={setQuestionInput}
                onRunQuestion={(q) => void handleRunQuestion(q)}
                inputRef={questionInputRef}
                schema={dataset.schema}
                samplePrompts={samplePrompts}
                preferredLanguage={preferredLanguage}
                onPreferredLanguageChange={setPreferredLanguage}
                languageOptions={LANGUAGE_OPTIONS}
                isRunningQuery={isRunningQuery}
                plainIntent={plainIntent}
                queryType={queryType}
                querySource={querySource}
                detectedLanguage={detectedLanguage}
                activeSql={activeSql}
                editableSql={editableSql}
                onEditableSqlChange={setEditableSql}
                isEditingSql={isEditingSql}
                onToggleEditSql={() => setIsEditingSql((v) => !v)}
                onRunCustomSql={() => void handleRunCustomSql()}
                lastTimings={lastTimings}
                resultRowCount={baseDisplayRows.length}
                isCurrentPinned={isCurrentPinned}
                onPinCurrentQuery={handlePinCurrentQuery}
              />

              {/* Active Cross-Filter Banner */}
              {crossFilter && (
                <div className="rounded-xl border border-sky-300/70 dark:border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">Chart Cross-Filter Active:</span>{" "}
                    {formatTitle(crossFilter.column)} ={" "}
                    <span className="font-semibold text-sky-700 dark:text-sky-300">
                      {crossFilter.value}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 ml-2 tabular-nums">
                      ({displayRows.length.toLocaleString()} matching records)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCrossFilter(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                    Clear Selection
                  </button>
                </div>
              )}

              {/* Query validation / API error banner */}
              {(queryError || queryBlockedReason) && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-4 flex items-start justify-between gap-3 text-sm text-amber-900 dark:text-amber-200"
                >
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div>
                      <div className="font-semibold">
                        {queryBlockedReason
                          ? "Question outside dataset columns"
                          : "Unable to complete request"}
                      </div>
                      <p className="text-xs mt-1 leading-relaxed">
                        {queryBlockedReason || queryError}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQueryError(null);
                      setQueryBlockedReason(null);
                    }}
                    className="p-1 text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer shrink-0"
                    aria-label="Dismiss alert"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Local SQL Fallback Info Notice */}
              {fallbackNotice && !queryError && !queryBlockedReason && (
                <div className="rounded-xl border border-sky-300/70 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-sky-900 dark:text-sky-200">
                  <span>{fallbackNotice}</span>
                  <button
                    type="button"
                    onClick={() => setFallbackNotice(null)}
                    className="p-1 text-sky-600 dark:text-sky-400 hover:opacity-80 cursor-pointer"
                    aria-label="Dismiss notice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 4-Column KPI Strip */}
              <section
                aria-label="Key Performance Indicators"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
              >
                {kpis.map((kpi, idx) => (
                  <motion.div
                    key={kpi.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: idx * 0.04 }}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-4 hover:border-sky-400/50 dark:hover:border-sky-500/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {kpi.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                        0{idx + 1}
                      </span>
                    </div>
                    <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-1.5 tabular-nums">
                      {kpi.value}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {kpi.detail}
                    </div>
                  </motion.div>
                ))}
              </section>

              {/* 2x2 Interactive Charts */}
              {isRunningQuery ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {[0, 1, 2, 3].map((slot) => (
                    <div
                      key={slot}
                      className="h-[390px] rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-5 animate-pulse"
                    >
                      <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded mb-2" />
                      <div className="h-3 w-64 bg-slate-100 dark:bg-slate-800/60 rounded mb-6" />
                      <div className="h-[260px] bg-slate-100 dark:bg-slate-800/40 rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : (
                <ChartsGrid
                  charts={charts}
                  insights={activeInsights}
                  schema={baseSchemaForChartControls}
                  overrides={chartOverrides}
                  onOverridesChange={setChartOverrides}
                  crossFilter={crossFilter}
                  onCrossFilter={handleToggleCrossFilter}
                  isDark={isDark}
                  isLoadingAi={isGeneratingAiInsights}
                />
              )}

              {/* Plain-Language Insights, Trend Takeaways & Follow-Up Prompts */}
              <section className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 glass-surface p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Plain-Language Insights &amp; Takeaways
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {activeInsights.source === "gemini"
                        ? `AI analyst summary (${detectedLanguage})`
                        : "Instant statistical summary from active records"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadHtmlReport({
                          datasetName: dataset.name,
                          question: activeQuestion,
                          sql: activeSql,
                          queryType,
                          querySource,
                          kpis,
                          charts,
                          insights: activeInsights,
                          rows: displayRows,
                          columns: displayColumns,
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Download HTML Report
                    </button>
                    <button
                      type="button"
                      disabled={isExportingPdf}
                      onClick={() => void handleDownloadPdfReport()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-sky-500 text-white hover:from-blue-500 hover:to-sky-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {isExportingPdf ? "Building PDF..." : "Download Full PDF"}
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {activeInsights.overallSummary}
                </p>

                {activeInsights.trendInsights.length > 0 && (
                  <ul className="space-y-1.5 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                    {activeInsights.trendInsights.map((point, idx) => (
                      <li
                        key={idx}
                        className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2 leading-relaxed"
                      >
                        <span className="text-sky-500 font-bold mt-0.5">·</span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {activeInsights.followUpQuestions &&
                  activeInsights.followUpQuestions.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Suggested Next Questions
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {activeInsights.followUpQuestions.map((fq) => (
                          <button
                            key={fq}
                            type="button"
                            disabled={isRunningQuery}
                            onClick={() => void handleRunQuestion(fq)}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 hover:border-sky-500/50 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer text-left"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </section>

              {/* Compact Data Preview */}
              <DataTableExplorer
                rows={displayRows}
                columns={displayColumns}
                numericColumns={displaySchema.numeric}
                title="Active Result & Dataset Preview"
                subtitle={`${displayRows.length.toLocaleString()} rows in view · ${displayColumns.length} columns`}
                onDownloadCsv={() =>
                  downloadCsv(displayRows, displayColumns, "datalens_results.csv")
                }
                onDownloadExcel={() =>
                  downloadExcel(displayRows, displayColumns, "datalens_results.xlsx")
                }
                onDownloadHtml={() =>
                  downloadHtmlReport({
                    datasetName: dataset.name,
                    question: activeQuestion,
                    sql: activeSql,
                    queryType,
                    querySource,
                    kpis,
                    charts,
                    insights: activeInsights,
                    rows: displayRows,
                    columns: displayColumns,
                  })
                }
                onDownloadPdf={() => void handleDownloadPdfReport()}
                isExportingPdf={isExportingPdf}
              />
            </>
          )}

          {activeTab === "explorer" && (
            <DataTableExplorer
              rows={displayRows}
              columns={displayColumns}
              numericColumns={displaySchema.numeric}
              title={
                queryResultRows !== null
                  ? `Query Result Table (${displayRows.length.toLocaleString()} rows)`
                  : `Full Dataset Table (${displayRows.length.toLocaleString()} rows)`
              }
              onDownloadCsv={() =>
                downloadCsv(displayRows, displayColumns, "datalens_results.csv")
              }
              onDownloadExcel={() =>
                downloadExcel(displayRows, displayColumns, "datalens_results.xlsx")
              }
              onDownloadHtml={() =>
                downloadHtmlReport({
                  datasetName: dataset.name,
                  question: activeQuestion,
                  sql: activeSql,
                  queryType,
                  querySource,
                  kpis,
                  charts,
                  insights: activeInsights,
                  rows: displayRows,
                  columns: displayColumns,
                })
              }
              onDownloadPdf={() => void handleDownloadPdfReport()}
              isExportingPdf={isExportingPdf}
            />
          )}

          {activeTab === "profiler" && (
            <SchemaProfiler
              rows={filteredRows}
              schema={dataset.schema}
              renameMap={dataset.renameMap}
              onAskAboutColumn={(colName) => {
                setActiveTab("dashboard");
                const prompt = `Summarize the distribution and top insights for ${formatTitle(colName).toLowerCase()}`;
                void handleRunQuestion(prompt);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
