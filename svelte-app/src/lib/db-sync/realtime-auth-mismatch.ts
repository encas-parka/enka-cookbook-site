/**
 * db-sync — refus d'authentification du transport realtime (ADR 0007 §8)
 *
 * PocketBase fige l'auth du client au moment de la souscription : après un
 * changement d'identité, une nouvelle soumission sur le même `clientId` est
 * refusée en `403` (`isSameAuth`). Ce n'est ni une expiration de session ni
 * une panne : c'est un désaccord entre la socket et l'auth courante, que la
 * fermeture du transport (`pb.realtime.unsubscribe()`) puis un ré-armement
 * résorbent en une seule tentative.
 *
 * `pb-collection` classe ces rejets en `RealtimeAuthMismatchError` et l'expose
 * par `lastError()` ; le même rejet est signalé au listener unique de la lib
 * (l'orchestrateur de session), qui possède la récupération bornée. Pas de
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

/** Erreur de rejet d'établissement classée comme désaccord d'identité. */
export function isRealtimeAuthMismatch(
  err: unknown,
): err is RealtimeAuthMismatchError {
  return err instanceof RealtimeAuthMismatchError;
}

type RealtimeAuthMismatchListener = (error: RealtimeAuthMismatchError) => void;

/**
 * Un seul consommateur (l'orchestrateur de session, singleton en production) :
 * un dernier abonné gagne, pour qu'une instance de test remplace proprement la
 * précédente.
 */
let listener: RealtimeAuthMismatchListener | null = null;

/** Installe (ou retire avec `null`) le consommateur de la récupération bornée. */
export function setRealtimeAuthMismatchListener(
  next: RealtimeAuthMismatchListener | null,
): void {
  listener = next;
}

/** Appelé par `pb-collection` — jamais par les stores. */
export function reportRealtimeAuthMismatch(
  error: RealtimeAuthMismatchError,
): void {
  listener?.(error);
}
