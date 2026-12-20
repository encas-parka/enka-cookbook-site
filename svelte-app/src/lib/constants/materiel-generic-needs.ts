/**
 * Besoins génériques du catalogue matériel — « Four », « Friteuse ».
 *
 * Source TypeScript compagnon de `MATERIEL_CATALOG` : ce ne sont pas des
 * entrées de collection (`materiel_catalog`), elles ne sont ni seedées ni
 * mises en cache Dexie. `couvre` liste les slugs des familles couvertes
 * (mains, ou variantes résolues vers leur main par le graphe) et reste
 * séparé de `ref` (main → variante, profondeur 1, ADR 0022) : un besoin
 * générique est déclarable dans les contextes besoin (recette, événement),
 * jamais proposé pour l'inventaire d'équipe. En données il porte
 * `type: "other"`.
 */
import type { CatalogType } from "./materiel-catalog";

export interface MaterielGenericNeed {
  slug: string;
  name: string;
  type: CatalogType;
  /** Slugs des familles couvertes ; leurs variantes sont couvertes via leur main. */
  couvre: string[];
  /** Ponts de recherche du besoin ; absent = aucun alias. */
  aliases?: string[];
}

export const MATERIEL_GENERIC_NEEDS: MaterielGenericNeed[] = [
  {
    slug: "four",
    name: "Four",
    type: "other",
    couvre: [
      "four-domestique",
      "four-domestique-gaz",
      "four-gastro-220v",
      "four-gastro-triphase",
    ],
  },
  {
    slug: "friteuse",
    name: "Friteuse",
    type: "other",
    couvre: ["friteuse-gaz", "friteuse-220v", "friteuse-triphase"],
  },
];
