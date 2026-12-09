import type { ParsedDataset } from "../types/bi";
import { normalizeRawRows } from "../utils/datasetParser";

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildCustomerBehaviourSample(): ParsedDataset {
  const rand = seededRandom(4207);
  const preferences = ["Online", "Hybrid", "Store"];
  const cityTiers = ["Tier 1", "Tier 2", "Tier 3"];
  const genders = ["Female", "Male", "Non-binary"];

  const headers = [
    "Customer ID",
    "Age",
    "Gender",
    "City Tier",
    "Shopping Preference",
    "Monthly Income",
    "Avg Online Spend",
    "Avg Store Spend",
    "Daily Internet Hours",
    "Social Media Hours",
    "Monthly Online Orders",
    "Monthly Store Visits",
    "Online Payment Trust Score",
    "Tech Savvy Score",
  ];

  const rawRows: Array<Record<string, unknown>> = [];

  for (let i = 1; i <= 240; i += 1) {
    const rPref = rand();
    const pref =
      rPref < 0.44 ? preferences[0] : rPref < 0.78 ? preferences[1] : preferences[2];
    const rCity = rand();
    const cityTier =
      rCity < 0.45 ? cityTiers[0] : rCity < 0.8 ? cityTiers[1] : cityTiers[2];
    const rGen = rand();
    const gender = rGen < 0.49 ? genders[0] : rGen < 0.96 ? genders[1] : genders[2];

    const baseAge = pref === "Online" ? 27 : pref === "Hybrid" ? 34 : 43;
    const age = Math.min(68, Math.max(19, Math.round(baseAge + (rand() - 0.4) * 18)));

    const tierBoost = cityTier === "Tier 1" ? 26000 : cityTier === "Tier 2" ? 12000 : 0;
    const prefBoost = pref === "Online" ? 14000 : pref === "Hybrid" ? 9000 : -4000;
    const monthlyIncome = Math.round(
      32000 + tierBoost + prefBoost + rand() * 58000
    );

    const internetBase = pref === "Online" ? 5.8 : pref === "Hybrid" ? 4.4 : 2.3;
    const dailyInternetHours = Number(
      Math.min(11.5, Math.max(0.8, internetBase + (rand() - 0.5) * 3.2)).toFixed(1)
    );
    const socialMediaHours = Number(
      Math.min(
        dailyInternetHours * 0.75,
        Math.max(0.3, dailyInternetHours * (0.38 + rand() * 0.25))
      ).toFixed(1)
    );

    const onlineSpendBase =
      pref === "Online" ? 18500 : pref === "Hybrid" ? 12200 : 4100;
    const avgOnlineSpend = Math.round(
      onlineSpendBase + monthlyIncome * 0.08 + (rand() - 0.4) * 6500
    );

    const storeSpendBase =
      pref === "Store" ? 19400 : pref === "Hybrid" ? 13100 : 5200;
    const avgStoreSpend = Math.round(
      storeSpendBase + monthlyIncome * 0.07 + (rand() - 0.4) * 6000
    );

    const monthlyOnlineOrders = Math.max(
      1,
      Math.round(
        (pref === "Online" ? 14 : pref === "Hybrid" ? 8 : 2) +
          dailyInternetHours * 0.7 +
          (rand() - 0.5) * 5
      )
    );

    const monthlyStoreVisits = Math.max(
      0,
      Math.round(
        (pref === "Store" ? 10 : pref === "Hybrid" ? 6 : 2) + (rand() - 0.5) * 4
      )
    );

    const trustScore = Math.min(
      10,
      Math.max(
        2,
        Math.round((pref === "Online" ? 8.3 : pref === "Hybrid" ? 7.1 : 4.8) + (rand() - 0.5) * 3)
      )
    );

    const techSavvy = Math.min(
      10,
      Math.max(
        2,
        Math.round(
          (pref === "Online" ? 8.6 : pref === "Hybrid" ? 7.0 : 4.6) +
            (dailyInternetHours - 4) * 0.25 +
            (rand() - 0.5) * 2.4
        )
      )
    );

    rawRows.push({
      "Customer ID": `CUST-${String(i).padStart(4, "0")}`,
      Age: age,
      Gender: gender,
      "City Tier": cityTier,
      "Shopping Preference": pref,
      "Monthly Income": monthlyIncome,
      "Avg Online Spend": avgOnlineSpend,
      "Avg Store Spend": avgStoreSpend,
      "Daily Internet Hours": dailyInternetHours,
      "Social Media Hours": socialMediaHours,
      "Monthly Online Orders": monthlyOnlineOrders,
      "Monthly Store Visits": monthlyStoreVisits,
      "Online Payment Trust Score": trustScore,
      "Tech Savvy Score": techSavvy,
    });
  }

  const { rows, schema, renameMap } = normalizeRawRows(rawRows, headers);
  return {
    id: "sample-customer-behaviour",
    name: "Customer Behaviour (Online vs Offline).csv",
    fileType: "sample",
    encodingOrSheet: "Built-in Sample Dataset",
    rows,
    schema,
    renameMap,
  };
}

export function buildRetailSalesSample(): ParsedDataset {
  const rand = seededRandom(9913);
  const regions = ["North America", "Europe", "Asia Pacific", "Latin America"];
  const categories = ["Electronics", "Home Office", "Apparel", "Health & Beauty"];
  const channels = ["Direct Web", "Mobile App", "Retail Partner"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];

  const headers = [
    "Order Month",
    "Region",
    "Product Category",
    "Sales Channel",
    "Units Sold",
    "Revenue",
    "Marketing Spend",
    "Profit",
    "Customer Rating",
  ];

  const rawRows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < 180; i += 1) {
    const month = months[i % months.length];
    const region = regions[Math.floor(rand() * regions.length)];
    const category = categories[Math.floor(rand() * categories.length)];
    const channel = channels[Math.floor(rand() * channels.length)];

    const units = Math.round(45 + rand() * 210);
    const unitPrice =
      category === "Electronics"
        ? 185
        : category === "Home Office"
        ? 125
        : category === "Apparel"
        ? 68
        : 54;
    const regionMult = region === "North America" ? 1.25 : region === "Asia Pacific" ? 1.15 : 1.0;
    const revenue = Math.round(units * unitPrice * regionMult * (0.85 + rand() * 0.3));
    const marketingSpend = Math.round(revenue * (0.1 + rand() * 0.12));
    const profit = Math.round(revenue * (0.24 + rand() * 0.14) - marketingSpend * 0.35);
    const rating = Number((3.7 + rand() * 1.3).toFixed(1));

    rawRows.push({
      "Order Month": month,
      Region: region,
      "Product Category": category,
      "Sales Channel": channel,
      "Units Sold": units,
      Revenue: revenue,
      "Marketing Spend": marketingSpend,
      Profit: profit,
      "Customer Rating": rating,
    });
  }

  const { rows, schema, renameMap } = normalizeRawRows(rawRows, headers);
  return {
    id: "sample-retail-sales",
    name: "Global Retail Sales & Revenue.xlsx",
    fileType: "sample",
    encodingOrSheet: "Built-in Sample Dataset",
    rows,
    schema,
    renameMap,
  };
}
