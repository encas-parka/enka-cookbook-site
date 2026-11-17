/**
 * db-sync — refus d'authentification du transport realtime
 * (ADR 0011 — superviseur unique)
 *
 * PocketBase fige l'auth du client au moment de la souscription : après un
 * changement d'identité, une nouvelle soumission sur le même `clientId` est
 * refusée en `403` (`isSameAuth`). Ce n'est ni une expiration de session ni
 * une panne : c'est un désaccord entre la socket et l'auth courante, que le
 * superviseur résorbe par `reset("auth-mismatch")` puis une réconciliation.
 *
 * `pb-collection` classe ce rejet en `RealtimeAuthMismatchError` pour que
 * `lastError()` et le diagnostic du superviseur le nomment ; le signal de
 * récupération est l'issue du lot elle-même (`onSessionRealtimeAuthMismatch`
 * dans le foyer de session), pas un canal d'écoute séparé. Pas de
 * rechargement forcé, pas de boucle : un seul épisode de récupération par
 * session.
 *
 * @module db-sync/realtime-auth-mismatch
 */

/** Rejet de souscription/renouvellement dû à une auth realtime figée (403). */
export class RealtimeAuthMismatchError extends Error {
  /** Erreur d'origine du SDK, conservée pour le diagnostic. */
  readonly originalError: unknown;

  constructor(originalError: unknown) {
    super(
      "Realtime auth mismatch (403) — la session SSE ne correspond plus à l'identité du client",
    );
    this.name = "RealtimeAuthMismatchError";
    this.originalError = originalError;
  }
}

/** Vrai pour le refus `403` que PocketBase renvoie sur `isSameAuth`. */
export function isForbiddenRealtimeError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return status === 403;
}
