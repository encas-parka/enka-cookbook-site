// scripts_dev/nutrition/validate.ts — contrôle du seed produit.
//
// Usage:
//   bun run scripts_dev/nutrition/validate.ts
//
// Relit curation.tsv et ingredient-nutrition.json, vérifie la cohérence des
// deux artefacts et les invariants du contrat nutrition v1.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ATWATER_EXCEPTIONS,
  FIELDS,
  validateValues,
  type SeedRow,
  type Values,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const SEED = join(DIR, "ingredient-nutrition.json");
const CURATION = join(DIR, "curation.tsv");

interface CurationLine {
  ref: string;
  source: string;
  method: string;
  confidence: string;
  values: Values | null;
}

const seed = JSON.parse(readFileSync(SEED, "utf8")) as SeedRow[];
const lines = readFileSync(CURATION, "utf8").trimEnd().split("\n");
const header = lines[0].split("\t");
const errors: string[] = [];
const warnings: string[] = [];

if (header.length !== 9) {
  errors.push(`curation.tsv: ${header.length} colonnes d'en-tête au lieu de 9`);
}

const curation: CurationLine[] = lines
  .slice(1)
  .filter(Boolean)
  .map((line) => {
    const cols = line.split("\t");
    while (cols.length < 9) cols.push("");
    return {
      ref: cols[0],
      source: cols[1],
      method: cols[5],
      confidence: cols[6],
      values: cols[8].trim() ? (JSON.parse(cols[8]) as Values) : null,
    };
  });

if (seed.length === 0) {
  errors.push("seed vide");
}

const curationByRef = new Map(curation.map((row) => [row.ref, row]));
const seen = new Set<string>();

for (const entry of seed) {
  const where = entry.ref || "ref vide";

  if (!entry.ref) errors.push("seed: ref vide");
  if (seen.has(entry.ref)) errors.push(`${where}: ref en double dans le seed`);
  seen.add(entry.ref);

  const row = curationByRef.get(entry.ref);
  if (!row) {
    errors.push(`${where}: absente de curation.tsv`);
    continue;
  }
  if (row.method === "unmapped") {
    errors.push(`${where}: unmapped présente dans le seed`);
  }
  if (row.source !== entry.source) {
    errors.push(
      `${where}: source seed=${entry.source} != curation=${row.source}`,
    );
  }
  if (row.confidence !== entry.confidence) {
    errors.push(
      `${where}: confidence seed=${entry.confidence} != curation=${row.confidence}`,
    );
  }

  if (row.source !== "ciqual") {
    if (!row.values) {
      errors.push(
        `${where}: source ${row.source} sans values dans la curation`,
      );
    } else {
      for (const field of FIELDS) {
        if (row.values[field] !== entry.values[field]) {
          errors.push(
            `${where}: ${field} seed=${entry.values[field]} != curation=${row.values[field]}`,
          );
        }
      }
    }
  }

  if (!entry.values || typeof entry.values !== "object") {
    errors.push(`${where}: values absent ou non objet`);
    continue;
  }

  for (const field of FIELDS) {
    if (!(field in entry.values)) {
      errors.push(`${where}: values sans ${field}`);
      continue;
    }
    const value = entry.values[field];
    if (value !== null && typeof value !== "number") {
      errors.push(`${where}: ${field} doit être number ou null`);
    }
  }

  const issues = validateValues(entry.values, where, {
    skipAtwater: entry.ref in ATWATER_EXCEPTIONS,
  });
  for (const issue of issues) {
    if (issue.level === "error") errors.push(issue.message);
    else warnings.push(issue.message);
  }

  if (!FIELDS.some((field) => entry.values[field] !== null)) {
    errors.push(`${where}: aucune valeur renseignée`);
  }
}

for (const row of curation) {
  if (row.method === "unmapped") continue;
  if (!seen.has(row.ref)) {
    warnings.push(`${row.ref}: présente en curation mais absente du seed`);
  }
}

console.log(`Seed      : ${seed.length} refs`);
console.log(`Curation  : ${curation.length} lignes`);
console.log(`Avertissements : ${warnings.length}`);
console.log(`Erreurs        : ${errors.length}`);

if (warnings.length > 0) {
  console.log("\nAvertissements :");
  for (const warning of warnings) console.log(`  - ${warning}`);
}

if (errors.length > 0) {
  console.error("\nErreurs :");
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log("\nDataset valide.");
