#!/usr/bin/env node
/**
 * Derives and diffs differentiating service plan lists for priced right-sizing
 * against Microsoft's official licensing CSV:
 * https://download.microsoft.com/download/e/3/e/e3e9faf2-f28b-490a-9ada-c6089a1fc5b0/Product%20names%20and%20service%20plan%20identifiers%20for%20licensing.csv
 *
 * Usage:
 *   node scripts/derive-right-size-plans.mjs [--csv path/to/file.csv] [--print]
 *
 * Without --print, exits 0 when src/server/waste/rightSize.ts and
 * src/server/graph/skuCatalog.ts match the CSV exactly, or exits 1 with a diff.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export const MS_LICENSING_CSV_URL =
  "https://download.microsoft.com/download/e/3/e/e3e9faf2-f28b-490a-9ada-c6089a1fc5b0/Product%20names%20and%20service%20plan%20identifiers%20for%20licensing.csv";

const PATH_SPECS = [
  {
    constName: "M365_E5_STD_DIFF_PLANS",
    label: "Microsoft 365 E5 -> Microsoft 365 E3 (standard)",
    fromSkuId: "06ebc4ee-1bb5-47dd-8120-11324bc54e06",
    toSkuId: "05e9a617-0261-4cee-bb44-138d3ef5d965",
  },
  {
    constName: "M365_E5_NO_TEAMS_DIFF_PLANS",
    label: "Microsoft 365 E5 (no Teams) -> Microsoft 365 E3 (no Teams)",
    fromSkuId: "18a4bd3f-0b5b-4887-b04f-61dd0ee15f5e",
    toSkuId: "dcf0408c-aaec-446c-afd4-43e3683943ea",
  },
  {
    constName: "M365_E5_EEA_NO_TEAMS_DIFF_PLANS",
    label: "Microsoft 365 E5 EEA (no Teams) -> Microsoft 365 E3 EEA (no Teams)",
    fromSkuId: "3271cf8e-2be5-4a09-a549-70fd05baaa17",
    toSkuId: "c2fe850d-fbbb-4858-b67d-bd0c6e746da3",
  },
  {
    constName: "O365_E5_DIFF_PLANS",
    label: "Office 365 E5 -> Office 365 E3",
    fromSkuId: "c7df2760-2c81-4ef7-b578-5b5392b571df",
    toSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
  },
  {
    constName: "O365_E3_E1_DIFF_PLANS",
    label: "Office 365 E3 -> Office 365 E1",
    fromSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
    toSkuId: "18181a46-0d4e-45cd-891e-60aabd171b4e",
  },
  {
    constName: "BUS_STANDARD_BASIC_DIFF_PLANS",
    label: "Microsoft 365 Business Standard -> Microsoft 365 Business Basic",
    fromSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
    toSkuId: "3b555118-da6a-4418-894f-7df1e2096870",
  },
  {
    constName: "BUS_PREMIUM_STANDARD_DIFF_PLANS",
    label: "Microsoft 365 Business Premium -> Microsoft 365 Business Standard",
    fromSkuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
    toSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
  },
];

function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  return rows;
}

function loadPlansBySku(csvText) {
  const [header, ...data] = parseCsv(csvText);
  if (!header) throw new Error("Empty CSV");
  const idx = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
  for (const col of [
    "GUID",
    "Service_Plan_Name",
    "Service_Plan_Id",
    "Service_Plans_Included_Friendly_Names",
  ]) {
    if (idx[col] === undefined) throw new Error(`Missing column: ${col}`);
  }
  const bySku = new Map();
  for (const r of data) {
    const skuId = (r[idx.GUID] ?? "").trim().toLowerCase();
    const planId = (r[idx.Service_Plan_Id] ?? "").trim().toLowerCase();
    if (!skuId || !planId) continue;
    let plans = bySku.get(skuId);
    if (!plans) {
      plans = new Map();
      bySku.set(skuId, plans);
    }
    plans.set(planId, {
      name: (r[idx.Service_Plan_Name] ?? "").trim(),
      friendly: (r[idx.Service_Plans_Included_Friendly_Names] ?? "")
        .trim()
        .replace(/[\u2013\u2014]/g, "-"),
    });
  }
  return bySku;
}

function extractConstGuids(source, constName) {
  const re = new RegExp(
    `const\\s+${constName}\\s*(?::[^=]+)?=\\s*\\[([\\s\\S]*?)\\]\\s*as\\s+const`,
  );
  const match = source.match(re);
  if (!match) return null;
  const guids = [];
  for (const m of match[1].matchAll(
    /["']([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})["']/gi,
  )) {
    guids.push(m[1].toLowerCase());
  }
  return guids;
}

function extractServicePlanNames(source) {
  const start = source.indexOf("export const SERVICE_PLAN_NAMES");
  if (start === -1) return new Set();
  const slice = source.slice(start);
  const ids = new Set();
  for (const m of slice.matchAll(
    /["']([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})["']\s*:/gi,
  )) {
    ids.add(m[1].toLowerCase());
  }
  return ids;
}

async function main() {
  const args = process.argv.slice(2);
  let csvPath = null;
  let printMode = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--csv" && args[i + 1]) {
      csvPath = args[++i];
    } else if (args[i] === "--print") {
      printMode = true;
    }
  }

  let csvText;
  if (csvPath) {
    csvText = await readFile(resolve(csvPath), "utf8");
  } else {
    const res = await fetch(MS_LICENSING_CSV_URL);
    if (!res.ok) {
      throw new Error(`Failed to download Microsoft CSV: HTTP ${res.status}`);
    }
    csvText = await res.text();
  }

  const bySku = loadPlansBySku(csvText);
  const derived = new Map();
  const allDerivedPlans = new Map();

  for (const spec of PATH_SPECS) {
    const fromPlans = bySku.get(spec.fromSkuId);
    const toPlans = bySku.get(spec.toSkuId);
    if (!fromPlans)
      throw new Error(`Missing source SKU in CSV: ${spec.fromSkuId}`);
    if (!toPlans) throw new Error(`Missing target SKU in CSV: ${spec.toSkuId}`);
    const diff = [];
    for (const [planId, info] of fromPlans) {
      if (!toPlans.has(planId)) {
        diff.push({ planId, ...info });
        if (!allDerivedPlans.has(planId)) allDerivedPlans.set(planId, info);
      }
    }
    diff.sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.planId.localeCompare(b.planId),
    );
    derived.set(spec.constName, diff);
  }

  if (printMode) {
    for (const spec of PATH_SPECS) {
      const diff = derived.get(spec.constName);
      console.log(`// ${spec.label} (${diff.length} plans)`);
      console.log(`const ${spec.constName} = [`);
      for (const p of diff) {
        console.log(`  "${p.planId}", // ${p.name}: ${p.friendly}`);
      }
      console.log(`] as const;\n`);
    }
    return;
  }

  const rightSizeSource = await readFile(
    resolve("src/server/waste/rightSize.ts"),
    "utf8",
  );
  const catalogSource = await readFile(
    resolve("src/server/graph/skuCatalog.ts"),
    "utf8",
  );
  const knownPlanNames = extractServicePlanNames(catalogSource);

  let hasDiff = false;
  for (const spec of PATH_SPECS) {
    const expected = derived.get(spec.constName);
    const actual = extractConstGuids(rightSizeSource, spec.constName);
    if (!actual) {
      console.error(
        `MISSING constant ${spec.constName} in src/server/waste/rightSize.ts`,
      );
      hasDiff = true;
      continue;
    }
    const expectedSet = new Set(expected.map((p) => p.planId));
    const actualSet = new Set(actual);
    const missing = expected.filter((p) => !actualSet.has(p.planId));
    const extra = actual.filter((id) => !expectedSet.has(id));
    if (missing.length > 0 || extra.length > 0) {
      hasDiff = true;
      console.error(`DRIFT in ${spec.constName} (${spec.label}):`);
      for (const p of missing) {
        console.error(`  + ${p.planId} (${p.name}: ${p.friendly})`);
      }
      for (const id of extra) {
        console.error(`  - ${id}`);
      }
    }
  }

  const missingNames = [...allDerivedPlans.entries()].filter(
    ([id]) => !knownPlanNames.has(id),
  );
  if (missingNames.length > 0) {
    hasDiff = true;
    console.error("MISSING entries in SERVICE_PLAN_NAMES:");
    for (const [id, info] of missingNames) {
      console.error(
        `  "${id}": ${JSON.stringify(info.friendly)}, // ${info.name}`,
      );
    }
  }

  if (hasDiff) {
    process.exitCode = 1;
  } else {
    console.log(
      `OK: all ${PATH_SPECS.length} downgrade paths and ${allDerivedPlans.size} service plan names match Microsoft's licensing CSV.`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
