import type { Snippet } from "svelte";

export interface NavBarConfig {
  title?: string;
  actions?: Snippet;
  hasUnsavedChanges?: boolean;
}

/**
 * Configuration de la navbar, partagée par le header et la barre d'actions
 * mobile.
 *
 * Garde anti-périmé : `setConfig` estampille la config avec le chemin courant.
 * `actions` reste indisponible tant que l'estampille diffère du chemin poussé
 * par la coquille (`setCurrentPath`), ce qui empêche le snippet d'une page
 * précédente de survivre à une navigation. Le routeur n'est jamais importé
 * ici : `$lib/router` est déjà lié aux stores par un cycle runtime toléré
 * (`svelte-app/scripts/cycles-baseline.json`), et la coquille pousse le
 * chemin depuis un `$effect.pre`.
 */
class NavBarStore {
  #config = $state<NavBarConfig>({
    title: "",
  });
  /** Chemin courant, poussé par la coquille — jamais lu du routeur ici. */
  #currentPath = $state<string | null>(null);
  /** Chemin au moment de `setConfig` ; `null` = posée sans chemin connu. */
  #configPath = $state<string | null>(null);

  get title() {
    return this.#config.title || "ENKA Cookbook";
  }

  get actions() {
    if (this.#config.actions === undefined) return undefined;
    // Estampille périmée : la config appartient à un autre chemin.
    if (this.#configPath !== this.#currentPath) return undefined;
    return this.#config.actions;
  }

  get hasUnsavedChanges() {
    return this.#config.hasUnsavedChanges || false;
  }

  /**
   * Pousse le chemin courant depuis la coquille (`$effect.pre`), avant que
   * les `$effect` des pages ne posent leur config pour la nouvelle route.
   */
  setCurrentPath(path: string | null) {
    this.#currentPath = path;
  }

  setConfig(config: NavBarConfig) {
    this.#config = {
      ...config,
    };
    this.#configPath = this.#currentPath;
  }

  reset() {
    this.#config = {
      title: "",
    };
    this.#configPath = null;
  }
}

export const navBarStore = new NavBarStore();
