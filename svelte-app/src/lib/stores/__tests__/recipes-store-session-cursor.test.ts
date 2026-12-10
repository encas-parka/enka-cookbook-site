/**
 * @vitest-environment happy-dom
 */

/**
 * RecipesStore — suppressions publiques rattrapées par le curseur de session.
 *
 * Le canal `deletions` est auth-scoped : un visiteur ne reçoit jamais le
 * delete d'une recette en temps réel. Le rattrapage est le full de session
 * (`sessionCursor`) + la réconciliation par diff : une recette supprimée
 * pendant l'absence (ou pendant une longue session, via le TTL 24 h)
 * disparaît du cache.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: false,
    userId: null,
    userName: null,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { makeRecipeRecord } from "./harness/fixtures";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const T_CACHE = pbDate(new Date("2026-06-08T11:30:00.000Z"));
const KEPT_RECIPE_ID = "t12recipe000001";
const DELETED_RECIPE_ID = "t12recipe000002";

describe("RecipesStore — suppression publique rattrapée au boot visiteur", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    await waitForTick(1);
  });

  it("une recette supprimée serveur disparaît au démarrage suivant (full de session)", async () => {
    const fakePb = currentFakePb();
    fakePb.seed("recipes", [
      makeRecipeRecord({ id: KEPT_RECIPE_ID, updated: T_CACHE }),
      makeRecipeRecord({ id: DELETED_RECIPE_ID, updated: T_CACHE }),
    ]);

    // Boot visiteur : full de session, les deux recettes entrent en cache.
    await recipesStore.syncInitial();
    expect(await db.recipes.get(KEPT_RECIPE_ID)).toBeTruthy();
    expect(await db.recipes.get(DELETED_RECIPE_ID)).toBeTruthy();
    expect((await db.syncMeta.get("recipes"))?.lastSync).toBe(T_CACHE);

    // Hard delete côté serveur : le visiteur ne lit pas le canal `deletions`.
    fakePb.seed("recipes", [
      makeRecipeRecord({ id: KEPT_RECIPE_ID, updated: T_CACHE }),
    ]);

    // Delta intra-session : la suppression est invisible (aucun `updated`).
    await recipesStore.syncRevalidate();
    expect(await db.recipes.get(DELETED_RECIPE_ID)).toBeTruthy();

    // Démarrage suivant : full de session + réconciliation → la recette
    // supprimée est purgée, le reste du catalogue est intact.
    await recipesStore.syncInitial();
    expect(await db.recipes.get(DELETED_RECIPE_ID)).toBeUndefined();
    expect(await db.recipes.get(KEPT_RECIPE_ID)).toBeTruthy();
  });
});
