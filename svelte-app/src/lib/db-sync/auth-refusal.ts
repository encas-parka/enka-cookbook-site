/**
 * db-sync — refus d'authentification : classification commune et canal
 * d'annonce.
 *
 * Taxonomie (ADR 0007 — taxonomie d'erreur par opération) :
 * - `401` : refus d'auth quelle que soit l'opération ;
 * - `400` : refus d'auth **seulement** sur `authRefresh` (PocketBase répond 400
 *   à un refresh de token mort) ou quand le corps porte `response.code === 401` ;
 * - `403`/`404`/`0`/`Error` nue ne sont jamais des refus d'auth.
 *
 * L'erreur marqueur `AuthRefusalError` est reconnue **avant** les tests de
 * statut : la preuve de session (`session-proof.ts`) peut ainsi remonter un
 * refus sans fabriquer un faux `status: 401` (cause conservée dans `cause`).
 *
 * Le canal `setAuthRefusalListener` / `notifyAuthRefusal` converge tous les
 * refus (401 observé par `pb.afterSend`, 400/401 d'`authRefresh`) vers un seul
 * récepteur app-side — la modale de réauthentification. Limite documentée : un
 * refus SSE ne passe pas par `afterSend` ; le canal `403 auth-mismatch` du
 * superviseur temps réel reste inchangé.
 *
 * Module pur : aucun import, extractible avec la lib.
 *
 * @module db-sync/auth-refusal
 */

/** Opération qui a produit l'erreur — la classification du `400` en dépend. */
export type AuthOperation = "authRefresh" | "fetch";

const AUTH_REFUSAL_TAG = "enka:auth-refusal";

/**
 * Erreur marqueur d'un refus d'auth déduit par la preuve de session. Ne porte
 * pas de `status` : la reconnaissance est structurelle (`authRefusal`) et
 * garde la cause SDK d'origine.
 */
export class AuthRefusalError extends Error {
  readonly authRefusal = AUTH_REFUSAL_TAG;
  readonly cause: unknown;

  constructor(cause: unknown, message = "Session refusée par le serveur") {
    super(message);
    this.name = "AuthRefusalError";
    this.cause = cause;
  }
}

/** Vrai pour l'erreur marqueur (vérification structurelle, multi-copies SDK). */
export function isAuthRefusalError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as { authRefusal?: unknown }).authRefusal === AUTH_REFUSAL_TAG;
}

/**
 * Refus d'authentification, classé par opération. Vérification structurelle
 * (`status`, `response.code`) plutôt qu'`instanceof` : les erreurs du
 * transport de test et des proxys sont des objets simples, et une seconde
 * copie du SDK ferait échouer l'identité de classe.
 */
export function isAuthRefusal(err: unknown, operation: AuthOperation): boolean {
  if (isAuthRefusalError(err)) return true;
  const status = (err as { status?: unknown } | null | undefined)?.status;
  if (status === 401) return true;
  if (status !== 400) return false;
  if (operation === "authRefresh") return true;
  const code = (err as { response?: { code?: unknown } } | null | undefined)
    ?.response?.code;
  return code === 401;
}

export type AuthRefusalListener = (err: unknown) => void;

let listener: AuthRefusalListener | null = null;

/**
 * Enregistre (ou retire avec `null`) l'unique récepteur des refus d'auth. Le
 * câblage app l'arme dans le constructeur de `SessionCoordinator`, pour que
 * tous les canaux (afterSend, authRefresh, preuve de session) convergent vers
 * la même modale.
 */
export function setAuthRefusalListener(fn: AuthRefusalListener | null): void {
  listener = fn;
}

/**
 * Annonce un refus au récepteur enregistré. Sans récepteur : no-op. Une
 * exception du récepteur est isolée — elle ne doit pas masquer l'erreur
 * d'origine remontée à l'appelant.
 */
export function notifyAuthRefusal(err: unknown): void {
  if (!listener) return;
  try {
    listener(err);
  } catch (error) {
    console.warn("[pb-sync] auth refusal listener failed", error);
  }
}
