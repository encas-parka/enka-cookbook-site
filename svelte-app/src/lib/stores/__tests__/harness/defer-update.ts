/**
 * Retient la prochaine requête `update` d'une collection du faux transport :
 * la promesse du transport ne résout (ou ne rejette) qu'à la demande du test.
 *
 * Seam des scénarios d'écriture optimiste : l'écriture Dexie a eu lieu, la
 * réponse du serveur n'est pas encore arrivée. C'est la fenêtre où l'état
 * local doit être observable et où la charge utile réellement envoyée peut
 * être inspectée.
 */
import type { FakePocketBase } from "./stub-pb";

export interface DeferredUpdate {
  /** Charge utile capturée à l'appel du transport (`undefined` avant). */
  readonly payload: Record<string, unknown> | undefined;
  /** Laisse la requête atteindre le serveur (mise à jour réelle). */
  release(): void;
  /** Fait échouer la requête avec `err` (déclenche le rollback client). */
  reject(err: unknown): void;
  /** Restaure `collection` du faux transport. */
  restore(): void;
}

export function deferNextUpdate(
  fakePb: FakePocketBase,
  collectionName: string,
): DeferredUpdate {
  const originalCollection = fakePb.collection;
  let resolveGate!: () => void;
  let rejectGate!: (err: unknown) => void;
  const gate = new Promise<void>((resolve, reject) => {
    resolveGate = resolve;
    rejectGate = reject;
  });
  // Un rejet avant que la requête n'atteigne le transport (test qui échoue
  // en amont) ne doit pas remonter comme rejet non géré.
  void gate.catch(() => {});
  let payload: Record<string, unknown> | undefined;

  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name !== collectionName) return collection;
    const originalUpdate = collection.update.bind(collection);
    collection.update = async (id, data) => {
      payload = { ...data };
      await gate;
      return originalUpdate(id, data);
    };
    return collection;
  } as typeof fakePb.collection;

  return {
    get payload() {
      return payload;
    },
    release: () => resolveGate(),
    reject: (err) => rejectGate(err),
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}
