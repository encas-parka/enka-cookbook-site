import { toastService } from "../services/toast.service.svelte";
import {
  getCurrentUser,
  logout as pbLogout,
  type PBAuthUser,
} from "../services/pb-auth";
import { teamsStore } from "./TeamsStore.svelte";
import { eventsStore } from "./EventsStore.svelte";
import { syncFreshnessStore } from "./SyncFreshnessStore.svelte";
import { presence, syncRegistry } from "$lib/db-sync/pb-sync";
import type { SessionStartOutcome } from "$lib/db-sync/session-orchestrator";
import { clearPersistedIntentKeys } from "$lib/db-sync/intent-key";
import { safeStorage } from "$lib/utils/safe-storage";
import { authIdentity } from "./globalstate/auth-identity.svelte";
import {
  sessionCoordinator,
  sessionOrchestrator,
} from "./globalstate/session-coordinator.svelte";

export { sessionOrchestrator };
import {
  authUI,
  markCutoverResolved,
  type AuthModalOptions,
} from "./globalstate/auth-ui.svelte";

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

class GlobalState {
  // =============================================================================
  // AUTHENTIFICATION
  // =============================================================================

  #userTeams = $derived(teamsStore.myTeams.map((t) => t.id));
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
  // compte sortant), même si la vue n'est pas encore remise à null.
  #endingSession = false;

  constructor() {
    // Les effets de transition sont injectés dans le pont : sortie locale et
    // adoption inter-onglets restent possédées par la façade.
    authIdentity.setLocalLogout(() => this.logout());
    authIdentity.setExternalAdoption((user) =>
      this.#adoptExternalIdentity(user),
    );
    // Le rafraîchissement des events reste une lecture sortante de la façade :
    // la baseline de cycles garde son cycle à trois stores jusqu'à la phase 3.
    sessionCoordinator.setTeamUpdateHandler(() => eventsStore.forceRefresh());
  }

  get user() {
    return authIdentity.user;
  }

  get userId() {
    return authIdentity.userId;
  }

  get userEmail() {
    return authIdentity.userEmail;
  }

  get userTeams() {
    return this.#userTeams;
  }

  get isAuthenticated() {
    return authIdentity.isAuthenticated;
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
    if (authIdentity.authInitialized) {
      console.log("[GlobalState] Authentification déjà initialisée");
      return;
    }

    console.log("[GlobalState] Initialisation de l'authentification...");

    try {
      const user = getCurrentUser();
      // Boot : le record est publié même si le token est localement expiré —
      // identité et validité sont deux notions (le refresh proactif tranche).
      authIdentity.publish(user, false);
      if (user) {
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
      authIdentity.markInitialized();
      // Boot : purge des résidus d'une session précédente (visiteur ou autre
      // identité) — sans elle, le curseur d'un tiers rend la delta sync muette
      // au prochain login. Ne bloque pas le boot en cas d'échec IDB.
      await this.#ensureCacheForIdentity(authIdentity.userId).catch((err) =>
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
    authIdentity.publish(user, false);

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
   * `expired` est lu puis effacé via AuthUI : il porte le signal de
   * ré-authentification et n'a plus de sens une fois la session rouverte.
   */
  async completeLoginAfterAuth(): Promise<LoginCompletion> {
    const wasExpired = authUI.consumeExpired();
    const previousUserId = this.userId;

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
    // morte, accès refusé). Une hydratation remplacée n'annonce rien.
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
      !this.#endingSession && authIdentity.userId === user.id;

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
    this.#endingSession = true;
    sessionCoordinator.beginSessionEnd();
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
      authIdentity.beginLocalLogout();
      pbLogout();
      // Le reset est enfile APRÈS la notification : son microtask (adopt) doit
      // voir le drapeau encore posé avant qu'on le relâche.
      queueMicrotask(() => {
        authIdentity.endLocalLogout();
      });
      // Une intention persistée appartient à l'identité qui l'a créée : la
      // rejouer sous un autre compte réconcilierait un record étranger.
      clearPersistedIntentKeys();
      if (!purgeFailed) safeStorage.remove(CACHE_OWNER_KEY);
      authIdentity.publish(null, false);
      authIdentity.resetInitialized();
      syncFreshnessStore.reset();
      this.#endingSession = false;
      sessionCoordinator.endSessionEnd();
    }
    console.log("[GlobalState] Déconnexion réussie");
  }

  /**
   * Vérifie si l'utilisateur courant est owner d'une équipe spécifique
   * @param teamId - L'ID de l'équipe à vérifier
   * @returns true si l'utilisateur a le rôle "owner" pour cette équipe
   */
  isTeamOwner(teamId: string): boolean {
    if (!authIdentity.user) return false;

    const team = teamsStore.myTeams.find((t) => t.id === teamId);
    if (!team) return false;

    const member = team.members.find((m) => m.id === authIdentity.user!.id);
    return member?.roles?.includes("owner") ?? false;
  }

  // =============================================================================
  // UI — délégation à AuthUI : mêmes getters, même objet `authModal`.
  // =============================================================================

  get authModal() {
    return authUI.authModal;
  }

  get isMobile() {
    return authUI.isMobile;
  }

  get isDesktop() {
    return authUI.isDesktop;
  }

  get headerVisible() {
    return authUI.headerVisible;
  }

  get scrollDirection() {
    return authUI.scrollDirection;
  }

  initializeScrollDirection() {
    authUI.initializeScrollDirection();
  }

  destroyScrollDirection() {
    authUI.destroyScrollDirection();
  }

  get userName() {
    return authIdentity.userName;
  }

  /**
   * Ouvre la modale d'authentification (header, home, reset password).
   * L'intention mémorisée est effacée par AuthUI.
   */
  openAuthModal(opts?: AuthModalOptions): void {
    authUI.openAuthModal(opts);
  }

  /** Ferme la modale sans logout ni purge ; le signal d'expiration est gardé. */
  closeAuthModal(): void {
    authUI.closeAuthModal();
  }

  /** Ouvre la modale sur une cible refusée, rejouée après login. */
  requestAuth(pathname: string): void {
    authUI.requestAuth(pathname);
  }

  /** Lit et oublie l'intention de navigation (usage unique). */
  consumePendingPath(): string | null {
    return authUI.consumePendingPath();
  }
}

export const globalState = new GlobalState();
