/**
 * Détecteur d'identité Appwrite legacy — lecture seule de `localStorage`.
 *
 * L'ancienne app Appwrite laissait trois clés après un `account.get()` réussi :
 * `appwrite-user-name`, `appwrite-user-email`, `appwrite-user-id`. Elles ne
 * prouvent pas une session encore valide, mais identifient le navigateur auquel
 * le contexte de cutover s'adresse. Le SDK Appwrite 21.5.0 écrit par ailleurs
 * `cookieFallback` (JSON `a_session_<projectId>` → valeur) quand les cookies
 * échouent : signal secondaire.
 *
 * `EnkaDB` (IndexedDB) est délibérément exclu : un visiteur non authentifié y
 * cache aussi les recettes publiques, donc sa présence ne dit rien de
 * l'authentification. Ce module ne lit donc jamais IndexedDB.
 *
 * Contrat :
 *  - lecture seule : aucune clé n'est créée, modifiée ou supprimée ;
 *  - tolérant aux valeurs vides, aux chaînes `"undefined"`/`"null"` et aux JSON
 *    invalides (jamais d'exception) ;
 *  - `enka-cutover-resolved` relève de l'orchestration de session
 *    (`GlobalState`), pas d'ici.
 */

import { safeStorage } from "$lib/utils/safe-storage";

const LEGACY_USER_ID_KEY = "appwrite-user-id";
const LEGACY_USER_EMAIL_KEY = "appwrite-user-email";
const COOKIE_FALLBACK_KEY = "cookieFallback";
const APPWRITE_SESSION_KEY_PREFIX = "a_session_";

/**
 * Valeur `localStorage` exploitable, ou `null`. Les chaînes sentinelles
 * historiques (`"undefined"`, `"null"`) et les valeurs blanches comptent comme
 * absentes.
 */
function nonEmptyValue(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "undefined" || trimmed === "null") {
    return null;
  }
  return trimmed;
}

/**
 * `cookieFallback` porte-t-il une session Appwrite ? Le SDK y range un JSON
 * objet dont les clés sont `a_session_<projectId>`. Un JSON invalide ou une
 * forme qui n'est pas un objet est un non-signal.
 */
function hasAppwriteSessionFallback(raw: string | null): boolean {
  if (raw === null) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }

  if (parsed === null || typeof parsed !== "object") return false;
  return Object.keys(parsed as Record<string, unknown>).some((key) =>
    key.startsWith(APPWRITE_SESSION_KEY_PREFIX),
  );
}

/**
 * Le navigateur porte-t-il encore une identité Appwrite ?
 *
 * Vrai si `appwrite-user-id` ou `appwrite-user-email` porte une valeur non
 * vide ; à défaut, si `cookieFallback` contient une clé `a_session_*`.
 */
export function hasLegacyAppwriteIdentity(): boolean {
  if (nonEmptyValue(safeStorage.get(LEGACY_USER_ID_KEY)) !== null) return true;
  if (nonEmptyValue(safeStorage.get(LEGACY_USER_EMAIL_KEY)) !== null)
    return true;
  return hasAppwriteSessionFallback(safeStorage.get(COOKIE_FALLBACK_KEY));
}

/**
 * Email legacy pour préremplir les actions de récupération, ou `null`.
 * Une adresse changée depuis l'export peut être périmée : l'appelant laisse
 * l'utilisateur la corriger.
 */
export function readLegacyAppwriteEmail(): string | null {
  return nonEmptyValue(safeStorage.get(LEGACY_USER_EMAIL_KEY));
}
