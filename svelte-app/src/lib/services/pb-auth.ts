/**
 * pb-auth — PocketBase Authentication Service
 *
 * PocketBase SDK gère le stockage du token JWT dans localStorage
 * automatiquement via `pb.authStore`.
 */

import { isAuthRefusal, notifyAuthRefusal } from "$lib/db-sync/auth-refusal";
import { pb } from "$lib/db-sync/pb-sync";
import { lookupUserByEmail } from "./pb-users";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Utilisateur authentifié normalisé (format Appwrite-compatible).
 * Seuls les champs utilisés par le codebase sont exposés.
 */
export interface PBAuthUser {
  id: string;
  name: string;
  email: string;
  /** Reflète `users.verified` de PocketBase (bannière « email non vérifié »). */
  emailVerification: boolean;
  /**
   * Préférence de résumé quotidien des avis (`users.notifyRecipeReviews`).
   * Portée par le record de session : la page compte l'affiche sans fetch.
   */
  notifyRecipeReviews: boolean;
  /**
   * Opt-in des nouvelles demandes de contact des équipes
   * (`users.notifyContactRequests`). Les responsables de l'équipe sont
   * notifiés dans tous les cas ; ce champ étend la notification aux membres.
   */
  notifyContactRequests: boolean;
  /**
   * Opt-out des campagnes d'emails (`users.mailingOptOut`). Porté par le
   * record de session : la page compte l'affiche sans fetch supplémentaire.
   */
  mailingOptOut: boolean;
  /**
   * Favoris personnels (ids de recettes) portés par le record `users`.
   * Donnée d'identité hors moteur de sync : source = `pb.authStore.record`.
   * Optionnel car absent d'un record antérieur à la migration.
   */
  favorites?: string[];
  /**
   * `true` quand l'utilisateur ne connaît pas de mot de passe valide (compte
   * migré depuis Appwrite, ou connexion par code sans mot de passe choisi).
   * La page compte l'adapte ; une connexion OTP ne l'efface pas.
   */
  passwordResetRequired: boolean;
}

// =============================================================================
// NORMALIZATION
// =============================================================================

/**
 * Normalise un RecordModel PocketBase en PBAuthUser.
 */
function normalizeUser(record: Record<string, unknown>): PBAuthUser {
  return {
    id: record.id as string,
    name: (record.name as string) || (record.username as string) || "",
    email: (record.email as string) || "",
    // PocketBase expose `verified` — `emailVerification` est le champ Appwrite
    // (toujours undefined en PB → bannière « email non vérifié » pour tous)
    emailVerification: Boolean(record.verified),
    // Absent d'un record antérieur à la migration : le défaut du schéma est
    // `false`, la valeur affichée est donc juste sans fetch supplémentaire.
    notifyRecipeReviews: Boolean(record.notifyRecipeReviews),
    // Absent d'un record antérieur à la migration : le défaut du schéma est
    // `false` (opt-in : seuls les responsables sont notifiés sans préférence).
    notifyContactRequests: Boolean(record.notifyContactRequests),
    // Absent d'un record antérieur à la migration : le défaut du schéma est
    // `false`, donc l'absence vaut « pas d'opt-out ».
    mailingOptOut: Boolean(record.mailingOptOut),
    favorites: Array.isArray(record.favorites)
      ? (record.favorites as string[])
      : undefined,
    // Absent d'un record antérieur à la migration : le schéma PB a `false`
    // par défaut, donc l'absence vaut « mot de passe connu ».
    passwordResetRequired: Boolean(record.passwordResetRequired),
  };
}

// =============================================================================
// AUTH API
// =============================================================================

/**
 * Récupère l'utilisateur actuellement authentifié (depuis pb.authStore).
 * Retourne null si aucun record n'est présent.
 *
 * Un token localement expiré conserve son identité :
 * le record est retourné même quand `authStore.isValid` est false. C'est ce
 * qui remplace le downgrade visiteur silencieux de l'ancien `isValid &&
 * record` — au boot, l'identité et le cache sont conservés, puis le refresh
 * proactif de l'orchestrateur tranche (refus serveur 401/400 → statut
 * « expired » + modale de réauth ; échec réseau → « unreachable »).
 */
export function getCurrentUser(): PBAuthUser | null {
  if (pb.authStore.record) {
    return normalizeUser(pb.authStore.record);
  }
  return null;
}

/**
 * Refresh proactif du token : rotation serveur, le SDK sauve la nouvelle
 * session dans l'authStore (onAuthChange même identité → re-scope no-op).
 * Rejette avec une ClientResponseError 401/400 si le serveur refuse le
 * token (expiré/invalidé), status 0 si le réseau est coupé.
 */
export async function refreshAuthToken(): Promise<void> {
  const captured = pb.authStore?.token;
  try {
    await pb.collection("users").authRefresh();
  } catch (err) {
    // Un 401 passe déjà par `pb.afterSend` ; le 400 d'`authRefresh` (token
    // mort) n'est pas classé refus par `afterSend` et n'est couvert qu'ici.
    // Un jeton déjà remplacé (re-login ou refresh concurrent) rend le refus
    // caduc : ne pas annoncer « expired » pour l'ancienne session.
    if (isAuthRefusal(err, "authRefresh") && pb.authStore?.token === captured) {
      notifyAuthRefusal(err);
    }
    throw err;
  }
}

/**
 * Connexion par email + mot de passe.
 * Le token JWT est automatiquement stocké dans pb.authStore (localStorage).
 */
export async function loginWithPassword(
  email: string,
  password: string,
): Promise<PBAuthUser> {
  const result = await pb.collection("users").authWithPassword(email, password);
  return normalizeUser(result.record);
}

/**
 * Inscription + connexion automatique.
 * PocketBase n'a pas d'étape "create" puis "session" séparée — on crée
 * l'utilisateur puis on le connecte immédiatement.
 */
export async function register(
  name: string,
  email: string,
  password: string,
): Promise<PBAuthUser> {
  // 1. Créer l'utilisateur
  await pb.collection("users").create({
    email,
    password,
    passwordConfirm: password,
    name,
  });

  // 2. Connecter immédiatement
  return loginWithPassword(email, password);
}

/**
 * Déconnexion : efface le token JWT du authStore.
 * Le SDK PocketBase nettoie automatiquement le localStorage.
 */
export function logout(): void {
  pb.authStore.clear();
}

/**
 * Demande de réinitialisation de mot de passe.
 * Envoie un email avec un lien de reset via le template PocketBase configuré.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  await pb.collection("users").requestPasswordReset(email);
}

/**
 * Demande un code de connexion à usage unique (OTP) pour `email`.
 *
 * Retourne l'identifiant de la demande (`otpId`), exigé par `authWithOTP`. En
 * cas d'email inconnu, PocketBase répond normalement et renvoie un `otpId`
 * factice : l'anti-énumération est côté serveur, rien à filtrer ici.
 */
export async function requestOTP(email: string): Promise<string> {
  const { otpId } = await pb.collection("users").requestOTP(email);
  return otpId;
}

/**
 * Ouvre une session à partir d'un code OTP et de l'`otpId` rendu par
 * `requestOTP`. Le SDK stocke le token dans `pb.authStore`, comme pour
 * `loginWithPassword`.
 */
export async function authWithOTP(
  otpId: string,
  code: string,
): Promise<PBAuthUser> {
  const result = await pb.collection("users").authWithOTP(otpId, code);
  return normalizeUser(result.record);
}

/**
 * Vérifie si l'email existe déjà.
 * Passe par la route serveur /api/enka/lookup-user (match exact) — la listRule
 * users (`id = @request.auth.id`) bloque la recherche directe.
 * Nécessite une session active (la route exige l'auth) : hors session, retourne
 * false. Côté inscription, le doublon est volontairement détecté par le 400 PB
 * (validation_not_unique) mappé dans AuthModal — pas d'énumération d'emails
 * pré-authentifiés.
 */
export async function emailExists(email: string): Promise<boolean> {
  try {
    return (await lookupUserByEmail(email)) !== null;
  } catch {
    return false;
  }
}

/**
 * Lit l'email porté par un token de réinitialisation de mot de passe.
 *
 * PocketBase embarque `email` dans les claims de ce token — son propre
 * dashboard s'en sert pour afficher le compte concerné — mais ce n'est pas un
 * contrat public : toute anomalie rend `null` et l'appelant se rabat sur une
 * saisie manuelle.
 */
export function readResetTokenEmail(token: string): string | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;

    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as {
      email?: unknown;
    };

    return typeof claims.email === "string" && claims.email
      ? claims.email
      : null;
  } catch {
    return null;
  }
}

// =============================================================================
// COMPTE — vérification email, mot de passe, profil
// =============================================================================

/**
 * Identité de session pour les opérations compte. Ces routes n'ont de sens
 * qu'authentifié : l'invariant est porté ici plutôt que par un `!` côté UI.
 */
function requireCurrentUser(): { id: string; email: string } {
  const record = pb.authStore.record;
  if (!record?.id || !record.email) {
    throw new Error("Utilisateur non authentifié");
  }
  return { id: record.id, email: record.email };
}

/**
 * Renvoie l'email de vérification pour l'utilisateur courant — la session
 * porte l'identité, l'UI n'a pas à lire l'email du authStore elle-même.
 */
export async function requestVerification(): Promise<void> {
  const { email } = requireCurrentUser();
  await pb.collection("users").requestVerification(email);
}

/**
 * Confirme l'email de l'utilisateur porté par le token reçu par email.
 */
export async function confirmVerification(token: string): Promise<void> {
  await pb.collection("users").confirmVerification(token);
}

/**
 * Finalise une réinitialisation de mot de passe (flux « lien oublié »).
 * PocketBase exige `password` et `passwordConfirm` : le formulaire a déjà
 * validé l'égalité, le service fige cette duplication.
 */
export async function confirmPasswordReset(
  token: string,
  newPassword: string,
): Promise<void> {
  await pb
    .collection("users")
    .confirmPasswordReset(token, newPassword, newPassword);
}

/**
 * Changement de mot de passe en session (page compte). La session reste
 * valide — PocketBase n'invalide pas le token courant sur un update.
 */
export async function changePassword(
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  const { id } = requireCurrentUser();
  await pb.collection("users").update(id, {
    oldPassword,
    password: newPassword,
    passwordConfirm: newPassword,
  });
}

/**
 * Mise à jour du nom d'utilisateur (page compte). Le nom est normalisé
 * (trim) par l'appelant.
 */
export async function updateUserName(name: string): Promise<void> {
  const { id } = requireCurrentUser();
  await pb.collection("users").update(id, { name });
}

/**
 * Active ou désactive le résumé quotidien des avis sur ses recettes.
 *
 * Le curseur `recipeReviewsNotifiedAt` est remis à maintenant : sans cela,
 * réactiver la préférence ferait rattraper à l'auteur tous les avis créés
 * pendant la désactivation (et la désactivation en laisserait un lot en attente).
 */
export async function updateReviewNotifications(
  enabled: boolean,
): Promise<void> {
  const { id } = requireCurrentUser();
  await pb.collection("users").update(id, {
    notifyRecipeReviews: enabled,
    recipeReviewsNotifiedAt: new Date().toISOString(),
  });
}

/**
 * Active ou désactive l'opt-in des demandes de contact des équipes.
 *
 * Les responsables de l'équipe sont notifiés dans tous les cas ; ce champ
 * n'étend la notification qu'aux membres. Aucun curseur : chaque demande
 * notifie au moment de sa réception.
 */
export async function updateContactNotifications(
  enabled: boolean,
): Promise<void> {
  const { id } = requireCurrentUser();
  await pb.collection("users").update(id, { notifyContactRequests: enabled });
}

/**
 * Active ou désactive l'opt-out des campagnes d'emails.
 *
 * Le hook de `mailings` lit ce champ sur `users` au moment de résoudre
 * l'audience : un compte opt-out est exclu même s'il appartient à un groupe
 * ciblé. Aucun curseur à remettre à zéro ici.
 */
export async function updateMailingOptOut(optOut: boolean): Promise<void> {
  const { id } = requireCurrentUser();
  await pb.collection("users").update(id, { mailingOptOut: optOut });
}

/** Clé localStorage où le SDK PocketBase persiste la session. */
export const PB_AUTH_STORAGE_KEY = "pocketbase_auth";

/**
 * Écoute les changements d'authentification (login/logout).
 * Retourne une fonction de désabonnement.
 */
export function onAuthChange(
  callback: (user: PBAuthUser | null) => void,
): () => void {
  return pb.authStore.onChange((_token, record) => {
    if (record) {
      callback(normalizeUser(record));
    } else {
      callback(null);
    }
  });
}
