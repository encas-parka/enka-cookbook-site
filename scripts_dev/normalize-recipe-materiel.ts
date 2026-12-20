/**
 * normalize-recipe-materiel.ts — étape `2g` : convertit `recipes.materiel`
 * du format hérité `string[]` au format `{ ref: string; name: string }[]`.
 *
 * Résolution d'un nom recette, dans l'ordre :
 *   1. nom normalisé exact d'une entrée `MATERIEL_CATALOG` ;
 *   2. alias exact d'une entrée `MATERIEL_CATALOG` ;
 *   3. nom normalisé exact d'un besoin générique `MATERIEL_GENERIC_NEEDS` ;
 *   4. alias exact d'un besoin générique ;
 *   5. table de mapping déclarative `RECIPE_MATERIEL_NAME_MAPPING`
 *      (nom normalisé → slug) ;
 *   6. sinon `{ ref: "", name: <chaîne d'origine> }` + warning.
 *
 * `name` porte le nom canonique de l'entrée résolue, sinon la chaîne
 * d'origine. Aucune inférence floue : seuls le nom normalisé exact, l'alias
 * exact et la table explicite rattachent.
 *
 * Idempotent : un item déjà objet (`typeof item !== "string"`) est laissé
 * tel quel ; un second passage ne change rien.
 *
 * Usage :
 *   bun run scripts_dev/normalize-recipe-materiel.ts            # écrit
 *   bun run scripts_dev/normalize-recipe-materiel.ts --dry-run
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { MATERIEL_CATALOG } from "../svelte-app/src/lib/constants/materiel-catalog.ts";
import { MATERIEL_GENERIC_NEEDS } from "../svelte-app/src/lib/constants/materiel-generic-needs.ts";
import { normalizeMaterielName } from "../svelte-app/src/lib/utils/materiel-catalog-graph.ts";

const RECIPES_FILE = join(import.meta.dir, "pb-import", "recipes.json");

export interface RecipeMaterielRef {
  ref: string;
  name: string;
}

export interface RecipeRecord {
  id: string;
  materiel?: unknown;
  [key: string]: unknown;
}

export interface MaterielNormalization {
  recipe: string;
  items: number;
}

export interface NormalizeMaterielReport {
  changed: boolean;
  recipes: MaterielNormalization[];
  items: number;
  warnings: string[];
  errors: string[];
}

/**
 * Table de mapping déclarative de la curation (nom normalisé → slug cible).
 * Les clés sont déjà passées par `normalizeMaterielName` ; les noms qui
 * correspondent exactement au nom normalisé ou à un alias d'une entrée
 * catalogue/générique n'ont pas besoin d'y figurer (résolution directe).
 */
export const RECIPE_MATERIEL_NAME_MAPPING: Readonly<Record<string, string>> = {
  marmitte: "gamelle",
  "robot-coupe": "robocoupe",
  bruleur: "trepied-gaz",
  "giraffe (bras mixeur)": "mixer-plongeant",
  "gastro 1/1 (normaux)": "gastro-1-1-5cm",
  "gastro 1/1 (fins)": "gastro-1-1-5cm",
  "gastro 1/1 (5cm)": "gastro-1-1-5cm",
  "gastro 1/1 (profond)": "gastro-1-1-20cm",
  "gastro perfore 1/1 (profonds)": "passoire",
  ramequins: "ramequin",
  plateaux: "plateau",
  "rice cooker": "ricecooker",
  sauteuse: "sauteuse",
  "grand saladier": "grand-saladier",
  "robot mixeur": "robot-mixeur",
  "plat paela": "plat-paella",
  "moule a cake": "moule-a-cake",
  "moule a tarte": "moule-a-tarte",
  "moule a muffin": "moule-a-muffin",
  fouet: "fouet",
  batteur: "batteur",
  "film etirable": "film-etirable",
  ficelle: "ficelle",
  "pique a brochette": "pique-a-brochette",
  "anneaux en inox": "anneaux-en-inox",
  "poche a douille": "poche-a-douille",
  poele: "poele",
  "bassine de boulangerie": "bassine-de-boulangerie",
};

interface ResolvedEntry {
  slug: string;
  name: string;
}

const catalogByName = new Map<string, ResolvedEntry>();
const catalogByAlias = new Map<string, ResolvedEntry>();
const catalogBySlug = new Map<string, ResolvedEntry>();
const genericByName = new Map<string, ResolvedEntry>();
const genericByAlias = new Map<string, ResolvedEntry>();
const genericBySlug = new Map<string, ResolvedEntry>();

function addIndex(
  map: Map<string, ResolvedEntry>,
  key: string,
  entry: ResolvedEntry,
): void {
  if (key && !map.has(key)) map.set(key, entry);
}

for (const item of MATERIEL_CATALOG) {
  const entry: ResolvedEntry = { slug: item.slug, name: item.name };
  addIndex(catalogBySlug, item.slug, entry);
  addIndex(catalogByName, normalizeMaterielName(item.name), entry);
  for (const alias of item.aliases ?? []) {
    addIndex(catalogByAlias, normalizeMaterielName(alias), entry);
  }
}

for (const need of MATERIEL_GENERIC_NEEDS) {
  const entry: ResolvedEntry = { slug: need.slug, name: need.name };
  addIndex(genericBySlug, need.slug, entry);
  addIndex(genericByName, normalizeMaterielName(need.name), entry);
  for (const alias of need.aliases ?? []) {
    addIndex(genericByAlias, normalizeMaterielName(alias), entry);
  }
}

/** Résout un nom recette vers `{ ref, name }`, ou `null` si non résolu. */
export function resolveRecipeMaterielName(
  rawName: string,
): RecipeMaterielRef | null {
  const key = normalizeMaterielName(rawName);
  if (!key) return null;

  const direct =
    catalogByName.get(key) ??
    catalogByAlias.get(key) ??
    genericByName.get(key) ??
    genericByAlias.get(key);
  if (direct) return { ref: direct.slug, name: direct.name };

  const mappedSlug = RECIPE_MATERIEL_NAME_MAPPING[key];
  if (!mappedSlug) return null;
  const mapped = catalogBySlug.get(mappedSlug) ?? genericBySlug.get(mappedSlug);
  if (!mapped) return null;
  return { ref: mapped.slug, name: mapped.name };
}

export function normalizeRecipeMateriel(
  recipes: RecipeRecord[],
): NormalizeMaterielReport {
  const report: NormalizeMaterielReport = {
    changed: false,
    recipes: [],
    items: 0,
    warnings: [],
    errors: [],
  };
  const unresolved = new Map<string, { count: number; recipe: string }>();

  for (const recipe of recipes) {
    if (!Array.isArray(recipe.materiel)) continue;

    let convertedHere = 0;
    const next = recipe.materiel.map((item) => {
      if (typeof item !== "string") return item;
      convertedHere++;
      const resolved = resolveRecipeMaterielName(item);
      if (resolved) return resolved;

      const seen = unresolved.get(item);
      if (seen) seen.count++;
      else unresolved.set(item, { count: 1, recipe: recipe.id });
      return { ref: "", name: item };
    });

    if (convertedHere > 0) {
      recipe.materiel = next;
      report.changed = true;
      report.items += convertedHere;
      report.recipes.push({ recipe: recipe.id, items: convertedHere });
    }
  }

  for (const [name, info] of unresolved) {
    report.warnings.push(
      `nom non résolu : « ${name} » (${info.count} occurrence(s), ex. ${info.recipe}) → ref vide`,
    );
  }

  return report;
}

function main(): void {
  const dryRun = process.argv.includes("--dry-run");
  console.log("🔄 normalize-recipe-materiel → { ref, name }[]\n");

  if (!existsSync(RECIPES_FILE)) {
    console.error(
      `❌ ${RECIPES_FILE} absent — lancer 2b-transform-recipes.ts d'abord.`,
    );
    process.exit(1);
  }

  const recipes = JSON.parse(
    readFileSync(RECIPES_FILE, "utf-8"),
  ) as RecipeRecord[];

  const report = normalizeRecipeMateriel(recipes);

  for (const entry of report.recipes) {
    console.log(`   ✅ ${entry.recipe} : ${entry.items} item(s) converti(s)`);
  }
  for (const warning of report.warnings) {
    console.log(`   ⚠️  ${warning}`);
  }
  for (const error of report.errors) {
    console.log(`   🛑 ${error}`);
  }

  if (report.errors.length > 0) {
    console.error("\n❌ Normalisation du matériel refusée — aucune écriture.");
    process.exit(1);
  }
  if (!report.changed) {
    console.log("\n✅ Rien à convertir (déjà au format { ref, name }[]).");
    return;
  }
  if (dryRun) {
    console.log(
      `\n[DRY RUN] ${report.items} item(s) sur ${report.recipes.length} recette(s) non convertis.`,
    );
    return;
  }

  writeFileSync(RECIPES_FILE, JSON.stringify(recipes, null, 2));
  console.log(
    `\n✅ ${report.items} item(s) sur ${report.recipes.length} recette(s) convertis → ${RECIPES_FILE}`,
  );
}

if (import.meta.main) main();
