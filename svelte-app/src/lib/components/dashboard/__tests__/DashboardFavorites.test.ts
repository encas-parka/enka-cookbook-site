/**
 * @vitest-environment happy-dom
 */

/** Dashboard — 3e colonne « Vos favoris » et absence pour un visiteur. */

import { vi } from "vitest";

vi.mock("$lib/router", () => ({ p: (p: string) => p, navigate: vi.fn() }));
vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { favState } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return {
    globalState: {
      get isAuthenticated() {
        return favState.authenticated;
      },
      get userId() {
        return "u1";
      },
    },
  };
});
vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    count: 3,
    syncFailed: false,
    recipesIndex: [
      {
        id: "r1",
        title: "Premier favori",
        typeR: "plat",
        updated: "2026-11-01",
      },
      {
        id: "r2",
        title: "Autre recette",
        typeR: "plat",
        updated: "2026-11-02",
      },
      {
        id: "r3",
        title: "Dernier favori",
        typeR: "dessert",
        updated: "2026-11-03",
      },
    ],
  },
}));
vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { count: 0, syncFailed: false, retry: vi.fn() },
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: { teamNames: vi.fn(() => []) },
}));
async function stubSection() {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/DashboardSectionStub.svelte");
  return { default: Stub };
}
vi.mock("$lib/components/dashboard/ExternalEventsCard.svelte", stubSection);
vi.mock("$lib/components/dashboard/LatestRecipesCard.svelte", stubSection);
vi.mock("$lib/components/documents/DocQuickAccess.svelte", stubSection);

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  favState,
  ensureFreshMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import LatestFavoritesCard from "../LatestFavoritesCard.svelte";
import DashboardActivityCard from "../DashboardActivityCard.svelte";

describe("Dashboard — favoris", () => {
  beforeEach(() => {
    favState.authenticated = true;
    favState.favoriteIds = ["r1", "r3"];
    ensureFreshMock.mockClear();
  });
  afterEach(() => cleanupSvelte());

  it("liste les derniers favoris (fin du tableau) et appelle ensureFresh", () => {
    const target = mountSvelte(LatestFavoritesCard);
    const titles = [...target.querySelectorAll("span.truncate")].map((el) =>
      el.textContent?.trim(),
    );

    expect(titles).toEqual(["Dernier favori", "Premier favori"]);
    expect(ensureFreshMock).toHaveBeenCalledTimes(1);
  });

  it("masque la section et la 3e colonne pour un visiteur", () => {
    favState.authenticated = false;
    const target = mountSvelte(DashboardActivityCard);
    expect(target.querySelector('[data-section="favorites"]')).toBeNull();
    expect(target.querySelector(".md\\:grid-cols-2")).not.toBeNull();
    expect(target.querySelector(".md\\:grid-cols-3")).toBeNull();
  });

  it("affiche la 3e colonne pour un compte", () => {
    const target = mountSvelte(DashboardActivityCard);
    expect(target.querySelector('[data-section="favorites"]')).not.toBeNull();
    expect(target.querySelector(".md\\:grid-cols-3")).not.toBeNull();
  });
});
