/**
 * normalize-legacy-recipe-lines.ts — normalise les lignes de recette au
 * **format hérité** rencontrées dans le contenu Hugo.
 *
 * Certaines recettes portent encore l'ancien schéma de front matter :
 *
 *   ingredient: <slug>_<ref>   ← produit + ref collés
 *   quantite: 160
 *   unit: gr.
 *   commentaire: ''
 *
 * alors que le schéma standard (toutes les autres recettes) est :
 *
 *   ref, name, originalQuantity, originalUnit, normalizedQuantity,
 *   normalizedUnit, comment, allergens, type, pF, pS
 *
 * Le transform `2b` recopie tel quel : sans cette étape, les lignes arrivent
 * en PocketBase avec des champs inconnus (nom vide, quantité non calculable).
 *
 * La normalisation est **mécanique** : `ref` = suffixe après le dernier `_`,
 * métadonnées recopiées du catalogue, et `normalized*` calculés par le
 * convertisseur de l'app (`UnitConverter`, source unique de la conversion,
 * partagée avec l'UI pour que les valeurs coïncident).
 *
 * Idempotent : une ligne déjà normalisée porte `ref` et n'a plus `ingredient`.
 *
 * Usage :
 *   bun run scripts_dev/normalize-legacy-recipe-lines.ts            # écrit
 *   bun run scripts_dev/normalize-legacy-recipe-lines.ts --dry-run
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { UnitConverter } from "../svelte-app/src/lib/utils/UnitConverter";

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

export interface LegacyLine {
  ingredient: string;
  quantite?: unknown;
  unit?: unknown;
  commentaire?: unknown;
  [key: string]: unknown;
}

export interface RecipeRecord {
  id: string;
  title?: string;
  ingredients?: unknown[];
  [key: string]: unknown;
}

export interface RecipeNormalization {
  recipe: string;
  lines: number;
}

export interface NormalizeReport {
  changed: boolean;
  recipes: RecipeNormalization[];
  lines: number;
  warnings: string[];
  errors: string[];
}

/** Une ligne héritée : `ingredient` présent, aucune identité `ref`/`uuid`. */
export function isLegacyLine(line: unknown): line is LegacyLine {
  if (!line || typeof line !== "object") return false;
  const rec = line as Record<string, unknown>;
  return (
    typeof rec.ingredient === "string" &&
    rec.ref === undefined &&
    rec.uuid === undefined
  );
}

/** `farine-de-pois-chiche_o627mw` → `o627mw` (suffixe après le dernier `_`). */
export function parseLegacyRef(value: string): string {
  const trimmed = value.trim();
  const idx = trimmed.lastIndexOf("_");
  return idx === -1 ? "" : trimmed.slice(idx + 1).trim();
}

export function normalizeLegacyRecipeLines(
  recipes: RecipeRecord[],
  catalogue: CatalogueEntry[],
): NormalizeReport {
  const report: NormalizeReport = {
    changed: false,
    recipes: [],
    lines: 0,
    warnings: [],
    errors: [],
  };
  const byRef = new Map(catalogue.map((entry) => [entry.u, entry]));

  for (const recipe of recipes) {
    if (!Array.isArray(recipe.ingredients)) continue;

    let normalizedHere = 0;
    const next = recipe.ingredients.map((line) => {
      if (!isLegacyLine(line)) return line;

      const raw = line.ingredient.trim();
      const ref = parseLegacyRef(raw);
      const label = `${recipe.id} : « ${raw} »`;

      if (!ref) {
        report.errors.push(`${label} → aucun suffixe de ref exploitable`);
        return line;
      }
      const entry = byRef.get(ref);
      if (!entry) {
        report.errors.push(`${label} → ref « ${ref} » absente du catalogue`);
        return line;
      }
      const quantity = line.quantite;
      if (typeof quantity !== "number" || !Number.isFinite(quantity)) {
        report.errors.push(
          `${label} → quantité invalide (${JSON.stringify(line.quantite)})`,
        );
        return line;
      }
      if (typeof line.unit !== "string" || line.unit.trim() === "") {
        report.errors.push(
          `${label} → unité invalide (${JSON.stringify(line.unit)})`,
        );
        return line;
      }

      const conversion = UnitConverter.normalize(quantity, line.unit, entry.n);
      normalizedHere++;

      return {
        ref,
        name: entry.n,
        originalQuantity: quantity,
        originalUnit: line.unit,
        normalizedQuantity: conversion.quantity,
        normalizedUnit: conversion.unit,
        comment: typeof line.commentaire === "string" ? line.commentaire : "",
        allergens: entry.a ?? [],
        type: entry.t ?? "",
        pF: entry.pF ?? false,
        pS: entry.pS ?? false,
      };
    });

    if (normalizedHere > 0) {
      recipe.ingredients = next;
      report.changed = true;
      report.lines += normalizedHere;
      report.recipes.push({ recipe: recipe.id, lines: normalizedHere });
    }
  }

  return report;
}

function main(): void {
  const dryRun = process.argv.includes("--dry-run");
  console.log("🔄 normalize-legacy-recipe-lines → schéma standard\n");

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

  const report = normalizeLegacyRecipeLines(recipes, catalogue);

  for (const entry of report.recipes) {
    console.log(
      `   ✅ ${entry.recipe} : ${entry.lines} ligne(s) normalisée(s)`,
    );
  }
  for (const line of report.warnings) console.log(`   ⚠️  ${line}`);
  for (const line of report.errors) console.log(`   🛑 ${line}`);

  if (report.errors.length > 0) {
    console.error(
      "\n❌ Normalisation refusée (ref absente ou ligne incomplète) — aucune écriture.",
    );
    process.exit(1);
  }
  if (!report.changed) {
    console.log("\n✅ Rien à normaliser (déjà au schéma standard).");
    return;
  }
  if (dryRun) {
    console.log(
      `\n[DRY RUN] ${report.lines} ligne(s) sur ${report.recipes.length} recette(s) non écrites.`,
    );
    return;
  }

  writeFileSync(RECIPES_FILE, JSON.stringify(recipes, null, 2));
  console.log(
    `\n✅ ${report.lines} ligne(s) sur ${report.recipes.length} recette(s) réécrites → ${RECIPES_FILE}`,
  );
}

if (import.meta.main) main();
