/**
 * RecipeEditPage — payload d'un update de recette.
 *
 * Contrat (US 9/22/23, ticket 01 acc. #1) : les gardes serveur `:changed`
 * refusent un update qui réécrit `createdBy`, `permissionWrite` ou `eventIds`.
 * Un participant d'event lié et un collaborateur doivent donc renvoyer ces
 * trois champs **tels que chargés** ; les défauts d'identité et de partage ne
 * s'appliquent qu'à la création.
 */

const session = vi.hoisted(() => ({
  userId: "user-editor-0001",
  userName: "Aline",
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({ globalState: session }));

vi.mock("$lib/stores/RecipesStore.svelte", () => ({ recipesStore: {} }));

vi.mock("$lib/services/toast.service.svelte", () => ({
  toastService: {},
}));

import { describe, it, expect, vi } from "vitest";
import {
  buildRecipeUpdatePayload,
  createDefaultRecipe,
} from "../RecipeEditPage";

const EVENT_ID = "event000000001";
const AUTHOR_ID = "user-author-0001";

describe("buildRecipeUpdatePayload — identité et partage préservés", () => {
  it("participant d'un event lié : createdBy/permissionWrite/eventIds inchangés", () => {
    const recipe = {
      ...createDefaultRecipe(),
      title: "Tarte corrigée",
      createdBy: null,
      permissionWrite: null,
      eventIds: [EVENT_ID],
    };

    const payload = buildRecipeUpdatePayload(recipe, []);

    expect(payload.title).toBe("Tarte corrigée");
    expect(payload.createdBy).toBeNull();
    expect(payload.permissionWrite).toBeNull();
    expect(payload.eventIds).toEqual([EVENT_ID]);
  });

  it("collaborateur d'une recette avec auteur : champs de droits inchangés", () => {
    const recipe = {
      ...createDefaultRecipe(),
      title: "Tarte corrigée",
      createdBy: AUTHOR_ID,
      permissionWrite: [AUTHOR_ID, session.userId],
      eventIds: null,
    };

    const payload = buildRecipeUpdatePayload(recipe, []);

    expect(payload.createdBy).toBe(AUTHOR_ID);
    expect(payload.permissionWrite).toEqual([AUTHOR_ID, session.userId]);
    expect(payload.eventIds).toBeNull();
  });

  it("création : les défauts d'identité et de partage restent posés", () => {
    const recipe = createDefaultRecipe();

    expect(recipe.createdBy).toBe(session.userId);
    expect(recipe.permissionWrite).toEqual([session.userId]);
    expect(recipe.eventIds).toEqual([]);
  });
});
