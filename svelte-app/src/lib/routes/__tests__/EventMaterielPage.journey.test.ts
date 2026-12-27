/**
 * @vitest-environment happy-dom
 */

/**
 * EventMaterielPage — parcours d'allocation depuis la page et reprise au fil
 * temps réel (docs/svelte-app-testing.md, ADR 0007 — filtrage serveur des souscriptions event-scoped).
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
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { useFixtureClock } from "$lib/stores/__tests__/harness/fixture-clock";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import {
  makeEvent,
  makeEventMaterielRecord,
  T0,
} from "$lib/stores/__tests__/harness/fixtures";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db } from "$lib/db-sync/pb-sync";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { getMaterielTypeConfig } from "$lib/utils/materiel.utils";
import type { EventMaterielSortField } from "$lib/types/event-materiel.types";
import EventMaterielPage from "../EventMaterielPage.svelte";
import PageActionDock from "$lib/components/ui/PageActionDock.svelte";

// Budget propre au fichier : sous la suite complète (pool threads), le cas
// « chaque tri… » (montage de la page + ouverture de la modale unifiée) passe
// de ~1,2 s isolé à ~5,3 s (mesuré 12-2026) ; le watchdog de 5 s coupait le
// cas sans échec métier. Même borne que AddMaterielNeedsModal.
vi.setConfig({ testTimeout: 12_000 });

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
  return Array.from(
    target.querySelectorAll('[data-materiel-group] [role="heading"]'),
  )
    .map((heading) => heading.textContent?.trim() ?? "")
    .filter(Boolean);
}

/** Le fieldset d'une facette (type, status, who, where). */
function filterSection(target: HTMLElement, section: string): HTMLElement {
  const fieldset = target.querySelector<HTMLElement>(
    `fieldset[data-section="${section}"]`,
  );
  if (!fieldset)
    throw new Error(`Section de filtre « ${section} » introuvable`);
  return fieldset;
}

/** La checkbox d'une facette, désignée par sa valeur métier. */
function filterCheckbox(scope: HTMLElement, value: string): HTMLInputElement {
  const input = scope.querySelector<HTMLInputElement>(
    `input[data-value="${value}"]`,
  );
  if (!input) throw new Error(`Filtre « ${value} » introuvable`);
  return input;
}

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Rechercher dans le matériel"]',
  );
  if (!input) throw new Error("Recherche introuvable");
  return input;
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
      'button[data-action="add-allocation-confirmed"]',
    );
    if (!addConfirmed) throw new Error("Action d'allocation introuvable");
    addConfirmed.click();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector('input[aria-label="Personne responsable"]') !==
        null,
      "modale d'allocation ouverte",
      400,
      flushSync,
    );
    const who = target.querySelector<HTMLInputElement>(
      'input[aria-label="Personne responsable"]',
    )!;
    setInputValue(who, "Gérard");
    // Ouverture sans quantité touchée : 0 par défaut, rien ne serait écrit.
    expect(target.textContent).toContain("Manque: 3");
    const quantity = target.querySelector<HTMLInputElement>(
      'input[aria-label="Quantité"]',
    )!;
    expect(quantity.value).toBe("0");
    setInputValue(quantity, "1");

    const save = target.querySelector<HTMLButtonElement>(
      'button[data-action="save"]',
    );
    if (!save) throw new Error("Enregistrer de la modale introuvable");
    save.click();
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

  it("chaque tri de la barre réordonne les groupes rendus", async () => {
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

    // Le tri est désormais un popover : les options n'existent qu'une fois
    // le déclencheur ouvert (le bouton de sens, lui, reste visible).
    const sortBy = (field: EventMaterielSortField) => {
      const trigger = target.querySelector<HTMLButtonElement>(
        '[data-action="open-sort-menu"]',
      );
      if (!trigger) throw new Error("Déclencheur de tri introuvable");
      if (trigger.getAttribute("aria-expanded") === "false") {
        trigger.click();
        flushSync();
      }
      const button = target.querySelector<HTMLButtonElement>(
        `button[data-sort="${field}"]`,
      );
      if (!button) throw new Error(`Tri « ${field} » introuvable`);
      button.click();
      flushSync();
    };

    sortBy("name");
    expect(headerNames(target)).toEqual(["Ampoule", "Verres"]);

    sortBy("type");
    expect(headerNames(target)).toEqual(["Verres", "Ampoule"]);

    // La rangée d'ajout sous la barre est rendue pour un éditeur et ouvre la modale unifiée.
    const addEntry = Array.from(target.querySelectorAll("button")).find(
      (button) => {
        const titleId = button.getAttribute("aria-labelledby") ?? "";
        return (
          titleId !== "" &&
          target.querySelector(`#${titleId}`)?.textContent ===
            "Ajouter du matériel"
        );
      },
    );
    if (!addEntry)
      throw new Error("Rangée « Ajouter du matériel » introuvable");
    addEntry.click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')?.textContent).toContain(
      "Ajouter du matériel",
    );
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
    // Sans filtre actif, aucune rangée de badges n'est rendue.
    expect(target.querySelectorAll("[data-facet]")).toHaveLength(0);

    filterCheckbox(filterSection(target, "type"), "electronic").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "filtre type appliqué à la liste",
      400,
      flushSync,
    );
    // La case reste cochée : son état vient de l'état de filtre du parent.
    expect(
      filterCheckbox(filterSection(target, "type"), "electronic").checked,
    ).toBe(true);

    const badge = target.querySelector<HTMLButtonElement>(
      '[data-facet="type"][data-value="electronic"]',
    );
    expect(badge?.textContent).toContain(
      getMaterielTypeConfig("electronic").label,
    );
    badge!.click();
    flushSync();

    await waitForCondition(
      () => headerNames(target).length === 2,
      "badge retiré, liste restaurée",
      400,
      flushSync,
    );
  });

  it("deux filtres actifs ouvrent Réinitialiser ; Réinitialiser et Effacer restaurent", async () => {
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

    filterCheckbox(filterSection(target, "type"), "electronic").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "premier filtre appliqué",
      400,
      flushSync,
    );
    // À un seul filtre, la remise à zéro globale n'est pas proposée.
    expect(target.querySelector('[data-action="reset-filters"]')).toBeNull();

    filterCheckbox(filterSection(target, "type"), "dish").click();
    flushSync();
    await waitForCondition(
      () => target.querySelectorAll("[data-facet]").length === 2,
      "second filtre actif",
      400,
      flushSync,
    );

    const reset = target.querySelector<HTMLButtonElement>(
      '[data-action="reset-filters"]',
    );
    if (!reset) throw new Error("Remise à zéro introuvable");
    reset.click();
    flushSync();

    await waitForCondition(
      () =>
        headerNames(target).length === 2 &&
        target.querySelectorAll("[data-facet]").length === 0,
      "remise à zéro des filtres",
      400,
      flushSync,
    );

    // Le bouton « Effacer » du panneau de filtres remet aussi à zéro.
    filterCheckbox(filterSection(target, "type"), "electronic").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "filtre réappliqué",
      400,
      flushSync,
    );
    const clear = target.querySelector<HTMLButtonElement>(
      'button[data-action="clear-filters"]',
    );
    if (!clear) throw new Error("Effacer du panneau introuvable");
    clear.click();
    flushSync();
    await waitForCondition(
      () =>
        headerNames(target).length === 2 &&
        target.querySelectorAll("[data-facet]").length === 0,
      "remise à zéro par Effacer",
      400,
      flushSync,
    );
  });

  it("la recherche filtre la liste ; les facettes sans valeurs sont absentes", async () => {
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

    // Aucun item n'a de qui/où : les sections vides ne se rendent pas.
    expect(target.querySelector('fieldset[data-section="who"]')).toBeNull();
    expect(target.querySelector('fieldset[data-section="where"]')).toBeNull();

    setInputValue(searchInput(target), "amp");
    expect(headerNames(target)).toEqual(["Ampoule"]);

    setInputValue(searchInput(target), "");
    expect(headerNames(target)).toEqual(["Verres", "Ampoule"]);
  });

  it("masque les chips à 2 caractères de recherche, les restaure, et garde la suppression", async () => {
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
    const chip = () =>
      target.querySelector<HTMLButtonElement>(
        '[data-facet="type"][data-value="electronic"]',
      );
    const checked = () =>
      filterCheckbox(filterSection(target, "type"), "electronic").checked;

    filterCheckbox(filterSection(target, "type"), "electronic").click();
    flushSync();
    await waitForCondition(
      () => chip() !== null,
      "chip de type appliquée",
      400,
      flushSync,
    );

    setInputValue(searchInput(target), "a");
    expect(chip()).not.toBeNull();
    expect(checked()).toBe(true);

    setInputValue(searchInput(target), "am");
    expect(chip()).toBeNull();
    // Le filtre lui-même n'a été ni supprimé ni réinitialisé.
    expect(checked()).toBe(true);

    setInputValue(searchInput(target), "a");
    expect(chip()).not.toBeNull();
    expect(checked()).toBe(true);

    setInputValue(searchInput(target), "");
    chip()!.click();
    flushSync();

    expect(chip()).toBeNull();
    expect(checked()).toBe(false);
    await waitForCondition(
      () => headerNames(target).length === 2,
      "filtre retiré après restauration",
      400,
      flushSync,
    );
  });

  it("un statut filtre la liste et se retire à la bascule", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        quantity: 6,
        status: "to_find",
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
        status: "to_check",
      }),
    ]);
    const target = await mountPage();

    filterCheckbox(filterSection(target, "status"), "to_check").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "filtre statut appliqué",
      400,
      flushSync,
    );

    filterCheckbox(filterSection(target, "status"), "to_check").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Verres|Ampoule",
      "filtre statut retiré",
      400,
      flushSync,
    );
  });

  it("« Personne » et le lieu « À trouver » filtrent sur l'absence", async () => {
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
        who: "Gérard",
        where: "Réserve",
      }),
    ]);
    const target = await mountPage();

    // Les facettes existent : des valeurs sont présentes dans les items.
    expect(target.querySelector('fieldset[data-section="who"]')).not.toBeNull();
    expect(
      target.querySelector('fieldset[data-section="where"]'),
    ).not.toBeNull();

    filterCheckbox(filterSection(target, "who"), "__none__").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Verres",
      "filtre personne appliqué",
      400,
      flushSync,
    );

    filterCheckbox(filterSection(target, "who"), "__none__").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Verres|Ampoule",
      "filtre personne retiré",
      400,
      flushSync,
    );

    // « À trouver » existe aussi comme statut : scoper à la section where.
    filterCheckbox(filterSection(target, "where"), "__none__").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Verres",
      "filtre lieu absent appliqué",
      400,
      flushSync,
    );
  });

  it("la facette équipe ne retient que les groupes apportés par une équipe sélectionnée", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        quantity: 6,
      }),
      makeEventMaterielRecord({
        id: "t02evemalloc0001",
        eventId: EVENT_ID,
        name: "Verres",
        type: "dish",
        groupId: HEADER_ID,
        quantity: 6,
        status: "confirmed",
        fromTeamName: "Équipe Alpha",
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
      makeEventMaterielRecord({
        id: "t02evemalloc0002",
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        groupId: HEADER2_ID,
        quantity: 3,
        status: "confirmed",
        fromTeamName: "Équipe Beta",
      }),
      makeEventMaterielRecord({
        id: "t02evemhdr00003",
        eventId: EVENT_ID,
        name: "Casserole",
        type: "cooking",
        quantity: 2,
      }),
      makeEventMaterielRecord({
        id: "t02evemalloc0003",
        eventId: EVENT_ID,
        name: "Casserole",
        type: "cooking",
        groupId: "t02evemhdr00003",
        quantity: 2,
        status: "confirmed",
        fromTeamName: null,
      }),
    ]);
    const target = await mountPage();
    expect(headerNames(target)).toHaveLength(3);

    const teamSection = filterSection(target, "team");
    // Pas de valeur sentinelle : un apport manuel sans équipe ne retient pas
    // son groupe quand la facette équipe est active.
    expect(
      teamSection.querySelector('input[data-value="__none__"]'),
    ).toBeNull();
    filterCheckbox(teamSection, "Équipe Alpha").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Verres",
      "filtre équipe appliqué",
      400,
      flushSync,
    );

    const chip = target.querySelector<HTMLButtonElement>(
      '[data-facet="team"][data-value="Équipe Alpha"]',
    );
    expect(chip?.textContent).toContain("Équipe Alpha");
    chip!.click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).length === 3,
      "chip équipe retirée",
      400,
      flushSync,
    );

    // Le bouton « Effacer » du panneau remet aussi la facette équipe à zéro.
    filterCheckbox(filterSection(target, "team"), "Équipe Beta").click();
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "seconde équipe sélectionnée",
      400,
      flushSync,
    );
    const clear = target.querySelector<HTMLButtonElement>(
      'button[data-action="clear-filters"]',
    );
    if (!clear) throw new Error("Effacer du panneau introuvable");
    clear.click();
    flushSync();
    await waitForCondition(
      () =>
        headerNames(target).length === 3 &&
        target.querySelector('[data-facet="team"]') === null,
      "effacement de la facette équipe",
      400,
      flushSync,
    );
  });

  it("la barre expose l'export et l'impression, et le menu ferme au choix", async () => {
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
    const actions = mountNavActionsProbe();

    // Le dropdown d'export brut a cédé la place au menu accessible.
    expect(actions.querySelector("div.dropdown")).toBeNull();
    const details =
      actions.querySelector<HTMLDetailsElement>("details.dropdown");
    if (!details) throw new Error("Menu d'export introuvable");
    const summary = details.querySelector<HTMLElement>("summary");
    if (!summary) throw new Error("Déclencheur d'export introuvable");
    // Le déclencheur est un cercle icône-seule : nom par `aria-label`, tooltip
    // bas porté par la primitive, aucun texte visible.
    expect(summary.getAttribute("aria-label")).toBe("Exporter");

    // Libellés du header : courts, sous le déclencheur « Exporter ».
    const entries = Array.from(
      actions.querySelectorAll<HTMLButtonElement>("ul.menu button"),
    ).map((button) => button.textContent?.trim());
    expect(entries).toEqual(["Texte (Markdown)", "CSV (Excel)"]);

    // Choix d'une entrée : le handler d'export reçoit la main, le menu se ferme.
    const exportSpy = vi
      .spyOn(eventMaterielStore, "exportToMarkdown")
      .mockReturnValue("");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();
    const markdownEntry = Array.from(
      actions.querySelectorAll<HTMLButtonElement>("ul.menu button"),
    ).find((button) => button.textContent?.trim() === "Texte (Markdown)");
    if (!markdownEntry)
      throw new Error("Entrée « Texte (Markdown) » introuvable");
    markdownEntry.click();
    flushSync();
    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(details.open).toBe(false);
    exportSpy.mockRestore();

    // « Imprimer » : cercle icône-seule, nom accessible, handler inchangé.
    const print = actions.querySelector<HTMLButtonElement>(
      'button[aria-label="Imprimer la liste"]',
    );
    if (!print) throw new Error("Bouton d'impression introuvable");
    print.click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')?.textContent).toContain(
      "Imprimer la liste de matériel",
    );
  });

  it("la barre mobile relie sa recherche à la page et son overflow aux handlers existants", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
      makeEventMaterielRecord({
        id: HEADER2_ID,
        eventId: EVENT_ID,
        name: "Casserole",
        type: "cooking",
        quantity: 2,
      }),
    ]);
    const target = await mountPage();
    const dock = mountSvelte(PageActionDock);
    const bar = dock.querySelector<HTMLElement>('[role="toolbar"]');
    if (!bar) throw new Error("Barre d'actions introuvable");

    // Barre pleine (v2.1) : le burger est le dernier item, au bord droit.

    // Recherche révélée : même état `filters.search` que la barre du contenu.
    const magnifier = bar.querySelector<HTMLButtonElement>(
      'button[data-dock-icon][aria-label="Rechercher dans le matériel"]',
    );
    if (!magnifier) throw new Error("Magnifier introuvable");
    magnifier.click();
    flushSync();
    const dockInput = dock.querySelector<HTMLInputElement>(
      ".page-action-dock__search input",
    );
    if (!dockInput) throw new Error("Recherche révélée introuvable");
    dockInput.value = "Ampoule";
    dockInput.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    await waitForCondition(
      () => headerNames(target).join("|") === "Ampoule",
      "recherche de la barre appliquée à la liste",
      400,
      flushSync,
    );
    dockInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();
    expect(dock.querySelector(".page-action-dock__search")).toBeNull();

    // Overflow : quatre portes d'entrée, aucune équipe importable ici.
    const details = bar.querySelector<HTMLDetailsElement>("details.dropdown");
    if (!details) throw new Error("Menu d'overflow introuvable");
    expect(details.querySelector("summary")?.getAttribute("aria-label")).toBe(
      "Plus d'actions",
    );
    expect(
      details.querySelector("summary")?.hasAttribute("data-dock-overflow"),
    ).toBe(true);
    expect(
      bar.querySelector(".page-action-dock__actions")?.lastElementChild,
    ).toBe(details);
    const entries = [
      ...details.querySelectorAll<HTMLButtonElement>(
        ".dropdown-content button",
      ),
    ].map((button) => button.textContent?.trim());
    expect(entries).toEqual([
      "Exporter en Markdown",
      "Exporter en CSV (Excel)",
      "Imprimer",
      "Ajouter un item",
    ]);

    // L'impression ouvre le modal de choix existant, jamais `window.print()`.
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();
    const printEntry = [
      ...details.querySelectorAll<HTMLButtonElement>(
        ".dropdown-content button",
      ),
    ].find((button) => button.textContent?.trim() === "Imprimer");
    if (!printEntry) throw new Error("Entrée « Imprimer » introuvable");
    printEntry.click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')?.textContent).toContain(
      "Imprimer la liste de matériel",
    );
  });

  it("un participant non autorisé ne voit pas les portes de création dans la barre", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
    // Le même droit que `contextAction` : non-confirmé → pas d'écriture.
    const canEditSpy = vi
      .spyOn(eventsStore, "canUserEditEvent")
      .mockReturnValue(false);
    try {
      await mountPage();
      const dock = mountSvelte(PageActionDock);
      const bar = dock.querySelector<HTMLElement>('[role="toolbar"]');
      if (!bar) throw new Error("Barre d'actions introuvable");
      const details = bar.querySelector<HTMLDetailsElement>("details.dropdown");
      if (!details) throw new Error("Menu d'overflow introuvable");

      // Exports et impression ne créent rien ; ajout et import d'équipe
      // du dock disparaissent avec la permission d'édition.
      const entries = [
        ...details.querySelectorAll<HTMLButtonElement>(
          ".dropdown-content button",
        ),
      ].map((button) => button.textContent?.trim());
      expect(entries).toEqual([
        "Exporter en Markdown",
        "Exporter en CSV (Excel)",
        "Imprimer",
      ]);
      expect(details.querySelector(".menu-title")).toBeNull();
    } finally {
      canEditSpy.mockRestore();
    }
  });
});

describe("EventMaterielPage — événement clôturé", () => {
  beforeEach(async () => {
    useFixtureClock();
    await resetSessionRealtime("logout");
    await resetTestState({
      stores: [eventsStore, eventMaterielStore],
      sessionStorage: true,
    });
    await eventsStore.loadCache();
    const record = makeEvent({
      id: EVENT_ID,
      name: "Fête du village",
      status: "confirmed",
      createdBy: USER_ID,
      // Deux jours avant l'horloge figée (2026-12-10) : édition clôturée.
      dateEnd: "2026-12-02",
    } as never);
    currentFakePb().seed("events", [record]);
    await db.events.put(record);
    await waitForTick(3);
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: HEADER_ID,
        eventId: EVENT_ID,
        name: "Ampoule",
        type: "electronic",
        quantity: 3,
      }),
    ]);
  });

  afterEach(() => {
    cleanupSvelte();
    vi.useRealTimers();
  });

  it("bandeau de clôture, aucune porte d'écriture, la lecture reste disponible", async () => {
    const target = await mountPage();

    expect(target.querySelector("#info-closed-event")).not.toBeNull();
    expect(target.textContent).toContain("Événement clôturé");
    // La rangée d'action « Ajouter du matériel » (bouton superposé de
    // l'ActionRow) n'est plus rendue.
    const actionTitles = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button[aria-labelledby]"),
    ).map(
      (button) =>
        document.getElementById(button.getAttribute("aria-labelledby") ?? "")
          ?.textContent ?? "",
    );
    expect(actionTitles).not.toContain("Ajouter du matériel");
    expect(headerNames(target)).toEqual(["Ampoule"]);

    const dock = mountSvelte(PageActionDock);
    const bar = dock.querySelector<HTMLElement>('[role="toolbar"]');
    if (!bar) throw new Error("Barre d'actions introuvable");
    const details = bar.querySelector<HTMLDetailsElement>("details.dropdown");
    if (!details) throw new Error("Menu d'overflow introuvable");
    const entries = [
      ...details.querySelectorAll<HTMLButtonElement>(
        ".dropdown-content button",
      ),
    ].map((button) => button.textContent?.trim());
    expect(entries).toEqual([
      "Exporter en Markdown",
      "Exporter en CSV (Excel)",
      "Imprimer",
    ]);
  });
});
