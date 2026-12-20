/**
 * Fusion catalogue + besoins de l'événement + stock des équipes en lignes
 * d'ajout. Le helper est pur : l'appelant prépare les sources (disponibilité,
 * baseline de prêt, politique d'édition) et ne lui passe que des données.
 *
 * L'identité d'une ligne est le nom normalisé EXACT (minuscules, accents
 * retirés, espaces collapsés). Le flou sert uniquement la recherche UI, jamais
 * à confondre deux matériels. Un header existant porte son id ; les headers
 * homonymes restent des lignes distinctes. Un matériel d'équipe sans équivalent
 * ouvre sa propre ligne ; plusieurs équipes sur le même nom se partagent une
 * ligne avec plusieurs sources.
 *
 * Le regroupement par type et les filtres (segment « déclaré », équipe) sont
 * aussi purs : ils ne lisent ni les stores ni les quantités en cours d'édition
 * (le segment porte sur `besoinInitial`, figé à l'ouverture).
 */

import { groupByTypeOrder } from "./materiel-list.utils";
import {
  buildCatalogIndex,
  buildGenericNeedIndex,
  catalogSlugsCompatible,
  genericNeedCoversCatalogSlug,
  materielNamesCompatible,
  normalizeMaterielName,
  type CatalogIndex,
  type GenericNeedIndex,
  type MaterielCatalogEntryLike,
  type MaterielGenericNeedLike,
} from "./materiel-catalog-graph";

export { normalizeMaterielName } from "./materiel-catalog-graph";
export type { MaterielCatalogEntryLike } from "./materiel-catalog-graph";

export interface MaterielNeedCatalogInput extends MaterielCatalogEntryLike {
  name: string;
  type: string;
  /**
   * Slugs des familles couvertes — présent sur un besoin générique
   * (`MATERIEL_GENERIC_NEEDS`), absent d'une entrée catalogue. Sa présence
   * entre dans la même source catalogue et étend la compatibilité à la
   * couverture générique bidirectionnelle.
   */
  couvre?: readonly string[];
}

export interface MaterielNeedHeaderInput {
  id: string;
  name: string | null;
  type: string | null;
  quantity: number | null;
  /** Apports déjà enregistrés sur ce header, statut déjà résolu par l'appelant. */
  allocations?: readonly MaterielNeedAllocationInput[];
  /** Slug catalogue porté par le record (`catalogRef`), quand il est résolu. */
  catalogRef?: string | null;
}

/** Un apport enregistré sur un header, préparé par l'appelant (aucun store ici). */
export interface MaterielNeedAllocationInput {
  quantity: number;
  /** Statut résolu : "confirmed" | "to_check" | "to_find". */
  status: string;
  loanId: string | null;
  fromTeamName: string | null;
  /**
   * Id de l'équipe propriétaire du prêt, joint par l'appelant seulement quand
   * le prêt est lisible localement (`ownerId`) — un prêt étranger n'est pas
   * lisible par un non-membre (règles `materiel_loan`), donc le plus souvent
   * absent : le filtre retombe alors sur le nom snapshot, jamais sur un id
   * inventé.
   */
  fromTeamId?: string | null;
  /**
   * Le prêt de cet apport est le prêt sélectionné pour une de mes teams :
   * sa couverture est déjà portée par la sous-ligne de réservation.
   */
  isMyTeamLoan: boolean;
}

/**
 * Apport de prêt d'une team étrangère, regroupé par nom de team d'origine.
 * `teamId` est l'id réel du propriétaire quand l'appelant a pu le joindre
 * au prêt ; `null` sinon (prêt étranger non lisible) — l'identité de filtre
 * est alors la clé par nom de `foreignTeamFilterKey`.
 */
export interface MaterielNeedForeignReservation {
  teamId: string | null;
  teamName: string;
  quantity: number;
}

/**
 * Valeur de filtre d'une équipe connue seulement par son nom snapshot
 * (`event_materiel.fromTeamName`) : préfixe explicite `foreign:` + nom
 * trimé. Ce n'est pas un id — le préfixe l'empêche de collisionner avec un
 * vrai id d'équipe, et toute comparaison passe par cette fonction ou par
 * `foreignReservationFilterKey`.
 */
export function foreignTeamFilterKey(teamName: string): string {
  return `foreign:${teamName.trim()}`;
}

/** Identité de filtre d'une réservation étrangère : id réel si joint, sinon clé par nom. */
export function foreignReservationFilterKey(
  reservation: MaterielNeedForeignReservation,
): string {
  return reservation.teamId ?? foreignTeamFilterKey(reservation.teamName);
}

export interface LoanTeamIdentityInput {
  /** Id réel de l'équipe propriétaire du prêt, quand le prêt est chargé. */
  ownerId?: string | null;
  /** Nom snapshot de l'équipe propriétaire, posé sur le prêt chargé. */
  ownerName?: string | null;
  /** Nom snapshot de l'équipe d'origine, posé sur les allocations du prêt. */
  fromTeamName?: string | null;
}

/**
 * Identité de filtre de l'équipe d'un prêt, pour préfiltrer la modale des
 * besoins (« Voir la réservation ») : id réel du propriétaire d'abord, puis
 * le snapshot des allocations du prêt, puis le nom du prêt chargé. `""`
 * quand aucune source ne nomme l'équipe — jamais un id inventé.
 */
export function loanTeamFilterKey(input: LoanTeamIdentityInput): string {
  if (input.ownerId) return input.ownerId;
  const teamName = input.fromTeamName?.trim() || input.ownerName?.trim() || "";
  return teamName ? foreignTeamFilterKey(teamName) : "";
}

/** Une source team déjà enrichie par l'appelant (aucun accès store ici). */
export interface MaterielNeedSourceInput {
  teamId: string;
  teamName: string;
  materielId: string;
  materielName: string;
  type: string;
  location: string | null;
  totalQty: number;
  availableForPeriod: number;
  reservedBaseline: number;
  /** Disponibilité relative au prêt courant : période + baseline. */
  dispoRelative: number;
  existingLoanId: string | null;
  loanEditable: boolean;
  /** Responsable du prêt existant, affiché sans jamais être modifié ici. */
  responsibleName: string | null;
  /** Slug catalogue porté par le record (`catalogRef`), quand il est résolu. */
  catalogRef?: string | null;
}

export interface MaterielNeedTeamInput {
  teamId: string;
  teamName: string;
  sources: MaterielNeedSourceInput[];
}

export interface BuildMaterielNeedLinesInput {
  catalog: readonly MaterielNeedCatalogInput[];
  headers: readonly MaterielNeedHeaderInput[];
  teams: readonly MaterielNeedTeamInput[];
}

export interface MaterielNeedLine {
  /** Identité stable de la ligne (header, catalogue ou première source team). */
  id: string;
  name: string;
  type: string;
  besoinInitial: number;
  headerId: string | null;
  catalogName: string | null;
  sources: MaterielNeedSourceInput[];
  /**
   * Total des apports confirmés du header, prêts inclus — même invariant que
   * le compteur `Ok:` de la card event (somme par statut résolu, sans filtre).
   */
  confirmedTotalQty: number;
  /** Total des apports à vérifier du header, prêts inclus (même invariant). */
  toCheckTotalQty: number;
  /** Réservations de prêts étrangers déjà enregistrées, par team d'origine. */
  foreignReservations: MaterielNeedForeignReservation[];
  /** Slug catalogue de la ligne (main, variante ou standalone), `null` hors catalogue. */
  catalogSlug?: string | null;
  /** Slug de la famille : le main si variante, sinon son propre slug, `null` hors catalogue. */
  familySlug?: string | null;
  /** Vrai si la ligne est un besoin générique (main porteur de variantes). */
  isGeneric?: boolean;
  /**
   * Nature de l'entrée résolue : `"generic"` = besoin générique hors
   * collection (`MATERIEL_GENERIC_NEEDS`), `"catalog"` = entrée catalogue,
   * absent hors catalogue. Le regroupement d'affichage place les génériques
   * dans leur propre section au-dessus des groupes par type.
   */
  entryKind?: "catalog" | "generic";
  /**
   * Sources compatibles profondeur 1 (ADR 0022) qui ne sont PAS des sources
   * exactes de cette ligne : variante(s) sous un besoin générique, ou stock
   * générique sous un besoin précis. Séparées de `sources` pour ne jamais
   * double-compter une réservation : l'état reste unique par source,
   * partagé avec la ligne exacte, et la persistance ne l'écrit qu'une fois
   * (plafond au plus grand des besoins concernés).
   */
  compatibleSources?: MaterielNeedSourceInput[];
}

/**
 * Totaux d'apports d'un header (même invariant que les compteurs de la card :
 * somme par statut résolu sur toutes les allocations) et détail des prêts
 * étrangers. Le détail est À L'INTÉRIEUR des totaux : un apport étranger
 * confirmé compte dans `confirmedTotalQty` et apparaît dans le breakdown ;
 * mes propres prêts restent portés par la sous-ligne de réservation.
 */
function apportBuckets(allocations: readonly MaterielNeedAllocationInput[]) {
  let confirmedTotalQty = 0;
  let toCheckTotalQty = 0;
  const foreign = new Map<string, MaterielNeedForeignReservation>();
  for (const apport of allocations) {
    if (apport.status === "confirmed") confirmedTotalQty += apport.quantity;
    else if (apport.status === "to_check") toCheckTotalQty += apport.quantity;
    if (!apport.loanId || apport.isMyTeamLoan) continue;
    const teamName = apport.fromTeamName?.trim() || "Réservation externe";
    const existing = foreign.get(teamName);
    if (existing) {
      existing.quantity += apport.quantity;
      // Premier id réel joint pour ce nom fait foi pour tout le bucket.
      existing.teamId ??= apport.fromTeamId ?? null;
    } else {
      foreign.set(teamName, {
        teamId: apport.fromTeamId ?? null,
        teamName,
        quantity: apport.quantity,
      });
    }
  }
  return {
    confirmedTotalQty,
    toCheckTotalQty,
    foreignReservations: Array.from(foreign.values()),
  };
}

/** Clé stable d'une source team, partagée par la modale et la ligne UI. */
export function materielNeedSourceKey(
  teamId: string,
  materielId: string,
): string {
  return `${teamId}::${materielId}`;
}

/** Segment exclusif de la liste : "" = tout, "declared" = besoins déclarés. */
export type MaterielNeedsSegment = "" | "declared";

export interface MaterielNeedsFacets {
  segment: MaterielNeedsSegment;
  /** "" = toutes les équipes. */
  teamId: string;
}

export const EMPTY_NEEDS_FACETS: MaterielNeedsFacets = Object.freeze({
  segment: "",
  teamId: "",
});

export interface MaterielNeedTypeGroup {
  type: string;
  lines: MaterielNeedLine[];
}

export interface MaterielNeedDisplayGroups {
  /** Besoins génériques (`four`, `friteuse`), rendus au-dessus des groupes. */
  generic: MaterielNeedLine[];
  /** Groupes par type dans l'ordre canonique, génériques exclus. */
  byType: MaterielNeedTypeGroup[];
}

/** Équipes présentes dans les lignes, pour le filtre combinable. */
/** Résolutions nom snapshot -> id réel, partagées par le select et le filtre. */
function teamIdByName(lines: readonly MaterielNeedLine[]) {
  const sourceIdByName = new Map<string, string>();
  const foreignIdByName = new Map<string, string>();
  for (const line of lines) {
    for (const source of [...line.sources, ...(line.compatibleSources ?? [])]) {
      if (!sourceIdByName.has(source.teamName)) {
        sourceIdByName.set(source.teamName, source.teamId);
      }
    }
    for (const reservation of line.foreignReservations) {
      if (reservation.teamId && !foreignIdByName.has(reservation.teamName)) {
        foreignIdByName.set(reservation.teamName, reservation.teamId);
      }
    }
  }
  return { sourceIdByName, foreignIdByName };
}

/**
 * Identité de filtre résolue d'une réservation étrangère : id réel joint sur
 * le bucket, sinon id réel connu pour ce nom (autre bucket, ou source de la
 * même équipe), sinon clé par nom snapshot.
 */
function resolvedForeignFilterKey(
  reservation: MaterielNeedForeignReservation,
  maps: ReturnType<typeof teamIdByName>,
): string {
  return (
    reservation.teamId ??
    maps.foreignIdByName.get(reservation.teamName) ??
    maps.sourceIdByName.get(reservation.teamName) ??
    foreignTeamFilterKey(reservation.teamName)
  );
}

/**
 * Équipes présentes dans les lignes, pour le filtre combinable : mes équipes
 * (sources) d'abord, dans leur ordre d'apparition, puis les équipes ayant
 * une réservation étrangère active sur les lignes, dans leur ordre
 * d'apparition. Déduplication par identité de filtre résolue : une équipe
 * à la fois source et réservante étrangère ne fait qu'une entrée (sous son
 * id de source), et un même nom étranger connu avec et sans id réel joint
 * ne fait qu'une entrée (sous l'id réel).
 */
export function materielNeedTeams(
  lines: readonly MaterielNeedLine[],
): { teamId: string; teamName: string }[] {
  const teams = new Map<string, string>();
  for (const line of lines) {
    for (const source of [...line.sources, ...(line.compatibleSources ?? [])]) {
      teams.set(source.teamId, source.teamName);
    }
  }
  const maps = teamIdByName(lines);
  for (const line of lines) {
    for (const reservation of line.foreignReservations) {
      if (reservation.quantity <= 0) continue;
      const key = resolvedForeignFilterKey(reservation, maps);
      if (!teams.has(key)) teams.set(key, reservation.teamName);
    }
  }
  return Array.from(teams, ([teamId, teamName]) => ({ teamId, teamName }));
}

/**
 * Noms des équipes ayant une réservation étrangère active (quantité > 0) sur
 * les lignes, dédupliqués dans leur ordre d'apparition. Les buckets
 * `foreignReservations` ne contiennent par construction que des prêts
 * étrangers (`apportBuckets` exclut les prêts des équipes de l'appelant) :
 * aucun filtrage d'appartenance n'est à refaire ici.
 */
export function foreignReservingTeamNames(
  lines: readonly MaterielNeedLine[],
): string[] {
  const names = new Set<string>();
  for (const line of lines) {
    for (const reservation of line.foreignReservations) {
      if (reservation.quantity > 0) names.add(reservation.teamName);
    }
  }
  return [...names];
}

/**
 * Filtre exclusif par segment puis équipe (ET logique). Le segment lit
 * `besoinInitial`, jamais la quantité éditée : une ligne ne disparaît pas
 * pendant la saisie. La facette équipe retient les lignes où l'équipe a une
 * source exacte **ou compatible** réellement disponible sur la période ou
 * déjà réservée — ou une
 * réservation étrangère active (même invariant que le badge de la ligne :
 * étrangère, quantité > 0), indépendamment de ses sources. La facette peut
 * être un id réel ou la clé par nom d'une équipe étrangère ; les deux
 * formes sélectionnent la même équipe.
 */
export function filterNeedsLines(
  lines: readonly MaterielNeedLine[],
  facets: MaterielNeedsFacets,
): MaterielNeedLine[] {
  const maps = teamIdByName(lines);
  return lines.filter((line) => {
    if (facets.segment === "declared" && line.besoinInitial <= 0) return false;
    if (!facets.teamId) return true;
    if (
      [...line.sources, ...(line.compatibleSources ?? [])].some(
        (source) =>
          source.teamId === facets.teamId &&
          (source.dispoRelative > 0 || source.reservedBaseline > 0),
      )
    ) {
      return true;
    }
    return line.foreignReservations.some(
      (reservation) =>
        reservation.quantity > 0 &&
        (facets.teamId === resolvedForeignFilterKey(reservation, maps) ||
          facets.teamId === foreignTeamFilterKey(reservation.teamName)),
    );
  });
}

/** Groupes dans l'ordre canonique `MATERIEL_TYPE_ORDER`. */
export function groupNeedsLinesByType(
  lines: readonly MaterielNeedLine[],
): MaterielNeedTypeGroup[] {
  return groupByTypeOrder([...lines], (line) => line.type).map((group) => ({
    type: group.type,
    lines: group.items,
  }));
}

/** Filtre puis regroupe avec la même séparation génériques / types que l'affichage. */
export function filterAndGroupNeedsLines(
  lines: readonly MaterielNeedLine[],
  facets: MaterielNeedsFacets,
): MaterielNeedDisplayGroups {
  return groupNeedsLines(filterNeedsLines(lines, facets));
}

/**
 * Regroupement d'affichage d'un contexte besoin : section « Besoins
 * génériques » dédiée d'abord, puis groupes par type. Un besoin générique
 * porte `type: "other"` en données mais ne rejoint jamais le groupe « Autre ».
 */
export function groupNeedsLines(
  lines: readonly MaterielNeedLine[],
): MaterielNeedDisplayGroups {
  const generic: MaterielNeedLine[] = [];
  const regular: MaterielNeedLine[] = [];
  for (const line of lines) {
    if (line.entryKind === "generic") generic.push(line);
    else regular.push(line);
  }
  return { generic, byType: groupNeedsLinesByType(regular) };
}

/**
 * Compatibilité par slugs : égalité, main↔variante (profondeur 1) et
 * couverture générique dans les deux sens (générique ↔ famille couverte,
 * main ou variante).
 */
function slugsCompatible(
  needSlug: string | null | undefined,
  stockSlug: string | null | undefined,
  catalogIndex: CatalogIndex<MaterielNeedCatalogInput>,
  genericIndex: GenericNeedIndex<MaterielGenericNeedLike> | null,
): boolean {
  if (!needSlug || !stockSlug) return false;
  if (needSlug === stockSlug) return true;
  if (catalogSlugsCompatible(needSlug, stockSlug, catalogIndex)) return true;
  if (!genericIndex) return false;
  return (
    genericNeedCoversCatalogSlug(needSlug, stockSlug, genericIndex) ||
    genericNeedCoversCatalogSlug(stockSlug, needSlug, genericIndex)
  );
}

export function buildMaterielNeedLines(
  input: BuildMaterielNeedLinesInput,
): MaterielNeedLine[] {
  const lines: MaterielNeedLine[] = [];
  const catalogIndex = buildCatalogIndex(input.catalog);
  // Besoins génériques portés par la source catalogue (`couvre` présent) :
  // index de couverture pour la compatibilité bidirectionnelle.
  const genericNeeds: MaterielGenericNeedLike[] = [];
  for (const item of input.catalog) {
    if (!item.slug || item.couvre === undefined) continue;
    genericNeeds.push({
      slug: item.slug,
      name: item.name,
      type: item.type,
      ref: item.ref ?? null,
      aliases: item.aliases,
      couvre: item.couvre,
    });
  }
  const genericIndex =
    genericNeeds.length > 0
      ? buildGenericNeedIndex(genericNeeds, catalogIndex)
      : null;
  const entryKindOf = (
    slug: string | null | undefined,
  ): "catalog" | "generic" | undefined => {
    if (!slug) return undefined;
    if (genericIndex?.bySlug.has(slug)) return "generic";
    return catalogIndex.bySlug.has(slug) ? "catalog" : undefined;
  };
  /** Ligne principale par nom normalisé : c'est elle qui reçoit les sources. */
  const byName = new Map<string, MaterielNeedLine>();
  /** Un header homonyme déjà reçu interdit de fusionner les suivants. */
  const headerSeen = new Set<string>();

  for (const item of input.catalog) {
    const key = normalizeMaterielName(item.name);
    if (!key || byName.has(key)) continue;
    const line: MaterielNeedLine = {
      id: `catalog:${key}`,
      name: item.name,
      type: item.type,
      besoinInitial: 0,
      headerId: null,
      catalogName: item.name,
      sources: [],
      confirmedTotalQty: 0,
      toCheckTotalQty: 0,
      foreignReservations: [],
      catalogSlug: item.slug ?? null,
      familySlug: item.ref ?? item.slug ?? null,
      isGeneric: Boolean(item.slug && catalogIndex.mainSlugs.has(item.slug)),
      entryKind: entryKindOf(item.slug),
      compatibleSources: [],
    };
    lines.push(line);
    byName.set(key, line);
  }

  for (const header of input.headers) {
    const key = normalizeMaterielName(header.name);
    const line: MaterielNeedLine = {
      id: `header:${header.id}`,
      name: header.name?.trim() || (byName.get(key)?.name ?? ""),
      type: header.type || byName.get(key)?.type || "other",
      besoinInitial: header.quantity ?? 0,
      headerId: header.id,
      catalogName: byName.get(key)?.catalogName ?? null,
      sources: [],
      ...apportBuckets(header.allocations ?? []),
      catalogSlug:
        header.catalogRef ??
        catalogIndex.byNormalizedName.get(key)?.slug ??
        null,
      familySlug: null,
      isGeneric: false,
      entryKind: undefined,
      compatibleSources: [],
    };
    {
      const entry =
        (header.catalogRef
          ? catalogIndex.bySlug.get(header.catalogRef)
          : undefined) ?? catalogIndex.byNormalizedName.get(key);
      line.familySlug = entry?.ref ?? entry?.slug ?? null;
      line.isGeneric = Boolean(
        entry?.slug && catalogIndex.mainSlugs.has(entry.slug),
      );
      line.entryKind = entryKindOf(entry?.slug);
    }

    if (key && !headerSeen.has(key) && byName.has(key)) {
      // Le header adopte la ligne catalogue : une seule identité, son id.
      const existing = byName.get(key)!;
      existing.id = line.id;
      existing.name = line.name;
      existing.type = line.type;
      existing.besoinInitial = line.besoinInitial;
      existing.headerId = line.headerId;
      existing.sources = line.sources;
      existing.confirmedTotalQty = line.confirmedTotalQty;
      existing.toCheckTotalQty = line.toCheckTotalQty;
      existing.foreignReservations = line.foreignReservations;
      existing.catalogSlug = line.catalogSlug ?? existing.catalogSlug;
      existing.familySlug = line.familySlug ?? existing.familySlug;
      existing.isGeneric = line.isGeneric ?? existing.isGeneric;
      existing.entryKind = line.entryKind ?? existing.entryKind;
      // Un besoin générique se déclare toujours en `other`, quel que soit le
      // type porté par un header historique.
      existing.type = existing.entryKind === "generic" ? "other" : line.type;
      headerSeen.add(key);
    } else {
      // Doublon de nom normalisé : ligne propre, sans écraser la première.
      lines.push(line);
      if (key) {
        headerSeen.add(key);
        if (!byName.has(key)) byName.set(key, line);
      }
    }
  }

  for (const team of input.teams) {
    for (const source of team.sources) {
      const key = normalizeMaterielName(source.materielName);
      let line = key ? byName.get(key) : undefined;
      if (!line) {
        line = {
          id: `team:${key}`,
          name: source.materielName,
          type: source.type,
          besoinInitial: 0,
          headerId: null,
          catalogName: null,
          sources: [],
          confirmedTotalQty: 0,
          toCheckTotalQty: 0,
          foreignReservations: [],
          catalogSlug: null,
          familySlug: null,
          isGeneric: false,
          entryKind: undefined,
          compatibleSources: [],
        };
        {
          const entry = catalogIndex.byNormalizedName.get(key);
          line.catalogSlug = entry?.slug ?? null;
          line.familySlug = entry?.ref ?? entry?.slug ?? null;
          line.isGeneric = Boolean(
            entry?.slug && catalogIndex.mainSlugs.has(entry.slug),
          );
          line.entryKind = entryKindOf(entry?.slug);
        }
        lines.push(line);
        if (key) byName.set(key, line);
      }
      line.sources.push({
        ...source,
        teamId: team.teamId,
        teamName: team.teamName,
      });
    }
  }

  // Graphe de compatibilité profondeur 1 (ADR 0022) : une source exacte
  // d'une autre ligne peut servir cette ligne (variante sous générique,
  // générique sous précis, famille couverte sous besoin générique et
  // réciproquement). Résolution par nom normalisé exact ou par slug
  // `catalogRef` — jamais par alias. Les sources exactes restent dans
  // `sources` ; les compatibles vont dans `compatibleSources`, sans doublon.
  if (input.catalog.length > 0) {
    const allSources: MaterielNeedSourceInput[] = [];
    for (const line of lines) allSources.push(...line.sources);
    for (const line of lines) {
      const exactKeys = new Set(
        line.sources.map((s) => materielNeedSourceKey(s.teamId, s.materielId)),
      );
      const seen = new Set<string>();
      for (const source of allSources) {
        const key = materielNeedSourceKey(source.teamId, source.materielId);
        if (exactKeys.has(key) || seen.has(key)) continue;
        const sourceSlug =
          source.catalogRef ||
          catalogIndex.byNormalizedName.get(
            normalizeMaterielName(source.materielName),
          )?.slug ||
          null;
        const byNameCompat = materielNamesCompatible(
          line.name,
          source.materielName,
          catalogIndex,
        );
        const bySlugCompat = slugsCompatible(
          line.catalogSlug,
          sourceSlug,
          catalogIndex,
          genericIndex,
        );
        if (!byNameCompat && !bySlugCompat) continue;
        seen.add(key);
        (line.compatibleSources ??= []).push(source);
      }
    }
  }

  return lines;
}

/** Une source d'équipe pour un header donné, consommée par les badges de disponibilité. */
export interface HeaderTeamAvailability {
  teamId: string;
  teamName: string;
  /** Disponibilité sur la période de l'événement, prêt courant de l'équipe exclu. */
  availableForPeriod: number;
  totalQty: number;
  /** Disponibilité relative au header : période + baseline déjà réservée sur ce header. */
  dispoRelative: number;
  /** Apports des prêts de l'équipe déjà enregistrés sur ce header. */
  reservedBaseline: number;
}

/** Matériel d'équipe disponible sur la période, préparé par l'appelant (aucun store ici). */
export interface HeaderTeamAvailabilityMaterielInput {
  materielId: string;
  materielName: string;
  totalQty: number;
  availableForPeriod: number;
}

/** Item du prêt d'événement de l'équipe, préparé par l'appelant. */
export interface HeaderTeamAvailabilityLoanItemInput {
  materielId: string;
  materielName: string;
  quantity: number;
  totalQty: number;
}

export interface HeaderTeamAvailabilityTeamInput {
  teamId: string;
  teamName: string;
  /**
   * Matériels de l'équipe avec leur disponibilité sur la période de
   * l'événement (±1 jour, prêt courant de l'équipe déjà exclu — même
   * convention que la dérivation des sources de la modale unifiée).
   */
  availableMateriels: readonly HeaderTeamAvailabilityMaterielInput[];
  /**
   * Items du prêt d'événement de l'équipe : un item absent des disponibles
   * reste candidat, porté par sa baseline d'apports sur le header.
   */
  loanItems?: readonly HeaderTeamAvailabilityLoanItemInput[];
}

/** Apport de prêt déjà enregistré sur le header, préparé par l'appelant. */
export interface HeaderTeamAvailabilityAllocationInput {
  /** Propriétaire du prêt, résolu par l'appelant ; `null` (prêt non lisible) = apport ignoré. */
  teamId: string | null;
  /** Matériel source de l'apport ; `null` = non résolu, l'apport compte pour l'équipe du header. */
  materielId: string | null;
  quantity: number;
}

export interface DeriveHeaderTeamAvailabilitiesInput {
  headerName: string | null | undefined;
  /**
   * Catalogue (main+variantes) : quand il est fourni, le rapprochement
   * s'étend au graphe profondeur 1 (générique ↔ variante) en plus de
   * l'égalité exacte. Sans catalogue, égalité exacte seulement.
   */
  catalog?: readonly MaterielCatalogEntryLike[];
  teams: readonly HeaderTeamAvailabilityTeamInput[];
  loanAllocations: readonly HeaderTeamAvailabilityAllocationInput[];
}

/**
 * Sources des équipes de l'utilisateur pour un header (allocation manuelle) :
 * identité par nom normalisé EXACT (jamais le flou de recherche UI), agrégées
 * par équipe dans l'ordre d'entrée. La baseline est la somme des apports des
 * prêts de l'équipe déjà enregistrés sur ce header (apport sans matériel
 * source résolu imputé à l'équipe) ; `dispoRelative = availableForPeriod +
 * reservedBaseline`, même invariant que les sources de la modale unifiée.
 *
 * Convention d'exclusion : une source sans disponibilité sur la période ni
 * baseline sur ce header est exclue — même convention que la modale unifiée,
 * où la disponibilité de période ne remonte que les quantités > 0 et un item
 * de prêt non disponible n'apparaît que via sa baseline.
 */
export function deriveHeaderTeamAvailabilities(
  input: DeriveHeaderTeamAvailabilitiesInput,
): HeaderTeamAvailability[] {
  const headerKey = normalizeMaterielName(input.headerName);
  if (!headerKey) return [];
  const catalogIndex = input.catalog ? buildCatalogIndex(input.catalog) : null;
  const matchesHeader = (materielName: string): boolean =>
    normalizeMaterielName(materielName) === headerKey ||
    (catalogIndex !== null &&
      materielNamesCompatible(input.headerName, materielName, catalogIndex));

  const baselineByTeam = new Map<string, number>();
  const baselineByTeamMateriel = new Map<string, number>();
  for (const allocation of input.loanAllocations) {
    if (!allocation.teamId || !(allocation.quantity > 0)) continue;
    if (allocation.materielId) {
      const key = `${allocation.teamId}::${allocation.materielId}`;
      baselineByTeamMateriel.set(
        key,
        (baselineByTeamMateriel.get(key) ?? 0) + allocation.quantity,
      );
    } else {
      baselineByTeam.set(
        allocation.teamId,
        (baselineByTeam.get(allocation.teamId) ?? 0) + allocation.quantity,
      );
    }
  }

  const byTeam = new Map<string, HeaderTeamAvailability>();
  for (const team of input.teams) {
    // Candidats par matériel : les disponibles d'abord, les items de prêt
    // non disponibles ensuite (disponibilité 0, même convention que la
    // modale unifiée).
    const candidates = new Map<
      string,
      { totalQty: number; availableForPeriod: number }
    >();
    for (const materiel of team.availableMateriels) {
      if (!matchesHeader(materiel.materielName)) continue;
      const existing = candidates.get(materiel.materielId);
      if (existing) {
        existing.totalQty += materiel.totalQty;
        existing.availableForPeriod += materiel.availableForPeriod;
      } else {
        candidates.set(materiel.materielId, {
          totalQty: materiel.totalQty,
          availableForPeriod: materiel.availableForPeriod,
        });
      }
    }
    for (const item of team.loanItems ?? []) {
      if (candidates.has(item.materielId)) continue;
      if (!matchesHeader(item.materielName)) continue;
      candidates.set(item.materielId, {
        totalQty: item.totalQty,
        availableForPeriod: 0,
      });
    }
    if (candidates.size === 0) continue;

    let availableForPeriod = 0;
    let totalQty = 0;
    let reservedBaseline = baselineByTeam.get(team.teamId) ?? 0;
    for (const [materielId, candidate] of candidates) {
      availableForPeriod += candidate.availableForPeriod;
      totalQty += candidate.totalQty;
      reservedBaseline +=
        baselineByTeamMateriel.get(`${team.teamId}::${materielId}`) ?? 0;
    }

    const dispoRelative = availableForPeriod + reservedBaseline;
    if (dispoRelative <= 0) continue;

    const existing = byTeam.get(team.teamId);
    if (existing) {
      existing.availableForPeriod += availableForPeriod;
      existing.totalQty += totalQty;
      existing.reservedBaseline += reservedBaseline;
      existing.dispoRelative =
        existing.availableForPeriod + existing.reservedBaseline;
    } else {
      byTeam.set(team.teamId, {
        teamId: team.teamId,
        teamName: team.teamName,
        availableForPeriod,
        totalQty,
        dispoRelative,
        reservedBaseline,
      });
    }
  }

  return Array.from(byTeam.values()).filter(
    (availability) => availability.dispoRelative > 0,
  );
}
