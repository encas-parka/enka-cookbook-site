/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-recipe-revisions` — contrat de la lecture d'historique.
 *
 * Le service est hors sync : il lit `recipe_revisions` à la demande, filtre
 * la recette, trie du plus récent au plus ancien et normalise l'attribution
 * (userId optionnel, expand best-effort). Aucune table Dexie n'est touchée.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import {
  TEST_RECIPE2_ID,
  TEST_RECIPE_ID,
  TEST_USER_ID,
  T0,
  T1,
} from "../../stores/__tests__/harness/fixtures";
import { db } from "$lib/db-sync/pb-sync";
import { listRevisions } from "$lib/services/pb-recipe-revisions";

function seed(overrides: Record<string, unknown> = {}, id = "revision0000001") {
  currentFakePb().seed("recipe_revisions", [
    {
      id,
      recipeId: TEST_RECIPE_ID,
      userId: TEST_USER_ID,
      snapshot: { title: "Tarte", plate: 6 },
      created: pbDate(T0),
      ...overrides,
    },
  ]);
}

beforeEach(() => {
  currentFakePb().reset();
  vi.restoreAllMocks();
});

describe("pb-recipe-revisions — lecture", () => {
  it("filtre la recette et trie du plus récent au plus ancien", async () => {
    currentFakePb().seed("recipe_revisions", [
      {
        id: "revision0000001",
        recipeId: TEST_RECIPE_ID,
        userId: TEST_USER_ID,
        snapshot: { title: "Ancienne" },
        created: pbDate(T0),
      },
      {
        id: "revision0000002",
        recipeId: TEST_RECIPE_ID,
        userId: TEST_USER_ID,
        snapshot: { title: "Récente" },
        created: pbDate(T1),
      },
      {
        id: "revision0000003",
        recipeId: TEST_RECIPE2_ID,
        userId: TEST_USER_ID,
        snapshot: { title: "Autre recette" },
        created: pbDate(T1),
      },
    ]);

    const revisions = await listRevisions(TEST_RECIPE_ID);

    expect(revisions.map((revision) => revision.id)).toEqual([
      "revision0000002",
      "revision0000001",
    ]);
    expect(revisions[0]!.snapshot).toEqual({ title: "Récente" });
  });

  it("expose l'attribution : expand quand il est fourni, userId nullable", async () => {
    currentFakePb().seed("recipe_revisions", [
      {
        id: "revision0000001",
        recipeId: TEST_RECIPE_ID,
        userId: TEST_USER_ID,
        snapshot: { title: "Tarte" },
        created: pbDate(T1),
        expand: { userId: { id: TEST_USER_ID, name: "Aline" } },
      },
      {
        id: "revision0000002",
        recipeId: TEST_RECIPE_ID,
        userId: null,
        snapshot: { title: "Tarte" },
        created: pbDate(T0),
      },
    ]);

    const [recent, older] = await listRevisions(TEST_RECIPE_ID);

    expect(recent).toMatchObject({
      userId: TEST_USER_ID,
      expandedUserName: "Aline",
    });
    expect(older).toMatchObject({ userId: null, expandedUserName: null });
  });

  it("tolère un snapshot sérialisé en chaîne", async () => {
    seed({ snapshot: JSON.stringify({ title: "Tarte", plate: 6 }) });

    const [revision] = await listRevisions(TEST_RECIPE_ID);

    expect(revision!.snapshot).toEqual({ title: "Tarte", plate: 6 });
  });

  it("ne crée aucune table Dexie", async () => {
    const tablesBefore = db.tables.map((table) => table.name).sort();
    seed();

    await listRevisions(TEST_RECIPE_ID);

    expect(db.tables.map((table) => table.name).sort()).toEqual(tablesBefore);
    expect("recipeRevisions" in db).toBe(false);
  });
});
