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
 * l'identité courante.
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
  } catch {
    // Lecture indisponible : l'appelant décide, aucune écriture locale.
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
