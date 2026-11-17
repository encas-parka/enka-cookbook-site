/**
 * @vitest-environment jsdom
 */

/** RecipeFilters — chip « Mes favoris » conditionnée à l'identité. */

import { vi } from "vitest";

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { favState } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return {
    globalState: {
      get isAuthenticated() {
        return favState.authenticated;
      },
    },
  };
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "@testing-library/user-event";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { favState } from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import RecipeFilters from "../RecipeFilters.svelte";

function props() {
  return bindableProps({
    filters: {
      categories: [],
      regimes: [],
      temperature: "",
      cuisson: "",
      saison: "",
      testedStatus: "all" as const,
      ingredients: [],
      typeR: "",
      scope: "all" as const,
      favorites: false,
    },
    disabled: false,
    availableCategories: [],
    availableRegimes: [],
    availableIngredients: [],
    onReset: () => {},
  });
}

const chip = (target: HTMLElement) =>
  target.querySelector<HTMLElement>('[data-value="favorites"]');

describe("RecipeFilters — favoris", () => {
  beforeEach(() => {
    favState.authenticated = true;
  });
  afterEach(() => cleanupSvelte());

  it("affiche la chip pour un compte, pas pour un visiteur", () => {
    expect(chip(mountSvelte(RecipeFilters, props()))).not.toBeNull();
    cleanupSvelte();
    favState.authenticated = false;
    expect(chip(mountSvelte(RecipeFilters, props()))).toBeNull();
  });

  it("bascule filters.favorites via la chip", async () => {
    const holder = props();
    const target = mountSvelte(RecipeFilters, holder);

    await userEvent.click(chip(target) as HTMLElement);

    expect(holder.filters.favorites).toBe(true);
  });
});
