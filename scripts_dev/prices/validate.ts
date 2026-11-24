// scripts_dev/prices/validate.ts — contrôle de la curation et du seed prix.
//
// Usage:
//   bun run scripts_dev/prices/validate.ts [--strict-coverage]
//
// Relit curation.json et ingredient-prices.json, vérifie les invariants du
// contrat prix v1 et, si dumps.json est présent, la cohérence du snapshot et
// de la fenêtre. `--strict-coverage` exige que chaque ref du catalogue ait une
// entrée de curation (gate de la phase 4).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  periodWindow,
  validateCuration,
  validateSeed,
  type CatalogueEntry,
  type Curation,
  type DumpsMeta,
  type Issue,
  type SeedRow,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

const args = new Set(process.argv.slice(2));
const strictCoverage = args.has("--strict-coverage");
if (args.has("--help")) {
  console.log(
    "Usage: bun run scripts_dev/prices/validate.ts [--strict-coverage]",
  );
  process.exit(0);
}

const curation = readJson<Curation>(join(DIR, "curation.json"));
const seed = readJson<SeedRow[]>(join(DIR, "ingredient-prices.json"));
const catalogue = readJson<CatalogueEntry[]>(
  join(ROOT, "static/data/ingredients.json"),
);
const catalogueRefs = new Set(catalogue.map((entry) => entry.u));

const metaPath = join(DIR, "dumps.json");
const meta = existsSync(metaPath) ? readJson<DumpsMeta>(metaPath) : undefined;

const issues: Issue[] = [];
issues.push(
  ...validateCuration(
    curation,
    catalogueRefs,
    strictCoverage ? "error" : "warning",
  ),
);
issues.push(
  ...validateSeed(seed, {
    curation,
    catalogueRefs,
    meta,
    window: meta
      ? periodWindow(meta.snapshotDate, curation.periodMonths)
      : undefined,
  }),
);

if (
  seed.some(
    (row, index) =>
      index > 0 &&
      `${seed[index - 1].ref}/${seed[index - 1].quality}` >
        `${row.ref}/${row.quality}`,
  )
) {
  issues.push({
    level: "warning",
    message: "seed non trié par ref puis qualité (diffs instables)",
  });
}

const errors = issues.filter((issue) => issue.level === "error");
const warnings = issues.filter((issue) => issue.level === "warning");

console.log(`Curation : ${curation.items.length} refs`);
console.log(`Catalogue: ${catalogue.length} refs`);
console.log(`Seed     : ${seed.length} lignes`);
console.log(
  `Snapshot : ${meta?.snapshotDate ?? "absent (contrôles de fenêtre sautés)"}`,
);
console.log(`Couverture stricte : ${strictCoverage ? "oui" : "non"}`);
console.log(`Avertissements : ${warnings.length}`);
console.log(`Erreurs        : ${errors.length}`);

if (warnings.length > 0) {
  console.log("\nAvertissements :");
  for (const warning of warnings) console.log(`  - ${warning.message}`);
}

if (errors.length > 0) {
  console.error("\nErreurs :");
  for (const error of errors) console.error(`  - ${error.message}`);
  process.exit(1);
}

console.log("\nCuration et seed valides.");
