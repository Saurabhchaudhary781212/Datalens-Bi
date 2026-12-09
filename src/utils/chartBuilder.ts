import type {
  AggregationMode,
  ChartInsights,
  ChartOverrides,
  ColumnProfile,
  DashboardCharts,
  DataRow,
  DatasetSchema,
  KpiCardData,
} from "../types/bi";
import { deriveSchemaFromRows } from "./datasetParser";

const PREFERRED_CATEGORY_COLUMNS = [
  "shopping_preference",
  "city_tier",
  "gender",
  "region",
  "product_category",
  "sales_channel",
  "order_month",
];

const PREFERRED_NUMERIC_COLUMNS = [
  "monthly_income",
  "revenue",
  "profit",
  "avg_online_spend",
  "avg_store_spend",
  "daily_internet_hours",
  "social_media_hours",
  "monthly_online_orders",
  "monthly_store_visits",
  "online_payment_trust_score",
  "tech_savvy_score",
  "units_sold",
];

export function formatTitle(col: string): string {
  return col
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatMetricValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "N/A";
  }
  if (Math.abs(value) >= 1000) {
    return Math.round(value).toLocaleString();
  }
  if (Number.isInteger(value)) {
    return value.toLocaleString();
  }
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getNumericValues(rows: DataRow[], col: string): number[] {
  const vals: number[] = [];
  for (const r of rows) {
    const v = r[col];
    if (typeof v === "number" && Number.isFinite(v)) {
      vals.push(v);
    }
  }
  return vals;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const m = mean(values);
  let sumSq = 0;
  for (const v of values) {
    const diff = v - m;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / values.length);
}

function pearsonCorrelation(x: number[], y: number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return num / denom;
}

export function pickCategoryColumn(rows: DataRow[]): string | null {
  if (rows.length === 0) return null;
  const schema = deriveSchemaFromRows(rows);
  const catCols = schema.categorical;

  const uniqueCount = (col: string) => {
    const set = new Set<string>();
    for (const r of rows) {
      const v = r[col];
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        set.add(String(v));
      }
    }
    return set.size;
  };

  for (const col of PREFERRED_CATEGORY_COLUMNS) {
    if (catCols.includes(col)) {
      const uniq = uniqueCount(col);
      if (uniq >= 2 && uniq <= 15) return col;
    }
  }
  for (const col of catCols) {
    const uniq = uniqueCount(col);
    if (uniq >= 2 && uniq <= 15) return col;
  }
  return catCols[0] ?? null;
}

export function rankNumericColumns(rows: DataRow[]): string[] {
  if (rows.length === 0) return [];
  const schema = deriveSchemaFromRows(rows);
  const scored: Array<{ score: number; col: string }> = [];

  for (const col of schema.numeric) {
    const vals = getNumericValues(rows, col);
    if (vals.length === 0) continue;
    const uniq = new Set(vals).size;
    if (rows.length > 1 && uniq <= 1) continue;

    let score = 0;
    const prefIdx = PREFERRED_NUMERIC_COLUMNS.indexOf(col);
    if (prefIdx !== -1) {
      score += 100 - prefIdx;
    }
    score += Math.min(Math.round(stdDev(vals)), 50);
    if (uniq < vals.length * 0.95) {
      score += 10;
    }
    scored.push({ score, col });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.col);
}

function bestScatterPair(
  rows: DataRow[],
  numericCols: string[]
): [string, string] | null {
  if (numericCols.length < 2 || rows.length < 3) return null;
  let bestPair: [string, string] | null = null;
  let bestScore = -1;

  for (let i = 0; i < numericCols.length; i += 1) {
    for (let j = i + 1; j < numericCols.length; j += 1) {
      const left = numericCols[i];
      const right = numericCols[j];
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of rows) {
        const vx = r[left];
        const vy = r[right];
        if (
          typeof vx === "number" &&
          Number.isFinite(vx) &&
          typeof vy === "number" &&
          Number.isFinite(vy)
        ) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const corr = pearsonCorrelation(xs, ys);
      if (corr === null) continue;
      const absCorr = Math.abs(corr);
      if (absCorr > bestScore) {
        bestScore = absCorr;
        bestPair = [left, right];
      }
    }
  }

  return bestPair || [numericCols[0], numericCols[1]];
}

export function buildKpiCards(rows: DataRow[]): KpiCardData[] {
  const schema = deriveSchemaFromRows(rows);
  const cards: KpiCardData[] = [
    {
      id: "rows",
      label: "Active Records",
      value: rows.length.toLocaleString(),
      detail: `${schema.columns.length} columns`,
    },
    {
      id: "fields",
      label: "Analyzed Fields",
      value: String(schema.columns.length),
      detail: `${schema.numeric.length} numeric · ${schema.categorical.length} categorical`,
    },
  ];

  if (schema.columns.includes("monthly_income") && rows.length > 0) {
    const vals = getNumericValues(rows, "monthly_income");
    cards.push({
      id: "income",
      label: "Avg Monthly Income",
      value: formatMetricValue(mean(vals)),
      detail: "Across active slice",
    });
  } else if (schema.columns.includes("revenue") && rows.length > 0) {
    const vals = getNumericValues(rows, "revenue");
    const total = vals.reduce((a, b) => a + b, 0);
    cards.push({
      id: "revenue",
      label: "Total Revenue",
      value: formatMetricValue(total),
      detail: `Avg ${formatMetricValue(mean(vals))} per record`,
    });
  } else {
    const metric = schema.numeric[0];
    if (metric && rows.length > 0) {
      const vals = getNumericValues(rows, metric);
      cards.push({
        id: "primary-metric",
        label: `Avg ${formatTitle(metric)}`,
        value: formatMetricValue(mean(vals)),
        detail: `${vals.length.toLocaleString()} valid values`,
      });
    } else {
      cards.push({
        id: "numeric-count",
        label: "Numeric Metrics",
        value: String(schema.numeric.length),
        detail: "Available for aggregation",
      });
    }
  }

  if (
    schema.columns.includes("avg_online_spend") &&
    schema.columns.includes("avg_store_spend") &&
    rows.length > 0
  ) {
    const onlineAvg = mean(getNumericValues(rows, "avg_online_spend"));
    const storeAvg = mean(getNumericValues(rows, "avg_store_spend"));
    const higher = storeAvg > onlineAvg ? "Store" : "Online";
    cards.push({
      id: "channel",
      label: "Higher Spend Channel",
      value: higher,
      detail: `Online ${formatMetricValue(onlineAvg)} vs Store ${formatMetricValue(storeAvg)}`,
    });
  } else if (schema.columns.includes("shopping_preference") && rows.length > 0) {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const key = String(r.shopping_preference ?? "Unknown");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    cards.push({
      id: "top-pref",
      label: "Top Preference",
      value: top ? top[0] : "N/A",
      detail: top
        ? `${((top[1] / Math.max(rows.length, 1)) * 100).toFixed(1)}% share`
        : "",
    });
  } else if (schema.numeric.length >= 2 && rows.length > 0) {
    const secondMetric = schema.numeric[1];
    const vals = getNumericValues(rows, secondMetric);
    cards.push({
      id: "secondary-metric",
      label: `Avg ${formatTitle(secondMetric)}`,
      value: formatMetricValue(mean(vals)),
      detail: `Max ${formatMetricValue(Math.max(...vals))}`,
    });
  } else if (schema.categorical.length > 0 && rows.length > 0) {
    const cat = schema.categorical[0];
    const counts = new Map<string, number>();
    for (const r of rows) {
      const key = String(r[cat] ?? "Unknown");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    cards.push({
      id: "top-category",
      label: `Top ${formatTitle(cat)}`,
      value: sorted[0]?.[0] ?? "N/A",
      detail: sorted[0] ? `${sorted[0][1].toLocaleString()} records` : "",
    });
  } else {
    cards.push({
      id: "status",
      label: "Query Coverage",
      value: rows.length > 0 ? "100%" : "0%",
      detail: "Current slice",
    });
  }

  return cards.slice(0, 4);
}

const AGG_LABEL: Record<AggregationMode, string> = {
  avg: "Average",
  sum: "Total",
  count: "Record Count",
  max: "Peak",
};

export function buildDashboardCharts(
  rows: DataRow[],
  overrides?: ChartOverrides
): DashboardCharts {
  if (!rows || rows.length === 0) {
    return { bar: null, line: null, pie: null, scatter: null };
  }

  const schema = deriveSchemaFromRows(rows);
  const defaultCategoryCol = pickCategoryColumn(rows);
  const numericCols = rankNumericColumns(rows);

  const barCat =
    overrides?.barCategory && schema.columns.includes(overrides.barCategory)
      ? overrides.barCategory
      : defaultCategoryCol;
  const barMetric =
    overrides?.barMetric && schema.numeric.includes(overrides.barMetric)
      ? overrides.barMetric
      : numericCols[0];
  const barAgg: AggregationMode = overrides?.barAgg ?? "avg";

  // 1. Bar Chart
  let bar: DashboardCharts["bar"] = null;
  if (barCat && (barMetric || barAgg === "count")) {
    const yKey = barAgg === "count" ? "record_count" : barMetric!;
    const grouped = new Map<string, { sum: number; count: number; max: number }>();
    for (const r of rows) {
      const cat = String(r[barCat] ?? "Unknown");
      const prev = grouped.get(cat) ?? { sum: 0, count: 0, max: -Infinity };
      if (barAgg === "count") {
        prev.count += 1;
        prev.sum += 1;
      } else {
        const v = r[barMetric!];
        if (typeof v !== "number" || !Number.isFinite(v)) continue;
        prev.sum += v;
        prev.count += 1;
        if (v > prev.max) prev.max = v;
      }
      grouped.set(cat, prev);
    }

    const barData = [...grouped.entries()]
      .map(([cat, agg]) => {
        let val = 0;
        if (barAgg === "count") val = agg.count;
        else if (barAgg === "sum") val = Number(agg.sum.toFixed(2));
        else if (barAgg === "max") val = Number((agg.max === -Infinity ? 0 : agg.max).toFixed(2));
        else val = Number((agg.sum / Math.max(agg.count, 1)).toFixed(2));
        return {
          [barCat]: cat,
          [yKey]: val,
        };
      })
      .sort((a, b) => Number(b[yKey]) - Number(a[yKey]))
      .slice(0, 12);

    if (barData.length > 0) {
      bar = {
        title:
          barAgg === "count"
            ? `Record Count by ${formatTitle(barCat)}`
            : `${AGG_LABEL[barAgg]} ${formatTitle(barMetric!)} by ${formatTitle(barCat)}`,
        reason: "Click any bar to cross-filter the entire dashboard.",
        xKey: barCat,
        yKey,
        agg: barAgg,
        canCrossFilter: true,
        data: barData,
      };
    }
  } else if (barMetric) {
    const barData = rows.slice(0, 20).map((r, idx) => ({
      record: `#${idx + 1}`,
      [barMetric]: typeof r[barMetric] === "number" ? Number(r[barMetric]) : 0,
    }));
    bar = {
      title: `${formatTitle(barMetric)} Across Sample Records`,
      reason: "Best for comparing values across individual records.",
      xKey: "record",
      yKey: barMetric,
      agg: "avg",
      canCrossFilter: false,
      data: barData,
    };
  }

  // 2. Line Chart
  const lineCat =
    overrides?.lineCategory && schema.columns.includes(overrides.lineCategory)
      ? overrides.lineCategory
      : defaultCategoryCol;
  const lineM1 =
    overrides?.lineMetric1 && schema.numeric.includes(overrides.lineMetric1)
      ? overrides.lineMetric1
      : numericCols[0];
  const lineM2 =
    overrides?.lineMetric2 && schema.numeric.includes(overrides.lineMetric2)
      ? overrides.lineMetric2
      : numericCols[1];

  let line: DashboardCharts["line"] = null;
  if (lineCat && lineM1 && lineM2 && lineM1 !== lineM2) {
    const grouped = new Map<
      string,
      { s1: number; c1: number; s2: number; c2: number }
    >();
    for (const r of rows) {
      const cat = String(r[lineCat] ?? "Unknown");
      const prev = grouped.get(cat) ?? { s1: 0, c1: 0, s2: 0, c2: 0 };
      const v1 = r[lineM1];
      const v2 = r[lineM2];
      if (typeof v1 === "number" && Number.isFinite(v1)) {
        prev.s1 += v1;
        prev.c1 += 1;
      }
      if (typeof v2 === "number" && Number.isFinite(v2)) {
        prev.s2 += v2;
        prev.c2 += 1;
      }
      grouped.set(cat, prev);
    }

    const lineData = [...grouped.entries()]
      .map(([cat, agg]) => ({
        [lineCat]: cat,
        [lineM1]: agg.c1 ? Number((agg.s1 / agg.c1).toFixed(2)) : 0,
        [lineM2]: agg.c2 ? Number((agg.s2 / agg.c2).toFixed(2)) : 0,
      }))
      .sort((a, b) => Number(b[lineM1]) - Number(a[lineM1]))
      .slice(0, 12);

    if (lineData.length > 0) {
      line = {
        title: `${formatTitle(lineM1)} vs ${formatTitle(lineM2)} by ${formatTitle(lineCat)}`,
        reason: "Compares two metrics side by side across segments.",
        xKey: lineCat,
        series: [
          { key: lineM1, label: formatTitle(lineM1), color: "#2563eb" },
          { key: lineM2, label: formatTitle(lineM2), color: "#059669" },
        ],
        data: lineData,
      };
    }
  } else if (lineM1 && rows.length > 1) {
    const lineData = rows.slice(0, 80).map((r, idx) => ({
      index: idx + 1,
      [lineM1]: typeof r[lineM1] === "number" ? Number(r[lineM1]) : 0,
    }));
    line = {
      title: `${formatTitle(lineM1)} Trend Across Records`,
      reason: "Shows variation and trend across sequential rows.",
      xKey: "index",
      series: [{ key: lineM1, label: formatTitle(lineM1), color: "#2563eb" }],
      data: lineData,
    };
  }

  // 3. Pie Chart
  const pieCat =
    overrides?.pieCategory && schema.columns.includes(overrides.pieCategory)
      ? overrides.pieCategory
      : defaultCategoryCol;

  let pie: DashboardCharts["pie"] = null;
  if (pieCat) {
    const counts = new Map<string, number>();
    const metricSums = new Map<string, number>();
    const pieMetric = barMetric || numericCols[0];

    for (const r of rows) {
      const cat = String(r[pieCat] ?? "Unknown");
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
      if (pieMetric) {
        const val = r[pieMetric];
        if (typeof val === "number" && Number.isFinite(val) && val > 0) {
          metricSums.set(cat, (metricSums.get(cat) ?? 0) + val);
        }
      }
    }

    // If every category row appears once (aggregated SQL output) and we have positive metric values,
    // display the metric share rather than equal 1-count slices.
    const isAggregatedByCategory =
      rows.length >= 2 &&
      counts.size === rows.length &&
      Boolean(pieMetric) &&
      metricSums.size === counts.size;

    const sourceMap = isAggregatedByCategory ? metricSums : counts;
    const sorted = [...sourceMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);
    const total = sorted.reduce((acc, [, v]) => acc + v, 0);
    if (sorted.length > 0 && total > 0) {
      pie = {
        title: isAggregatedByCategory
          ? `${formatTitle(pieMetric!)} Share by ${formatTitle(pieCat)}`
          : `${formatTitle(pieCat)} Composition`,
        reason: "Click any slice to filter the dashboard by segment.",
        categoryCol: pieCat,
        canCrossFilter: true,
        data: sorted.map(([name, value]) => ({
          name,
          value: Number(value.toFixed(2)),
          share: Number(((value / total) * 100).toFixed(1)),
        })),
      };
    }
  } else if (numericCols.length > 0 && rows.length >= 5) {
    const metric = numericCols[0];
    const vals = getNumericValues(rows, metric);
    if (vals.length >= 5) {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      if (max > min) {
        const bins = 5;
        const step = (max - min) / bins;
        const counts = Array.from({ length: bins }, () => 0);
        for (const v of vals) {
          const idx = Math.min(bins - 1, Math.floor((v - min) / step));
          counts[idx] += 1;
        }
        const total = vals.length;
        pie = {
          title: `${formatTitle(metric)} Value Brackets`,
          reason: "Shows distribution across value brackets.",
          categoryCol: null,
          canCrossFilter: false,
          data: counts
            .map((count, i) => ({
              name: `${formatMetricValue(min + i * step)}–${formatMetricValue(min + (i + 1) * step)}`,
              value: count,
              share: Number(((count / total) * 100).toFixed(1)),
            }))
            .filter((d) => d.value > 0),
        };
      }
    }
  }

  // 4. Scatter Chart
  let scatter: DashboardCharts["scatter"] = null;
  const defaultPair = bestScatterPair(rows, numericCols);
  const scatterLeft =
    overrides?.scatterX && schema.numeric.includes(overrides.scatterX)
      ? overrides.scatterX
      : defaultPair?.[0];
  const scatterRight =
    overrides?.scatterY && schema.numeric.includes(overrides.scatterY)
      ? overrides.scatterY
      : defaultPair?.[1];

  if (scatterLeft && scatterRight && scatterLeft !== scatterRight) {
    const sampled = rows.slice(0, 220);
    const groupsSet = new Set<string>();
    const scatterData: Array<Record<string, string | number>> = [];

    for (const r of sampled) {
      const vx = r[scatterLeft];
      const vy = r[scatterRight];
      if (
        typeof vx === "number" &&
        Number.isFinite(vx) &&
        typeof vy === "number" &&
        Number.isFinite(vy)
      ) {
        const groupName = defaultCategoryCol
          ? String(r[defaultCategoryCol] ?? "All")
          : "Records";
        groupsSet.add(groupName);
        scatterData.push({
          [scatterLeft]: vx,
          [scatterRight]: vy,
          ...(defaultCategoryCol
            ? { [defaultCategoryCol]: groupName }
            : { group: "Records" }),
        });
      }
    }

    if (scatterData.length >= 3) {
      scatter = {
        title: `${formatTitle(scatterLeft)} vs ${formatTitle(scatterRight)}`,
        reason: "Reveals correlation between two numeric measurements.",
        xKey: scatterLeft,
        yKey: scatterRight,
        groupKey: defaultCategoryCol ?? "group",
        groups: [...groupsSet].slice(0, 6),
        data: scatterData,
      };
    }
  }

  return { bar, line, pie, scatter };
}

export function computeColumnProfiles(
  rows: DataRow[],
  schema: DatasetSchema,
  renameMap: Array<{ original: string; normalized: string }>
): ColumnProfile[] {
  const numericSet = new Set(schema.numeric);
  const total = Math.max(rows.length, 1);

  return renameMap.map(({ original, normalized }) => {
    const isNumeric = numericSet.has(normalized);
    let nonNullCount = 0;
    const uniqueValues = new Set<string>();
    const numValues: number[] = [];
    const catCounts = new Map<string, number>();

    for (const row of rows) {
      const val = row[normalized];
      if (val === null || val === undefined || String(val).trim() === "") {
        continue;
      }
      nonNullCount += 1;
      uniqueValues.add(String(val));
      if (isNumeric && typeof val === "number" && Number.isFinite(val)) {
        numValues.push(val);
      } else {
        const key = String(val);
        catCounts.set(key, (catCounts.get(key) ?? 0) + 1);
      }
    }

    const missingCount = Math.max(0, rows.length - nonNullCount);
    const completenessPct = Math.round((nonNullCount / total) * 1000) / 10;

    if (isNumeric && numValues.length > 0) {
      const minVal = Math.min(...numValues);
      const maxVal = Math.max(...numValues);
      const bins = 8;
      const histogram = Array.from({ length: bins }, () => 0);
      if (maxVal > minVal) {
        const step = (maxVal - minVal) / bins;
        for (const v of numValues) {
          const idx = Math.min(bins - 1, Math.floor((v - minVal) / step));
          histogram[idx] += 1;
        }
      } else {
        histogram[0] = numValues.length;
      }

      return {
        original,
        normalized,
        type: "numeric",
        nonNullCount,
        missingCount,
        completenessPct,
        uniqueCount: uniqueValues.size,
        min: minVal,
        median: median(numValues),
        mean: mean(numValues),
        max: maxVal,
        histogram,
      };
    }

    const topValues = [...catCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([label, count]) => ({ label, count }));

    return {
      original,
      normalized,
      type: "categorical",
      nonNullCount,
      missingCount,
      completenessPct,
      uniqueCount: uniqueValues.size,
      topValues,
    };
  });
}

export function computeLocalInsights(rows: DataRow[]): ChartInsights {
  if (!rows || rows.length === 0) {
    return {
      overallSummary:
        "No matching records found for the current filters or query. Try clearing filters or rephrasing your question.",
      trendInsights: [],
      followUpQuestions: [],
      chartNotes: {
        bar: "Not enough data to summarize the bar chart.",
        line: "Not enough data to summarize the line chart.",
        pie: "Not enough data to summarize the distribution chart.",
        scatter: "Not enough data to summarize the correlation scatter plot.",
      },
      source: "local",
    };
  }

  const trendInsights: string[] = [];
  const schema = deriveSchemaFromRows(rows);
  const catCol = pickCategoryColumn(rows);
  const numCols = rankNumericColumns(rows);

  if (schema.columns.includes("shopping_preference")) {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const k = String(r.shopping_preference ?? "Unknown");
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const share = ((top[1] / Math.max(rows.length, 1)) * 100).toFixed(1);
      trendInsights.push(
        `${top[0]} is the leading shopping preference, representing ${share}% of records.`
      );
    }
  }

  if (
    schema.columns.includes("avg_online_spend") &&
    schema.columns.includes("avg_store_spend")
  ) {
    const onlineAvg = mean(getNumericValues(rows, "avg_online_spend"));
    const storeAvg = mean(getNumericValues(rows, "avg_store_spend"));
    const stronger = storeAvg > onlineAvg ? "store" : "online";
    const gap = Math.abs(storeAvg - onlineAvg);
    trendInsights.push(
      `Average ${stronger} spend is higher by ${formatMetricValue(gap)} (${formatMetricValue(onlineAvg)} online vs ${formatMetricValue(storeAvg)} in store).`
    );
  }

  if (catCol && numCols.length > 0) {
    const metric = numCols[0];
    const grouped = new Map<string, number[]>();
    for (const r of rows) {
      const k = String(r[catCol] ?? "Unknown");
      const v = r[metric];
      if (typeof v === "number" && Number.isFinite(v)) {
        const arr = grouped.get(k) ?? [];
        arr.push(v);
        grouped.set(k, arr);
      }
    }
    const ranked = [...grouped.entries()]
      .map(([k, arr]) => ({ k, avg: mean(arr) }))
      .sort((a, b) => b.avg - a.avg);
    if (ranked.length > 0) {
      trendInsights.push(
        `${ranked[0].k} achieves the highest average ${formatTitle(metric).toLowerCase()} at ${formatMetricValue(ranked[0].avg)}.`
      );
    }
  }

  const pair = bestScatterPair(rows, numCols);
  let scatterNote = "Not enough numeric pairs to compute correlation.";
  if (pair) {
    const [left, right] = pair;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of rows) {
      const vx = r[left];
      const vy = r[right];
      if (typeof vx === "number" && typeof vy === "number") {
        xs.push(vx);
        ys.push(vy);
      }
    }
    const corr = pearsonCorrelation(xs, ys);
    if (corr !== null) {
      const dir = corr >= 0 ? "positive" : "negative";
      scatterNote = `${formatTitle(left)} and ${formatTitle(right)} show a ${dir} relationship (correlation ${corr.toFixed(2)}).`;
      if (Math.abs(corr) >= 0.25) {
        trendInsights.push(scatterNote);
      }
    }
  }

  const barNote =
    catCol && numCols.length > 0
      ? `Compares average ${formatTitle(numCols[0]).toLowerCase()} across ${formatTitle(catCol).toLowerCase()} groups.`
      : numCols.length > 0
      ? `Displays ${formatTitle(numCols[0]).toLowerCase()} values across the returned records.`
      : "No numeric columns available for bar comparison.";

  const lineNote =
    catCol && numCols.length >= 2
      ? `Tracks ${formatTitle(numCols[0]).toLowerCase()} alongside ${formatTitle(numCols[1]).toLowerCase()} across ${formatTitle(catCol).toLowerCase()}.`
      : numCols.length > 0
      ? `Shows how ${formatTitle(numCols[0]).toLowerCase()} varies across the sequence of records.`
      : "Not enough numeric columns for a trend line.";

  let pieNote = "No categorical distribution available.";
  if (catCol) {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const k = String(r[catCol] ?? "Unknown");
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const pct = ((top[1] / Math.max(rows.length, 1)) * 100).toFixed(1);
      pieNote = `${top[0]} makes up the largest ${formatTitle(catCol).toLowerCase()} segment at ${pct}%.`;
    }
  }

  const followUpQuestions: string[] = [];
  if (catCol && numCols[0]) {
    followUpQuestions.push(
      `Which ${formatTitle(catCol).toLowerCase()} has the highest ${formatTitle(numCols[0]).toLowerCase()}?`
    );
  }
  if (numCols.length >= 2) {
    followUpQuestions.push(
      `Compare ${formatTitle(numCols[0]).toLowerCase()} and ${formatTitle(numCols[1]).toLowerCase()}`
    );
  }
  if (numCols[0]) {
    followUpQuestions.push(
      `Show top 10 records by ${formatTitle(numCols[0]).toLowerCase()}`
    );
  }

  const overallSummary =
    trendInsights.length > 0
      ? trendInsights.slice(0, 3).join(" ")
      : `Loaded ${rows.length.toLocaleString()} records across ${schema.columns.length} columns.`;

  return {
    overallSummary,
    trendInsights: trendInsights.slice(0, 4),
    followUpQuestions,
    chartNotes: {
      bar: barNote,
      line: lineNote,
      pie: pieNote,
      scatter: scatterNote,
    },
    source: "local",
  };
}
