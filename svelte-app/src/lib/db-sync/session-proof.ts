/**
 * db-sync — preuve de session avant réconciliation privée.
 *
 * PocketBase répond `200` + 0 item à un `GET` sur une collection privée avec
 * un jeton invalide (la `listRule` est évaluée en invité). Une réponse vide sur
 * une collection qui exige une identité est donc ambiguë : elle peut être une
 * vraie absence ou un refus d'auth déguisé. Le moteur de fetch demande ici une
 * preuve positive (un refresh de session réussi) avant de purger les lignes
 * locales absentes de la réponse.
 *
 * Seam pur, sans import : l'app enregistre la preuve (`setSessionProof`) dans
 * le constructeur de `SessionCoordinator` — le MÊME callback que
 * `refreshAuthToken` de l'orchestrateur (drain des favoris avant `authRefresh`).
 *
 * Déduplication : les appels concurrents partagent la promesse en vol du même
 * credential/snapshot ; elle est nettoyée dans `finally` (succès ou échec).
 * Aucune preuve enregistrée → résultat explicite `"unavailable"` sans throw ;
 * une preuve qui échoue rejette avec l'erreur d'origine, classée par
 * l'appelant (`auth-refusal.ts`, `read-observations.ts`).
 *
 * @module db-sync/session-proof
 */

/** Issue d'une vérification : preuve obtenue ou aucune preuve enregistrée. */
export type SessionProofResult = "verified" | "unavailable";

/** Preuve à exécuter — rejette si le serveur refuse ou si le réseau manque. */
export type SessionProof = () => Promise<void>;

/**
 * Erreur non-auth, non-transport d'une preuve de session. Le marqueur sans
 * statut garantit qu'elle n'est ni classée `forbidden` silencieusement ni
 * confondue avec un refus d'auth ; l'orchestrateur la tranche en passe
 * incomplète (« unreachable »).
 */
export class SessionProofFailureError extends Error {
  readonly sessionProofFailure = true;
  readonly cause: unknown;

  constructor(cause: unknown, message = "Preuve de session échouée") {
    super(message);
    this.name = "SessionProofFailureError";
    this.cause = cause;
  }
}

let currentProof: SessionProof | null = null;
const inFlight = new Map<string, Promise<void>>();

/**
 * Enregistre la preuve de session (`null` pour la retirer). Un changement de
 * preuve vide la déduplication en vol : une nouvelle preuve ne partage jamais
 * la promesse de l'ancienne.
 */
export function setSessionProof(proof: SessionProof | null): void {
  currentProof = proof;
  inFlight.clear();
}

/**
 * Vérifie la session via la preuve enregistrée, dédupliquée par
 * credential/snapshot. Retourne `"unavailable"` sans throw quand aucune preuve
 * n'est enregistrée ; propage le rejet d'une preuve qui échoue.
 */
export async function verifySessionProof(
  credential: string,
): Promise<SessionProofResult> {
  const proof = currentProof;
  if (!proof) return "unavailable";

  let run = inFlight.get(credential);
  if (!run) {
    const started = Promise.resolve().then(() => proof());
    run = started.finally(() => {
      if (inFlight.get(credential) === run) inFlight.delete(credential);
    });
    inFlight.set(credential, run);
  }

  await run;
  return "verified";
}
