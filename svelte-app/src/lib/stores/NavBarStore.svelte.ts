import type { Snippet } from "svelte";

/** Slot de recherche révélé au-dessus de la barre d'actions mobile. */
export interface DockSearchConfig {
  /** Placeholder de l'input révélé. */
  placeholder: string;
  /** Nom accessible du magnifier et de l'input ; par défaut le placeholder. */
  ariaLabel?: string;
  /** Valeur courante, lue à chaque rendu — la page en est la source. */
  value: () => string;
  /** Écriture de la page (store ou état local). */
  onInput: (value: string) => void;
}

export interface NavBarConfig {
  title?: string;
  /** Actions du header (≥ 1024 px). */
  actions?: Snippet;
  /** Actions propres à la barre mobile ; à défaut, la barre reprend `actions`. */
  dockActions?: Snippet;
  /** Rendu de la barre : pleine largeur (défaut) ou pilule compacte. */
  dockMode?: "bar" | "compact";
  /** Slot de recherche révélé au-dessus de la barre. */
  dockSearch?: DockSearchConfig;
  hasUnsavedChanges?: boolean;
}

/**
 * Configuration de la navbar, partagée par le header et la barre d'actions
 * mobile.
 *
 * Deux sources, une par surface : `actions` alimente le header desktop,
 * `dockActions` la barre mobile. Sans `dockActions`, la barre reprend
 * `actions` (repli par défaut, les pages non divergentes ne changent pas).
 *
 * Garde anti-périmé : `setConfig` estampille la config avec le chemin courant.
 * Chaque source reste indisponible tant que l'estampille diffère du chemin
 * poussé par la coquille (`setCurrentPath`), ce qui empêche le snippet d'une
 * page précédente de survivre à une navigation — sur les deux surfaces. Le
 * routeur n'est jamais importé ici : `$lib/router` est déjà lié aux stores par
 * un cycle runtime toléré (`svelte-app/scripts/cycles-baseline.json`), et la
 * coquille pousse le chemin depuis un `$effect.pre`.
 */
class NavBarStore {
  #config = $state<NavBarConfig>({
    title: "",
  });
  /** Chemin courant, poussé par la coquille — jamais lu du routeur ici. */
  #currentPath = $state<string | null>(null);
  /** Chemin au moment de `setConfig` ; `null` = posée sans chemin connu. */
  #configPath = $state<string | null>(null);

  /** Une source n'est lisible que si elle existe et n'est pas périmée. */
  #live<T>(source: T | undefined): T | undefined {
    if (source === undefined) return undefined;
    // Estampille périmée : la config appartient à un autre chemin.
    if (this.#configPath !== this.#currentPath) return undefined;
    return source;
  }

  get title() {
    return this.#config.title || "ENKA Cookbook";
  }

  get actions() {
    return this.#live(this.#config.actions);
  }

  /** Source de la barre mobile : `dockActions`, avec repli sur `actions`. */
  get dockActions() {
    return this.#live(this.#config.dockActions ?? this.#config.actions);
  }

  get dockMode(): "bar" | "compact" {
    return this.#config.dockMode ?? "bar";
  }

  get dockSearch(): DockSearchConfig | undefined {
    return this.#live(this.#config.dockSearch);
  }

  /** Chemin courant poussé par la coquille — lecture seule pour la barre. */
  get currentPath(): string | null {
    return this.#currentPath;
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
