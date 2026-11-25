/**
 * Cache public des estimations nutrition et prix — accès PocketBase + Dexie.
 *
 * Les collections `ingredient_nutrition` et `ingredient_prices` sont hors du
 * moteur de sync (ADR 0020) : lecture publique, à la demande, sans participant
 * au registre. Ce service possède le seul chemin d'écriture des deux tables
 * locales `ingredientNutrition` / `ingredientPrices` (schéma v13 d'`aw-db`),
 * clés métier `ref` et `[ref+quality]`.
 *
 * Trois invariants :
 *  - cache-first : la lecture Dexie ne touche jamais le réseau ;
 *  - réconciliation bornée : seules les refs demandées sont concernées, et une
 *    ligne locale n'est supprimée que si SON fetch a réussi (une moitié en
 *    échec ne détruit rien) ;
 *  - projection stricte : les champs sont énumérés au fetch ET au mapping, si
 *    bien qu'un champ supplémentaire renvoyé par le transport (compteurs
 *    `sampleCount` / `productCount` / `storeCount`) n'atteint jamais Dexie.
 */

import { db, pb } from "$lib/db-sync/pb-sync";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
  NutritionValues,
} from "$lib/types/ingredient-estimates";
import type {
  IngredientNutritionResponse,
  IngredientPricesResponse,
} from "$lib/types/pb-generated";

// ===========================================================================
//  CONTRAT
// ===========================================================================

export interface CachedEstimates {
  nutrition: CachedIngredientNutrition[];
  prices: CachedIngredientPrice[];
}

/** Une moitié à `null` signifie que son fetch a échoué (cache intact). */
export interface EstimatesFetchResult {
  nutrition: CachedIngredientNutrition[] | null;
  prices: CachedIngredientPrice[] | null;
}

// ===========================================================================
//  COLLECTIONS ET CHAMPS
// ===========================================================================

const NUTRITION_COLLECTION = "ingredient_nutrition";
const PRICES_COLLECTION = "ingredient_prices";

/** Projection serveur de la nutrition — aucun compteur, aucun champ inutile. */
const NUTRITION_FIELDS = "id,ref,values,source,confidence,updated";

/** Projection serveur des prix — aucun compteur d'échantillon/produit/magasin. */
const PRICE_FIELDS =
  "id,ref,country,currency,quality,pricePer,median,p10,p90,confidence,snapshotDate,updated";

// ===========================================================================
//  HELPERS
// ===========================================================================

/**
 * Refs demandées : dédoublonnées, vides retirées, ordre d'entrée conservé.
 * Cet ordre est aussi l'ordre des résultats (lecture et fetch).
 */
function sanitizeRefs(refs: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of refs) {
    if (typeof candidate !== "string") continue;
    const ref = candidate.trim();
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    out.push(ref);
  }
  return out;
}

/**
 * Filtre OR paramétré. `ref ?= {:x}` est cassé côté PocketBase : on construit
 * explicitement `ref = {:r0} || ref = {:r1} || …`.
 */
function refOrFilter(refs: readonly string[]): {
  filter: string;
  params: Record<string, string>;
} {
  const params: Record<string, string> = {};
  const clauses = refs.map((ref, index) => {
    const key = `r${index}`;
    params[key] = ref;
    return `ref = {:${key}}`;
  });
  return { filter: clauses.join(" || "), params };
}

function refRank(refs: readonly string[]): (ref: string) => number {
  const rank = new Map(refs.map((ref, index) => [ref, index]));
  const fallback = refs.length;
  return (ref) => rank.get(ref) ?? fallback;
}

/** Projection explicite : seuls les champs du cache quittent le transport. */
function toCachedNutrition(
  row: IngredientNutritionResponse<NutritionValues>,
): CachedIngredientNutrition {
  return {
    id: row.id,
    ref: row.ref,
    values: row.values,
    source: row.source,
    confidence: row.confidence,
    updated: row.updated,
  };
}

function toCachedPrice(row: IngredientPricesResponse): CachedIngredientPrice {
  return {
    id: row.id,
    ref: row.ref,
    country: row.country,
    currency: row.currency,
    quality: row.quality,
    pricePer: row.pricePer,
    median: row.median,
    p10: row.p10,
    p90: row.p90,
    confidence: row.confidence,
    snapshotDate: row.snapshotDate,
    updated: row.updated,
  };
}

function priceKey(row: { ref: string; quality: string }): string {
  return `${row.ref}\u0000${row.quality}`;
}

// ===========================================================================
//  LECTURE
// ===========================================================================

/**
 * Lit le cache local pour les refs demandées, sans réseau. Les lignes absentes
 * de Dexie restent absentes du résultat : le service ne fabrique jamais de
 * valeur vide.
 */
export async function readCachedEstimates(
  refs: readonly string[],
): Promise<CachedEstimates> {
  const requested = sanitizeRefs(refs);
  if (requested.length === 0) return { nutrition: [], prices: [] };

  const [nutrition, prices] = await Promise.all([
    db.ingredientNutrition.where("ref").anyOf(requested).toArray(),
    db.ingredientPrices.where("ref").anyOf(requested).toArray(),
  ]);

  const rank = refRank(requested);
  nutrition.sort((a, b) => rank(a.ref) - rank(b.ref));
  prices.sort(
    (a, b) => rank(a.ref) - rank(b.ref) || a.quality.localeCompare(b.quality),
  );

  return { nutrition, prices };
}

// ===========================================================================
//  FETCH + UPSERT
// ===========================================================================

async function fetchNutrition(
  requested: readonly string[],
): Promise<CachedIngredientNutrition[]> {
  const { filter, params } = refOrFilter(requested);
  const rows = await pb
    .collection(NUTRITION_COLLECTION)
    .getFullList<IngredientNutritionResponse<NutritionValues>>({
      filter: pb.filter(filter, params),
      fields: NUTRITION_FIELDS,
    });
  const rank = refRank(requested);
  return rows.map(toCachedNutrition).sort((a, b) => rank(a.ref) - rank(b.ref));
}

async function fetchPrices(
  requested: readonly string[],
): Promise<CachedIngredientPrice[]> {
  const { filter, params } = refOrFilter(requested);
  const rows = await pb
    .collection(PRICES_COLLECTION)
    .getFullList<IngredientPricesResponse>({
      filter: pb.filter(filter, params),
      fields: PRICE_FIELDS,
    });
  const rank = refRank(requested);
  return rows
    .map(toCachedPrice)
    .sort(
      (a, b) => rank(a.ref) - rank(b.ref) || a.quality.localeCompare(b.quality),
    );
}

/**
 * Met à jour le cache des deux collections dans une seule transaction.
 *
 * Pour chaque moitié dont le fetch a RÉUSSI : upsert des lignes reçues, puis
 * suppression des lignes locales des refs demandées absentes de la réponse.
 * Une moitié à `null` (fetch en échec) n'écrit ni ne supprime rien : le cache
 * existant reste la seule vérité disponible. Les refs non demandées ne sont
 * jamais lues en écriture ni touchées.
 */
async function persistEstimates(
  requested: readonly string[],
  nutrition: CachedIngredientNutrition[] | null,
  prices: CachedIngredientPrice[] | null,
): Promise<void> {
  if (nutrition === null && prices === null) return;

  await db.transaction(
    "rw",
    [db.ingredientNutrition, db.ingredientPrices],
    async () => {
      if (nutrition !== null) {
        const fetchedRefs = new Set(nutrition.map((row) => row.ref));
        const local = await db.ingredientNutrition
          .where("ref")
          .anyOf(requested)
          .toArray();
        const stale = local
          .filter((row) => !fetchedRefs.has(row.ref))
          .map((row) => row.ref);
        if (stale.length > 0) await db.ingredientNutrition.bulkDelete(stale);
        if (nutrition.length > 0)
          await db.ingredientNutrition.bulkPut(nutrition);
      }

      if (prices !== null) {
        const fetchedKeys = new Set(prices.map(priceKey));
        const local = await db.ingredientPrices
          .where("ref")
          .anyOf(requested)
          .toArray();
        const stale = local
          .filter((row) => !fetchedKeys.has(priceKey(row)))
          .map((row): [string, string] => [row.ref, row.quality]);
        if (stale.length > 0) await db.ingredientPrices.bulkDelete(stale);
        if (prices.length > 0) await db.ingredientPrices.bulkPut(prices);
      }
    },
  );
}

/**
 * Récupère les deux collections pour les refs demandées, met le cache à jour
 * et renvoie ce qui a été reçu. Les deux fetchs partent en parallèle et sont
 * isolés : l'échec de l'un n'empêche ni l'upsert ni le retour de l'autre.
 */
export async function fetchAndCacheEstimates(
  refs: readonly string[],
): Promise<EstimatesFetchResult> {
  const requested = sanitizeRefs(refs);
  if (requested.length === 0) return { nutrition: [], prices: [] };

  const [nutritionOutcome, pricesOutcome] = await Promise.allSettled([
    fetchNutrition(requested),
    fetchPrices(requested),
  ]);

  const nutrition =
    nutritionOutcome.status === "fulfilled" ? nutritionOutcome.value : null;
  const prices =
    pricesOutcome.status === "fulfilled" ? pricesOutcome.value : null;

  await persistEstimates(requested, nutrition, prices);

  return { nutrition, prices };
}

// ===========================================================================
//  NETTOYAGE (tests)
// ===========================================================================

/** Vide les deux tables du cache. Réservé aux tests et aux réinitialisations. */
export async function clearEstimatesCache(): Promise<void> {
  await db.transaction(
    "rw",
    [db.ingredientNutrition, db.ingredientPrices],
    async () => {
      await db.ingredientNutrition.clear();
      await db.ingredientPrices.clear();
    },
  );
}
