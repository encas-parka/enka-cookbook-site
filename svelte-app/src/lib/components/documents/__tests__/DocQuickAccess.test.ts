/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";

const pMock = vi.hoisted(() => vi.fn((path: string) => path));
const teamdocsStoreMock = vi.hoisted(() => {
  const store = {
    isInitialized: true,
    count: 0,
    syncFailed: null as boolean | null,
    loading: false,
    retry: vi.fn(),
    documents: [] as Teamdocs[],
    getTeamDocuments: vi.fn(),
    initialize: vi.fn(() => Promise.resolve()),
  };
  store.getTeamDocuments.mockImplementation((teamId: string) =>
    store.documents.filter((doc) => doc.teamId === teamId),
  );
  return store;
});
const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn((id: string) =>
    id === "t12team00000001" ? { id, name: "Les Marmitons" } : undefined,
  ),
}));
const eventsStoreMock = vi.hoisted(() => ({
  getEventById: vi.fn((id: string) =>
    id === "t12event00000001" ? { id, name: "Cantine de printemps" } : null,
  ),
}));

vi.mock("$lib/router", () => ({ p: pMock }));
vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: teamdocsStoreMock,
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));
vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule(eventsStoreMock);
});

import DocQuickAccess from "../DocQuickAccess.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  makeTeamdocsRecord,
  TEST_EVENT_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";

function hrefs(target: HTMLElement): Array<string | null> {
  return Array.from(target.querySelectorAll("a")).map((a) =>
    a.getAttribute("href"),
  );
}

beforeEach(() => {
  pMock.mockClear();
  teamdocsStoreMock.isInitialized = true;
  teamdocsStoreMock.count = 0;
  teamdocsStoreMock.syncFailed = false;
  teamdocsStoreMock.loading = false;
  teamdocsStoreMock.retry.mockClear();
  teamdocsStoreMock.initialize.mockClear();
  teamdocsStoreMock.documents = [];
});

afterEach(() => cleanupSvelte());

describe("DocQuickAccess", () => {
  it("rend son titre en h3 sous le titre de la carte", () => {
    const target = mountSvelte(DocQuickAccess, {});

    const heading = target.querySelector("h3");
    expect(heading).not.toBeNull();
    expect(heading?.textContent?.trim()).toBeTruthy();
    expect(target.querySelector("h2")).toBeNull();
  });

  it("mode équipe : filtre, liens de liste/création et rangées", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "doc1",
        title: "Doc équipe 1",
        teamId: TEST_TEAM_ID,
        eventId: null,
        updated: "2026-01-02T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "doc2",
        title: "Doc autre équipe",
        teamId: "t12team00000002",
        eventId: null,
        updated: "2026-01-03T00:00:00.000Z",
      }),
    ];
    teamdocsStoreMock.count = 2;

    const target = mountSvelte(DocQuickAccess, { teamId: TEST_TEAM_ID });
    const links = hrefs(target);

    expect(target.textContent).toContain("Doc équipe 1");
    expect(target.textContent).not.toContain("Doc autre équipe");
    expect(target.textContent).not.toContain("Les Marmitons");
    expect(links).toContain(`/documents/${TEST_TEAM_ID}`);
    expect(links).toContain(`/createdocument/${TEST_TEAM_ID}/new`);
    expect(links).toContain(`/editdocument/${TEST_TEAM_ID}/doc1`);
  });

  it("mode global : tous les documents, contexte équipe/événement, sans CTA", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "docTeam",
        title: "Doc équipe",
        teamId: TEST_TEAM_ID,
        eventId: null,
        updated: "2026-01-02T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "docEvent",
        title: "Doc événement",
        teamId: null,
        eventId: TEST_EVENT_ID,
        updated: "2026-01-03T00:00:00.000Z",
      }),
    ];
    teamdocsStoreMock.count = 2;

    const target = mountSvelte(DocQuickAccess, {});
    const links = hrefs(target);

    expect(target.textContent).toContain("Toutes équipes");
    expect(target.textContent).toContain("Doc équipe");
    expect(target.textContent).toContain("Doc événement");
    expect(target.textContent).toContain("Les Marmitons");
    expect(target.textContent).toContain("Cantine de printemps");
    expect(links).toContain(`/editdocument/${TEST_TEAM_ID}/docTeam`);
    expect(links).toContain(`/event/${TEST_EVENT_ID}/document/docEvent`);
    expect(links).not.toContain(`/documents/${TEST_TEAM_ID}`);
    expect(links).not.toContain(`/createdocument/${TEST_TEAM_ID}/new`);
  });

  it("trie les documents par updated décroissant", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "old",
        title: "Ancien",
        teamId: TEST_TEAM_ID,
        updated: "2026-01-01T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "new",
        title: "Récent",
        teamId: TEST_TEAM_ID,
        updated: "2026-01-05T00:00:00.000Z",
      }),
    ];
    teamdocsStoreMock.count = 2;

    const target = mountSvelte(DocQuickAccess, { teamId: TEST_TEAM_ID });
    const text = target.textContent ?? "";

    expect(text.indexOf("Récent")).toBeLessThan(text.indexOf("Ancien"));
  });

  it("état vide global : message, ni lien de liste ni CTA", () => {
    teamdocsStoreMock.count = 0;

    const target = mountSvelte(DocQuickAccess, {});

    expect(target.textContent).toContain("Aucun document");
    expect(target.textContent).not.toContain("Voir tout");
    expect(target.textContent).not.toContain("Créer un document");
  });
});
