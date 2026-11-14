/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";

const navigateMock = vi.hoisted(() => vi.fn());
const teamdocsStoreMock = vi.hoisted(() => {
  const store = {
    documents: [] as Teamdocs[],
    getEventDocumentsByTag: vi.fn(),
  };
  store.getEventDocumentsByTag.mockImplementation(
    (eventId: string, tag: string) =>
      store.documents.filter(
        (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
      ),
  );
  return store;
});

vi.mock("$lib/router", () => ({ navigate: navigateMock }));
vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: teamdocsStoreMock,
}));

import EventDocumentsBloc from "../EventDocumentsBloc.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import {
  makeTeamdocsRecord,
  TEST_EVENT_ID,
} from "$lib/stores/__tests__/harness/fixtures";

const OTHER_EVENT_ID = "t12event00000002";
const PROPS = {
  eventId: TEST_EVENT_ID,
  tag: "produit",
  tagLabel: "Produits",
  canEdit: true,
};

function docIds(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll<HTMLElement>("[data-doc-id]")).map(
    (el) => el.dataset.docId ?? "",
  );
}

beforeEach(() => {
  navigateMock.mockClear();
  teamdocsStoreMock.documents = [];
});

afterEach(() => cleanupSvelte());

describe("EventDocumentsBloc", () => {
  it("filtre par événement et tag", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "docProduit",
        title: "Doc produit",
        eventId: TEST_EVENT_ID,
        tags: ["produit"],
      }),
      makeTeamdocsRecord({
        id: "docAutreTag",
        title: "Doc recette",
        eventId: TEST_EVENT_ID,
        tags: ["recette"],
      }),
      makeTeamdocsRecord({
        id: "docAutreEvent",
        title: "Doc autre événement",
        eventId: OTHER_EVENT_ID,
        tags: ["produit"],
      }),
      makeTeamdocsRecord({
        id: "docSansTag",
        title: "Doc sans tag",
        eventId: TEST_EVENT_ID,
        tags: null,
      }),
    ];

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(docIds(target)).toEqual(["docProduit"]);
  });

  it("trie par updated décroissant", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "old",
        tags: ["produit"],
        updated: "2026-01-01T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "new",
        tags: ["produit"],
        updated: "2026-01-05T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "mid",
        tags: ["produit"],
        updated: "2026-01-03T00:00:00.000Z",
      }),
    ];

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(docIds(target)).toEqual(["new", "mid", "old"]);
  });

  it("plafonne à 5 documents et n'affiche le lien de liste qu'au-delà", () => {
    teamdocsStoreMock.documents = Array.from({ length: 5 }, (_, i) =>
      makeTeamdocsRecord({
        id: `doc${i}`,
        tags: ["produit"],
        updated: `2026-01-0${i + 1}T00:00:00.000Z`,
      }),
    );

    const capped = mountSvelte(EventDocumentsBloc, PROPS);

    expect(docIds(capped)).toHaveLength(5);
    expect(
      capped.querySelector('[data-action="see-all-documents"]'),
    ).toBeNull();

    teamdocsStoreMock.documents.push(
      makeTeamdocsRecord({
        id: "doc6",
        tags: ["produit"],
        updated: "2026-01-09T00:00:00.000Z",
      }),
    );
    const overflow = mountSvelte(EventDocumentsBloc, PROPS);

    expect(docIds(overflow)).toEqual(["doc6", "doc4", "doc3", "doc2", "doc1"]);
    expect(
      overflow
        .querySelector('[data-action="see-all-documents"]')
        ?.getAttribute("href"),
    ).toBe(`/event/${TEST_EVENT_ID}/documents`);
  });

  it("le bouton Nouveau ouvre la création avec le tag courant", () => {
    const target = mountSvelte(EventDocumentsBloc, PROPS);
    const button = target.querySelector<HTMLButtonElement>(
      'button[data-action="create-document"]',
    );
    if (!button) throw new Error("Bouton de création introuvable");

    button.click();

    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(
      `/event/${TEST_EVENT_ID}/document/create`,
      { search: { tag: "produit" } },
    );
  });

  it("canEdit=false : rien n'est rendu ; état vide : message affiché", () => {
    const hidden = mountSvelte(EventDocumentsBloc, {
      ...PROPS,
      canEdit: false,
    });
    expect(hidden.querySelector("*")).toBeNull();
    expect(hidden.textContent).toBe("");

    const empty = mountSvelte(EventDocumentsBloc, PROPS);
    expect(empty.textContent).toContain("Aucun document pour cette page");
    expect(empty.querySelector("[data-doc-id]")).toBeNull();
  });
});
