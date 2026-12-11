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

export interface MaterielNeedCatalogInput {
  name: string;
  type: string;
}

export interface MaterielNeedHeaderInput {
  id: string;
  name: string | null;
  type: string | null;
  quantity: number | null;
  /** Apports déjà enregistrés sur ce header, statut déjà résolu par l'appelant. */
  allocations?: readonly MaterielNeedAllocationInput[];
}

/** Un apport enregistré sur un header, préparé par l'appelant (aucun store ici). */
export interface MaterielNeedAllocationInput {
  quantity: number;
  /** Statut résolu : "confirmed" | "to_check" | "to_find". */
  status: string;
  loanId: string | null;
  fromTeamName: string | null;
  /**
   * Le prêt de cet apport est le prêt sélectionné pour une de mes teams :
   * sa couverture est déjà portée par la sous-ligne de réservation.
   */
  isMyTeamLoan: boolean;
}

/** Apport de prêt d'une team étrangère, regroupé par nom de team d'origine. */
export interface MaterielNeedForeignReservation {
  teamName: string;
  quantity: number;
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
  const foreign = new Map<string, number>();
  for (const apport of allocations) {
    if (apport.status === "confirmed") confirmedTotalQty += apport.quantity;
    else if (apport.status === "to_check") toCheckTotalQty += apport.quantity;
    if (!apport.loanId || apport.isMyTeamLoan) continue;
    const teamName = apport.fromTeamName?.trim() || "Réservation externe";
    foreign.set(teamName, (foreign.get(teamName) ?? 0) + apport.quantity);
  }
  return {
    confirmedTotalQty,
    toCheckTotalQty,
    foreignReservations: Array.from(foreign, ([teamName, quantity]) => ({
      teamName,
      quantity,
    })),
  };
}

/** Normalisation d'identité — jamais utilisée pour la recherche floue. */
export function normalizeMaterielName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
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

/** Équipes présentes dans les lignes, pour le filtre combinable. */
export function materielNeedTeams(
  lines: readonly MaterielNeedLine[],
): { teamId: string; teamName: string }[] {
  const teams = new Map<string, string>();
  for (const line of lines) {
    for (const source of line.sources) {
      teams.set(source.teamId, source.teamName);
    }
  }
  return Array.from(teams, ([teamId, teamName]) => ({ teamId, teamName }));
}

/**
 * Filtre exclusif par segment puis équipe (ET logique). Le segment lit
 * `besoinInitial`, jamais la quantité éditée : une ligne ne disparaît pas
 * pendant la saisie. Une équipe ne retient que ses sources réellement
 * disponibles sur la période ou déjà réservées.
 */
export function filterNeedsLines(
  lines: readonly MaterielNeedLine[],
  facets: MaterielNeedsFacets,
): MaterielNeedLine[] {
  return lines.filter((line) => {
    if (facets.segment === "declared" && line.besoinInitial <= 0) return false;
    if (!facets.teamId) return true;
    return line.sources.some(
      (source) =>
        source.teamId === facets.teamId &&
        (source.dispoRelative > 0 || source.reservedBaseline > 0),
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

/** Filtre puis regroupe — la seule forme consommée par la modale. */
export function filterAndGroupNeedsLines(
  lines: readonly MaterielNeedLine[],
  facets: MaterielNeedsFacets,
): MaterielNeedTypeGroup[] {
  return groupNeedsLinesByType(filterNeedsLines(lines, facets));
}

export function buildMaterielNeedLines(
  input: BuildMaterielNeedLinesInput,
): MaterielNeedLine[] {
  const lines: MaterielNeedLine[] = [];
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
    };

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
        };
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

  return lines;
}
