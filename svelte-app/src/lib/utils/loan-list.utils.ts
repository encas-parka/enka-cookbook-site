/**
 * Logique pure de la liste des réservations : périmètre des filtres, compteurs
 * par phase et tri par urgence. Aucune dépendance Svelte ni store.
 */
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import { toInputDate } from "./date-helpers";
import { getLoanPhase, type LoanPhase } from "./loan-lifecycle";

export interface LoanFilters {
  /** Phases affichées ; les archives sont opt-in. */
  phases: LoanPhase[];
  /** Restreindre aux réservations dont l'utilisateur est responsable. */
  mineOnly: boolean;
  /** Restreindre aux retours avec pertes ou casses. */
  withIssuesOnly: boolean;
}

/** Ordre canonique des phases, du plus urgent au plus ancien. */
export const LOAN_PHASE_ORDER: LoanPhase[] = [
  "late",
  "in_progress",
  "asked",
  "upcoming",
  "returned",
  "canceled",
];

/** Défaut actionnable : tout ce qui demande encore un geste. */
export const DEFAULT_LOAN_FILTERS: LoanFilters = {
  phases: ["asked", "upcoming", "in_progress", "late"],
  mineOnly: false,
  withIssuesOnly: false,
};

export function resetLoanFilters(): LoanFilters {
  return { ...DEFAULT_LOAN_FILTERS, phases: [...DEFAULT_LOAN_FILTERS.phases] };
}

export function isDefaultLoanFilters(filters: LoanFilters): boolean {
  return (
    !filters.mineOnly &&
    !filters.withIssuesOnly &&
    filters.phases.length === DEFAULT_LOAN_FILTERS.phases.length &&
    DEFAULT_LOAN_FILTERS.phases.every((phase) => filters.phases.includes(phase))
  );
}

export function toggleLoanPhase(
  filters: LoanFilters,
  phase: LoanPhase,
): LoanFilters {
  const phases = new Set(filters.phases);
  if (phases.has(phase)) phases.delete(phase);
  else phases.add(phase);
  return {
    ...filters,
    phases: LOAN_PHASE_ORDER.filter((candidate) => phases.has(candidate)),
  };
}

/** Un retour porte-t-il une perte ou une casse déclarée ? */
export function hasLoanIssues(loan: EnrichedMaterielLoan): boolean {
  return loan.materielItems.some(
    (item) => (item.lostQuantity ?? 0) + (item.brokenQuantity ?? 0) > 0,
  );
}

/** Filtres « responsable » et « pertes/casses » — hors sélection de phase. */
export function isLoanInScope(
  loan: EnrichedMaterielLoan,
  filters: LoanFilters,
  userId: string | null,
): boolean {
  if (filters.mineOnly && (!userId || loan.responsibleId !== userId)) {
    return false;
  }
  if (filters.withIssuesOnly && !hasLoanIssues(loan)) return false;
  return true;
}

export function filterLoans(
  loans: EnrichedMaterielLoan[],
  filters: LoanFilters,
  userId: string | null,
  now: Date = new Date(),
): EnrichedMaterielLoan[] {
  return loans.filter(
    (loan) =>
      isLoanInScope(loan, filters, userId) &&
      filters.phases.includes(getLoanPhase(loan, now)),
  );
}

export function countLoansByPhase(
  loans: EnrichedMaterielLoan[],
  now: Date = new Date(),
): Record<LoanPhase, number> {
  const counts: Record<LoanPhase, number> = {
    asked: 0,
    upcoming: 0,
    in_progress: 0,
    late: 0,
    returned: 0,
    canceled: 0,
  };
  for (const loan of loans) {
    counts[getLoanPhase(loan, now)] += 1;
  }
  return counts;
}

/**
 * Tri : rang de statut, puis date de début — croissante pour les statuts actifs
 * (le plus ancien d'abord), décroissante pour les archives (le plus récent
 * d'abord). `asked` est rangé entre le retard et l'en cours.
 */
export function sortLoansByUrgency(
  loans: EnrichedMaterielLoan[],
  now: Date = new Date(),
): EnrichedMaterielLoan[] {
  const rank: Record<LoanPhase, number> = {
    late: 0,
    asked: 1,
    in_progress: 2,
    upcoming: 3,
    returned: 4,
    canceled: 5,
  };

  return [...loans].sort((a, b) => {
    const phaseA = getLoanPhase(a, now);
    const phaseB = getLoanPhase(b, now);
    if (phaseA !== phaseB) return rank[phaseA] - rank[phaseB];

    const keyA = toInputDate(a.startDate) ?? "";
    const keyB = toInputDate(b.startDate) ?? "";
    const descending = phaseA === "returned" || phaseA === "canceled";
    const byKey = descending
      ? keyB.localeCompare(keyA)
      : keyA.localeCompare(keyB);
    return byKey !== 0 ? byKey : a.id.localeCompare(b.id);
  });
}
