import { MediaQuery } from "svelte/reactivity";

import { toastService } from "../services/toast.service.svelte";
import {
  getCurrentUser,
  logout as pbLogout,
  onAuthChange,
  type PBAuthUser,
} from "../services/pb-auth";
import { teamsStore } from "./TeamsStore.svelte";
import { eventsStore } from "./EventsStore.svelte";
import { syncFreshnessStore } from "./SyncFreshnessStore.svelte";
import { favoritesStore } from "./FavoritesStore.svelte";
import {
  db,
  presence,
  syncRegistry,
  SessionOrchestrator,
} from "$lib/db-sync/pb-sync";
import type { SessionStartOutcome } from "$lib/db-sync/session-orchestrator";
import { armIdentityBarrier } from "$lib/db-sync/identity-barrier";
import { clearPersistedIntentKeys } from "$lib/db-sync/intent-key";
import {
  getSessionRealtime,
  openSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { wireRealtimePresence } from "./realtime-presence";
import { safeStorage } from "$lib/utils/safe-storage";
import { hasLegacyAppwriteIdentity } from "$lib/auth/legacy-appwrite";
import type { AuthView } from "$lib/auth/auth-view";

/**
 * Issue de `completeLoginAfterAuth` : soit la session n'est pas ouverte (rien
 * à naviguer), soit elle l'est — avec la cible de navigation et le drapeau de
 * ré-authentification du même compte.
 */
export type LoginCompletion =
  | { authenticated: false }
  | { authenticated: true; target: string; reauthenticated: boolean };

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
 * Marqueur navigateur : une authentification PocketBase a déjà réussi ici.
 * Posé au boot avec session et à chaque login (mot de passe, reset auto-login,
 * OTP). Il coupe le bandeau cutover même après un logout, sans jamais toucher
 * aux clés Appwrite legacy (conservées en V1).
 */
const CUTOVER_RESOLVED_KEY = "enka-cutover-resolved";

/** Marqueur `enka-cutover-resolved` posé dans ce navigateur ? */
function isCutoverResolved(): boolean {
  return safeStorage.get(CUTOVER_RESOLVED_KEY) !== null;
}

/** Pose le marqueur de cutover résolu (idempotent). */
function markCutoverResolved(): void {
  safeStorage.set(CUTOVER_RESOLVED_KEY, "1");
}

/**
 * Contexte de cutover : le navigateur porte une trace Appwrite legacy, aucune
 * identité PocketBase n'existe et le marqueur n'est pas posé. Calculé à
 * l'ouverture de la modale — jamais au boot.
 */
function computeCutover(): boolean {
  return (
    hasLegacyAppwriteIdentity() &&
    getCurrentUser() === null &&
    !isCutoverResolved()
  );
}

/**
 * Câblage app des signaux SSE : la lib observe l'état du transport, l'app en
 * fait une **observation** de présence. `"up"` (chaque `PB_CONNECT`) prouve
 * le serveur joignable et le transport haut ; `"down"` (perte stable
 * débouncée) le dégrade ; `null` clos la session. Enregistré au chargement —
 * aucun transport créé tant qu'aucune déclaration n'existe.
 */
wireRealtimePresence();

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
  // Fraîcheur : canal distinct de la connectivité (ADR 0009 — fraîcheur des données).
  onSyncPass: (outcome, lastSyncAt) => {
    presence.recordPass(outcome);
    // Canal de fraîcheur non bloquant : il ne retarde pas le verdict de passe.
    void syncFreshnessStore.recordPassWithCache(outcome, lastSyncAt);
  },
  isAuthenticated: () => globalState.isAuthenticated,
  // Les ops favoris en file sont rejouées avant tout refresh serveur,
  // sinon le record reçu écraserait l'état optimiste local.
  refreshAuthToken: () => favoritesStore.refreshAfterDrain(),
  // Signaux SSE possédés par le cycle de vie de session (ADR 0011 — superviseur unique) :
  // `startSession` les ouvre, `endSession` les ferme. Idempotent — un boot
  // qui précède un login ne re-souscrit pas PB_CONNECT.
  ensureRealtimeSignals: () => openSessionRealtime(),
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
    // Une session PocketBase existe mais le serveur la refuse : le contexte
    // cutover (navigateur sans identité PB) ne s'applique pas. `expired` force
    // `cutover = false` et conserve son échappatoire.
    globalState.openAuthModal({ expired: true, cutover: false });
  },
});

class GlobalState {
  private isMobileQuery = new MediaQuery("max-width: 768px");
  private isDesktopQuery = new MediaQuery("min-width: 1024px");

  // =============================================================================
  // AUTHENTIFICATION
  // =============================================================================

  /**
   * Vue de l'identité : CETTE affectation est le seul site d'écriture. Tous les
   * chemins (notification SDK, boot, login, logout) y font converger le record
   * de l'`authStore`, qui est l'autorité — aucun état d'identité concurrent.
   */
  #user = $state<PBAuthUser | null>(null);
  #userTeams = $derived(teamsStore.myTeams.map((t) => t.id));
  #authInitialized = $state(false);
  // Transition d'identité venue d'un autre onglet : le listener `storage`
  // la marque avant que l'action différée de `onAuthChange` ne s'exécute.
  #externalTransition = false;
  // `pbLogout()` notifie `onAuthChange(null)` : la sortie locale porte déjà le
  // teardown, son microtask différé ne doit pas rejouer un logout, même après
  // que `#endingSession` a été relâché.
  #suppressAuthLogout = false;
  // Purge d'identité en vol — sérialise le watcher onAuthChange et les
  // appels explicites (boot, login) vers une seule purge.
  #identityPurge: Promise<void> | null = null;
  // Hydratation de session : `#localReady` = point de navigation (purge +
  // cache Dexie), `#hydration` = phase réseau (fetch + realtime).
  // `#localReadyFor` = identité de l'hydratation en vol : une présence seule
  // ne suffit pas, un autre compte doit repartir d'une purge et d'un fetch
  // propres. `#hydrationOutcome` = dernière issue connue, pour qu'un lecteur
  // tardif ne lise pas un succès par défaut.
  #localReady: Promise<void> | null = null;
  #localReadyFor: string | null = null;
  #hydration: Promise<SessionStartOutcome | null> | null = null;
  #hydrationOutcome: SessionStartOutcome | null = null;
  // Fermeture de session en cours : une hydratation qui atteint sa phase
  // réseau pendant le teardown est périmée (aucune souscription pour un
  // compte sortant), même si `#user` n'est pas encore remis à null.
  #endingSession = false;

  constructor() {
    // L'autorité est le record de l'authStore : la vue en est une projection,
    // alimentée par l'unique notification du SDK. `#publishIdentity` arme la
    // barrière AVANT de publier quand l'identité change, et diffère les effets
    // d'un microtask pour laisser le listener `storage` marquer une transition
    // externe (ADR 0011 — superviseur unique). Un refresh de même identité ne
    // déclenche ni armement ni purge.
    onAuthChange((user) => this.#publishIdentity(user, true));

    // Une seule identité par profil navigateur (ADR 0011 — superviseur unique) :
    // `storage` n'est délivré qu'aux autres onglets. Le SDK y réécrit son
    // authStore et notifie `onAuthChange` — ce listener ne fait que marquer
    // l'origine externe, il n'écrit aucune identité.
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => this.#handleStorage(event));
    }

    // Participants non-collection (ADR 0005) : déclarés une fois — la purge
    // des joinLinks et l'ouverture du topic utilisateur sont consommées par
    // l'orchestrateur via le registre, comme n'importe quel participant.
    syncRegistry.register({
      id: "joinLinks-cache",
      scope: "auth-scoped",
      purgeLocal: () => db.joinLinks.clear(),
    });
    const state = this;
    syncRegistry.register({
      id: "user-topics",
      scope: "auth-scoped",
      // Le topic naît du chemin de données de session (boot/login), comme
      // les collections : `loadLocalCache` ouvre la portée, le foyer de
      // session la retire au reset d'identité.
      loadCache: () => {
        const uid = state.userId;
        return uid ? state.#setupUserRealtime(uid) : Promise.resolve();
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

  /**
   * Marqueur d'origine externe (ADR 0011 — superviseur unique). Le SDK possède
   * la lecture de la valeur `storage` et notifie `onAuthChange` ; cet onglet ne
   * lit ni n'écrit l'identité ici — il sait seulement que la notification qui
   * suit vient d'un autre onglet, pour adopter le nouveau record sans gel ni
   * modale. Le drapeau est consommé par la transition, effacé aussi par toute
   * publication explicite (boot/login/logout).
   */
  #handleStorage(event: StorageEvent): void {
    if (event.key !== PB_AUTH_STORAGE_KEY) return;
    // Consommé par `#adoptIdentity`, pas par un timer : l'ordre des listeners
    // du même événement `storage` ne doit pas décider de l'adoption.
    this.#externalTransition = true;
  }

  /**
   * Unique site d'écriture de la vue d'identité. Le record fourni est toujours
   * l'autorité (notification SDK ou `getCurrentUser()`), jamais une copie
   * approximative. Sur changement d'identité, la barrière est armée
   * SYNCHRONEMENT avant la publication ; les effets (cache, session, avis) sont
   * différés d'un microtask quand la source est la notification, pour que le
   * marqueur `storage` soit déjà posé.
   */
  #publishIdentity(
    user: PBAuthUser | null,
    fromAuthNotification: boolean,
  ): void {
    const previousId = this.#user?.id ?? null;
    const nextId = user?.id ?? null;
    const changed = previousId !== nextId;

    if (changed) {
      // Avant toute publication : les passes capturées sous l'identité
      // sortante sont révoquées immédiatement (ADR 0008 — garde au point
      // d'écriture).
      this.#beginIdentityTransition();
    }
    this.#user = user;

    // Seule la notification SDK déclenche les effets de transition : boot,
    // login et logout explicites pilotent les leurs (purge, hydratation,
    // teardown). Sinon `initializeAuth` visiteur rejouerait un logout.
    if (!fromAuthNotification) {
      this.#externalTransition = false;
      return;
    }
    if (!changed) return;
    queueMicrotask(() => this.#adoptIdentity(nextId));
  }

  /** Arme la barrière d'identité au début d'une transition, avant publication. */
  #beginIdentityTransition(): void {
    armIdentityBarrier();
  }

  /**
   * Effets d'un changement d'identité : session effacée → sortie ; autre
   * identité adoptée depuis un autre onglet → cache aligné, session rouverte
   * et avis non bloquant. Un login local est piloté par
   * `refreshAuthAfterLogin` : aucun double hydratation ici.
   */
  #adoptIdentity(nextId: string | null): void {
    const external = this.#externalTransition;
    this.#externalTransition = false;
    if (nextId === null) {
      // `pbLogout()` notifie aussi `onAuthChange(null)` : la sortie locale
      // porte déjà le teardown, ne pas le rejouer — y compris quand son
      // microtask s'exécute après le relâchement de `#endingSession`.
      if (!this.#suppressAuthLogout) void this.logout();
      return;
    }
    if (!external) return;
    const user = getCurrentUser();
    if (!user || user.id !== nextId) return;
    void this.#adoptExternalIdentity(user);
  }

  /**
   * Adoption inter-onglets : l'autre onglet a déjà purgé la base partagée et
   * posé le marqueur ; `#ensureCacheForIdentity` est donc un no-op quand tout
   * est aligné. La vue suit le cache, sans gel ni modale — un avis non
   * bloquant explique le changement.
   */
  async #adoptExternalIdentity(user: PBAuthUser): Promise<void> {
    console.log(
      `[GlobalState] Identité adoptée depuis un autre onglet: ${user.name}`,
    );
    try {
      await this.#ensureCacheForIdentity(user.id);
      this.#startHydration(user);
      toastService.info(
        "Compte changé dans un autre onglet — données mises à jour",
      );
    } catch (err) {
      console.error(
        "[GlobalState] Adoption de l'identité externe échouée:",
        err,
      );
    }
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

    try {
      const user = getCurrentUser();
      // Boot : le record est publié même si le token est localement expiré —
      // identité et validité sont deux notions (le refresh proactif tranche).
      this.#publishIdentity(user, false);
      if (user) {
        safeStorage.set("enka-user-name", user.name);
        safeStorage.set("enka-user-email", user.email);
        safeStorage.set("enka-user-id", user.id);
        // Boot avec session : le navigateur a une identité PB établie, le
        // bandeau cutover ne doit plus réapparaître (même après logout).
        markCutoverResolved();
        console.log(`[GlobalState] Authentifié: ${user.name}`);
      } else {
        console.log("[GlobalState] Utilisateur non connecté");
      }
    } catch (error) {
      console.log("[GlobalState] Utilisateur non connecté", error);
    } finally {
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
    if (!user) return;

    // Synchrone : `authGuard` lit `isAuthenticated` dès la navigation qui
    // suit, la vue doit être publiée avant le premier `await`. Le même compte
    // (refresh, `users.update`) ne déclenche ni armement ni purge.
    this.#publishIdentity(user, false);

    safeStorage.set("enka-user-name", user.name);
    safeStorage.set("enka-user-email", user.email);
    safeStorage.set("enka-user-id", user.id);
    // Première authentification réussie (login mot de passe, reset auto-login,
    // OTP) : le contexte cutover est résolu pour ce navigateur.
    markCutoverResolved();

    if (!this.#localReady || this.#localReadyFor !== user.id) {
      this.#startHydration(user);
    }
    return this.#localReady!;
  }

  /**
   * Fin de connexion commune à tous les chemins d'authentification (mot de
   * passe, code OTP, auto-login après reset) : ouvre la session au point
   * « cache local prêt », signale la présence, arme la sûreté en cas de
   * ré-authentification du même compte et le toast d'hydratation, puis rend la
   * cible de navigation. Les composants ne gardent que leurs effets
   * d'interface (fermeture de modale, `preload`, navigation avec garde
   * d'origine).
   *
   * `expired` est lu puis effacé ici : il porte le signal de ré-authentification
   * et n'a plus de sens une fois la session rouverte.
   */
  async completeLoginAfterAuth(): Promise<LoginCompletion> {
    const wasExpired = this.authModal.expired;
    const previousUserId = this.userId;
    this.authModal.expired = false;

    // Point de coupe : purge d'identité + cache Dexie. La synchronisation
    // réseau continue derrière la navigation (les stores sont des singletons,
    // rien ne l'interrompt).
    await this.refreshAuthAfterLogin();
    if (!this.isAuthenticated) return { authenticated: false };

    // La session est de nouveau valide : seule l'évidence d'expiration est
    // effacée. Le statut de connectivité repart de zéro et ce sont les
    // observations suivantes (resync, SSE) qui tranchent.
    presence.recordAuthOk();

    const target = this.consumePendingPath() ?? "/dashboard";

    // Ré-auth même compte : rester sur sa page (pas de redirection côté
    // composant), resync delta en fond, SSE rétabli. `refreshAuthAfterLogin`
    // relance une hydratation quand aucune n'est en vol ; le déclencheur de
    // sûreté couvre le cas où une passe était déjà en cours pour la même
    // identité.
    if (
      wasExpired &&
      previousUserId !== null &&
      previousUserId === this.userId
    ) {
      sessionOrchestrator.notifyAuthSafety();
      return { authenticated: true, target, reauthenticated: true };
    }

    // Feedback différé : la navigation est immédiate, ce toast ne s'affiche
    // qu'une fois les données réellement à jour (ou hors ligne assumé, session
    // morte, accès refusé). Une hydratation remplacée/suspendue n'annonce rien.
    void this.hydration.then((outcome) => {
      if (!this.isAuthenticated) return;
      if (outcome === "complete") {
        toastService.success("Vos données sont à jour");
      } else if (outcome === "forbidden") {
        toastService.warning("Accès refusé : données mises en cache", {
          autoCloseDelay: 5000,
        });
      } else if (outcome === "refused") {
        toastService.warning("Session expirée", { autoCloseDelay: 3000 });
      } else if (outcome === "incomplete") {
        toastService.warning("Mode hors ligne : données mises en cache", {
          autoCloseDelay: 5000,
        });
      }
    });

    return { authenticated: true, target, reauthenticated: false };
  }

  /**
   * Résout à la fin de la phase réseau avec son issue (`complete` = tous les
   * stores à jour ; `incomplete` = mode hors ligne assumé ; `refused` =
   * session morte ; `forbidden` = accès refusé aux données). `null` quand
   * aucune hydratation n'a eu lieu. Ne rejette jamais : une sync incomplète
   * se lit comme une session en mode hors ligne, pas comme un login raté.
   *
   * L'issue reste lisible après coup : une fois la phase terminée, la
   * promesse n'existe plus mais `#hydrationOutcome` porte le même verdict.
   */
  get hydration(): Promise<SessionStartOutcome | null> {
    return this.#hydration ?? Promise.resolve(this.#hydrationOutcome);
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
      let outcome: SessionStartOutcome | null = null;
      try {
        if (!isCurrentUser()) {
          outcome = "superseded";
          return outcome;
        }

        // Phases réseau + realtime + extensions : le chemin unique du boot
        // et du login (orchestrateur, requêtes registre). L'issue est exposée
        // telle quelle par `hydration` — une session incomplète reste ouverte
        // en mode hors ligne ; un échec réseau n'est pas une erreur d'auth,
        // il se lit sur le verdict d'hydratation. `isStale` = session
        // remplacée en vol (négatif du guard d'identité).
        outcome = await sessionOrchestrator.startSession(
          { userId: user.id },
          () => !isCurrentUser(),
        );

        console.log(
          `[GlobalState] Session prête: ${user.name} (${this.userTeams.length} équipes)`,
        );
      } catch (error) {
        // Session ouverte, phase réseau interrompue : l'app affiche le cache
        // local (mode hors ligne), ce n'est pas une erreur d'authentification.
        outcome = "incomplete";
        console.error(
          "[GlobalState] Synchronisation de session incomplète:",
          error,
        );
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
        }
      }

      return outcome;
    });

    this.#hydration = full;
  }

  /**
   * Déclare le topic SSE custom de l'utilisateur (`user_${userId}`) à la
   * session temps réel. La clé porte l'identité : une même identité rétablie
   * remplace la déclaration (pas d'empilement), et un topic d'une autre
   * session ne peut pas s'y substituer.
   *
   * Effets des messages (inchangés) :
   *   - team_joined / team_left : reset des curseurs AVANT resync ;
   *   - team_updated : rafraîchissement des events.
   */
  async #setupUserRealtime(userId: string): Promise<void> {
    const topic = `user_${userId}`;
    const session = getSessionRealtime();
    // La clé porte l'identité : un changement de compte sans `endSession`
    // (réauth autre compte après expiration) créerait une clé nouvelle sans
    // jamais retirer l'ancienne. Une seule identité déclarée à la fois.
    for (const diagnostic of session.diagnostics()) {
      if (diagnostic.key.startsWith("user_") && diagnostic.key !== topic) {
        await session.undeclare(diagnostic.key);
        console.log(`[GlobalState] Topic custom retiré: ${diagnostic.key}`);
      }
    }
    session.declare({
      key: topic,
      topic,
      onEvent: (event) => {
        // Le superviseur a déjà retiré la déclaration d'une session close ;
        // cette garde couvre la livraison déjà en file : elle ne doit pas
        // écrire pour un compte sorti (ADR 0011 — superviseur unique).
        if (this.#endingSession || this.#user?.id !== userId) return;
        // Le superviseur n'attend pas les handlers : les effets (resync,
        // rafraîchissement) portent leurs propres gardes.
        void this.#handleUserTopicEvent(event);
      },
    });
    console.log(`[GlobalState] Topic custom déclaré: ${topic}`);
  }

  async #handleUserTopicEvent(e: unknown): Promise<void> {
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
  }

  // =============================================================================
  // CACHE IDENTITY — re-scope du cache local aux transitions d'identité
  // =============================================================================

  #cacheOwner(): string | null {
    return safeStorage.get(CACHE_OWNER_KEY);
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
   * Purge unique des caches liés à l'identité. La liste vient du registre
   * (`withCapability("purgeLocal")` via l'orchestrateur) : les participants
   * publics (recettes, catalogues) ne déclarent pas la capacité et ne sont
   * jamais purgés. Le marqueur n'est posé que si aucun participant n'a échoué :
   * un échec IDB laisse le cache « sans propriétaire », la transition suivante
   * re-purge.
   */
  async #purgePrivateCaches(identity: string | null): Promise<void> {
    const result = await sessionOrchestrator.purgeIdentity();
    if (result.failed.length > 0) {
      console.error(
        "[GlobalState] Purge incomplète — marqueur de cache conservé:",
        result.failed,
      );
      return;
    }
    if (identity === null) {
      safeStorage.remove(CACHE_OWNER_KEY);
    } else {
      safeStorage.set(CACHE_OWNER_KEY, identity);
    }
    console.log(
      `[GlobalState] Cache local re-scopé : ${identity ?? "visiteur"}`,
    );
  }

  /**
   * Déconnexion : livraison arrêtée → déclarations retirées → purge →
   * effacement du token (ADR 0011 — superviseur unique). `endSession` possède
   * les trois premières étapes et rend un résultat agrégé : le marqueur de
   * cache n'est retiré que si tous les participants ont réussi, et le token
   * est effacé quoi qu'il arrive — une panne IndexedDB ne doit jamais
   * laisser un compte connecté.
   */
  async logout(): Promise<void> {
    this.sessionConflict.isOpen = false;
    this.sessionConflict.externalEmail = null;
    this.#endingSession = true;
    let purgeFailed = true;
    try {
      const result = await sessionOrchestrator.endSession();
      purgeFailed = result.failed.length > 0;
      if (purgeFailed) {
        console.error(
          "[GlobalState] Déconnexion avec purge incomplète:",
          result.failed,
        );
      }
    } catch (error) {
      console.error("[GlobalState] Fermeture de session échouée:", error);
    } finally {
      // Le token est effacé dans TOUS les chemins, y compris une panne IDB.
      // Le microtask que cette notification enfile doit être ignoré : la
      // sortie locale est déjà en cours.
      this.#suppressAuthLogout = true;
      pbLogout();
      // Le reset est enfile APRÈS la notification : son microtask (adopt) doit
      // voir le drapeau encore posé avant qu'on le relâche.
      queueMicrotask(() => {
        this.#suppressAuthLogout = false;
      });
      // Une intention persistée appartient à l'identité qui l'a créée : la
      // rejouer sous un autre compte réconcilierait un record étranger.
      clearPersistedIntentKeys();
      safeStorage.remove("enka-user-name");
      safeStorage.remove("enka-user-email");
      safeStorage.remove("enka-user-id");
      if (!purgeFailed) safeStorage.remove(CACHE_OWNER_KEY);
      this.#publishIdentity(null, false);
      this.#authInitialized = false;
      syncFreshnessStore.reset();
      this.#endingSession = false;
    }
    console.log("[GlobalState] Déconnexion réussie");
  }

  /**
   * Vérifie si l'utilisateur courant est owner d'une équipe spécifique
   * @param teamId - L'ID de l'équipe à vérifier
   * @returns true si l'utilisateur a le rôle "owner" pour cette équipe
   */
  isTeamOwner(teamId: string): boolean {
    if (!this.#user) return false;

    const team = teamsStore.myTeams.find((t) => t.id === teamId);
    if (!team) return false;

    const member = team.members.find((m) => m.id === this.#user!.id);
    return member?.roles?.includes("owner") ?? false;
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
    return this.#user?.name || safeStorage.get("enka-user-name") || "";
  }

  /**
   * Ancien état de modale impérative, conservé pour les composants qui le
   * lisent. L'adoption inter-onglets est désormais automatique (vue dérivée du
   * record, avis non bloquant) : `isOpen` reste à false, aucun gel ni choix
   * bloquant n'est demandé à la personne.
   */
  sessionConflict = $state({
    isOpen: false,
    externalEmail: null as string | null,
  });

  authModal = $state({
    isOpen: false,
    showLogin: true,
    /** Vue d'ouverture explicite (prioritaire sur `showLogin`). */
    initialView: null as AuthView | null,
    /** Cible mémorisée par un guard refusé — rejouée après login. */
    pendingPath: null as string | null,
    /** Email prérempli (lien de réinitialisation de mot de passe). */
    prefillEmail: null as string | null,
    /**
     * Contexte cutover Appwrite → PocketBase : bandeau explicatif et actions
     * de récupération dans la modale. Calculé à l'ouverture (trace legacy sans
     * session PB ni marqueur résolu) — jamais au boot. Fermer le bandeau ne fait
     * ni logout ni purge. `expired` le force à faux.
     */
    cutover: false,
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
    /** Surcharge explicite du contexte cutover ; sinon calculé à l'ouverture. */
    cutover?: boolean;
    /** Vue d'ouverture explicite (repli « mot de passe oublié »). */
    initialView?: AuthView;
  }): void {
    const expired = opts?.expired ?? false;
    this.authModal.pendingPath = null;
    this.authModal.prefillEmail = opts?.prefillEmail ?? null;
    this.authModal.showLogin = opts?.showLogin ?? true;
    this.authModal.initialView = opts?.initialView ?? null;
    this.authModal.expired = expired;
    // `expired` (session PB refusée) et `cutover` (aucune identité PB) sont
    // exclusifs : le mode bloquant ne porte jamais le bandeau cutover.
    this.authModal.cutover = expired
      ? false
      : (opts?.cutover ?? computeCutover());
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
    // Un guard refusé revient à la connexion : une vue d'ouverture explicite
    // laissée par une demande précédente ne doit pas ressurgir.
    this.authModal.initialView = null;
    this.authModal.cutover = computeCutover();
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
