/**
 * Estimations nutrition et coût d'une recette — store page-local.
 *
 * Orchestration cache-first du cache public d'estimations
 * (`pb-ingredient-estimates`) et du calcul pur (`recipe-estimates`) :
 * la fiche publie immédiatement ce que Dexie connaît, puis rafraîchit en
 * arrière-plan si le réseau est disponible. Le cache reste la source unique
 * après le rafraîchissement : on relit Dexie au lieu de consommer la réponse
 * du transport.
 *
 * Ce n'est PAS un store de sync : aucune `createSyncCollection`, aucun
 * participant au registre, aucun `purgeLocal`, aucun SSE. Les deux tables sont
 * un cache public qui survit aux transitions d'identité.
 *
 * Trois invariants :
 *  - `load` est appelé par une page, dans `loadRecipe` / `refreshRecipe`
 *    (handler) — jamais depuis un `$effect` qui lit les ingrédients, piège
 *    documenté du projet. Le store ne contient donc aucun `$effect` et
 *    n'importe pas `globalState` ;
 *  - concurrence : un jeton de chargement invalide les réponses tardives ; une
 *    réponse périmée ne publie rien, pas même son erreur ;
 *  - erreurs : un échec de fetch ne pose une erreur que si la moitié concernée
 *    n'a AUCUNE ligne en cache. Un rafraîchissement raté avec cache garde les
 *    données et ne masque rien ; un fetch réussi sans ligne n'est pas une
 *    erreur (la recette n'a simplement pas de donnée).
 *
 * Le store ne formate rien : ni `Intl`, ni chaîne d'UI. Il expose des nombres
 * et des états ; le libellé appartient aux composants.
 */

import type { RecipeIngredient } from "$lib/types/recipes.types";
import type {
  CostTotals,
  CostTotalsByQuality,
  NutritionEstimate,
  PriceEstimate,
  PriceQuality,
  PriceQualityEstimate,
} from "$lib/types/ingredient-estimates";
import {
  fetchAndCacheEstimates,
  readCachedEstimates,
  type CachedEstimates,
} from "$lib/services/pb-ingredient-estimates";
import {
  computeNutritionEstimate,
  computePriceEstimate,
  totalForServings,
} from "./recipe-estimates";

// =============================================================================
// GARDES
// =============================================================================

/** Refs à demander : `ref` non vide, dédoublonnées, ordre d'entrée conservé. */
function collectRefs(ingredients: readonly RecipeIngredient[]): string[] {
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const ingredient of ingredients) {
    const raw = ingredient?.ref;
    const ref = typeof raw === "string" ? raw.trim() : "";
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

/** Navigateur explicitement hors ligne ; absence d'API = réseau supposé là. */
function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Médiane et bornes d'une qualité, scalées du `plate` aux couverts courants. */
function totalsForQuality(
  quality: PriceQualityEstimate,
  plate: number,
  servings: number,
): CostTotals {
  return {
    median: totalForServings(quality.medianTotal, plate, servings),
    p10: totalForServings(quality.p10Total, plate, servings),
    p90: totalForServings(quality.p90Total, plate, servings),
  };
}

// =============================================================================
// STORE
// =============================================================================

export class RecipeEstimatesStore {
  nutrition = $state<NutritionEstimate | null>(null);
  price = $state<PriceEstimate | null>(null);
  activeQuality = $state<PriceQuality>("conventional");
  loading = $state(true);
  refreshing = $state(false);
  nutritionError = $state(false);
  priceError = $state(false);
  /** Couverts de la recette (diviseur des agrégats), `plate > 0` sinon 1. */
  plate = $state(1);

  hasAny = $derived<boolean>(this.nutrition !== null || this.price !== null);

  /**
   * La section et le bandeau restent montés tant qu'il y a des données, un
   * chargement, ou une erreur à dire (message discret hors ligne).
   */
  visible = $derived<boolean>(
    this.hasAny || this.loading || this.nutritionError || this.priceError,
  );

  /** Volet prix de la qualité active, `null` sans estimation de prix. */
  activePrice = $derived<PriceQualityEstimate | null>(
    this.price ? this.price.byQuality[this.activeQuality] : null,
  );

  /** Jeton de chargement : seule la dernière passe peut publier. */
  #loadToken = 0;

  /**
   * Charge les estimations d'une recette (cache-first, puis rafraîchissement).
   *
   * Appelé par la page dans `loadRecipe` / `refreshRecipe`, jamais depuis un
   * `$effect`. Une réponse arrivée après un `load` plus récent est ignorée.
   */
  async load(ingredients: RecipeIngredient[], plate: number): Promise<void> {
    const token = ++this.#loadToken;
    const covers = plate > 0 ? plate : 1;
    this.plate = covers;
    this.nutritionError = false;
    this.priceError = false;
    this.refreshing = false;

    const refs = collectRefs(ingredients);

    // Recette sans ingrédients joignables : rien à estimer, rien à signaler.
    if (refs.length === 0) {
      this.nutrition = null;
      this.price = null;
      this.loading = false;
      return;
    }

    const cached = await this.#readCache(refs);
    if (token !== this.#loadToken) return;

    const hasCache = cached.nutrition.length > 0 || cached.prices.length > 0;
    if (hasCache) {
      this.#publish(ingredients, covers, cached);
      this.loading = false;
    } else {
      // Aucune ligne locale : rien de crédible à afficher, squelettes.
      this.nutrition = null;
      this.price = null;
      this.loading = true;
    }

    if (isOffline()) {
      this.loading = false;
      this.nutritionError = cached.nutrition.length === 0;
      this.priceError = cached.prices.length === 0;
      return;
    }

    this.refreshing = true;
    try {
      const result = await fetchAndCacheEstimates(refs);
      if (token !== this.#loadToken) return;

      // Le cache est la source unique : on relit Dexie après l'upsert.
      const fresh = await this.#readCache(refs);
      if (token !== this.#loadToken) return;

      this.#publish(ingredients, covers, fresh);
      this.nutritionError =
        result.nutrition === null && fresh.nutrition.length === 0;
      this.priceError = result.prices === null && fresh.prices.length === 0;
    } catch {
      // Service en échec total (Dexie, transaction) : le cache déjà lu reste
      // la seule vérité disponible.
      if (token !== this.#loadToken) return;
      this.nutritionError = cached.nutrition.length === 0;
      this.priceError = cached.prices.length === 0;
    } finally {
      if (token === this.#loadToken) {
        this.refreshing = false;
        this.loading = false;
      }
    }
  }

  /**
   * Coûts par qualité pour `servings` couverts, `null` sans estimation de prix.
   *
   * Le coût par couvert est invariant (il vit dans `byQuality`) : le scaling
   * `servings / plate` ne s'applique qu'aux totaux. Une qualité sans ligne
   * garde toutes ses bornes à `null`.
   */
  totalsFor(servings: number): CostTotalsByQuality | null {
    if (!this.price) return null;
    return {
      conventional: totalsForQuality(
        this.price.byQuality.conventional,
        this.plate,
        servings,
      ),
      organic: totalsForQuality(
        this.price.byQuality.organic,
        this.plate,
        servings,
      ),
    };
  }

  /**
   * Coût de la qualité active pour `servings` couverts — résumé du bandeau.
   * `null` sans prix.
   */
  totalFor(servings: number): CostTotals | null {
    return this.activePrice
      ? totalsForQuality(this.activePrice, this.plate, servings)
      : null;
  }

  /** Lecture Dexie tolérante : une base illisible équivaut à un cache vide. */
  async #readCache(refs: string[]): Promise<CachedEstimates> {
    try {
      return await readCachedEstimates(refs);
    } catch {
      return { nutrition: [], prices: [] };
    }
  }

  /**
   * Calcule et publie les deux moitiés depuis des lignes de cache.
   *
   * Une moitié sans ingrédient inclus vaut `null` (la section la masque). Le
   * prix n'existe que si au moins une qualité a une ligne incluse. La qualité
   * active du bandeau suit les données : bio seulement quand le conventionnel
   * n'a aucune ligne, sinon conventionnel.
   */
  #publish(
    ingredients: RecipeIngredient[],
    plate: number,
    rows: CachedEstimates,
  ): void {
    const nutrition = computeNutritionEstimate(
      ingredients,
      plate,
      rows.nutrition,
    );
    this.nutrition = nutrition.includedCount > 0 ? nutrition : null;

    const price = computePriceEstimate(ingredients, plate, rows.prices);
    const conventional = price.byQuality.conventional;
    const organic = price.byQuality.organic;
    this.price =
      conventional.includedCount > 0 || organic.includedCount > 0
        ? price
        : null;

    if (conventional.includedCount === 0 && organic.includedCount > 0) {
      this.activeQuality = "organic";
    } else if (this.activeQuality !== "conventional") {
      this.activeQuality = "conventional";
    }
  }
}
