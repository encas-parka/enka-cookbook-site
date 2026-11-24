// scripts_dev/nutrition/build.ts — fusionne les curations, extrait CIQUAL,
// valide et produit le seed nutrition v1.
//
// Usage:
//   bun run scripts_dev/nutrition/build.ts
//
// Entrées :
//   static/data/ingredients.json                 catalogue (refs et noms)
//   .scratch/analysis/top166-curated.tsv         curation du pilote (166 refs)
//   .scratch/analysis/curation-lot-*.tsv         curation des lots (1 à N)
//   /tmp/ciqual-compo-2025.xml                   compositions CIQUAL 2025
//
// Sorties :
//   scripts_dev/nutrition/curation.tsv           curation fusionnée (557 refs)
//   scripts_dev/nutrition/ingredient-nutrition.json  seed maigre
//   scripts_dev/nutrition/build-report.md        rapport de contrôle

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ATWATER_EXCEPTIONS,
  FIELDS,
  loadCiqual,
  NO_ENERGY_ACCEPTED,
  SALT_DIVERGENCE_ACCEPTED,
  validateValues,
  VALUE_OVERRIDES,
  valuesFromCiqual,
  type CurationRow,
  type Field,
  type Issue,
  type SeedRow,
  type Values,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CATALOGUE = join(ROOT, "static/data/ingredients.json");
const PILOT = join(ROOT, ".scratch/analysis/top166-curated.tsv");
const LOT_DIR = join(ROOT, ".scratch/analysis");
const CIQUAL_COMPO = "/tmp/ciqual-compo-2025.xml";
const OUT_CURATION = join(DIR, "curation.tsv");
const OUT_SEED = join(DIR, "ingredient-nutrition.json");
const OUT_REPORT = join(DIR, "build-report.md");

interface CatalogueEntry {
  u: string;
  n: string;
}

function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function readPilot(): CurationRow[] {
  const lines = readFileSync(PILOT, "utf8").trimEnd().split("\n");
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const cols = line.split("\t");
      while (cols.length < 9) cols.push("");
      const [ref, , , ciqualCode, ciqualName, method, state, confidence, note] =
        cols;
      return {
        ref,
        source: ciqualCode ? "ciqual" : "",
        sourceId: ciqualCode,
        sourceName: ciqualName,
        state,
        method: method as CurationRow["method"],
        confidence: confidence as CurationRow["confidence"],
        note,
        values: null,
      };
    });
}

function readLot(path: string): CurationRow[] {
  const lines = readFileSync(path, "utf8").trimEnd().split("\n");
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const cols = line.split("\t");
      while (cols.length < 9) cols.push("");
      const [
        ref,
        source,
        sourceId,
        sourceName,
        state,
        method,
        confidence,
        note,
        valuesRaw,
      ] = cols;
      let values: Values | null = null;
      if (valuesRaw.trim()) {
        values = JSON.parse(valuesRaw) as Values;
      }
      return {
        ref,
        source: source as CurationRow["source"],
        sourceId,
        sourceName,
        state,
        method: method as CurationRow["method"],
        confidence: confidence as CurationRow["confidence"],
        note,
        values,
      };
    });
}

function readLots(): CurationRow[] {
  const files = readdirSync(LOT_DIR)
    .filter((name) => /^curation-lot-\d+\.tsv$/.test(name))
    .sort((left, right) => {
      const leftNumber = Number(
        /^curation-lot-(\d+)\.tsv$/.exec(left)?.[1] ?? 0,
      );
      const rightNumber = Number(
        /^curation-lot-(\d+)\.tsv$/.exec(right)?.[1] ?? 0,
      );
      return leftNumber - rightNumber;
    });
  return files.flatMap((name) => readLot(join(LOT_DIR, name)));
}

function main(): void {
  const catalogue = JSON.parse(
    readFileSync(CATALOGUE, "utf8"),
  ) as CatalogueEntry[];
  const catalogueRefs = new Set(catalogue.map((entry) => entry.u));
  const catalogueNames = new Map(catalogue.map((entry) => [entry.u, entry.n]));

  const rows = [...readPilot(), ...readLots()];
  const fatal: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row.ref) {
      fatal.push("ligne sans ref");
      continue;
    }
    if (!catalogueRefs.has(row.ref)) {
      fatal.push(`${row.ref}: absente du catalogue`);
    }
    if (seen.has(row.ref)) {
      fatal.push(`${row.ref}: ref en double`);
    }
    seen.add(row.ref);
  }

  if (fatal.length > 0) {
    console.error(`Erreurs de curation (${fatal.length}):`);
    for (const message of fatal) console.error(`  - ${message}`);
    process.exit(1);
  }

  const compo = loadCiqual(CIQUAL_COMPO);
  const issues: Issue[] = [];
  const seed: SeedRow[] = [];
  const derivedRows: Array<{
    ref: string;
    name: string;
    sourceId: string;
    nulls: Field[];
  }> = [];
  const saltIncoherent: Array<{
    ref: string;
    name: string;
    sourceId: string;
    ciqual: number;
    fromSodium: number;
  }> = [];
  const corrections: Array<{
    ref: string;
    name: string;
    field: Field;
    before: number | null;
    after: number;
    reason: string;
  }> = [];
  const stats = {
    methods: new Map<string, number>(),
    sources: new Map<string, number>(),
    confidences: new Map<string, number>(),
    nullByField: new Map<Field, number>(),
    flags: new Map<string, number>(),
    unmapped: 0,
    empty: 0,
    derivedEnergy: 0,
    missingComposition: 0,
  };

  for (const row of rows) {
    bump(stats.methods, row.method);
    bump(stats.sources, row.source || "—");
    bump(stats.confidences, row.confidence);

    if (row.method === "unmapped") {
      stats.unmapped++;
      continue;
    }

    if (!row.source) {
      issues.push({
        level: "error",
        message: `${row.ref}: source absente pour une ligne non unmapped`,
      });
      continue;
    }

    let values: Values | null;
    if (row.source === "ciqual") {
      const extraction = valuesFromCiqual(compo.get(row.sourceId));
      values = extraction.values;

      const overrides = VALUE_OVERRIDES[row.ref] ?? [];
      const overridden = new Set(overrides.map((override) => override.field));
      for (const override of overrides) {
        const before = values[override.field];
        if (before === override.value) continue;
        values[override.field] = override.value;
        corrections.push({
          ref: row.ref,
          name: catalogueNames.get(row.ref) ?? "?",
          field: override.field,
          before,
          after: override.value,
          reason: override.reason,
        });
        row.note = [
          row.note,
          `override ${override.field}=${override.value} : ${override.reason}`,
        ]
          .filter(Boolean)
          .join(" | ");
      }

      const flags = extraction.flags.filter((flag) => {
        if (flag === "energyKcal:atwater" && overridden.has("energyKcal")) {
          return false;
        }
        if (flag === "saltG:incoherent" && overridden.has("saltG"))
          return false;
        if (flag === "saltG:sodium" && overridden.has("saltG")) return false;
        return true;
      });
      for (const flag of flags) bump(stats.flags, flag);

      if (!extraction.hasComposition) {
        stats.missingComposition++;
        issues.push({
          level: "warning",
          message: `${row.ref}: composition CIQUAL absente pour le code ${row.sourceId}`,
        });
      }
      if (extraction.energyDerived && !overridden.has("energyKcal")) {
        stats.derivedEnergy++;
        row.confidence = "C";
        derivedRows.push({
          ref: row.ref,
          name: catalogueNames.get(row.ref) ?? "?",
          sourceId: row.sourceId,
          nulls: FIELDS.filter((field) => extraction.values[field] === null),
        });
      }
      if (extraction.saltDetail && flags.includes("saltG:incoherent")) {
        saltIncoherent.push({
          ref: row.ref,
          name: catalogueNames.get(row.ref) ?? "?",
          sourceId: row.sourceId,
          ciqual: extraction.saltDetail.ciqual,
          fromSodium: extraction.saltDetail.fromSodium,
        });
      }
    } else {
      values = row.values;
    }

    if (!values) {
      issues.push({
        level: "error",
        message: `${row.ref}: values absentes pour la source ${row.source}`,
      });
      continue;
    }

    issues.push(
      ...validateValues(values, row.ref, {
        skipAtwater: row.ref in ATWATER_EXCEPTIONS,
      }),
    );

    const hasValue = FIELDS.some((field) => values![field] !== null);
    if (!hasValue) {
      stats.empty++;
      issues.push({
        level: "warning",
        message: `${row.ref}: aucune valeur exploitable, exclue du seed`,
      });
      continue;
    }

    for (const field of FIELDS) {
      if (values[field] === null) bump(stats.nullByField, field);
    }

    seed.push({
      ref: row.ref,
      values,
      source: row.source,
      confidence: row.confidence as SeedRow["confidence"],
    });
  }

  const header = [
    "ref",
    "source",
    "sourceId",
    "sourceName",
    "state",
    "method",
    "confidence",
    "note",
    "values",
  ];
  const rowByRef = new Map(rows.map((row) => [row.ref, row]));
  for (const ref of Object.keys(VALUE_OVERRIDES)) {
    const row = rowByRef.get(ref);
    if (!row) {
      issues.push({
        level: "warning",
        message: `${ref}: override défini mais absent de la curation`,
      });
    } else if (row.source !== "ciqual") {
      issues.push({
        level: "warning",
        message: `${ref}: override défini pour une source ${row.source}, ignoré`,
      });
    }
  }
  const curationLines = rows.map((row) =>
    [
      row.ref,
      row.source,
      row.sourceId,
      row.sourceName,
      row.state,
      row.method,
      row.confidence,
      row.note,
      row.values ? JSON.stringify(row.values) : "",
    ].join("\t"),
  );
  writeFileSync(
    OUT_CURATION,
    [header.join("\t"), ...curationLines].join("\n") + "\n",
  );
  writeFileSync(OUT_SEED, JSON.stringify(seed, null, 2) + "\n");

  const errors = issues.filter((issue) => issue.level === "error");
  const warnings = issues.filter((issue) => issue.level === "warning");
  const withoutEnergy = seed.filter(
    (entry) => entry.values.energyKcal === null,
  );
  const excluded = rows.filter(
    (row) => !seed.some((entry) => entry.ref === row.ref),
  );
  const atwaterExceptions = seed
    .filter((entry) => entry.ref in ATWATER_EXCEPTIONS)
    .map((entry) => ({
      ref: entry.ref,
      name: catalogueNames.get(entry.ref) ?? "?",
      reason: ATWATER_EXCEPTIONS[entry.ref],
    }));
  const saltAccepted = saltIncoherent.filter(
    (entry) => entry.ref in SALT_DIVERGENCE_ACCEPTED,
  );
  const saltPending = saltIncoherent.filter(
    (entry) => !(entry.ref in SALT_DIVERGENCE_ACCEPTED),
  );

  const report: string[] = [];
  report.push("# Build nutrition — rapport de contrôle");
  report.push("");
  report.push(
    `Généré le ${new Date().toISOString().slice(0, 10)} par \`scripts_dev/nutrition/build.ts\`.`,
  );
  report.push("");
  report.push("## Compteurs");
  report.push("");
  report.push(`- Lignes de curation : **${rows.length}**`);
  report.push(`- Refs dans le seed : **${seed.length}**`);
  report.push(
    `- Refs exclues : **${excluded.length}** (${stats.unmapped} unmapped, ${stats.empty} sans valeur)`,
  );
  report.push(
    `- Méthodes : ${[...stats.methods.entries()].map(([key, count]) => `${key}=${count}`).join(" · ")}`,
  );
  report.push(
    `- Sources : ${[...stats.sources.entries()].map(([key, count]) => `${key}=${count}`).join(" · ")}`,
  );
  report.push(
    `- Confiance : ${[...stats.confidences.entries()].map(([key, count]) => `${key}=${count}`).join(" · ")}`,
  );
  const seedConfidences = new Map<string, number>();
  for (const entry of seed) bump(seedConfidences, entry.confidence);
  report.push(
    `- Confiance du seed : ${[...seedConfidences.entries()].map(([key, count]) => `${key}=${count}`).join(" · ")}`,
  );
  report.push(`- Énergie dérivée par Atwater : **${stats.derivedEnergy}**`);
  report.push(
    `- Compositions CIQUAL absentes : **${stats.missingComposition}**`,
  );
  report.push("");

  report.push("## Couverture des champs");
  report.push("");
  report.push("| Champ | Null | Renseigné |");
  report.push("|---|---:|---:|");
  for (const field of FIELDS) {
    const missing = stats.nullByField.get(field) ?? 0;
    report.push(`| \`${field}\` | ${missing} | ${seed.length - missing} |`);
  }
  report.push("");

  report.push("## Valeurs corrigées");
  report.push("");
  if (corrections.length === 0) {
    report.push("Aucune.");
  } else {
    report.push(
      "Corrections ponctuelles appliquées après l'extraction CIQUAL ; la source primaire de la ligne est conservée.",
    );
    report.push("");
    report.push("| ref | nom | champ | avant | après | raison |");
    report.push("|---|---|---|---:|---:|---|");
    for (const entry of corrections) {
      report.push(
        `| \`${entry.ref}\` | ${entry.name} | \`${entry.field}\` | ${entry.before ?? "—"} | ${entry.after} | ${entry.reason} |`,
      );
    }
  }
  report.push("");

  if (stats.flags.size > 0) {
    report.push("## Valeurs particulières");
    report.push("");
    for (const [flag, count] of [...stats.flags.entries()].sort()) {
      report.push(`- \`${flag}\` : ${count}`);
    }
    report.push("");
  }

  report.push("## Refs sans énergie");
  report.push("");
  if (withoutEnergy.length === 0) {
    report.push("Aucune.");
  } else {
    report.push(
      "Énergie absente de CIQUAL ; décision de laisser `null` plutôt que d'inventer une valeur.",
    );
    report.push("");
    report.push("| ref | nom | source | champs null | raison |");
    report.push("|---|---|---|---|---|");
    for (const entry of withoutEnergy) {
      const nulls = FIELDS.filter((field) => entry.values[field] === null).join(
        ", ",
      );
      const reason = NO_ENERGY_ACCEPTED[entry.ref] ?? "à trancher";
      report.push(
        `| \`${entry.ref}\` | ${catalogueNames.get(entry.ref) ?? "?"} | ${entry.source} | ${nulls || "—"} | ${reason} |`,
      );
    }
  }
  report.push("");

  report.push("## Énergies dérivées par Atwater");
  report.push("");
  if (derivedRows.length === 0) {
    report.push("Aucune.");
  } else {
    report.push(
      "Énergie absente de CIQUAL, dérivée par `4 P + 4 G + 9 L + 2 fibres` ; la confiance de la ligne est passée à C.",
    );
    report.push("");
    report.push("| ref | nom | code CIQUAL | champs null |");
    report.push("|---|---|---|---|");
    for (const entry of derivedRows) {
      report.push(
        `| \`${entry.ref}\` | ${entry.name} | ${entry.sourceId} | ${entry.nulls.join(", ") || "—"} |`,
      );
    }
  }
  report.push("");

  report.push("## Écarts Atwater attendus");
  report.push("");
  if (atwaterExceptions.length === 0) {
    report.push("Aucun.");
  } else {
    report.push(
      "Ces lignes ne déclenchent pas d'avertissement Atwater : l'écart est documenté.",
    );
    report.push("");
    report.push("| ref | nom | raison |");
    report.push("|---|---|---|");
    for (const entry of atwaterExceptions) {
      report.push(`| \`${entry.ref}\` | ${entry.name} | ${entry.reason} |`);
    }
  }
  report.push("");

  report.push("## Sel/sodium — écarts acceptés");
  report.push("");
  if (saltAccepted.length === 0) {
    report.push("Aucun.");
  } else {
    report.push(
      "Le sel CIQUAL est conservé ; l'écart avec le sel dérivé du sodium (`sodium × 2,5 / 1000`) est documenté et accepté.",
    );
    report.push("");
    report.push("| ref | nom | code | sel CIQUAL | sel via sodium | raison |");
    report.push("|---|---|---|---:|---:|---|");
    for (const entry of saltAccepted) {
      report.push(
        `| \`${entry.ref}\` | ${entry.name} | ${entry.sourceId} | ${entry.ciqual} | ${entry.fromSodium} | ${SALT_DIVERGENCE_ACCEPTED[entry.ref]} |`,
      );
    }
  }
  report.push("");

  report.push("## Sel/sodium — écarts non tranchés");
  report.push("");
  if (saltPending.length === 0) {
    report.push("Aucun.");
  } else {
    report.push(
      "Ces lignes demandent encore une décision : corriger la valeur, accepter l'écart ou laisser `null`.",
    );
    report.push("");
    report.push("| ref | nom | code | sel CIQUAL | sel via sodium |");
    report.push("|---|---|---|---:|---:|");
    for (const entry of saltPending) {
      report.push(
        `| \`${entry.ref}\` | ${entry.name} | ${entry.sourceId} | ${entry.ciqual} | ${entry.fromSodium} |`,
      );
    }
  }
  report.push("");

  report.push("## Refs exclues du seed");
  report.push("");
  if (excluded.length === 0) {
    report.push("Aucune.");
  } else {
    report.push("| ref | nom | méthode | raison |");
    report.push("|---|---|---|---|");
    for (const row of excluded) {
      const reason =
        row.method === "unmapped"
          ? row.note || "unmapped"
          : "aucune valeur exploitable";
      report.push(
        `| \`${row.ref}\` | ${catalogueNames.get(row.ref) ?? "?"} | ${row.method} | ${reason} |`,
      );
    }
  }
  report.push("");

  report.push(`## Avertissements (${warnings.length})`);
  report.push("");
  if (warnings.length === 0) {
    report.push("Aucun.");
  } else {
    for (const issue of warnings) report.push(`- ${issue.message}`);
  }
  report.push("");

  report.push(`## Erreurs (${errors.length})`);
  report.push("");
  if (errors.length === 0) {
    report.push("Aucune.");
  } else {
    for (const issue of errors) report.push(`- ${issue.message}`);
  }
  report.push("");

  writeFileSync(OUT_REPORT, report.join("\n"));

  console.log(`Lignes de curation : ${rows.length}`);
  console.log(`Seed               : ${seed.length} refs`);
  console.log(
    `Exclues            : ${excluded.length} (${stats.unmapped} unmapped, ${stats.empty} sans valeur)`,
  );
  console.log(`Énergie dérivée    : ${stats.derivedEnergy}`);
  console.log(`Avertissements     : ${warnings.length}`);
  console.log(`Erreurs            : ${errors.length}`);
  console.log(`Rapport            : ${OUT_REPORT}`);

  if (errors.length > 0) process.exit(1);
}

main();
