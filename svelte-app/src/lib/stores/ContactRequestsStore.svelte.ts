/**
 * Demandes de contact d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_contact_requests` vit hors du moteur de sync (D-12, ADR 0013 comme
 * patron) : ce store garde la liste lue par équipe pendant un TTL court,
 * invalide son entrée à chaque écriture acceptée et vide tout son cache au
 * changement d'identité. Le store ne lit ni `globalState` ni `pb.authStore` :
 * l'identité lui est notifiée (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie, aucun email de
 * visiteur répliqué en local.
 */

import { SvelteMap } from "svelte/reactivity";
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

/** Validité du cache par équipe — court : une nouvelle demande reste fraîche. */
export const CONTACT_REQUESTS_CACHE_TTL_MS = 60_000;

interface ContactRequestsEntry {
  items: ContactRequest[];
  fetchedAt: number;
}

class ContactRequestsStore {
  #entries = new SvelteMap<string, ContactRequestsEntry>();
  #identityUserId: string | null = null;
  #loading = $state(false);
  /** Échec de lecture — seul `load` l'écrit. */
  #readError = $state<string | null>(null);
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get loading(): boolean {
    return this.#loading;
  }

  get readError(): string | null {
    return this.#readError;
  }

  get writeError(): string | null {
    return this.#writeError;
  }

  /** L'équipe a-t-elle déjà été lue (liste présente ou confirmée vide) ? */
  isLoaded(teamId: string): boolean {
    return this.#entries.has(teamId);
  }

  /** Demandes de l'équipe en cache, de la dernière activité à la plus ancienne. */
  items(teamId: string): ContactRequest[] {
    return this.#entries.get(teamId)?.items ?? [];
  }

  /** Compteur exact des demandes encore au statut `new`. */
  newCount(teamId: string): number {
    let count = 0;
    const items = this.#entries.get(teamId)?.items ?? [];
    for (const item of items) {
      if (item.status === "new") count += 1;
    }
    return count;
  }

  /** Une demande précise du cache de l'équipe, ou `null`. */
  findRequest(teamId: string, requestId: string): ContactRequest | null {
    return (
      this.#entries.get(teamId)?.items.find((item) => item.id === requestId) ??
      null
    );
  }

  /**
   * Charge les demandes de l'équipe. Un cache frais de moins de
   * `CONTACT_REQUESTS_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : état `readError`, cache précédent conservé, pas
   * d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.#entries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < CONTACT_REQUESTS_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#loading = true;
    this.#readError = null;
    try {
      const items = sortContactRequests(await listTeamContactRequests(teamId));
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { items, fetchedAt: Date.now() });
      }
    } catch (err) {
      this.#readError =
        err instanceof Error
          ? err.message
          : "Erreur de chargement des demandes de contact";
      console.error(
        "[ContactRequestsStore] Chargement des demandes échoué:",
        err,
      );
    } finally {
      this.#loading = false;
    }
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
        const entry = this.#entries.get(teamId);
        if (!entry) return;
        this.#entries.set(teamId, {
          items: entry.items.filter((item) => item.id !== requestId),
          fetchedAt: Date.now(),
        });
      },
    );
  }

  /**
   * Répond à une demande par la route serveur, puis relit la demande fraîche
   * (entrée `replies` ajoutée et statut `answered` posés côté serveur). La
   * relecture qui échoue après une réponse acceptée vide l'entrée de cache et
   * rend `null` : l'écriture n'a pas échoué.
   */
  async reply(
    teamId: string,
    requestId: string,
    body: string,
  ): Promise<ContactRequest | null> {
    const identityUserId = this.#identityUserId;
    await this.#write(() => replyToContactRequest(requestId, body));
    try {
      const fresh = await getContactRequest(requestId);
      if (this.#identityUserId === identityUserId) {
        const entry = this.#entries.get(teamId);
        if (entry) this.#replace(teamId, fresh);
        else
          this.#entries.set(teamId, {
            items: sortContactRequests([fresh]),
            fetchedAt: Date.now(),
          });
      }
      return fresh;
    } catch (err) {
      if (this.#identityUserId === identityUserId) {
        this.#entries.delete(teamId);
      }
      console.error(
        "[ContactRequestsStore] Relecture après réponse échouée:",
        err,
      );
      return null;
    }
  }

  #replace(teamId: string, saved: ContactRequest): void {
    const entry = this.#entries.get(teamId);
    if (!entry) return;
    const exists = entry.items.some((item) => item.id === saved.id);
    const items = exists
      ? entry.items.map((item) => (item.id === saved.id ? saved : item))
      : [...entry.items, saved];
    this.#entries.set(teamId, {
      items: sortContactRequests(items),
      fetchedAt: Date.now(),
    });
  }

  async #write<T>(
    run: () => Promise<T>,
    onSuccess?: (result: T) => void,
  ): Promise<T> {
    const identityUserId = this.#identityUserId;
    this.#loading = true;
    this.#writeError = null;
    try {
      const result = await run();
      if (this.#identityUserId === identityUserId && onSuccess) {
        onSuccess(result);
      }
      return result;
    } catch (err) {
      this.#writeError =
        err instanceof Error
          ? err.message
          : "Erreur d'enregistrement de la demande de contact";
      throw err;
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Déclare l'identité courante. Un vrai changement vide tout le cache : les
   * demandes portent des données personnelles de visiteurs, rien ne doit
   * survivre à une sortie de session ou à un changement de compte.
   */
  setIdentity(userId: string | null): void {
    if (userId === this.#identityUserId) return;
    this.#identityUserId = userId;
    this.#entries.clear();
    this.#readError = null;
    this.#writeError = null;
  }

  /** Session fermée : tout le cache est vidé. */
  clearIdentity(): void {
    this.setIdentity(null);
  }

  /** Vide tout le cache (tests, outils). */
  softReset(): void {
    this.#entries.clear();
    this.#identityUserId = null;
    this.#loading = false;
    this.#readError = null;
    this.#writeError = null;
  }
}

export const contactRequestsStore = new ContactRequestsStore();
