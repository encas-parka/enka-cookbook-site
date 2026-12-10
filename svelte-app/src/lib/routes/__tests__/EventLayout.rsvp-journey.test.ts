/**
 * @vitest-environment happy-dom
 */

/**
 * EventLayout — parcours de décision d'invitation (RSVP), avec le vrai
 * eventsStore (ADR 0002, docs/svelte-app-testing.md).
 *
 * Contrats :
 *  - une invitation virtuelle (membre d'une équipe invitée, aucune entrée au
 *    registre) affiche le bandeau de décision ;
 *  - accepter crée l'entrée `accepted` côté store et serveur, ferme le
 *    bandeau et ouvre le droit d'édition ;
 *  - refuser crée l'entrée `declined`, laisse le bandeau (retour possible) et
 *    n'ouvre pas l'édition.
 *
 * Seam : vrai layout de route + vrai store + vrai pb-sync + transport PB
 * factice + Dexie ; la sous-page est un snippet inerte (son contenu ne porte
 * aucun contrat ici), la route et la session sont doublées.
 */

const EVENT_ID = "t02evrsvp0000001";
const TEAM_ID = "t02team000000001";
const USER_ID = "t02user000000001";
const OTHER_USER = "t02user000000002";

vi.mock("$lib/router", () => ({
  route: {
    params: { id: "t02evrsvp0000001" },
    pathname: "/event/t02evrsvp0000001",
  },
  navigate: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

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
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import EventLayout from "../EventLayout.svelte";

/** Sème l'événement côté serveur ET dans Dexie (bridge liveQuery → store). */
async function seedInvitedEvent(): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: "Fête du village",
    status: "confirmed",
    createdBy: OTHER_USER,
    teams: [TEAM_ID],
  } as never);
  currentFakePb().seed("events", [record]);
  await db.events.put(record);
  await waitForTick(3);
}

const subPage = createRawSnippet(() => ({
  render: () => '<p data-testid="event-subpage">Sous-page</p>',
}));

async function mountLayout(): Promise<HTMLElement> {
  const target = mountSvelte(EventLayout, { children: subPage });
  await waitForCondition(
    () => target.querySelector('[role="status"]') !== null,
    "bandeau d'invitation rendu",
    400,
    flushSync,
  );
  return target;
}

/** L'entrée du registre RSVP de l'utilisateur de session, relue du serveur. */
function eventsContributorStatus(): string | undefined {
  const contributors = currentFakePb().records("events")[0]?.contributors as
    Array<{ id: string; status: string }> | undefined;
  return contributors?.find((entry) => entry.id === USER_ID)?.status;
}

/** L'action du bandeau RSVP, désignée par son marqueur. */
function rsvpAction(
  target: HTMLElement,
  action: "rsvp-accept" | "rsvp-decline",
): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `button[data-action="${action}"]`,
  );
  if (!button) throw new Error(`Action RSVP « ${action} » introuvable`);
  return button;
}

describe("EventLayout — décision d'invitation", () => {
  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({ stores: [eventsStore], sessionStorage: true });
    eventsStore.setIdentity({
      userId: "t02user000000001",
      getUserTeams: () => ["t02team000000001"],
      userEmail: "camille@enka.test",
      userName: "Camille",
    });
    await eventsStore.loadCache();
    await seedInvitedEvent();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("accepter enregistre la réponse, ferme le bandeau et ouvre l'édition", async () => {
    const target = await mountLayout();
    expect(eventsStore.getRsvpStatus(EVENT_ID)).toBe("invited");

    rsvpAction(target, "rsvp-accept").click();
    flushSync();

    await waitForCondition(
      () =>
        eventsStore.getRsvpStatus(EVENT_ID) === "accepted" &&
        eventsContributorStatus() === "accepted",
      "réponse acceptée dans le store et confirmée côté serveur",
      600,
      flushSync,
    );
    expect(eventsStore.canUserEditEvent(EVENT_ID, USER_ID)).toBe(true);
    expect(target.querySelector('[role="status"]')).toBeNull();
    expect(
      target.querySelector('[data-testid="event-subpage"]'),
    ).not.toBeNull();
  });

  it("refuser enregistre la réponse, laisse le retour possible et ferme l'édition", async () => {
    const target = await mountLayout();

    rsvpAction(target, "rsvp-decline").click();
    flushSync();

    await waitForCondition(
      () =>
        eventsStore.getRsvpStatus(EVENT_ID) === "declined" &&
        eventsContributorStatus() === "declined",
      "réponse déclinée dans le store et confirmée côté serveur",
      600,
      flushSync,
    );
    expect(eventsStore.canUserEditEvent(EVENT_ID, USER_ID)).toBe(false);
    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(target.querySelector('[data-action="rsvp-accept"]')).not.toBeNull();
    expect(
      target.querySelector('[data-testid="event-subpage"]'),
    ).not.toBeNull();
  });
});
