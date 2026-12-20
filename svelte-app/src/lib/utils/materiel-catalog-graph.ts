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
 *
 * Les besoins génériques (source TS hors collection, ADR 0024) portent un
 * `couvre` séparé de `ref` : il couvre des familles entières (main et ses
 * variantes), résolues dans les deux sens (générique ↔ famille couverte).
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

/**
 * Résultat d'une résolution exacte par nom ou alias : catalogue puis besoins
 * génériques, dans l'ordre du catalogue (premier gagnant stable).
 */
export interface ExactMaterielMatch<
  T extends MaterielCatalogEntryLike = MaterielCatalogEntryLike,
  G extends MaterielGenericNeedLike = MaterielGenericNeedLike,
> {
  entry: T | G;
  entryKind: "catalog" | "generic";
  slug: string;
  name: string;
  matchedBy: "name" | "alias";
}

/**
 * Résolution EXACTE d'un nom saisi vers une entrée du catalogue ou un besoin
 * générique : nom canonique normalisé prioritaire, puis alias normalisé, puis
 * génériques (nom canonique puis alias). Dans chaque passe, la première entrée
 * dans l'ordre de la source l'emporte — jamais de flou. Les entrées sans slug
 * sont ignorées (aucun `ref` possible).
 */
export function resolveMaterielByNameExact<
  T extends MaterielCatalogEntryLike,
  G extends MaterielGenericNeedLike = MaterielGenericNeedLike,
>(
  name: string | null | undefined,
  catalog: readonly T[],
  genericNeeds: readonly G[] = [],
): ExactMaterielMatch<T, G> | null {
  const key = normalizeMaterielName(name);
  if (!key) return null;

  for (const entry of catalog) {
    if (!entry.slug) continue;
    if (normalizeMaterielName(entry.name) === key) {
      return {
        entry,
        entryKind: "catalog",
        slug: entry.slug,
        name: entry.name,
        matchedBy: "name",
      };
    }
  }
  for (const entry of catalog) {
    if (!entry.slug) continue;
    if (
      (entry.aliases ?? []).some(
        (alias) => normalizeMaterielName(alias) === key,
      )
    ) {
      return {
        entry,
        entryKind: "catalog",
        slug: entry.slug,
        name: entry.name,
        matchedBy: "alias",
      };
    }
  }
  for (const need of genericNeeds) {
    if (normalizeMaterielName(need.name) === key) {
      return {
        entry: need,
        entryKind: "generic",
        slug: need.slug,
        name: need.name,
        matchedBy: "name",
      };
    }
  }
  for (const need of genericNeeds) {
    if (
      (need.aliases ?? []).some((alias) => normalizeMaterielName(alias) === key)
    ) {
      return {
        entry: need,
        entryKind: "generic",
        slug: need.slug,
        name: need.name,
        matchedBy: "alias",
      };
    }
  }
  return null;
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

/** Forme minimale d'un besoin générique (source TS compagnon du catalogue). */
export interface MaterielGenericNeedLike extends MaterielCatalogEntryLike {
  slug: string;
  /**
   * Slugs des familles couvertes : chaque slug (main, ou variante résolue
   * vers son main) couvre sa famille entière — le main et ses variantes.
   */
  couvre: readonly string[];
}

export interface GenericNeedIndex<T extends MaterielGenericNeedLike> {
  bySlug: Map<string, T>;
  /** Nom normalisé exact → besoin générique (jamais par alias). */
  byNormalizedName: Map<string, T>;
  /** Slug générique → slugs catalogue couverts (mains ET variantes). */
  coveredCatalogSlugs: Map<string, Set<string>>;
  /** Slug catalogue (main ou variante) → besoins génériques qui le couvrent. */
  coveringGenericNeeds: Map<string, T[]>;
}

/**
 * Index de couverture des besoins génériques : `couvre` désigne des familles
 * (main ou variante résolue vers son main, profondeur 1 inchangée) et couvre
 * le main avec toutes ses variantes. La relation est indexée dans les deux
 * sens : générique → slugs couverts, et slug catalogue → génériques couvrants.
 */
export function buildGenericNeedIndex<
  T extends MaterielGenericNeedLike,
  C extends MaterielCatalogEntryLike,
>(
  genericNeeds: readonly T[],
  catalogIndex: CatalogIndex<C>,
): GenericNeedIndex<T> {
  const bySlug = new Map<string, T>();
  const byNormalizedName = new Map<string, T>();
  const coveredCatalogSlugs = new Map<string, Set<string>>();
  const coveringGenericNeeds = new Map<string, T[]>();

  for (const need of genericNeeds) {
    if (!bySlug.has(need.slug)) bySlug.set(need.slug, need);
    const nameKey = normalizeMaterielName(need.name);
    if (nameKey && !byNormalizedName.has(nameKey)) {
      byNormalizedName.set(nameKey, need);
    }

    const covered = coveredCatalogSlugs.get(need.slug) ?? new Set<string>();
    for (const target of need.couvre) {
      if (!target) continue;
      const targetEntry = catalogIndex.bySlug.get(target);
      const familySlug = targetEntry?.ref ?? target;
      covered.add(familySlug);
      for (const variant of catalogIndex.variantsOf.get(familySlug) ?? []) {
        if (variant.slug) covered.add(variant.slug);
      }
    }
    coveredCatalogSlugs.set(need.slug, covered);

    for (const catalogSlug of covered) {
      const list = coveringGenericNeeds.get(catalogSlug) ?? [];
      if (!list.includes(need)) list.push(need);
      coveringGenericNeeds.set(catalogSlug, list);
    }
  }

  return {
    bySlug,
    byNormalizedName,
    coveredCatalogSlugs,
    coveringGenericNeeds,
  };
}

export function resolveGenericNeedBySlug<T extends MaterielGenericNeedLike>(
  slug: string | null | undefined,
  index: GenericNeedIndex<T>,
): T | null {
  if (!slug) return null;
  return index.bySlug.get(slug) ?? null;
}

/** Résolution par nom normalisé exact (aucun alias, aucun flou). */
export function resolveGenericNeedByName<T extends MaterielGenericNeedLike>(
  name: string | null | undefined,
  index: GenericNeedIndex<T>,
): T | null {
  const key = normalizeMaterielName(name);
  if (!key) return null;
  return index.byNormalizedName.get(key) ?? null;
}

/**
 * Couverture descendante : le besoin générique `genericSlug` couvre-t-il ce
 * slug catalogue (main ou variante d'une famille couverte) ?
 */
export function genericNeedCoversCatalogSlug<T extends MaterielGenericNeedLike>(
  genericSlug: string | null | undefined,
  catalogSlug: string | null | undefined,
  index: GenericNeedIndex<T>,
): boolean {
  if (!genericSlug || !catalogSlug) return false;
  return index.coveredCatalogSlugs.get(genericSlug)?.has(catalogSlug) ?? false;
}

/**
 * Couverture ascendante : besoins génériques qui couvrent ce slug catalogue
 * (main ou variante).
 */
export function genericNeedsCoveringCatalogSlug<
  T extends MaterielGenericNeedLike,
>(catalogSlug: string | null | undefined, index: GenericNeedIndex<T>): T[] {
  if (!catalogSlug) return [];
  return index.coveringGenericNeeds.get(catalogSlug) ?? [];
}
