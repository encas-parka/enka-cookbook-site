/**
 * @vitest-environment jsdom
 */

/**
 * RecipeDataStore — déclaration realtime page-scoped.
 *
 * Données publiques : le store ne déclare pas `purgeLocal`, donc `endSession`
 * ne le touchait pas. Après un wipe SDK ses entrées app-side restaient
 * enregistrées (`realtimeActive` vrai) et `ensureRealtime` ne le ré-armait
 * jamais. Contrats épinglés :
 *  - une fois la page ouverte, la déclaration est enregistrée ;
 *  - `resetRealtime` l'invalide sans toucher aux données ;
 *  - `setupRealtime` la ré-arme (le login suivant retrouve un direct vivant).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import type { FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
import { syncRegistry } from "$lib/db-sync/pb-sync";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";

/** Coupe les fetchs d'une collection : chaque `getFullList` rejette. */
function rejectCollectionFetches(
  fakePb: FakePocketBase,
  collectionName: string,
): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === collectionName) {
      collection.getFullList = () =>
        Promise.reject(new TypeError("réseau indisponible"));
    }
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

// Déclarations de session : vider le foyer entre deux cas.
beforeEach(async () => {
  await resetSessionRealtime("logout");
});

describe("RecipeDataStore — déclaration realtime ré-armable", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    recipeDataStore.destroy();
  });

  it("resetRealtime invalide la déclaration page-scoped, setupRealtime la ré-arme", async () => {
    // Ouvre la page recette : `initialize` pose `#realtimeWanted` puis arme.
    await recipeDataStore.initialize();
    const participant = syncRegistry.get("ingredients");
    expect(participant).toBeDefined();
    expect(participant!.realtimeActive).toBe(true);

    // Wipe SDK (logout) : l'invalidation app-side suffit, sans handle à appeler.
    participant!.resetRealtime!();
    expect(participant!.realtimeActive).toBe(false);
    expect(participant!.realtimeLive).toBe(false);

    // Le login suivant ré-arme : la déclaration redevient enregistrée.
    await participant!.setupRealtime!();
    expect(participant!.realtimeActive).toBe(true);
  });

  it("une initialisation en échec laisse le store non initialisé, sans erreur de page", async () => {
    const offline = rejectCollectionFetches(currentFakePb(), "ingredients");
    try {
      await expect(recipeDataStore.initialize()).rejects.toThrow(
        "réseau indisponible",
      );
      // L'état « non chargé » est porté par `isInitialized`, pas par `#error`
      // (ADR 0009 §4).
      expect(recipeDataStore.isInitialized).toBe(false);
      expect(recipeDataStore.error).toBeNull();
    } finally {
      offline.restore();
    }

    await recipeDataStore.syncRevalidate();

    expect(recipeDataStore.error).toBeNull();
  });
});
