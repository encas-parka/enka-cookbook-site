/**
 * @vitest-environment jsdom
 */

/**
 * EventMaterielPage — parcours d'allocation depuis la page et reprise au fil
 * temps réel (ADR 0004, ADR 0007 §5).
 *
 * Contrats :
 *  - une allocation saisie dans la modale écrit dans le store de l'événement
 *    et s'affiche dans son groupe ;
 *  - une row créée côté serveur pendant la page ouverte est reçue par le fil
 *    réel, écrite en cache et rendue par le bridge (attente par condition) ;
 *  - le tri et les filtres de page pilotent la liste rendue : trier réordonne,
 *    cocher un type filtre, retirer le badge ou réinitialiser restaure.
 *
 * Seam : vraies page, eventsStore, eventMaterielStore, pb-sync et Dexie, sur
 * le transport PocketBase factice. Seuls la route, les stores de session,
 * d'équipes, de matériel d'équipe, navbar et toast sont doublés.
 */

const EVENT_ID = "t02evmat0000001";
const HEADER_ID = "t02evemhdr00001";
const HEADER2_ID = "t02evemhdr00002";
const USER_ID = "t02user000000001";

vi.mock("$lib/router", () => ({
  route: { params: { id: "t02evmat0000001" } },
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
    userTeams: [],
    isAuthenticated: true,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [],
    getTeamById: () => undefined,
    teamNames: (ids: string[]) => ids,
  },
}));

// L'inventaire d'équipe et ses emprunts ne portent aucun contrat de cette
// page : seules les lectures du menu d'ajout sont neutralisées.
vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: {
    loans: [],
    getLoanById: () => null,
  },
  resolveMaterielWriteError: () => null,
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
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
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import {
  makeEvent,
  makeEventMaterielRecord,
  T0,
} from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import EventMaterielPage from "../EventMaterielPage.svelte";

/** Sème l'événement côté serveur ET dans Dexie (bridge liveQuery → store). */
async function seedEvent(): Promise<void> {
  const record = makeEvent({
    id: EVENT_ID,
    name: "Fête du village",
    status: "confirmed",
    createdBy: USER_ID,
  } as never);
  currentFakePb().seed("events", [record]);
  await db.events.put(record);
  await waitForTick(3);
}

/** Noms des groupes rendus, dans l'ordre du DOM. */
function headerNames(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll("div.card.card-xs"))
    .map(
      (card) =>
        card.querySelector("span.text-base.font-medium")?.textContent?.trim() ??
        "",
    )
    .filter(Boolean);
}

/** L'input checkbox porté par le libellé d'un badge de filtre. */
function filterCheckbox(target: HTMLElement, label: string): HTMLInputElement {
  const span = Array.from(target.querySelectorAll(".label-text")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  const input = span?.closest("label")?.querySelector("input");
  if (!input) throw new Error(`Filtre « ${label} » introuvable`);
  return input as HTMLInputElement;
}

async function mountPage(): Promise<HTMLElement> {
  const target = mountSvelte(EventMaterielPage);
  await waitForCondition(
    () =>
      eventMaterielStore.isInitialized &&
      eventMaterielStore.isRealtimeActive &&
      headerNames(target).length > 0,
    "page matériel initialisée et rendue",
    600,
    flushSync,
  );
  return target;
}

describe("EventMaterielPage — parcours de page", () => {
  beforeEach(async () => {
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore, eventMaterielStore],
      sessionStorage: true,
    });
    await eventsStore.loadCache();
    await seedEvent();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("ajoute une allocation, met à jour le store, puis reprend une row arrivée en temps réel", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
    const target = await mountPage();
    expect(headerNames(target)).toEqual(["Ampoule"]);

    const addConfirmed = target.querySelector<HTMLButtonElement>(
      'button[title="Ajouter une allocation confirmée"]',
    );
    if (!addConfirmed) throw new Error("Action d'allocation introuvable");
    addConfirmed.click();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector('input[placeholder="Personne responsable"]') !==
        null,
      "modale d'allocation ouverte",
      400,
      flushSync,
    );
    const who = target.querySelector<HTMLInputElement>(
      'input[placeholder="Personne responsable"]',
    )!;
    setInputValue(who, "Gérard");

    (getByText(target, "button", "Enregistrer") as HTMLButtonElement).click();
    flushSync();

    await waitForCondition(
      () =>
        eventMaterielStore.items.some(
          (item) =>
            item.groupId === HEADER_ID &&
            item.status === "confirmed" &&
            item.who === "Gérard",
        ),
      "allocation écrite dans le store",
      600,
      flushSync,
    );
    expect(
      currentFakePb()
        .records("event_materiel")
        .some((row) => row.groupId === HEADER_ID && row.who === "Gérard"),
    ).toBe(true);
    expect(target.textContent).toContain("Gérard");

    // Row créée côté serveur (autre participant) : le fil temps réel de
    // l'event l'écrit en cache, le bridge la rend sur la page.
    const remote = makeEventMaterielRecord({
      id: "t02evemalloc0002",
      eventId: EVENT_ID,
      name: "Ampoule",
      type: "electronic",
      groupId: HEADER_ID,
      status: "to_check",
      quantity: 1,
      who: "Marion",
      updated: pbDate(new Date(T0.getTime() + 60_000)),
    });
    currentFakePb().putRecord("event_materiel", remote);
    currentFakePb().emit("event_materiel", "create", remote);

    await waitForCondition(
      () =>
        eventMaterielStore.items.some((item) => item.id === remote.id) &&
        target.textContent?.includes("Marion") === true,
      "allocation distante reprise et rendue",
      600,
      flushSync,
    );
  });

  it("trier par nom réordonne les groupes rendus", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        quantity: 6,
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
    const target = await mountPage();
    // Tri par type (défaut) : dish avant electronic.
    expect(headerNames(target)).toEqual(["Verres", "Ampoule"]);

    const sortByName = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Trier par Abc"]',
    );
    if (!sortByName) throw new Error("Tri par nom introuvable");
    sortByName.click();
    flushSync();

    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule|Verres",
      "tri par nom appliqué",
      400,
      flushSync,
    );
    // Le snippet addAction de la barre de contrôles est rendu pour un éditeur.
    expect(target.querySelector('[role="button"]')).not.toBeNull();
  });

  it("cocher un type filtre la liste et produit un badge retirable", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        quantity: 6,
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
    const target = await mountPage();

    filterCheckbox(target, "Électronique").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "filtre type appliqué à la liste",
      400,
      flushSync,
    );

    const badge = target.querySelector<HTMLButtonElement>(
      'button[title="Retirer ce filtre"]',
    );
    expect(badge?.textContent).toContain("Électronique");
    badge!.click();
    flushSync();

    await waitForCondition(
      () => headerNames(target).length === 2,
      "badge retiré, liste restaurée",
      400,
      flushSync,
    );
  });

  it("deux filtres actifs ouvrent Réinitialiser et la remise à zéro restaure la liste", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        quantity: 6,
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
    const target = await mountPage();

    filterCheckbox(target, "Électronique").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "premier filtre appliqué",
      400,
      flushSync,
    );

    filterCheckbox(target, "Vaisselle").click();
    flushSync();
    await waitForCondition(
      () =>
        target.querySelectorAll('button[title="Retirer ce filtre"]').length ===
        2,
      "second filtre actif",
      400,
      flushSync,
    );

    (getByText(target, "button", "Réinitialiser") as HTMLButtonElement).click();
    flushSync();

    await waitForCondition(
      () =>
        headerNames(target).length === 2 &&
        target.querySelectorAll('button[title="Retirer ce filtre"]').length ===
          0,
      "remise à zéro des filtres",
      400,
      flushSync,
    );
  });
});
