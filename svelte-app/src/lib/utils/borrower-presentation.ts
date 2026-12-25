/**
 * Présentations pures de l'Espace emprunteur et de l'onglet « Emprunteurs » :
 * libellés de lignes, de dates, de sources et de phases, sans état ni DOM.
 */
import type {
  BorrowerInviteOutcome,
  BorrowerLine,
} from "$lib/services/pb-borrowers-owner";
import type { BorrowerSpaceLoan } from "$lib/services/pb-borrowers-space";
import { getLoanPhase } from "./loan-lifecycle";
import { getLoanPhaseLabel } from "./materiel.utils";

/** Champs d'un prêt emprunteur nécessaires au calcul de sa phase. */
type LoanPhaseSubject = Pick<
  BorrowerSpaceLoan,
  | "id"
  | "status"
  | "startDate"
  | "endDate"
  | "expectedReturnDate"
  | "returnedAt"
>;

export function lineName(line: BorrowerLine): string {
  return line.userName || line.user;
}

export function formatDay(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

export function lineDates(line: BorrowerLine): string {
  const parts = [`Depuis le ${formatDay(line.created)}`];
  if (line.status === "revoked" && line.revokedAt) {
    parts.push(`révoqué le ${formatDay(line.revokedAt)}`);
  }
  return parts.join(" — ");
}

/**
 * Présentation unique de chaque issue d'invitation : libellé affiché et
 * classe de badge. La table est exhaustive sur `BorrowerInviteOutcome`.
 */
const OUTCOME_PRESENTATION: Record<
  BorrowerInviteOutcome,
  { label: string; badgeClass: string }
> = {
  not_found: { label: "Compte introuvable", badgeClass: "badge-error" },
  already_member: { label: "Déjà membre", badgeClass: "badge-ghost" },
  already_borrower: { label: "Déjà emprunteur", badgeClass: "badge-ghost" },
  reactivated: { label: "Réactivé", badgeClass: "badge-success" },
  invited: { label: "Invité", badgeClass: "badge-success" },
};

export function outcomeBadgeClass(outcome: BorrowerInviteOutcome): string {
  return OUTCOME_PRESENTATION[outcome].badgeClass;
}

export function sourceLabel(line: BorrowerLine): string {
  return line.source === "invitation"
    ? "Invitation d'un responsable"
    : "Lien emprunteur";
}

export function outcomeLabel(outcome: BorrowerInviteOutcome): string {
  return OUTCOME_PRESENTATION[outcome].label;
}

export function loanPhaseLabel(
  loan: LoanPhaseSubject,
  now: Date = new Date(),
): string {
  return getLoanPhaseLabel(
    getLoanPhase(
      {
        id: loan.id,
        status: loan.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
        expectedReturnDate: loan.expectedReturnDate,
        returnedAt: loan.returnedAt,
      },
      now,
    ),
  );
}

export function loanItemsLabel(
  loan: Pick<BorrowerSpaceLoan, "materiels">,
): string {
  return loan.materiels
    .map((item) => `${item.materielName} ×${item.quantity}`)
    .join(", ");
}
