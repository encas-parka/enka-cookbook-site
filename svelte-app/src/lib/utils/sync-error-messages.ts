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
 * (ADR 0007 — taxonomie d'erreur par opération) et sur le modèle d'erreur à canaux (ADR 0009 — messages app-side).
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
export function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Message métier d'un refus PocketBase (`ClientResponseError.response.message`),
 * `undefined` quand la réponse n'en porte pas (transport, forme inattendue,
 * message vide).
 */
export function responseMessageOf(err: unknown): string | undefined {
  const response = (err as { response?: unknown } | null | undefined)?.response;
  if (!response || typeof response !== "object") return undefined;
  const message = (response as { message?: unknown }).message;
  if (typeof message !== "string" || message.trim() === "") return undefined;
  return message;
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

// =============================================================================
// CANAL D'AUTHENTIFICATION
// =============================================================================

/**
 * Opération d'authentification en cours — le statut seul ne suffit pas à
 * choisir un message : un `400` de login est un couple email/mot de passe
 * invalide, un `400` de confirmation de lien est un lien mort.
 */
export type AuthErrorKind =
  | "login"
  | "register"
  | "reset-request"
  | "reset-confirm"
  | "verify"
  | "join"
  | "otp"
  | "generic";

const AUTH_DUPLICATE_EMAIL_MESSAGE = "Un compte avec cet email existe déjà.";
const AUTH_BAD_CREDENTIALS_MESSAGE = "Email ou mot de passe incorrect.";
const AUTH_RESET_LINK_MESSAGE =
  "Ce lien est invalide ou a expiré. Veuillez refaire une demande.";
const AUTH_VERIFY_LINK_MESSAGE =
  "Ce lien de vérification est invalide ou a expiré. Veuillez refaire une demande.";
const AUTH_JOIN_LINK_MESSAGE = "Ce lien d'invitation est invalide ou a expiré.";
const AUTH_OTP_MESSAGE = "Code invalide ou expiré.";
const AUTH_NETWORK_MESSAGE = "Serveur injoignable — vérifiez votre connexion.";
const AUTH_RATE_LIMIT_MESSAGE = "Trop de tentatives — réessayez plus tard.";
const AUTH_SESSION_MESSAGE = "Votre session a expiré. Reconnectez-vous.";
const AUTH_FORBIDDEN_MESSAGE = "Accès refusé.";
const AUTH_SERVER_MESSAGE = "Erreur serveur — réessayez plus tard.";

/** Repli du canal d'authentification : la cause est inconnue, pas le formulaire. */
export const AUTH_FALLBACK_MESSAGE = "L'authentification a échoué. Réessayez.";

/**
 * Email déjà pris, lu sur le **code** de validation PocketBase et jamais sur le
 * texte : `response.data` est un objet champ → erreur, où le conflit d'unicité
 * porte `code === "validation_not_unique"`.
 */
export function isDuplicateEmailError(err: unknown): boolean {
  if (statusOf(err) !== 400) return false;

  const data = (err as { response?: { data?: unknown } } | null | undefined)
    ?.response?.data;
  if (data === null || typeof data !== "object") return false;

  return Object.values(data as Record<string, unknown>).some(
    (field) =>
      (field as { code?: unknown } | null | undefined)?.code ===
      "validation_not_unique",
  );
}

/**
 * Message utilisateur d'un échec d'authentification. Le statut et les codes
 * PocketBase décident ; le message du SDK (`Invalid credentials.`) n'atteint
 * jamais l'écran.
 *
 * L'ordre importe : l'annulation et le doublon d'email d'abord (ils portent une
 * information métier), puis le transport, puis les statuts transverses, enfin
 * les liens morts propres à l'opération.
 */
export function describeAuthError(
  err: unknown,
  kind: AuthErrorKind = "generic",
): string {
  if (isAbort(err)) return AUTH_FALLBACK_MESSAGE;
  if (isDuplicateEmailError(err)) return AUTH_DUPLICATE_EMAIL_MESSAGE;

  const status = statusOf(err);

  if (status === 0 || (status === undefined && err instanceof TypeError)) {
    return AUTH_NETWORK_MESSAGE;
  }
  if (status === 429) return AUTH_RATE_LIMIT_MESSAGE;
  if (status === 401) return AUTH_SESSION_MESSAGE;
  if (status === 403) return AUTH_FORBIDDEN_MESSAGE;
  if (status !== undefined && status >= 500) return AUTH_SERVER_MESSAGE;

  if (status === 400 && kind === "login") return AUTH_BAD_CREDENTIALS_MESSAGE;
  if (status === 400 || status === 404) {
    if (kind === "otp") return AUTH_OTP_MESSAGE;
    if (kind === "reset-confirm") return AUTH_RESET_LINK_MESSAGE;
    if (kind === "verify") return AUTH_VERIFY_LINK_MESSAGE;
    if (kind === "join") return AUTH_JOIN_LINK_MESSAGE;
  }

  return AUTH_FALLBACK_MESSAGE;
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
