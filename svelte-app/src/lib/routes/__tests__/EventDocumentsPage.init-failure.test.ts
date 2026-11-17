/**
 * @vitest-environment jsdom
 */

/**
 * EventDocumentsPage — une page event dont la liste n'a jamais été chargée
 * n'affirme pas « aucun document » (docs/svelte-app-testing.md, ADR 0009 — canal par information).
 *
 * Contrat : liste vide + dernière passe en échec → relance inline ; liste
 * vide après une passe réussie → vrai état vide. Le bridge Dexie reste la
 * source d'affichage, même quand `isInitialized` est faux.
 *
 * Seam : vraie page + vrai teamdocsStore + vrai pb-sync + transport factice ;
 * seules la route et les stores de session sont doublés.
 */

vi.mock("$lib/router", () => ({
  route: { params: { id: "t13evdocs00000001" } },
  navigate: vi.fn(),
  p: (path: string) => path,
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: () => ({
      id: "t13evdocs00000001",
      name: "Événement test",
    }),
  });
});

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t13user0000000001",
    userName: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import type { FakePocketBase } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import EventDocumentsPage from "../EventDocumentsPage.svelte";

const EVENT_ID = "t13evdocs00000001";

/** Coupe les fetchs de `teamdocs` : chaque `getFullList` rejette. */
function rejectTeamdocsFetches(fakePb: FakePocketBase): { restore(): void } {
  const originalCollection = fakePb.collection;
  fakePb.collection = function (name: string) {
    const collection = originalCollection.call(fakePb, name);
    if (name === "teamdocs") {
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

describe("EventDocumentsPage — boot hors ligne sans cache", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await teamdocsStore.softReset();
    await clearDexie();
  });

  afterEach(async () => {
    cleanupSvelte();
    await teamdocsStore.softReset();
  });

  it("dit « non chargé », propose Réessayer, puis rend le document au retour du réseau", async () => {
    const offline = rejectTeamdocsFetches(currentFakePb());
    const target = mountSvelte(EventDocumentsPage);

    try {
      await waitForCondition(
        () =>
          target.textContent?.includes(
            "Impossible de charger les documents.",
          ) === true,
        "état non chargé rendu",
        200,
        flushSync,
      );
      expect(target.textContent).toContain("Réessayer");
      expect(target.textContent).not.toContain(
        "Aucun document pour cet événement",
      );
    } finally {
      offline.restore();
    }

    currentFakePb().seed("teamdocs", [
      makeTeamdocsRecord({
        id: "t13evdoc0000000001",
        eventId: EVENT_ID,
        teamId: null,
        title: "Doc d'événement hors ligne",
      }),
    ]);
    (getByText(target, "button", "Réessayer") as HTMLButtonElement).click();
    flushSync();

    await waitForCondition(
      () => target.textContent?.includes("Doc d'événement hors ligne") === true,
      "document rendu après la relance",
      200,
      flushSync,
    );
    expect(target.textContent).not.toContain(
      "Impossible de charger les documents.",
    );
  });
});
