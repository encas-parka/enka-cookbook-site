/**
 * Cache public du catalogue matériel — accès PocketBase + Dexie.
 *
 * La collection `materiel_catalog` est hors du moteur de sync (ADR 0022,
 * patron `ingredient_prices`) : lecture publique, écriture superuser/seed
 * uniquement, aucune inscription au registre. Ce service possède le seul
 * chemin d'écriture de la table locale `materielCatalog` (schéma v14
 * d'`aw-db`, clé métier `slug`), jamais purgée aux transitions d'identité.
 *
 * Invariants :
 *  - cache-first : `readCachedMaterielCatalog` ne touche jamais le réseau ;
 *  - fetch borné à l'appelant : `fetchAndCacheMaterielCatalog` ne se lance
 *    que depuis un handler (`onMount`, geste) — jamais depuis un `$effect`
 *    lecteur (invariant offline-first du projet) ;
 *  - échec de fetch = cache intact, jamais de valeur fabriquée ;
 *  - projection stricte des champs au fetch comme au mapping.
 *
 * La source versionnée `MATERIEL_CATALOG` reste le repli hors ligne et la
 * graine du seed ; le cache vérifie et rafraîchit le miroir serveur.
 */

import { db, pb } from "$lib/db-sync/pb-sync";
import type { CatalogItem } from "$lib/constants/materiel-catalog";
import type { CachedMaterielCatalog } from "$lib/types/materiel-catalog-cache";

export type { CachedMaterielCatalog } from "$lib/types/materiel-catalog-cache";
import type { MaterielCatalogResponse } from "$lib/types/pb-generated";

const CATALOG_COLLECTION = "materiel_catalog";

/** Projection serveur du catalogue — aucun champ inutile. */
const CATALOG_FIELDS = "id,slug,name,type,aliases,ref,updated";

function normalizeAliases(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

type CatalogResponseRow = MaterielCatalogResponse & { updated?: string };

/** Projection explicite : seuls les champs du cache quittent le transport. */
function toCached(row: CatalogResponseRow): CachedMaterielCatalog {
  return {
    slug: row.slug,
    id: row.id,
    name: row.name,
    type: row.type,
    aliases: normalizeAliases(row.aliases),
    ref: typeof row.ref === "string" ? row.ref : "",
    updated: row.updated ?? "",
  };
}

/** Résout les `ref` (ids PB) en slugs : le graphe catalogue parle en slugs. */
export function cachedRowsToCatalog(
  rows: readonly CachedMaterielCatalog[],
): CatalogItem[] {
  const slugById = new Map(rows.map((row) => [row.id, row.slug]));
  return rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    type: row.type,
    ref: row.ref ? (slugById.get(row.ref) ?? null) : null,
    ...(row.aliases.length > 0 ? { aliases: row.aliases } : {}),
  }));
}

/**
 * Lit le cache local (catalogue complet), sans réseau. Cache vide = `[]` :
 * l'appelant retombe sur la source versionnée, jamais sur du vide inventé.
 */
export async function readCachedMaterielCatalog(): Promise<CatalogItem[]> {
  const rows = await db.materielCatalog.toArray();
  return cachedRowsToCatalog(rows);
}

/**
 * Récupère le catalogue complet et met le cache à jour (upsert + purge des
 * slugs absents de la réponse — miroir complet, pas un sous-ensemble).
 * Échec du fetch : cache intact, retourne le cache courant.
 * À appeler depuis un handler uniquement.
 */
export async function fetchAndCacheMaterielCatalog(): Promise<CatalogItem[]> {
  let rows: CatalogResponseRow[];
  try {
    rows = await pb
      .collection(CATALOG_COLLECTION)
      .getFullList<CatalogResponseRow>({ fields: CATALOG_FIELDS });
  } catch {
    return readCachedMaterielCatalog();
  }

  const cached = rows.map(toCached);
  const fetchedSlugs = new Set(cached.map((row) => row.slug));
  await db.transaction("rw", [db.materielCatalog], async () => {
    const local = await db.materielCatalog.toArray();
    const stale = local
      .filter((row) => !fetchedSlugs.has(row.slug))
      .map((row) => row.slug);
    if (stale.length > 0) await db.materielCatalog.bulkDelete(stale);
    if (cached.length > 0) await db.materielCatalog.bulkPut(cached);
  });

  return cachedRowsToCatalog(cached);
}

/** Vide la table du cache. Réservé aux tests et aux réinitialisations. */
export async function clearMaterielCatalogCache(): Promise<void> {
  await db.materielCatalog.clear();
}
