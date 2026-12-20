/**
 * Utilitaires pour parser et transformer les données de recettes
 */

import type {
  RecipeIngredient,
  RecipeForDisplay,
  RecipeIndexEntry,
} from "../types/recipes.types";
import { parseIngredients } from "./ingredientUtils";
import { parseRecipeMateriel } from "./recipe-materiel";

// =============================================================================
// TYPE DE RECETTE - Labels et Icônes (Sprite SVG)
// =============================================================================

/**
 * Mapping des catégories vers les IDs d'icônes dans le sprite SVG
 */
const CATEGORY_ICON_MAP: Record<string, string> = {
  "Bouchées salées": "sandwich",
  Boisson: "cup-soda",
  Cake: "cake-slice",
  "Crèmes dessert": "fast-food-pudding",
  Friture: "fryer",
  Gateau: "cake-slice",
  Pain: "bread",
  "Plat au Four": "oven",
  "Plat en Sauce": "pot",
  Salade: "lettuce",
  Sauce: "sauce",
  Snacking: "hamburger",
  Soupe: "soup",
  "Tarte (salée)": "pizza",
  "Tarte (sucrée)": "pie",
  Tartinade: "tartinade",
};

/**
 * Mapping des types vers les IDs d'icônes (fallback)
 */
const TYPE_ICON_MAP: Record<string, string> = {
  entree: "salad",
  plat: "dish",
  dessert: "fast-food-pudding",
};

/**
 * Type pour le display d'un type/catégorie de recette
 */
export interface TypeDisplay {
  label: string;
  iconId: string; // ID de l'icône dans le sprite SVG
}

/**
 * Retourne le label et l'ID de l'icône pour une recette
 * Priorité : catégorie > type (fallback)
 *
 * @param typeR - Type de recette ("entree", "plat", "dessert")
 * @param category - Catégorie de recette (optionnel)
 *
 * @example
 * getTypeDisplay("plat", "Salad")           // → { label: "Salad", iconId: "lettuce" }
 * getTypeDisplay("plat", undefined)          // → { label: "Plat", iconId: "no-cat" }
 * getTypeDisplay("entree", "Bouchées salées") // → { label: "Bouchées salées", iconId: "bouchees_salees" }
 * getTypeDisplay("plat", "Snacking")         // → { label: "Snacking", iconId: "hamburger" }
 */
export function getTypeDisplay(
  typeR: string | null,
  category?: string | string[],
): TypeDisplay {
  // Si une catégorie est fournie, l'utiliser en priorité
  const categoryToUse = Array.isArray(category) ? category[0] : category;

  if (categoryToUse && CATEGORY_ICON_MAP[categoryToUse]) {
    return {
      label: categoryToUse,
      iconId: CATEGORY_ICON_MAP[categoryToUse],
    };
  }

  // Sinon, utiliser le type comme fallback (typeR nullable côté PB → "autre")
  const label = getTypeLabel(typeR ?? "autre");
  const iconId = (typeR && TYPE_ICON_MAP[typeR]) || "no-cat";

  return { label, iconId };
}

/**
 * Retourne le label localisé pour un type de recette
 *
 * @example
 * getTypeLabel("entree")  // → "Entrée"
 * getTypeLabel("plat")    // → "Plat"
 * getTypeLabel("dessert") // → "Dessert"
 */
export function getTypeLabel(type: string): string {
  switch (type) {
    case "entree":
      return "Entrée";
    case "plat":
      return "Plat";
    case "dessert":
      return "Dessert";
    case "autre":
      return "Autre";
    default:
      return type;
  }
}

/**
 * Retourne les classes de fond/bordure d'un badge selon le type de recette.
 *
 * @example
 * getRecipeTypeColor("entree") // → "bg-lime-100 border-lime-200"
 * getRecipeTypeColor("plat")   // → "bg-orange-100 border-orange-200"
 */
export function getRecipeTypeColor(typeR: string): string {
  switch (typeR) {
    case "entree":
      return "bg-lime-100 border-lime-200";
    case "plat":
      return "bg-orange-100 border-orange-200";
    case "dessert":
      return "bg-pink-100 border-pink-200";
    case "autre":
      return "bg-purple-100 border-purple-200";
    default:
      return "bg-base-200";
  }
}

// =============================================================================
// ASTUCES - Parsing depuis DB
// =============================================================================

/**
 * Type pour une astuce
 */
export interface Astuce {
  astuce: string;
}

/**
 * Parse des astuces depuis la DB (objets natifs PB ou legacy string[])
 * Accepte Astuce[] (natif PB), string[] (legacy), null/undefined
 */
export function parseAstuces(
  astuces: Astuce[] | string[] | null | undefined,
): Astuce[] {
  if (!astuces || !Array.isArray(astuces)) {
    return [];
  }

  return astuces
    .map((item) => {
      if (
        item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        typeof item.astuce === "string"
      ) {
        return item;
      }

      if (typeof item === "string") {
        // Legacy Appwrite double-encodé par item : "[{\"astuce\":\"…\"}]"
        if (item.trimStart().startsWith("{")) {
          try {
            const parsed = JSON.parse(item);
            if (
              parsed &&
              typeof parsed === "object" &&
              typeof parsed.astuce === "string"
            ) {
              return { astuce: parsed.astuce };
            }
          } catch {
            // JSON invalide → fallback texte brut
          }
        }
        return { astuce: item };
      }

      return null;
    })
    .filter((item): item is Astuce => item !== null);
}

/**
 * Parse un ingrédient depuis le JSON Hugo
 *
 * Format : {ref, name, originalQuantity, originalUnit, ...}
 *
 * @param ingredientData - Données depuis recipe.json
 * @returns RecipeIngredient parsé
 */
export function parseRecipeIngredient(ingredientData: any): RecipeIngredient {
  if (
    !ingredientData ||
    typeof ingredientData !== "object" ||
    Array.isArray(ingredientData)
  ) {
    throw new Error(
      `Format d'ingrédient invalide: ${JSON.stringify(ingredientData)}`,
    );
  }

  return {
    ref: ingredientData.ref || ingredientData.uuid || "",
    name: ingredientData.name || "",
    originalQuantity: ingredientData.originalQuantity || 0,
    originalUnit: ingredientData.originalUnit || "",
    normalizedQuantity: ingredientData.normalizedQuantity || 0,
    normalizedUnit: ingredientData.normalizedUnit || "",
    comment: ingredientData.comment || "",
    allergens: Array.isArray(ingredientData.allergens)
      ? ingredientData.allergens
      : [],
    type: ingredientData.type || "",
    pF: ingredientData.pF ?? false,
    pS: ingredientData.pS ?? false,
  };
}

/**
 * Parse les données complètes d'une recette depuis le JSON Hugo
 *
 * @param rawData - Données brutes depuis recipe.json
 * @returns RecipeForDisplay parsé
 */
export function parseRecipeData(rawData: any): RecipeForDisplay {
  if (!rawData || typeof rawData !== "object") {
    throw new Error("Données de recette invalides");
  }

  // Parser les ingrédients
  const ingredients: RecipeIngredient[] = [];
  if (Array.isArray(rawData.ingredients)) {
    rawData.ingredients.forEach((ingData: any) => {
      try {
        ingredients.push(parseRecipeIngredient(ingData));
      } catch (err) {
        console.warn("[parseRecipeData] Ingrédient invalide ignoré:", err);
      }
    });
  }

  return {
    ...rawData,
    // Mapper 'id' depuis Hugo vers 'id' pour notre format interne
    id: rawData.id || rawData.id || "",
    // Mapper 'createdAt'/'updatedAt' depuis Hugo vers 'created'/'updated' pour notre format interne
    created: rawData.created || rawData.createdAt || "",
    updated: rawData.updated || rawData.updatedAt || "",
    ingredients,
  };
}

/**
 * Parse une entrée d'index depuis le data.json
 *
 * @param rawData - Données brutes depuis data.json
 * @returns RecipeIndexEntry nettoyé et parsé
 */
export function parseRecipeIndexEntry(rawData: any): RecipeIndexEntry {
  if (!rawData || typeof rawData !== "object") {
    throw new Error("Données d'index de recette invalides");
  }

  // Nettoyer et convertir les ingrédients en tableau de noms seulement
  const ingredients: string[] = [];
  if (Array.isArray(rawData.ingredients)) {
    rawData.ingredients.forEach((ing: any) => {
      if (typeof ing === "string") {
        ingredients.push(ing);
      } else if (ing && typeof ing.name === "string") {
        ingredients.push(ing.name);
      }
    });
  }

  return {
    title: rawData.title || "",
    typeR: rawData.typeR || "",
    categories: Array.isArray(rawData.categories) ? rawData.categories : [],
    regime: rawData.regime || null,
    draft: rawData.draft ?? false,
    materiel: parseRecipeMateriel(rawData.materiel),
    region: rawData.region || "",
    serveHot: rawData.serveHot ?? false,
    cuisson: rawData.cuisson ?? false,
    check: rawData.check ?? false,
    saison: Array.isArray(rawData.saison) ? rawData.saison : [],
    permissionWrite: Array.isArray(rawData.permissionWrite)
      ? rawData.permissionWrite
      : [],
    plate: rawData.plate ?? 100,
    ingredients,
    auteur: rawData.auteur || "",
    createdBy: rawData.createdBy || "",
    // Mapper 'id' depuis Hugo vers 'id' pour notre format interne
    id: rawData.id || rawData.id || "",
    created: rawData.created || rawData.createdAt || "",
    updated: rawData.updated || rawData.updatedAt || "",
  };
}

/**
 * Convertit une recette DB (Recettes) en entrée d'index (RecipeIndexEntry)
 *
 * @param recipe - Recette brute depuis PocketBase
 * @returns RecipeIndexEntry pour l'index
 */
export function parseRecipeToIndexEntry(recipe: any): RecipeIndexEntry {
  // Extraire les noms d'ingrédients
  let ingredientNames: string[] = [];
  if (recipe.ingredients) {
    const ingredients = parseIngredients(recipe.ingredients);
    ingredientNames = ingredients.map((ing) => ing.name);
  }

  return {
    title: recipe.title,
    typeR: recipe.typeR,
    categories: recipe.categories,
    regime: recipe.regime,
    draft: recipe.draft || false,
    saison: recipe.saison,

    // Champs de filtrage rapide
    ingredients: ingredientNames,
    materiel: parseRecipeMateriel(recipe.materiel),
    region: recipe.region || null,
    serveHot: recipe.serveHot,
    cuisson: recipe.cuisson,
    check: recipe.check,
    auteur: recipe.auteur || recipe.createdBy,

    // Champs de permission
    permissionWrite: recipe.permissionWrite,

    // Champs de gestion
    id: recipe.id,
    created: recipe.created,
    updated: recipe.updated,
    createdBy: recipe.createdBy,
    plate: recipe.plate,

    // Champs de versionnage
    rootRecipeId: recipe.rootRecipeId || null,
    versionLabel: recipe.versionLabel || null,
    forkReason: recipe.forkReason || null,
    forkSubReasons: recipe.forkSubReasons || null,
    eventIds: recipe.eventIds || null,
  };
}

// =============================================================================
// LISTE PUBLIQUE - Visibilité des brouillons
// =============================================================================

/**
 * Visibilité d'une entrée pour le spectateur : un visiteur non authentifié ne
 * voit pas les brouillons. Le marqueur porteur est le booléen `draft` (le
 * select `status` porte une autre sémantique — défaut création "private",
 * soft-delete "deleted" — les deux marqueurs coexistent). Source unique du
 * prédicat : consommé par le filtre de liste, les groupes de variantes du
 * store et le résumé des variantes des cartes. Filtre UX uniquement : l'accès
 * direct par URL d'un brouillon reste possible.
 */
export function isVisibleToViewer(
  recipe: Pick<RecipeIndexEntry, "draft">,
  isAuthenticated: boolean,
): boolean {
  return isAuthenticated || recipe.draft !== true;
}

/**
 * Visibilité de la liste des recettes : déclinaison collection du prédicat
 * `isVisibleToViewer`.
 *
 * @param recipes - Entrées d'index (`draft` normalisé booléen par les parsers)
 * @param isAuthenticated - Session authentifiée ?
 * @returns La liste inchangée si authentifié, sinon sans les brouillons
 */
export function filterRecipesForViewer(
  recipes: RecipeIndexEntry[],
  isAuthenticated: boolean,
): RecipeIndexEntry[] {
  if (isAuthenticated) return recipes;
  return recipes.filter((recipe) => isVisibleToViewer(recipe, isAuthenticated));
}
