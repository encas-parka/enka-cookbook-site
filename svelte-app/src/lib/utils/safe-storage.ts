/**
 * Accès `localStorage` tolérant à l'indisponibilité du stockage.
 *
 * `localStorage` n'est pas toujours utilisable : absent en SSR ou en worker
 * (`typeof localStorage === "undefined"`), accès refusé par le navigateur
 * (cookies bloqués, `SecurityError` à la lecture de la propriété), ou quota
 * plein (`QuotaExceededError` sur `setItem`). Aucun de ces cas ne doit casser
 * un boot ni un logout : un stockage inaccessible vaut « clé absente » pour la
 * lecture et « écriture ignorée » pour l'écriture.
 *
 * Contrat :
 *  - `get` renvoie `null` si la clé est absente ou le stockage inaccessible ;
 *  - `set` et `remove` ne lèvent jamais ;
 *  - aucune écriture ni purge implicite : le module ne fait que ce qu'on lui
 *    demande ;
 *  - la session PocketBase (`pocketbase_auth`) appartient au SDK : ce helper
 *    n'intercepte pas ses accès.
 */

/**
 * `localStorage` s'il est lisible, `null` sinon. La lecture de la propriété
 * elle-même est gardée : certains navigateurs la font lever quand le stockage
 * est désactivé.
 */
function getStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export const safeStorage = {
  /** Valeur de `key`, ou `null` (clé absente ou stockage inaccessible). */
  get(key: string): string | null {
    try {
      return getStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },

  /** Écrit `value` sous `key`. Sans effet si le stockage est indisponible. */
  set(key: string, value: string): void {
    try {
      getStorage()?.setItem(key, value);
    } catch {
      // Stockage indisponible ou quota plein : la valeur n'est pas persistée.
    }
  },

  /** Supprime `key`. Sans effet si le stockage est indisponible. */
  remove(key: string): void {
    try {
      getStorage()?.removeItem(key);
    } catch {
      // Stockage indisponible : il n'y a rien à supprimer.
    }
  },
} as const;
