/**
 * RecipeEditPage — payload d'un update de recette et dirty du partage.
 *
 * Contrat : `createdBy`, `permissionWrite` et `eventIds` partent de l'état du
 * formulaire. L'auteur y persiste ses changements de partage ; un collaborateur
 * ou un participant d'event lié les renvoie tels que chargés (les gardes
 * serveur `:changed` refusent toute réécriture par un non-auteur). `eventIds`
 * fait partie du snapshot : une modification d'event seule rend la page dirty.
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
  createRecipeSnapshot,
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

  it("auteur : les changements de partage du brouillon partent dans l'update", () => {
    const recipe = {
      ...createDefaultRecipe(),
      permissionWrite: [session.userId, "collab00000001"],
      eventIds: [EVENT_ID],
    };

    const payload = buildRecipeUpdatePayload(recipe, []);

    expect(payload.permissionWrite).toEqual([session.userId, "collab00000001"]);
    expect(payload.eventIds).toEqual([EVENT_ID]);
  });

  it("création : les défauts d'identité et de partage restent posés", () => {
    const recipe = createDefaultRecipe();

    expect(recipe.createdBy).toBe(session.userId);
    expect(recipe.permissionWrite).toEqual([session.userId]);
    expect(recipe.eventIds).toEqual([]);
  });
});

describe("RecipeEditPage — matériel", () => {
  it("le matériel sauvegardé reste {ref,name}[] et entre dans le dirty", () => {
    const before = createDefaultRecipe();
    const after = {
      ...before,
      materiel: [{ ref: "gamelle", name: "Marmite" }],
    };

    expect(buildRecipeUpdatePayload(after, []).materiel).toEqual([
      { ref: "gamelle", name: "Marmite" },
    ]);
    expect(createRecipeSnapshot(after)).not.toBe(createRecipeSnapshot(before));
  });
});

describe("createRecipeSnapshot — le partage entre dans le dirty", () => {
  it("une modification d'event seule rend le formulaire dirty", () => {
    const before = createDefaultRecipe();
    const after = { ...before, eventIds: [EVENT_ID] };

    expect(createRecipeSnapshot(after)).not.toBe(createRecipeSnapshot(before));
  });

  it("une modification de collaborateur seule rend le formulaire dirty", () => {
    const before = createDefaultRecipe();
    const after = {
      ...before,
      permissionWrite: [session.userId, "collab00000001"],
    };

    expect(createRecipeSnapshot(after)).not.toBe(createRecipeSnapshot(before));
  });
});
