/**
 * Suivi « vu » des documents, partagé par le bandeau, le rail, le dock et le
 * panneau d'accès. Un document jamais ouvert sur cet appareil est non lu ;
 * l'ouverture mémorise la date de modification vue. Le marqueur est une paire
 * (utilisateur, document) : deux comptes sur le même appareil ne partagent
 * rien. Aucune lecture au rendu serveur — `localStorage` n'existe pas là.
 *
 * L'état réactif est la source d'affichage : `markSeen` le met à jour et toutes
 * les surfaces abonnées réagissent ensemble, sans attendre un remontage.
 */

export interface SeenDoc {
  id: string;
  updated?: string | null;
}

class SeenStore {
  /** Clés `(utilisateur, document)` : pas de fuite d'état entre identités. */
  #timestamps = $state<Record<string, number>>({});

  #key(userId: string, docId: string): string {
    return `teamdocs:seen:${userId}:${docId}`;
  }

  #read(userId: string, docId: string): number | undefined {
    if (typeof localStorage === "undefined") return undefined;
    const raw = localStorage.getItem(this.#key(userId, docId));
    if (raw === null) return undefined;
    const value = Number(raw);
    return Number.isNaN(value) ? undefined : value;
  }

  /** Never opened = unread ; une modification plus récente que la vue = non lu. */
  isUnread(doc: SeenDoc, userId: string): boolean {
    if (!userId) return false;
    const updated = new Date(doc.updated || 0).getTime();
    if (Number.isNaN(updated)) return false;
    let seen: number | undefined = this.#timestamps[this.#key(userId, doc.id)];
    // Un document arrivé après le montage n'était pas dans le chargement initial.
    if (seen === undefined) seen = this.#read(userId, doc.id);
    return seen === undefined || updated > seen;
  }

  markSeen(doc: SeenDoc, userId: string): void {
    if (!userId) return;
    const updated = new Date(doc.updated || 0).getTime();
    if (Number.isNaN(updated)) return;
    const key = this.#key(userId, doc.id);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(key, String(updated));
      } catch {
        // Stockage indisponible : l'état local suffit à effacer le point.
      }
    }
    this.#timestamps[key] = updated;
  }

  /** Utilitaire de test et de changement d'identité — hors production. */
  reset(): void {
    this.#timestamps = {};
  }
}

export const documentsSeen = new SeenStore();
