/**
 * Matériel nécessaire d'une recette — lecture, affichage et rattachement.
 *
 * Forme stockée unique : `{ ref, name }[]` (`RecipeMaterielRef`). `ref` est un
 * slug du catalogue (`MATERIEL_CATALOG`) ou d'un besoin générique
 * (`MATERIEL_GENERIC_NEEDS`) ; `""` pour une saisie libre hors catalogue.
 *
 * À l'affichage, un `ref` qui résout affiche le NOM COURANT de la source (un
 * renommage du catalogue se propage), sinon l'instantané `name`. Toutes les
 * surfaces de lecture passent par ce module, ainsi que la couverture d'un
 * besoin (`recipeMaterielCoversTarget`) et la fusion d'une sélection
 * (`mergeRecipeMaterielSelection`).
 *
 * Le rattachement d'une saisie libre est EXACT (nom normalisé ou alias, aucun
 * flou) et vit dans `materiel-catalog-graph.resolveMaterielByNameExact`.
 */
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
import {
  buildCatalogIndex,
  buildGenericNeedIndex,
  catalogSlugsCompatible,
  genericNeedCoversCatalogSlug,
  normalizeMaterielName,
  resolveMaterielByNameExact,
} from "$lib/utils/materiel-catalog-graph";
import type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";

export type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";

const CATALOG_BY_SLUG = new Map(
  MATERIEL_CATALOG.map((item) => [item.slug, item]),
);
const GENERIC_BY_SLUG = new Map(
  MATERIEL_GENERIC_NEEDS.map((item) => [item.slug, item]),
);

const CATALOG_INDEX = buildCatalogIndex(MATERIEL_CATALOG);
const GENERIC_INDEX = buildGenericNeedIndex(
  MATERIEL_GENERIC_NEEDS,
  CATALOG_INDEX,
);

/**
 * Normalise la valeur JSON `recipes.materiel` en `{ ref, name }[]` : les
 * entrées non conformes sont écartées, sans compatibilité `string[]`.
 */
export function parseRecipeMateriel(value: unknown): RecipeMaterielRef[] {
  if (!Array.isArray(value)) return [];
  const items: RecipeMaterielRef[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const ref = typeof record.ref === "string" ? record.ref.trim() : "";
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!ref && !name) continue;
    items.push({ ref, name });
  }
  return items;
}

/** Nom d'affichage : nom courant du catalogue/générique si `ref` résout, sinon `name`. */
export function recipeMaterielDisplayName(item: RecipeMaterielRef): string {
  const ref = item.ref.trim();
  if (ref) {
    const catalogEntry = CATALOG_BY_SLUG.get(ref);
    if (catalogEntry) return catalogEntry.name;
    const genericNeed = GENERIC_BY_SLUG.get(ref);
    if (genericNeed) return genericNeed.name;
  }
  return item.name;
}

/** Clé d'identité d'un matériel recette : slug si rattaché, nom normalisé sinon. */
export function recipeMaterielIdentityKey(item: RecipeMaterielRef): string {
  const ref = item.ref.trim();
  if (ref) return `ref:${ref}`;
  return `name:${normalizeMaterielName(item.name)}`;
}

export interface RecipeMaterielDisplayItem {
  /** Clé stable de liste (identité + occurrence si doublon). */
  key: string;
  ref: string;
  name: string;
}

/**
 * Items prêts à afficher, partagés par toutes les surfaces de lecture : la
 * valeur brute est normalisée par `parseRecipeMateriel`, le nom courant est
 * résolu et la clé de liste reste stable (les doublons sont suffixés).
 */
export function recipeMaterielDisplayItems(
  rawItems: unknown,
): RecipeMaterielDisplayItem[] {
  const items = parseRecipeMateriel(rawItems);
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const base = recipeMaterielIdentityKey(item);
    const occurrence = occurrences.get(base) ?? 0;
    occurrences.set(base, occurrence + 1);
    return {
      key: occurrence === 0 ? base : `${base}#${occurrence}`,
      ref: item.ref,
      name: recipeMaterielDisplayName(item),
    };
  });
}

/**
 * Construit le matériel recette d'une saisie libre : rattachement exact par
 * nom normalisé ou alias (catalogue puis génériques), sinon `ref: ""`.
 * Retourne `null` pour une saisie vide.
 */
export function recipeMaterielFromInput(
  rawName: string,
): RecipeMaterielRef | null {
  const name = rawName.trim();
  if (!name) return null;
  const match = resolveMaterielByNameExact(
    name,
    MATERIEL_CATALOG,
    MATERIEL_GENERIC_NEEDS,
  );
  if (match) return { ref: match.slug, name: match.name };
  return { ref: "", name };
}

/** Matériel recette d'une entrée catalogue ou besoin générique sélectionné. */
export function recipeMaterielFromEntry(entry: {
  slug: string;
  name: string;
}): RecipeMaterielRef {
  return { ref: entry.slug, name: entry.name };
}

/**
 * Slug catalogue/générique d'un item sélectionné : `ref` s'il est posé, sinon
 * résolution EXACTE de la saisie libre par nom normalisé ou alias (même règle
 * que `recipeMaterielFromInput`). `null` pour une saisie libre hors catalogue.
 */
function selectedMaterielSlug(item: RecipeMaterielRef): string | null {
  const ref = item.ref.trim();
  if (ref) return ref;
  const match = resolveMaterielByNameExact(
    item.name,
    MATERIEL_CATALOG,
    MATERIEL_GENERIC_NEEDS,
  );
  return match?.slug ?? null;
}

/**
 * Le matériel sélectionné couvre-t-il le besoin `targetSlug` (slug d'un main
 * ou d'un besoin générique) ? Couverture par le graphe : slug égal, main ↔
 * variante (`catalogSlugsCompatible`), générique ↔ famille couverte dans les
 * deux sens ; une saisie libre est d'abord résolue par nom ou alias exact.
 */
export function recipeMaterielCoversTarget(
  selected: unknown,
  targetSlug: string,
): boolean {
  const target = targetSlug.trim();
  if (!target) return false;
  for (const item of parseRecipeMateriel(selected)) {
    const slug = selectedMaterielSlug(item);
    if (!slug) continue;
    if (slug === target) return true;
    if (catalogSlugsCompatible(target, slug, CATALOG_INDEX)) return true;
    if (genericNeedCoversCatalogSlug(target, slug, GENERIC_INDEX)) return true;
    if (genericNeedCoversCatalogSlug(slug, target, GENERIC_INDEX)) return true;
  }
  return false;
}

/**
 * Fusionne une sélection dans le matériel stocké, sans doublon ni écrasement
 * de l'existant (identité `ref:<slug>` ou `name:<normalisé>`).
 */
export function mergeRecipeMaterielSelection(
  current: unknown,
  additions: readonly RecipeMaterielRef[],
): RecipeMaterielRef[] {
  const existing = parseRecipeMateriel(current);
  const keys = new Set(existing.map(recipeMaterielIdentityKey));
  const merged = [...existing];
  for (const addition of additions) {
    const item: RecipeMaterielRef = {
      ref: addition.ref.trim(),
      name: addition.name.trim(),
    };
    if (!item.ref && !item.name) continue;
    const key = recipeMaterielIdentityKey(item);
    if (keys.has(key)) continue;
    keys.add(key);
    merged.push(item);
  }
  return merged;
}
