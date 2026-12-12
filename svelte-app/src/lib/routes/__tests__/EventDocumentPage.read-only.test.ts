/**
 * @vitest-environment happy-dom
 */

/**
 * EventDocumentPage — contrat de la route lecture : observation du verrou,
 * jamais d'acquisition. C'est le point de régression redouté par le passage
 * du mode `?mode` aux routes distinctes : une lecture ne doit jamais poser de
 * bail ni empêcher un éditeur légitime de travailler.
 *
 * Seam : vraie page + vrai teamdocsStore + transport factice ; mêmes doublures
 * que `EventDocumentEditPage.lock-lifecycle.test.ts` pour le routeur, les
 * stores de session et les locks.
 */

const ids = vi.hoisted(() => ({
  eventId: "t17evdocs00000001",
  docId: "t17evdoc0000000001",
  userId: "t17user0000000001",
}));
const EVENT_ID = ids.eventId;
const DOC_ID = ids.docId;
const USER_ID = ids.userId;
const RESOURCE_ID = `doc_${DOC_ID}`;

vi.mock("$lib/router", () => ({
  route: { params: { id: ids.eventId, docId: ids.docId } },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: vi.fn(), delete: vi.fn() },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: ids.userId,
    userName: "Aline",
    userTeams: [],
    isAuthenticated: true,
    isMobile: true,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: () => ({ id: ids.eventId, name: "Événement test" }),
    canUserEditEvent: () => true,
  });
});

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/services/pb-locks", async () => {
  const { mockLocksModule } = await import("./harness/locks-control");
  return mockLocksModule();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { locksControl, makeLock } from "./harness/locks-control";
import EventDocumentPage from "../EventDocumentPage.svelte";

describe("EventDocumentPage — lecture sans acquisition du verrou", () => {
  beforeEach(async () => {
    locksControl.reset();
    currentFakePb().reset();
    await teamdocsStore.softReset();
    await clearDexie();
    currentFakePb().seed("teamdocs", [
      makeTeamdocsRecord({
        id: DOC_ID,
        eventId: EVENT_ID,
        teamId: null,
        title: "Doc en lecture",
        content: "Contenu initial",
      }),
    ]);
    await teamdocsStore.initialize();
    await waitForCondition(
      () => teamdocsStore.getDocumentById(DOC_ID) !== undefined,
      "doc dans le cache du store",
      300,
    );
  });

  afterEach(async () => {
    cleanupSvelte();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await teamdocsStore.softReset();
  });

  it("observe le verrou et n'appelle jamais acquireLock", async () => {
    const target = mountSvelte(EventDocumentPage);
    await waitForCondition(
      () => target.textContent?.includes("Doc en lecture") === true,
      "aperçu rendu",
      300,
      flushSync,
    );

    await waitForCondition(
      () => locksControl.subscribeToLock.mock.calls.length === 1,
      "observation du verrou",
      300,
      flushSync,
    );
    expect(locksControl.getLock).toHaveBeenCalledWith(RESOURCE_ID);
    expect(locksControl.acquireLock).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(
      target.querySelector('input[placeholder="Titre du document"]'),
    ).toBeNull();
  });

  it("un verrou d'autrui s'affiche sans déclencher d'acquisition", async () => {
    const target = mountSvelte(EventDocumentPage);
    await waitForCondition(
      () => locksControl.subscribers.length === 1,
      "souscription capturée",
      300,
      flushSync,
    );

    locksControl.emitLock(makeLock(RESOURCE_ID, "t17other00000000001", "Bob"));
    flushSync();
    await waitForCondition(
      () => target.textContent?.includes("Document verrouillé") === true,
      "bandeau de verrou affiché",
      300,
      flushSync,
    );

    expect(target.textContent).toContain("Bob");
    expect(locksControl.acquireLock).not.toHaveBeenCalled();
  });
});
