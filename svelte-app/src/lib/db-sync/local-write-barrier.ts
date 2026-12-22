/**
 * db-sync — Aide barrée d'écriture locale.
 *
 * Les stores ne portent pas de logique d'identité : une écriture locale qui
 * suit une réponse réseau passe par ici. Le mandat est capturé AVANT le réseau
 * et revérifié au dernier point, juste avant `put`/`delete` (ADR 0008 — garde
 * au point d'écriture). Une passe dont le mandat a changé n'écrit ni ligne ni
 * verdict : elle rend `null` / `false` et remonte `abandoned` à l'observateur.
 *
 * L'écriture Dexie est portée par la lib, jamais par l'appelant : aucun store
 * ne dépose de `db.*.put` ni de `getTable().put` dans son propre source.
 * Le module n'importe aucun état applicatif — seul le mandat opaque et
 * l'observateur d'issue, tous deux de la lib.
 *
 * @module db-sync/local-write-barrier
 */

import type { Table } from "dexie";
import {
  captureIdentityMandate,
  isMandateCurrent,
  type IdentityMandate,
} from "./identity-barrier";
import type { PassOutcomeObserver } from "./pass-outcomes";

/** Cible d'un miroir : lecture serveur + table locale portée par la lib. */
export interface GuardedMirrorTarget<T> {
  /** Lecture serveur — le mandat est capturé avant cet appel. */
  view(id: string): Promise<T>;
  /** Table Dexie dont la lib porte l'écriture. */
  table: Table<T>;
}

/** Options communes des écritures barrées. */
export interface GuardedWriteOptions {
  /** Issue locale de la passe — `abandoned` si le mandat a changé. */
  onPassOutcome?: PassOutcomeObserver;
  /**
   * Mandat déjà capturé avant la préparation — une livraison en file peut
   * porter celui de son entrée plutôt que celui courant à l'écriture.
   */
  mandate?: IdentityMandate;
}

/** Options du miroir : un filtre applicatif éventuel avant l'écriture. */
export interface GuardedMirrorOptions<T> extends GuardedWriteOptions {
  /** Refuse un record après lecture, avant toute écriture locale. */
  accept?: (value: T) => boolean;
  /**
   * Observe une lecture en échec — permet à l'appelant de classer la cause
   * (refus serveur vs transport) sans changer le contrat `null` du miroir.
   */
  onReadError?: (error: unknown) => void;
}

/** Options d'une suppression : opération réseau préalable éventuelle. */
export interface GuardedDeleteOptions extends GuardedWriteOptions {
  /** Réseau avant la suppression — le mandat est capturé avant cet appel. */
  before?: () => Promise<void>;
}

/**
 * Relit un record puis le miroite en local sous le mandat capturé avant la
 * lecture. Rend le record écrit, ou `null` si la lecture a échoué, si `accept`
 * l'a refusé ou si le mandat a changé entre la lecture et l'écriture. Dans ce
 * dernier cas l'abandon est observé, sans écriture ni données rendues à
 * l'identité courante. Un échec de lecture est notifié à `onReadError` (s'il
 * est fourni) pour que l'appelant classe la cause, sans écriture locale.
 */
export async function mirrorGuarded<T extends { id: string }>(
  target: GuardedMirrorTarget<T>,
  id: string,
  options: GuardedMirrorOptions<T> = {},
): Promise<T | null> {
  const mandate = options.mandate ?? captureIdentityMandate();
  let record: T;
  try {
    record = await target.view(id);
  } catch (error) {
    // Lecture indisponible : l'appelant décide, aucune écriture locale.
    options.onReadError?.(error);
    return null;
  }
  if (options.accept && !options.accept(record)) return null;

  if (!isMandateCurrent(mandate)) {
    options.onPassOutcome?.("abandoned");
    return null;
  }
  await target.table.put(record);
  return record;
}

/**
 * Supprime une ligne locale sous le mandat capturé avant l'opération réseau
 * préalable. Rend `true` si la suppression a eu lieu, `false` si le mandat a
 * changé — l'abandon est alors observé, sans écriture.
 */
export async function deleteGuarded<T>(
  table: Table<T>,
  id: string,
  options: GuardedDeleteOptions = {},
): Promise<boolean> {
  const mandate = options.mandate ?? captureIdentityMandate();
  if (options.before) await options.before();

  if (!isMandateCurrent(mandate)) {
    options.onPassOutcome?.("abandoned");
    return false;
  }
  await table.delete(id);
  return true;
}

/** Lots d'un miroir local : lignes à écrire et identifiants à retirer. */
export interface GuardedReconcileChanges<T> {
  put?: T[];
  delete?: string[];
}

/**
 * Réconcilie une table locale sous un SEUL mandat, capturé avant la lecture
 * serveur par l'appelant et fourni dans les options. Le mandat est revérifié
 * au dernier point avant CHAQUE lot : une purge intercalée entre le
 * `bulkDelete` et le `bulkPut` n'insère pas les lignes de l'identité sortante.
 * Le noyau ne connaît ni la table métier ni son filtre — il ne reçoit qu'une
 * table Dexie et des identifiants opaques de ligne.
 */
export async function reconcileLocalGuarded<T>(
  table: Table<T>,
  changes: GuardedReconcileChanges<T>,
  options: GuardedWriteOptions = {},
): Promise<boolean> {
  const mandate = options.mandate ?? captureIdentityMandate();

  if (!isMandateCurrent(mandate)) {
    options.onPassOutcome?.("abandoned");
    return false;
  }
  if (changes.delete && changes.delete.length > 0) {
    await table.bulkDelete(changes.delete);
  }
  if (changes.put && changes.put.length > 0) {
    // Dernier point avant la SECONDE écriture : une purge peut survenir entre
    // le bulkDelete et le bulkPut. Sans cette revérification, des lignes de
    // l'identité sortante seraient réinsérées dans le cache de la suivante.
    if (!isMandateCurrent(mandate)) {
      options.onPassOutcome?.("abandoned");
      return false;
    }
    await table.bulkPut(changes.put);
  }
  return true;
}

/**
 * Purge locale sous le mandat courant. Utilisée après un `clearLocal()` qui a
 * armé la barrière de façon synchrone : aucune confirmation en vol ne survit à
 * la purge, et la table reste vide.
 */
export async function clearGuarded<T>(
  table: Table<T>,
  options: GuardedWriteOptions = {},
): Promise<boolean> {
  const mandate = options.mandate ?? captureIdentityMandate();

  if (!isMandateCurrent(mandate)) {
    options.onPassOutcome?.("abandoned");
    return false;
  }
  await table.clear();
  return true;
}
