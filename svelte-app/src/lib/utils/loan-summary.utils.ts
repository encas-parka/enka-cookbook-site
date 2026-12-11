/**
 * Synthèse des prêts pour les dashboards : fenêtre active (en cours puis à
 * venir) et retours en retard, pour une équipe (`getTeamLoanHighlights`,
 * listes séparées) ou toutes les équipes d'un utilisateur
 * (`getUserLoanHighlights`, liste unique priorisée et plafonnée).
 *
 * Les dates de prêt sont des jours (`YYYY-MM-DD`). La comparaison se fait
 * sur le jour local (`todayInputDate`) : un prêt qui se termine aujourd'hui
 * reste en cours, il ne bascule en retard qu'au jour suivant.
 */
import {
  formatDateDayMonthShort,
  toInputDate,
  todayInputDate,
} from "./date-helpers";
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

function sortOverdue(a: TeamLoanHighlight, b: TeamLoanHighlight): number {
  const byEnd = compareDay(
    toInputDate(a.loan.endDate),
    toInputDate(b.loan.endDate),
  );
  return byEnd !== 0
    ? byEnd
    : compareDay(toInputDate(a.loan.startDate), toInputDate(b.loan.startDate));
}

/**
 * Classe un prêt vivant dans la synthèse dashboard, ou `null` hors fenêtre.
 *
 * Un prêt `asked` échu n'est pas un retard : la réservation n'a jamais été
 * confirmée. Seul `accepted` au-delà de sa date de fin est `overdue`.
 */
function classifyLoan(
  loan: EnrichedMaterielLoan,
  today: string,
): TeamLoanHighlight | null {
  if (!loan.status || !ACTIVE_STATUSES.has(loan.status)) return null;

  const startDay = toInputDate(loan.startDate);
  const endDay = toInputDate(loan.endDate);
  if (!startDay || !endDay) return null;

  if (endDay < today) {
    return loan.status === "accepted" ? { loan, state: "overdue" } : null;
  }

  return { loan, state: startDay > today ? "upcoming" : "current" };
}

/**
 * Sépare les prêts d'une équipe entre fenêtre active et retours en retard.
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
    const highlight = classifyLoan(loan, today);
    if (!highlight) continue;
    if (highlight.state === "overdue") overdue.push(highlight);
    else active.push(highlight);
  }

  active.sort(sortActive);
  overdue.sort(sortOverdue);

  return {
    active: active.slice(0, activeLimit),
    overdue: overdue.slice(0, overdueLimit),
    activeCount: active.length,
    overdueCount: overdue.length,
  };
}

export interface UserLoanHighlights {
  /** Retards, puis en cours, puis à venir, plafonné à `limit`. */
  highlights: TeamLoanHighlight[];
  /** Total avant plafonnement. */
  totalCount: number;
}

const STATE_RANK: Record<TeamLoanHighlightState, number> = {
  overdue: 0,
  current: 1,
  upcoming: 2,
};

/**
 * Réservations des équipes d'un utilisateur en une seule liste priorisée :
 * retards d'abord, puis en cours, puis à venir (tri interne aux états repris
 * de `getTeamLoanHighlights`), plafonnée à `limit`.
 */
export function getUserLoanHighlights(
  loans: readonly EnrichedMaterielLoan[],
  teamIds: readonly string[],
  options: { today?: string; limit?: number } = {},
): UserLoanHighlights {
  const today = options.today ?? todayInputDate();
  const limit = Math.max(0, options.limit ?? 7);
  const teamSet = new Set(teamIds);
  const highlights: TeamLoanHighlight[] = [];

  for (const loan of loans) {
    if (!loan.ownerId || !teamSet.has(loan.ownerId)) continue;
    const highlight = classifyLoan(loan, today);
    if (highlight) highlights.push(highlight);
  }

  highlights.sort((a, b) => {
    const byState = STATE_RANK[a.state] - STATE_RANK[b.state];
    if (byState !== 0) return byState;
    return a.state === "overdue" ? sortOverdue(a, b) : sortActive(a, b);
  });

  return {
    highlights: highlights.slice(0, limit),
    totalCount: highlights.length,
  };
}

/** Période d'un prêt en jours courts (`5 – 7 janv.`), repli explicite. */
export function formatLoanPeriod(loan: EnrichedMaterielLoan): string {
  const start = formatDateDayMonthShort(loan.startDate);
  const end = formatDateDayMonthShort(loan.endDate);
  if (!start && !end) return "Dates non renseignées";
  if (!start) return end;
  if (!end || start === end) return start;
  return `${start} – ${end}`;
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
