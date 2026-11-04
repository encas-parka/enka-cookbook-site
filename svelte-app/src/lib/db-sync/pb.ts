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
 * In CSR mode (Phase 1), a single instance is fine — the SDK stores auth
 * in localStorage by default. For SSR (Phase 3), this will be replaced
 * by per-request instances in `hooks.server.ts`.
 */
export const pb = new PocketBase(PB_URL);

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
