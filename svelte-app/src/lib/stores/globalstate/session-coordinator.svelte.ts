/**
 * Câblage app de la lib db-sync et mécanique de session. La lib reste ignorante
 * de l'identité et de l'UI : l'orchestrateur reçoit des callbacks injectés
 * (`AuthIdentity`, `AuthUI`), construits avant toute façade — aucun accès à
 * `globalState` pendant la construction.
 *
 * Participants non-collection déclarés une fois au chargement ; aucune session
 * n'est ouverte au chargement, seul le superviseur temps réel est armé. Boot,
 * login, adoption et sortie partagent ce module comme unique propriétaire du
 * démarrage de session ; l'app ne garde que l'affichage de l'issue.
 */

import { setAuthRefusalListener } from "$lib/db-sync/auth-refusal";
import {
  db,
  clearGuarded,
  presence,
  syncRegistry,
  SessionOrchestrator,
} from "$lib/db-sync/pb-sync";
import type { SessionStartOutcome } from "$lib/db-sync/session-orchestrator";
import { setSessionProof } from "$lib/db-sync/session-proof";
import { clearPersistedIntentKeys } from "$lib/db-sync/intent-key";
import {
  getSessionRealtime,
  openSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { wireRealtimePresence } from "$lib/stores/realtime-presence";
import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";
import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";
import { toastService } from "$lib/services/toast.service.svelte";
import {
  getCurrentUser,
  logout as pbLogout,
  type PBAuthUser,
} from "$lib/services/pb-auth";
import { safeStorage } from "$lib/utils/safe-storage";
import { authIdentity, type AuthIdentity } from "./auth-identity.svelte";
import { authUI, markCutoverResolved, type AuthUI } from "./auth-ui.svelte";
import { sessionState } from "./session-state.svelte";

/**
 * Marqueur localStorage de l'identité qui a produit le cache Dexie courant.
 * Sans lui, un résidu de session précédente (onglet fermé sans logout, token
 * expiré) survit aux transitions : le curseur syncMeta de l'ancienne identité
 * rend la delta sync muette au login et le fallback full-fetch est bloqué par
 * les lignes résiduelles (localCount > 0).
 */
const CACHE_OWNER_KEY = "enka-cache-owner";

/** Vue minimale des équipes injectée : évite un import runtime du store ici. */
type TeamView = { id: string; members: Array<{ id: string; roles: string[] }> };
type TeamsView = { readonly myTeams: readonly TeamView[] };

export class SessionCoordinator {
  readonly sessionOrchestrator: SessionOrchestrator;
  // Fermeture en cours : une livraison realtime tardive ne doit pas écrire
  // pour une session en train de se terminer.
  #endingSession = false;
  // Purge d'identité en vol — sérialise le watcher onAuthChange et les appels
  // explicites (boot, login, logout) vers une seule purge.
  #identityPurge: Promise<void> | null = null;
  // `#localReady` = point de navigation (purge + cache Dexie), `#hydration` =
  // phase réseau (fetch + realtime). `#localReadyFor` porte l'identité de
  // l'hydratation en vol : un autre compte repart d'une purge et d'un fetch.
  #localReady: Promise<void> | null = null;
  #localReadyFor: string | null = null;
  #hydration: Promise<SessionStartOutcome | null> | null = null;
  #hydrationOutcome: SessionStartOutcome | null = null;
  // Le store d'équipes est injecté : le dérivé lit `myTeams` sans import
  // runtime inverse, ce qui évite un cycle avec la façade.
  #teamsStore: TeamsView | null = null;
  #userTeams = $derived(this.#teamsStore?.myTeams.map((t) => t.id) ?? []);
  // Le rafraîchissement des events est injecté pour la même raison : aucun
  // import du store depuis ce module.
  #onTeamUpdate: (() => Promise<void>) | null = null;
  // Un `team_updated` sans handler ne rafraîchit rien : journalisé une seule
  // fois pour rendre le câblage manquant visible sans noyer la console.
  #missingTeamUpdateHandlerWarned = false;

  /**
   * Point de convergence unique de tous les refus d'authentification (401
   * `afterSend`, 400/401 d'`authRefresh`, refus de la preuve de session) :
   * marque l'état de session expiré et ouvre la modale bloquante. Sans
   * identité, `markExpired()` est un no-op : rien à expirer, aucune modale.
   * Idempotent — modale déjà ouverte → saisie, préfill et vue conservés, pas
   * de ré-ouverture, `cutover` forcé à faux.
   */
  #handleAuthExpired = (): void => {
    sessionState.markExpired();
    // Refus sans identité : rien à expirer, ne pas bloquer un visiteur.
    if (sessionState.status !== "expired") return;
    // Une session PocketBase refusée n'est pas un navigateur sans identité PB :
    // le bandeau cutover ne s'applique pas.
    this.ui.authModal.cutover = false;
    if (!this.ui.authModal.isOpen) this.ui.openAuthModal({ cutover: false });
  };

  constructor(
    private readonly identity: AuthIdentity,
    private readonly ui: AuthUI,
  ) {
    // Les effets de transition sont injectés dans le pont : ce module possède
    // la sortie locale et l'adoption inter-onglets, sans import de la façade.
    this.identity.setLocalLogout(() => this.logout());
    this.identity.setExternalAdoption((user) =>
      this.adoptExternalIdentity(user),
    );

    // Un seul callback de refresh pour l'orchestrateur ET la preuve de session
    // (invariant : le drain des favoris précède `authRefresh`).
    const refreshAuthToken = () => favoritesStore.refreshAfterDrain();
    setSessionProof(refreshAuthToken);
    // Tous les refus d'auth convergent vers le même point app-side.
    setAuthRefusalListener(() => this.#handleAuthExpired());

    // Câblage app des signaux SSE : la lib observe l'état du transport, l'app
    // en fait une observation de présence. Enregistré au chargement — aucun
    // transport créé tant qu'aucune déclaration n'existe.
    wireRealtimePresence();

    // Orchestrateur de session (ADR 0005) — singleton app-side : la lib est
    // construite avec ses callbacks (statut, mode de session) et ne connaît ni
    // StatusBar ni le concept d'identité. main.ts délègue ses déclencheurs
    // (visibilitychange/pageshow/online/reconnexion SSE) ici.
    this.sessionOrchestrator = new SessionOrchestrator({
      // Le verdict de direct est une observation : la présence en dérive
      // l'affichage, et une preuve positive ultérieure la réfute.
      onStatus: (status) => {
        if (status === "unreachable") presence.recordPass("incomplete");
        else presence.recordRealtime(status === "connected");
      },
      // Fraîcheur : canal distinct de la connectivité (ADR 0009).
      onSyncPass: (outcome, lastSyncAt) => {
        presence.recordPass(outcome);
        // Canal de fraîcheur non bloquant : il ne retarde pas le verdict de passe.
        void syncFreshnessStore.recordPassWithCache(outcome, lastSyncAt);
      },
      isAuthenticated: () => this.identity.isAuthenticated,
      isAuthExpired: () => sessionState.status === "expired",
      // Les ops favoris en file sont rejouées avant tout refresh serveur,
      // sinon le record reçu écraserait l'état optimiste local.
      refreshAuthToken,
      // Signaux SSE possédés par le cycle de vie de session (ADR 0011) :
      // `startSession` les ouvre, `endSession` les ferme. Idempotent — un boot
      // qui précède un login ne re-souscrit pas PB_CONNECT.
      ensureRealtimeSignals: () => openSessionRealtime(),
      /**
       * Refus d'authentification (401 partout ; 400 sur le seul `authRefresh`) :
       * la session est morte côté serveur. L'app marque l'état de session
       * expiré (priorité d'affichage StatusBar) et ouvre la modale bloquante de
       * réauthentification. Un échec réseau (status 0) ou un refus de permission
       * (403/404) ne passe jamais ici — l'orchestrateur les tranche
       * respectivement en « unreachable » et `forbidden` sans modale. Même point
       * de convergence que le canal `auth-refusal` (afterSend / refreshAuthToken).
       */
      onAuthError: () => this.#handleAuthExpired(),
    });

    // Participants non-collection (ADR 0005) : déclarés une fois — la purge
    // des joinLinks et l'ouverture du topic utilisateur sont consommées par
    // l'orchestrateur via le registre, comme n'importe quel participant.
    syncRegistry.register({
      id: "joinLinks-cache",
      scope: "auth-scoped",
      purgeLocal: async () => {
        await clearGuarded(db.joinLinks);
      },
    });
    syncRegistry.register({
      id: "user-topics",
      scope: "auth-scoped",
      // Le topic naît du chemin de données de session (boot/login), comme
      // les collections : `loadLocalCache` ouvre la portée, le foyer de
      // session la retire au reset d'identité.
      loadCache: () => {
        const uid = this.identity.userId;
        return uid ? this.setupUserRealtime(uid) : Promise.resolve();
      },
    });
  }

  setTeamsStore(store: TeamsView): void {
    this.#teamsStore = store;
  }

  setTeamUpdateHandler(handler: () => Promise<void>): void {
    this.#onTeamUpdate = handler;
  }

  get userTeams() {
    return this.#userTeams;
  }

  /**
   * Initialise l'authentification
   * Récupère uniquement l'utilisateur connecté (pas les stores)
   */
  async initializeAuth(): Promise<void> {
    if (this.identity.authInitialized) {
      console.log("[SessionCoordinator] Authentification déjà initialisée");
      return;
    }

    console.log("[SessionCoordinator] Initialisation de l'authentification...");

    try {
      const user = getCurrentUser();
      // Boot : le record est publié même si le token est localement expiré —
      // identité et validité sont deux notions (le refresh proactif tranche).
      this.identity.publish(user, false);
      if (user) {
        // Boot avec session : le navigateur a une identité PB établie, le
        // bandeau cutover ne doit plus réapparaître (même après logout).
        markCutoverResolved();
        console.log(`[SessionCoordinator] Authentifié: ${user.name}`);
      } else {
        console.log("[SessionCoordinator] Utilisateur non connecté");
      }
      user ? sessionState.markActive() : sessionState.markAnonymous();
    } catch (error) {
      console.log("[SessionCoordinator] Utilisateur non connecté", error);
      sessionState.markAnonymous();
    } finally {
      this.identity.markInitialized();
      // Boot : purge des résidus d'une session précédente (visiteur ou autre
      // identité) — sans elle, le curseur d'un tiers rend la delta sync muette
      // au prochain login. Ne bloque pas le boot en cas d'échec IDB.
      await this.#ensureCacheForIdentity(this.identity.userId).catch((err) =>
        console.error(
          "[SessionCoordinator] Purge du cache au boot échouée:",
          err,
        ),
      );
    }
  }

  /**
   * Ouvre la session authentifiée après un login/inscription réussie.
   *
   * Résout au point « cache local prêt » (purge d'identité + `loadCache`) :
   * c'est le seul état dont la navigation a besoin pour afficher des données
   * cohérentes. La phase réseau continue en arrière-plan — son issue est
   * exposée par `hydration`.
   *
   * Idempotent : deux appels concurrents pour la même identité partagent la
   * même hydratation ; un autre compte repart d'une hydratation neuve. Rend
   * `true` si une hydratation neuve a été lancée, `false` sinon.
   */
  async refreshAuthAfterLogin(): Promise<boolean> {
    const user = getCurrentUser();
    if (!user) return false;

    // Synchrone : `authGuard` lit `isAuthenticated` dès la navigation qui
    // suit, la vue doit être publiée avant le premier `await`.
    this.identity.publish(user, false);
    sessionState.markActive();

    // Première authentification réussie (login mot de passe, reset auto-login,
    // OTP) : le contexte cutover est résolu pour ce navigateur.
    markCutoverResolved();

    const hydrationStarted =
      !this.#localReady || this.#localReadyFor !== user.id;
    if (hydrationStarted) this.startHydration(user);
    await this.#localReady!; // point de coupe « cache local prêt »
    return hydrationStarted;
  }

  /**
   * Adoption inter-onglets : l'autre onglet a déjà purgé la base partagée et
   * posé le marqueur ; `#ensureCacheForIdentity` est donc un no-op quand tout
   * est aligné. La vue suit le cache, sans gel ni modale — un avis non
   * bloquant explique le changement.
   */
  async adoptExternalIdentity(user: PBAuthUser): Promise<void> {
    console.log(
      `[SessionCoordinator] Identité adoptée depuis un autre onglet: ${user.name}`,
    );
    try {
      await this.#ensureCacheForIdentity(user.id);
      this.startHydration(user);
      sessionState.markActive();
      toastService.info(
        "Compte changé dans un autre onglet — données mises à jour",
      );
    } catch (err) {
      console.error(
        "[SessionCoordinator] Adoption de l'identité externe échouée:",
        err,
      );
    }
  }

  /**
   * Résout à la fin de la phase réseau avec son issue (`complete` = tous les
   * stores à jour ; `incomplete` = mode hors ligne assumé ; `refused` =
   * session morte ; `forbidden` = accès refusé). `null` quand aucune
   * hydratation n'a eu lieu. Ne rejette jamais.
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
    const authenticated = this.identity.isAuthenticated;
    const targets = syncRegistry
      .withCapability("loadCache")
      .filter((p) =>
        authenticated ? p.scope !== "event-scoped" : p.scope === "public",
      );
    return Promise.all(targets.map((p) => p.loadCache!())).then(() => {});
  }

  /**
   * Démarre la session au boot : cache local puis phase réseau, sous un seul
   * propriétaire. En visiteur, la passe publique s'exécute sans signaux SSE —
   * l'orchestrateur les conditionne déjà à la présence d'une identité.
   *
   * La dédup par identité est partagée avec l'hydratation login/adoption : la
   * clé `null` du boot visiteur ne fusionne jamais avec une session
   * authentifiée ultérieure. `hydration` expose le même verdict dans les deux
   * branches et ne rejette jamais.
   */
  startBootSession(
    onLocalReady?: () => void,
  ): Promise<SessionStartOutcome | null> {
    const userId = this.identity.userId;
    if (this.#localReady && this.#localReadyFor === userId) {
      return this.#hydration ?? Promise.resolve(this.#hydrationOutcome);
    }

    const local = (async () => {
      try {
        // `initializeAuth` a déjà re-scopé le cache au boot : pas de seconde purge.
        await this.loadLocalCache();
      } catch (err) {
        console.error(
          "[SessionCoordinator] Cache local indisponible au boot:",
          err,
        );
      }
      onLocalReady?.();
    })();
    this.#localReady = local;
    this.#localReadyFor = userId;

    const isStale =
      userId === null
        ? () => this.identity.isAuthenticated
        : () => this.identity.userId !== userId;

    const full = local.then(async () => {
      let outcome: SessionStartOutcome | null = null;
      try {
        outcome = await this.sessionOrchestrator.startSession(
          { userId },
          isStale,
        );
      } catch (error) {
        // Une phase réseau interrompue est un mode hors ligne, pas un login raté.
        outcome = "incomplete";
        console.error(
          "[SessionCoordinator] Synchronisation de session incomplète:",
          error,
        );
      } finally {
        if (this.#localReady === local) {
          this.#localReady = null;
          this.#localReadyFor = null;
        }
        if (this.#hydration === full) {
          this.#hydration = null;
          this.#hydrationOutcome = outcome;
        }
      }
      return outcome;
    });

    this.#hydration = full;
    return full;
  }

  startHydration(user: PBAuthUser): void {
    console.log("[SessionCoordinator] Hydratation de la session...");
    // Une session remplacée en vol (logout, autres identifiants) ne doit ni
    // peupler les stores ni souscrire au realtime pour un compte sorti.
    const isCurrentUser = () =>
      !this.#endingSession && this.identity.userId === user.id;

    const local = (async () => {
      try {
        // Ferme la course auth/stores : si le cache porte encore l'identité
        // précédente (résidu de session crashée), la purge AVANT les 3 phases
        // évite une delta sync muette (curseur étranger + fallback bloqué).
        await this.#ensureCacheForIdentity(user.id).catch((err) =>
          console.error(
            "[SessionCoordinator] Purge du cache au login échouée:",
            err,
          ),
        );

        // Phase 0: cache IDB des stores — la navigation attend ce point.
        await this.loadLocalCache();
      } catch (err) {
        // Un cache local indisponible ne doit pas condamner la session :
        // les stores se rempliront par la phase réseau.
        console.error("[SessionCoordinator] Hydratation locale échouée:", err);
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
        // en mode hors ligne ; un échec réseau n'est pas une erreur d'auth.
        outcome = await this.sessionOrchestrator.startSession(
          { userId: user.id },
          () => !isCurrentUser(),
        );

        console.log(
          `[SessionCoordinator] Session prête: ${user.name} (${this.userTeams.length} équipes)`,
        );
      } catch (error) {
        // Session ouverte, phase réseau interrompue : l'app affiche le cache
        // local (mode hors ligne), ce n'est pas une erreur d'authentification.
        outcome = "incomplete";
        console.error(
          "[SessionCoordinator] Synchronisation de session incomplète:",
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
   * jamais purgés. Le marqueur n'est posé que si aucun participant n'a échoué.
   */
  async #purgePrivateCaches(identity: string | null): Promise<void> {
    const result = await this.sessionOrchestrator.purgeIdentity();
    if (result.failed.length > 0) {
      console.error(
        "[SessionCoordinator] Purge incomplète — marqueur de cache conservé:",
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
      `[SessionCoordinator] Cache local re-scopé : ${identity ?? "visiteur"}`,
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
    this.#endingSession = true;
    let purgeFailed = true;
    try {
      const result = await this.sessionOrchestrator.endSession();
      purgeFailed = result.failed.length > 0;
      if (purgeFailed) {
        console.error(
          "[SessionCoordinator] Déconnexion avec purge incomplète:",
          result.failed,
        );
      }
    } catch (error) {
      console.error(
        "[SessionCoordinator] Fermeture de session échouée:",
        error,
      );
    } finally {
      // Le token est effacé dans TOUS les chemins, y compris une panne IDB.
      // Le microtask que cette notification enfile doit être ignoré : la
      // sortie locale est déjà en cours.
      this.identity.beginLocalLogout();
      pbLogout();
      // Le reset est enfile APRÈS la notification : son microtask (adopt) doit
      // voir le drapeau encore posé avant qu'on le relâche.
      queueMicrotask(() => {
        this.identity.endLocalLogout();
      });
      // Une intention persistée appartient à l'identité qui l'a créée : la
      // rejouer sous un autre compte réconcilierait un record étranger.
      clearPersistedIntentKeys();
      if (!purgeFailed) safeStorage.remove(CACHE_OWNER_KEY);
      this.identity.publish(null, false);
      sessionState.markAnonymous();
      this.identity.resetInitialized();
      syncFreshnessStore.reset();
      this.#endingSession = false;
    }
    console.log("[SessionCoordinator] Déconnexion réussie");
  }

  /**
   * Déclare le topic SSE custom de l'utilisateur (`user_${userId}`) à la
   * session temps réel. La clé porte l'identité : une même identité rétablie
   * remplace la déclaration (pas d'empilement), et un topic d'une autre
   * session ne peut pas s'y substituer.
   *
   * Effets des messages :
   *   - team_joined / team_left : reset des curseurs AVANT resync ;
   *   - team_updated : rafraîchissement des events.
   */
  async setupUserRealtime(userId: string): Promise<void> {
    const topic = `user_${userId}`;
    const session = getSessionRealtime();
    // La clé porte l'identité : un changement de compte sans `endSession`
    // (réauth autre compte après expiration) créerait une clé nouvelle sans
    // jamais retirer l'ancienne. Une seule identité déclarée à la fois.
    for (const diagnostic of session.diagnostics()) {
      if (diagnostic.key.startsWith("user_") && diagnostic.key !== topic) {
        await session.undeclare(diagnostic.key);
        console.log(
          `[SessionCoordinator] Topic custom retiré: ${diagnostic.key}`,
        );
      }
    }
    session.declare({
      key: topic,
      topic,
      onEvent: (event) => {
        // Le superviseur a déjà retiré la déclaration d'une session close ;
        // cette garde couvre la livraison déjà en file : elle ne doit pas
        // écrire pour un compte sorti (ADR 0011 — superviseur unique).
        if (this.#endingSession || this.identity.userId !== userId) return;
        // Le superviseur n'attend pas les handlers : les effets (resync,
        // rafraîchissement) portent leurs propres gardes.
        void this.#handleUserTopicEvent(event);
      },
    });
    console.log(`[SessionCoordinator] Topic custom déclaré: ${topic}`);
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
        `[SessionCoordinator] Realtime custom: ${action} — team ${data.teamName || data.teamId}`,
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
              `[SessionCoordinator] ${action} — resync post-${action === "team_joined" ? "join" : "left"} échoué:`,
              result.reason,
            );
          }
        }
      } else {
        // team_updated (renommage) : pas d'impact visibilité, le delta
        // suffit.
        if (this.#onTeamUpdate) {
          await this.#onTeamUpdate();
        } else if (!this.#missingTeamUpdateHandlerWarned) {
          this.#missingTeamUpdateHandlerWarned = true;
          console.warn(
            "[SessionCoordinator] team_updated sans handler : rafraîchissement des events ignoré",
          );
        }
      }
    }
  }

  /** Vérifie si l'utilisateur courant est owner d'une équipe spécifique. */
  isTeamOwner(teamId: string): boolean {
    if (!this.identity.user) return false;

    const team = this.#teamsStore?.myTeams.find((t) => t.id === teamId);
    if (!team) return false;

    const member = team.members.find((m) => m.id === this.identity.user!.id);
    return member?.roles?.includes("owner") ?? false;
  }
}

export const sessionCoordinator = new SessionCoordinator(authIdentity, authUI);

export const sessionOrchestrator = sessionCoordinator.sessionOrchestrator;
