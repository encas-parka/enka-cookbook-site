/**
 * Interface de connexion : état de la modale, contexte de cutover, viewport et
 * smart header. Ni session, ni cache, ni écriture d'identité — la façade
 * `GlobalState` possède la transition d'identité.
 *
 * L'objet `authModal` est exposé par référence : les `bind:` de App.svelte
 * écrivent ses champs, il n'est jamais remplacé.
 */

import { MediaQuery } from "svelte/reactivity";

import { getCurrentUser } from "$lib/services/pb-auth";
import { hasLegacyAppwriteIdentity } from "$lib/auth/legacy-appwrite";
import type { AuthView } from "$lib/auth/auth-view";
import { safeStorage } from "$lib/utils/safe-storage";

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
export function markCutoverResolved(): void {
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

export type AuthModalOptions = {
  showLogin?: boolean;
  prefillEmail?: string;
  expired?: boolean;
  /** Surcharge explicite du contexte cutover ; sinon calculé à l'ouverture. */
  cutover?: boolean;
  /** Vue d'ouverture explicite (repli « mot de passe oublié »). */
  initialView?: AuthView;
};

export class AuthUI {
  private isMobileQuery = new MediaQuery("max-width: 768px");
  private isDesktopQuery = new MediaQuery("min-width: 1024px");

  // ===========================================================================
  // VIEWPORT
  // ===========================================================================

  get isMobile() {
    return this.isMobileQuery.current;
  }

  get isDesktop() {
    return this.isDesktopQuery.current;
  }

  // ===========================================================================
  // SMART HEADER (Mobile only)
  // ===========================================================================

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

  // ===========================================================================
  // MODALE D'AUTHENTIFICATION
  // ===========================================================================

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

  // L'évidence d'expiration survit à la fermeture : elle porte la
  // ré-authentification du même compte, arbitrée par `completeLoginAfterAuth`.
  #pendingExpired = false;

  /**
   * Ferme la modale sans logout ni purge. Le marqueur cutover et la vue
   * d'ouverture sont oubliés ; le signal d'expiration est conservé pour la fin
   * de connexion.
   */
  closeAuthModal(): void {
    if (this.authModal.expired) this.#pendingExpired = true;
    this.authModal.isOpen = false;
    this.authModal.expired = false;
    this.authModal.cutover = false;
    this.authModal.initialView = null;
  }

  /**
   * Lit et efface l'évidence d'expiration : un login qui suit une modale fermée
   * reste reconnu comme ré-authentification du même compte.
   */
  consumeExpired(): boolean {
    const wasExpired = this.authModal.expired || this.#pendingExpired;
    this.authModal.expired = false;
    this.#pendingExpired = false;
    return wasExpired;
  }

  /**
   * Ouvre la modale d'authentification (header, home, reset password).
   * Efface l'intention mémorisée : une cible refusée il y a longtemps ne doit
   * pas ressurgir au login suivant.
   */
  openAuthModal(opts?: AuthModalOptions): void {
    const expired = opts?.expired ?? false;
    // Une ouverture neuve repart sans évidence d'expiration : celle-ci ne
    // survit qu'à la fermeture de la modale qui l'a portée.
    this.#pendingExpired = false;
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
    // Un guard refusé ouvre un nouveau flux : aucune évidence d'expiration
    // n'est héritée d'une modale précédente.
    this.#pendingExpired = false;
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

export const authUI = new AuthUI();
