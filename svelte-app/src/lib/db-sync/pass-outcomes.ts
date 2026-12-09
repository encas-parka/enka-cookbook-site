/**
 * db-sync — Issue locale d'une passe.
 *
 * Une passe — lecture de sync, livraison, confirmation, purge de tombstone —
 * remonte UNE issue au câblage via l'option additive `onPassOutcome` des
 * fabriques de collection. Le vocabulaire est figé : trois issues locales
 * (`failed`, `abandoned`, `skipped`) et une issue de succès (`complete`). Un
 * abandon ou un skip n'écrivent aucun verdict réseau et n'avancent ni
 * `lastSyncAt` ni `lastSync` : la traduction se fait à la frontière de
 * l'orchestrateur, pas ici.
 *
 * Aucune dépendance : le module est extractible avec la lib.
 *
 * @module db-sync/pass-outcomes
 */

/** Vocabulaire complet et fermé des issues de passe. */
export type PassOutcome = "complete" | "failed" | "abandoned" | "skipped";

export const PASS_OUTCOMES: readonly PassOutcome[] = Object.freeze([
  "complete",
  "failed",
  "abandoned",
  "skipped",
]);

/** Garde d'entrée : aucune autre valeur ne traverse le seam. */
export function isPassOutcome(value: unknown): value is PassOutcome {
  return (
    typeof value === "string" &&
    (PASS_OUTCOMES as readonly string[]).includes(value)
  );
}

/** Observateur d'issue — même forme que `onSubscriptionChange`. */
export type PassOutcomeObserver = (outcome: PassOutcome) => void;
