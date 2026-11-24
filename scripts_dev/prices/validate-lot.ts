// scripts_dev/prices/validate-lot.ts — contrôle d'un lot de curation prix.
//
// Usage:
//   bun run scripts_dev/prices/validate-lot.ts \
//     --lot .scratch/analysis/price-curation/lot-01.curation.json \
//     --worklist .scratch/analysis/price-curation/lot-01.worklist.tsv
//
// Vérifie que le lot couvre exactement sa worklist, que les descripteurs sont
// valides et que chaque tag `priced` a une couverture suffisante dans l'index
// des tags (sinon le build produira `insufficient-data`).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateCuration,
  type Curation,
  type CurationItem,
  type Issue,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

interface WorklistRow {
  ref: string;
  name: string;
  type: string;
  pF: boolean;
}

interface TagIndexLike {
  productTags: Record<
    string,
    { prices: number; products: number; units: Record<string, number> }
  >;
  categoryTags: Record<
    string,
    { prices: number; stores: number; units: Record<string, number> }
  >;
}

interface Options {
  lot: string;
  worklist: string;
  index: string;
  minPrices: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    lot: "",
    worklist: "",
    index: join(ROOT, ".scratch/analysis/price-tag-index.json"),
    minPrices: 10,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--lot":
        options.lot = argv[++i];
        break;
      case "--worklist":
        options.worklist = argv[++i];
        break;
      case "--index":
        options.index = argv[++i];
        break;
      case "--min-prices":
        options.minPrices = Number(argv[++i]);
        break;
      case "--help":
        console.log(
          "Usage: bun run scripts_dev/prices/validate-lot.ts --lot <json> --worklist <tsv> [--index <json>] [--min-prices 10]",
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Argument inconnu : ${arg}`);
    }
  }
  if (!options.lot || !options.worklist) {
    throw new Error("--lot et --worklist sont requis");
  }
  return options;
}

function readWorklist(path: string): WorklistRow[] {
  const lines = readFileSync(path, "utf8").trimEnd().split("\n");
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [ref, name, type, pF] = line.split("\t");
      return { ref, name, type, pF: pF === "true" };
    });
}

function unitKey(unit: "kg" | "l" | "unit"): string {
  return unit === "kg" ? "KILOGRAM" : unit === "l" ? "LITER" : "UNIT";
}

const options = parseArgs(process.argv.slice(2));
const base = JSON.parse(
  readFileSync(join(DIR, "curation.json"), "utf8"),
) as Curation;
const worklist = readWorklist(options.worklist);
const lot = JSON.parse(readFileSync(options.lot, "utf8")) as CurationItem[];

const issues: Issue[] = [];
const error = (message: string) => issues.push({ level: "error", message });
const warning = (message: string) => issues.push({ level: "warning", message });

const expectedRefs = new Set(worklist.map((row) => row.ref));
issues.push(...validateCuration({ ...base, items: lot }, expectedRefs, "off"));

const refs = new Set<string>();
for (const item of lot) {
  if (refs.has(item.ref)) error(`${item.ref}: ref en double dans le lot`);
  refs.add(item.ref);
  if (!expectedRefs.has(item.ref)) {
    error(`${item.ref}: absente de la worklist`);
  }
}
for (const row of worklist) {
  if (!refs.has(row.ref)) {
    error(`${row.ref}: absente du lot`);
  }
}

const index = existsSync(options.index)
  ? (JSON.parse(readFileSync(options.index, "utf8")) as TagIndexLike)
  : null;
if (!index) {
  warning(
    `Index de tags absent (${options.index}) : contrôles de couverture sautés. Lancer tag-search.ts --rebuild.`,
  );
}

const BROAD_TAGS = new Set([
  "en:flours",
  "en:rices",
  "en:pastas",
  "en:sugars",
  "en:salts",
  "en:vinegars",
  "en:oils",
  "en:vegetable-oils",
  "en:fats",
  "en:meats",
  "en:fishes",
  "en:seafood",
  "en:cheeses",
  "en:dairies",
  "en:condiments",
  "en:plant-based-foods",
]);
const FORBIDDEN_BROAD_TAGS = new Set(["en:spices", "en:herbs-and-spices"]);

for (const item of lot) {
  if (item.regime === "unpriced") continue;

  if (FORBIDDEN_BROAD_TAGS.has(item.categoryTag)) {
    error(
      `${item.ref}: tag trop large interdit (${item.categoryTag}) — descendre à la sous-catégorie`,
    );
  } else if (BROAD_TAGS.has(item.categoryTag)) {
    warning(
      `${item.ref}: tag large (${item.categoryTag}) — vérifier qu'aucune sous-catégorie ne convient, et le justifier dans note`,
    );
  }

  if (item.regime === "PRODUCT") {
    const info = index?.productTags[item.categoryTag];
    if (!info) {
      error(
        `${item.ref}: tag PRODUCT inconnu dans l'index (${item.categoryTag})`,
      );
      continue;
    }
    if (info.prices < options.minPrices) {
      error(
        `${item.ref}: tag ${item.categoryTag} à ${info.prices} prix < ${options.minPrices} — utiliser unpriced/insufficient-data ou un autre tag`,
      );
    }
    if (info.products < 2) {
      error(
        `${item.ref}: tag ${item.categoryTag} porté par ${info.products} produit(s) — le cap 5 interdit d'atteindre ${options.minPrices}`,
      );
    }
    if (!info.units[item.unit]) {
      warning(
        `${item.ref}: aucune quantité ${item.unit} dérivée pour ${item.categoryTag} (unités observées : ${JSON.stringify(info.units)})`,
      );
    }
    continue;
  }

  const info = index?.categoryTags[item.categoryTag];
  if (!info) {
    error(
      `${item.ref}: tag CATEGORY inconnu dans l'index (${item.categoryTag})`,
    );
    continue;
  }
  const count = info.units[unitKey(item.unit)] ?? 0;
  if (count < options.minPrices) {
    error(
      `${item.ref}: ${item.categoryTag} n'a que ${count} prix ${unitKey(item.unit)} < ${options.minPrices}`,
    );
  }
  if (info.stores < 2) {
    error(
      `${item.ref}: ${item.categoryTag} n'a que ${info.stores} magasin(s) — le cap 5 interdit d'atteindre ${options.minPrices}`,
    );
  }
}

const priced = lot.filter((item) => item.regime !== "unpriced");
const unpriced = lot.filter((item) => item.regime === "unpriced");
const byReason = new Map<string, number>();
for (const item of unpriced) {
  const reason = item.regime === "unpriced" ? item.reason : "?";
  byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
}

console.log(`Lot      : ${options.lot}`);
console.log(`Worklist : ${options.worklist} (${worklist.length} refs)`);
console.log(
  `Items    : ${lot.length} (${priced.length} priced, ${unpriced.length} unpriced)`,
);
console.log(
  `Régimes  : PRODUCT ${priced.filter((item) => item.regime === "PRODUCT").length} · CATEGORY ${priced.filter((item) => item.regime === "CATEGORY").length}`,
);
if (byReason.size > 0) {
  console.log(
    `Raisons  : ${[...byReason.entries()].map(([reason, count]) => `${reason} ${count}`).join(" · ")}`,
  );
}

console.log("\nDétail :");
for (const item of lot) {
  if (item.regime === "unpriced") {
    console.log(
      `  ${item.ref.padEnd(8)} ${item.name.padEnd(28)} unpriced  ${item.reason}`,
    );
    continue;
  }
  const info =
    item.regime === "PRODUCT"
      ? index?.productTags[item.categoryTag]
      : index?.categoryTags[item.categoryTag];
  const coverage = info ? `prix=${info.prices}` : "prix=?";
  console.log(
    `  ${item.ref.padEnd(8)} ${item.name.padEnd(28)} ${item.regime.padEnd(9)} ${item.categoryTag.padEnd(32)} ${item.unit.padEnd(4)} ${coverage}`,
  );
}

const errors = issues.filter((issue) => issue.level === "error");
const warnings = issues.filter((issue) => issue.level === "warning");
console.log(`\nAvertissements : ${warnings.length}`);
console.log(`Erreurs        : ${errors.length}`);

if (warnings.length > 0) {
  console.log("\nAvertissements :");
  for (const issue of warnings) console.log(`  - ${issue.message}`);
}
if (errors.length > 0) {
  console.error("\nErreurs :");
  for (const issue of errors) console.error(`  - ${issue.message}`);
  process.exit(1);
}

console.log("\nLot valide.");
