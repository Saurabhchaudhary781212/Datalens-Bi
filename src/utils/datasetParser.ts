import Papa from "papaparse";
import * as XLSX from "xlsx";
import type { DataRow, DatasetSchema, FilterState, ParsedDataset } from "../types/bi";

export function sanitizeColumnName(name: string): string {
  let text = String(name ?? "").trim().toLowerCase();
  text = text.replace(/[^a-z0-9]+/g, "_");
  text = text.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
  if (!text) text = "col";
  if (/^\d/.test(text)) text = `c_${text}`;
  return text;
}

function cleanNumericCandidate(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Strip common currency symbols and thousands commas
  const normalized = trimmed.replace(/^[$€£¥₹]\s*/, "").replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeRawRows(
  rawRows: Array<Record<string, unknown>>,
  rawHeaders: string[]
): {
  rows: DataRow[];
  schema: DatasetSchema;
  renameMap: Array<{ original: string; normalized: string }>;
} {
  const used = new Set<string>();
  const headerToNormalized = new Map<string, string>();
  const renameMap: Array<{ original: string; normalized: string }> = [];
  const columnAliases: Record<string, string> = {};

  for (const rawHeader of rawHeaders) {
    const orig = String(rawHeader ?? "").trim() || "Column";
    const base = sanitizeColumnName(orig);
    let candidate = base;
    let i = 1;
    while (used.has(candidate)) {
      i += 1;
      candidate = `${base}_${i}`;
    }
    used.add(candidate);
    headerToNormalized.set(rawHeader, candidate);
    renameMap.push({ original: orig, normalized: candidate });
    columnAliases[candidate] = orig;
  }

  const normalizedColumns = Array.from(headerToNormalized.values());

  // Determine which columns are predominantly numeric
  const numericCols: string[] = [];
  const categoricalCols: string[] = [];

  const sampleSize = Math.min(rawRows.length, 300);
  for (const rawHeader of rawHeaders) {
    const normCol = headerToNormalized.get(rawHeader)!;
    let nonEmpty = 0;
    let numericCount = 0;

    for (let i = 0; i < sampleSize; i += 1) {
      const v = rawRows[i]?.[rawHeader];
      if (v === undefined || v === null || String(v).trim() === "") continue;
      nonEmpty += 1;
      if (cleanNumericCandidate(v) !== null) {
        numericCount += 1;
      }
    }

    if (nonEmpty > 0 && numericCount / nonEmpty >= 0.85) {
      numericCols.push(normCol);
    } else {
      categoricalCols.push(normCol);
    }
  }

  const numericSet = new Set(numericCols);
  const rows: DataRow[] = rawRows
    .filter((r) =>
      rawHeaders.some((h) => {
        const val = r[h];
        return val !== undefined && val !== null && String(val).trim() !== "";
      })
    )
    .map((r) => {
      const out: DataRow = {};
      for (const rawHeader of rawHeaders) {
        const normCol = headerToNormalized.get(rawHeader)!;
        const val = r[rawHeader];
        if (val === undefined || val === null || String(val).trim() === "") {
          out[normCol] = null;
        } else if (numericSet.has(normCol)) {
          out[normCol] = cleanNumericCandidate(val);
        } else {
          out[normCol] = String(val).trim();
        }
      }
      return out;
    });

  const schema: DatasetSchema = {
    rows: rows.length,
    columns: normalizedColumns,
    numeric: numericCols,
    categorical: categoricalCols,
    columnAliases,
    sampleRows: rows.slice(0, 5),
  };

  return { rows, schema, renameMap };
}

function decodeHtmlPreCsv(buffer: ArrayBuffer): string | null {
  const decoder = new TextDecoder("latin1");
  const decoded = decoder.decode(buffer);
  const lower = decoded.toLowerCase();
  if (lower.includes("bplist00") && lower.includes("<pre")) {
    const preStart = lower.indexOf("<pre");
    const preOpenEnd = decoded.indexOf(">", preStart);
    const preEnd = lower.indexOf("</pre>", preOpenEnd);
    if (preOpenEnd !== -1 && preEnd !== -1) {
      const doc = new DOMParser().parseFromString(
        decoded.slice(preOpenEnd + 1, preEnd),
        "text/html"
      );
      return (doc.body.textContent || "").trim();
    }
  }
  return null;
}

function parseCsvText(text: string): {
  rows: Array<Record<string, unknown>>;
  headers: string[];
} {
  const parsed = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
    delimitersToGuess: [",", "\t", ";", "|"],
  });
  const headers = (parsed.meta.fields || []).filter((h) => h !== undefined);
  return { rows: parsed.data || [], headers };
}

function flattenObject(
  obj: Record<string, unknown>,
  prefix = "",
  depth = 0
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}_${key}` : key;
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      depth < 2
    ) {
      Object.assign(
        out,
        flattenObject(value as Record<string, unknown>, nextKey, depth + 1)
      );
    } else if (Array.isArray(value)) {
      out[nextKey] = value
        .map((item) =>
          item !== null && typeof item === "object"
            ? JSON.stringify(item)
            : String(item ?? "")
        )
        .join(", ");
    } else {
      out[nextKey] = value;
    }
  }
  return out;
}

function extractRecordArrayFromJson(parsed: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(parsed)) {
    return parsed.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === "object" && !Array.isArray(item)
    );
  }
  if (parsed !== null && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const preferredKeys = ["data", "records", "results", "rows", "items", "entries"];
    for (const key of preferredKeys) {
      if (Array.isArray(obj[key])) {
        const arr = extractRecordArrayFromJson(obj[key]);
        if (arr.length > 0) return arr;
      }
    }
    for (const val of Object.values(obj)) {
      if (Array.isArray(val)) {
        const arr = extractRecordArrayFromJson(val);
        if (arr.length > 0) return arr;
      }
    }
    // Single object row fallback
    return [obj];
  }
  return [];
}

export function parseJsonText(
  text: string,
  sourceName: string,
  fileType: "json" | "url" | "paste" = "json"
): ParsedDataset {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("The JSON content is empty.");
  }

  let rawObjects: Array<Record<string, unknown>> = [];
  let formatLabel = "JSON";

  try {
    const parsed = JSON.parse(trimmed);
    rawObjects = extractRecordArrayFromJson(parsed);
  } catch {
    // Try NDJSON / JSONL (one JSON object per line)
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const ndObjects: Array<Record<string, unknown>> = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          ndObjects.push(obj as Record<string, unknown>);
        }
      } catch {
        ndObjects.length = 0;
        break;
      }
    }
    if (ndObjects.length > 0) {
      rawObjects = ndObjects;
      formatLabel = "JSONL / NDJSON";
    }
  }

  if (rawObjects.length === 0) {
    throw new Error(
      "Could not find a valid JSON array of records (or NDJSON lines)."
    );
  }

  const flattenedRows = rawObjects.map((r) => flattenObject(r));
  const headerSet = new Set<string>();
  for (const row of flattenedRows.slice(0, 100)) {
    Object.keys(row).forEach((k) => headerSet.add(k));
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0) {
    throw new Error("JSON records contain no readable fields.");
  }

  const { rows, schema, renameMap } = normalizeRawRows(flattenedRows, headers);
  return {
    id: `${sourceName}-${Date.now()}`,
    name: sourceName,
    fileType,
    encodingOrSheet: formatLabel,
    rows,
    schema,
    renameMap,
  };
}

export function parseXmlText(
  text: string,
  sourceName: string,
  fileType: "xml" | "url" | "paste" = "xml"
): ParsedDataset {
  const doc = new DOMParser().parseFromString(text.trim(), "application/xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) {
    throw new Error("Invalid XML structure. Please check XML syntax.");
  }

  const root = doc.documentElement;
  if (!root) {
    throw new Error("XML document has no root element.");
  }

  // Find candidate repeating record elements
  const children = Array.from(root.children);
  let recordNodes = children;
  if (children.length === 1 && children[0].children.length > 0) {
    recordNodes = Array.from(children[0].children);
  }

  if (recordNodes.length === 0) {
    throw new Error("Could not find repeating data records inside XML.");
  }

  const rawRows: Array<Record<string, unknown>> = recordNodes.map((node) => {
    const rec: Record<string, unknown> = {};
    for (const attr of Array.from(node.attributes)) {
      rec[attr.name] = attr.value;
    }
    const subElements = Array.from(node.children);
    if (subElements.length === 0) {
      rec[node.tagName] = (node.textContent || "").trim();
    } else {
      for (const child of subElements) {
        if (child.children.length > 0) {
          for (const grandChild of Array.from(child.children)) {
            rec[`${child.tagName}_${grandChild.tagName}`] = (
              grandChild.textContent || ""
            ).trim();
          }
        } else {
          rec[child.tagName] = (child.textContent || "").trim();
        }
      }
    }
    return rec;
  });

  const headerSet = new Set<string>();
  for (const row of rawRows.slice(0, 100)) {
    Object.keys(row).forEach((k) => headerSet.add(k));
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0) {
    throw new Error("XML records contain no fields.");
  }

  const { rows, schema, renameMap } = normalizeRawRows(rawRows, headers);
  return {
    id: `${sourceName}-${Date.now()}`,
    name: sourceName,
    fileType,
    encodingOrSheet: "XML Table",
    rows,
    schema,
    renameMap,
  };
}

function parseMarkdownTableText(text: string): {
  rows: Array<Record<string, unknown>>;
  headers: string[];
} | null {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && l.includes("|", 1));

  if (lines.length < 3) return null;
  const splitPipeRow = (line: string) =>
    line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const headers = splitPipeRow(lines[0]).filter(Boolean);
  const separatorCells = splitPipeRow(lines[1]);
  const isSeparator = separatorCells.every((c) => /^:?-{2,}:?$/.test(c));
  if (!isSeparator || headers.length === 0) return null;

  const rows: Array<Record<string, unknown>> = [];
  for (const line of lines.slice(2)) {
    const cells = splitPipeRow(line);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      obj[h] = cells[i] ?? "";
    });
    rows.push(obj);
  }
  return rows.length > 0 ? { rows, headers } : null;
}

function parseHtmlTableText(text: string): {
  rows: Array<Record<string, unknown>>;
  headers: string[];
} | null {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const table = doc.querySelector("table");
  if (!table) return null;

  const trs = Array.from(table.querySelectorAll("tr"));
  if (trs.length < 2) return null;

  const firstCells = Array.from(trs[0].querySelectorAll("th, td")).map((el) =>
    (el.textContent || "").trim()
  );
  const headers = firstCells.map((h, i) => h || `Column_${i + 1}`);
  const rows: Array<Record<string, unknown>> = [];

  for (const tr of trs.slice(1)) {
    const cells = Array.from(tr.querySelectorAll("td, th")).map((el) =>
      (el.textContent || "").trim()
    );
    if (cells.length === 0) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      obj[h] = cells[i] ?? "";
    });
    rows.push(obj);
  }

  return rows.length > 0 ? { rows, headers } : null;
}

export function parseStructuredText(
  text: string,
  sourceName = "Pasted Dataset",
  fileType: "paste" | "url" | "csv" | "json" | "xml" = "paste"
): ParsedDataset {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Input data is empty.");
  }

  // 1. JSON / NDJSON detection
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      return parseJsonText(
        trimmed,
        sourceName,
        fileType === "url" ? "url" : fileType === "json" ? "json" : "paste"
      );
    } catch {
      // Fall through if braces were accidental in text
    }
  }

  // 2. HTML Table detection
  if (/<table[\s>]/i.test(trimmed)) {
    const htmlParsed = parseHtmlTableText(trimmed);
    if (htmlParsed) {
      const { rows, schema, renameMap } = normalizeRawRows(
        htmlParsed.rows,
        htmlParsed.headers
      );
      return {
        id: `${sourceName}-${Date.now()}`,
        name: sourceName,
        fileType,
        encodingOrSheet: "HTML Table",
        rows,
        schema,
        renameMap,
      };
    }
  }

  // 3. XML detection
  if (trimmed.startsWith("<")) {
    return parseXmlText(
      trimmed,
      sourceName,
      fileType === "url" ? "url" : "paste"
    );
  }

  // 4. Markdown Table detection
  const mdParsed = parseMarkdownTableText(trimmed);
  if (mdParsed) {
    const { rows, schema, renameMap } = normalizeRawRows(
      mdParsed.rows,
      mdParsed.headers
    );
    return {
      id: `${sourceName}-${Date.now()}`,
      name: sourceName,
      fileType,
      encodingOrSheet: "Markdown Table",
      rows,
      schema,
      renameMap,
    };
  }

  // 5. Delimited (CSV / TSV from Excel / Semicolon / Pipe)
  const parsed = parseCsvText(trimmed);
  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    throw new Error(
      "Could not detect valid columns and rows. Try CSV, TSV (Excel copy-paste), JSON, XML, or Markdown tables."
    );
  }
  const hasTabs = trimmed.split(/\r?\n/, 3).some((l) => l.includes("\t"));
  const { rows, schema, renameMap } = normalizeRawRows(
    parsed.rows,
    parsed.headers
  );
  return {
    id: `${sourceName}-${Date.now()}`,
    name: sourceName,
    fileType,
    encodingOrSheet:
      fileType === "url"
        ? hasTabs
          ? "Remote TSV"
          : "Remote CSV"
        : hasTabs
        ? "Pasted TSV (Spreadsheet)"
        : "Pasted CSV",
    rows,
    schema,
    renameMap,
  };
}

export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer,
  sourceName: string,
  requestedSheet?: string,
  fileType: "excel" | "url" = "excel"
): ParsedDataset {
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetNames = workbook.SheetNames;
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error("The workbook contains no readable sheets.");
  }
  const activeSheet =
    requestedSheet && sheetNames.includes(requestedSheet)
      ? requestedSheet
      : sheetNames[0];
  const worksheet = workbook.Sheets[activeSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: null,
  });
  const headerSet = new Set<string>();
  for (const row of rawRows.slice(0, 50)) {
    Object.keys(row).forEach((k) => headerSet.add(k));
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0 || rawRows.length === 0) {
    throw new Error(`Sheet "${activeSheet}" appears to be empty.`);
  }
  const { rows, schema, renameMap } = normalizeRawRows(rawRows, headers);
  return {
    id: `${sourceName}-${Date.now()}`,
    name: sourceName,
    fileType,
    encodingOrSheet: `Excel Sheet: ${activeSheet}`,
    sheetNames,
    activeSheet,
    rows,
    schema,
    renameMap,
  };
}

export async function parseUploadedFile(
  file: File,
  requestedSheet?: string
): Promise<ParsedDataset> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";

  if (ext === "xlsx" || ext === "xls" || ext === "xlsm" || ext === "ods") {
    const buffer = await file.arrayBuffer();
    return parseWorkbookArrayBuffer(buffer, file.name, requestedSheet, "excel");
  }

  if (ext === "json" || ext === "jsonl" || ext === "ndjson") {
    const text = await file.text();
    return parseJsonText(text, file.name, "json");
  }

  if (ext === "xml") {
    const text = await file.text();
    return parseXmlText(text, file.name, "xml");
  }

  if (ext === "html" || ext === "htm") {
    const text = await file.text();
    const htmlParsed = parseHtmlTableText(text);
    if (!htmlParsed) {
      throw new Error("No HTML <table> found in the uploaded HTML file.");
    }
    const { rows, schema, renameMap } = normalizeRawRows(
      htmlParsed.rows,
      htmlParsed.headers
    );
    return {
      id: `${file.name}-${Date.now()}`,
      name: file.name,
      fileType: "csv",
      encodingOrSheet: "HTML Table",
      rows,
      schema,
      renameMap,
    };
  }

  // CSV / TSV / TXT fallback decoding
  const buffer = await file.arrayBuffer();
  const embeddedCsv = decodeHtmlPreCsv(buffer);
  let encodingUsed = "utf-8";
  let rawRows: Array<Record<string, unknown>> = [];
  let headers: string[] = [];

  if (embeddedCsv) {
    encodingUsed = "embedded-csv-from-html";
    const parsed = parseCsvText(embeddedCsv);
    rawRows = parsed.rows;
    headers = parsed.headers;
  } else {
    const encodings = ["utf-8", "windows-1252", "iso-8859-1"];
    for (const enc of encodings) {
      try {
        const text = new TextDecoder(enc, { fatal: enc === "utf-8" }).decode(buffer);
        const parsed = parseCsvText(text);
        const badCols = parsed.headers.some((h) =>
          h.toLowerCase().includes("bplist00")
        );
        if (parsed.headers.length >= 1 && !badCols) {
          encodingUsed = enc;
          rawRows = parsed.rows;
          headers = parsed.headers;
          break;
        }
      } catch {
        continue;
      }
    }
    if (headers.length === 0) {
      encodingUsed = "utf-8 (replacement)";
      const text = new TextDecoder("utf-8").decode(buffer);
      const parsed = parseCsvText(text);
      rawRows = parsed.rows;
      headers = parsed.headers;
    }
  }

  if (headers.length === 0 || rawRows.length === 0) {
    throw new Error("Could not find valid columns or rows in this file.");
  }

  const { rows, schema, renameMap } = normalizeRawRows(rawRows, headers);
  return {
    id: `${file.name}-${file.size}-${Date.now()}`,
    name: file.name,
    fileType: "csv",
    encodingOrSheet: `${ext === "tsv" ? "TSV" : "CSV"} (${encodingUsed})`,
    rows,
    schema,
    renameMap,
  };
}

export function normalizeRemoteImportUrl(rawUrl: string): {
  fetchUrl: string;
  displayName: string;
  isGoogleSheet: boolean;
} {
  const trimmed = rawUrl.trim();
  const sheetMatch = trimmed.match(
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i
  );
  if (sheetMatch) {
    const sheetId = sheetMatch[1];
    const gidMatch = trimmed.match(/[?#&]gid=(\d+)/i);
    const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : "";
    return {
      fetchUrl: `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`,
      displayName: `Google Sheet (${sheetId.slice(0, 8)}...)`,
      isGoogleSheet: true,
    };
  }

  const githubMatch = trimmed.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i
  );
  if (githubMatch) {
    const [, owner, repo, rest] = githubMatch;
    const raw = `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
    return {
      fetchUrl: raw,
      displayName: rest.split("/").pop() || "GitHub Dataset",
      isGoogleSheet: false,
    };
  }

  try {
    const u = new URL(trimmed);
    const tail = u.pathname.split("/").filter(Boolean).pop() || u.hostname;
    return {
      fetchUrl: trimmed,
      displayName: decodeURIComponent(tail),
      isGoogleSheet: false,
    };
  } catch {
    return {
      fetchUrl: trimmed,
      displayName: "Remote Dataset",
      isGoogleSheet: false,
    };
  }
}

export function mergeAppendDatasets(
  base: ParsedDataset,
  incoming: ParsedDataset
): {
  merged: ParsedDataset;
  matchedColumns: number;
  addedRows: number;
} {
  const allColSet = new Set([...base.schema.columns, ...incoming.schema.columns]);
  const allColumns = Array.from(allColSet);

  const matchedColumns = incoming.schema.columns.filter((c) =>
    base.schema.columns.includes(c)
  ).length;

  const combinedAliases: Record<string, string> = {
    ...incoming.schema.columnAliases,
    ...base.schema.columnAliases,
  };

  const mergedRows: DataRow[] = [...base.rows, ...incoming.rows].map((row) => {
    const out: DataRow = {};
    for (const col of allColumns) {
      out[col] = row[col] !== undefined ? row[col] : null;
    }
    return out;
  });

  const mergedSchema = deriveSchemaFromRows(mergedRows, combinedAliases);
  const renameMap = allColumns.map((col) => ({
    original: combinedAliases[col] || col,
    normalized: col,
  }));

  return {
    merged: {
      ...base,
      id: `${base.id}-merged-${Date.now()}`,
      name: `${base.name} + ${incoming.name}`,
      encodingOrSheet: `${base.encodingOrSheet} (+ ${incoming.rows.length.toLocaleString()} appended)`,
      rows: mergedRows,
      schema: mergedSchema,
      renameMap,
    },
    matchedColumns,
    addedRows: incoming.rows.length,
  };
}

export function applyDatasetFilters(
  rows: DataRow[],
  filters: FilterState
): DataRow[] {
  const catEntries = Object.entries(filters.categorical).filter(
    ([, selected]) => selected.length > 0
  );
  const numEntries = Object.entries(filters.numeric).filter(
    ([, range]) => range.enabled
  );

  if (catEntries.length === 0 && numEntries.length === 0) {
    return rows;
  }

  return rows.filter((row) => {
    for (const [col, selected] of catEntries) {
      const val = row[col] === null || row[col] === undefined ? "Unknown" : String(row[col]);
      if (!selected.includes(val)) return false;
    }
    for (const [col, range] of numEntries) {
      const raw = row[col];
      if (typeof raw !== "number" || !Number.isFinite(raw)) return false;
      if (raw < range.min || raw > range.max) return false;
    }
    return true;
  });
}

export function deriveSchemaFromRows(
  rows: DataRow[],
  baseAliases: Record<string, string> = {}
): DatasetSchema {
  if (rows.length === 0) {
    return {
      rows: 0,
      columns: [],
      numeric: [],
      categorical: [],
      columnAliases: baseAliases,
      sampleRows: [],
    };
  }
  const columns = Object.keys(rows[0]);
  const numeric: string[] = [];
  const categorical: string[] = [];

  for (const col of columns) {
    let nonEmpty = 0;
    let numCount = 0;
    for (let i = 0; i < Math.min(rows.length, 100); i += 1) {
      const v = rows[i][col];
      if (v === null || v === undefined || v === "") continue;
      nonEmpty += 1;
      if (typeof v === "number" && Number.isFinite(v)) {
        numCount += 1;
      }
    }
    if (nonEmpty > 0 && numCount / nonEmpty >= 0.8) {
      numeric.push(col);
    } else {
      categorical.push(col);
    }
  }

  return {
    rows: rows.length,
    columns,
    numeric,
    categorical,
    columnAliases: baseAliases,
    sampleRows: rows.slice(0, 5),
  };
}
