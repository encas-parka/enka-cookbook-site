// scripts_dev/prices/triage-insufficient.ts — re-mesure les refs classées
// `unpriced / insufficient-data` contre le barème de publication courant.
//
// Contexte : la curation a été faite quand le seuil de 10 prix était une
// exclusion. Le protocole 1.2.0 publie désormais une ligne indicative (grade D)
// dès 2 prix. Ce script mesure, pour chaque ref `insufficient-data`, ce que
// donneraient les tags candidats cités dans sa note, avec exactement la
// mécanique du build (filtres, dédoublonnage, cap, unités, bornes `sanity` et
// plancher de format).
//
// Il n'écrit AUCUNE donnée : la décision de convertir une ref en `priced`
// reste un acte de curation (identité produit), pas une conséquence du volume.
//
// Usage:
//   bun run scripts_dev/prices/triage-insufficient.ts [options]
//
// Options:
//   --data-dir <dir>    répertoire des dumps (défaut : /tmp)
//   --curation <path>   curation (défaut : scripts_dev/prices/curation.json)
//   --meta <path>       métadonnées du snapshot (défaut : scripts_dev/prices/dumps.json)
//   --out <path>        rapport Markdown (défaut : .scratch/analysis/price-triage/triage-insufficient.md)
//   --json-out <path>   rapport machine (défaut : .scratch/analysis/price-triage/triage-insufficient.json)
//   --tag-index <path>  index des tags (défaut : .scratch/analysis/price-tag-index.json)
//   --ref <ref>[,<ref>] restreindre à certaines refs
//
// Sortie : une ligne par (ref, tag candidat, régime, unité) ayant au moins un
// prix après filtres, avec le grade atteint et les compteurs du protocole.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  aggregate,
  minPublishSampleOf,
  periodWindow,
  readJsonlGz,
  type CatalogueEntry,
  type Curation,
  type DumpLocation,
  type DumpPrice,
  type DumpProduct,
  type DumpsMeta,
  type PricedItem,
  type RefResult,
  type Regime,
  type Unit,
  type UnpricedItem,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

interface Options {
  dataDir: string;
  curationPath: string;
  metaPath: string;
  outPath: string;
  jsonOutPath: string;
  tagIndexPath: string;
  only: Set<string> | null;
}

interface Candidate {
  origin: UnpricedItem;
  tag: string;
  regime: Regime;
  unit: Unit;
  /** Ref synthétique unique injectée dans le bucket d'agrégation. */
  key: string;
}

interface Measurement {
  ref: string;
  name: string;
  note: string;
  tag: string;
  regime: Regime;
  unit: Unit;
  /** Ligne publiée (n ≥ minPublishSample) pour au moins une qualité. */
  published: boolean;
  /** Meilleure qualité mesurée, pour l'affichage. */
  quality: string | null;
  sampleCount: number;
  median: number | null;
  p10: number | null;
  p90: number | null;
  productCount: number | null;
  storeCount: number | null;
  confidence: string | null;
  /** Prix écartés par les bornes `sanity` par défaut (signal de curation). */
  excludedSanity: number;
  /** Prix écartés parce que le format est sous le plancher `minQuantity`. */
  excludedQuantity: number;
}

function resolveOptions(argv: string[]): Options {
  const options: Options = {
    dataDir: "/tmp",
    curationPath: join(DIR, "curation.json"),
    metaPath: join(DIR, "dumps.json"),
    outPath: join(
      ROOT,
      ".scratch/analysis/price-triage/triage-insufficient.md",
    ),
    jsonOutPath: join(
      ROOT,
      ".scratch/analysis/price-triage/triage-insufficient.json",
    ),
    tagIndexPath: join(ROOT, ".scratch/analysis/price-tag-index.json"),
    only: null,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    switch (arg) {
      case "--data-dir":
        options.dataDir = argv[++index];
        break;
      case "--curation":
        options.curationPath = argv[++index];
        break;
      case "--meta":
        options.metaPath = argv[++index];
        break;
      case "--out":
        options.outPath = argv[++index];
        break;
      case "--json-out":
        options.jsonOutPath = argv[++index];
        break;
      case "--tag-index":
        options.tagIndexPath = argv[++index];
        break;
      case "--ref":
        options.only = new Set(
          argv[++index]
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        );
        break;
      default:
        if (arg.startsWith("--")) throw new Error(`Option inconnue : ${arg}`);
    }
  }
  return options;
}

function readJson<T>(path: string, label: string): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    throw new Error(
      `Lecture impossible — ${label} (${path}): ${String(error)}`,
    );
  }
}

/** Clés de tag contenant une espace : invisibles au motif d'extraction. */
function loadSpacedKeys(path: string): string[] {
  if (!existsSync(path)) {
    console.warn(`Index de tags absent (${path}) : tags à espaces ignorés.`);
    return [];
  }
  const index = readJson<{
    productTags?: Record<string, unknown>;
    categoryTags?: Record<string, unknown>;
  }>(path, "Index des tags");
  const keys = [
    ...Object.keys(index.productTags ?? {}),
    ...Object.keys(index.categoryTags ?? {}),
  ];
  return [...new Set(keys.filter((key) => key.includes(" ")))].sort(
    (a, b) => b.length - a.length,
  );
}

/**
 * Tags OFF cités dans une note de curation.
 *
 * Deux sources : une extraction par motif, et la recherche des clés de l'index
 * qui **contiennent une espace** (`fr:Baies roses`, `fr:Sirops de glucose`) —
 * celles-là échappent au motif et ont déjà produit deux faux négatifs.
 */
const TAG_PATTERN = /(?:^|[^A-Za-z0-9-])((?:en|fr|de|it|es|nl):[A-Za-z0-9-]+)/g;

function tagsOf(note: string, spacedKeys: readonly string[]): string[] {
  const found = new Set<string>();
  for (const match of note.matchAll(TAG_PATTERN)) {
    found.add(match[1]);
  }
  for (const key of spacedKeys) {
    if (note.includes(key)) found.add(key);
  }
  return [...found];
}

const UNITS: Unit[] = ["kg", "l", "unit"];

function isEgg(name: string): boolean {
  // Attention : « boeuf » contient la suite « oeuf ». Le préfixe doit être un
  // non-lettre ou le début du libellé.
  return /(^|[^A-Za-zÀ-ÿ])(oeuf|œuf)/i.test(name);
}

function unitsFor(regime: Regime, name: string): Unit[] {
  // Un prix `PRODUCT` à l'unité n'a de sens que pour un conditionnement
  // comptable (œufs) : `parsePack` exige `eggPack`.
  if (regime === "PRODUCT") return isEgg(name) ? UNITS : ["kg", "l"];
  return UNITS;
}

function buildCandidates(
  items: UnpricedItem[],
  catalogue: Map<string, CatalogueEntry>,
  spacedKeys: readonly string[],
): Candidate[] {
  const candidates: Candidate[] = [];
  let index = 0;
  for (const origin of items) {
    const entry = catalogue.get(origin.ref);
    const type = entry?.t ?? origin.type;
    const pF = entry?.pF ?? origin.pF;
    for (const tag of tagsOf(origin.note ?? "", spacedKeys)) {
      for (const regime of ["PRODUCT", "CATEGORY"] as const) {
        for (const unit of unitsFor(regime, origin.name)) {
          const key = `triage-${index++}`;
          const item: PricedItem = {
            ref: key,
            name: origin.name,
            type,
            pF,
            regime,
            categoryTag: tag,
            unit,
          };
          if (regime === "PRODUCT" && unit === "unit") {
            item.eggPack = true;
            item.minUnitCount = 1;
            item.maxUnitCount = 1000;
          }
          candidates.push({ origin, tag, regime, unit, key });
        }
      }
    }
  }
  return candidates;
}

function measurementOf(
  candidate: Candidate,
  result: RefResult | undefined,
  minPublish: number,
): Measurement | null {
  if (!result) return null;
  const published = result.qualities.filter(
    (quality) => quality.sampleCount >= minPublish,
  );
  const diagnostics = result.diagnostics;
  if (diagnostics.matched === 0) return null;
  const best = published.sort((a, b) => b.sampleCount - a.sampleCount)[0] as
    (typeof published)[number] | undefined;
  const measurement: Measurement = {
    ref: candidate.origin.ref,
    name: candidate.origin.name,
    note: candidate.origin.note ?? "",
    tag: candidate.tag,
    regime: candidate.regime,
    unit: candidate.unit,
    published: published.length > 0,
    quality: best?.quality ?? null,
    sampleCount: best?.sampleCount ?? 0,
    median: best?.median ?? null,
    p10: best?.p10 ?? null,
    p90: best?.p90 ?? null,
    productCount: best?.productCount ?? null,
    storeCount: best?.storeCount ?? null,
    confidence: best?.confidence ?? null,
    excludedSanity: diagnostics.excludedSanity,
    excludedQuantity: diagnostics.excludedQuantity,
  };
  return measurement;
}

function fmt(value: number | null): string {
  return value === null ? "—" : value.toFixed(2);
}

function renderReport(
  rows: Measurement[],
  refs: UnpricedItem[],
  meta: DumpsMeta,
  minPublish: number,
  spacedKeys: readonly string[],
): string {
  const published = rows
    .filter((row) => row.published)
    .sort(
      (a, b) =>
        b.sampleCount - a.sampleCount ||
        a.ref.localeCompare(b.ref) ||
        a.tag.localeCompare(b.tag),
    );
  const below = rows
    .filter((row) => !row.published)
    .sort(
      (a, b) =>
        b.sampleCount - a.sampleCount ||
        a.ref.localeCompare(b.ref) ||
        a.tag.localeCompare(b.tag),
    );
  const measuredRefs = new Set(rows.map((row) => row.ref));
  const silent = refs.filter((item) => !measuredRefs.has(item.ref));

  const lines: string[] = [];
  lines.push("# Triage des refs `insufficient-data`");
  lines.push("");
  lines.push(
    `> Généré par \`triage-insufficient.ts\` sur le snapshot ${meta.snapshotDate}. ` +
      `Plancher de publication : ${minPublish} prix par qualité.`,
  );
  lines.push("");
  lines.push(
    "Mesure identique au build : filtres FR/EUR/fenêtre, dédoublonnage " +
      "(produit ou magasin, magasin, date), cap, bornes `sanity` et plancher de " +
      "format par défaut. Une ligne publiée signifie qu'une conversion en " +
      "`priced` produirait un seed — pas que le tag décrive le bon produit : " +
      "l'identité reste à trancher dans la note.",
  );
  lines.push("");
  lines.push("## Synthèse");
  lines.push("");
  lines.push("| Mesure | Valeur |");
  lines.push("|---|---:|");
  lines.push(`| Refs examinées | ${refs.length} |`);
  lines.push(`| Lignes publiables (n ≥ ${minPublish}) | ${published.length} |`);
  lines.push(
    `| Refs avec au moins une ligne publiable | ${new Set(published.map((row) => row.ref)).size} |`,
  );
  lines.push(`| Refs sans aucun prix mesuré | ${silent.length} |`);
  lines.push("");

  lines.push(`## Publiables au barème courant (${published.length})`);
  lines.push("");
  lines.push(
    "| Ref | Ingrédient | Tag | Régime | Unité | Qualité | Médiane | p10 | p90 | n | Produits | Magasins | Grade | Écartés (sanity / format) | Note (extrait) |",
  );
  lines.push(
    "|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|:---:|---|---|",
  );
  for (const row of published) {
    lines.push(
      `| \`${row.ref}\` | ${row.name} | \`${row.tag}\` | ${row.regime} | ${row.unit} | ${row.quality} | ` +
        `${fmt(row.median)} | ${fmt(row.p10)} | ${fmt(row.p90)} | ${row.sampleCount} | ` +
        `${row.productCount ?? "—"} | ${row.storeCount ?? "—"} | ${row.confidence} | ` +
        `${row.excludedSanity} / ${row.excludedQuantity} | ${row.note.slice(0, 110)} |`,
    );
  }
  lines.push("");

  lines.push(`## Sous le plancher (${below.length})`);
  lines.push("");
  lines.push(
    "| Ref | Ingrédient | Tag | Régime | Unité | n | Produits | Magasins |",
  );
  lines.push("|---|---|---|---|---|---:|---:|---:|");
  for (const row of below) {
    lines.push(
      `| \`${row.ref}\` | ${row.name} | \`${row.tag}\` | ${row.regime} | ${row.unit} | ` +
        `${row.sampleCount} | ${row.productCount ?? "—"} | ${row.storeCount ?? "—"} |`,
    );
  }
  lines.push("");

  lines.push(`## Aucun prix mesuré (${silent.length})`);
  lines.push("");
  lines.push("| Ref | Ingrédient | Tags cités |");
  lines.push("|---|---|---|");
  for (const item of silent) {
    const tags = tagsOf(item.note ?? "", spacedKeys)
      .map((tag) => `\`${tag}\``)
      .join(" ");
    lines.push(`| \`${item.ref}\` | ${item.name} | ${tags || "—"} |`);
  }
  lines.push("");
  return lines.join("\n");
}

async function main(): Promise<void> {
  const options = resolveOptions(process.argv.slice(2));
  const curation = readJson<Curation>(options.curationPath, "Curation");
  const meta = readJson<DumpsMeta>(options.metaPath, "Métadonnées dumps");
  const catalogueList = readJson<CatalogueEntry[]>(
    join(ROOT, "static/data/ingredients.json"),
    "Catalogue",
  );
  const catalogue = new Map(catalogueList.map((entry) => [entry.u, entry]));

  const targetRefs = curation.items.filter(
    (item): item is UnpricedItem =>
      item.regime === "unpriced" &&
      item.reason === "insufficient-data" &&
      (options.only === null || options.only.has(item.ref)),
  );
  if (targetRefs.length === 0) throw new Error("Aucune ref à examiner.");

  const spacedKeys = loadSpacedKeys(options.tagIndexPath);
  const candidates = buildCandidates(targetRefs, catalogue, spacedKeys);
  const synthetic: Curation = {
    ...curation,
    items: candidates.map((candidate) => ({
      ref: candidate.key,
      name: candidate.origin.name,
      type: catalogue.get(candidate.origin.ref)?.t ?? candidate.origin.type,
      pF: catalogue.get(candidate.origin.ref)?.pF ?? candidate.origin.pF,
      regime: candidate.regime,
      categoryTag: candidate.tag,
      unit: candidate.unit,
      ...(candidate.regime === "PRODUCT" && candidate.unit === "unit"
        ? { eggPack: true, minUnitCount: 1, maxUnitCount: 1000 }
        : {}),
    })),
  };

  const window = periodWindow(meta.snapshotDate, curation.periodMonths);
  const dumpPath = (kind: string): string =>
    join(
      options.dataDir,
      `open-prices-${meta.snapshotDate}${kind === "prices" ? "" : `-${kind}`}.jsonl.gz`,
    );

  const frLocations = new Set<number>();
  for await (const location of readJsonlGz<DumpLocation>(
    dumpPath("locations"),
  )) {
    if (location.osm_address_country_code === curation.country) {
      frLocations.add(location.id);
    }
  }

  const products = new Map<number, DumpProduct>();
  for await (const product of readJsonlGz<DumpProduct>(dumpPath("products"))) {
    products.set(product.id, product);
  }

  const minPublish = minPublishSampleOf(curation);
  const result = await aggregate({
    prices: readJsonlGz<DumpPrice>(dumpPath("prices")),
    products,
    frLocations,
    curation: synthetic,
    window,
  });

  const byKey = new Map(result.refs.map((ref) => [ref.item.ref, ref]));
  const rows: Measurement[] = [];
  for (const candidate of candidates) {
    const measurement = measurementOf(
      candidate,
      byKey.get(candidate.key),
      minPublish,
    );
    if (measurement) rows.push(measurement);
  }

  const report = renderReport(rows, targetRefs, meta, minPublish, spacedKeys);
  mkdirSync(dirname(options.outPath), { recursive: true });
  mkdirSync(dirname(options.jsonOutPath), { recursive: true });
  await Bun.write(options.outPath, report);
  await Bun.write(
    options.jsonOutPath,
    `${JSON.stringify(
      {
        snapshotDate: meta.snapshotDate,
        minPublish,
        refCount: targetRefs.length,
        rows,
      },
      null,
      2,
    )}\n`,
  );

  const publishedRefs = new Set(
    rows.filter((row) => row.published).map((row) => row.ref),
  );
  console.log(
    `Triage : ${targetRefs.length} refs, ${candidates.length} combinaisons mesurées ; ` +
      `${publishedRefs.size} refs publiables au barème courant.`,
  );
  console.log(`Rapport : ${options.outPath}\nDonnées : ${options.jsonOutPath}`);
}

await main();
