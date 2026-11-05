/**
 * Traduction app-side des erreurs en messages utilisateur.
 *
 * Le message technique (SDK, transport, serveur) reste dans la console ; seul
 * ce texte atteint l'écran. Les erreurs métier typées fournissent leur propre
 * message et ne passent pas par ici.
 *
 * Deux vocabulaires, une seule classification : le canal de synchronisation
 * parle de ce qui est *affiché* (« données du cache »), le canal d'action parle
 * de ce qui a été *écrit*. Un échec d'écriture traduit par le vocabulaire de
 * sync affirme le contraire de ce qui s'est passé.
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
const CONFLICT_MESSAGE = "Conflit de données — réessayez plus tard";
const FALLBACK_MESSAGE = "Une erreur est survenue. Réessayez.";

/** Le boot n'a pas de cache à proposer : il ne réutilise pas le canal sync. */
const BOOT_NETWORK_MESSAGE =
  "L'application n'a pas pu démarrer : serveur injoignable. Vérifiez votre connexion puis rechargez la page.";
const BOOT_SESSION_MESSAGE =
  "L'application n'a pas pu démarrer : session invalide. Rechargez la page pour vous reconnecter.";
const BOOT_FALLBACK_MESSAGE =
  "L'application n'a pas pu démarrer. Rechargez la page pour réessayer.";

type ErrorKind =
  | "network"
  | "session"
  | "forbidden"
  | "not-found"
  | "validation"
  | "conflict"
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

/**
 * Annulation (`AbortError`, auto-cancel SDK) : elle porte souvent `status: 0`
 * et ne prouve rien sur le serveur. Le prédicat d'observation
 * (`db-sync/read-observations.isTransportFailure`) l'exclut pour la même
 * raison ; les deux répondent à des questions différentes — celui-ci choisit
 * un message, l'autre décide d'une observation.
 */
function isAbort(err: unknown): boolean {
  const candidate = err as
    { isAbort?: unknown; name?: unknown } | null | undefined;
  return candidate?.isAbort === true || candidate?.name === "AbortError";
}

function classifyError(err: unknown): ErrorKind {
  if (isAbort(err)) return "unknown";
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
  if (status === 409) return "conflict";
  if (status >= 500) return "server";
  return "unknown";
}

const SYNC_MESSAGES: Record<ErrorKind, string> = {
  network: NETWORK_MESSAGE,
  session: SESSION_MESSAGE,
  forbidden: FORBIDDEN_MESSAGE,
  "not-found": NOT_FOUND_MESSAGE,
  validation: VALIDATION_MESSAGE,
  conflict: CONFLICT_MESSAGE,
  server: SERVER_MESSAGE,
  unknown: FALLBACK_MESSAGE,
};

/** Repli du canal d'action : la cause est inconnue, pas le geste. */
export const ACTION_FALLBACK_MESSAGE = "L'opération n'a pas abouti. Réessayez.";

/**
 * Vocabulaire du canal d'action : aucun de ces textes ne parle de cache ni de
 * rafraîchissement — l'écriture n'a pas abouti, et c'est tout ce que
 * l'utilisateur a besoin de savoir pour décider de réessayer.
 */
const ACTION_MESSAGES: Record<ErrorKind, string> = {
  network: "Serveur injoignable — rien n'a été enregistré.",
  session: "Votre session a expiré. Reconnectez-vous, puis réessayez.",
  forbidden: "Accès refusé — vous n'avez pas les droits pour cette action.",
  "not-found": "Élément introuvable — il a peut-être été supprimé.",
  validation: "Le serveur a refusé ces données.",
  conflict: "Conflit avec une donnée existante.",
  server: "Erreur serveur — l'opération n'a pas abouti. Réessayez plus tard.",
  unknown: ACTION_FALLBACK_MESSAGE,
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
  return SYNC_MESSAGES[classifyError(err)];
}

/**
 * Message utilisateur d'un échec d'écriture. Même classification que la sync,
 * vocabulaire opposé : ce qui compte ici est de savoir si le geste a abouti.
 *
 * Un résolveur métier (conflit d'unicité, refus référentiel) reste prioritaire
 * chez l'appelant : cette fonction ne connaît que la cause de transport.
 */
export function describeActionError(err: unknown): string {
  return ACTION_MESSAGES[classifyError(err)];
}

/**
 * Message de l'écran fatal de démarrage. Aucun cache n'est rendu à ce point :
 * les formulations de sync (« données du cache », « reconnectez-vous ») y
 * seraient fausses. Le réseau et la session gardent une action explicite
 * (recharger) ; tout le reste reste neutre.
 */
export function describeBootError(err: unknown): string {
  const kind = classifyError(err);
  if (kind === "network") return BOOT_NETWORK_MESSAGE;
  if (kind === "session") return BOOT_SESSION_MESSAGE;
  return BOOT_FALLBACK_MESSAGE;
}
