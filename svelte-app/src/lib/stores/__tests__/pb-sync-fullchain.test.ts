/**
 * @vitest-environment happy-dom
 */

/**
 * Boucle de diagnostic P1-recipes/datastores (handoff click-through 26-10-07,
 * itération 2 — après les logs "456 synced → 0 en store").
 *
 * Reproduit la chaîne COMPLETE en conditions harnais (faux PB + vrai Dexie +
 * vrai liveQuery + vrai $derived Svelte 5) :
 *   seed serveur PB → initialFetch (transaction Dexie) → bridgeToMap(liveQuery)
 *   → SvelteMap → $derived (#recipesIndex / #ingredientsMap)
 *
 * Le log utilisateur montre : « 456 records synced » puis « 0 recettes »,
 * « 845 records synced » puis « 0 ingrédients », alors que categories (60 → 19
 * filtrés) fonctionne avec le MÊME bridge. Si cette boucle est verte, la cause
 * est spécifique au navigateur réel (IndexedDB réel), pas au code pb-sync.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForCondition } from "./harness/wait-for-condition";
import { deferNextUpdate } from "./harness/defer-update";
import {
  bridgeToMap,
  createSyncCollection,
  db,
  pb,
} from "$lib/db-sync/pb-sync";
import type { Recettes } from "$lib/types/pb";
import type { IngredientsRecord } from "$lib/types/pb-generated";

const RECIPE_COUNT = 456;
const INGREDIENT_COUNT = 845;

/** Recette PB fidèle au shape post re-import T17 (json natif). */
function makeRecipeRecord(i: number): Recettes {
  return {
    id: `recipe${String(i).padStart(11, "0")}`,
    created: pbDate(new Date("2026-06-08T10:00:00.000Z")),
    updated: pbDate(new Date("2026-10-06T23:04:00.000Z")),
    title: `Recette ${i}`,
    plate: 4,
    preparation: null,
    draft: false,
    typeR: "plat",
    categories: ["Plats"],
    regime: null,
    publishedAt: null,
    status: "public",
    auteur: "",
    check: false,
    cuisson: false,
    description: "",
    ingredients: [{ allergens: [], name: "Ail", ref: "xo0ibs" }],
    astuces: null,
    materiel: null,
    prepAlt: null,
    quantite_desc: "",
    region: "",
    saison: null,
    serveHot: false,
    preparation24h: "",
    versionLabel: "",
    lockedBy: "",
    permissionWrite: [],
    rootRecipeId: "",
    createdBy: "user1",
    teams: null,
  } as unknown as Recettes;
}

/** Ingrédient PB fidèle au shape DB réel (type catégoriel : legumes, sec…). */
function makeIngredientRecord(i: number): IngredientsRecord {
  return {
    id: `ingred${String(i).padStart(12, "0")}`,
    created: pbDate(new Date("2026-06-08T10:00:00.000Z")),
    updated: pbDate(new Date("2026-10-06T23:04:00.000Z")),
    ref: `ref${String(i).padStart(7, "0")}`,
    name: `Ingrédient ${i}`,
    type: "legumes",
    allergens: [],
    pF: false,
    pS: false,
    saisons: null,
  } as unknown as IngredientsRecord;
}

describe("Chaîne complète sync → bridge → store (volumes réels)", () => {
  beforeEach(async () => {
    const fakePb = currentFakePb();
    fakePb.reset();
    await clearDexie();

    fakePb.seed(
      "recipes",
      Array.from({ length: RECIPE_COUNT }, (_, i) => makeRecipeRecord(i)),
    );
    fakePb.seed(
      "ingredients",
      Array.from({ length: INGREDIENT_COUNT }, (_, i) =>
        makeIngredientRecord(i),
      ),
    );
  });

  it("recipes : initialFetch → bridge liveQuery voit 456 records", async () => {
    const recipesCollection = createSyncCollection<Recettes>(
      pb,
      db.recipes,
      "recipes",
    );
    const bridge = bridgeToMap<Recettes>(() => db.recipes.toArray());

    await recipesCollection.initialFetch();
    await waitForCondition(
      () => bridge.map.size === RECIPE_COUNT,
      "le pont charge les recettes",
    );

    const localCount = await db.recipes.count();
    expect(localCount).toBe(RECIPE_COUNT);
    expect(bridge.map.size).toBe(RECIPE_COUNT);
    bridge.subscription.unsubscribe();
  });

  it("ingredients : initialFetch → bridge liveQuery voit 845 records", async () => {
    const ingredientsCollection = createSyncCollection<IngredientsRecord>(
      pb,
      db.ingredients,
      "ingredients",
    );
    const bridge = bridgeToMap<IngredientsRecord>(() =>
      db.ingredients.toArray(),
    );

    await ingredientsCollection.initialFetch();
    await waitForCondition(
      () => bridge.map.size === INGREDIENT_COUNT,
      "le pont charge les ingrédients",
    );

    const localCount = await db.ingredients.count();
    expect(localCount).toBe(INGREDIENT_COUNT);
    expect(bridge.map.size).toBe(INGREDIENT_COUNT);
    bridge.subscription.unsubscribe();
  });

  it("update optimiste : le pont voit le changement sans bump d'updated, puis le rollback", async () => {
    const recipesCollection = createSyncCollection<Recettes>(
      pb,
      db.recipes,
      "recipes",
    );
    const bridge = bridgeToMap<Recettes>(() => db.recipes.toArray());
    const held = deferNextUpdate(currentFakePb(), "recipes");
    try {
      await recipesCollection.initialFetch();
      await waitForCondition(
        () => bridge.map.size === RECIPE_COUNT,
        "le pont charge les recettes",
      );

      const id = makeRecipeRecord(0).id;
      const before = bridge.map.get(id)!;
      const beforeTitle = before.title;

      const pending = recipesCollection.update(id, {
        title: "Recette optimiste",
      });
      const rejection = expect(pending).rejects.toMatchObject({ status: 403 });

      await waitForCondition(
        () => bridge.map.get(id)?.title === "Recette optimiste",
        "le pont voit l'écriture optimiste",
      );
      await waitForCondition(
        () => held.payload !== undefined,
        "la requête update atteint le transport",
      );

      const optimistic = bridge.map.get(id)!;
      expect(optimistic.updated).toBe(before.updated);
      expect(optimistic._rev).toBe(1);
      expect(held.payload).not.toHaveProperty("_rev");

      held.reject(Object.assign(new Error("forbidden"), { status: 403 }));
      await rejection;

      await waitForCondition(
        () => bridge.map.get(id)?.title === beforeTitle,
        "le pont voit le rollback",
      );
      const restored = bridge.map.get(id)!;
      expect(restored._rev).toBeUndefined();
      expect(restored.updated).toBe(before.updated);
    } finally {
      held.restore();
      bridge.subscription.unsubscribe();
    }
  });
});
