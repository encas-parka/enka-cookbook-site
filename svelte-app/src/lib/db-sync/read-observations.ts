/**
 * db-sync — observations de lecture : seam unique d'émission.
 *
 * `runFetch` est le point d'émission du moteur de synchronisation. Il rapporte
 * ici l'issue de chaque passe — `transport-failure` quand aucun serveur n'a
 * répondu, `ok` après la phase réseau et l'application locale, le cas échéant —
 * puis relaie l'erreur à l'appelant : l'orchestrateur garde le verdict de
 * passe. Aucun store ni handler n'émet d'observation à la main.
 *
 * Limite : les lectures ponctuelles qui n'empruntent pas `runFetch` (équipes,
 * invitations, verrous) restent hors du seam — leur échec de transport
 * n'atteint ni la présence ni la fraîcheur.
 *
 * Classification stricte :
 *  - `status: 0` (le SDK signale une requête sans réponse) et `TypeError`
 *    (échec `fetch`) sont des échecs de transport ;
 *  - une `Error` nue (Dexie, erreur locale) ne prouve rien sur le serveur ;
 *  - `AbortError` / `isAbort` (annulation, auto-cancel SDK) n'est jamais une
 *    observation ;
 *  - un 4xx/5xx a reçu une réponse : ce n'est pas un échec de transport.
 *
 * Le module n'importe rien : il relie le moteur de fetch au câblage app
 * (`main.ts`), comme `presence.ts`.
 *
 * @module db-sync/read-observations
 */

/** Issue d'une passe de lecture. */
export type ReadOutcome = "ok" | "transport-failure";

/** Observation datée par son receveur, jamais par l'émetteur. */
export interface ReadObservation {
  outcome: ReadOutcome;
}

export type ReadObserver = (observation: ReadObservation) => void;

const observers = new Set<ReadObserver>();

/**
 * Émet une observation. Un abonné défaillant ne masque pas l'issue de la
 * lecture : `runFetch` doit pouvoir relancer l'erreur d'origine.
 */
export function emitReadObservation(observation: ReadObservation): void {
  for (const observer of [...observers]) {
    try {
      observer(observation);
    } catch (error) {
      console.warn("[pb-sync] read observation observer failed", error);
    }
  }
}

/** Abonnement du câblage app ; retourne le désabonnement. */
export function onReadObservation(observer: ReadObserver): () => void {
  observers.add(observer);
  return () => {
    observers.delete(observer);
  };
}

/**
 * Vrai pour une panne de transport — le serveur n'a pas répondu. L'annulation
 * est testée en premier : le SDK la signale avec `status: 0` **et**
 * `isAbort: true`, ce n'est pas une preuve de panne.
 */
export function isTransportFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const candidate = error as {
    status?: unknown;
    isAbort?: unknown;
    name?: unknown;
  };
  if (candidate.isAbort === true) return false;
  if (candidate.name === "AbortError") return false;
  if (error instanceof TypeError) return true;
  return candidate.status === 0;
}
