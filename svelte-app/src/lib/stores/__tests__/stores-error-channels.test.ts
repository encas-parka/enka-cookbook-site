/**
 * @vitest-environment jsdom
 */

/**
 * Stores de session — l'erreur n'est pas un état de page (ADR 0009 — canal par information).
 *
 * Contrat éprouvé ici : une erreur collante d'initialisation disparaît sans
 * rechargement dès qu'une passe réussit, et un échec de revalidation ne
 * réécrit pas `#error` (le canal transport est la StatusBar / la bannière).
 */

vi.mock("$lib/services/pb-users", () => ({
  lookupUsersByEmails: vi.fn(),
}));

vi.mock("$lib/services/pb-invitations", () => ({
  getOrCreateShareLink: vi.fn(async () => ({ id: "sharelinkmock0001" })),
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { toastStub } from "$lib/test/toast-stub";
import { currentFakePb } from "./harness/stub-pb";
import type { FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";

/** Coupe les fetchs d'une collection : chaque `getFullList` rejette. */
function rejectCollectionFetches(
  fakePb: FakePocketBase,
  collectionName: string,
): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === collectionName) {
      collection.getFullList = () =>
        Promise.reject(new TypeError("réseau indisponible"));
    }
    return collection;
  } as typeof fakePb.collection;
  return {
    restore: () => {
      fakePb.collection = originalCollection;
    },
  };
}

describe("Stores de session — erreur effacée par une passe réussie", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    toastStub.reset();
  });

  it("EventsStore : l'erreur d'init disparaît à la revalidation suivante", async () => {
    const offline = rejectCollectionFetches(currentFakePb(), "events");
    try {
      await expect(eventsStore.initialize()).rejects.toThrow(
        "réseau indisponible",
      );
      expect(eventsStore.error).toBeTruthy();
      expect(eventsStore.syncFailed).toBe(true);
    } finally {
      offline.restore();
    }

    await eventsStore.syncRevalidate();

    expect(eventsStore.error).toBeNull();
    expect(eventsStore.syncFailed).toBe(false);
  });

  it("RecipesStore : l'erreur d'init disparaît à la revalidation suivante", async () => {
    const offline = rejectCollectionFetches(currentFakePb(), "recipes");
    try {
      await expect(recipesStore.initialize()).rejects.toThrow(
        "réseau indisponible",
      );
      expect(recipesStore.error).toBeTruthy();
      expect(recipesStore.syncFailed).toBe(true);
    } finally {
      offline.restore();
    }

    await recipesStore.syncRevalidate();

    expect(recipesStore.error).toBeNull();
    expect(recipesStore.syncFailed).toBe(false);
  });

  it("aucun toast pour un échec de synchronisation", async () => {
    const offline = rejectCollectionFetches(currentFakePb(), "events");
    try {
      await expect(eventsStore.syncRevalidate()).rejects.toThrow(
        "réseau indisponible",
      );
    } finally {
      offline.restore();
    }

    expect(toastStub.error).not.toHaveBeenCalled();
    expect(toastStub.warning).not.toHaveBeenCalled();
  });
});
