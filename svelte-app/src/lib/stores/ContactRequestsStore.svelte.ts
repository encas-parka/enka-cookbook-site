/**
 * Demandes de contact d'une équipe — cache mémoire court, sans Dexie ni sync.
 *
 * `team_contact_requests` vit hors du moteur de sync (ADR 0013 comme
 * patron) : ce store garde la liste lue par équipe pendant un TTL court,
 * invalide son entrée à chaque écriture acceptée et vide tout son cache au
 * changement d'identité. Le store ne lit ni `globalState` ni `pb.authStore` :
 * l'identité lui est notifiée (`setIdentity` / `clearIdentity`).
 *
 * Aucun temps réel, aucun abonnement, aucun accès Dexie, aucun email de
 * visiteur répliqué en local.
 */

import { SvelteMap } from "svelte/reactivity";
import { describeSyncError } from "$lib/utils/sync-error-messages";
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
  /**
   * Échec de lecture **par équipe** — seul `load` l'écrit. Une carte en échec
   * ne doit ni afficher son erreur sur les autres équipes, ni disparaître à
   * la relance d'une autre.
   */
  #readErrors = new SvelteMap<string, string>();
  /** Lectures en vol par équipe (compteur : deux `load` d'une même équipe). */
  #pendingLoads = new SvelteMap<string, number>();
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);

  get writeError(): string | null {
    return this.#writeError;
  }

  /** Erreur de la dernière lecture de l'équipe, `null` sinon. */
  readError(teamId: string): string | null {
    return this.#readErrors.get(teamId) ?? null;
  }

  /** Une lecture de l'équipe est-elle en vol ? */
  isLoading(teamId: string): boolean {
    return (this.#pendingLoads.get(teamId) ?? 0) > 0;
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
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé pour les autres, pas d'exception.
   */
  async load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    const entry = this.#entries.get(teamId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < CONTACT_REQUESTS_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    const identityUserId = this.#identityUserId;
    this.#pendingLoads.set(teamId, (this.#pendingLoads.get(teamId) ?? 0) + 1);
    this.#readErrors.delete(teamId);
    try {
      const items = sortContactRequests(await listTeamContactRequests(teamId));
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (this.#identityUserId === identityUserId) {
        this.#entries.set(teamId, { items, fetchedAt: Date.now() });
      }
    } catch (err) {
      // Même règle : une erreur tardive d'une identité quittée ne s'affiche
      // pas sous la nouvelle session.
      if (this.#identityUserId === identityUserId) {
        this.#readErrors.set(teamId, describeSyncError(err));
      }
      console.error(
        "[ContactRequestsStore] Chargement des demandes échoué:",
        err,
      );
    } finally {
      const pending = (this.#pendingLoads.get(teamId) ?? 1) - 1;
      if (pending > 0) this.#pendingLoads.set(teamId, pending);
      else this.#pendingLoads.delete(teamId);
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
   * (entrée `messages` ajoutée et statut `answered` posés côté serveur). La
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
    this.#readErrors.clear();
    this.#pendingLoads.clear();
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
    this.#readErrors.clear();
    this.#pendingLoads.clear();
    this.#writeError = null;
  }
}

export const contactRequestsStore = new ContactRequestsStore();
