/**
 * Reset partagé des tests composants et stores : transport factice, mocks,
 * sessionStorage, toast, singletons de store et Dexie.
 *
 * L'ordre est celui qui a été mesuré sur les suites existantes : reset du
 * transport avant `restoreAllMocks`, puis toast, stores, et enfin Dexie.
 * `softReset` est préféré à `destroy` quand le store l'expose (ProductsStore) :
 * il vide les données sans rendre les collections inutilisables.
 */
import { vi } from "vitest";
import { toastStub } from "$lib/test/toast-stub";
import { clearDexie } from "./seed-dexie";
import { currentFakePb, type FakePocketBase } from "./stub-pb";

export interface ResettableStore {
  softReset?: () => void | Promise<void>;
  destroy?: () => void | Promise<void>;
}

export interface ResetTestStateOptions {
  /** Reset du transport PocketBase factice (défaut : true). */
  fakePb?: boolean;
  /** `vi.restoreAllMocks()` (défaut : true). */
  restoreMocks?: boolean;
  /** `toastStub.reset()` (défaut : true). */
  toast?: boolean;
  /** `sessionStorage.clear()` (défaut : false). */
  sessionStorage?: boolean;
  /** Stores singleton à réinitialiser, dans l'ordre fourni. */
  stores?: ResettableStore[];
  /** `clearDexie()` (défaut : true). */
  dexie?: boolean;
}

/**
 * Exécute le reset commun et retourne l'instance factice (si `fakePb`), pour
 * les configurations locales qui doivent suivre le reset (`defineUniqueIndexes`).
 */
export async function resetTestState(
  options: ResetTestStateOptions = {},
): Promise<FakePocketBase | undefined> {
  const fakePb = (options.fakePb ?? true) ? currentFakePb() : undefined;
  fakePb?.reset();

  if (options.restoreMocks ?? true) vi.restoreAllMocks();
  if (options.sessionStorage) sessionStorage.clear();
  if (options.toast ?? true) toastStub.reset();

  for (const store of options.stores ?? []) {
    if (store.softReset) {
      await store.softReset();
    } else {
      await store.destroy?.();
    }
  }

  if (options.dexie ?? true) await clearDexie();
  return fakePb;
}
