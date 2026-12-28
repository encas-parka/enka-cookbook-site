/**
 * Slot transverse d'accès aux documents d'une page d'événement, sur le modèle
 * d'`EventShareStore` : `EventDocumentsBloc` enregistre le contexte de la page,
 * le dock mobile et le rail desktop lisent l'enregistrement. Une seule
 * inscription active — un nouvel `eventId`/`tag` remplace le précédent et
 * referme la surface. Le nettoyage est gardé par jeton : un démontage tardif
 * n'efface pas une inscription plus récente (ordre inverse du routeur).
 *
 * Le store ne écrit jamais d'URL : la navigation reste dans les liens du
 * panneau et l'aperçu ne prend aucun bail.
 */

import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import type { Teamdocs } from "$lib/types/pb";
import { documentsSeen } from "./seen.svelte";

export interface DocumentsAccessConfig {
  eventId: string;
  tag: string;
  tagLabel: string;
  canEdit: boolean;
}

/** Actions exposées par l'éditeur ou le créateur au pied partagé. */
export interface DocumentsEditActions {
  readonly valid: boolean;
  readonly dirty: boolean;
  readonly saving: boolean;
  /** Libellé du bouton de soumission (défaut « Enregistrer »). */
  readonly submitLabel?: string;
  onCancel: () => void;
  onSave: () => void;
}

function byRecency(a: Teamdocs, b: Teamdocs): number {
  return (
    new Date(b.updated || 0).getTime() - new Date(a.updated || 0).getTime()
  );
}

class DocumentsAccessStore {
  #config = $state.raw<DocumentsAccessConfig | null>(null);
  #isOpen = $state(false);
  #selectedDocId = $state<string | null>(null);
  /** Mode local du panneau, partagé par le panneau desktop et la modale mobile. */
  #editingDocId = $state<string | null>(null);
  /** Mode création du panneau : le document n'existe pas encore, aucun bail. */
  #creating = $state(false);
  #token = 0;
  #registeredKey: string | null = null;
  /** Intercepteur de sortie (éditeur du panneau) : décide de la confirmation. */
  #closeGuard: (() => Promise<boolean>) | null = null;
  #guardToken = 0;
  /** Surface d'actions de l'éditeur, une seule par surface montée. */
  #editActions = $state.raw<DocumentsEditActions | null>(null);
  #actionsToken = 0;

  get active(): boolean {
    return this.#config !== null;
  }

  get config(): DocumentsAccessConfig | null {
    return this.#config;
  }

  get isOpen(): boolean {
    return this.#isOpen;
  }

  /** Titre de la surface : « Documents #<tag> » (libellé du tag en minuscules). */
  get title(): string {
    const config = this.#config;
    if (!config) return "Documents";
    return `Documents #${config.tagLabel.toLowerCase()}`;
  }

  get selectedDocId(): string | null {
    return this.#selectedDocId;
  }

  get editingDocId(): string | null {
    return this.#editingDocId;
  }

  get creating(): boolean {
    return this.#creating;
  }

  /** Le montage de l'éditeur est le geste explicite : aucun bail avant ici. */
  startEdit(docId: string): void {
    if (this.#config?.canEdit && this.docs.some((doc) => doc.id === docId)) {
      this.#editingDocId = docId;
    }
  }

  exitEdit(): void {
    this.#editingDocId = null;
    this.#editActions = null;
    this.#actionsToken++;
  }

  /**
   * Ouvre la surface en création, même sans document sur la page — cas où
   * `open()` refuse. La garde de sortie passe d'abord : créer depuis une
   * édition au brouillon sale demande confirmation. Aucun bail n'est pris : le
   * document n'existe pas encore.
   */
  async startCreate(): Promise<boolean> {
    if (!this.#config?.canEdit) return false;
    const proceed = await this.#runGuard();
    if (!proceed) return false;
    this.#creating = true;
    this.#editingDocId = null;
    this.#isOpen = true;
    return true;
  }

  exitCreate(): void {
    this.#creating = false;
    this.#editActions = null;
    this.#actionsToken++;
  }

  /**
   * Fin de création : le nouveau document devient la sélection, retour à
   * l'aperçu. La sélection par id ne dépend pas du moment où le bridge Dexie
   * publie le document — `selectedDoc` le résout dès qu'il est dans la vue.
   */
  finishCreate(doc: Teamdocs): void {
    this.exitCreate();
    this.#selectedDocId = doc.id;
    documentsSeen.markSeen(doc, globalState.userId || "");
  }

  get editActions(): DocumentsEditActions | null {
    return this.#editActions;
  }

  /** Enregistré par l'éditeur, nettoyé à son démontage (jeton gardé). */
  registerEditActions(actions: DocumentsEditActions): () => void {
    const token = ++this.#actionsToken;
    this.#editActions = actions;
    return () => {
      if (this.#actionsToken === token) this.#editActions = null;
    };
  }

  /** Documents de la page, triés du plus récent au plus ancien. */
  get docs(): Teamdocs[] {
    const config = this.#config;
    if (!config) return [];
    return teamdocsStore
      .getEventDocumentsByTag(config.eventId, config.tag)
      .slice()
      .sort(byRecency);
  }

  get docCount(): number {
    return this.docs.length;
  }

  get hasUnread(): boolean {
    const userId = globalState.userId || "";
    return this.docs.some((doc) => documentsSeen.isUnread(doc, userId));
  }

  get selectedDoc(): Teamdocs | null {
    return this.docs.find((doc) => doc.id === this.#selectedDocId) ?? null;
  }

  register(config: DocumentsAccessConfig): () => void {
    const token = ++this.#token;
    const key = `${config.eventId}/${config.tag}`;
    const changed = this.#registeredKey !== key;
    this.#registeredKey = key;
    this.#config = { ...config };
    if (changed) {
      this.#isOpen = false;
      this.#selectedDocId = null;
      this.#editingDocId = null;
      this.#creating = false;
    }
    return () => {
      if (this.#token === token) {
        this.#config = null;
        this.#registeredKey = null;
        this.#isOpen = false;
        this.#selectedDocId = null;
        this.#editingDocId = null;
        this.#creating = false;
      }
    };
  }

  /** Ouvre sur le document le plus récent ; aucun bail n'est pris ici. */
  open(): void {
    if (!this.#config || this.docCount === 0) return;
    const current = this.selectedDoc;
    const next = current ?? this.docs[0];
    this.#selectedDocId = next.id;
    documentsSeen.markSeen(next, globalState.userId || "");
    this.#isOpen = true;
  }

  close(): void {
    this.#isOpen = false;
    this.#editingDocId = null;
    this.#creating = false;
  }

  /**
   * Enregistre l'intercepteur de sortie de l'éditeur. Jeton et nettoyage sur le
   * modèle de `register()` : un démontage tardif n'efface pas un garde plus
   * récent. Le garde rend `true` pour autoriser la sortie (il a lui-même
   * libéré le bail et, si le brouillon était sale, obtenu la confirmation).
   */
  registerCloseGuard(handler: () => Promise<boolean>): () => void {
    const token = ++this.#guardToken;
    this.#closeGuard = handler;
    return () => {
      if (this.#guardToken === token) this.#closeGuard = null;
    };
  }

  async #runGuard(): Promise<boolean> {
    return this.#closeGuard ? this.#closeGuard() : true;
  }

  /** Sortie d'édition sans fermer le panneau (retour à l'aperçu). */
  requestExit(): Promise<boolean> {
    return this.#runGuard();
  }

  /** Fermeture du panneau (croix, fond de la modale mobile) : garde puis fermeture. */
  async requestClose(): Promise<boolean> {
    if (!this.#isOpen) return false;
    const proceed = await this.#runGuard();
    if (proceed) this.close();
    return proceed;
  }

  /** Changement de document : même garde, jamais de bail pris sur l'autre doc. */
  async requestSelect(docId: string): Promise<boolean> {
    if (docId === this.#selectedDocId) return false;
    const proceed = await this.#runGuard();
    if (!proceed) return false;
    this.select(docId);
    this.#editingDocId = null;
    this.#creating = false;
    return true;
  }

  select(docId: string): void {
    const doc = this.docs.find((candidate) => candidate.id === docId);
    if (!doc) return;
    this.#selectedDocId = doc.id;
    documentsSeen.markSeen(doc, globalState.userId || "");
  }

  /** Utilitaire de test — aucun appel en production. */
  reset(): void {
    this.#config = null;
    this.#registeredKey = null;
    this.#isOpen = false;
    this.#selectedDocId = null;
    this.#editingDocId = null;
    this.#creating = false;
    this.#editActions = null;
    this.#actionsToken++;
    this.#guardToken++;
    this.#closeGuard = null;
  }
}

export const documentsAccess = new DocumentsAccessStore();
