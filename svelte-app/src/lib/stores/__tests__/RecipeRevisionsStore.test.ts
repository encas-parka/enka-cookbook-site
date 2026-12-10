/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeRevisionsStore — cache TTL de l'historique (précédent ADR 0013).
 *
 * Contrat : une seule lecture service sur lecture répétée dans la fenêtre
 * TTL, invalidation explicite après une écriture, attribution résolue
 * (expand ou route de résolution), échec de lecture affichable sans perdre
 * le cache précédent.
 */

const service = vi.hoisted(() => ({ listRevisions: vi.fn() }));
vi.mock("$lib/services/pb-recipe-revisions", () => ({
  listRevisions: service.listRevisions,
}));

const users = vi.hoisted(() => ({ resolveUserNames: vi.fn() }));
vi.mock("$lib/services/pb-users", () => ({
  resolveUserNames: users.resolveUserNames,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  recipeRevisionsStore,
  REVISIONS_CACHE_TTL_MS,
} from "$lib/stores/RecipeRevisionsStore.svelte";
import type { RecipeRevision } from "$lib/services/pb-recipe-revisions";

const RECIPE_ID = "recipe000000001";

function revision(overrides: Partial<RecipeRevision> = {}): RecipeRevision {
  return {
    id: "revision0000001",
    recipeId: RECIPE_ID,
    userId: "user00000000001",
    expandedUserName: null,
    snapshot: { title: "Tarte" },
    created: "2026-06-08 10:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  recipeRevisionsStore.softReset();
  service.listRevisions.mockReset();
  users.resolveUserNames.mockReset();
  users.resolveUserNames.mockResolvedValue(new Map());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("RecipeRevisionsStore", () => {
  it("une seule lecture service sur lecture répétée dans le TTL", async () => {
    service.listRevisions.mockResolvedValue([revision()]);

    await recipeRevisionsStore.load(RECIPE_ID);
    await recipeRevisionsStore.load(RECIPE_ID);

    expect(service.listRevisions).toHaveBeenCalledTimes(1);
    expect(recipeRevisionsStore.hasLoaded(RECIPE_ID)).toBe(true);
    expect(recipeRevisionsStore.revisions(RECIPE_ID)).toHaveLength(1);
  });

  it("relit après expiration du TTL", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    service.listRevisions.mockResolvedValue([revision()]);

    await recipeRevisionsStore.load(RECIPE_ID);
    now.mockReturnValue(1_000_000 + REVISIONS_CACHE_TTL_MS + 1);
    await recipeRevisionsStore.load(RECIPE_ID);

    expect(service.listRevisions).toHaveBeenCalledTimes(2);
  });

  it("invalidate force la prochaine lecture", async () => {
    service.listRevisions.mockResolvedValue([revision()]);

    await recipeRevisionsStore.load(RECIPE_ID);
    recipeRevisionsStore.invalidate(RECIPE_ID);
    await recipeRevisionsStore.load(RECIPE_ID);

    expect(service.listRevisions).toHaveBeenCalledTimes(2);
  });

  it("résout les noms manquants et préfère l'expand", async () => {
    users.resolveUserNames.mockResolvedValue(
      new Map([["user00000000002", "Benoît"]]),
    );
    service.listRevisions.mockResolvedValue([
      revision({
        id: "revision0000001",
        userId: "user00000000001",
        expandedUserName: "Aline",
      }),
      revision({ id: "revision0000002", userId: "user00000000002" }),
      revision({ id: "revision0000003", userId: null }),
    ]);

    await recipeRevisionsStore.load(RECIPE_ID);

    expect(users.resolveUserNames).toHaveBeenCalledWith(["user00000000002"]);
    expect(
      recipeRevisionsStore.revisions(RECIPE_ID).map((r) => r.authorName),
    ).toEqual(["Aline", "Benoît", null]);
  });

  it("échec de lecture : erreur affichable, cache précédent conservé", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    service.listRevisions.mockResolvedValueOnce([revision()]);
    await recipeRevisionsStore.load(RECIPE_ID);

    service.listRevisions.mockRejectedValueOnce(new Error("réseau"));
    await recipeRevisionsStore.load(RECIPE_ID, { force: true });

    expect(recipeRevisionsStore.readError).not.toBeNull();
    expect(recipeRevisionsStore.revisions(RECIPE_ID)).toHaveLength(1);

    service.listRevisions.mockResolvedValueOnce([revision()]);
    await recipeRevisionsStore.load(RECIPE_ID, { force: true });

    expect(recipeRevisionsStore.readError).toBeNull();
    expect(consoleError).toHaveBeenCalled();
  });
});
