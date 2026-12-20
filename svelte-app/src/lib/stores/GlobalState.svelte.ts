/**
 * Façade publique : identité, session et interface sont possédées par des
 * modules dédiés (`auth-identity`, `session-coordinator` + `session-state`,
 * `auth-ui`). Aucun appelant ne change — seules les lectures/écritures sont
 * déléguées, et `authModal` reste le même objet `$state` (binds de App.svelte).
 *
 * `completeLoginAfterAuth` reste ici : c'est la composition de l'intention UI,
 * de l'état de session, de la sûreté de ré-auth et de la cible de navigation —
 * aucun module ne porte cette décision à lui seul.
 */

import { toastService } from "../services/toast.service.svelte";
import type { SessionStartOutcome } from "$lib/db-sync/session-orchestrator";
import { eventsStore } from "./EventsStore.svelte";
import { teamsStore } from "./TeamsStore.svelte";
import { authIdentity } from "./globalstate/auth-identity.svelte";
import {
  sessionCoordinator,
  sessionOrchestrator,
} from "./globalstate/session-coordinator.svelte";
import { authUI, type AuthModalOptions } from "./globalstate/auth-ui.svelte";
import {
  sessionState,
  type SessionStatus,
} from "./globalstate/session-state.svelte";

export { sessionOrchestrator };

/**
 * Issue de `completeLoginAfterAuth` : soit la session n'est pas ouverte (rien
 * à naviguer), soit elle l'est — avec la cible de navigation et le drapeau de
 * ré-authentification du même compte.
 */
export type LoginCompletion =
  | { authenticated: false }
  | { authenticated: true; target: string; reauthenticated: boolean };

class GlobalState {
  constructor() {
    // Les dépendances events/équipes du coordinateur sont injectées ici :
    // aucun import runtime inverse, donc aucun cycle à réintroduire.
    sessionCoordinator.setTeamUpdateHandler(() => eventsStore.forceRefresh());
    sessionCoordinator.setTeamsStore(teamsStore);
    authIdentity.setIdentityObserver((user) => {
      teamsStore.setIdentity(user?.id ?? null);
      eventsStore.setIdentity(
        user
          ? {
              userId: user.id,
              getUserTeams: () => sessionCoordinator.userTeams,
              userEmail: user.email,
              userName: user.name,
            }
          : null,
      );
    });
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

  get userName() {
    return authIdentity.userName;
  }

  get isAuthenticated() {
    return authIdentity.isAuthenticated;
  }

  /** État de session (reflet de `sessionState`, écrivain unique le coordinateur). */
  get sessionStatus(): SessionStatus {
    return sessionState.status;
  }

  get userTeams() {
    return sessionCoordinator.userTeams;
  }

  /** Issue de la phase réseau, lisible même après la fin de la promesse. */
  get hydration(): Promise<SessionStartOutcome | null> {
    return sessionCoordinator.hydration;
  }

  async initializeAuth(): Promise<void> {
    return sessionCoordinator.initializeAuth();
  }

  /** Démarre la session au boot (authentifiée ou visiteur) ; l'app garde l'affichage. */
  startBootSession(
    onLocalReady?: () => void,
  ): Promise<SessionStartOutcome | null> {
    return sessionCoordinator.startBootSession(onLocalReady);
  }

  async refreshAuthAfterLogin(): Promise<boolean> {
    return sessionCoordinator.refreshAuthAfterLogin();
  }

  /**
   * Fin de connexion commune à tous les chemins d'authentification (mot de
   * passe, code OTP, auto-login après reset) : ouvre la session au point
   * « cache local prêt », arme la sûreté en cas de ré-authentification du même
   * compte et le toast d'hydratation, puis rend la cible de navigation. Les
   * composants ne gardent que leurs effets d'interface (fermeture de modale,
   * `preload`, navigation avec garde d'origine).
   *
   * `wasExpired` est capturé avant `refreshAuthAfterLogin` : c'est lui qui
   * repasse le statut de session à `active` et porte la ré-authentification
   * du même compte.
   */
  async completeLoginAfterAuth(): Promise<LoginCompletion> {
    const wasExpired = sessionState.status === "expired";
    const previousUserId = this.userId;

    // Point de coupe : purge d'identité + cache Dexie. La synchronisation
    // réseau continue derrière la navigation (les stores sont des singletons,
    // rien ne l'interrompt). Le booléen dit si une hydratation neuve est partie.
    const hydrationStarted = await this.refreshAuthAfterLogin();
    if (!this.isAuthenticated) return { authenticated: false };

    const target = this.consumePendingPath() ?? "/dashboard";

    // Ré-auth même compte : rester sur sa page (pas de redirection côté
    // composant), resync delta en fond, SSE rétabli. Une hydratation neuve
    // (lancée par `refreshAuthAfterLogin`) porte le resync ; le déclencheur de
    // sûreté ne couvre que le cas où une hydratation était déjà en vol.
    if (
      wasExpired &&
      previousUserId !== null &&
      previousUserId === this.userId
    ) {
      if (!hydrationStarted) sessionOrchestrator.notifyAuthSafety();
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

  loadLocalCache(): Promise<void> {
    return sessionCoordinator.loadLocalCache();
  }

  logout(): Promise<void> {
    return sessionCoordinator.logout();
  }

  isTeamOwner(teamId: string): boolean {
    return sessionCoordinator.isTeamOwner(teamId);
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

  /** Ouvre la modale d'authentification. */
  openAuthModal(opts?: AuthModalOptions): void {
    authUI.openAuthModal(opts);
  }

  /** Ferme la modale sans logout ni purge ; le marqueur cutover et la vue d'ouverture sont oubliés. */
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
