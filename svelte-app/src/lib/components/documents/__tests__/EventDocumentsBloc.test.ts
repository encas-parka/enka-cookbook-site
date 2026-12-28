/**
 * @vitest-environment happy-dom
 */
import { flushSync } from "svelte";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";
import { documentsSeen } from "$lib/documents/seen.svelte";
import { documentsAccess } from "$lib/documents/documents-access.svelte";

const globalStateMock = vi.hoisted(() => ({
  userId: "user-1" as string | null,
}));

const teamdocsStoreMock = vi.hoisted(() => {
  const store = {
    documents: [] as Teamdocs[],
    isInitialized: true,
    syncFailed: null as boolean | null,
    loading: false,
    retry: vi.fn(async () => {}),
    getEventDocumentsByTag: vi.fn(),
    getEventDocuments: vi.fn(),
  };
  store.getEventDocumentsByTag.mockImplementation(
    (eventId: string, tag: string) =>
      store.documents.filter(
        (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
      ),
  );
  store.getEventDocuments.mockImplementation((eventId: string) =>
    store.documents.filter((doc) => doc.eventId === eventId),
  );
  return store;
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: teamdocsStoreMock,
}));

import EventDocumentsBloc from "../EventDocumentsBloc.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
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
const UNREAD_TEXT = "Modifié depuis votre dernière visite";

function docIds(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll<HTMLElement>("[data-doc-id]")).map(
    (el) => el.dataset.docId ?? "",
  );
}

function linkTo(target: HTMLElement, href: string): HTMLAnchorElement | null {
  return target.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
}

beforeEach(() => {
  localStorage.clear();
  documentsSeen.reset();
  documentsAccess.reset();
  globalStateMock.userId = "user-1";
  teamdocsStoreMock.documents = [];
  teamdocsStoreMock.isInitialized = true;
  teamdocsStoreMock.syncFailed = null;
  teamdocsStoreMock.loading = false;
  teamdocsStoreMock.retry.mockClear();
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

  it("trie par updated décroissant sans plafond", () => {
    teamdocsStoreMock.documents = Array.from({ length: 7 }, (_, i) =>
      makeTeamdocsRecord({
        id: `doc${i}`,
        tags: ["produit"],
        updated: `2026-01-0${i + 1}T00:00:00.000Z`,
      }),
    );

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(docIds(target)).toEqual([
      "doc6",
      "doc5",
      "doc4",
      "doc3",
      "doc2",
      "doc1",
      "doc0",
    ]);
  });

  it("chaque chip est un lien réel vers le document", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"] }),
    ];

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(
      linkTo(target, `/event/${TEST_EVENT_ID}/document/docA`),
    ).not.toBeNull();
  });

  it("nomme la rangée avec tagLabel sans rendre de titre", () => {
    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(
      target.querySelector('[role="group"]')?.getAttribute("aria-label"),
    ).toBe("Documents Produits");
    expect(target.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
  });

  it("Nouveau ouvre la surface des documents en création", async () => {
    const target = mountSvelte(EventDocumentsBloc, PROPS);

    const create = target.querySelector<HTMLButtonElement>(
      '[data-action="create-document"]',
    );
    expect(create?.tagName).toBe("BUTTON");
    expect(create?.getAttribute("aria-label")).toBe(
      "Nouveau document Produits",
    );

    create?.click();
    await waitForTick(2);
    flushSync();

    expect(documentsAccess.isOpen).toBe(true);
    expect(documentsAccess.creating).toBe(true);
  });

  it("non-éditeur : les documents et Tout voir restent visibles, Nouveau est gaté", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "docA",
        tags: ["produit"],
        updated: "2026-01-02T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "docB",
        tags: ["recette"],
        updated: "2026-01-01T00:00:00.000Z",
      }),
    ];

    const target = mountSvelte(EventDocumentsBloc, {
      ...PROPS,
      canEdit: false,
    });

    expect(docIds(target)).toEqual(["docA"]);
    expect(target.querySelector('[data-action="create-document"]')).toBeNull();
    expect(linkTo(target, `/event/${TEST_EVENT_ID}/documents`)).not.toBeNull();
  });

  it("Tout voir porte le total de l'event et disparaît à zéro", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"] }),
      makeTeamdocsRecord({ id: "docB", tags: ["recette"] }),
      makeTeamdocsRecord({ id: "docC", eventId: OTHER_EVENT_ID }),
    ];

    const withDocs = mountSvelte(EventDocumentsBloc, PROPS);
    const seeAll = linkTo(withDocs, `/event/${TEST_EVENT_ID}/documents`);
    expect(seeAll?.getAttribute("aria-label")).toBe(
      "Voir les 2 documents de l'événement",
    );

    cleanupSvelte();
    teamdocsStoreMock.documents = [];

    const withoutDocs = mountSvelte(EventDocumentsBloc, PROPS);
    expect(linkTo(withoutDocs, `/event/${TEST_EVENT_ID}/documents`)).toBeNull();
  });

  it("jamais ouvert sur cet appareil : le point s'affiche puis s'efface au clic", () => {
    const updated = "2026-06-08T10:00:00.000Z";
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"], updated }),
    ];

    const target = mountSvelte(EventDocumentsBloc, PROPS);
    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(true);

    const chip = target.querySelector<HTMLAnchorElement>(
      '[data-doc-id="docA"]',
    );
    if (!chip) throw new Error("Chip introuvable");
    chip.click();
    flushSync();

    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(false);
    expect(localStorage.getItem("teamdocs:seen:user-1:docA")).toBe(
      String(Date.parse(updated)),
    );
  });

  it("référence à jour : aucun point", () => {
    const updated = "2026-06-08T10:00:00.000Z";
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"], updated }),
    ];
    localStorage.setItem(
      "teamdocs:seen:user-1:docA",
      String(Date.parse(updated)),
    );

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(false);
  });

  it("modification plus récente que la référence : le point s'affiche puis s'efface au clic", () => {
    const updated = "2026-06-08T10:00:00.000Z";
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"], updated }),
    ];
    localStorage.setItem(
      "teamdocs:seen:user-1:docA",
      String(Date.parse("2026-06-07T10:00:00.000Z")),
    );

    const target = mountSvelte(EventDocumentsBloc, PROPS);
    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(true);

    const chip = target.querySelector<HTMLAnchorElement>(
      '[data-doc-id="docA"]',
    );
    if (!chip) throw new Error("Chip introuvable");
    chip.click();
    flushSync();

    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(false);
    expect(localStorage.getItem("teamdocs:seen:user-1:docA")).toBe(
      String(Date.parse(updated)),
    );
  });

  it("sans utilisateur, aucun point n'est affiché", () => {
    globalStateMock.userId = null;
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({ id: "docA", tags: ["produit"] }),
    ];
    localStorage.setItem(
      "teamdocs:seen:user-1:docA",
      String(Date.parse("2026-01-01T00:00:00.000Z")),
    );

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(target.textContent?.includes(UNREAD_TEXT)).toBe(false);
  });

  it("état vide marqué quand le chargement est terminé", () => {
    teamdocsStoreMock.syncFailed = false;
    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(
      target.querySelector('[data-state="empty"]')?.textContent?.trim(),
    ).toBe("Aucun document lié");
  });

  it("affiche un spinner plutôt qu'un faux vide pendant le chargement", () => {
    teamdocsStoreMock.isInitialized = false;
    teamdocsStoreMock.syncFailed = null;

    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(target.querySelector('[data-state="empty"]')).toBeNull();
  });

  it("passe en échec sans document : RetryNotice propose de réessayer", () => {
    teamdocsStoreMock.syncFailed = true;
    const target = mountSvelte(EventDocumentsBloc, PROPS);

    expect(target.querySelector('[data-state="empty"]')).toBeNull();
    const retryButton = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("Réessayer"));
    if (!retryButton) throw new Error("Bouton Réessayer introuvable");
    retryButton.click();
    flushSync();
    expect(teamdocsStoreMock.retry).toHaveBeenCalledTimes(1);
  });

  it("non-éditeur sans document de page ni d'event : rien n'est rendu", () => {
    const target = mountSvelte(EventDocumentsBloc, {
      ...PROPS,
      canEdit: false,
    });

    expect(target.querySelector("*")).toBeNull();
  });

  it("clic sur un chip ouvre le tiroir sur ce doc sans naviguer", () => {
    teamdocsStoreMock.documents = [
      makeTeamdocsRecord({
        id: "docA",
        eventId: TEST_EVENT_ID,
        tags: ["produit"],
        updated: "2026-06-08T10:00:00.000Z",
      }),
    ];
    const target = mountSvelte(EventDocumentsBloc, PROPS);
    flushSync();
    const chip = target.querySelector<HTMLAnchorElement>(
      '[data-doc-id="docA"]',
    );
    if (!chip) throw new Error("Chip introuvable");

    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    chip.dispatchEvent(click);
    flushSync();

    expect(click.defaultPrevented).toBe(true);
    expect(documentsAccess.isOpen).toBe(true);
    expect(documentsAccess.selectedDocId).toBe("docA");
    expect(chip.getAttribute("href")).toBe(
      `/event/${TEST_EVENT_ID}/document/docA`,
    );
  });
});
