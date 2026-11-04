/**
 * Traduction app-side des erreurs de synchronisation en messages utilisateur.
 *
 * Le message technique (SDK, transport, serveur) reste dans la console ; seul
 * ce texte atteint l'écran. Les erreurs métier typées fournissent leur propre
 * message et ne passent pas par ici.
 *
 * Classification alignée sur la taxonomie de l'orchestrateur de session
 * (ADR 0007 §7) et sur le modèle d'erreur à canaux (ADR 0009 §7).
 */

const NETWORK_MESSAGE = "Serveur injoignable — données du cache";
const SESSION_MESSAGE = "Votre session a expiré. Reconnectez-vous.";
const FORBIDDEN_MESSAGE = "Accès refusé";
const NOT_FOUND_MESSAGE = "Élément introuvable";
const VALIDATION_MESSAGE = "Requête invalide";
const SERVER_MESSAGE = "Erreur serveur — réessayez plus tard";
const FALLBACK_MESSAGE = "Une erreur est survenue. Réessayez.";

/**
 * Statut HTTP porté par une erreur, ou `undefined` si la forme ne le porte pas
 * (erreurs de transport locales, `TypeError` de `fetch`, objets simples des
 * proxys). Un statut `0` est l'échec réseau du SDK PocketBase.
 */
function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Message utilisateur correspondant à la nature d'un échec de synchronisation.
 *
 * L'ordre importe : `0` et l'absence de statut d'abord (réseau), puis les
 * statuts d'authentification et de permission, enfin la validation et le
 * serveur. `401` n'est pas une panne — la modale de réauthentification porte
 * le geste, ce message ne sert qu'en repli.
 */
export function describeSyncError(err: unknown): string {
  const status = statusOf(err);
  if (status === 0) return NETWORK_MESSAGE;
  if (status === undefined) {
    // `fetch` échoue en `TypeError` sans statut ; toute autre forme sans
    // statut est inconnue (erreur locale, forme d'un proxy).
    return err instanceof TypeError ? NETWORK_MESSAGE : FALLBACK_MESSAGE;
  }
  if (status === 401) return SESSION_MESSAGE;
  if (status === 403) return FORBIDDEN_MESSAGE;
  if (status === 404) return NOT_FOUND_MESSAGE;
  if (status === 400) return VALIDATION_MESSAGE;
  if (status >= 500) return SERVER_MESSAGE;
  return FALLBACK_MESSAGE;
}
