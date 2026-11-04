import { MediaQuery } from "svelte/reactivity";

import { toastService } from "../services/toast.service.svelte";
import {
  getCurrentUser,
  logout as pbLogout,
  onAuthChange,
  refreshAuthToken,
  type PBAuthUser,
} from "../services/pb-auth";
import { nativeTeamsStore } from "./NativeTeamsStore.svelte";
import { eventsStore } from "./EventsStore.svelte";
import { syncFreshnessStore } from "./SyncFreshnessStore.svelte";
import {
  db,
  pb,
  presence,
  syncRegistry,
  initRealtimeSignals,
  SessionOrchestrator,
  type RealtimeSignalHandlers,
} from "$lib/db-sync/pb-sync";
import { clearPersistedIntentKeys } from "$lib/db-sync/intent-key";
import { route } from "$lib/router";

/**
 * Marqueur localStorage de l'identité qui a produit le cache Dexie courant.
 * Sans lui, un résidu de session précédente (onglet fermé sans logout, token
 * expiré) survit aux transitions : le curseur syncMeta de l'ancienne identité
 * rend la delta sync muette au login et le fallback full-fetch est bloqué par
 * les lignes résiduelles (localCount > 0).
 */
const CACHE_OWNER_KEY = "enka-cache-owner";

/** Clé localStorage où le SDK PocketBase persiste la session (sa valeur par défaut). */
const PB_AUTH_STORAGE_KEY = "pocketbase_auth";

/**
 * Identité portée par la valeur `storage` d'un autre onglet.
 * `null` = session effacée, `undefined` = valeur illisible (pas une transition).
 */
function parseExternalIdentity(
  raw: string | null,
): { id: string; email: string | null } | null | undefined {
  if (raw === null || raw === "") return null;
  try {
    const parsed = JSON.parse(raw) as {
      record?: { id?: unknown; email?: unknown } | null;
      model?: { id?: unknown; email?: unknown } | null;
    };
    const record = parsed?.record ?? parsed?.model ?? null;
    if (!record || typeof record.id !== "string" || !record.id) return null;
    return {
      id: record.id,
      email: typeof record.email === "string" ? record.email : null,
    };
  } catch {
    return undefined;
  }
}

/**
 * Câblage app des signaux SSE : la lib signale l'état du transport, l'app en
 * fait une **observation** de présence. `"up"` (chaque `PB_CONNECT`) prouve
 * le serveur joignable et le transport haut ; `"down"` (perte stable
 * débouncée) le dégrade ; `null` clos la session.
 */
const realtimeSignalHandlers: RealtimeSignalHandlers = {
  onStatus: (state) => {
    if (state === "up") presence.recordSseUp();
    else if (state === "down") presence.recordSseDown();
    else presence.recordSessionEnded();
  },
};

/**
 * Orchestrateur de session (ADR 0005) — singleton app-side : la lib est
 * construite avec ses callbacks (statut, mode de session) et ne connaît ni
 * StatusBar ni le concept d'identité. main.ts délègue ses déclencheurs
 * (visibilitychange/pageshow/online/reconnexion SSE) ici.
 */
export const sessionOrchestrator = new SessionOrchestrator({
  // Le verdict de direct est une observation : la présence en dérive
  // l'affichage, et une preuve positive ultérieure la réfute.
  onStatus: (status) => {
    if (status === "unreachable") presence.recordPass("incomplete");
    else presence.recordRealtime(status === "connected");
  },
  // Fraîcheur : canal distinct de la connectivité (ADR 0009 §6).
  onSyncPass: (outcome, lastSyncAt) => {
    presence.recordPass(outcome);
    void syncFreshnessStore.recordPassWithCache(outcome, lastSyncAt);
  },
  isAuthenticated: () => globalState.isAuthenticated,
  refreshAuthToken: () => refreshAuthToken(),
  // Signaux SSE possédés par le cycle de vie de session (ADR 0007 §1) :
  // `startSession` les ouvre, `endSession` les ferme. Idempotent — un boot
  // qui précède un login ne re-souscrit pas PB_CONNECT.
  ensureRealtimeSignals: () => initRealtimeSignals(realtimeSignalHandlers),
  /**
   * Refus d'authentification (401 partout ; 400 sur le seul `authRefresh`) :
   * la session est morte côté serveur. L'app écrit « expired » (priorité
   * d'affichage StatusBar) et ouvre la modale bloquante de réauthentification.
   * Un échec réseau (status 0) ou un refus de permission (403/404) ne passe
   * jamais ici — l'orchestrateur les tranche respectivement en « unreachable »
   * et `forbidden` sans modale.
   */
  onAuthError: () => {
    presence.recordAuthExpired();
    globalState.openAuthModal({ expired: true });
  },
});

class GlobalState {
  private isMobileQuery = new MediaQuery("max-width: 768px");
  private isDesktopQuery = new MediaQuery("min-width: 1024px");

  // =============================================================================
  // AUTHENTIFICATION
  // =============================================================================

  #user = $state<PBAuthUser | null>(null);
  #userTeams = $derived(nativeTeamsStore.myTeams.map((t) => t.id));
  #authLoading = $state(false);
  #authError = $state<string | null>(null);
  #authInitialized = $state(false);
  #userRealtimeUnsub: (() => Promise<void>) | null = null;
  /**
   * Génération du topic utilisateur : reset/teardown l'incrémente. Une
   * `subscribe` qui se résout après une invalidation referme son handle au
   * lieu de l'assigner — un handle tardif échapperait sinon au teardown et
   * `realtimeActive` mentirait sur un transport mort (ADR 0007 §1).
   */
  #userRealtimeGeneration = 0;
  // Transition d'identité venue d'un autre onglet : le listener `storage`
  // la marque avant que l'action différée de `onAuthChange` ne s'exécute.
  #externalTransition = false;
  // Identité gelée : le profil navigateur porte déjà un autre compte et
  // cette session attend le choix de l'utilisateur (recharger / se
  // déconnecter). Aucune purge, aucun fetch tant que le conflit dure.
  #identityFrozen = false;
  // Purge d'identité en vol — sérialise le watcher onAuthChange et les
  // appels explicites (boot, login) vers une seule purge.
  #identityPurge: Promise<void> | null = null;
  // Hydratation de session : `#localReady` = point de navigation (purge +
  // cache Dexie), `#hydration` = phase réseau (fetch + realtime).
  // `#localReadyFor` = identité de l'hydratation en vol : une présence seule
  // ne suffit pas, un autre compte doit repartir d'une purge et d'un fetch
  // propres. `#hydrationOutcome` = dernière issue connue, pour qu'un lecteur
  // tardif ne lise pas un `true` par défaut.
  #localReady: Promise<void> | null = null;
  #localReadyFor: string | null = null;
  #hydration: Promise<boolean> | null = null;
  #hydrationOutcome: boolean | null = null;
  // Fermeture de session en cours : une hydratation qui atteint sa phase
  // réseau pendant le teardown est périmée (aucune souscription pour un
  // compte sortant), même si `#user` n'est pas encore remis à null.
  #endingSession = false;

  constructor() {
    // Consomme onAuthChange : toute transition d'identité (login modal,
    // inscription, magic link) re-scope le cache local. Idempotent — un
    // refresh de token (même identité) ne purge pas. Différé d'un microtask :
    // le listener `storage` ci-dessous doit marquer une transition venue d'un
    // autre onglet AVANT que la purge (ou le logout) ne démarre.
    onAuthChange((user) => {
      const identity = user?.id ?? null;
      queueMicrotask(() => {
        if (this.#externalTransition || this.#identityFrozen) return;
        void this.#ensureCacheForIdentity(identity);
      });
    });

    // Une seule identité par profil navigateur (ADR 0007 §8) : l'événement
    // `storage` n'est délivré qu'aux autres onglets — c'est la transition
    // externe, jamais une écriture de cet onglet-ci.
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => this.#handleStorage(event));
    }

    // Participants non-collection (ADR 0005) : déclarés une fois — la purge
    // des joinLinks et l'abonnement au topic utilisateur sont consommés par
    // l'orchestrateur via le registre, comme n'importe quel participant.
    syncRegistry.register({
      id: "joinLinks-cache",
      scope: "auth-scoped",
      purgeLocal: () => db.joinLinks.clear(),
      realtimeActive: false,
    });
    const state = this;
    syncRegistry.register({
      id: "user-topics",
      scope: "auth-scoped",
      setupRealtime: () => {
        const uid = state.userId;
        return uid ? state.#setupUserRealtime(uid) : Promise.resolve();
      },
      // Le topic utilisateur fait partie du teardown d'identité : `endSession`
      // purge via le registre, donc son désabonnement précède l'effacement
      // de l'authentification (ADR 0007 §2).
      purgeLocal: () => state.#teardownUserRealtime(),
      resetRealtime: () => state.#forgetUserRealtime(),
      get realtimeActive() {
        return state.#userRealtimeUnsub !== null;
      },
      get realtimeLive() {
        // Sans session, le topic n'a rien à maintenir.
        if (!state.isAuthenticated) return true;
        return state.#userRealtimeUnsub !== null && pb.realtime.isConnected;
      },
    });
  }

  get user() {
    return this.#user;
  }

  get userId() {
    return this.#user?.id ?? null;
  }

  get userEmail() {
    return this.#user?.email ?? null;
  }

  get userTeams() {
    return this.#userTeams;
  }

  get isAuthenticated() {
    return this.#user !== null;
  }

  get authLoading() {
    return this.#authLoading;
  }

  get authError() {
    return this.#authError;
  }

  get authInitialized() {
    return this.#authInitialized;
  }

  /**
   * Transition d'identité venue d'un autre onglet (ADR 0007 §8) : même
   * identité = no-op, session effacée = logout local sans modal, autre
   * identité = gel de la session + modal impératif (le cache affiché reste
   * celui de l'identité sortante, sans purge).
   */
  #handleStorage(event: StorageEvent): void {
    if (event.key !== PB_AUTH_STORAGE_KEY) return;

    // L'action différée de `onAuthChange` doit ignorer cette émission : le
    // SDK a déjà réécrit son authStore dans cet onglet.
    this.#externalTransition = true;
    queueMicrotask(() => {
      this.#externalTransition = false;
    });

    const external = parseExternalIdentity(event.newValue);
    if (external === undefined) return;
    const currentId = this.#user?.id ?? null;

    if (external === null) {
      if (currentId === null) return;
      console.log("[GlobalState] Déconnexion dans un autre onglet");
      void this.logout();
      return;
    }

    if (external.id === currentId) return;
    if (this.#identityFrozen) return;

    console.warn(
      "[GlobalState] Identité changée dans un autre onglet — session suspendue",
    );
    this.#identityFrozen = true;
    this.sessionConflict.externalEmail = external.email;
    this.sessionConflict.isOpen = true;
    void sessionOrchestrator.suspend();
  }

  /**
   * Initialise l'authentification
   * Récupère uniquement l'utilisateur connecté (pas les stores)
   */
  async initializeAuth(): Promise<void> {
    if (this.#authInitialized) {
      console.log("[GlobalState] Authentification déjà initialisée");
      return;
    }

    console.log("[GlobalState] Initialisation de l'authentification...");
    this.#authLoading = true;
    this.#authError = null;

    try {
      const user = getCurrentUser();
      if (user) {
        this.#user = user;
        localStorage.setItem("enka-user-name", user.name);
        localStorage.setItem("enka-user-email", user.email);
        localStorage.setItem("enka-user-id", user.id);
        console.log(`[GlobalState] Authentifié: ${user.name}`);
      } else {
        this.#user = null;
        console.log("[GlobalState] Utilisateur non connecté");
      }
    } catch (error) {
      this.#user = null;
      this.#authError =
        error instanceof Error ? error.message : "Erreur d'authentification";

      console.log("[GlobalState] Utilisateur non connecté");
    } finally {
      this.#authLoading = false;
      this.#authInitialized = true;
      // Boot : purge des résidus d'une session précédente (visiteur ou autre
      // identité) — sans elle, le curseur d'un tiers rend la delta sync muette
      // au prochain login. Ne bloque pas le boot en cas d'échec IDB.
      await this.#ensureCacheForIdentity(this.#user?.id ?? null).catch((err) =>
        console.error("[GlobalState] Purge du cache au boot échouée:", err),
      );
    }
  }

  /**
   * Ouvre la session authentifiée après un login/inscription réussie.
   *
   * Résout au point « cache local prêt » (purge d'identité + `loadCache`) :
   * c'est le seul état dont la navigation a besoin pour afficher des données
   * cohérentes, et il garantit qu'aucun cache d'une autre identité n'est
   * montré. La phase réseau (fetch complet + realtime) continue en
   * arrière-plan — son issue est exposée par `hydration`.
   *
   * Idempotent : deux appels concurrents pour la même identité (modale,
   * magic link, inscription) partagent la même hydratation. Un autre compte
   * en revanche repart d'une hydratation neuve — réutiliser celle du
   * précédent laisserait son cache en place, sans purge ni fetch.
   */
  async refreshAuthAfterLogin(): Promise<void> {
    const user = getCurrentUser();
    if (!user) {
      this.#authError = "Aucun utilisateur après login";
      return;
    }

    // Synchrone : `authGuard` lit `isAuthenticated` dès la navigation qui
    // suit, la session doit être posée avant le premier `await`.
    this.#user = user;
    this.#authLoading = true;
    this.#authError = null;

    localStorage.setItem("enka-user-name", user.name);
    localStorage.setItem("enka-user-email", user.email);
    localStorage.setItem("enka-user-id", user.id);

    if (!this.#localReady || this.#localReadyFor !== user.id) {
      this.#startHydration(user);
    }
    return this.#localReady!;
  }

  /**
   * Résout à la fin de la phase réseau (`true` = tous les stores à jour).
   * Ne rejette jamais : une sync incomplète se lit comme une session en mode
   * hors ligne, pas comme un login raté.
   *
   * L'issue reste lisible après coup : une fois la phase terminée, la
   * promesse n'existe plus mais `#hydrationOutcome` porte le même verdict.
   */
  get hydration(): Promise<boolean> {
    return this.#hydration ?? Promise.resolve(this.#hydrationOutcome ?? true);
  }

  /**
   * Phase locale de session : cache IDB des stores → état réactif (requête
   * registre `loadCache`, hors event-scopés ; en visiteur, le public seul).
   * Miroir boot/login — le boot l'appelle avant la phase réseau de
   * `startSession`, le login au point de coupe navigation.
   */
  loadLocalCache(): Promise<void> {
    const authenticated = this.isAuthenticated;
    const targets = syncRegistry
      .withCapability("loadCache")
      .filter((p) =>
        authenticated ? p.scope !== "event-scoped" : p.scope === "public",
      );
    return Promise.all(targets.map((p) => p.loadCache!())).then(() => {});
  }

  #startHydration(user: PBAuthUser): void {
    console.log("[GlobalState] Hydratation de la session...");
    // Une session remplacée en vol (logout, autres identifiants) ne doit ni
    // peupler les stores ni souscrire au realtime pour un compte sorti.
    const isCurrentUser = () =>
      !this.#endingSession && this.#user?.id === user.id;

    const local = (async () => {
      try {
        // Ferme la course auth/stores : si le cache porte encore l'identité
        // précédente (résidu de session crashée), la purge AVANT les 3 phases
        // évite une delta sync muette (curseur étranger + fallback bloqué).
        await this.#ensureCacheForIdentity(user.id).catch((err) =>
          console.error("[GlobalState] Purge du cache au login échouée:", err),
        );

        // Phase 0: cache IDB des stores — la navigation attend ce point.
        await this.loadLocalCache();
      } catch (err) {
        // Un cache local indisponible ne doit pas condamner la session :
        // les stores se rempliront par la phase réseau.
        console.error("[GlobalState] Hydratation locale échouée:", err);
      }
    })();

    this.#localReady = local;
    this.#localReadyFor = user.id;

    const full = local.then(async () => {
      // `outcome` est posé dans TOUS les chemins (y compris les sorties
      // anticipées) : le `finally` ci-dessous le publie, et un `return`
      // prématuré hors du `try` laisserait la promesse et le flag de
      // chargement pendants pour toujours.
      let outcome = true;
      try {
        if (!isCurrentUser()) {
          outcome = false;
          return outcome;
        }

        // Phases réseau + realtime + extensions : le chemin unique du boot
        // et du login (orchestrateur, requêtes registre). L'issue réseau
        // (`false` = incomplet) est exposée par `hydration` — une session
        // incomplète reste ouverte en mode hors ligne ; un échec réseau
        // n'est pas une erreur d'auth, `#authError` reste réservé à
        // l'authentification. `isStale` = session remplacée en vol (négatif
        // du guard d'identité).
        outcome = await sessionOrchestrator.startSession(
          { userId: user.id },
          () => !isCurrentUser(),
        );

        console.log(
          `[GlobalState] Session prête: ${user.name} (${this.userTeams.length} équipes)`,
        );
      } catch (error) {
        outcome = false;
        console.error(
          "[GlobalState] Synchronisation de session incomplète:",
          error,
        );
        this.#authError =
          error instanceof Error ? error.message : "Erreur de réinitialisation";
      } finally {
        if (this.#localReady === local) {
          this.#localReady = null;
          this.#localReadyFor = null;
        }
        // L'hydratation courante seulement : une hydratation remplacée (autre
        // compte) ne doit ni voler l'issue de la nouvelle, ni relâcher son
        // flag de chargement.
        if (this.#hydration === full) {
          this.#hydration = null;
          this.#hydrationOutcome = outcome;
          this.#authLoading = false;
        }
      }

      return outcome;
    });

    this.#hydration = full;
  }

  /**
   * Abonne l'utilisateur aux messages SSE custom (topic "user_${userId}").
   * Permet au backend d'envoyer des notifications cibles :
   *   - team_joined : nouveau membre d'une team → refresh EventsStore
   *   - team_left   : membre retire d'une team → refresh EventsStore
   *   - team_updated : team renommee → refresh EventsStore
   */
  async #setupUserRealtime(userId: string): Promise<void> {
    // Toute invalidation concurrente (reset, teardown, autre setup) rend
    // cette tentative obsolète ; le handle résolu sera refermé sans assigner.
    const generation = ++this.#userRealtimeGeneration;
    // Nettoyer l'abonnement precedent si necessaire
    await this.#closeUserRealtimeHandle();
    if (generation !== this.#userRealtimeGeneration) return;

    const topic = `user_${userId}`;

    try {
      const unsub = await pb.realtime.subscribe(topic, async (e) => {
        const data = typeof e === "string" ? JSON.parse(e) : e;
        const action = data?.action || data?.record?.action;

        if (
          action === "team_joined" ||
          action === "team_left" ||
          action === "team_updated"
        ) {
          console.log(
            `[GlobalState] Realtime custom: ${action} — team ${data.teamName || data.teamId}`,
          );
          if (action === "team_joined" || action === "team_left") {
            // Élargissement (join) OU rétrécissement (left) de périmètre :
            // dans les deux cas le delta est aveugle — les records dont le
            // grant change gardent leur `updated`. Reset des curseurs AVANT
            // resync : le fetch exhaustif qui suit déclenche le filet
            // `reconcile()` de la lib, qui purge les rows hors nouveau
            // périmètre (team_left) ou rattrape les records nouvellement
            // autorisés (team_joined). Requête registre : tout participant
            // déclarant `resetCursorAndSync` (inclut materiel_loan via le
            // participant du même store). allSettled : un échec de resync
            // n'empêche pas les autres collections de réparer leur curseur.
            const results = await Promise.allSettled(
              syncRegistry
                .withCapability("resetCursorAndSync")
                .map((p) => p.resetCursorAndSync!()),
            );
            for (const result of results) {
              if (result.status === "rejected") {
                console.error(
                  `[GlobalState] ${action} — resync post-${action === "team_joined" ? "join" : "left"} échoué:`,
                  result.reason,
                );
              }
            }
          } else {
            // team_updated (renommage) : pas d'impact visibilité, le delta
            // suffit.
            await eventsStore.forceRefresh();
          }
        }
      });

      if (generation !== this.#userRealtimeGeneration) {
        // Handle tardif d'un topic invalidé (reset pendant l'établissement) :
        // on le referme sans le publier.
        try {
          await unsub();
        } catch (err) {
          console.debug(
            "[GlobalState] late-close du topic utilisateur échoué:",
            err,
          );
        }
        return;
      }
      this.#userRealtimeUnsub = unsub;
      console.log(`[GlobalState] Abonne au topic custom: ${topic}`);
    } catch (err) {
      console.error("[GlobalState] Erreur abonnement realtime custom:", err);
    }
  }

  // =============================================================================
  // CACHE IDENTITY — re-scope du cache local aux transitions d'identité
  // =============================================================================

  #cacheOwner(): string | null {
    return localStorage.getItem(CACHE_OWNER_KEY);
  }

  /**
   * Re-scope le cache local (tables privées + curseurs delta) à l'identité
   * donnée ; no-op si le cache lui appartient déjà. Sérialisé : le watcher
   * onAuthChange et les appels explicites (boot, login, logout) convergent
   * vers une seule purge.
   */
  async #ensureCacheForIdentity(identity: string | null): Promise<void> {
    if (this.#cacheOwner() === identity) return;
    while (this.#identityPurge) {
      await this.#identityPurge;
      if (this.#cacheOwner() === identity) return;
    }
    const purge = this.#purgePrivateCaches(identity);
    this.#identityPurge = purge;
    try {
      await purge;
    } finally {
      if (this.#identityPurge === purge) this.#identityPurge = null;
    }
  }

  /**
   * Purge unique des caches liés à l'identité — logout délègue ici aussi
   * (exemplaire unique du destroy list). La liste vient du registre
   * (`withCapability("purgeLocal")` via l'orchestrateur) : les participants
   * publics (recettes, catalogues) ne déclarent pas la capacité et ne sont
   * jamais purgés. Le marqueur n'est écrit qu'après succès : un échec IDB
   * laisse le cache « sans propriétaire », la transition suivante re-purge.
   */
  async #purgePrivateCaches(identity: string | null): Promise<void> {
    await sessionOrchestrator.purgeIdentity();
    if (identity === null) {
      localStorage.removeItem(CACHE_OWNER_KEY);
    } else {
      localStorage.setItem(CACHE_OWNER_KEY, identity);
    }
    console.log(
      `[GlobalState] Cache local re-scopé : ${identity ?? "visiteur"}`,
    );
  }

  /**
   * Oublie le handle du topic après une remise à zéro du transport : le
   * handle SDK est mort avec la map, l'appeler ne ferait que re-soumettre
   * une map vide. Aucune donnée n'est touchée (ce n'est pas une purge).
   */
  #forgetUserRealtime(): void {
    this.#userRealtimeGeneration++;
    this.#userRealtimeUnsub = null;
  }

  /**
   * Désabonne le topic utilisateur. Le handle est retiré AVANT l'await :
   * `realtimeActive` redevient faux immédiatement, sans fenêtre où une
   * souscription morte passerait pour enregistrée. La génération invalide
   * un `setupRealtime` encore en vol.
   */
  async #teardownUserRealtime(): Promise<void> {
    this.#userRealtimeGeneration++;
    await this.#closeUserRealtimeHandle();
  }

  /** Ferme le handle courant sans changer de génération. */
  async #closeUserRealtimeHandle(): Promise<void> {
    const unsub = this.#userRealtimeUnsub;
    this.#userRealtimeUnsub = null;
    if (!unsub) return;
    try {
      await unsub();
    } catch (err) {
      console.error(
        "[GlobalState] Désabonnement du topic utilisateur échoué:",
        err,
      );
    }
  }

  /**
   * Déconnexion : ferme la session puis efface l'authentification.
   * `endSession` garantit l'ordre signaux → purge → transport (ADR 0007 §2) :
   * une livraison authentifiée avec l'identité sortante ne peut plus écrire
   * dans le cache après la purge. PocketBase : pas de cache centralisé à
   * détruire.
   */
  async logout(): Promise<void> {
    // L'utilisateur reprend la main sur le profil : le conflit est résolu.
    this.#identityFrozen = false;
    this.sessionConflict.isOpen = false;
    this.sessionConflict.externalEmail = null;
    this.#endingSession = true;
    try {
      await sessionOrchestrator.endSession();

      pbLogout();

      // Une intention persistée appartient à l'identité qui l'a créée : la
      // rejouer sous un autre compte réconcilierait un record étranger.
      clearPersistedIntentKeys();

      localStorage.removeItem("enka-user-name");
      localStorage.removeItem("enka-user-email");
      localStorage.removeItem("enka-user-id");

      // Même chemin que les autres transitions : purge des caches privés +
      // reset du marqueur d'identité (recipesStore préservé pour les
      // visiteurs — données publiques). Idempotent après la purge d'endSession :
      // c'est ici que le marqueur redevient « visiteur ».
      await this.#ensureCacheForIdentity(null);

      this.#user = null;
      this.#authInitialized = false;
      syncFreshnessStore.reset();

      console.log("[GlobalState] Déconnexion réussie");
    } catch (error) {
      console.error("[GlobalState] Erreur lors de la déconnexion:", error);
      throw error;
    } finally {
      this.#endingSession = false;
    }
  }

  /**
   * Vérifie si l'utilisateur courant est owner d'une équipe spécifique
   * @param teamId - L'ID de l'équipe à vérifier
   * @returns true si l'utilisateur a le rôle "owner" pour cette équipe
   */
  isTeamOwner(teamId: string): boolean {
    if (!this.#user) return false;

    const team = nativeTeamsStore.myTeams.find((t) => t.id === teamId);
    if (!team) return false;

    const member = team.members.find((m) => m.id === this.#user!.id);
    return member?.roles?.includes("owner") ?? false;
  }

  /**
   * Vérifie si l'utilisateur courant a un rôle spécifique pour une équipe
   * @param teamId - L'ID de l'équipe à vérifier
   * @param role - Le rôle à vérifier (ex: "owner", "member")
   * @returns true si l'utilisateur a ce rôle pour cette équipe
   */
  hasTeamRole(teamId: string, role: string): boolean {
    if (!this.#user) return false;

    const team = nativeTeamsStore.myTeams.find((t) => t.id === teamId);
    if (!team) return false;

    const member = team.members.find((m) => m.id === this.#user!.id);
    return member?.roles?.includes(role) ?? false;
  }

  // =============================================================================
  // CURRENT EVENT CONTEXT
  // =============================================================================

  #currentMainId = $derived.by(() => {
    const path = route.pathname;
    const mainId = route.params.id;

    // Vérifier si on est sur une route produits
    if (path.includes("/event/") && mainId) {
      console.log(`[GlobalState] ✅ currentMainId dérivé: ${mainId}`);
      return mainId;
    }

    console.log(
      `[GlobalState] ⚠️ Pas de mainId: path=${path}, params.id=${mainId}`,
    );
    return null;
  });

  get currentMainId() {
    return this.#currentMainId;
  }

  // =============================================================================
  // UI STATE
  // =============================================================================

  get isMobile() {
    return this.isMobileQuery.current;
  }

  get isDesktop() {
    return this.isDesktopQuery.current;
  }

  // =============================================================================
  // SMART HEADER STATE (Mobile only)
  // =============================================================================

  #lastScrollY = 0;
  #headerVisible = $state(true);
  #scrollDirection = $state<"up" | "down">("down");
  #scrollHandler: (() => void) | null = null;

  get headerVisible() {
    return this.#headerVisible;
  }

  get scrollDirection() {
    return this.#scrollDirection;
  }

  /**
   * Initialise la détection de scroll pour le smart header
   * Utilise un event listener natif car scrollY de svelte/reactivity/window
   * ne se met pas à jour après les navigations côté client (bug Svelte 5 #17412)
   */
  initializeScrollDirection() {
    // Éviter les doublons
    if (this.#scrollHandler) return;

    this.#scrollHandler = () => {
      const currentScroll = window.scrollY ?? 0;

      // Calcul de la direction du scroll
      if (currentScroll > this.#lastScrollY) {
        this.#scrollDirection = "down";
      } else if (currentScroll < this.#lastScrollY) {
        this.#scrollDirection = "up";
      }

      // Ne rien faire sur desktop pour le header
      if (this.isDesktop) {
        this.#headerVisible = true;
        this.#lastScrollY = currentScroll;
        return;
      }

      // Scroll down et au-delà de 100px → cacher le header (mobile only)
      if (currentScroll > this.#lastScrollY && currentScroll > 100) {
        this.#headerVisible = false;
      }
      // Scroll up → montrer le header (mobile only)
      else if (currentScroll < this.#lastScrollY) {
        this.#headerVisible = true;
      }

      // Mettre à jour la dernière position
      this.#lastScrollY = currentScroll;
    };

    window.addEventListener("scroll", this.#scrollHandler, { passive: true });
  }

  /**
   * Nettoie l'event listener de détection de scroll
   */
  destroyScrollDirection() {
    if (this.#scrollHandler) {
      window.removeEventListener("scroll", this.#scrollHandler);
      this.#scrollHandler = null;
    }
  }

  get userName() {
    // Utiliser le user authentifié si disponible, sinon localStorage
    return this.#user?.name || localStorage.getItem("enka-user-name") || "";
  }

  /** Accès aux toasts */
  get toasts() {
    return toastService.toasts;
  }

  /** Accès direct au service de toast */
  get toast() {
    return toastService;
  }

  modalOverride = $state({
    isOpen: false,
    conflicts: [],
  });

  modal = $state({
    isOpen: false,
  });

  backgroundOperation = $state({
    isRunning: false,
    name: "",
    progress: 0,
  });

  /**
   * Conflit d'identité inter-onglets : un autre onglet a pris un autre compte
   * dans ce profil navigateur. Le modal est impératif (non fermable, deux
   * actions) et le cache affiché reste celui de l'identité sortante — aucune
   * purge tant que l'utilisateur n'a pas choisi.
   */
  sessionConflict = $state({
    isOpen: false,
    externalEmail: null as string | null,
  });

  authModal = $state({
    isOpen: false,
    showLogin: true,
    /** Cible mémorisée par un guard refusé — rejouée après login. */
    pendingPath: null as string | null,
    /** Email prérempli (lien de réinitialisation de mot de passe). */
    prefillEmail: null as string | null,
    /**
     * Mode « session expirée » : bandeau dédié, croix/backdrop/Escape
     * désactivés (modale bloquante) et échappatoire « Continuer sans
     * compte » (logout propre → purge → home visiteur). Écrit uniquement
     * par le callback `onAuthError` de l'orchestrateur (refus serveur
     * 401/400) — jamais sur un échec réseau.
     */
    expired: false,
  });

  /**
   * Ouvre la modale d'authentification (header, home, reset password).
   * Efface l'intention mémorisée : une cible refusée il y a longtemps ne doit
   * pas ressurgir au login suivant.
   */
  openAuthModal(opts?: {
    showLogin?: boolean;
    prefillEmail?: string;
    expired?: boolean;
  }): void {
    this.authModal.pendingPath = null;
    this.authModal.prefillEmail = opts?.prefillEmail ?? null;
    this.authModal.showLogin = opts?.showLogin ?? true;
    this.authModal.expired = opts?.expired ?? false;
    this.authModal.isOpen = true;
  }

  /**
   * Ouvre la modale de connexion sur une cible refusée : la navigation
   * reprendra là après login, au lieu de laisser l'utilisateur sur l'accueil.
   */
  requestAuth(pathname: string): void {
    this.authModal.pendingPath = pathname;
    this.authModal.prefillEmail = null;
    this.authModal.showLogin = true;
    this.authModal.isOpen = true;
  }

  /**
   * Lit et oublie l'intention (usage unique) : un login ultérieur depuis
   * l'accueil ne doit pas renvoyer sur la dernière page refusée.
   */
  consumePendingPath(): string | null {
    const path = this.authModal.pendingPath;
    this.authModal.pendingPath = null;
    return path;
  }
}

export const globalState = new GlobalState();

// =============================================================================
// HOVER HELP STATE
// =============================================================================

/**
 * État partagé pour les messages d'aide au survol
 * Singleton pour partager le même état entre tous les composants
 */
export class HoverHelp {
  msg = $state("survolez des élément pour obtenir de l'aide");
  isExpanded = $state(true);

  get help() {
    return this.msg;
  }

  set help(val) {
    this.msg = val;
  }

  reset = () => {
    this.msg = "survolez des élément pour obtenir de l'aide";
  };

  toggle = () => {
    this.isExpanded = !this.isExpanded;
  };

  expand = () => {
    this.isExpanded = true;
  };

  collapse = () => {
    this.isExpanded = false;
  };
}

export const hoverHelp = new HoverHelp();
