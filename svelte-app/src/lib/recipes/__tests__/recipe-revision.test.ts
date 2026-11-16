/**
 * @vitest-environment jsdom
 */

/**
 * Restauration d'une révision — payload contenu seul.
 *
 * Contrat d'acceptation du ticket 05 : un revert ne restaure jamais les
 * droits ni les événements liés. Le test observe le payload réellement poussé
 * à PocketBase (spy transport), pas l'implémentation du helper.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user00000000001",
    userName: "Test",
    userTeams: [],
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import {
  makeRecipeRecord,
  TEST_RECIPE_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { db } from "$lib/db-sync/pb-sync";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import {
  revertRecipeToRevision,
  toRevertPayload,
} from "$lib/recipes/recipe-revision";

const SNAPSHOT = {
  title: "Tarte d'hier",
  plate: 8,
  preparation: "Ancienne préparation",
  ingredients: [],
  draft: true,
  createdBy: "ancien-auteur",
  permissionWrite: ["ancien-collaborateur"],
  eventIds: ["ancien-event"],
  id: "un-autre-id",
  created: "2020-01-01 00:00:00.000Z",
  updated: "2020-01-01 00:00:00.000Z",
  lockedBy: "ancien-verrou",
};

function trackRecipeUpdates(): Array<Record<string, unknown>> {
  const fake = currentFakePb();
  const original = fake.collection.bind(fake);
  const calls: Array<Record<string, unknown>> = [];

  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const api = original(name);
    if (name !== "recipes") return api;
    return {
      ...api,
      update: (id: string, data: Record<string, unknown>) => {
        calls.push(data);
        return api.update(id, data);
      },
    };
  }) as typeof fake.collection);

  return calls;
}

beforeEach(async () => {
  currentFakePb().reset();
  await resetSessionRealtime("logout");
  await clearDexie();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("toRevertPayload", () => {
  it("retire identité, partage, champs système et verrou legacy", () => {
    const payload = toRevertPayload(SNAPSHOT);

    expect(payload).toMatchObject({
      title: "Tarte d'hier",
      plate: 8,
      preparation: "Ancienne préparation",
      draft: true,
    });
    for (const field of [
      "createdBy",
      "permissionWrite",
      "eventIds",
      "id",
      "created",
      "updated",
      "lockedBy",
    ]) {
      expect(payload).not.toHaveProperty(field);
    }
  });

  it("tolère un snapshot vide", () => {
    expect(toRevertPayload(null)).toEqual({});
  });
});

describe("revertRecipeToRevision", () => {
  it("ne pousse que du contenu vers PocketBase et renvoie la recette à jour", async () => {
    const record = makeRecipeRecord({
      id: TEST_RECIPE_ID,
      title: "Tarte du jour",
      createdBy: "auteur-actuel",
      permissionWrite: ["collaborateur-actuel"],
      eventIds: ["event-actuel"],
    });
    currentFakePb().seed("recipes", [record]);
    await db.recipes.put(record);

    const updates = trackRecipeUpdates();

    const updated = await revertRecipeToRevision(TEST_RECIPE_ID, {
      snapshot: SNAPSHOT,
    });

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      title: "Tarte d'hier",
      plate: 8,
      preparation: "Ancienne préparation",
      draft: true,
    });
    expect(updates[0]).not.toHaveProperty("createdBy");
    expect(updates[0]).not.toHaveProperty("permissionWrite");
    expect(updates[0]).not.toHaveProperty("eventIds");

    expect(updated.title).toBe("Tarte d'hier");
    // Les droits restent ceux du record courant, pas ceux du snapshot.
    expect(updated.createdBy).toBe("auteur-actuel");
    expect(updated.permissionWrite).toEqual(["collaborateur-actuel"]);
    expect(updated.eventIds).toEqual(["event-actuel"]);
  });
});
