/**
 * Politique d'édition et d'annulation emprunteur côté SPA — miroir de la
 * décision serveur (`pocketbase/pb_hooks/lib/borrower-loan-edit.js`).
 *
 * Fenêtres au jour calendaire local (`todayInputDate`), alignées sur la
 * politique membre avant/au jour de début puis restreintes :
 *   - `asked` → dates, items et note éditables, annulation possible ;
 *   - `accepted` avant le jour de début → idem ;
 *   - `accepted` le jour de début → `endDate` et `materiels` seuls,
 *     annulation encore possible ;
 *   - `accepted` après le jour de début, terminal ou retourné → aucun champ
 *     éditable ;
 *   - annulation : actif → `asked` ou `accepted` jusqu'au jour de début
 *     inclus ; révoqué → `accepted` seulement, même fenêtre.
 *
 * Sert la visibilité des actions dans l'Espace emprunteur ; le serveur reste
 * l'autorité.
 */
import { isTerminalLoanStatus } from "$lib/utils/loan-lifecycle";
import { todayInputDate } from "$lib/utils/date-helpers";

export interface BorrowerLoanPolicyInput {
  status?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  returnedAt?: string | null;
}

export interface BorrowerLoanPolicy {
  canEditStartDate: boolean;
  canEditEndDate: boolean;
  canEditItems: boolean;
  canEditNotes: boolean;
  canCancel: boolean;
  canEditAny: boolean;
}

export type BorrowerAccessStatus = "active" | "revoked";

function emptyPolicy(): BorrowerLoanPolicy {
  return {
    canEditStartDate: false,
    canEditEndDate: false,
    canEditItems: false,
    canEditNotes: false,
    canCancel: false,
    canEditAny: false,
  };
}

function fullPolicy(): BorrowerLoanPolicy {
  return {
    canEditStartDate: true,
    canEditEndDate: true,
    canEditItems: true,
    canEditNotes: true,
    canCancel: true,
    canEditAny: true,
  };
}

function validDay(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return "";
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function isClosedLoan(loan: BorrowerLoanPolicyInput): boolean {
  if (isTerminalLoanStatus(loan.status ?? null)) return true;
  return typeof loan.returnedAt === "string" && loan.returnedAt !== "";
}

/**
 * Fenêtre d'édition emprunteur au jour local de `now`.
 */
export function getBorrowerLoanEditPolicy(
  loan: BorrowerLoanPolicyInput,
  now: Date = new Date(),
): BorrowerLoanPolicy {
  const today = todayInputDate(now);
  if (isClosedLoan(loan)) return emptyPolicy();

  const status = loan.status ?? "";
  if (status === "asked") return fullPolicy();
  if (status !== "accepted") return emptyPolicy();

  const start = validDay(loan.startDate);
  const end = validDay(loan.endDate);
  if (!start) {
    const late = !!end && today > end;
    return late ? emptyPolicy() : fullPolicy();
  }
  if (today < start) return fullPolicy();
  if (today === start) {
    return {
      canEditStartDate: false,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: false,
      canCancel: true,
      canEditAny: true,
    };
  }
  return emptyPolicy();
}

/**
 * Annulation autorisée pour ce prêt et ce statut d'accès emprunteur.
 */
export function canCancelBorrowerLoan(
  loan: BorrowerLoanPolicyInput,
  borrowerStatus: BorrowerAccessStatus,
  now: Date = new Date(),
): boolean {
  const policy = getBorrowerLoanEditPolicy(loan, now);
  if (borrowerStatus === "active") return policy.canCancel;
  if (borrowerStatus === "revoked") {
    return loan.status === "accepted" && policy.canCancel;
  }
  return false;
}

/**
 * Déclaration de retour autorisée pour ce prêt : réglage `allowBorrowerReturn`
 * de l'équipe actif, prêt `accepted` non retourné (emprunteur actif ou
 * révoqué). Miroir de `canReturnLoan` de la lib serveur.
 */
export function canReturnBorrowerLoan(
  loan: BorrowerLoanPolicyInput,
  allowBorrowerReturn: boolean,
): boolean {
  if (allowBorrowerReturn !== true) return false;
  if (isClosedLoan(loan)) return false;
  return loan.status === "accepted";
}

/**
 * Politique complète pour l'UI : édition seulement pour un emprunteur actif,
 * annulation selon le statut d'accès.
 */
export function getBorrowerLoanPolicy(
  loan: BorrowerLoanPolicyInput,
  borrowerStatus: BorrowerAccessStatus,
  now: Date = new Date(),
): BorrowerLoanPolicy {
  const canCancel = canCancelBorrowerLoan(loan, borrowerStatus, now);
  if (borrowerStatus === "revoked") {
    return { ...emptyPolicy(), canCancel };
  }
  const policy = getBorrowerLoanEditPolicy(loan, now);
  return { ...policy, canCancel };
}
