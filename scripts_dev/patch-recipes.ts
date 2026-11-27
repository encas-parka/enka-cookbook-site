/**
 * patch-recipes.ts — corrections déclaratives des lignes de recette sans
 * identité, produites par `2b-transform-recipes.ts` à partir du contenu Hugo.
 *
 * Deux recettes portent une ligne `uuid: ''` / `name: ''` (une quantité sans
 * produit). Le contenu Hugo est la source : on corrige donc l'artefact
 * `pb-import/recipes.json` après la transform, avant l'import (étape 3).
 *
 * Idempotent : une ligne déjà identifiée (ou supprimée) ne correspond plus au
 * motif et n'est pas retouchée. Comme `2b` régénère le fichier à chaque run,
 * le patch est rejoué à froid, jamais cumulé.
 *
 * Usage :
 *   bun run scripts_dev/patch-recipes.ts            # écrit
 *   bun run scripts_dev/patch-recipes.ts --dry-run
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

const PROJECT_ROOT = join(import.meta.dir, "..");
const RECIPES_FILE = join(import.meta.dir, "pb-import", "recipes.json");
const CATALOGUE_FILE = join(PROJECT_ROOT, "static", "data", "ingredients.json");

export interface CatalogueEntry {
  u: string;
  n: string;
  t?: string;
  pF?: boolean;
  pS?: boolean;
  a?: string[];
}

export interface RecipeLine {
  uuid?: string;
  ref?: string;
  name?: string;
  originalQuantity?: number;
  originalUnit?: string;
  comment?: string;
  allergens?: string[];
  type?: string;
  pF?: boolean;
  pS?: boolean;
  [key: string]: unknown;
}

export interface RecipeRecord {
  id: string;
  title?: string;
  ingredients?: RecipeLine[];
  [key: string]: unknown;
}

/**
 * Une correction cible une ligne **sans identité** (`uuid`/`ref` vide) d'une
 * recette donnée, désignée par sa quantité et son unité. `setRef` la rattache
 * à une entrée du catalogue (champs dérivés recopiés) ; `remove` la supprime.
 */
export interface LinePatch {
  recipe: string;
  match: { originalQuantity: number; originalUnit: string };
  setRef?: string;
  remove?: boolean;
  reason: string;
}

export interface PatchReport {
  changed: boolean;
  applied: string[];
  skipped: string[];
  warnings: string[];
  errors: string[];
}

/**
 * Les deux lignes fantômes mesurées le 27-11 (documentées dans
 * `scripts_dev/doc_migrationPb.md` § 2e).
 */
export const RECIPE_LINE_PATCHES: LinePatch[] = [
  {
    recipe: "crepes-de-sarrasin-ric_xtrjccmif4pp",
    match: { originalQuantity: 8, originalUnit: "kg" },
    setRef: "whpsd8",
    reason:
      "Ligne sans identité de 8 kg = champignons : « décongeler les épinards et les champignons » (préparation).",
  },
  {
    recipe: "granola-sale-pour-soup_rxy4n63s6y4d",
    match: { originalQuantity: 250, originalUnit: "gr." },
    remove: true,
    reason:
      "Deuxième graine sans identité (250 gr), indevinable : la préparation ne nomme que « les graines ».",
  },
];

const lineRef = (line: RecipeLine): string =>
  `${line.ref ?? line.uuid ?? ""}`.trim();

const unitKey = (unit: unknown): string =>
  typeof unit === "string" ? unit.trim().toLowerCase() : "";

export function applyRecipeLinePatches(
  recipes: RecipeRecord[],
  catalogue: CatalogueEntry[],
  patches: LinePatch[] = RECIPE_LINE_PATCHES,
): PatchReport {
  const report: PatchReport = {
    changed: false,
    applied: [],
    skipped: [],
    warnings: [],
    errors: [],
  };
  const byRef = new Map(catalogue.map((entry) => [entry.u, entry]));

  for (const patch of patches) {
    const label = `${patch.recipe} [${patch.match.originalQuantity} ${patch.match.originalUnit}]`;
    const recipe = recipes.find((r) => r.id === patch.recipe);

    if (!recipe) {
      report.warnings.push(`${label} : recette absente — patch ignoré`);
      continue;
    }
    if (!Array.isArray(recipe.ingredients)) {
      report.warnings.push(`${label} : ingredients absent — patch ignoré`);
      continue;
    }

    if (patch.setRef) {
      const entry = byRef.get(patch.setRef);
      if (!entry) {
        report.errors.push(
          `${label} : ref « ${patch.setRef} » absente du catalogue`,
        );
        continue;
      }
      // Idempotence : une ligne porte déjà la cible.
      if (recipe.ingredients.some((line) => lineRef(line) === patch.setRef)) {
        report.skipped.push(`${label} : déjà appliqué (${patch.setRef})`);
        continue;
      }
    }

    const candidates = recipe.ingredients
      .map((line, index) => ({ line, index }))
      .filter(
        ({ line }) =>
          lineRef(line) === "" &&
          line.originalQuantity === patch.match.originalQuantity &&
          unitKey(line.originalUnit) === unitKey(patch.match.originalUnit),
      );

    if (candidates.length === 0) {
      if (patch.remove) {
        // L'absence de la ligne est l'état de succès d'une suppression.
        report.skipped.push(`${label} : déjà supprimée`);
      } else {
        report.warnings.push(
          `${label} : aucune ligne sans identité correspondante — déjà corrigée ou contenu modifié ?`,
        );
      }
      continue;
    }
    if (candidates.length > 1) {
      report.errors.push(
        `${label} : ${candidates.length} lignes candidates — ambiguïté, aucune écriture`,
      );
      continue;
    }

    const { line, index } = candidates[0];

    if (patch.remove) {
      recipe.ingredients.splice(index, 1);
      report.changed = true;
      report.applied.push(`${label} : ligne supprimée — ${patch.reason}`);
      continue;
    }

    const entry = byRef.get(patch.setRef!)!;
    const hasRefKey =
      Object.prototype.hasOwnProperty.call(line, "ref") &&
      !Object.prototype.hasOwnProperty.call(line, "uuid");
    if (hasRefKey) line.ref = patch.setRef;
    else line.uuid = patch.setRef;
    line.name = entry.n;
    line.type = entry.t ?? "";
    line.pF = entry.pF ?? false;
    line.pS = entry.pS ?? false;
    line.allergens = entry.a ?? [];

    report.changed = true;
    report.applied.push(
      `${label} : rattachée à ${patch.setRef} « ${entry.n} » — ${patch.reason}`,
    );
  }

  return report;
}

function main(): void {
  const dryRun = process.argv.includes("--dry-run");
  console.log("🔄 patch-recipes → lignes de recette sans identité\n");

  if (!existsSync(RECIPES_FILE)) {
    console.error(
      `❌ ${RECIPES_FILE} absent — lancer 2b-transform-recipes.ts d'abord.`,
    );
    process.exit(1);
  }

  const recipes = JSON.parse(
    readFileSync(RECIPES_FILE, "utf-8"),
  ) as RecipeRecord[];
  const catalogue = JSON.parse(
    readFileSync(CATALOGUE_FILE, "utf-8"),
  ) as CatalogueEntry[];

  const report = applyRecipeLinePatches(recipes, catalogue);

  for (const line of report.applied) console.log(`   ✅ ${line}`);
  for (const line of report.skipped) console.log(`   ↷  ${line}`);
  for (const line of report.warnings) console.log(`   ⚠️  ${line}`);
  for (const line of report.errors) console.log(`   🛑 ${line}`);

  if (report.errors.length > 0) {
    console.error("\n❌ Patch refusé (ambiguïté ou catalogue incomplet).");
    process.exit(1);
  }
  if (!report.changed) {
    console.log("\n✅ Rien à patcher (déjà appliqué).");
    return;
  }
  if (dryRun) {
    console.log(
      `\n[DRY RUN] ${report.applied.length} correction(s) non écrite(s).`,
    );
    return;
  }

  writeFileSync(RECIPES_FILE, JSON.stringify(recipes, null, 2));
  console.log(
    `\n✅ ${report.applied.length} correction(s) écrite(s) → ${RECIPES_FILE}`,
  );
}

if (import.meta.main) main();
