/**
 * Clé d'intention — id client généré au point d'intention, réutilisé entre
 * les tentatives d'une même soumission.
 *
 * PocketBase préserve un id client sur `create` et rejette un second create
 * portant le même id (`400 validation_not_unique`) : la clé est donc une clé
 * d'idempotence. Après un échec ambigu (requête partie, réponse perdue),
 * `createWithIntent` relit l'enregistrement sous la clé et le miroite ; une
 * clé inconnue du serveur prouve que l'échec était réel et l'erreur d'origine
 * est relancée. Aucun rejeu automatique : c'est l'utilisateur qui resoumet.
 *
 * Cycle de vie : la clé appartient à l'écran (une instance `IntentKey` par
 * intention), pas au store. En mémoire pour les flux anodins, en
 * `sessionStorage` pour ceux qu'un rechargement ne doit pas transformer en
 * doublons (achats, prêts). `clear()` efface au succès ; les clés persistées
 * sont aussi purgées à la déconnexion (`clearPersistedIntentKeys`).
 */

import { newPbId } from "$lib/utils/pb-id";
import { captureIdentityMandate, isMandateCurrent } from "./identity-barrier";
import type { PassOutcomeObserver } from "./pass-outcomes";

export { newPbId };

const KEY_PREFIX = "enka:intent:";

export interface IntentKeyOptions {
  /**
   * Survit à un rechargement de page (`sessionStorage`, portée de l'onglet).
   * Défaut : mémoire seule.
   */
  persist?: boolean;
}

/**
 * Stockage de session utilisable, ou null sous Node / en navigation privée
 * stricte — le repli mémoire garde alors le geste fonctionnel sans promesse
 * de survie au rechargement.
 */
function sessionStorageOrNull(): Storage | null {
  try {
    if (typeof globalThis.sessionStorage === "undefined") return null;
    const probe = `${KEY_PREFIX}probe`;
    globalThis.sessionStorage.setItem(probe, "1");
    globalThis.sessionStorage.removeItem(probe);
    return globalThis.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Slot d'une ligne d'intention : la cible (événement, écran) et l'identité de
 * la ligne remplacent sa position dans la sélection. Une sélection réordonnée
 * ou réduite garde donc les clés de ses lignes ; seul `rank` départage des
 * lignes strictement identiques (deux quantités du même produit, deux tâches
 * homonymes) — retirer une autre ligne ne le décale pas.
 */
export function intentSlot(target: string, identity: string, rank = 0): string {
  return `target:${encodeURIComponent(target)}:${encodeURIComponent(identity)}:${rank}`;
}

/**
 * Slots alignés sur `identities` : même ordre en entrée, mêmes slots en
 * sortie. Les identités répétées reçoivent un rang d'occurrence, de sorte
 * qu'une ligne déplacée ne prenne jamais le slot d'une autre.
 */
export function intentSlots(target: string, identities: string[]): string[] {
  const ranks = new Map<string, number>();
  return identities.map((identity) => {
    const rank = ranks.get(identity) ?? 0;
    ranks.set(identity, rank + 1);
    return intentSlot(target, identity, rank);
  });
}

/**
 * Une intention, un espace de clés. `key()` génère au premier appel puis
 * retourne la même clé pour ce `slot` — plusieurs lignes d'une même
 * intention (lignes d'achat, de tâches) utilisent des slots distincts.
 * Un slot qui désigne une cible passe par `intentSlot` : deux événements ou
 * deux sélections ne partagent jamais une clé.
 */
export class IntentKey {
  readonly scope: string;
  readonly #persist: boolean;
  readonly #memory = new Map<string, string>();

  constructor(scope: string, options: IntentKeyOptions = {}) {
    if (!scope.trim()) {
      throw new Error("IntentKey: un scope non vide est requis");
    }
    this.scope = scope;
    this.#persist = options.persist ?? false;
  }

  /** Clé stable du slot, générée au premier appel. */
  key(slot = "default"): string {
    const storage = this.#storage;
    if (storage) {
      const storageKey = this.#storageKey(slot);
      try {
        const stored = storage.getItem(storageKey);
        if (stored) return stored;
      } catch {
        // Lecture impossible : la mémoire de l'onglet fait foi.
      }

      // Write-through : si un `setItem` a déjà échoué (quota, mode privé), la
      // clé générée vit en mémoire. La relire avant de générer évite un second
      // id pour la même intention, et la réécrire répare le stockage s'il a
      // recouvré sa capacité.
      const remembered = this.#memory.get(slot);
      if (remembered) {
        try {
          storage.setItem(storageKey, remembered);
        } catch {
          // Le repli mémoire suffit.
        }
        return remembered;
      }

      const generated = newPbId();
      this.#memory.set(slot, generated);
      try {
        storage.setItem(storageKey, generated);
      } catch {
        // Le repli mémoire suffit.
      }
      return generated;
    }

    const existing = this.#memory.get(slot);
    if (existing) return existing;
    const generated = newPbId();
    this.#memory.set(slot, generated);
    return generated;
  }

  /** Oublie toutes les clés de ce scope — succès, abandon du formulaire. */
  clear(): void {
    this.#memory.clear();
    const storage = this.#storage;
    if (!storage) return;
    const prefix = this.#storagePrefix;
    try {
      for (let i = storage.length - 1; i >= 0; i--) {
        const name = storage.key(i);
        if (name?.startsWith(prefix)) storage.removeItem(name);
      }
    } catch {
      // Meilleur effort : une clé résiduelle ne casse pas la soumission.
    }
  }

  get #storage(): Storage | null {
    return this.#persist ? sessionStorageOrNull() : null;
  }

  get #storagePrefix(): string {
    return `${KEY_PREFIX}${encodeURIComponent(this.scope)}:`;
  }

  #storageKey(slot: string): string {
    return `${this.#storagePrefix}${encodeURIComponent(slot)}`;
  }
}

/** Purge les intentions persistées — déconnexion (identité de l'onglet). */
export function clearPersistedIntentKeys(): void {
  const storage = sessionStorageOrNull();
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const name = storage.key(i);
      if (name?.startsWith(KEY_PREFIX)) storage.removeItem(name);
    }
  } catch {
    // Meilleur effort : la déconnexion ne dépend pas de cette purge.
  }
}

export interface IntentReconcileTarget<T extends { id: string }> {
  /** Lecture serveur directe (bypass du cache) sous la clé. */
  view(id: string): Promise<T>;
  /** Miroir local optionnel du record relu. */
  mirror?(record: T): Promise<unknown>;
  /**
   * Table Dexie de la collection pb-sync — utilisée comme miroir quand
   * `mirror` n'est pas fourni.
   */
  getTable?(): { put(record: T): Promise<unknown> };
  /**
   * Observateur de la passe porté par la collection : une réconciliation
   * abandonnée est remontée ici, sans option à mémoriser à chaque appelant
   * (ADR 0021 — un observateur par passe, sans valeur inventée).
   */
  reportPassOutcome: PassOutcomeObserver;
}

export interface IntentCreateTarget<
  T extends { id: string },
  P extends object,
> extends IntentReconcileTarget<T> {
  create(data: P & { id: string }): Promise<T>;
}

export interface IntentCreateOptions<T> {
  /** Refuse un record qui n'appartient pas à l'intention (collision de clé). */
  accept?: (record: T) => boolean;
}

/**
 * Crée un record avec la clé fournie. En cas d'échec — y compris un id déjà
 * pris par la tentative précédente — relit sous la clé : le record existant
 * est retourné et miroité, sinon l'erreur d'origine est relancée.
 */
export async function createWithIntent<
  T extends { id: string },
  P extends object,
>(
  target: IntentCreateTarget<T, P>,
  data: P,
  key: string,
  options: IntentCreateOptions<T> = {},
): Promise<T> {
  try {
    return await target.create({ ...data, id: key });
  } catch (error) {
    const reconciled = await reconcileIntent(target, key, options);
    if (reconciled) return reconciled;
    throw error;
  }
}

/**
 * Relit le record sous la clé et le miroite localement. Retourne null si le
 * serveur ne connaît pas la clé (l'échec était réel) ou si `accept` refuse le
 * record.
 */
export async function reconcileIntent<T extends { id: string }>(
  target: IntentReconcileTarget<T>,
  key: string,
  options: IntentCreateOptions<T> = {},
): Promise<T | null> {
  // Mandat capturé avant la lecture serveur : une purge survenue pendant le
  // `view` empêche le miroir de réinsérer la ligne de l'identité sortante.
  const mandate = captureIdentityMandate();
  let record: T;
  try {
    record = await target.view(key);
  } catch {
    return null;
  }

  if (options.accept && !options.accept(record)) return null;

  if (!isMandateCurrent(mandate)) {
    // Le record reste rendu à l'appelant, mais rien n'est miroité : l'issue
    // remonte à l'observateur DE LA COLLECTION, présent en production.
    target.reportPassOutcome("abandoned");
    return record;
  }

  if (target.mirror) {
    await target.mirror(record);
  } else if (target.getTable) {
    await target.getTable().put(record);
  }
  return record;
}

/**
 * Réconciliation d'un lot : toutes les clés retrouvées, ou rien. Un lot
 * PocketBase est transactionnel — les lignes d'une intention resoumi se
 * retrouvent ensemble, ou pas du tout.
 */
export async function reconcileIntents<T extends { id: string }>(
  target: IntentReconcileTarget<T>,
  keys: string[],
  options: IntentCreateOptions<T> = {},
): Promise<T[] | null> {
  const records = await Promise.all(
    keys.map((key) => reconcileIntent(target, key, options)),
  );
  if (records.some((record) => record === null)) return null;
  return records as T[];
}
