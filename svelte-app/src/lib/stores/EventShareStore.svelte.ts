/**
 * Slot transverse « Inviter » rendu par la barre d'actions mobile.
 *
 * `EventLayout` enregistre une fois l'événement courant (id, droit d'édition,
 * identité de session) ; la barre lit l'enregistrement et la modale
 * d'invitation en tire son contenu. Aucune page d'événement ne monte le
 * bouton : il suit la branche `/event/:id`, comme le déclencheur de panneau.
 *
 * Un seul enregistrement actif : un nouvel `register()` remplace le précédent.
 * Le nettoyage retourné ne vide l'état que s'il correspond encore au jeton
 * courant, pour qu'un démontage tardif n'efface pas un enregistrement plus
 * récent (ordre inverse du routeur). Le changement d'événement, lui, referme
 * la modale : elle ne doit jamais afficher le lien de l'événement précédent.
 */
export interface EventShareConfig {
  /** Événement courant de la branche `/event/:id`. */
  eventId: string;
  /** Droit d'édition : le lien de partage est une écriture (création si absent). */
  canEdit: boolean;
  /** Identité de session, créatrice du lien (`globalState.userId || ""`). */
  userId: string;
}

class EventShareStore {
  #config = $state.raw<EventShareConfig | null>(null);
  #open = $state(false);
  /** Événement du dernier enregistrement — hors réactivité : `register` est
   * appelé dans un effet, il ne doit pas lire l'état qu'il écrit. */
  #registeredEventId: string | null = null;
  /** Jeton d'enregistrement : identité stable malgré le proxy `$state`. */
  #token = 0;

  /** Le bouton n'existe que pour un éditeur d'un événement connu. */
  get active(): boolean {
    return !!this.#config?.canEdit;
  }

  get eventId(): string | null {
    return this.#config?.eventId ?? null;
  }

  get userId(): string {
    return this.#config?.userId ?? "";
  }

  get canEdit(): boolean {
    return this.#config?.canEdit ?? false;
  }

  /** État d'ouverture de la modale, source unique pour la montrer. */
  get open(): boolean {
    return this.#open;
  }

  register(config: EventShareConfig): () => void {
    const token = ++this.#token;
    const changedEvent = this.#registeredEventId !== config.eventId;
    this.#registeredEventId = config.eventId;
    this.#config = { ...config };
    // Un changement d'événement ou la perte du droit d'édition referme la
    // modale : son contenu est indexé sur l'événement courant. Le cycle de
    // l'effet d'EventLayout (nettoyage puis ré-enregistrement) la referme
    // donc aussi à chaque ré-évaluation.
    if (changedEvent || !config.canEdit) this.#open = false;
    return () => {
      if (this.#token === token) {
        this.#config = null;
        this.#registeredEventId = null;
        this.#open = false;
      }
    };
  }

  openModal() {
    if (this.active) this.#open = true;
  }

  closeModal() {
    this.#open = false;
  }

  /** Utilitaire de test — aucun appel en production. */
  reset() {
    this.#config = null;
    this.#registeredEventId = null;
    this.#open = false;
    // Le jeton ne recule pas : un nettoyage en vol reste sans effet.
  }
}

export const eventShareStore = new EventShareStore();
