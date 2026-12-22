/**
 * @vitest-environment happy-dom
 */

/**
 * EventAccessGate — porte d'accès de la branche `/event/:id`.
 *
 * Contrats :
 *  - événement matérialisé : le contenu est rendu ;
 *  - attente sans issue : spinner animé (pas de RetryNotice) ;
 *  - issue `unavailable` (transport, timeout) : relance visible,
 *    jamais un chargement sans fin ;
 *  - relance réussie : le contenu est rendu dès la propagation ;
 *  - relance ou issue `denied` présente au montage : toast + retour
 *    `/dashboard`.
 *
 * Seam : vrai composant + vrai store + vrai pb-sync, transport PB factice ;
 * route et toast doublés (docs/svelte-app-testing.md).
 */

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("$lib/router", () => ({
  route: {
    params: { id: "gateevent0000001" },
    pathname: "/event/gateevent0000001",
  },
  navigate: navigateMock,
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {}, delete: () => {} },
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
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { toastStub } from "$lib/test/toast-stub";
import EventAccessGate from "../EventAccessGate.svelte";

const EVENT_ID = "gateevent0000001";
const USER_ID = "gateuser00000001";

const children = createRawSnippet(() => ({
  render: () => '<p data-testid="event-content">Contenu de l’événement</p>',
}));

function mountGate(): HTMLElement {
  return mountSvelte(EventAccessGate, { eventId: EVENT_ID, children });
}

/** Fait échouer `getOne` sur events (une lecture forcée) jusqu'à restauration. */
function failEventReadWith(error: unknown): () => void {
  const fake = currentFakePb();
  const original = fake.collection;
  fake.collection = function (name: string) {
    const collection = original.call(fake, name);
    if (name === "events") {
      collection.getOne = () => Promise.reject(error);
    }
    return collection;
  } as typeof fake.collection;
  return () => {
    fake.collection = original;
  };
}

beforeEach(async () => {
  await resetSessionRealtime("logout");
  navigateMock.mockClear();
  await resetTestState({ stores: [eventsStore], sessionStorage: true });
  eventsStore.setIdentity({
    userId: USER_ID,
    getUserTeams: () => [],
    userEmail: null,
    userName: "Test",
  });
  await eventsStore.loadCache();
});

afterEach(() => {
  cleanupSvelte();
});

describe("EventAccessGate", () => {
  it("événement matérialisé : le contenu est rendu", async () => {
    currentFakePb().seed("events", [
      makeEvent({ id: EVENT_ID, createdBy: USER_ID }),
    ]);
    await eventsStore.ensureEvent(EVENT_ID);
    await waitForCondition(
      () => eventsStore.getEventById(EVENT_ID) !== null,
      "événement propagé au store",
    );

    const target = mountGate();

    expect(
      target.querySelector('[data-testid="event-content"]'),
    ).not.toBeNull();
    expect(target.querySelector("button")).toBeNull();
  });

  it("attente sans issue : spinner, pas de RetryNotice", () => {
    const target = mountGate();

    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(target.querySelector("button")).toBeNull();
  });

  it("issue unavailable : relance visible, puis le contenu arrive au clic", async () => {
    const restore = failEventReadWith(new TypeError("réseau indisponible"));
    try {
      const outcome = await eventsStore.ensureEvent(EVENT_ID);
      expect(outcome).toEqual({ status: "unavailable" });
    } finally {
      restore();
    }

    const target = mountGate();
    const retry = target.querySelector<HTMLButtonElement>("button");
    expect(retry).not.toBeNull();
    expect(target.querySelector('[role="status"]')).toBeNull();

    currentFakePb().seed("events", [
      makeEvent({ id: EVENT_ID, createdBy: USER_ID }),
    ]);
    retry!.click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[data-testid="event-content"]') !== null,
      "contenu rendu après le retry de l'événement",
      200,
      flushSync,
    );
    expect(target.querySelector("button")).toBeNull();
  });

  it("un retry qui découvre un 404 notifie et retourne au dashboard", async () => {
    const restoreUnavailable = failEventReadWith(
      new TypeError("réseau indisponible"),
    );
    try {
      await eventsStore.ensureEvent(EVENT_ID);
    } finally {
      restoreUnavailable();
    }

    const target = mountGate();
    const retry = target.querySelector<HTMLButtonElement>("button");
    expect(retry).not.toBeNull();

    // Au moment du clic, le serveur répond 404 (record absent / masqué).
    const restoreDenied = failEventReadWith(
      Object.assign(new Error("not found"), { status: 404 }),
    );
    try {
      retry!.click();
      await waitForCondition(
        () => navigateMock.mock.calls.length > 0,
        "navigation déclenchée sur 404",
        200,
        flushSync,
      );
    } finally {
      restoreDenied();
    }

    expect(navigateMock).toHaveBeenCalledWith("/dashboard", { replace: true });
    expect(toastStub.error).toHaveBeenCalled();
  });

  it("issue denied déjà présente au montage : redirection immédiate", async () => {
    const restore = failEventReadWith(
      Object.assign(new Error("not found"), { status: 404 }),
    );
    try {
      await eventsStore.ensureEvent(EVENT_ID);
    } finally {
      restore();
    }

    mountGate();
    await waitForCondition(
      () => navigateMock.mock.calls.length > 0,
      "navigation déclenchée sur refus au montage",
      50,
      flushSync,
    );

    expect(navigateMock).toHaveBeenCalledWith("/dashboard", { replace: true });
    expect(toastStub.error).toHaveBeenCalled();
  });
});
