/**
 * État de session — unique propriétaire du statut de session affiché.
 *
 * Trois états (voir `GLOSSARY.md` § État de session) :
 *  - `anonymous` : aucune identité n'est affichée (jamais connecté, ou après
 *    logout / suppression de compte) ;
 *  - `active` : identité affichée et non refusée par le serveur — ne dit rien
 *    de la validité locale du jeton (`pb.authStore.isValid` reste la seule
 *    notion de validité locale ; un jeton localement expiré garde `active`,
 *    le refresh proactif tranche) ;
 *  - `expired` : identité refusée par le serveur, cache et identité conservés
 *    derrière la modale bloquante.
 *
 * Écrivain unique : `SessionCoordinator` (transitions explicites). Les
 * lecteurs lisent ce singleton ou la façade `GlobalState`.
 * Méthodes idempotentes ; `markExpired()` est un no-op en `anonymous` (un
 * visiteur n'a rien à expirer).
 */

export type SessionStatus = "anonymous" | "active" | "expired";

class SessionState {
  #status = $state<SessionStatus>("anonymous");

  get status(): SessionStatus {
    return this.#status;
  }

  markActive(): void {
    if (this.#status !== "active") this.#status = "active";
  }

  markExpired(): void {
    if (this.#status === "anonymous" || this.#status === "expired") return;
    this.#status = "expired";
  }

  markAnonymous(): void {
    if (this.#status !== "anonymous") this.#status = "anonymous";
  }
}

export const sessionState = new SessionState();
