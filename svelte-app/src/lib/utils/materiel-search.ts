/**
 * Recherche du catalogue matériel — moteur pur (précédent `ingredient-search`).
 *
 * Normalisation par tokens (ligatures, accents, ponctuation, pluriel naïf)
 * réutilisée d'`ingredient-search`. Trois règles propres au modèle
 * main+variantes (ADR 0022) :
 *
 *  - exact-avant-alias : un match sur le NOM prime toujours sur un match
 *    sur un ALIAS (pénalité fixe), de sorte que « chambre froide »
 *    (nom de variante ET alias de « Frigo ») remonte d'abord la variante
 *    exacte, le générique déclarable juste derrière. Un alias peut vivre
 *    sur un main, un standalone ou une variante (ex. « fouet électrique »
 *    sur la variante « Batteur ») ; c'est un pont de recherche seulement :
 *    il ne crée jamais de rapprochement besoin↔stock.
 *  - le pont traverse vers la famille : dès qu'un main est dans les
 *    résultats (par nom ou par alias), ses variantes absentes sont
 *    injectées comme suggestions `family` — niveau 3, donc en fin de
 *    famille après les matchs réels, dans les deux contextes. Affichage
 *    seul : elles ne créent toujours aucun rapprochement besoin↔stock.
 *    Un alias partagé par plusieurs mains injecte toutes les familles
 *    concernées (borné par la profondeur 1).
 *  - tri incitatif contextuel par niveaux de pertinence : dans un
 *    même palier, la création d'inventaire (`"inventory"`) fait précéder
 *    les variantes au main (« Gamelle Inox 50L » avant « Gamelle »), et la
 *    déclaration de besoin (`"need"`) fait précéder le main à ses variantes
 *    (« mieux vaut une gamelle alu 50L que pas de gamelle du tout »).
 *  - besoins génériques (`genericNeeds`, contexte `"need"` seulement) :
 *    un besoin générique présent dans les résultats précède ses spécifiques
 *    et injecte ses familles couvertes (`couvre`, main et variantes) comme
 *    suggestions `family` quand elles n'ont pas matché la requête. En
 *    contexte `"inventory"`, aucun besoin générique n'est proposé.
 *
 * Le graphe de compatibilité profondeur 1 vit ici aussi (`buildCatalogIndex`,
 * `materielNamesCompatible`) : deux noms catalogués sont compatibles s'ils
 * sont égaux (normalisés) ou si l'un est le main de l'autre. Résolution par
 * nom normalisé EXACT uniquement — jamais par alias. Le matériel hors
 * catalogue n'est compatible qu'à nom normalisé égal.
 */

import { tokenizeIngredientText } from "./ingredient-search";
import {
  buildCatalogIndex,
  buildGenericNeedIndex,
  type MaterielCatalogEntryLike,
  type MaterielGenericNeedLike,
} from "./materiel-catalog-graph";

export type {
  MaterielCatalogEntryLike,
  MaterielGenericNeedLike,
} from "./materiel-catalog-graph";
export {
  buildCatalogIndex,
  buildGenericNeedIndex,
  catalogSlugsCompatible,
  deriveCatalogRef,
  genericNeedCoversCatalogSlug,
  genericNeedsCoveringCatalogSlug,
  materielNamesCompatible,
  normalizeMaterielName,
  resolveCatalogEntryByName,
  resolveGenericNeedByName,
  resolveGenericNeedBySlug,
} from "./materiel-catalog-graph";
export type { CatalogIndex, GenericNeedIndex } from "./materiel-catalog-graph";

export type MaterielSearchContext = "inventory" | "need";

export interface MaterielSearchOptions<
  G extends MaterielGenericNeedLike = MaterielGenericNeedLike,
> {
  /** `"need"` par défaut (le main précède ses variantes). */
  context?: MaterielSearchContext;
  /** Nombre maximum de résultats (0 = illimité). Défaut : 50. */
  limit?: number;
  /**
   * Besoins génériques (source TS hors collection) intégrés aux résultats.
   * Ignorés en contexte `"inventory"` : un besoin générique n'est jamais
   * proposé pour la création d'inventaire d'équipe.
   */
  genericNeeds?: readonly G[];
}

export interface MaterielSearchResult<T extends MaterielCatalogEntryLike> {
  item: T;
  score: number;
  /**
   * `"family"` = suggestion de famille injectée parce que son main — ou un
   * besoin générique qui la couvre — a matché (nom ou alias) : l'entrée n'a
   * pas matché la requête elle-même, elle est proposée en fin de famille
   * (affichage seul).
   */
  matchKind: "name" | "alias" | "family";
  /** Discriminant catalogue / besoin générique (source TS hors PB). */
  entryKind: "catalog" | "generic";
  /** Entrée main (cible d'au moins une variante). */
  isMain: boolean;
  /** Entrée variante (`ref` posé). */
  isVariant: boolean;
  /** Slug du main de cette entrée, ou son propre slug si main/standalone. */
  familySlug: string | null;
}

/** Distance de Levenshtein — tolérance de frappe par token (même borne que les ingrédients). */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/** Qualité d'appariement token requête ↔ token de nom (mêmes seuils que les ingrédients). */
function matchTokenScore(queryToken: string, nameToken: string): number {
  if (nameToken === queryToken) return 1;
  if (nameToken.startsWith(queryToken)) return 0.85;
  if (
    queryToken.startsWith(nameToken) &&
    queryToken.length - nameToken.length <= 1
  ) {
    return 0.7;
  }
  if (
    queryToken.length >= 4 &&
    nameToken.length >= 4 &&
    queryToken[0] === nameToken[0] &&
    editDistance(queryToken, nameToken) <= 1
  ) {
    return 0.55;
  }
  return 0;
}

interface NameScore {
  score: number;
  concision: number;
  /** Tous les tokens de la requête sont reconnus dans le texte. */
  coverageFull: boolean;
  /** Le texte est exactement la requête (tokens identiques, ordre mis à part). */
  exactText: boolean;
}

/**
 * Score d'un texte (nom ou alias) pour une requête tokenisée — même formule
 * que `scoreIngredientName` : couverture 55 %, position 20 %, exactitude
 * 20 %, ordre 5 %. Requête réduite à un mot vide : aucun résultat.
 */
function scoreText(
  queryTokens: readonly string[],
  text: string,
): NameScore | null {
  const tokens = tokenizeIngredientText(text);
  if (tokens.length === 0 || queryTokens.length === 0) return null;

  let coverageSum = 0;
  let positionSum = 0;
  let matched = 0;
  let lastIndex = -1;
  let ordered = 0;

  for (const queryToken of queryTokens) {
    let best = 0;
    let bestIndex = -1;
    for (let index = 0; index < tokens.length; index++) {
      const local = matchTokenScore(queryToken, tokens[index]);
      if (local > best) {
        best = local;
        bestIndex = index;
      }
    }
    if (best === 0) continue;
    coverageSum += best;
    positionSum += Math.max(0.4, 1 - 0.15 * bestIndex);
    matched++;
    if (bestIndex > lastIndex) {
      ordered++;
      lastIndex = bestIndex;
    }
  }

  if (matched === 0) return null;

  const coverage = coverageSum / queryTokens.length;
  const position = positionSum / queryTokens.length;
  const order = matched > 1 ? ordered / matched : 1;
  const exact =
    matched === queryTokens.length &&
    tokens.length === queryTokens.length &&
    queryTokens.every((token) => tokens.includes(token));

  const score =
    0.55 * coverage + 0.2 * position + (exact ? 0.2 : 0) + 0.05 * order;
  return {
    score,
    concision: 1 / tokens.length,
    coverageFull: coverage >= 1,
    exactText: exact,
  };
}

/** Pénalité fixe d'un match par alias dans le score affiché. */
const ALIAS_PENALTY = 0.15;

export function searchMaterielCatalog<
  T extends MaterielCatalogEntryLike,
  G extends MaterielGenericNeedLike = never,
>(
  query: string,
  catalog: readonly T[],
  options: MaterielSearchOptions<G> = {},
): MaterielSearchResult<T | G>[] {
  const queryTokens = tokenizeIngredientText(query);
  if (queryTokens.length === 0) return [];

  const context = options.context ?? "need";
  const catalogIndex = buildCatalogIndex(catalog);
  const { mainSlugs } = catalogIndex;
  // Un besoin générique n'est jamais proposé en création d'inventaire.
  const genericNeeds: readonly G[] =
    context === "need" ? (options.genericNeeds ?? []) : [];
  const genericIndex = genericNeeds.length
    ? buildGenericNeedIndex(genericNeeds, catalogIndex)
    : null;

  type Scored = MaterielSearchResult<T | G> & {
    concision: number;
    coverageFull: boolean;
    exactText: boolean;
  };
  const scored: Scored[] = [];

  const bestMatch = (
    item: MaterielCatalogEntryLike,
  ): (NameScore & { kind: "name" | "alias" }) | null => {
    const byName = scoreText(queryTokens, item.name);
    let best: (NameScore & { kind: "name" | "alias" }) | null = byName
      ? { ...byName, kind: "name" }
      : null;

    for (const alias of item.aliases ?? []) {
      const byAlias = scoreText(queryTokens, alias);
      if (!byAlias) continue;
      const candidate = {
        ...byAlias,
        score: Math.max(0, byAlias.score - ALIAS_PENALTY),
        kind: "alias" as const,
      };
      if (!best || candidate.score > best.score) best = candidate;
    }
    return best;
  };

  for (const item of catalog) {
    const isVariant = Boolean(item.ref);
    const isMain =
      !isVariant && item.slug !== undefined && mainSlugs.has(item.slug);
    const familySlug = item.ref ?? item.slug ?? null;

    const best = bestMatch(item);
    if (!best) continue;
    scored.push({
      item,
      score: best.score,
      matchKind: best.kind,
      entryKind: "catalog",
      isMain,
      isVariant,
      familySlug,
      concision: best.concision,
      coverageFull: best.coverageFull,
      exactText: best.exactText,
    });
  }

  for (const generic of genericNeeds) {
    const best = bestMatch(generic);
    if (!best) continue;
    scored.push({
      item: generic,
      score: best.score,
      matchKind: best.kind,
      entryKind: "generic",
      isMain: false,
      isVariant: false,
      familySlug: generic.slug,
      concision: best.concision,
      coverageFull: best.coverageFull,
      exactText: best.exactText,
    });
  }

  const scoredItems = new Set<MaterielCatalogEntryLike>(
    scored.map((r) => r.item),
  );
  const addFamilySuggestion = (item: T, familySlug: string | null) => {
    if (scoredItems.has(item)) return;
    scoredItems.add(item);
    const isVariant = Boolean(item.ref);
    scored.push({
      item,
      score: 0,
      matchKind: "family",
      entryKind: "catalog",
      isMain: !isVariant && item.slug !== undefined && mainSlugs.has(item.slug),
      isVariant,
      familySlug,
      concision: 0,
      coverageFull: false,
      exactText: false,
    });
  };

  // Le pont traverse vers la famille (ADR 0022, amendement recherche) :
  // pour chaque main présent dans les résultats — par nom ou par alias —
  // ses variantes absentes sont injectées comme suggestions `family`
  // (score 0, niveau 3). Elles rejoignent le groupement par familles
  // ci-dessous et finissent donc en fin de famille, après les matchs
  // réels, dans les deux contextes ; le slice de limite les borne
  // ensuite sans jamais les préférer à un vrai match.
  for (const hit of [...scored]) {
    if (hit.entryKind !== "catalog" || !hit.isMain || !hit.item.slug) continue;
    for (const variant of catalogIndex.variantsOf.get(hit.item.slug) ?? []) {
      addFamilySuggestion(variant, hit.item.slug);
    }
  }

  // Un besoin générique présent dans les résultats injecte ses familles
  // couvertes (main et variantes) en suggestions `family` quand elles n'ont
  // pas matché la requête elles-mêmes.
  if (genericIndex) {
    for (const hit of [...scored]) {
      if (hit.entryKind !== "generic") continue;
      const generic = hit.item as G;
      for (const target of generic.couvre) {
        if (!target) continue;
        const targetEntry = catalogIndex.bySlug.get(target);
        const familySlug = targetEntry?.ref ?? target;
        const mainEntry = catalogIndex.bySlug.get(familySlug);
        if (mainEntry) {
          addFamilySuggestion(
            mainEntry,
            mainEntry.ref ?? mainEntry.slug ?? null,
          );
        }
        for (const variant of catalogIndex.variantsOf.get(familySlug) ?? []) {
          addFamilySuggestion(variant, familySlug);
        }
      }
    }
  }

  const contextualRank = (r: MaterielSearchResult<T | G>): number => {
    // Inventaire → variantes d'abord ; besoin → besoin générique, puis main
    // de famille, standalone, variantes. Les standalone restent neutres.
    if (context === "inventory") {
      if (r.isVariant) return 0;
      if (r.isMain) return 2;
      return 1;
    }
    if (r.entryKind === "generic") return 0;
    if (r.isMain) return 1;
    if (r.isVariant) return 3;
    return 2;
  };

  /**
   * Niveaux de pertinence, avant le départage contextuel :
   *  0 — nom exact (sauf le main en inventaire, rétrogradé au niveau 1 pour
   *      laisser passer ses variantes) ;
   *  1 — couverture complète sur le nom, alias exact, ou main exact en
   *      inventaire (exact-avant-alias : un alias exact ne repasse jamais
   *      un nom exact, mais un alias exact de main repasse, en besoin, une
   *      variante dont le nom n'est que couvert) ;
   *  2 — partiel ;
   *  3 — suggestion de famille (`family`, injectée sans match propre).
   */
  const tierOf = (r: Scored): number => {
    if (r.matchKind === "family") return 3;
    if (r.matchKind === "name" && r.exactText) {
      if (context === "inventory" && r.isMain) return 1;
      return 0;
    }
    if ((r.matchKind === "alias" && r.exactText) || r.coverageFull) {
      return 1;
    }
    return 2;
  };

  /**
   * Tri par familles : les familles sont ordonnées par leur meilleur
   * élément (niveau, puis score), et le départage contextuel main/variante
   * ne joue qu'à l'intérieur d'une famille — jamais au point d'expulser
   * toutes les variantes derrière tous les mains d'autres familles.
   * Les familles couvertes par un besoin générique présent dans les
   * résultats rejoignent son groupe : le générique ouvre son bloc et passe
   * avant ses spécifiques à pertinence égale.
   */
  const genericGroupBySlug = new Map<string, string>();
  if (genericIndex) {
    for (const hit of scored) {
      if (hit.entryKind !== "generic") continue;
      const generic = hit.item as G;
      const key = `generic:${generic.slug}`;
      for (const slug of genericIndex.coveredCatalogSlugs.get(generic.slug) ??
        []) {
        if (!genericGroupBySlug.has(slug)) genericGroupBySlug.set(slug, key);
      }
    }
  }

  const familyKey = (r: Scored): string => {
    if (r.entryKind === "generic") {
      return `generic:${(r.item as G).slug}`;
    }
    if (r.item.slug) {
      const genericKey = genericGroupBySlug.get(r.item.slug);
      if (genericKey) return genericKey;
    }
    return r.familySlug ?? `name:${r.item.name}`;
  };
  const families = new Map<string, Scored[]>();
  for (const r of scored) {
    const key = familyKey(r);
    const list = families.get(key) ?? [];
    list.push(r);
    families.set(key, list);
  }
  const familyGroups = Array.from(families.values()).map((members) => {
    const bestTier = Math.min(...members.map(tierOf));
    const bestScore = Math.max(...members.map((m) => m.score));
    const label =
      members.find((m) => m.entryKind === "generic")?.item.name ??
      members.find((m) => m.isMain)?.item.name ??
      members[0].item.name;
    members.sort((a, b) => {
      const tier = tierOf(a) - tierOf(b);
      if (tier !== 0) return tier;
      if (tierOf(a) !== 1 && a.matchKind !== b.matchKind) {
        return a.matchKind === "name" ? -1 : 1;
      }
      const ctx = contextualRank(a) - contextualRank(b);
      if (ctx !== 0) return ctx;
      if (a.matchKind !== b.matchKind) return a.matchKind === "name" ? -1 : 1;
      if (a.score !== b.score) return b.score - a.score;
      if (a.concision !== b.concision) return b.concision - a.concision;
      return a.item.name.localeCompare(b.item.name, "fr");
    });
    return { members, bestTier, bestScore, label };
  });
  familyGroups.sort(
    (a, b) =>
      a.bestTier - b.bestTier ||
      b.bestScore - a.bestScore ||
      a.label.localeCompare(b.label, "fr"),
  );
  const ordered = familyGroups.flatMap((group) => group.members);

  const limit = options.limit ?? 50;
  const limited = limit > 0 ? ordered.slice(0, limit) : ordered;
  return limited.map(
    ({ concision: _c, coverageFull: _f, exactText: _e, ...result }) => result,
  );
}
