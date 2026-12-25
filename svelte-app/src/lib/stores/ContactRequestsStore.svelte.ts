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
 * Temps réel (ADR 0012 — SSE = signal de refetch, ADR 0011 — superviseur
 * unique) : une déclaration de **session** sur `team_contact_requests/*` est
 * posée au superviseur unique depuis le chemin de données du store (`load`).
 * Le SSE est un signal de refetch — le payload n'est jamais appliqué au cache ;
 * le handler lit l'équipe du record et force une relecture, uniquement pour
 * une équipe déjà chargée. La déclaration appartient à la session : le reset
 * (`logout`/`identity`) la retire, et une
 * livraison tardive est ignorée par la garde d'identité (mandat de la
 * barrière) et la présence de la déclaration au superviseur.
 *
 * Aucun accès Dexie, aucune tombstone, aucun email de visiteur répliqué en
 * local.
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
import {
  captureIdentityMandate,
  isMandateCurrent,
  type IdentityMandate,
} from "$lib/db-sync/identity-barrier";
import {
  getSessionRealtime,
  peekSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { createKeyedCache } from "$lib/utils/keyed-cache.svelte";

/** Validité du cache par équipe — court : une nouvelle demande reste fraîche. */
export const CONTACT_REQUESTS_CACHE_TTL_MS = 60_000;

/**
 * Clé et topic de la déclaration SSE de session : fixes, ils remplacent le
 * handle et le compteur de génération qu'un canal porté par le store
 * exigerait. Une redéclaration à cible égale remplace le handler sans
 * empiler ; un reset de session retire la déclaration du transport.
 */
const CONTACT_REQUESTS_DECLARATION_KEY = "team_contact_requests";
const CONTACT_REQUESTS_DECLARATION_TOPIC = "team_contact_requests/*";

/**
 * Équipe concernée par un événement SSE de demande de contact, ou `null` si
 * l'événement n'est pas un signal exploitable. Seuls `action` et
 * `record.team` sont lus : le reste du payload (message, `messages`, champs
 * du visiteur) n'est jamais parcouru — le SSE déclenche une relecture, il
 * n'alimente pas le cache (ADR 0012 — SSE = signal de refetch). `create` et
 * `update` sont les deux signaux utiles : la conversation par lien à jeton
 * ajoute des messages en update côté visiteur comme côté équipe (ADR 0031).
 */
export function contactRequestEventTeamId(event: unknown): string | null {
  if (typeof event !== "object" || event === null) return null;
  const { action, record } = event as { action?: unknown; record?: unknown };
  if (action !== "create" && action !== "update") return null;
  if (typeof record !== "object" || record === null) return null;
  const team = (record as { team?: unknown }).team;
  return typeof team === "string" && team.length > 0 ? team : null;
}

class ContactRequestsStore {
  #cache = createKeyedCache<ContactRequest[]>({
    ttlMs: CONTACT_REQUESTS_CACHE_TTL_MS,
    fetch: (teamId) =>
      listTeamContactRequests(teamId).then(sortContactRequests),
  });
  /** Échec d'écriture — seules les mutations l'écrivent. */
  #writeError = $state<string | null>(null);
  /**
   * Mandat de la déclaration SSE courante : une livraison déjà en file est
   * abandonnée si la barrière a été armée depuis (changement d'identité). Le
   * mandat est porté par la barrière unique de la lib, pas par un compteur
   * local.
   */
  #declarationMandate: IdentityMandate | null = null;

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
   * La déclaration SSE est-elle encore portée par la session ? Après un
   * reset (`logout`/`identity`), le superviseur l'a retirée avant tout
   * `await` : une livraison tardive le constate et n'agit plus.
   */
  #declarationRegistered(): boolean {
    return (
      peekSessionRealtime()?.has(CONTACT_REQUESTS_DECLARATION_KEY) ?? false
    );
  }

  /**
   * Arme la déclaration SSE de session depuis le chemin de données du store
   * (le `load` d'une page qui affiche les demandes, équivalent du `loadCache`
   * d'une collection de sync). Idempotent : une déclaration déjà portée sous
   * le mandat courant n'est pas rejouée ; un reset de session ou un
   * changement d'identité la réinstalle au premier `load` suivant.
   */
  #declareRealtime(): void {
    const session = getSessionRealtime();
    if (
      this.#declarationMandate !== null &&
      isMandateCurrent(this.#declarationMandate) &&
      session.has(CONTACT_REQUESTS_DECLARATION_KEY)
    ) {
      return;
    }
    const mandate = captureIdentityMandate();
    this.#declarationMandate = mandate;
    session.declare({
      key: CONTACT_REQUESTS_DECLARATION_KEY,
      topic: CONTACT_REQUESTS_DECLARATION_TOPIC,
      onEvent: (event) => {
        // Garde de livraison : le superviseur n'attend pas le handler.
        if (!this.#declarationRegistered()) return;
        if (!isMandateCurrent(mandate)) return;

        const teamId = contactRequestEventTeamId(event);
        if (!teamId) return;
        // Périmètre du refetch : l'équipe doit déjà avoir une entrée en
        // cache dans la session. Une équipe jamais consultée n'a rien à
        // rafraîchir (son premier `load` fera un fetch complet) : on évite une
        // rafale de fetch sur toutes les équipes du membre à chaque
        // événement ; le TTL borne la fraîcheur au remontage.
        if (!this.isLoaded(teamId)) return;

        // Le superviseur n'attend pas les handlers : la relecture porte sa
        // garde de cache (identité changée → résultat ignoré par la primitive).
        void this.load(teamId, { force: true });
      },
    });
  }

  /**
   * Charge les demandes de l'équipe. Un cache frais de moins de
   * `CONTACT_REQUESTS_CACHE_TTL_MS` évite le fetch (`force` le contourne).
   * Échec de lecture : erreur de l'équipe (`readError(teamId)`), cache
   * précédent conservé, pas d'exception.
   *
   * Une session authentifiée arme aussi la déclaration SSE de session ici :
   * un visiteur n'a rien à déclarer sur cette collection privée.
   */
  load(teamId: string, options: { force?: boolean } = {}): Promise<void> {
    if (this.#cache.captureIdentity()) {
      this.#declareRealtime();
    }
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
