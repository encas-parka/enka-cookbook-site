/**
 * Contrôle des appels `locksService` pour les tests de cycle de vie des pages.
 *
 * Le harnais `stub-pb` ne diffère que les `getFullList` (`deferFetch`) : les
 * promesses différées du verrou se posent donc sur le service lui-même,
 * mocké au niveau module. Ce fichier est importé à la fois par le factory
 * `vi.mock("$lib/services/pb-locks")` et par le test, qui partagent ainsi la
 * même instance (`vi.fn` pilotables + callbacks SSE capturés).
 */
import { vi, type Mock } from "vitest";

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Forme d'un `Lock` PB suffisante pour les pages (cf. `services/pb-locks`). */
export interface TestLock {
  id: string;
  userId: string;
  userName: string;
  expiresAt: string;
  updated: string;
}

export function makeLock(
  resourceId: string,
  userId: string,
  userName = "test-user",
): TestLock {
  const expiresAt = new Date(Date.now() + 7 * 60 * 1000).toISOString();
  return {
    id: resourceId,
    userId,
    userName,
    expiresAt,
    updated: new Date().toISOString(),
  };
}

export type LockSubscriber = (lock: TestLock | null) => void;

const subscribers: LockSubscriber[] = [];
const unsubscribes: Mock<() => void>[] = [];

function defaultSubscribe() {
  return async (
    _resourceId: string,
    callback: LockSubscriber,
  ): Promise<() => void> => {
    subscribers.push(callback);
    const unsubscribe = vi.fn(() => {
      const index = subscribers.indexOf(callback);
      if (index >= 0) subscribers.splice(index, 1);
    });
    unsubscribes.push(unsubscribe);
    return unsubscribe;
  };
}

export const locksControl = {
  /** `acquireLock(resourceId, userId, userName)` — défaut : renvoie `null`. */
  acquireLock: vi.fn(),
  /** `getLock(resourceId)` — défaut : `null`. */
  getLock: vi.fn(),
  /** `releaseLock(resourceId, userId)` — défaut : résout. */
  releaseLock: vi.fn(),
  /** `subscribeToLock(resourceId, callback)` — défaut : immédiat. */
  subscribeToLock: vi.fn(),

  /** Callbacks SSE capturés, dans l'ordre des souscriptions. */
  subscribers,
  /** Fonctions de désinscription rendues par la souscription par défaut. */
  unsubscribes,

  /** Émet un événement « verrou libre » sur la dernière souscription. */
  emitFree(): void {
    const callback = subscribers.at(-1);
    if (!callback) throw new Error("Aucune souscription capturée");
    callback(null);
  },

  /** Émet un verrou détenu par `userId` sur la dernière souscription. */
  emitLock(lock: TestLock): void {
    const callback = subscribers.at(-1);
    if (!callback) throw new Error("Aucune souscription capturée");
    callback(lock);
  },

  reset(): void {
    locksControl.acquireLock.mockReset().mockResolvedValue(null);
    locksControl.getLock.mockReset().mockResolvedValue(null);
    locksControl.releaseLock
      .mockReset()
      .mockResolvedValue({ ok: true, freed: true });
    locksControl.subscribeToLock
      .mockReset()
      .mockImplementation(defaultSubscribe());
    subscribers.length = 0;
    unsubscribes.length = 0;
  },
};

/**
 * Valeur exacte à retourner depuis le factory `vi.mock` de
 * `$lib/services/pb-locks`. `ResourceLockedError` est fourni pour les modules
 * transitifs qui l'importent (le test n'en dépend pas).
 */
export function mockLocksModule() {
  class ResourceLockedError extends Error {
    readonly holderName: string;
    constructor(holderName: string) {
      super(`Ressource verrouillée par ${holderName}`);
      this.name = "ResourceLockedError";
      this.holderName = holderName;
    }
  }
  return { locksService: locksControl, ResourceLockedError };
}
