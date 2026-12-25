/**
 * Rappel affiché à la confirmation d'un prêt déposé par un emprunteur
 * d'équipe : critère pur « prêt déposé par un emprunteur » (compte hors
 * membres de l'équipe) et texte du rappel du réglage
 * `allowBorrowerReturn`.
 */
import type { MaterielLoan } from "$lib/types/pb";

export const BORROWER_RETURN_SETTING_NAME =
  "Autoriser les emprunteurs à déclarer un retour";

/** Identité minimale d'un membre d'équipe (`team.members`). */
export interface TeamMemberIdentity {
  id?: string | null;
  userId?: string | null;
}

/**
 * Un prêt est « déposé par un emprunteur » si `borrowerUser` est renseigné
 * et absent des membres de l'équipe. Un prêt d'un membre ou un prêt
 * historique sans `borrowerUser` n'est pas concerné.
 */
export function isBorrowerDepositedLoan(
  loan: Pick<MaterielLoan, "borrowerUser"> | null | undefined,
  members: ReadonlyArray<TeamMemberIdentity> | null | undefined,
): boolean {
  const borrowerUser = loan?.borrowerUser;
  if (typeof borrowerUser !== "string" || borrowerUser.trim() === "") {
    return false;
  }
  return !(members ?? []).some(
    (member) => member.userId === borrowerUser || member.id === borrowerUser,
  );
}

/**
 * Texte du rappel du réglage : nom du réglage, son effet en une phrase et
 * le chemin pour le changer.
 */
export function buildBorrowerAcceptReminder(): string {
  return [
    `Rappel : le réglage « ${BORROWER_RETURN_SETTING_NAME} » de l'équipe est désactivé par défaut ; sans lui, l'emprunteur ne peut pas déclarer lui-même le retour de son emprunt.`,
    "Effet du réglage : activé, l'emprunteur peut déclarer le retour de ses emprunts acceptés (quantités perdues ou cassées, note) ; désactivé, seul un membre de l'équipe peut enregistrer le retour.",
    "Où le changer : onglet « Emprunteurs » des paramètres de l'équipe.",
  ].join("\n\n");
}
