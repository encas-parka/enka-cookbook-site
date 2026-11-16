/**
 * Suppression de compte — parcours UI (lot 2, ADR 0014).
 *
 * Consomme le contrat serveur livré en lot 1 (aucune règle métier ici) :
 *  - GET /api/enka/account-deletion-audit → { blockers, warnings },
 *    entrées { kind, id, label } prêtes à afficher ;
 *  - DELETE /api/collections/users/records/{id} → 204 (supprimé),
 *    400 (refus métier, `message` nomme prêts et équipes),
 *    404 (compte déjà parti).
 *
 * La désignation du successeur d'équipe n'est pas dans ce service : c'est
 * une écriture `teams` ordinaire, portée par le moteur de sync du store
 * (`teamsStore.transferOwnership`, ADR 0012).
 *
 * Le refus reste autoritaire au serveur (`onRecordDelete`) : la modale
 * n'affiche que l'audit, elle ne recalcule aucun bloqueur.
 */

import { pb } from "$lib/db-sync/pb-sync";
import { globalState } from "$lib/stores/GlobalState.svelte";

export type AuditKind =
  "active_loan" | "team_without_successor" | "owned_materiel" | "team_deleted";

export interface AuditEntry {
  kind: AuditKind;
  id: string;
  label: string;
}

export interface DeletionAudit {
  blockers: AuditEntry[];
  warnings: AuditEntry[];
}

/** Lecture avant geste : les bloqueurs et avertissements du compte courant. */
export async function fetchDeletionAudit(): Promise<DeletionAudit> {
  return pb.send<DeletionAudit>("/api/enka/account-deletion-audit", {
    method: "GET",
  });
}

/**
 * Vérifie le mot de passe par un `authWithPassword` dédié. Un succès
 * rafraîchit le token pour la MÊME identité — transition idempotente pour
 * GlobalState (« un refresh de token (même identité) ne purge pas ») : aucun
 * chemin de login ni aucun store d'identité n'est muté par cette vérification.
 * Un échec laisse l'authStore intact.
 */
export async function verifyPassword(password: string): Promise<boolean> {
  const email = globalState.userEmail;
  if (!email) return false;
  try {
    await pb.collection("users").authWithPassword(email, password);
    return true;
  } catch {
    return false;
  }
}

/**
 * Supprime le compte. Sans try/catch : l'appelant distingue 400 (refus
 * métier) / 404 (déjà parti) / autres — les erreurs PocketBase portent
 * `status` (ClientResponseError).
 */
export async function deleteAccount(): Promise<void> {
  const userId = globalState.userId;
  if (!userId) throw new Error("Aucun utilisateur connecté");
  await pb.collection("users").delete(userId);
}
