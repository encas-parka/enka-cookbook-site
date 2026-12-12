/**
 * @vitest-environment happy-dom
 */

/**
 * EventLayout — prime du scope produits (ADR 0023 — propriété du scope produits).
 *
 * Le layout est réutilisé entre events : le prime est keyé sur l'event
 * matérialisé (`currentEvent?.id`), pas sur le paramètre brut de la route. Le
 * store est espionné : le contrat testé est l'appel exact au changement d'event,
 * pas la passe réseau (déjà couverte par products-store-prime.test.ts).
 */

vi.mock("$lib/router", async () => {
  const { mockRoute } = await import("./harness/mock-router.svelte");
  return {
    route: mockRoute,
    navigate: vi.fn(),
    p: (path: string) => path,
    searchParams: { get: () => null, set: () => {}, delete: () => {} },
    blockNavigation: vi.fn(() => vi.fn()),
  };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t02user000000001",
    userName: "Camille",
    userEmail: "camille@enka.test",
    userTeams: ["t02team000000001"],
    isAuthenticated: true,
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

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync, createRawSnippet } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import {
  mockEvents,
  mockRoute,
  routeState,
} from "./harness/mock-router.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import EventLayout from "../EventLayout.svelte";

const EVENT_A = "t12event00000001";
const EVENT_B = "t12event00000002";

const subPage = createRawSnippet(() => ({
  render: () => '<p data-testid="event-subpage">Sous-page</p>',
}));

let primeSpy: ReturnType<typeof vi.spyOn>;
let getEventSpy: ReturnType<typeof vi.spyOn>;

describe("EventLayout — prime du scope produits", () => {
  beforeEach(async () => {
    await resetTestState({ stores: [eventsStore, productsStore] });
    routeState.id = EVENT_A;
    mockEvents[EVENT_A] = makeEvent({ id: EVENT_A, name: "Event A" });
    mockEvents[EVENT_B] = null;
    getEventSpy = vi
      .spyOn(eventsStore, "getEventById")
      .mockImplementation((id: string) => mockEvents[id] ?? null);
    primeSpy = vi
      .spyOn(productsStore, "primeEventProducts")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanupSvelte();
    vi.restoreAllMocks();
  });

  it("prime l'event matérialisé au montage, sans attendre le prime pour rendre", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    primeSpy.mockReturnValue(pending);

    const target = mountSvelte(EventLayout, { children: subPage });

    expect(primeSpy).toHaveBeenCalledWith(EVENT_A);
    expect(
      target.querySelector('[data-testid="event-subpage"]'),
    ).not.toBeNull();

    release();
    await pending;
  });

  it("layout réutilisé : le changement d'event rejoue le prime", async () => {
    mountSvelte(EventLayout, { children: subPage });
    expect(primeSpy).toHaveBeenCalledWith(EVENT_A);

    mockEvents[EVENT_B] = makeEvent({ id: EVENT_B, name: "Event B" });
    routeState.id = EVENT_B;
    flushSync();

    await waitForCondition(
      () => primeSpy.mock.calls.some(([id]) => id === EVENT_B),
      "prime rejoué pour l'event B",
      20,
      flushSync,
    );
    expect(primeSpy).toHaveBeenCalledWith(EVENT_B);
  });

  it("ne prime pas un event de route non matérialisé, puis prime à son arrivée", async () => {
    routeState.id = EVENT_B;
    mountSvelte(EventLayout, { children: subPage });
    expect(primeSpy).not.toHaveBeenCalled();

    mockEvents[EVENT_B] = makeEvent({ id: EVENT_B, name: "Event B" });
    flushSync();

    await waitForCondition(
      () => primeSpy.mock.calls.some(([id]) => id === EVENT_B),
      "prime de l'event B matérialisé",
      20,
      flushSync,
    );
    expect(primeSpy).toHaveBeenCalledTimes(1);
    expect(getEventSpy).toHaveBeenCalledWith(EVENT_B);
  });
});
