// scripts_dev/prices/build.ts — lit les dumps Open Prices et la curation prix,
// agrège et produit le seed et le rapport de couverture.
//
// Usage:
//   bun run scripts_dev/prices/build.ts [options]
//
// Options:
//   --data-dir <dir>     répertoire des dumps (défaut : /tmp)
//   --curation <path>    curation (défaut : scripts_dev/prices/curation.json)
//   --meta <path>        métadonnées du snapshot (défaut : scripts_dev/prices/dumps.json)
//   --out-dir <dir>      sorties (défaut : scripts_dev/prices)
//   --through <date>     diagnostic : fin de fenêtre au lieu du snapshot
//   --no-verify          ne pas vérifier les sha256 des dumps
//
// Entrées :
//   dumps Open Prices (prices, products, locations) figés par `dumps.json`
//   curation.json
//   static/data/ingredients.json (couverture)
//   content/recipe/**/index.md (orphelines)
//
// Sorties :
//   ingredient-prices.json   seed, une ligne par ref × qualité
//   build-report.md          couverture, sensibilité, exclusions, limites

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  aggregate,
  DUMP_URLS,
  minPublishSampleOf,
  periodWindow,
  readJsonlGz,
  readRecipeRefs,
  sha256File,
  validateCuration,
  validateSeed,
  type AggregateResult,
  type CatalogueEntry,
  type Curation,
  type DumpKind,
  type DumpLocation,
  type DumpPrice,
  type DumpProduct,
  type DumpsMeta,
  type Issue,
  type QualityResult,
  type RefResult,
  type SeedRow,
  type Unit,
  type UnpricedItem,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export interface BuildOptions {
  dataDir?: string;
  curationPath?: string;
  metaPath?: string;
  outDir?: string;
  cataloguePath?: string;
  contentDir?: string;
  /** Diagnostic : termine la fenêtre à cette date au lieu du snapshot. */
  through?: string;
  verifyHashes?: boolean;
  computedAt?: string;
}

export interface BuildCoverage {
  catalogue: number;
  curation: number;
  priced: number;
  unpriced: number;
  missingCatalogue: number;
  orphans: number;
  seedRows: number;
}

export interface BuildResult {
  seed: SeedRow[];
  seedPath: string;
  reportPath: string;
  read: AggregateResult["read"];
  coverage: BuildCoverage;
}

interface ResolvedOptions {
  dataDir: string;
  curationPath: string;
  metaPath: string;
  outDir: string;
  cataloguePath: string;
  contentDir: string;
  through?: string;
  verifyHashes: boolean;
  computedAt: string;
}

function resolveOptions(options: BuildOptions): ResolvedOptions {
  return {
    dataDir: options.dataDir ?? "/tmp",
    curationPath: options.curationPath ?? join(DIR, "curation.json"),
    metaPath: options.metaPath ?? join(DIR, "dumps.json"),
    outDir: options.outDir ?? DIR,
    cataloguePath:
      options.cataloguePath ?? join(ROOT, "static/data/ingredients.json"),
    contentDir: options.contentDir ?? join(ROOT, "content/recipe"),
    through: options.through,
    verifyHashes: options.verifyHashes ?? true,
    computedAt: options.computedAt ?? new Date().toISOString(),
  };
}

function readJson<T>(path: string, label: string): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    throw new Error(
      `${label} illisible (${path}) : ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function errorsOf(issues: Issue[]): string[] {
  return issues
    .filter((issue) => issue.level === "error")
    .map((issue) => issue.message);
}

function assertDumps(
  config: ResolvedOptions,
  meta: DumpsMeta,
): Record<DumpKind, string> {
  const paths = {} as Record<DumpKind, string>;
  for (const kind of ["prices", "products", "locations"] as const) {
    const file = meta.files[kind];
    if (!file) throw new Error(`dumps.json : entrée "${kind}" manquante`);
    const path = join(config.dataDir, file.filename);
    if (!existsSync(path)) {
      throw new Error(
        `Dump ${kind} manquant : ${path}\nRelancer scripts_dev/prices/fetch-dumps.ts (snapshot ${meta.snapshotDate}).`,
      );
    }
    paths[kind] = path;
  }
  return paths;
}

async function verifyHashes(
  paths: Record<DumpKind, string>,
  meta: DumpsMeta,
): Promise<void> {
  for (const kind of ["prices", "products", "locations"] as const) {
    const actual = await sha256File(paths[kind]);
    if (actual !== meta.files[kind].sha256) {
      throw new Error(
        `sha256 ${kind} différent du snapshot figé.\n  attendu : ${meta.files[kind].sha256}\n  obtenu  : ${actual}\n` +
          `Le dump a changé : retélécharger ou mettre à jour dumps.json ; --no-verify pour un diagnostic.`,
      );
    }
  }
}

function toSeedRow(
  result: RefResult,
  quality: QualityResult,
  curation: Curation,
  meta: DumpsMeta,
  computedAt: string,
): SeedRow {
  return {
    ref: result.item.ref,
    country: curation.country,
    currency: curation.currency,
    quality: quality.quality,
    pricePer: result.item.unit,
    median: quality.median,
    p10: quality.p10,
    p90: quality.p90,
    sampleCount: quality.sampleCount,
    productCount: quality.productCount,
    storeCount: quality.storeCount,
    periodFrom: quality.periodFrom,
    periodTo: quality.periodTo,
    confidence: quality.confidence,
    source: "open-prices",
    sourceRef: `${DUMP_URLS.prices}@${meta.snapshotDate}`,
    snapshotDate: meta.snapshotDate,
    computedAt,
    protocolVersion: curation.protocolVersion,
  };
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|");
}

function price(value: number, unit: Unit): string {
  return `${value.toFixed(2)} €/${unit}`;
}

function share(value: number): string {
  return `${(value * 100).toFixed(0)} %`;
}

interface ReportInput {
  curation: Curation;
  meta: DumpsMeta;
  window: { from: string; to: string };
  result: AggregateResult;
  seed: SeedRow[];
  catalogue: CatalogueEntry[];
  missingCatalogue: CatalogueEntry[];
  orphans: Array<[string, { count: number; name: string }]>;
  computedAt: string;
}

function renderReport(input: ReportInput): string {
  const {
    curation,
    meta,
    window,
    result,
    seed,
    catalogue,
    missingCatalogue,
    orphans,
    computedAt,
  } = input;
  const lines: string[] = [];
  const pricedItems = result.refs;
  const unpricedItems = curation.items.filter(
    (item): item is UnpricedItem => item.regime === "unpriced",
  );

  lines.push("# Build prix — rapport de couverture");
  lines.push("");
  lines.push(`> Généré le ${computedAt} par \`scripts_dev/prices/build.ts\`.`);
  lines.push(
    `> Protocole ${curation.protocolVersion} · snapshot ${meta.snapshotDate} · fenêtre ${window.from} → ${window.to} · ${curation.country}/${curation.currency}.`,
  );
  lines.push("");

  lines.push("## Lecture du dump");
  lines.push("");
  lines.push("| Étape | Prix |");
  lines.push("|---|---:|");
  lines.push(`| Lus | ${result.read.total} |`);
  lines.push(`| France | ${result.read.fr} |`);
  lines.push(`| Devise ${curation.currency} | ${result.read.currency} |`);
  lines.push(
    `| Fenêtre et filtres (\`duplicate_of=null\`, non soldés) | ${result.read.window} |`,
  );
  lines.push(`| Matchés sur une catégorie curée | ${result.read.matched} |`);
  lines.push("");

  lines.push("## Couverture");
  lines.push("");
  lines.push("| Mesure | Valeur |");
  lines.push("|---|---:|");
  lines.push(`| Refs du catalogue | ${catalogue.length} |`);
  lines.push(`| Refs curées | ${curation.items.length} |`);
  lines.push(`| dont \`priced\` | ${pricedItems.length} |`);
  lines.push(`| dont \`unpriced\` | ${unpricedItems.length} |`);
  lines.push(
    `| Refs du catalogue sans curation | ${missingCatalogue.length} |`,
  );
  lines.push(
    `| Refs orphelines (recettes hors catalogue) | ${orphans.length} |`,
  );
  lines.push(`| Lignes du seed | ${seed.length} |`);
  const indicativeLines = pricedItems.reduce(
    (sum, ref) =>
      sum +
      ref.qualities.filter((quality) => quality.confidence === "D").length,
    0,
  );
  lines.push(`| dont lignes indicatives (D) | ${indicativeLines} |`);
  lines.push("");

  if (missingCatalogue.length > 0) {
    lines.push(
      `### Refs du catalogue sans curation (${missingCatalogue.length})`,
    );
    lines.push("");
    for (const entry of missingCatalogue.slice(0, 30)) {
      lines.push(`- \`${entry.u}\` ${cell(entry.n)} (${entry.t})`);
    }
    if (missingCatalogue.length > 30) {
      lines.push(`- … et ${missingCatalogue.length - 30} autres.`);
    }
    lines.push("");
  }

  if (orphans.length > 0) {
    lines.push("### Refs orphelines — `pending`, hors seed");
    lines.push("");
    lines.push(
      "Utilisées dans les recettes, absentes du catalogue : à traiter lors du nettoyage du catalogue.",
    );
    lines.push("");
    lines.push("| Ref | Nom | Occurrences |");
    lines.push("|---|---|---:|");
    for (const [ref, usage] of orphans) {
      lines.push(`| \`${ref}\` | ${cell(usage.name)} | ${usage.count} |`);
    }
    lines.push("");
  }

  lines.push("## Résultats");
  lines.push("");
  if (seed.length === 0) {
    lines.push(
      "Aucune ligne : aucun échantillon n'atteint le plancher de publication.",
    );
    lines.push("");
  } else {
    lines.push(
      "| Ref | Ingrédient | Régime | Unité | Qualité | Médiane | p10 | p90 | n | Produits | Magasins | Confiance |",
    );
    lines.push("|---|---|---|---|---|---:|---:|---:|---:|---:|---:|:---:|");
    for (const ref of pricedItems) {
      for (const quality of ref.qualities) {
        lines.push(
          `| \`${ref.item.ref}\` | ${cell(ref.item.name)} | ${ref.item.regime} | ${ref.item.unit} | ${quality.quality} | ` +
            `${price(quality.median, ref.item.unit)} | ${quality.p10.toFixed(2)} | ${quality.p90.toFixed(2)} | ` +
            `${quality.sampleCount} | ${quality.productCount ?? "—"} | ${quality.storeCount} | ${quality.confidence} |`,
        );
      }
    }
    lines.push("");
  }

  lines.push("## Sensibilité de l'agrégation");
  lines.push("");
  lines.push(
    "`Tous` = médiane avant cap (après déduplication) ; `Cap` = médiane du protocole ; `1 obs.` = médiane des médianes par groupe (produit ou magasin).",
  );
  lines.push("");
  lines.push(
    "| Ref | Qualité | Tous les prix | Cap | 1 obs./groupe | Écart | Stable | Groupe dominant |",
  );
  lines.push("|---|---|---|---|---|---:|:---:|---:|");
  const withSensitivity = pricedItems.flatMap((ref) =>
    ref.qualities.map((quality) => ({ ref, quality })),
  );
  if (withSensitivity.length === 0) {
    lines.push("| — | — | — | — | — | — | — | — |");
  }
  for (const { ref, quality } of withSensitivity) {
    const gap =
      quality.oneMedian > 0
        ? Math.abs(quality.median - quality.oneMedian) / quality.oneMedian
        : Number.NaN;
    lines.push(
      `| \`${ref.item.ref}\` | ${quality.quality} | ${quality.allMedian.toFixed(2)} · n=${quality.allCount} | ` +
        `${quality.median.toFixed(2)} · n=${quality.sampleCount} | ${quality.oneMedian.toFixed(2)} | ` +
        `${Number.isFinite(gap) ? `${(gap * 100).toFixed(1)} %` : "—"} | ${quality.stable ? "oui" : "non"} | ` +
        `${share(quality.topShare)} |`,
    );
  }
  lines.push("");

  lines.push("## Exclusions");
  lines.push("");
  lines.push(
    "| Ref | Prix matchés | Retenus | Exclus tag | Exclus quantité | Exclus unité | Exclus plausibilité |",
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|");
  for (const ref of pricedItems) {
    const diag = ref.diagnostics;
    lines.push(
      `| \`${ref.item.ref}\` | ${diag.matched} | ${diag.conventional + diag.organic} | ` +
        `${diag.excludedTag} | ${diag.excludedQuantity} | ${diag.excludedUnit} | ${diag.excludedSanity} |`,
    );
  }
  lines.push("");

  lines.push("## Prix non renseignés");
  lines.push("");
  lines.push("| Ref | Ingrédient | Conventionnel | Bio | Motif |");
  lines.push("|---|---|---|---|---|");
  for (const item of unpricedItems) {
    lines.push(
      `| \`${item.ref}\` | ${cell(item.name)} | — | — | \`${item.reason}\` : ${cell(item.note ?? "")} |`,
    );
  }
  for (const ref of pricedItems) {
    if (ref.qualities.length === 2) continue;
    const conventional = ref.qualities.find(
      (quality) => quality.quality === "conventional",
    );
    const organic = ref.qualities.find(
      (quality) => quality.quality === "organic",
    );
    const status = (quality: QualityResult | undefined) =>
      quality ? `oui (n=${quality.sampleCount})` : "non";
    const missing: string[] = [];
    if (!conventional) {
      missing.push(
        `conv. ${ref.diagnostics.conventional === 0 ? "aucun prix" : `${ref.diagnostics.conventional} prix retenus, sous ${minPublishSampleOf(curation)} après dédup + cap`}`,
      );
    }
    if (!organic) {
      missing.push(
        `bio ${ref.diagnostics.organic === 0 ? "aucun prix" : `${ref.diagnostics.organic} prix retenus, sous ${minPublishSampleOf(curation)} après dédup + cap`}`,
      );
    }
    lines.push(
      `| \`${ref.item.ref}\` | ${cell(ref.item.name)} | ${status(conventional)} | ` +
        `${status(organic)} | ${missing.join(" ; ")} |`,
    );
  }
  lines.push("");

  const notes = curation.items.filter((item) => item.note);
  if (notes.length > 0) {
    lines.push("## Notes de curation");
    lines.push("");
    for (const item of notes) {
      lines.push(`- \`${item.ref}\` ${item.name} : ${item.note}`);
    }
    lines.push("");
  }

  lines.push("## Limites");
  lines.push("");
  lines.push(
    `- Snapshot figé du ${meta.snapshotDate} ; les prix plus récents ne sont pas inclus.`,
  );
  lines.push(
    "- `p10`/`p90` sont des bornes robustes indicatives, pas des garanties de marché.",
  );
  lines.push(
    `- Le bio est détecté par les labels OFF (seuil ${curation.minSample} prix) ; l'échantillon est souvent faible.`,
  );
  lines.push(
    `- Cap de ${curation.capPerProduct} prix par produit (ou par magasin en CATEGORY) : un ingrédient porté par un seul produit n'atteint pas \`minSample\` et reste non renseigné.`,
  );
  lines.push(
    "- Couverture partielle assumée : `null` + badge côté UI, jamais de valeur inventée.",
  );
  lines.push("");
  lines.push("## Rejouer");
  lines.push("");
  lines.push("```bash");
  lines.push("bun run scripts_dev/prices/fetch-dumps.ts --snapshot 2026-11-23");
  lines.push("bun run scripts_dev/prices/build.ts");
  lines.push("bun run scripts_dev/prices/validate.ts");
  lines.push("```");
  lines.push("");
  return lines.join("\n");
}

export async function runBuild(
  options: BuildOptions = {},
): Promise<BuildResult> {
  const config = resolveOptions(options);

  const curation = readJson<Curation>(config.curationPath, "Curation");
  const meta = readJson<DumpsMeta>(config.metaPath, "Métadonnées dumps");
  const catalogue = readJson<CatalogueEntry[]>(
    config.cataloguePath,
    "Catalogue",
  );
  const catalogueRefs = new Set(catalogue.map((entry) => entry.u));

  const curationErrors = errorsOf(validateCuration(curation, catalogueRefs));
  if (curationErrors.length > 0) {
    throw new Error(
      `Curation invalide :\n  - ${curationErrors.join("\n  - ")}`,
    );
  }

  const paths = assertDumps(config, meta);
  if (config.verifyHashes) await verifyHashes(paths, meta);

  const window = periodWindow(
    config.through ?? meta.snapshotDate,
    curation.periodMonths,
  );

  const frLocations = new Set<number>();
  for await (const location of readJsonlGz<DumpLocation>(paths.locations)) {
    if (location.osm_address_country_code === curation.country) {
      frLocations.add(location.id);
    }
  }

  const needsProducts = curation.items.some(
    (item) => item.regime === "PRODUCT",
  );
  const products = new Map<number, DumpProduct>();
  if (needsProducts) {
    for await (const product of readJsonlGz<DumpProduct>(paths.products)) {
      products.set(product.id, product);
    }
  }

  const result = await aggregate({
    prices: readJsonlGz<DumpPrice>(paths.prices),
    products,
    frLocations,
    curation,
    window,
  });

  const seed: SeedRow[] = [];
  for (const ref of result.refs) {
    for (const quality of ref.qualities) {
      seed.push(toSeedRow(ref, quality, curation, meta, config.computedAt));
    }
  }
  seed.sort(
    (a, b) => a.ref.localeCompare(b.ref) || a.quality.localeCompare(b.quality),
  );

  const seedErrors = errorsOf(
    validateSeed(seed, { curation, catalogueRefs, meta, window }),
  );
  if (seedErrors.length > 0) {
    throw new Error(`Seed invalide :\n  - ${seedErrors.join("\n  - ")}`);
  }

  const curatedRefs = new Set(curation.items.map((item) => item.ref));
  const missingCatalogue = catalogue.filter(
    (entry) => !curatedRefs.has(entry.u),
  );
  const usedRefs = readRecipeRefs(config.contentDir);
  const orphans = [...usedRefs.entries()]
    .filter(([ref]) => !catalogueRefs.has(ref))
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));

  const seedPath = join(config.outDir, "ingredient-prices.json");
  const reportPath = join(config.outDir, "build-report.md");
  mkdirSync(config.outDir, { recursive: true });
  const report = renderReport({
    curation,
    meta,
    window,
    result,
    seed,
    catalogue,
    missingCatalogue,
    orphans,
    computedAt: config.computedAt,
  });

  await Bun.write(seedPath, `${JSON.stringify(seed, null, 2)}\n`);
  await Bun.write(reportPath, report);

  const coverage: BuildCoverage = {
    catalogue: catalogue.length,
    curation: curation.items.length,
    priced: result.refs.length,
    unpriced: curation.items.length - result.refs.length,
    missingCatalogue: missingCatalogue.length,
    orphans: orphans.length,
    seedRows: seed.length,
  };

  console.log(
    `Prix lus: ${result.read.total} ; ${curation.country}: ${result.read.fr} ; ${curation.currency}: ${result.read.currency} ; ` +
      `fenêtre: ${result.read.window} ; matchés: ${result.read.matched}`,
  );
  for (const ref of result.refs) {
    const parts = ref.qualities.map(
      (quality) =>
        `${quality.quality === "conventional" ? "conv" : "bio"}=${quality.median.toFixed(2)} €/${ref.item.unit} ` +
        `(n=${quality.sampleCount}, ${quality.confidence})`,
    );
    console.log(
      `${ref.item.ref} ${ref.item.name.padEnd(22)} ${parts.join("  ") || "—"}`,
    );
  }
  console.log(
    `\nSeed     : ${seedPath} (${seed.length} lignes)\nRapport  : ${reportPath}`,
  );
  console.log(
    `Curation : ${curation.items.length}/${catalogue.length} refs ; ${missingCatalogue.length} sans entrée ; ${orphans.length} orphelines.`,
  );

  return { seed, seedPath, reportPath, read: result.read, coverage };
}

function parseArgs(argv: string[]): BuildOptions {
  const options: BuildOptions = {};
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
      case "--out-dir":
        options.outDir = argv[++index];
        break;
      case "--through":
        options.through = argv[++index];
        break;
      case "--no-verify":
        options.verifyHashes = false;
        break;
      case "--help":
        console.log(
          "Usage: bun run scripts_dev/prices/build.ts [--data-dir dir] [--curation path] [--meta path] [--out-dir dir] [--through date] [--no-verify]",
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Argument inconnu : ${arg}`);
    }
  }
  return options;
}

if (import.meta.main) {
  await runBuild(parseArgs(process.argv.slice(2)));
}
