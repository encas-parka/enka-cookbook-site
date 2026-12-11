/**
 * @vitest-environment happy-dom
 */

/** Dashboard — sections « Vos réservations » et « Vos favoris », absentes pour un visiteur. */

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
vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: {
    loans: [],
    syncFailed: false,
    loading: false,
    retry: vi.fn(),
  },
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

  it("masque les sections réservations et favoris pour un visiteur", () => {
    favState.authenticated = false;
    const target = mountSvelte(DashboardActivityCard, {
      currentEvents: [],
      userTeamIds: ["t1"],
      loading: false,
    });
    expect(target.querySelector('[data-section="favorites"]')).toBeNull();
    expect(target.querySelector('[data-section="loans"]')).toBeNull();
  });

  it("affiche les sections réservations et favoris pour un compte", () => {
    const target = mountSvelte(DashboardActivityCard, {
      currentEvents: [],
      userTeamIds: ["t1"],
      loading: false,
    });
    expect(target.querySelector('[data-section="favorites"]')).not.toBeNull();
    expect(target.querySelector('[data-section="loans"]')).not.toBeNull();
  });
});
