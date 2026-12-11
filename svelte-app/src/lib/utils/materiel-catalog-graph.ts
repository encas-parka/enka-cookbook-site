/**
 * Normalisation d'identité et graphe de compatibilité du catalogue matériel
 * (profondeur 1, ADR 0022) — module pur sans dépendance aux stores.
 *
 * `normalizeMaterielName` est l'identité EXACTE d'un nom de matériel
 * (minuscules, accents retirés, espaces collapsés) : jamais le flou de
 * recherche. Elle vit ici pour que `materiel-needs-lines` et
 * `materiel-search` partagent le même graphe sans cycle d'imports —
 * `materiel-needs-lines` la ré-exporte pour ses consommateurs actuels.
 *
 * Compatibilité besoin ↔ stock : égalité normalisée, ou l'un des deux est
 * le main de l'autre (besoin générique servi par une variante, besoin
 * précis servi par un stock générique). Deux variantes sœurs ne sont PAS
 * compatibles (profondeur 1, jamais transitif) ; un alias ne crée jamais
 * de compatibilité (résolution par nom normalisé exact seulement, ou par
 * slug `catalogRef` quand le record le porte) ; le matériel hors catalogue
 * n'est compatible qu'à égalité exacte.
 */

export interface MaterielCatalogEntryLike {
  slug?: string;
  name: string;
  type: string;
  /** Slug du main ; `null`/absent = main ou standalone. */
  ref?: string | null;
  aliases?: readonly string[];
}

/** Normalisation d'identité — jamais utilisée pour la recherche floue. */
export function normalizeMaterielName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export interface CatalogIndex<T extends MaterielCatalogEntryLike> {
  bySlug: Map<string, T>;
  /** Nom normalisé exact → entrée (jamais par alias). */
  byNormalizedName: Map<string, T>;
  /** Slug du main → ses variantes. */
  variantsOf: Map<string, T[]>;
  /** Slugs des mains porteurs de variantes. */
  mainSlugs: Set<string>;
}

export function buildCatalogIndex<T extends MaterielCatalogEntryLike>(
  catalog: readonly T[],
): CatalogIndex<T> {
  const bySlug = new Map<string, T>();
  const byNormalizedName = new Map<string, T>();
  const variantsOf = new Map<string, T[]>();
  const mainSlugs = new Set<string>();

  for (const item of catalog) {
    if (item.slug && !bySlug.has(item.slug)) bySlug.set(item.slug, item);
    const key = normalizeMaterielName(item.name);
    if (key && !byNormalizedName.has(key)) byNormalizedName.set(key, item);
  }
  for (const item of catalog) {
    if (!item.ref) continue;
    mainSlugs.add(item.ref);
    const list = variantsOf.get(item.ref) ?? [];
    list.push(item);
    variantsOf.set(item.ref, list);
  }
  return { bySlug, byNormalizedName, variantsOf, mainSlugs };
}

/**
 * Résout un nom vers son entrée catalogue par nom normalisé EXACT
 * (accents/casse/espaces neutralisés). Aucun alias, aucun flou.
 */
export function resolveCatalogEntryByName<T extends MaterielCatalogEntryLike>(
  name: string | null | undefined,
  index: CatalogIndex<T>,
): T | null {
  const key = normalizeMaterielName(name);
  if (!key) return null;
  return index.byNormalizedName.get(key) ?? null;
}

/** Slug catalogue d'un nom exact, ou `null` hors catalogue (`catalogRef` futur). */
export function deriveCatalogRef<T extends MaterielCatalogEntryLike>(
  name: string | null | undefined,
  catalog: readonly T[],
): string | null {
  const entry = resolveCatalogEntryByName(name, buildCatalogIndex(catalog));
  return entry?.slug ?? null;
}

/** Résultat d'une inférence de rattachement depuis un nom libre (ADR 0022). */
export interface CatalogRefInference<T extends MaterielCatalogEntryLike> {
  entry: T;
  /** Slug à écrire dans `catalogRef`. */
  slug: string;
  /** Nom d'affichage de l'entrée (badge « Catalogue : … »). */
  entryName: string;
  /** Séquence telle que tapée, accents et casse conservés. */
  matchedText: string;
}

/**
 * Rattachement d'un nom HORS catalogue à une entrée du catalogue effectif
 * (override PocketBase ou repli TS), à la création supervisée seulement
 * (ADR 0022). On cherche une séquence CONTIGUË de tokens égale au nom complet
 * ou à un alias complet — jamais un fragment de nom multi-tokens. Rang 1 : la
 * séquence la plus longue ; rang 2 (égalité entre familles distinctes) : la
 * position la plus à gauche. Aucune séquence complète = aucun rattachement.
 *
 * C'est une écriture de `catalogRef` au geste, pas un appariement : le moteur
 * de compatibilité continue de comparer slug contre slug, sans recherche par
 * alias.
 */
export function inferCatalogRefForCustomName<
  T extends MaterielCatalogEntryLike,
>(
  name: string | null | undefined,
  catalog: readonly T[],
): CatalogRefInference<T> | null {
  const normalized = normalizeMaterielName(name);
  if (!normalized) return null;
  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length === 0) return null;
  const rawTokens = (name ?? "").trim().split(/\s+/).filter(Boolean);

  let best: { start: number; length: number; entry: T } | null = null;
  for (const entry of catalog) {
    if (!entry.slug) continue;
    const phrases = [entry.name, ...(entry.aliases ?? [])];
    for (const phrase of phrases) {
      const pattern = normalizeMaterielName(phrase).split(" ").filter(Boolean);
      if (pattern.length === 0 || pattern.length > tokens.length) continue;
      for (let start = 0; start <= tokens.length - pattern.length; start++) {
        let matches = true;
        for (let j = 0; j < pattern.length; j++) {
          if (tokens[start + j] !== pattern[j]) {
            matches = false;
            break;
          }
        }
        if (!matches) continue;
        if (
          !best ||
          pattern.length > best.length ||
          (pattern.length === best.length && start < best.start)
        ) {
          best = { start, length: pattern.length, entry };
        }
      }
    }
  }

  if (!best) return null;
  return {
    entry: best.entry,
    slug: best.entry.slug as string,
    entryName: best.entry.name,
    matchedText: (rawTokens.length === tokens.length ? rawTokens : tokens)
      .slice(best.start, best.start + best.length)
      .join(" "),
  };
}

/**
 * Compatibilité besoin ↔ stock, profondeur 1 : égalité normalisée, ou l'un
 * des deux est le main de l'autre. Deux variantes sœurs ne sont PAS
 * compatibles ; les alias ne créent jamais de compatibilité ; le hors
 * catalogue n'est compatible qu'à égalité exacte.
 */
export function materielNamesCompatible<T extends MaterielCatalogEntryLike>(
  needName: string | null | undefined,
  stockName: string | null | undefined,
  index: CatalogIndex<T>,
): boolean {
  const needKey = normalizeMaterielName(needName);
  const stockKey = normalizeMaterielName(stockName);
  if (!needKey || !stockKey) return false;
  if (needKey === stockKey) return true;

  const need = index.byNormalizedName.get(needKey);
  const stock = index.byNormalizedName.get(stockKey);
  if (!need || !stock) return false;
  if (!need.slug || !stock.slug) return false;
  if (need.ref && need.ref === stock.slug) return true;
  if (stock.ref && stock.ref === need.slug) return true;
  return false;
}

/**
 * Compatibilité par slugs catalogue (`catalogRef` des records) : même
 * famille si l'un est le main de l'autre, ou slugs égaux. Profondeur 1.
 */
export function catalogSlugsCompatible<T extends MaterielCatalogEntryLike>(
  needSlug: string | null | undefined,
  stockSlug: string | null | undefined,
  index: CatalogIndex<T>,
): boolean {
  if (!needSlug || !stockSlug) return false;
  if (needSlug === stockSlug) return true;
  const need = index.bySlug.get(needSlug);
  const stock = index.bySlug.get(stockSlug);
  if (!need || !stock) return false;
  if (need.ref && need.ref === stockSlug) return true;
  if (stock.ref && stock.ref === needSlug) return true;
  return false;
}
