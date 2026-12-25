/**
 * Cache mémoire TTL par clé, à garde d'identité — primitive partagée des
 * stores hors moteur de sync (pages publiques, demandes de contact, réglages
 * emprunteur).
 *
 * Un cache par clé : une instance porte la `SvelteMap` des entrées, leur
 * horodatage, un compteur de lectures en vol par clé et une erreur de lecture
 * par clé. La primitive ne lit ni `globalState` ni `pb.authStore` : l'identité
 * lui est notifiée (`setIdentity` / `clearIdentity`), et le résultat d'un
 * `await` (valeur comme erreur) est ignoré si l'identité a changé pendant le
 * vol.
 *
 * La primitive ne porte pas d'erreur d'écriture : chaque store garde son
 * canal unique, et utilise `captureIdentity` / `isSameIdentity` pour garder
 * ses écritures.
 */

import { SvelteMap } from "svelte/reactivity";
import { describeSyncError } from "./sync-error-messages";

export interface KeyedCacheOptions<V> {
  /** Validité d'une entrée en millisecondes (fenêtre stricte : `< ttlMs`). */
  ttlMs: number;
  /** Chargement d'une clé — lève en cas d'échec, la primitive traduit. */
  fetch: (key: string) => Promise<V>;
}

export interface KeyedCacheLoadOptions {
  /** Contourne un cache encore frais. */
  force?: boolean;
}

export interface KeyedCache<V> {
  /** Valeur en cache de la clé, `undefined` si la clé n'a jamais été chargée. */
  value(key: string): V | undefined;
  /** La clé a-t-elle déjà été chargée (valeur présente ou absence confirmée) ? */
  has(key: string): boolean;
  /**
   * Charge la clé. Un cache frais de moins de `ttlMs` évite le fetch
   * (`force` le contourne). L'erreur de lecture de la clé est effacée au
   * début ; en cas d'échec, elle est posée pour la clé, le cache précédent
   * est conservé et aucune exception n'est levée.
   */
  load(key: string, options?: KeyedCacheLoadOptions): Promise<void>;
  /**
   * Remplace la valeur et réarme le TTL, sans garde d'identité : l'appelant
   * (une écriture du store) a déjà vérifié `isSameIdentity`. L'erreur de
   * lecture de la clé est effacée : une valeur fraîche n'est pas en erreur.
   */
  setEntry(key: string, value: V): void;
  /**
   * Retire l'entrée en cache de la clé : la clé redevient « non chargée »
   * et le prochain `load` refera un fetch. L'erreur de lecture est laissée
   * au canal `load` (effacée au début du prochain chargement).
   */
  invalidate(key: string): void;
  /** Erreur de la dernière lecture de la clé, `null` sinon. */
  readError(key: string): string | null;
  /** Une lecture de la clé est-elle en vol ? */
  isLoading(key: string): boolean;
  /** Identité courante, à capturer avant l'`await` d'une écriture du store. */
  captureIdentity(): string | null;
  /** L'identité a-t-elle changé depuis la capture ? */
  isSameIdentity(captured: string | null): boolean;
  /**
   * Déclare l'identité courante. Un vrai changement vide tout : entrées,
   * erreurs et compteurs en vol.
   */
  setIdentity(userId: string | null): void;
  /** Session fermée : tout le cache est vidé (`setIdentity(null)`). */
  clearIdentity(): void;
  /** Vide tout le cache y compris l'identité (tests, outils). */
  softReset(): void;
}

interface KeyedCacheEntry<V> {
  value: V;
  fetchedAt: number;
}

export function createKeyedCache<V>(
  options: KeyedCacheOptions<V>,
): KeyedCache<V> {
  const entries = new SvelteMap<string, KeyedCacheEntry<V>>();
  const readErrors = new SvelteMap<string, string>();
  const pendingLoads = new SvelteMap<string, number>();
  let identityUserId: string | null = null;

  function value(key: string): V | undefined {
    return entries.get(key)?.value;
  }

  function has(key: string): boolean {
    return entries.has(key);
  }

  function readError(key: string): string | null {
    return readErrors.get(key) ?? null;
  }

  function isLoading(key: string): boolean {
    return (pendingLoads.get(key) ?? 0) > 0;
  }

  async function load(
    key: string,
    loadOptions: KeyedCacheLoadOptions = {},
  ): Promise<void> {
    const entry = entries.get(key);
    const fresh =
      entry !== undefined && Date.now() - entry.fetchedAt < options.ttlMs;
    if (fresh && !loadOptions.force) return;

    const capturedIdentity = identityUserId;
    pendingLoads.set(key, (pendingLoads.get(key) ?? 0) + 1);
    readErrors.delete(key);
    try {
      const loaded = await options.fetch(key);
      // Une identité changée pendant le fetch rend le résultat caduc.
      if (identityUserId === capturedIdentity) {
        entries.set(key, { value: loaded, fetchedAt: Date.now() });
      }
    } catch (err) {
      // Même règle : une erreur tardive d'une identité quittée ne s'affiche
      // pas sous la nouvelle session.
      if (identityUserId === capturedIdentity) {
        readErrors.set(key, describeSyncError(err));
      }
      console.error(
        `[KeyedCache] Chargement échoué pour la clé « ${key} »:`,
        err,
      );
    } finally {
      const pending = (pendingLoads.get(key) ?? 1) - 1;
      if (pending > 0) pendingLoads.set(key, pending);
      else pendingLoads.delete(key);
    }
  }

  function setEntry(key: string, loaded: V): void {
    entries.set(key, { value: loaded, fetchedAt: Date.now() });
    readErrors.delete(key);
  }

  function invalidate(key: string): void {
    entries.delete(key);
  }

  function captureIdentity(): string | null {
    return identityUserId;
  }

  function isSameIdentity(captured: string | null): boolean {
    return identityUserId === captured;
  }

  function setIdentity(userId: string | null): void {
    if (userId === identityUserId) return;
    identityUserId = userId;
    entries.clear();
    readErrors.clear();
    pendingLoads.clear();
  }

  function clearIdentity(): void {
    setIdentity(null);
  }

  function softReset(): void {
    entries.clear();
    identityUserId = null;
    readErrors.clear();
    pendingLoads.clear();
  }

  return {
    value,
    has,
    load,
    setEntry,
    invalidate,
    readError,
    isLoading,
    captureIdentity,
    isSameIdentity,
    setIdentity,
    clearIdentity,
    softReset,
  };
}
