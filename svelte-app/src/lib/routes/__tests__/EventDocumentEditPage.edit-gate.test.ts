/**
 * @vitest-environment happy-dom
 */

/**
 * EventDocumentEditPage — la gate d'édition RSVP ferme tous les chemins
 * d'écriture de la page document (ADR 0002, docs/svelte-app-testing.md).
 *
 * Contrat : sans `canUserEditEvent`, le mode édition est inaccessible
 * (onglet masqué, notice lecture seule), le verrou n'est jamais acquis —
 * même par URL directe `?mode=edit`, qui bloquerait sinon les éditeurs
 * légitimes — et Ctrl+S n'écrit pas. Un éditeur légitime conserve
 * l'entrée en édition et la prise de verrou.
 *
 * Seam : vraie page + vrai teamdocsStore + vrai pb-sync + transport
 * factice ; route, stores de session, locks et status bar doublés.
 */

const searchState = vi.hoisted(() => ({
  mode: null as string | null,
  sets: [] as Array<[string, string]>,
}));

vi.mock("$lib/router", () => ({
  route: {
    params: { id: "t13evdocs00000001", docId: "t13evdoc0000000001" },
  },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: {
    get: (key: string) => (key === "mode" ? searchState.mode : null),
    set: (key: string, value: string) => {
      searchState.sets.push([key, value]);
      if (key === "mode") searchState.mode = value;
    },
  },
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

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t13user0000000001",
    userName: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("$lib/services/pb-locks", () => ({
  locksService: {
    getLock: vi.fn(async () => null),
    subscribeToLock: vi.fn(async () => vi.fn()),
    acquireLock: vi.fn(async () => ({
      resourceId: "doc_t13evdoc0000000001",
      userId: "t13user0000000001",
      userName: "test-user",
      expiresAt: "2030-01-01 00:00:00.000Z",
    })),
    releaseLock: vi.fn(async () => ({ ok: true, freed: true })),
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
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { locksService } from "$lib/services/pb-locks";
import { toastStub } from "$lib/test/toast-stub";
import EventDocumentEditPage from "../EventDocumentEditPage.svelte";

const EVENT_ID = "t13evdocs00000001";
const DOC_ID = "t13evdoc0000000001";
const USER_ID = "t13user0000000001";

function setCanEditEvent(allowed: boolean): void {
  (eventsStore.canUserEditEvent as Mock).mockReturnValue(allowed);
}

async function mountWithDoc(): Promise<HTMLElement> {
  currentFakePb().seed("teamdocs", [
    makeTeamdocsRecord({
      id: DOC_ID,
      eventId: EVENT_ID,
      teamId: null,
      title: "Doc gate",
      content: "Contenu initial",
    }),
  ]);
  // Cache du store chauffé AVANT le montage : la page exige le document au
  // mount (« introuvable » sinon) et, en prod, l'orchestrateur a déjà
  // initialisé le store à l'ouverture d'une page document.
  await teamdocsStore.initialize();
  await waitForCondition(
    () => teamdocsStore.getDocumentById(DOC_ID) !== undefined,
    "doc dans le cache du store",
    200,
  );
  const target = mountSvelte(EventDocumentEditPage);
  // Marqueur agnostique du mode : en édition le titre vit dans un input
  // (invisible dans textContent) — on attend le bloc tabs / notice.
  await waitForCondition(
    () =>
      target.querySelector('input[placeholder="Titre du document"]') !== null ||
      target.textContent?.includes("Lecture seule") === true,
    "page document rendue",
    200,
    flushSync,
  );
  return target;
}

describe("EventDocumentEditPage — gate d'édition RSVP", () => {
  beforeEach(async () => {
    searchState.mode = null;
    searchState.sets = [];
    toastStub.reset();
    setCanEditEvent(false);
    currentFakePb().reset();
    await teamdocsStore.softReset();
    await clearDexie();
  });

  afterEach(async () => {
    cleanupSvelte();
    await teamdocsStore.softReset();
  });

  it("un invité ne voit pas l'onglet Édition et Ctrl+S n'écrit pas", async () => {
    const updateSpy = vi.spyOn(teamdocsStore, "updateDocument");
    const target = await mountWithDoc();

    expect(target.textContent).not.toContain("Édition");
    expect(target.textContent).toContain("Lecture seule");

    window.dispatchEvent(
      new KeyboardEvent("keydown", { ctrlKey: true, key: "s" }),
    );
    flushSync();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(vi.mocked(locksService.acquireLock)).not.toHaveBeenCalled();
  });

  it("un invité en URL directe /edit ne prend jamais le verrou", async () => {
    searchState.mode = "edit";
    const target = await mountWithDoc();

    await waitForCondition(
      () => target.textContent?.includes("Lecture seule") === true,
      "notice lecture seule",
      2000,
      flushSync,
    );
    expect(target.textContent).toContain("Retour à la lecture");
    expect(vi.mocked(locksService.acquireLock)).not.toHaveBeenCalled();
  });

  it("un éditeur légitime entre en édition et prend le verrou", async () => {
    setCanEditEvent(true);
    searchState.mode = "edit";
    await mountWithDoc();

    await waitForCondition(
      () => vi.mocked(locksService.acquireLock).mock.calls.length > 0,
      "verrou acquis",
      2000,
      flushSync,
    );
    expect(vi.mocked(locksService.acquireLock)).toHaveBeenCalledWith(
      `doc_${DOC_ID}`,
      USER_ID,
      "test-user",
    );
  });
});
