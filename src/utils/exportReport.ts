import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type {
  ChartInsights,
  DashboardCharts,
  DataRow,
  KpiCardData,
} from "../types/bi";
import { formatMetricValue, formatTitle } from "./chartBuilder";

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCsv(
  rows: DataRow[],
  columns: string[],
  filename = "dashboard_results.csv"
) {
  const csvEscape = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const header = columns.map(csvEscape).join(",");
  const lines = rows.map((r) => columns.map((c) => csvEscape(r[c])).join(","));
  const csv = [header, ...lines].join("\n");
  triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), filename);
}

export function downloadExcel(
  rows: DataRow[],
  columns: string[],
  filename = "dashboard_results.xlsx"
) {
  const orderedRows = rows.map((r) => {
    const obj: Record<string, unknown> = {};
    for (const c of columns) {
      obj[c] = r[c] ?? "";
    }
    return obj;
  });
  const worksheet = XLSX.utils.json_to_sheet(orderedRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Results");
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  triggerDownload(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    filename
  );
}

export function downloadHtmlReport(params: {
  datasetName: string;
  question: string;
  sql: string;
  queryType: string;
  querySource: string;
  kpis: KpiCardData[];
  charts: DashboardCharts;
  insights: ChartInsights;
  rows: DataRow[];
  columns: string[];
}) {
  const {
    datasetName,
    question,
    sql,
    queryType,
    querySource,
    kpis,
    charts,
    insights,
    rows,
    columns,
  } = params;

  const kpiHtml = kpis
    .map(
      (k) => `
      <div class="kpi">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-val">${escapeHtml(k.value)}</div>
        <div class="kpi-sub">${escapeHtml(k.detail)}</div>
      </div>`
    )
    .join("");

  const tableHeader = columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("");
  const tableRows = rows
    .slice(0, 60)
    .map(
      (r) =>
        `<tr>${columns
          .map((c) => `<td>${escapeHtml(String(r[c] ?? ""))}</td>`)
          .join("")}</tr>`
    )
    .join("");

  const chartSummarySection = [
    charts.bar
      ? `<div class="card"><h3>${escapeHtml(charts.bar.title)}</h3><p>${escapeHtml(insights.chartNotes.bar)}</p></div>`
      : "",
    charts.line
      ? `<div class="card"><h3>${escapeHtml(charts.line.title)}</h3><p>${escapeHtml(insights.chartNotes.line)}</p></div>`
      : "",
    charts.pie
      ? `<div class="card"><h3>${escapeHtml(charts.pie.title)}</h3><p>${escapeHtml(insights.chartNotes.pie)}</p></div>`
      : "",
    charts.scatter
      ? `<div class="card"><h3>${escapeHtml(charts.scatter.title)}</h3><p>${escapeHtml(insights.chartNotes.scatter)}</p></div>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>DataLens BI Report — ${escapeHtml(datasetName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px; }
  .wrap { max-width: 1100px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
  h1 { margin: 0 0 6px; font-size: 24px; }
  .meta { color: #64748b; font-size: 13px; margin-bottom: 24px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; }
  .kpi-label { font-size: 12px; color: #64748b; font-weight: 600; }
  .kpi-val { font-size: 22px; font-weight: 700; margin: 4px 0; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 12px; color: #64748b; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-bottom: 24px; }
  .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; }
  .card h3 { margin: 0 0 6px; font-size: 15px; }
  .card p { margin: 0; font-size: 13px; color: #475569; line-height: 1.5; }
  pre { background: #0f172a; color: #f8fafc; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>DataLens BI Report</h1>
    <div class="meta">Dataset: ${escapeHtml(datasetName)} · Question: ${escapeHtml(question || "Dashboard Overview")} · Type: ${escapeHtml(queryType)} · Source: ${escapeHtml(querySource)} · Generated: ${new Date().toLocaleString()}</div>
    <div class="kpis">${kpiHtml}</div>
    <h2>Executive Summary</h2>
    <p>${escapeHtml(insights.overallSummary)}</p>
    <ul>${insights.trendInsights.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
    <h2>Chart Insights</h2>
    <div class="grid">${chartSummarySection}</div>
    <h2>Generated SQL</h2>
    <pre>${escapeHtml(sql)}</pre>
    <h2>Data Preview (First ${Math.min(rows.length, 60)} Rows)</h2>
    <table><thead><tr>${tableHeader}</tr></thead><tbody>${tableRows}</tbody></table>
  </div>
</body>
</html>`;

  triggerDownload(
    new Blob([html], { type: "text/html;charset=utf-8;" }),
    "datalens_bi_report.html"
  );
}

const PDF_PALETTE = [
  "#0284c7",
  "#2563eb",
  "#059669",
  "#7c3aed",
  "#d97706",
  "#0891b2",
  "#db2777",
];

function hasNonLatin1Chars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 255) return true;
  }
  return false;
}

function renderUnicodeParagraphImage(
  text: string,
  maxWidthMm: number,
  fontSizePt = 9.5,
  color = "#1e293b",
  bold = false
): { dataUrl: string; widthMm: number; heightMm: number } {
  const pxPerMm = 7.5; // crisp ~190 DPI rasterization for non-Latin scripts
  const canvasWidth = Math.max(200, Math.round(maxWidthMm * pxPerMm));
  const fontPx = Math.round(fontSizePt * 2.55);
  const lineHeightPx = Math.round(fontPx * 1.45);

  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d")!;
  const fontSpec = `${bold ? "600 " : ""}${fontPx}px "DM Sans", "Plus Jakarta Sans", system-ui, sans-serif`;
  mCtx.font = fontSpec;

  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (mCtx.measureText(candidate).width > canvasWidth - 8 && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  if (lines.length === 0) lines.push("");

  const canvasHeight = Math.max(lineHeightPx + 6, lines.length * lineHeightPx + 6);
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  lines.forEach((line, idx) => {
    ctx.fillText(line, 0, idx * lineHeightPx + 2);
  });

  return {
    dataUrl: canvas.toDataURL("image/png"),
    widthMm: maxWidthMm,
    heightMm: canvasHeight / pxPerMm,
  };
}

async function captureRechartsPng(
  chartKey: "bar" | "line" | "pie" | "scatter"
): Promise<{ dataUrl: string; aspectRatio: number } | null> {
  const container = document.querySelector(`[data-chart-export="${chartKey}"]`);
  const svg = container?.querySelector("svg.recharts-surface") as SVGSVGElement | null;
  if (!svg) return null;

  const rect = svg.getBoundingClientRect();
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  if (width < 40 || height < 40) return null;

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));

  // Normalize tick/label colors for crisp print-grade white background
  clone.querySelectorAll("text, tspan").forEach((el) => {
    const fill = (el.getAttribute("fill") || "").toLowerCase();
    if (!fill || fill === "#94a3b8" || fill === "#cbd5e1" || fill === "#f8fafc" || fill === "#ffffff") {
      el.setAttribute("fill", "#334155");
    }
  });
  clone.querySelectorAll("line").forEach((el) => {
    const stroke = (el.getAttribute("stroke") || "").toLowerCase();
    if (stroke.includes("rgba(148") || stroke.includes("rgba(15")) {
      el.setAttribute("stroke", "#e2e8f0");
    }
  });

  const serialized = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
  const blobUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("SVG image load failed"));
      image.src = blobUrl;
    });

    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    return {
      dataUrl: canvas.toDataURL("image/png"),
      aspectRatio: height / width,
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

function renderFallbackChartPng(
  chartKey: "bar" | "line" | "pie" | "scatter",
  charts: DashboardCharts
): { dataUrl: string; aspectRatio: number } | null {
  const width = 640;
  const height = 340;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const pad = { top: 24, right: 24, bottom: 52, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  if (chartKey === "bar" && charts.bar && charts.bar.data.length > 0) {
    const rows = charts.bar.data.slice(0, 10);
    const maxVal = Math.max(1, ...rows.map((r) => Number(r[charts.bar!.yKey]) || 0));
    const slotW = plotW / rows.length;
    const barW = Math.min(44, slotW * 0.62);

    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g += 1) {
      const y = pad.top + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
    }

    rows.forEach((r, i) => {
      const val = Number(r[charts.bar!.yKey]) || 0;
      const barH = (val / maxVal) * plotH;
      const x = pad.left + i * slotW + (slotW - barW) / 2;
      const y = pad.top + plotH - barH;
      ctx.fillStyle = PDF_PALETTE[i % PDF_PALETTE.length];
      ctx.fillRect(x, y, barW, barH);

      ctx.fillStyle = "#475569";
      ctx.font = "11px sans-serif";
      ctx.textAlign = "center";
      const label = String(r[charts.bar!.xKey] ?? "").slice(0, 12);
      ctx.fillText(label, x + barW / 2, pad.top + plotH + 18);
    });
    return { dataUrl: canvas.toDataURL("image/png"), aspectRatio: height / width };
  }

  if (chartKey === "pie" && charts.pie && charts.pie.data.length > 0) {
    const cx = width / 2;
    const cy = height / 2;
    const outerR = 115;
    const innerR = 66;
    const total = charts.pie.data.reduce((s, d) => s + d.value, 0) || 1;
    let angle = -Math.PI / 2;

    charts.pie.data.forEach((d, i) => {
      const slice = (d.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outerR, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = PDF_PALETTE[i % PDF_PALETTE.length];
      ctx.fill();
      angle += slice;
    });

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(total.toLocaleString(), cx, cy + 6);
    return { dataUrl: canvas.toDataURL("image/png"), aspectRatio: height / width };
  }

  if (chartKey === "line" && charts.line && charts.line.data.length > 0) {
    const rows = charts.line.data.slice(0, 16);
    const series = charts.line.series;
    const allVals = rows.flatMap((r) => series.map((s) => Number(r[s.key]) || 0));
    const maxVal = Math.max(1, ...allVals);

    ctx.strokeStyle = "#e2e8f0";
    for (let g = 0; g <= 4; g += 1) {
      const y = pad.top + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
    }

    series.forEach((s, sIdx) => {
      ctx.strokeStyle = PDF_PALETTE[sIdx % PDF_PALETTE.length];
      ctx.lineWidth = 3;
      ctx.beginPath();
      rows.forEach((r, i) => {
        const x =
          rows.length === 1
            ? pad.left + plotW / 2
            : pad.left + (i / (rows.length - 1)) * plotW;
        const y = pad.top + plotH - ((Number(r[s.key]) || 0) / maxVal) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
    return { dataUrl: canvas.toDataURL("image/png"), aspectRatio: height / width };
  }

  if (chartKey === "scatter" && charts.scatter && charts.scatter.data.length > 0) {
    const pts = charts.scatter.data;
    const xs = pts.map((p) => Number(p[charts.scatter!.xKey]) || 0);
    const ys = pts.map((p) => Number(p[charts.scatter!.yKey]) || 0);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs) || minX + 1;
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys) || minY + 1;

    ctx.strokeStyle = "#e2e8f0";
    ctx.strokeRect(pad.left, pad.top, plotW, plotH);

    pts.slice(0, 220).forEach((p) => {
      const xv = Number(p[charts.scatter!.xKey]) || 0;
      const yv = Number(p[charts.scatter!.yKey]) || 0;
      const gIdx = Math.max(
        0,
        charts.scatter!.groups.indexOf(
          String(p[charts.scatter!.groupKey ?? "group"])
        )
      );
      const x = pad.left + ((xv - minX) / (maxX - minX || 1)) * plotW;
      const y = pad.top + plotH - ((yv - minY) / (maxY - minY || 1)) * plotH;
      ctx.fillStyle = PDF_PALETTE[gIdx % PDF_PALETTE.length];
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    });
    return { dataUrl: canvas.toDataURL("image/png"), aspectRatio: height / width };
  }

  return null;
}

export async function downloadPdfReport(params: {
  datasetName: string;
  question: string;
  plainIntent: string;
  sql: string;
  queryType: string;
  querySource: string;
  detectedLanguage: string;
  kpis: KpiCardData[];
  charts: DashboardCharts;
  insights: ChartInsights;
  rows: DataRow[];
  columns: string[];
}): Promise<void> {
  const {
    datasetName,
    question,
    plainIntent,
    sql,
    queryType,
    querySource,
    detectedLanguage,
    kpis,
    charts,
    insights,
    rows,
    columns,
  } = params;

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = margin;
    }
  };

  const drawTextBlock = (
    text: string,
    x: number,
    maxW: number,
    fontSize: number,
    colorRgb: [number, number, number],
    bold = false
  ) => {
    const clean = (text || "").trim();
    if (!clean) return;
    if (hasNonLatin1Chars(clean)) {
      const hex = `#${colorRgb
        .map((c) => c.toString(16).padStart(2, "0"))
        .join("")}`;
      const imgBlock = renderUnicodeParagraphImage(clean, maxW, fontSize, hex, bold);
      ensureSpace(imgBlock.heightMm + 2);
      doc.addImage(imgBlock.dataUrl, "PNG", x, y, imgBlock.widthMm, imgBlock.heightMm);
      y += imgBlock.heightMm + 1.5;
      return;
    }

    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(fontSize);
    doc.setTextColor(...colorRgb);
    const wrapped = doc.splitTextToSize(clean, maxW) as string[];
    const lineHeight = fontSize * 0.44;
    ensureSpace(wrapped.length * lineHeight + 2);
    doc.text(wrapped, x, y + fontSize * 0.35);
    y += wrapped.length * lineHeight + 1.5;
  };

  // 1. Executive Header Banner
  doc.setFillColor(11, 21, 41);
  doc.roundedRect(margin, y, contentWidth, 26, 2.5, 2.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("DataLens BI — Executive Analytics Report", margin + 5, y + 9);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  const metaLine = `Dataset: ${datasetName}  |  Type: ${queryType}  |  Source: ${querySource}  |  Language: ${detectedLanguage}`;
  doc.text(doc.splitTextToSize(metaLine, contentWidth - 10)[0], margin + 5, y + 16);
  doc.text(
    `Generated: ${new Date().toLocaleString()}  |  Active Rows: ${rows.length.toLocaleString()}`,
    margin + 5,
    y + 21.5
  );
  y += 31;

  // 2. Active Question & Plain-Language Intent
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 6, 2, 2, "S");
  const qTitleY = y;
  y += 3;
  drawTextBlock(
    `Question: ${question || "Executive Dataset Overview"}`,
    margin + 4,
    contentWidth - 8,
    10,
    [15, 23, 42],
    true
  );
  if (plainIntent) {
    drawTextBlock(plainIntent, margin + 4, contentWidth - 8, 8.5, [71, 85, 105], false);
  }
  const qBoxH = Math.max(12, y - qTitleY + 2);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, qTitleY, contentWidth, qBoxH, 2, 2, "S");
  y = qTitleY + qBoxH + 5;

  // 3. 4-Card KPI Strip
  if (kpis.length > 0) {
    ensureSpace(24);
    const gap = 3;
    const cardW = (contentWidth - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach((kpi, idx) => {
      const kx = margin + idx * (cardW + gap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(kx, y, cardW, 20, 2, 2, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(doc.splitTextToSize(kpi.label, cardW - 4)[0], kx + 3, y + 5.5);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(kpi.value, cardW - 4)[0], kx + 3, y + 12.5);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(doc.splitTextToSize(kpi.detail, cardW - 4)[0], kx + 3, y + 17.5);
    });
    y += 25;
  }

  // 4. Executive Summary & Takeaways
  ensureSpace(22);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Executive Summary & Insights", margin, y + 4);
  y += 7;

  drawTextBlock(insights.overallSummary, margin, contentWidth, 9.5, [51, 65, 85], false);

  if (insights.trendInsights.length > 0) {
    for (const point of insights.trendInsights) {
      drawTextBlock(`• ${point}`, margin + 2, contentWidth - 4, 8.8, [71, 85, 105], false);
    }
  }
  y += 3;

  // 5. Visual Charts (2x2 Grid with High-DPI Captures)
  const chartConfigs: Array<{
    key: "bar" | "line" | "pie" | "scatter";
    title: string;
    note: string;
    legendItems: Array<{ label: string; color: string }>;
  }> = [
    {
      key: "bar",
      title: charts.bar?.title || "Category Comparison",
      note: insights.chartNotes.bar,
      legendItems: [],
    },
    {
      key: "line",
      title: charts.line?.title || "Trend & Multi-Metric View",
      note: insights.chartNotes.line,
      legendItems: (charts.line?.series || []).map((s, i) => ({
        label: s.label,
        color: i === 0 ? "#0284c7" : "#059669",
      })),
    },
    {
      key: "pie",
      title: charts.pie?.title || "Segment Composition",
      note: insights.chartNotes.pie,
      legendItems: (charts.pie?.data || []).slice(0, 5).map((d, i) => ({
        label: `${d.name} (${d.share}%)`,
        color: PDF_PALETTE[i % PDF_PALETTE.length],
      })),
    },
    {
      key: "scatter",
      title: charts.scatter?.title || "Correlation Analysis",
      note: insights.chartNotes.scatter,
      legendItems: (charts.scatter?.groups || []).slice(0, 5).map((g, i) => ({
        label: g,
        color: PDF_PALETTE[i % PDF_PALETTE.length],
      })),
    },
  ];

  const capturedCharts = await Promise.all(
    chartConfigs.map(async (cfg) => {
      const captured =
        (await captureRechartsPng(cfg.key)) || renderFallbackChartPng(cfg.key, charts);
      return { ...cfg, captured };
    })
  );

  ensureSpace(16);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Visual Analytics Dashboard", margin, y + 4);
  y += 7;

  const colGap = 4;
  const chartBoxW = (contentWidth - colGap) / 2;
  const chartBoxH = 74;

  for (let i = 0; i < capturedCharts.length; i += 2) {
    ensureSpace(chartBoxH + 4);
    const pair = capturedCharts.slice(i, i + 2);
    pair.forEach((item, colIdx) => {
      const bx = margin + colIdx * (chartBoxW + colGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(bx, y, chartBoxW, chartBoxH, 2, 2, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(item.title, chartBoxW - 6)[0], bx + 3, y + 5.5);

      const imgAreaY = y + 8;
      const imgAreaW = chartBoxW - 6;
      const imgAreaH = 44;

      if (item.captured) {
        const fittedW = Math.min(imgAreaW, imgAreaH / item.captured.aspectRatio);
        const fittedH = fittedW * item.captured.aspectRatio;
        const offsetX = bx + 3 + (imgAreaW - fittedW) / 2;
        doc.addImage(item.captured.dataUrl, "PNG", offsetX, imgAreaY, fittedW, fittedH);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text("Insufficient data for this chart.", bx + 3, imgAreaY + 18);
      }

      // Compact vector legend
      if (item.legendItems.length > 0) {
        let lx = bx + 3;
        const ly = y + 55.5;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.8);
        item.legendItems.forEach((leg) => {
          const textW = doc.getTextWidth(leg.label);
          if (lx + textW + 6 > bx + chartBoxW - 3) return;
          doc.setFillColor(leg.color);
          doc.rect(lx, ly - 2, 2.2, 2.2, "F");
          doc.setTextColor(71, 85, 105);
          doc.text(leg.label, lx + 3.2, ly);
          lx += textW + 6;
        });
      }

      // Concise note below chart
      if (item.note) {
        const noteTop = y + 60.5;
        if (hasNonLatin1Chars(item.note)) {
          const noteImg = renderUnicodeParagraphImage(
            item.note,
            chartBoxW - 6,
            7.2,
            "#475569"
          );
          doc.addImage(
            noteImg.dataUrl,
            "PNG",
            bx + 3,
            noteTop - 2,
            noteImg.widthMm,
            Math.min(12, noteImg.heightMm)
          );
        } else {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7.2);
          doc.setTextColor(71, 85, 105);
          const noteLines = (doc.splitTextToSize(item.note, chartBoxW - 6) as string[]).slice(
            0,
            3
          );
          doc.text(noteLines, bx + 3, noteTop);
        }
      }
    });
    y += chartBoxH + 4;
  }

  // 6. Generated SQL Block
  if (sql.trim()) {
    ensureSpace(22);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text("Executed SQL Query", margin, y + 4);
    y += 6.5;

    doc.setFont("courier", "normal");
    doc.setFontSize(8);
    const sqlLines = doc.splitTextToSize(sql.trim(), contentWidth - 8) as string[];
    const sqlBoxH = Math.max(11, sqlLines.length * 3.8 + 6);
    ensureSpace(sqlBoxH + 3);
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(margin, y, contentWidth, sqlBoxH, 2, 2, "F");
    doc.setTextColor(226, 232, 240);
    doc.text(sqlLines, margin + 4, y + 5);
    y += sqlBoxH + 6;
  }

  // 7. Data Table Preview (up to 120 rows)
  if (rows.length > 0 && columns.length > 0) {
    ensureSpace(24);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    const previewCount = Math.min(rows.length, 120);
    doc.text(
      `Data Preview (${previewCount.toLocaleString()} of ${rows.length.toLocaleString()} rows)`,
      margin,
      y + 4
    );
    y += 7;

    const visibleCols = columns.slice(0, 10);
    const head = [visibleCols.map((c) => formatTitle(c))];
    const body = rows.slice(0, 120).map((row) =>
      visibleCols.map((c) => {
        const val = row[c];
        if (val === null || val === undefined || val === "") return "—";
        if (typeof val === "number" && Number.isFinite(val)) {
          return formatMetricValue(val);
        }
        return String(val).slice(0, 42);
      })
    );

    autoTable(doc, {
      startY: y,
      head,
      body,
      margin: { left: margin, right: margin, bottom: 16 },
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        textColor: [30, 41, 59],
        overflow: "ellipsize",
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });
  }

  // 8. Running Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `DataLens BI Report · ${datasetName}`,
      margin,
      pageHeight - 8
    );
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 8,
      { align: "right" }
    );
  }

  const safeFileBase = datasetName
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 40);
  doc.save(`${safeFileBase || "datalens_bi"}_report.pdf`);
}
