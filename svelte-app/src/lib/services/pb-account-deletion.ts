/**
 * Suppression de compte — parcours UI (lot 2, ADR 0014).
 *
 * Consomme le contrat serveur livré en lot 1 (aucune règle métier ici) :
 *  - GET /api/enka/account-deletion-audit → { blockers, warnings },
 *    entrées { kind, id, label } prêtes à afficher ;
 *  - DELETE /api/collections/users/records/{id} → 204 (supprimé),
 *    400 (refus métier, `message` nomme prêts et équipes),
 *    404 (compte déjà parti) ;
 *  - PATCH /api/collections/teams/records/{id} { owners } — écriture
 *    normale, `teams-owners-guard` valide côté serveur.
 *
 * Le refus reste autoritaire au serveur (`onRecordDelete`) : la modale
 * n'affiche que l'audit, elle ne recalcule aucun bloqueur.
 */

import { pb } from "$lib/db-sync/pb-sync";
import { globalState } from "$lib/stores/GlobalState.svelte";
import type { TeamsRecord } from "$lib/types/pb-generated";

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
 * Désigne le successeur d'une équipe avant la suppression du compte.
 * Rejoue le fait avant l'écriture : `owners = [successorId]` seulement si le
 * compte est le dernier owner (le seul cas bloquant) ; ne touche à rien
 * d'autre — `members` reste intact, la sortie du compte est le travail du
 * hook serveur au delete.
 */
export async function designateSuccessor(
  teamId: string,
  successorId: string,
): Promise<void> {
  const userId = globalState.userId;
  if (!userId) return;
  const team = (await pb.collection("teams").getOne(teamId)) as TeamsRecord;
  const owners = team.owners ?? [];
  if (owners.length !== 1 || owners[0] !== userId) return;
  await pb.collection("teams").update(teamId, { owners: [successorId] });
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
