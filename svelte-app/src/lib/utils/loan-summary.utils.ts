/**
 * Synthèse des prêts d'une équipe pour le dashboard : fenêtre active
 * (en cours puis à venir) et retours en retard.
 *
 * Les dates de prêt sont des jours (`YYYY-MM-DD`). La comparaison se fait
 * sur le jour local (`todayInputDate`) : un prêt qui se termine aujourd'hui
 * reste en cours, il ne bascule en retard qu'au jour suivant.
 */
import { toInputDate, todayInputDate } from "./date-helpers";
import type {
  EnrichedMaterielLoan,
  MaterielLoanItem,
} from "$lib/types/materiel.types";

export type TeamLoanHighlightState = "current" | "upcoming" | "overdue";

export interface TeamLoanHighlight {
  loan: EnrichedMaterielLoan;
  state: TeamLoanHighlightState;
}

export interface TeamLoanHighlights {
  /** En cours puis à venir, plafonné à `activeLimit`. */
  active: TeamLoanHighlight[];
  /** Retours attendus dépassés, plafonné à `overdueLimit`. */
  overdue: TeamLoanHighlight[];
  /** Totaux avant plafonnement, pour les liens « voir les autres ». */
  activeCount: number;
  overdueCount: number;
}

/** Statuts d'un prêt encore vivant (une demande non confirmée incluse). */
const ACTIVE_STATUSES: ReadonlySet<string> = new Set(["asked", "accepted"]);

function compareDay(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortActive(a: TeamLoanHighlight, b: TeamLoanHighlight): number {
  if (a.state !== b.state) return a.state === "current" ? -1 : 1;

  const aPrimary = toInputDate(
    a.state === "current" ? a.loan.endDate : a.loan.startDate,
  );
  const bPrimary = toInputDate(
    b.state === "current" ? b.loan.endDate : b.loan.startDate,
  );
  const byPrimary = compareDay(aPrimary, bPrimary);
  if (byPrimary !== 0) return byPrimary;

  const aSecondary = toInputDate(
    a.state === "current" ? a.loan.startDate : a.loan.endDate,
  );
  const bSecondary = toInputDate(
    b.state === "current" ? b.loan.startDate : b.loan.endDate,
  );
  return compareDay(aSecondary, bSecondary);
}

/**
 * Sépare les prêts d'une équipe entre fenêtre active et retours en retard.
 *
 * Un prêt `asked` échu n'est pas un retard : la réservation n'a jamais été
 * confirmée. Seul `accepted` au-delà de sa date de fin entre dans `overdue`.
 */
export function getTeamLoanHighlights(
  loans: readonly EnrichedMaterielLoan[],
  teamId: string,
  options: {
    today?: string;
    activeLimit?: number;
    overdueLimit?: number;
  } = {},
): TeamLoanHighlights {
  const today = options.today ?? todayInputDate();
  const activeLimit = options.activeLimit ?? 3;
  const overdueLimit = options.overdueLimit ?? 2;
  const active: TeamLoanHighlight[] = [];
  const overdue: TeamLoanHighlight[] = [];

  for (const loan of loans) {
    if (loan.ownerId !== teamId) continue;
    if (!loan.status || !ACTIVE_STATUSES.has(loan.status)) continue;

    const startDay = toInputDate(loan.startDate);
    const endDay = toInputDate(loan.endDate);
    if (!startDay || !endDay) continue;

    if (endDay < today) {
      if (loan.status === "accepted") {
        overdue.push({ loan, state: "overdue" });
      }
      continue;
    }

    active.push({
      loan,
      state: startDay > today ? "upcoming" : "current",
    });
  }

  active.sort(sortActive);
  overdue.sort((a, b) => {
    const byEnd = compareDay(
      toInputDate(a.loan.endDate),
      toInputDate(b.loan.endDate),
    );
    return byEnd !== 0
      ? byEnd
      : compareDay(
          toInputDate(a.loan.startDate),
          toInputDate(b.loan.startDate),
        );
  });

  return {
    active: active.slice(0, activeLimit),
    overdue: overdue.slice(0, overdueLimit),
    activeCount: active.length,
    overdueCount: overdue.length,
  };
}

/** Résumé court des lignes d'un prêt (`4 × Assiettes · +2`). */
export function summarizeLoanItems(
  items: readonly MaterielLoanItem[],
  visible = 2,
): string {
  if (items.length === 0) return "Matériel non renseigné";

  const limit = Math.max(0, visible);
  const shown = items
    .slice(0, limit)
    .map((item) =>
      item.quantity > 1
        ? `${item.quantity} × ${item.materielName}`
        : item.materielName,
    );
  const hidden = items.length - shown.length;

  return hidden > 0 ? `${shown.join(" · ")} · +${hidden}` : shown.join(" · ");
}
