import type { Component } from "svelte";

/** Déclencheur enregistré par un panneau (`LeftPanel`). */
export interface PanelTriggerConfig {
  /** Icône de l'item de barre. */
  icon: Component;
  /** Libellé visible, aussi nom accessible de l'item. */
  label: string;
  /** Ouvre le panneau ; la source de vérité de l'ouverture reste le panneau. */
  onOpen: () => void;
}

export interface PanelTrigger extends PanelTriggerConfig {
  /**
   * Élément rendu par la barre (`bind:this`), cible du retour de focus à la
   * fermeture du panneau. Posé par la barre, jamais par le panneau.
   */
  element: HTMLElement | null;
}

/**
 * Déclencheur de panneau rendu dans la barre d'actions mobile.
 *
 * Un seul déclencheur actif : un enregistrement remplace le précédent. Le
 * nettoyage retourné par `register()` ne vide l'état que s'il correspond
 * encore au déclencheur courant, pour qu'un démontage tardif n'efface pas un
 * enregistrement plus récent.
 *
 * La péremption au changement de route est portée par le démontage du panneau
 * qui a enregistré, pas par un appel à `reset()` : aucune page à `LeftPanel`
 * ne porte de transition de sortie, donc le routeur détruit l'enregistreur
 * dans le même flush, et le jeton couvre l'ordre inverse (page d'arrivée
 * enregistrée avant le démontage de la sortante). `reset()` n'est pas appelé
 * en production — c'est un utilitaire de test.
 */
class PanelTriggerStore {
  // `$state.raw` : le remplacement de l'enregistrement est réactif, mais
  // `element` est muté en place par la barre — hors signal, donc l'effet qui
  // le pose ne se réinvalide pas lui-même (effect_update_depth_exceeded).
  #trigger = $state.raw<PanelTrigger | null>(null);
  /** Jeton d'enregistrement : identité stable malgré le proxy `$state`. */
  #token = 0;

  get trigger(): PanelTrigger | null {
    return this.#trigger;
  }

  /** Élément déclencheur à refocaliser à la fermeture du panneau. */
  get element(): HTMLElement | null {
    return this.#trigger?.element ?? null;
  }

  register(config: PanelTriggerConfig): () => void {
    const token = ++this.#token;
    this.#trigger = { ...config, element: null };
    return () => {
      if (this.#token === token) {
        this.#trigger = null;
      }
    };
  }

  /** Posé par la barre à l'attache du bouton (`bind:this`). */
  setElement(element: HTMLElement | null) {
    if (this.#trigger && this.#trigger.element !== element) {
      this.#trigger.element = element;
    }
  }

  /** Ne vide l'élément que s'il appartient encore au déclencheur courant. */
  clearElement(element: HTMLElement | null) {
    if (this.#trigger?.element === element) {
      this.#trigger.element = null;
    }
  }

  reset() {
    this.#trigger = null;
    // Le jeton ne recule pas : un nettoyage en vol reste sans effet.
  }
}

export const panelTriggerStore = new PanelTriggerStore();
