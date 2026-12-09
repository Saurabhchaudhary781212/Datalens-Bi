import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import initSqlJs from "sql.js";
import type { Database, SqlJsStatic } from "sql.js";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = "gemini-4-hydrogen";
const GEMINI_LITE_MODEL = "gemini-3.1-flash-lite";

const FORBIDDEN_SQL_KEYWORDS = [
  "drop",
  "delete",
  "update",
  "insert",
  "alter",
  "create",
  "copy",
  "attach",
  "detach",
  "pragma",
  "call",
  "replace",
  "vacuum",
  "reindex",
];

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) =>
        path.join(process.cwd(), "node_modules", "sql.js", "dist", file),
    });
  }
  return sqlJsPromise;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

interface DatasetSchema {
  rows: number;
  columns: string[];
  numeric: string[];
  categorical: string[];
  columnAliases: Record<string, string>;
  sampleRows?: Record<string, unknown>[];
}

interface CachedDataset {
  columns: string[];
  numeric: string[];
  rows: Record<string, unknown>[];
  updatedAt: number;
}

const datasetCache = new Map<string, CachedDataset>();

function cleanExpiredDatasets() {
  const now = Date.now();
  for (const [id, entry] of datasetCache.entries()) {
    if (now - entry.updatedAt > 1000 * 60 * 60 * 4) {
      datasetCache.delete(id);
    }
  }
}

function extractSqlFromText(raw: string): string {
  let sql = (raw || "").trim();
  if (sql.includes("```")) {
    const parts = sql.split("```");
    for (const part of parts) {
      let cleaned = part.trim();
      if (!cleaned) continue;
      if (cleaned.toLowerCase().startsWith("sql")) {
        cleaned = cleaned.slice(3).trim();
      }
      if (/^(select|with)\b/i.test(cleaned)) {
        sql = cleaned;
        break;
      }
    }
  }
  sql = sql.replace(/;\s*$/, "").trim();
  return sql;
}

function validateSql(sql: string, knownColumns: string[]): void {
  const normalized = (sql || "").trim();
  if (!normalized) {
    throw new Error("Generated SQL query was empty.");
  }
  if (!/^(select|with)\b/i.test(normalized)) {
    throw new Error("Only SELECT and WITH read-only SQL queries are permitted.");
  }
  // Strip single-quoted string literals before checking for semicolons and keywords
  const withoutStrings = normalized.replace(/'([^']|'')*'/g, "''");
  if (withoutStrings.includes(";")) {
    throw new Error("Multiple SQL statements are not allowed.");
  }
  const lowerWithoutStrings = withoutStrings.toLowerCase();
  for (const kw of FORBIDDEN_SQL_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(lowerWithoutStrings)) {
      throw new Error(`Disallowed SQL keyword detected: ${kw.toUpperCase()}`);
    }
  }

  // Ensure quoted identifiers are either known columns, table name, CTEs, or defined AS aliases
  const knownLower = new Set(knownColumns.map((c) => c.toLowerCase()));
  const aliasMatches = [...normalized.matchAll(/\bas\s+"([^"]+)"/gi)].map((m) =>
    m[1].toLowerCase()
  );
  for (const alias of aliasMatches) {
    knownLower.add(alias);
  }
  const cteMatches = [
    ...normalized.matchAll(/\b(?:with|,)\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+as\s*\(/gi),
  ].map((m) => m[1].toLowerCase());
  for (const cte of cteMatches) {
    knownLower.add(cte);
  }

  const quotedMatches = [...normalized.matchAll(/"([^"]+)"/g)];
  for (const match of quotedMatches) {
    const ident = match[1].toLowerCase();
    if (ident === "dataframe" || ident === "*") continue;
    if (!knownLower.has(ident)) {
      throw new Error(`Unknown column referenced in SQL: "${match[1]}"`);
    }
  }
}

async function executeSqliteQuery(
  rows: Record<string, unknown>[],
  columns: string[],
  numericCols: string[],
  sql: string
): Promise<{ resultRows: Record<string, unknown>[]; resultColumns: string[] }> {
  validateSql(sql, columns);
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database();
  try {
    const numericSet = new Set(numericCols);
    const colDefs = columns
      .map((col) => {
        const safeCol = col.replace(/"/g, '""');
        const colType = numericSet.has(col) ? "REAL" : "TEXT";
        return `"${safeCol}" ${colType}`;
      })
      .join(", ");

    db.run(`CREATE TABLE dataframe (${colDefs});`);

    if (rows.length > 0 && columns.length > 0) {
      const placeholders = columns.map(() => "?").join(", ");
      const colNames = columns
        .map((c) => `"${c.replace(/"/g, '""')}"`)
        .join(", ");
      const stmt = db.prepare(
        `INSERT INTO dataframe (${colNames}) VALUES (${placeholders});`
      );
      db.run("BEGIN TRANSACTION;");
      for (const row of rows) {
        const values = columns.map((col) => {
          const val = row[col];
          if (val === undefined || val === null || val === "") {
            return null;
          }
          if (numericSet.has(col)) {
            const num = typeof val === "number" ? val : Number(val);
            return Number.isFinite(num) ? num : null;
          }
          return typeof val === "string" ? val : String(val);
        });
        stmt.run(values);
      }
      db.run("COMMIT;");
      stmt.free();
    }

    const execResult = db.exec(sql);
    if (!execResult || execResult.length === 0) {
      return { resultRows: [], resultColumns: [] };
    }
    const first = execResult[0];
    const resultColumns = first.columns;
    const resultRows = first.values.map((vals) => {
      const obj: Record<string, unknown> = {};
      resultColumns.forEach((colName, idx) => {
        obj[colName] = vals[idx];
      });
      return obj;
    });
    return { resultRows, resultColumns };
  } finally {
    db.close();
  }
}

function buildSchemaPromptBlock(schema: DatasetSchema): string {
  const samplePreview = (schema.sampleRows || []).slice(0, 5);
  return JSON.stringify(
    {
      table: "dataframe",
      total_rows: schema.rows,
      all_columns: schema.columns,
      numeric_columns: schema.numeric,
      categorical_columns: schema.categorical,
      original_column_aliases: schema.columnAliases,
      sample_rows: samplePreview,
    },
    null,
    2
  );
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label = "AI request"
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`AI_TIMEOUT: ${label} exceeded ${ms}ms`));
    }, ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function isQuotaOrBusyError(err: unknown): boolean {
  const rawMessage = err instanceof Error ? err.message : String(err);
  return (
    rawMessage.includes("RESOURCE_EXHAUSTED") ||
    rawMessage.includes("429") ||
    rawMessage.includes("UNAVAILABLE") ||
    rawMessage.includes("503") ||
    rawMessage.includes("high demand")
  );
}

function parseAiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (
    rawMessage.includes("API_KEY_INVALID") ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("not configured")
  ) {
    return {
      status: 400,
      message:
        "Gemini API key is missing or invalid. Please select a valid key in Settings > Secrets.",
    };
  }
  if (rawMessage.includes("RESOURCE_EXHAUSTED") || rawMessage.includes("429")) {
    return {
      status: 429,
      message:
        "Gemini API quota limit reached. Upgrade or select a billing-enabled API key in Settings > Secrets to increase your quota.",
    };
  }
  if (
    rawMessage.includes("AI_TIMEOUT") ||
    rawMessage.includes("UNAVAILABLE") ||
    rawMessage.includes("503") ||
    rawMessage.includes("high demand")
  ) {
    return {
      status: 503,
      message:
        "Gemini AI is temporarily experiencing high demand. Please retry in a moment.",
    };
  }
  return {
    status: 500,
    message: rawMessage || "Unexpected AI service error.",
  };
}

async function generateSqlWithGemini(
  question: string,
  schema: DatasetSchema,
  preferredLanguage: string
) {
  const ai = getGeminiClient();
  const schemaJson = buildSchemaPromptBlock(schema);

  const systemInstruction = `You are a multilingual Business Intelligence SQL & Analytics translator for non-technical users.
Convert the user's natural-language question (which may be in English, Hindi, Hinglish, Spanish, French, German, Arabic, Japanese, or any other language) into a valid SQLite SELECT query on the table "dataframe".

Strict Rules:
1. Table name MUST be dataframe.
2. Dialect MUST be standard SQLite SQL.
3. Wrap column names in double quotes like "column_name". Use ONLY exact normalized column names from all_columns.
4. Use original_column_aliases and sample_rows to understand what each column means even if the user refers to it in another language or casual phrasing (e.g., "मासिक आय" or "salary" -> "monthly_income").
5. If the user asks for an overview/dashboard (e.g. "create a dashboard", "analyze dataset", "overview"), return: SELECT * FROM dataframe LIMIT 500
6. Never invent non-existent columns (such as date, timestamp, created_at) unless present in all_columns. If the user asks about time/month without a date column, answer using available columns or return a helpful query with available columns.
7. Do NOT nest aggregate functions like AVG(COUNT(*)).
8. Always limit unaggregated row queries to at most 500 rows (LIMIT 500).
9. Set "isRelevant" to false ONLY if the user's request is completely unrelated gibberish or clearly asks about concepts absent from the dataset and cannot be mapped to any column or overall summary.
10. Write "plainIntent" and "unrelatedReason" in the same language as the user's question (or in Preferred output language if specified and not "Auto").`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      isRelevant: {
        type: Type.BOOLEAN,
        description:
          "True if the question relates to the dataset or asks for a general dashboard/summary.",
      },
      unrelatedReason: {
        type: Type.STRING,
        description:
          "If isRelevant is false, a polite 1-sentence explanation in the user's language listing available columns.",
      },
      sql: {
        type: Type.STRING,
        description: "Valid SQLite SELECT or WITH query on table dataframe.",
      },
      queryType: {
        type: Type.STRING,
        description: "One of: dashboard, compare, top, average, trend, table.",
      },
      detectedLanguage: {
        type: Type.STRING,
        description: "Detected language of the user's question (e.g., English, Hindi, Spanish).",
      },
      plainIntent: {
        type: Type.STRING,
        description:
          "A simple 1-sentence plain-language description of what this query shows, for non-technical users, in the response language.",
      },
    },
    required: ["isRelevant", "sql", "queryType", "detectedLanguage", "plainIntent"],
  };

  const contents = `Dataset Schema and Sample:\n${schemaJson}\n\nPreferred output language setting: ${preferredLanguage}\n\nUser Question (may be in English or any other language):\n${question}`;

  let response;
  try {
    response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
      },
    });
  } catch (err) {
    if (!isQuotaOrBusyError(err)) throw err;
    response = await ai.models.generateContent({
      model: GEMINI_LITE_MODEL,
      contents,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
      },
    });
  }

  const rawText = (response.text ?? "{}").trim();
  return JSON.parse(rawText) as {
    isRelevant: boolean;
    unrelatedReason?: string;
    sql: string;
    queryType: string;
    detectedLanguage: string;
    plainIntent: string;
  };
}

async function repairSqlWithGemini(
  question: string,
  schema: DatasetSchema,
  badSql: string,
  errorMessage: string
): Promise<string> {
  const ai = getGeminiClient();
  const schemaJson = buildSchemaPromptBlock(schema);

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Fix this broken SQLite SQL query. Return ONLY the corrected SQL string.

Dataset Schema:
${schemaJson}

Original Question:
${question}

Broken SQL:
${badSql}

SQLite Error:
${errorMessage}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        "You fix SQLite SQL queries. Return only valid SQLite SELECT or WITH SQL referencing table dataframe and exact column names from all_columns wrapped in double quotes. Never include markdown fences or explanations.",
    },
  });

  return extractSqlFromText(response.text ?? "");
}

async function generateInsightsWithGemini(params: {
  question: string;
  sql: string;
  resultRows: Record<string, unknown>[];
  totalRowCount: number;
  schema: DatasetSchema;
  targetLanguage: string;
}) {
  const ai = getGeminiClient();
  const previewRows = params.resultRows.slice(0, 40);

  const contents = `User Question: ${params.question || "Dataset Dashboard Overview"}
Executed SQL: ${params.sql}
Total Rows Returned: ${params.totalRowCount}
Columns: ${JSON.stringify(params.schema.columns)}
Sample Result Rows (up to 40):
${JSON.stringify(previewRows)}

Target Response Language: ${params.targetLanguage}`;

  const systemInstruction = `You are a friendly Business Intelligence Analyst explaining data findings to a non-technical user who does not know SQL.
Write ALL text fields in the Target Response Language (if Target Response Language is "Auto", match the language of User Question; default to English if User Question is empty).
Keep numbers accurate and strictly grounded in the Sample Result Rows and Total Rows Returned. Never invent numbers not supported by the data.
Keep explanations clear, jargon-free, and concise.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      overallSummary: {
        type: Type.STRING,
        description:
          "2-3 clear sentences summarizing the key takeaway from the query results in plain language.",
      },
      trendInsights: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "3 to 4 short bullet-point insights with concrete numbers from the data.",
      },
      followUpQuestions: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description:
          "3 concise follow-up questions the user could ask next about this dataset in the Target Response Language.",
      },
      chartNotes: {
        type: Type.OBJECT,
        properties: {
          bar: { type: Type.STRING },
          line: { type: Type.STRING },
          pie: { type: Type.STRING },
          scatter: { type: Type.STRING },
        },
        required: ["bar", "line", "pie", "scatter"],
      },
    },
    required: ["overallSummary", "trendInsights", "followUpQuestions", "chartNotes"],
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
      },
    });
  } catch (err) {
    if (!isQuotaOrBusyError(err)) throw err;
    response = await ai.models.generateContent({
      model: GEMINI_LITE_MODEL,
      contents,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
      },
    });
  }

  const rawText = (response.text ?? "{}").trim();
  return JSON.parse(rawText) as {
    overallSummary: string;
    trendInsights: string[];
    followUpQuestions: string[];
    chartNotes: {
      bar: string;
      line: string;
      pie: string;
      scatter: string;
    };
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "30mb" }));

  // Cache normalized dataset in server memory for fast SQL queries
  app.post("/api/dataset/load", (req: Request, res: Response) => {
    try {
      cleanExpiredDatasets();
      const { datasetId, columns, numeric, rows } = req.body as {
        datasetId?: string;
        columns?: string[];
        numeric?: string[];
        rows?: Record<string, unknown>[];
      };
      if (!datasetId || !Array.isArray(columns) || !Array.isArray(rows)) {
        res.status(400).json({ error: "Invalid dataset payload." });
        return;
      }
      datasetCache.set(datasetId, {
        columns,
        numeric: Array.isArray(numeric) ? numeric : [],
        rows,
        updatedAt: Date.now(),
      });
      res.json({ ok: true, datasetId, rowCount: rows.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to cache dataset.",
      });
    }
  });

  // Fetch public CSV, TSV, JSON, XML, Excel, or Google Sheets export URL
  app.post("/api/dataset/fetch-url", async (req: Request, res: Response) => {
    try {
      const { url } = req.body as { url?: string };
      if (!url || !url.trim()) {
        res.status(400).json({ error: "Please provide a valid URL." });
        return;
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url.trim());
      } catch {
        res.status(400).json({ error: "Invalid URL format. Include https:// or http://." });
        return;
      }

      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        res.status(400).json({ error: "Only HTTP and HTTPS URLs are supported." });
        return;
      }

      const host = parsedUrl.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "0.0.0.0" ||
        host === "::1" ||
        host.endsWith(".local") ||
        host.endsWith(".internal") ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        res.status(400).json({ error: "Private or local network URLs cannot be imported." });
        return;
      }

      const upstream = await fetch(parsedUrl.toString(), {
        headers: {
          "User-Agent": "DataLens-BI/1.0",
          Accept: "text/csv,application/json,application/xml,text/plain,*/*",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!upstream.ok) {
        res.status(400).json({
          error: `Could not fetch URL (HTTP ${upstream.status}). Make sure the link is publicly accessible.`,
        });
        return;
      }

      const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.byteLength > 15 * 1024 * 1024) {
        res.status(400).json({ error: "Remote file exceeds the 15 MB import limit." });
        return;
      }

      const lowerPath = parsedUrl.pathname.toLowerCase();
      const isExcelBinary =
        lowerPath.endsWith(".xlsx") ||
        lowerPath.endsWith(".xls") ||
        lowerPath.endsWith(".xlsm") ||
        lowerPath.endsWith(".ods") ||
        contentType.includes("spreadsheetml") ||
        contentType.includes("ms-excel");

      if (isExcelBinary) {
        res.json({
          kind: "binary",
          contentType,
          base64: buffer.toString("base64"),
        });
        return;
      }

      const text = buffer.toString("utf-8");
      if (
        contentType.includes("text/html") &&
        text.toLowerCase().includes("accounts.google.com")
      ) {
        res.status(400).json({
          error:
            "This Google Sheet requires sign-in. Set sharing to 'Anyone with the link can view' and try again.",
        });
        return;
      }

      res.json({
        kind: "text",
        contentType,
        text,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Failed to fetch remote dataset: ${err.message}`
            : "Failed to fetch remote dataset.",
      });
    }
  });

function buildDeterministicFallbackSql(
  question: string,
  schema: DatasetSchema
): {
  sql: string;
  queryType: string;
  plainIntent: string;
} {
  const q = (question || "").toLowerCase();
  const tokens = new Set(q.match(/[a-z0-9]+/g) || []);

  const scoreColumn = (col: string): number => {
    const colLower = col.toLowerCase();
    const aliasLower = (schema.columnAliases?.[col] || "").toLowerCase();
    if (q.includes(colLower) || (aliasLower && q.includes(aliasLower))) {
      return 100;
    }
    const parts = [
      ...colLower.split(/[_\W]+/),
      ...aliasLower.split(/[_\W]+/),
    ].filter((p) => p.length >= 3);
    return parts.reduce((acc, p) => acc + (tokens.has(p) ? 10 : 0), 0);
  };

  const ranked = [...schema.columns]
    .map((c) => ({ col: c, score: scoreColumn(c) }))
    .sort((a, b) => b.score - a.score);
  const matched = ranked.filter((r) => r.score > 0).map((r) => r.col);
  const matchedNumeric = matched.filter((c) => schema.numeric.includes(c));
  const matchedCategory = matched.filter((c) => schema.categorical.includes(c));

  const metric = matchedNumeric[0] || schema.numeric[0];
  const groupCol = matchedCategory[0] || schema.categorical[0];

  const topMatch = q.match(/\btop\s+(\d+)\b/i);
  if (topMatch || /\bhighest\b|\bbest\b|\bmaximum\b|\bशीर्ष\b/i.test(q)) {
    const limitN = topMatch ? Math.min(50, Math.max(1, Number(topMatch[1]))) : 10;
    if (metric && groupCol && (/\bby\b|\bper\b|\beach\b/i.test(q) || matchedCategory.length > 0)) {
      return {
        sql: `SELECT "${groupCol}", ROUND(SUM("${metric}"), 2) AS "total_${metric}" FROM dataframe GROUP BY "${groupCol}" ORDER BY "total_${metric}" DESC LIMIT ${limitN}`,
        queryType: "top",
        plainIntent: `Showing top ${limitN} ${groupCol.replace(/_/g, " ")} segments ranked by ${metric.replace(/_/g, " ")}.`,
      };
    }
    if (metric) {
      const cols = groupCol ? `"${groupCol}", "${metric}"` : `"${metric}"`;
      return {
        sql: `SELECT ${cols} FROM dataframe ORDER BY "${metric}" DESC LIMIT ${limitN}`,
        queryType: "top",
        plainIntent: `Showing top ${limitN} records ordered by ${metric.replace(/_/g, " ")}.`,
      };
    }
  }

  if (/\b(compare|vs|versus|between)\b/i.test(q) && matchedNumeric.length >= 2) {
    const m1 = matchedNumeric[0];
    const m2 = matchedNumeric[1];
    if (groupCol) {
      return {
        sql: `SELECT "${groupCol}", ROUND(AVG("${m1}"), 2) AS "avg_${m1}", ROUND(AVG("${m2}"), 2) AS "avg_${m2}" FROM dataframe GROUP BY "${groupCol}" LIMIT 50`,
        queryType: "compare",
        plainIntent: `Comparing ${m1.replace(/_/g, " ")} and ${m2.replace(/_/g, " ")} across ${groupCol.replace(/_/g, " ")}.`,
      };
    }
    return {
      sql: `SELECT "${m1}", "${m2}" FROM dataframe LIMIT 300`,
      queryType: "compare",
      plainIntent: `Comparing ${m1.replace(/_/g, " ")} against ${m2.replace(/_/g, " ")}.`,
    };
  }

  if (/\b(total|sum|कुल)\b/i.test(q) && metric && groupCol) {
    return {
      sql: `SELECT "${groupCol}", ROUND(SUM("${metric}"), 2) AS "total_${metric}", COUNT(*) AS "record_count" FROM dataframe GROUP BY "${groupCol}" ORDER BY "total_${metric}" DESC LIMIT 50`,
      queryType: "compare",
      plainIntent: `Showing total ${metric.replace(/_/g, " ")} grouped by ${groupCol.replace(/_/g, " ")}.`,
    };
  }

  if (/\b(average|avg|mean|औसत|promedio)\b/i.test(q) && metric) {
    if (groupCol) {
      return {
        sql: `SELECT "${groupCol}", ROUND(AVG("${metric}"), 2) AS "avg_${metric}", COUNT(*) AS "record_count" FROM dataframe GROUP BY "${groupCol}" ORDER BY "avg_${metric}" DESC LIMIT 50`,
        queryType: "average",
        plainIntent: `Showing average ${metric.replace(/_/g, " ")} across each ${groupCol.replace(/_/g, " ")}.`,
      };
    }
    return {
      sql: `SELECT ROUND(AVG("${metric}"), 2) AS "avg_${metric}" FROM dataframe`,
      queryType: "average",
      plainIntent: `Showing overall average ${metric.replace(/_/g, " ")}.`,
    };
  }

  if (/\b(count|how many|distribution|breakdown|कितने)\b/i.test(q) && groupCol) {
    return {
      sql: `SELECT "${groupCol}", COUNT(*) AS "record_count" FROM dataframe GROUP BY "${groupCol}" ORDER BY "record_count" DESC LIMIT 50`,
      queryType: "compare",
      plainIntent: `Showing record counts grouped by ${groupCol.replace(/_/g, " ")}.`,
    };
  }

  if (matched.length > 0) {
    const selected = matched.slice(0, 6).map((c) => `"${c}"`).join(", ");
    return {
      sql: `SELECT ${selected} FROM dataframe LIMIT 500`,
      queryType: "table",
      plainIntent: `Showing matching dataset columns (${matched.slice(0, 6).join(", ")}).`,
    };
  }

  return {
    sql: "SELECT * FROM dataframe LIMIT 500",
    queryType: "dashboard",
    plainIntent: "Showing active dataset overview across all available fields.",
  };
}

  // Multilingual Natural Language -> SQL -> SQLite execution -> AI insights
  app.post("/api/ai/query", async (req: Request, res: Response) => {
    try {
      const {
        datasetId,
        rows: inlineRows,
        schema,
        question,
        preferredLanguage = "Auto",
      } = req.body as {
        datasetId?: string;
        rows?: Record<string, unknown>[];
        schema: DatasetSchema;
        question: string;
        preferredLanguage?: string;
      };

      if (!question || !question.trim()) {
        res.status(400).json({ error: "Please enter a question." });
        return;
      }
      if (!schema || !Array.isArray(schema.columns) || schema.columns.length === 0) {
        res.status(400).json({ error: "Dataset schema is missing." });
        return;
      }

      let activeRows = inlineRows;
      if (!Array.isArray(activeRows) && datasetId) {
        const cached = datasetCache.get(datasetId);
        if (cached) {
          activeRows = cached.rows;
        }
      }
      if (!Array.isArray(activeRows)) {
        res.status(409).json({
          error: "Dataset session expired. Resyncing dataset...",
          code: "DATASET_CACHE_MISS",
        });
        return;
      }

      let generated: {
        isRelevant: boolean;
        unrelatedReason?: string;
        sql: string;
        queryType: string;
        detectedLanguage: string;
        plainIntent: string;
      };
      let aiSqlMs = 0;
      let usedQuotaFallback = false;
      let fallbackNotice: string | undefined;

      const aiStart = Date.now();
      try {
        generated = await withTimeout(
          generateSqlWithGemini(
            question.trim(),
            schema,
            preferredLanguage
          ),
          14000,
          "SQL generation"
        );
        aiSqlMs = Date.now() - aiStart;
      } catch (aiErr) {
        const parsedErr = parseAiError(aiErr);
        if (parsedErr.status === 429 || parsedErr.status === 503) {
          usedQuotaFallback = true;
          fallbackNotice =
            parsedErr.status === 503
              ? "Gemini AI is temporarily busy — your query ran on the built-in local SQL engine."
              : "Gemini API quota limit reached — your query ran on the built-in local SQL engine. Select a billing-enabled API key in Settings > Secrets for higher quota.";
          const localPlan = buildDeterministicFallbackSql(question.trim(), schema);
          generated = {
            isRelevant: true,
            sql: localPlan.sql,
            queryType: localPlan.queryType,
            detectedLanguage:
              preferredLanguage !== "Auto" ? preferredLanguage : "English",
            plainIntent: localPlan.plainIntent,
          };
          aiSqlMs = Date.now() - aiStart;
        } else {
          throw aiErr;
        }
      }

      if (!generated.isRelevant) {
        res.json({
          blocked: true,
          reason:
            generated.unrelatedReason ||
            "Your question does not appear to match the columns in this dataset. Try asking about the available columns.",
          detectedLanguage: generated.detectedLanguage || "English",
        });
        return;
      }

      let sql = extractSqlFromText(generated.sql);
      let querySource = usedQuotaFallback ? "local_sql" : "gemini";
      let execOut: { resultRows: Record<string, unknown>[]; resultColumns: string[] };
      const sqlStart = Date.now();

      try {
        execOut = await executeSqliteQuery(
          activeRows,
          schema.columns,
          schema.numeric,
          sql
        );
      } catch (sqlErr) {
        if (usedQuotaFallback) {
          sql = "SELECT * FROM dataframe LIMIT 500";
          execOut = await executeSqliteQuery(
            activeRows,
            schema.columns,
            schema.numeric,
            sql
          );
        } else {
          try {
            const errMsg = sqlErr instanceof Error ? sqlErr.message : String(sqlErr);
            const repairedSql = await withTimeout(
              repairSqlWithGemini(
                question.trim(),
                schema,
                sql,
                errMsg
              ),
              10000,
              "SQL repair"
            );
            sql = repairedSql;
            querySource = "repaired";
            execOut = await executeSqliteQuery(
              activeRows,
              schema.columns,
              schema.numeric,
              repairedSql
            );
          } catch {
            usedQuotaFallback = true;
            const localPlan = buildDeterministicFallbackSql(question.trim(), schema);
            sql = localPlan.sql;
            querySource = "local_sql";
            execOut = await executeSqliteQuery(
              activeRows,
              schema.columns,
              schema.numeric,
              sql
            );
          }
        }
      }
      const sqlExecMs = Date.now() - sqlStart;

      const targetLang =
        preferredLanguage !== "Auto"
          ? preferredLanguage
          : generated.detectedLanguage || "English";

      let insights = null;
      if (!usedQuotaFallback) {
        try {
          insights = await withTimeout(
            generateInsightsWithGemini({
              question: question.trim(),
              sql,
              resultRows: execOut.resultRows,
              totalRowCount: execOut.resultRows.length,
              schema,
              targetLanguage: targetLang,
            }),
            10000,
            "Insights generation"
          );
        } catch {
          insights = null;
        }
      }

      res.json({
        blocked: false,
        sql,
        queryType: generated.queryType || "table",
        querySource,
        detectedLanguage: generated.detectedLanguage || "English",
        plainIntent: generated.plainIntent || "",
        fallbackNotice,
        resultRows: execOut.resultRows,
        resultColumns: execOut.resultColumns,
        insights,
        timings: {
          aiSqlMs,
          sqlExecMs,
          repaired: querySource === "repaired",
        },
      });
    } catch (err) {
      const parsed = parseAiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Execute manually edited read-only SQL directly against active dataset
  app.post("/api/sql/execute", async (req: Request, res: Response) => {
    try {
      const { datasetId, rows: inlineRows, schema, sql } = req.body as {
        datasetId?: string;
        rows?: Record<string, unknown>[];
        schema: DatasetSchema;
        sql: string;
      };

      if (!sql || !sql.trim()) {
        res.status(400).json({ error: "SQL query cannot be empty." });
        return;
      }
      if (!schema || !Array.isArray(schema.columns) || schema.columns.length === 0) {
        res.status(400).json({ error: "Dataset schema is missing." });
        return;
      }

      let activeRows = inlineRows;
      if (!Array.isArray(activeRows) && datasetId) {
        const cached = datasetCache.get(datasetId);
        if (cached) {
          activeRows = cached.rows;
        }
      }
      if (!Array.isArray(activeRows)) {
        res.status(409).json({
          error: "Dataset session expired. Resyncing dataset...",
          code: "DATASET_CACHE_MISS",
        });
        return;
      }

      const cleanedSql = extractSqlFromText(sql);
      const startMs = Date.now();
      const execOut = await executeSqliteQuery(
        activeRows,
        schema.columns,
        schema.numeric,
        cleanedSql
      );
      const sqlExecMs = Date.now() - startMs;

      res.json({
        sql: cleanedSql,
        resultRows: execOut.resultRows,
        resultColumns: execOut.resultColumns,
        timings: {
          aiSqlMs: 0,
          sqlExecMs,
          repaired: false,
        },
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "SQL execution failed.",
      });
    }
  });

  // Universal audio transcription via gemini-3.5-transcribe for Mic Mode
  app.post("/api/ai/transcribe", async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = "audio/webm", preferredLanguage = "Auto" } =
        req.body as {
          audioBase64?: string;
          mimeType?: string;
          preferredLanguage?: string;
        };

      if (!audioBase64) {
        res.status(400).json({ error: "No audio recording received." });
        return;
      }

      const ai = getGeminiClient();
      const langHint =
        preferredLanguage && preferredLanguage !== "Auto"
          ? ` The speaker is likely speaking ${preferredLanguage}.`
          : "";

      const response = await ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: `Transcribe this spoken business analytics question accurately in its original language.${langHint} Return only the clean transcribed question text without quotes or extra commentary.`,
            },
          ],
        },
      });

      const transcript = (response.text ?? "").trim();
      res.json({ transcript });
    } catch (err) {
      const parsed = parseAiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Explain current dataset or filtered view with Gemini in user's chosen language
  app.post("/api/ai/explain", async (req: Request, res: Response) => {
    try {
      const {
        schema,
        sampleRows,
        totalRowCount,
        question = "Create an executive overview dashboard of this dataset",
        sql = "SELECT * FROM dataframe LIMIT 500",
        preferredLanguage = "English",
      } = req.body as {
        schema: DatasetSchema;
        sampleRows: Record<string, unknown>[];
        totalRowCount: number;
        question?: string;
        sql?: string;
        preferredLanguage?: string;
      };

      if (!schema || !Array.isArray(sampleRows)) {
        res.status(400).json({ error: "Missing dataset summary for AI explanation." });
        return;
      }

      const targetLang = preferredLanguage === "Auto" ? "English" : preferredLanguage;
      const insights = await withTimeout(
        generateInsightsWithGemini({
          question,
          sql,
          resultRows: sampleRows,
          totalRowCount: totalRowCount ?? sampleRows.length,
          schema,
          targetLanguage: targetLang,
        }),
        14000,
        "AI explanation"
      );

      res.json({ insights });
    } catch (err) {
      const parsed = parseAiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Direct desktop download route for the 10-slide presentation file
  app.get("/DataLens_BI_Presentation_10_Slides.pptx", (_req: Request, res: Response) => {
    const publicPptx = path.resolve(
      process.cwd(),
      "public",
      "DataLens_BI_Presentation_10_Slides.pptx"
    );
    const distPptx = path.resolve(
      process.cwd(),
      "dist",
      "DataLens_BI_Presentation_10_Slides.pptx"
    );
    const target = fs.existsSync(publicPptx) ? publicPptx : distPptx;
    if (!fs.existsSync(target)) {
      res.status(404).send("Presentation file not found.");
      return;
    }
    res.download(target, "DataLens_BI_Presentation_10_Slides.pptx");
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Ensure JSON/body errors on API requests never return HTML pages
  app.use(
    (
      err: Error,
      req: Request,
      res: Response,
      next: (err?: unknown) => void
    ) => {
      if (req.path.startsWith("/api/")) {
        res.status(400).json({
          error: err?.message || "Malformed API request payload.",
        });
        return;
      }
      next(err);
    }
  );

  // Production static vs Vite dev middleware
  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`DataLens BI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
