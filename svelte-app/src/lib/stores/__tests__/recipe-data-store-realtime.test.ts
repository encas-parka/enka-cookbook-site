/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeDataStore — déclaration realtime page-scoped.
 *
 * Données publiques : le store ne déclare pas `purgeLocal`. Contrats
 * épinglés :
 *  - une fois la page ouverte, la déclaration est enregistrée ;
 *  - un reset de session l'invalide sans toucher aux données ;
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
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";

/** Déclarations de la collection `ingredients` (topic préfixé). */
function ingredientDeclarations() {
  return (
    peekSessionRealtime()
      ?.diagnostics()
      .filter((declaration) => declaration.topic.startsWith("ingredients/")) ??
    []
  );
}

function ingredientKeys(): string[] {
  return ingredientDeclarations().map((declaration) => declaration.key);
}

function ingredientsLive(): boolean {
  const keys = ingredientKeys();
  if (keys.length === 0) return false;
  return peekSessionRealtime()?.supervisor.liveFor(keys) ?? false;
}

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

  it("un reset de session retire la déclaration page-scoped, setupRealtime la ré-arme", async () => {
    // Ouvre la page recette : `initialize` pose `#realtimeWanted` puis arme.
    await recipeDataStore.initialize();
    expect(ingredientDeclarations().length).toBeGreaterThan(0);
    expect(ingredientsLive()).toBe(true);

    // Reset de session (logout) : la déclaration quitte le superviseur, sans
    // handle app-side à appeler.
    await resetSessionRealtime("logout");
    expect(ingredientDeclarations()).toEqual([]);
    expect(ingredientsLive()).toBe(false);

    // Le login suivant ré-arme : la déclaration redevient enregistrée.
    await recipeDataStore.setupRealtime();
    expect(ingredientDeclarations().length).toBeGreaterThan(0);
  });

  it("une initialisation en échec laisse le store non initialisé, sans erreur de page", async () => {
    const offline = rejectCollectionFetches(currentFakePb(), "ingredients");
    try {
      await expect(recipeDataStore.initialize()).rejects.toThrow(
        "réseau indisponible",
      );
      // L'état « non chargé » est porté par `isInitialized`, pas par `#error`
      // (ADR 0009 — canal par information).
      expect(recipeDataStore.isInitialized).toBe(false);
      expect(recipeDataStore.error).toBeNull();
    } finally {
      offline.restore();
    }

    await recipeDataStore.syncRevalidate();

    expect(recipeDataStore.error).toBeNull();
  });
});
