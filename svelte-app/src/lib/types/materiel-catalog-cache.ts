import type { CatalogType } from "$lib/constants/materiel-catalog";

/**
 * Ligne du cache public du catalogue matériel (table Dexie
 * `materielCatalog`, schéma v14 d'`aw-db`) — projection brute de la
 * collection `materiel_catalog`, clé métier `slug`. `ref` y reste un id
 * PocketBase, résolu en slug par `pb-materiel-catalog` à la lecture.
 */
export interface CachedMaterielCatalog {
  slug: string;
  id: string;
  name: string;
  type: CatalogType;
  aliases: string[];
  /** Id PocketBase du main ("" = main/standalone). */
  ref: string;
  updated: string;
}
