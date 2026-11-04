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

/** Le boot n'a pas de cache à proposer : il ne réutilise pas le canal sync. */
const BOOT_NETWORK_MESSAGE =
  "L'application n'a pas pu démarrer : serveur injoignable. Vérifiez votre connexion puis rechargez la page.";
const BOOT_SESSION_MESSAGE =
  "L'application n'a pas pu démarrer : session invalide. Rechargez la page pour vous reconnecter.";
const BOOT_FALLBACK_MESSAGE =
  "L'application n'a pas pu démarrer. Rechargez la page pour réessayer.";

type SyncErrorKind =
  | "network"
  | "session"
  | "forbidden"
  | "not-found"
  | "validation"
  | "server"
  | "unknown";

/**
 * Statut HTTP porté par une erreur, ou `undefined` si la forme ne le porte pas
 * (erreurs de transport locales, `TypeError` de `fetch`, objets simples des
 * proxys). Un statut `0` est l'échec réseau du SDK PocketBase.
 */
function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

function classifySyncError(err: unknown): SyncErrorKind {
  const status = statusOf(err);
  if (status === 0) return "network";
  if (status === undefined) {
    // `fetch` échoue en `TypeError` sans statut ; toute autre forme sans
    // statut est inconnue (erreur locale, forme d'un proxy).
    return err instanceof TypeError ? "network" : "unknown";
  }
  if (status === 401) return "session";
  if (status === 403) return "forbidden";
  if (status === 404) return "not-found";
  if (status === 400) return "validation";
  if (status >= 500) return "server";
  return "unknown";
}

const SYNC_MESSAGES: Record<SyncErrorKind, string> = {
  network: NETWORK_MESSAGE,
  session: SESSION_MESSAGE,
  forbidden: FORBIDDEN_MESSAGE,
  "not-found": NOT_FOUND_MESSAGE,
  validation: VALIDATION_MESSAGE,
  server: SERVER_MESSAGE,
  unknown: FALLBACK_MESSAGE,
};

/**
 * Message utilisateur correspondant à la nature d'un échec de synchronisation.
 *
 * L'ordre importe : `0` et l'absence de statut d'abord (réseau), puis les
 * statuts d'authentification et de permission, enfin la validation et le
 * serveur. `401` n'est pas une panne — la modale de réauthentification porte
 * le geste, ce message ne sert qu'en repli.
 */
export function describeSyncError(err: unknown): string {
  return SYNC_MESSAGES[classifySyncError(err)];
}

/**
 * Message de l'écran fatal de démarrage. Aucun cache n'est rendu à ce point :
 * les formulations de sync (« données du cache », « reconnectez-vous ») y
 * seraient fausses. Le réseau et la session gardent une action explicite
 * (recharger) ; tout le reste reste neutre.
 */
export function describeBootError(err: unknown): string {
  const kind = classifySyncError(err);
  if (kind === "network") return BOOT_NETWORK_MESSAGE;
  if (kind === "session") return BOOT_SESSION_MESSAGE;
  return BOOT_FALLBACK_MESSAGE;
}
