/**
 * Pont réactif de l'identité : projection du record PocketBase dans une vue
 * Svelte. C'est le seul site d'écriture de cette vue ; la barrière est armée
 * avant toute publication sur changement d'id, et les effets de transition
 * sont différés d'un microtask pour laisser le listener `storage` marquer une
 * origine externe.
 *
 * Les effets de session (sortie locale, adoption inter-onglets) sont injectés
 * par le coordinateur : ce module ne connaît ni la façade ni l'orchestrateur.
 */

import {
  getCurrentUser,
  onAuthChange,
  PB_AUTH_STORAGE_KEY,
  type PBAuthUser,
} from "$lib/services/pb-auth";
import { armIdentityBarrier } from "$lib/db-sync/identity-barrier";

export type ExternalAdoption = (user: PBAuthUser) => Promise<void>;

export class AuthIdentity {
  #user = $state<PBAuthUser | null>(null);
  #authInitialized = $state(false);
  // Le listener `storage` marque l'origine avant le microtask notifié par le SDK.
  #externalTransition = false;
  // `pbLogout()` notifie `onAuthChange(null)` : la sortie locale porte déjà le
  // teardown, son microtask différé ne doit pas rejouer un logout, même après
  // que le drapeau a été relâché.
  #suppressAuthLogout = false;
  #adoptExternal: ExternalAdoption | null = null;
  #localLogout: (() => Promise<void>) | null = null;
  #identityObserver: ((user: PBAuthUser | null) => void) | null = null;

  constructor() {
    // L'autorité est le record de l'authStore : la vue en est une projection,
    // alimentée par l'unique notification du SDK. Un refresh de même identité
    // ne déclenche ni armement ni purge.
    onAuthChange((user) => this.publish(user, true));

    // `storage` n'est délivré qu'aux autres onglets. Le SDK y réécrit son
    // authStore et notifie `onAuthChange` — ce listener ne fait que marquer
    // l'origine externe, il n'écrit aucune identité.
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (event) => this.#handleStorage(event));
    }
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

  get userName() {
    // Le nom vient de l'identité publiée ; visiteur (ou nom vide) → chaîne vide.
    return this.#user?.name ?? "";
  }

  get isAuthenticated() {
    return this.#user !== null;
  }

  get authInitialized() {
    return this.#authInitialized;
  }

  markInitialized(): void {
    this.#authInitialized = true;
  }

  resetInitialized(): void {
    this.#authInitialized = false;
  }

  /** Effets de session injectés : aucun import de la façade ni du coordinateur. */
  setExternalAdoption(adopt: ExternalAdoption): void {
    this.#adoptExternal = adopt;
  }

  setLocalLogout(logout: () => Promise<void>): void {
    this.#localLogout = logout;
  }

  /**
   * Notifié à chaque publication : la façade pousse l'identité aux stores.
   * Un seul abonné : un second appel écrase le premier.
   */
  setIdentityObserver(observer: (user: PBAuthUser | null) => void): void {
    this.#identityObserver = observer;
  }

  beginLocalLogout(): void {
    this.#suppressAuthLogout = true;
  }

  endLocalLogout(): void {
    this.#suppressAuthLogout = false;
  }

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
  publish(user: PBAuthUser | null, fromAuthNotification: boolean): void {
    const previousId = this.#user?.id ?? null;
    const nextId = user?.id ?? null;
    const changed = previousId !== nextId;

    if (changed) {
      // Avant toute publication : les passes capturées sous l'identité
      // sortante sont révoquées immédiatement (ADR 0008 — garde au point
      // d'écriture).
      armIdentityBarrier();
    }
    this.#user = user;
    // La vue est publiée : les stores injectés reçoivent la nouvelle valeur
    // avant tout effet de session différé.
    this.#identityObserver?.(user);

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
      // microtask s'exécute après la fin de la sortie.
      if (!this.#suppressAuthLogout && this.#localLogout) {
        void this.#localLogout();
      }
      return;
    }
    if (!external) return;
    const user = getCurrentUser();
    if (!user || user.id !== nextId) return;
    if (this.#adoptExternal) void this.#adoptExternal(user);
  }
}

export const authIdentity = new AuthIdentity();
