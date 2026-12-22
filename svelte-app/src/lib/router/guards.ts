/**
 * Guards de route pour sv-router
 *
 * Ce fichier contient les guards qui protègent les routes auth-requises :
 * - authGuard : vérifie l'authentification (routes /dashboard, /recipe/*…)
 * - eventGuard : vérifie l'authentification puis initialise le cache EventsStore
 *
 * Invariant : la résolution du guard (redirect + feedback) précède TOUT accès
 * aux données — aucun store ne charge un cache pour un visiteur. Le feedback
 * est la modale de connexion elle-même (ouverte avec la cible mémorisée) :
 * un renvoi muet laisserait l'utilisateur sans explication sur l'accueil.
 *
 * Les hooks se déclarent sur un objet de route (`{ hooks, "/" }`) — jamais
 * attachés à la fonction composant : `matchRoute` de sv-router ne lit `hooks`
 * que sur les objets de route, la seconde forme est silencieusement ignorée.
 * Le test guards.test.ts épingle cette contrainte.
 */

import type { Hooks } from "sv-router";
import { navigate } from "$lib/router";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { EVENT_DENIED_TARGET, notifyEventDenied } from "./event-access";

/**
 * Résout l'exigence d'authentification : si visiteur, ouvre la modale de
 * connexion en mémorisant la cible (elle sera rejouée après login) puis
 * déclenche la redirection vers l'accueil (via throw navigate, convention
 * sv-router beforeLoad). Ne retourne jamais si l'utilisateur n'est pas
 * connecté — le code qui suit est donc garanti post-auth.
 *
 * La modale porte le message : pas de toast d'erreur, il ne resterait qu'un
 * aller-retour sur `/` sans explication utile.
 */
function requireAuth(pathname: string): void {
  if (globalState.isAuthenticated) return;
  console.log(`[AuthGuard] Accès refusé à ${pathname} > Redirection /`);
  globalState.requestAuth(pathname);
  throw navigate("/", { replace: true });
}

/**
 * Accueil : une session valide entre directement dans l'app. Le hook tourne
 * dans la navigation initiale du routeur (avant le montage de HomePage) :
 * un `navigate()` lancé depuis App au même instant serait annulé par le
 * `onNavigate(undefined)` du montage de `<Router>`.
 */
export const homeGuard: Hooks = {
  async beforeLoad() {
    if (!globalState.isAuthenticated) return;
    throw navigate("/dashboard", { replace: true });
  },
};

/**
 * Guard pour les routes nécessitant une authentification
 */
export const authGuard: Hooks = {
  async beforeLoad({ pathname }) {
    requireAuth(pathname);
  },
};

/**
 * Ancienne URL document d'équipe `/editdocument/:teamId/:docId` : la lecture
 * est la cible par défaut, l'édition reste joignable par l'ancien `?mode=edit`.
 * Redirection replace, avant tout montage — aucune ancienne URL ne 404.
 */
export const legacyDocumentGuard: Hooks = {
  beforeLoad({ pathname, params, search }) {
    requireAuth(pathname);
    const { teamId, docId } = params;
    throw navigate(
      search.mode === "edit"
        ? `/documents/${teamId}/${docId}/edit`
        : `/documents/${teamId}/${docId}`,
      { replace: true },
    );
  },
};

/**
 * Normalisation event : le chemin est la source de vérité. `?mode=edit` sur
 * la lecture mène à l'édition ; `?mode=preview` sur l'édition mène à la lecture.
 */
export const eventDocumentReadGuard: Hooks = {
  beforeLoad({ params, search }) {
    if (search.mode === "edit") {
      throw navigate(`/event/${params.id}/document/${params.docId}/edit`, {
        replace: true,
      });
    }
  },
};

export const eventDocumentEditGuard: Hooks = {
  beforeLoad({ params, search }) {
    if (search.mode !== undefined && search.mode !== "edit") {
      throw navigate(`/event/${params.id}/document/${params.docId}`, {
        replace: true,
      });
    }
  },
};

/**
 * Guard pour les routes events
 *
 * Vérifie d'abord l'authentification (sinon loadCache rejetterait
 * « Utilisateur non connecté » dans beforeLoad : sv-router quitte sans changer
 * l'arbre de composants → page vide sans feedback).
 *
 * Initialise ensuite le cache IndexedDB (~10ms), puis **matérialise l'event
 * ciblé** (`ensureEvent`) : le cache Dexie peut être vide (login après purge,
 * deep link), et une page qui monte sur `null` ne se rattrape pas toute seule
 * — `getEventById` confond « pas encore chargé » et « absent ».
 *
 * L'issue est discriminée : un `denied` (403/404, le serveur a tranché) redirige
 * vers l'accueil avec un toast ; un `unavailable` (transport, 5xx, timeout,
 * mandat d'identité changé) laisse la navigation continuer — la porte d'accès
 * de la branche affiche l'attente puis un « Réessayer », et la sync de session
 * peut encore rattraper.
 *
 * La synchronisation complète (syncInitial + setupRealtime) reste gérée en
 * arrière-plan par App.svelte / GlobalState.
 */
export const eventGuard: Hooks = {
  async beforeLoad({ pathname, params }) {
    requireAuth(pathname);

    if (eventsStore.isInitialized) {
      console.log("[EventGuard] ✅ Store déjà initialisé");
    } else {
      console.log("[EventGuard] Mode normal > loadCache (rapide)");
      await eventsStore.loadCache();
    }

    const eventId = params?.id;
    if (eventId) {
      const outcome = await eventsStore.ensureEvent(eventId);
      if (outcome.status === "denied") {
        notifyEventDenied(eventId, "EventGuard");
        throw navigate(EVENT_DENIED_TARGET, { replace: true });
      }
    }

    console.log("[EventGuard] ✅ Event prêt");
  },
};
