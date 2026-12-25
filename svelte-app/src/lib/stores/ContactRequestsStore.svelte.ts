/**
 * Demandes de contact d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_contact_requests` vit hors du moteur de sync (ADR 0013 comme
 * patron) : ce store garde la liste lue par équipe pendant un TTL court via
 * la primitive `createKeyedCache`, met son entrée à jour à chaque écriture
 * acceptée et vide tout son cache au changement d'identité. Le store ne lit
 * ni `globalState` ni `pb.authStore` : l'identité lui est notifiée
 * (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie, aucun email de
 * visiteur répliqué en local.
 */

import {
  archiveContactRequest,
  getContactRequest,
  listTeamContactRequests,
  markContactRequestRead,
  removeContactRequest,
  replyToContactRequest,
  sortContactRequests,
  type ContactRequest,
} from "$lib/services/pb-contact-requests";
import { createKeyedCache } from "$lib/utils/keyed-cache.svelte";

/** Validité du cache par équipe — court : une nouvelle demande reste fraîche. */
export const CONTACT_REQUESTS_CACHE_TTL_MS = 60_000;

class ContactRequestsStore {
  #cache = createKeyedCache<ContactRequest[]>({
    ttlMs: CONTACT_REQUESTS_CACHE_TTL_MS,
    fetch: (teamId) =>
      listTeamContactRequests(teamId).then(sortContactRequests),
  });
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Erreur de la dernière lecture de l'équipe, `null` sinon. */
  readError(teamId: string): string | null {
    return this.#cache.readError(teamId);
  }

  /** Une lecture de l'équipe est-elle en vol ? */
  isLoading(teamId: string): boolean {
    return this.#cache.isLoading(teamId);
  }

  /** L'équipe a-t-elle déjà été lue (liste présente ou confirmée vide) ? */
  isLoaded(teamId: string): boolean {
    return this.#cache.has(teamId);
  }

  /** Demandes de l'équipe en cache, de la dernière activité à la plus ancienne. */
  items(teamId: string): ContactRequest[] {
    return this.#cache.value(teamId) ?? [];
  }

  /** Compteur exact des demandes encore au statut `new`. */
  newCount(teamId: string): number {
    let count = 0;
    for (const item of this.items(teamId)) {
      if (item.status === "new") count += 1;
    }
    return count;
  }

  /** Une demande précise du cache de l'équipe, ou `null`. */
  findRequest(teamId: string, requestId: string): ContactRequest | null {
    return this.items(teamId).find((item) => item.id === requestId) ?? null;
  }

  /**
   * Charge les demandes de l'équipe. Un cache frais de moins de
   * `CONTACT_REQUESTS_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   */
  load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    return this.#cache.load(teamId, options);
  }

  /** Passe une demande de `new` à `read` (update partiel) et met le cache à jour. */
  async markRead(teamId: string, requestId: string): Promise<ContactRequest> {
    return this.#write(
      () => markContactRequestRead(requestId),
      (saved) => this.#replace(teamId, saved),
    );
  }

  /** Archive une demande (membres) et met le cache à jour. */
  async archive(teamId: string, requestId: string): Promise<ContactRequest> {
    return this.#write(
      () => archiveContactRequest(requestId),
      (saved) => this.#replace(teamId, saved),
    );
  }

  /** Supprime une demande (owners) et la retire du cache. */
  async remove(teamId: string, requestId: string): Promise<void> {
    await this.#write(
      () => removeContactRequest(requestId),
      () => {
        const items = this.#cache.value(teamId);
        if (!items) return;
        this.#cache.setEntry(
          teamId,
          items.filter((item) => item.id !== requestId),
        );
      },
    );
  }

  /**
   * Répond à une demande par la route serveur, puis relit la demande fraîche
   * (entrée `messages` ajoutée et statut `answered` posés côté serveur). La
   * relecture qui échoue après une réponse acceptée invalide l'entrée de
   * cache et rend `null` : l'écriture n'a pas échoué.
   */
  async reply(
    teamId: string,
    requestId: string,
    body: string,
  ): Promise<ContactRequest | null> {
    const identity = this.#cache.captureIdentity();
    await this.#write(() => replyToContactRequest(requestId, body));
    try {
      const fresh = await getContactRequest(requestId);
      if (this.#cache.isSameIdentity(identity)) {
        if (this.#cache.value(teamId)) this.#replace(teamId, fresh);
        else this.#cache.setEntry(teamId, sortContactRequests([fresh]));
      }
      return fresh;
    } catch (err) {
      if (this.#cache.isSameIdentity(identity)) {
        this.#cache.invalidate(teamId);
      }
      console.error(
        "[ContactRequestsStore] Relecture après réponse échouée:",
        err,
      );
      return null;
    }
  }

  #replace(teamId: string, saved: ContactRequest): void {
    const items = this.#cache.value(teamId);
    if (!items) return;
    const exists = items.some((item) => item.id === saved.id);
    const next = exists
      ? items.map((item) => (item.id === saved.id ? saved : item))
      : [...items, saved];
    this.#cache.setEntry(teamId, sortContactRequests(next));
  }

  async #write<T>(
    run: () => Promise<T>,
    onSuccess?: (result: T) => void,
  ): Promise<T> {
    const identity = this.#cache.captureIdentity();
    this.#writeError = null;
    try {
      const result = await run();
      if (onSuccess && this.#cache.isSameIdentity(identity)) {
        onSuccess(result);
      }
      return result;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement de la demande de contact";
      throw err;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * demandes portent des données personnelles de visiteurs, rien ne doit
   * survivre à une sortie de session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#cache.captureIdentity()) return;
    this.#cache.setIdentity(userId);
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#cache.softReset();
    this.#writeError = null;
  }
}

export const contactRequestsStore = new ContactRequestsStore();
