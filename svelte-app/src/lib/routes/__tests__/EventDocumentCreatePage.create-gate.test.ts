/**
 * @vitest-environment happy-dom
 */

/**
 * EventDocumentCreatePage — la gate d'édition RSVP ferme la création de
 * document d'événement (ADR 0002, docs/svelte-app-testing.md).
 *
 * Contrat : sans `canUserEditEvent`, l'URL directe `/document/create`
 * rend au dossier des documents et aucune création ne part ; un éditeur
 * légitime crée normalement.
 *
 * Seam : vraie page + vrai teamdocsStore + vrai pb-sync + transport
 * factice ; route, stores de session et éditeur markdown doublés.
 */

vi.mock("$lib/router", () => ({
  route: { params: { id: "t13evdocs00000001" } },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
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

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t13user0000000001",
    userName: "test-user",
    isAuthenticated: true,
    isMobile: true,
  },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from "vitest";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { navigate } from "$lib/router";
import { toastStub } from "$lib/test/toast-stub";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import {
  TEAMDOC_CONTENT_MAX_LENGTH,
  formatTeamdocCount,
} from "$lib/utils/teamdocs";
import EventDocumentCreatePage from "../EventDocumentCreatePage.svelte";

const EVENT_ID = "t13evdocs00000001";
const DOCS_URL = `/event/${EVENT_ID}/documents`;

function setCanEditEvent(allowed: boolean): void {
  (eventsStore.canUserEditEvent as Mock).mockReturnValue(allowed);
}

/** Collage dans TipTap : le canal réel qui pousse le markdown vers la page. */
function pastePlainText(editable: HTMLElement, text: string): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
  });
  editable.dispatchEvent(event);
  flushSync();
}

describe("EventDocumentCreatePage — gate d'édition RSVP", () => {
  beforeEach(() => {
    toastStub.reset();
    setCanEditEvent(false);
    currentFakePb().reset();
  });

  beforeEach(async () => {
    await teamdocsStore.softReset();
    await clearDexie();
  });

  afterEach(async () => {
    cleanupSvelte();
    await teamdocsStore.softReset();
  });

  it("un invité par URL directe est renvoyé au dossier, sans création", async () => {
    const createSpy = vi.spyOn(teamdocsStore, "createEventDocument");
    const target = mountSvelte(EventDocumentCreatePage);

    await waitForCondition(
      () => vi.mocked(navigate).mock.calls.some((call) => call[0] === DOCS_URL),
      "redirect vers le dossier des documents",
      2000,
      flushSync,
    );

    expect(createSpy).not.toHaveBeenCalled();
  });

  it("un éditeur légitime crée un document", async () => {
    setCanEditEvent(true);
    const createSpy = vi
      .spyOn(teamdocsStore, "createEventDocument")
      .mockResolvedValue({ id: "t13newdoc00000001" } as unknown as Awaited<
        ReturnType<typeof teamdocsStore.createEventDocument>
      >);
    const target = mountSvelte(EventDocumentCreatePage);

    await waitForCondition(
      () =>
        target.querySelector('input[placeholder="Titre du document"]') !== null,
      "formulaire rendu",
      2000,
      flushSync,
    );
    expect(
      vi.mocked(navigate).mock.calls.some((call) => call[0] === DOCS_URL),
    ).toBe(false);

    const titleInput = target.querySelector(
      'input[placeholder="Titre du document"]',
    ) as HTMLInputElement;
    setInputValue(titleInput, "Doc créé en test");

    const createButton = Array.from(
      mountNavActionsProbe().querySelectorAll("button"),
    ).find((button) => button.textContent?.trim() === "Créer");
    expect(createButton).toBeDefined();
    createButton!.click();

    // État final du handler (toast) : éviter la course de microtask entre
    // l'appel du spy et la fin de la chaîne async de handleCreate.
    await waitForCondition(
      () => toastStub.success.mock.calls.length > 0,
      "création confirmée par toast",
      200,
      flushSync,
    );
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Doc créé en test" }),
      EVENT_ID,
      expect.anything(),
    );
    expect(toastStub.success).toHaveBeenCalledWith("Document créé avec succès");
    const createdUrl = vi
      .mocked(navigate)
      .mock.calls.map((call) => call[0])
      .find((url) => url.startsWith(`/event/${EVENT_ID}/document/`));
    expect(createdUrl).toMatch(
      new RegExp(`^/event/${EVENT_ID}/document/[^/]+$`),
    );
  });

  it("un contenu au-delà de la limite serveur désactive la création", async () => {
    setCanEditEvent(true);
    const createSpy = vi.spyOn(teamdocsStore, "createEventDocument");
    const target = mountSvelte(EventDocumentCreatePage);

    await waitForCondition(
      () => target.querySelector(".tiptap") !== null,
      "éditeur markdown monté",
      2000,
      flushSync,
    );

    const titleInput = target.querySelector(
      'input[placeholder="Titre du document"]',
    ) as HTMLInputElement;
    setInputValue(titleInput, "Doc trop long");

    const createButton = Array.from(
      mountNavActionsProbe().querySelectorAll("button"),
    ).find((button) => button.textContent?.trim() === "Créer") as
      HTMLButtonElement | undefined;
    expect(createButton?.disabled).toBe(false);

    pastePlainText(
      target.querySelector(".tiptap") as HTMLElement,
      "a".repeat(TEAMDOC_CONTENT_MAX_LENGTH + 1),
    );

    expect(
      target.querySelector("[data-teamdoc-count]")?.textContent?.trim(),
    ).toBe(
      `${formatTeamdocCount(
        TEAMDOC_CONTENT_MAX_LENGTH + 1,
      )} / ${formatTeamdocCount(TEAMDOC_CONTENT_MAX_LENGTH)}`,
    );
    expect(createButton?.disabled).toBe(true);

    createButton?.click();
    expect(createSpy).not.toHaveBeenCalled();
  });
});
