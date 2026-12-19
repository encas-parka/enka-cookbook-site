/**
 * PocketBase client singleton
 *
 * Replaces `getAppwriteInstances()` (~100 lines) with a single PocketBase instance (~5 lines).
 *
 * @module db-sync/pb
 */

import PocketBase from "pocketbase";

import { presence } from "./presence";

// =============================================================================
// CONFIGURATION
// =============================================================================

/**
 * PocketBase server URL.
 * - Dev: http://localhost:8090 (Vite proxies are NOT used — direct access)
 * - Prod: env var VITE_POCKETBASE_URL or same origin
 */
const PB_URL = import.meta.env.VITE_POCKETBASE_URL ?? "http://localhost:8090";

// =============================================================================
// SINGLETON
// =============================================================================

/**
 * Global PocketBase client instance.
 *
 * L'application est une SPA rendue côté client : une instance unique suffit,
 * le SDK range l'auth en localStorage. Le rendu serveur n'est pas une cible.
 */
export const pb = new PocketBase(PB_URL);

/**
 * Le SDK vide `authStore` lui-même sur toute réponse 401 (≥ 0.29). Désactivé :
 * le 401 est un canal de l'orchestrateur de session — statut « expired » +
 * modale de réauthentification, l'identité et les caches restent en place
 * (ADR 0007, ADR 0021, docs/flux-session.md § Contrat de statut). Un clear
 * implicite du SDK déclencherait `onAuthChange(null)` et la sortie d'identité
 * (purge) avant que l'orchestrateur ne tranche.
 */
pb.autoClearAuthStore(false);

/**
 * Seam des réponses HTTP : le SDK l'appelle pour **toute** réponse reçue
 * (2xx comme 4xx/5xx), avant de jeter sur `status >= 400`, et pas du tout
 * sur un échec de transport. Une réponse 2xx est donc la preuve positive que
 * le serveur est joignable ; le hook retourne les données inchangées (il est
 * dans la chaîne de `send`).
 *
 * Seul "2xx / 401" intéresse la présence : `403`/`404` et les réponses
 * annulées ne changent rien, et une panne de transport se constate aux
 * classements de phase (`pb-collection`, orchestrateur), jamais ici.
 */
pb.afterSend = (response: Response, data: unknown): unknown => {
  presence.recordHttpResponse(response.status);
  return data;
};

console.log(`[pb] PocketBase client initialized → ${PB_URL}`);
