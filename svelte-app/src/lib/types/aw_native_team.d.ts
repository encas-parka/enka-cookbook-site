/**
 * Interface pour une équipe native enrichie avec ses membres
 */
export interface EnrichedNativeTeam {
  id: string;
  name: string;
  description: string;
  city: string;
  created: string;
  updated: string;
  members: NativeTeamMember[];
}

/**
 * Interface pour un membre d'une équipe native
 */
export interface NativeTeamMember {
  id: string; // Membership ID
  userId: string; // User ID
  name: string;
  userEmail: string;
  roles: string[]; // Dérivé de `teams.owners` : ["owner"] ou ["member"]
}

/**
 * Résultat d'une invitation groupée
 */
export interface InviteResult {
  sent: string[];
  failed: { email: string; error: string }[];
}

/**
 * Résultat d'une invitation asynchrone (non-bloquante)
 * Retourné immédiatement après le déclenchement de la cloud function
 */
export interface AsyncInviteResult {
  success: boolean;
  executionId?: string;
  message?: string;
}

/**
 * Préférences d'équipe
 */
export interface TeamPrefs {
  description?: string;
  city?: string;
}
