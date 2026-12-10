/**
 * @vitest-environment happy-dom
 */

/**
 * EventTodoList — la vue tâches groupée par moment (docs/svelte-app-testing.md, D + wiring).
 *
 * Seam : vraie liste (avec ses enfants EventTodoItem et EventTodoModal)
 * montée en happy-dom ; `eventTodosStore` est remplacé par des espions — la
 * liste reçoit `eventId` + `todos` (dérivés du store par la page), le store
 * ne sert qu'aux écritures des enfants.
 *
 * Contrats épinglés :
 *  - vide : zone d'appel « Aucune tâche » qui ouvre la modale de création
 *  - groupement par moment (colonnes « Avant / Pendant / Après » avec compte
 *    terminées/total dans l'en-tête)
 *  - tri dans un groupe par échéance croissante (sans échéance en dernier),
 *    terminées reléguées sous les non-terminées quel que soit l'échéance
 *  - « Nouvelle tâche » ouvre la modale en création ; le crayon d'un item
 *    l'ouvre en édition préremplie
 *  - la modale écrit directement dans le store (plus de callback onSave)
 */

const eventTodosStoreMock = vi.hoisted(() => ({
  updateTodo: vi.fn(() => Promise.resolve()),
  addTodo: vi.fn(() => Promise.resolve()),
  addTodos: vi.fn(() => Promise.resolve()),
}));

vi.mock("$lib/stores/EventTodosStore.svelte", () => ({
  eventTodosStore: eventTodosStoreMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user0000000001",
    userName: "Test",
    isAuthenticated: true,
    isMobile: false,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import EventTodoList from "../EventTodoList.svelte";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { makeEventTodo } from "$lib/stores/__tests__/harness/fixtures";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import type { EventTodo } from "$lib/types/events";

const TEST_EVENT_ID = "event000000001";

function mountList(todos: EventTodo[], extra: Record<string, unknown> = {}) {
  const target = mountSvelte(EventTodoList, {
    eventId: TEST_EVENT_ID,
    todos,
    contributors: [],
    ...extra,
  });
  return { target };
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  eventTodosStoreMock.updateTodo.mockClear();
  eventTodosStoreMock.addTodo.mockClear();
  eventTodosStoreMock.addTodos.mockClear();
});
afterEach(() => cleanupSvelte());

describe("EventTodoList — groupement", () => {
  it("vide : zone d'appel qui ouvre la modale de création", async () => {
    const { target } = mountList([]);

    expect(target.textContent).toContain("Aucune tâche pour le moment.");
    getByText(target, "span", "Créer la première tâche +").click();

    await waitForCondition(
      () => modalDialog(target) !== null,
      "la modale de création s'ouvre",
      100,
      flushSync,
    );
    expect(modalDialog(target)?.textContent).toContain("Nouvelle Tâche");
  });

  it("sans moment stocké : classée par l'échéance, non précisé en tête", () => {
    const { target } = mountList(
      [
        makeEventTodo({
          id: "todo-libre-avant",
          taskName: "Libre avant",
          taskOn: null,
          dueDate: "2026-10-18T12:00:00.000Z",
        }),
        makeEventTodo({
          id: "todo-libre-pendant",
          taskName: "Libre pendant",
          taskOn: null,
          // Dernier jour de l'événement : pendant, pas après.
          dueDate: "2026-10-22T12:00:00.000Z",
        }),
        makeEventTodo({
          id: "todo-libre-sans-date",
          taskName: "Libre sans date",
          taskOn: null,
          dueDate: null,
        }),
        makeEventTodo({
          id: "todo-stockee-apres",
          taskName: "Stockée après",
          taskOn: "afterEvent",
          dueDate: "2026-10-01T12:00:00.000Z",
        }),
      ],
      { eventStartDay: "2026-10-20", eventEndDay: "2026-10-22" },
    );

    expect(target.textContent).toContain("Non précisé (0/1)");
    expect(target.textContent).toContain("Avant l'événement (0/1)");
    expect(target.textContent).toContain("Pendant l'événement (0/1)");
    // Le moment stocké prime sur l'échéance legacy incohérente.
    expect(target.textContent).toContain("Après l'événement (0/1)");
    // La bande non précisé est rendue avant les trois colonnes.
    const text = target.textContent ?? "";
    expect(text.indexOf("Non précisé")).toBeLessThan(
      text.indexOf("Avant l'événement"),
    );
  });

  it("une colonne par moment présent, avec compte", () => {
    const { target } = mountList([
      makeEventTodo({
        id: "todo-a",
        taskName: "Courses",
        taskOn: "beforeEvent",
      }),
      makeEventTodo({ id: "todo-b", taskName: "Service", taskOn: "onEvent" }),
      makeEventTodo({ id: "todo-c", taskName: "Vaisselle", taskOn: "onEvent" }),
      makeEventTodo({
        id: "todo-d",
        taskName: "Retour matos",
        taskOn: "afterEvent",
      }),
    ]);

    expect(target.textContent).toContain("Avant l'événement (0/1)");
    expect(target.textContent).toContain("Pendant l'événement (0/2)");
    expect(target.textContent).toContain("Après l'événement (0/1)");
    expect(target.textContent).toContain("Courses");
    expect(target.textContent).toContain("Vaisselle");
  });

  it("une tâche sans moment ni échéance tombe dans « Non précisé » au lieu de disparaître", () => {
    const { target } = mountList([
      // Valeur possible hors type : ligne importée avant la bascule select.
      makeEventTodo({
        id: "todo-sans-moment",
        taskName: "Sans moment",
        taskOn: "" as EventTodo["taskOn"],
      }),
    ]);

    expect(target.textContent).toContain("Non précisé (0/1)");
    expect(target.textContent).toContain("Sans moment");
    expect(target.textContent).not.toContain("Aucune tâche");
  });

  it("en-tête : compteur terminées/total, colonnes et bande non précisé", () => {
    const { target } = mountList([
      makeEventTodo({
        id: "todo-done-a",
        taskName: "Faite avant",
        taskOn: "beforeEvent",
        status: "done",
      }),
      makeEventTodo({
        id: "todo-open-a",
        taskName: "Reste avant",
        taskOn: "beforeEvent",
      }),
      makeEventTodo({
        id: "todo-done-b",
        taskName: "Faite pendant",
        taskOn: "onEvent",
        status: "done",
      }),
      makeEventTodo({
        id: "todo-libre-done",
        taskName: "Libre faite",
        taskOn: null,
        dueDate: null,
        status: "done",
      }),
    ]);

    expect(target.textContent).toContain("Avant l'événement (1/2)");
    expect(target.textContent).toContain("Pendant l'événement (1/1)");
    expect(target.textContent).toContain("Non précisé (1/1)");
  });

  it("les terminées passent sous les non-terminées, quelle que soit l'échéance", () => {
    const { target } = mountList([
      makeEventTodo({
        id: "todo-done",
        taskName: "Faite tôt",
        taskOn: "onEvent",
        status: "done",
        dueDate: "2026-10-01T08:00:00.000Z",
      }),
      makeEventTodo({
        id: "todo-open",
        taskName: "Reste à faire tard",
        taskOn: "onEvent",
        dueDate: "2026-12-31T08:00:00.000Z",
      }),
    ]);

    const columnText = target.textContent ?? "";
    expect(columnText.indexOf("Reste à faire tard")).toBeLessThan(
      columnText.indexOf("Faite tôt"),
    );
  });

  it("dans un groupe, les échéances passent avant (croissant), sans échéance en dernier", () => {
    const { target } = mountList([
      makeEventTodo({ id: "todo-1", taskName: "Sans date", taskOn: "onEvent" }),
      makeEventTodo({
        id: "todo-2",
        taskName: "Tard",
        taskOn: "onEvent",
        dueDate: "2026-10-30T08:00:00.000Z",
      }),
      makeEventTodo({
        id: "todo-3",
        taskName: "Tôt",
        taskOn: "onEvent",
        dueDate: "2026-10-20T08:00:00.000Z",
      }),
    ]);

    const columnText = target.textContent ?? "";
    expect(columnText.indexOf("Tôt")).toBeLessThan(columnText.indexOf("Tard"));
    expect(columnText.indexOf("Tard")).toBeLessThan(
      columnText.indexOf("Sans date"),
    );
  });
});

describe("EventTodoList — filtres", () => {
  function filterCheckbox(
    target: HTMLElement,
    label: string,
  ): HTMLInputElement {
    const el = Array.from(target.querySelectorAll("label")).find(
      (l) => l.textContent?.trim() === label,
    );
    const input = el?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!input) throw new Error(`Filtre « ${label} » introuvable`);
    return input;
  }

  function filterTodos() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(12, 0, 0, 0);
    return [
      makeEventTodo({
        id: "todo-mine",
        taskName: "Mine pleine",
        taskOn: "onEvent",
        requiredPeopleNb: 1,
        assignedTo: ["user0000000001"],
      }),
      makeEventTodo({
        id: "todo-late",
        taskName: "Mine en retard",
        taskOn: "onEvent",
        requiredPeopleNb: 2,
        assignedTo: ["user0000000001"],
        dueDate: yesterday.toISOString(),
      }),
      makeEventTodo({
        id: "todo-other",
        taskName: "Autre incomplète",
        taskOn: "onEvent",
        requiredPeopleNb: 2,
        assignedTo: [],
      }),
    ];
  }

  it("« Mes tâches » ne garde que les miennes, compteurs affichés", async () => {
    const { target } = mountList(filterTodos());

    expect(target.textContent).toContain("Mes tâches (2)");
    expect(target.textContent).toContain("À compléter (2)");
    expect(target.textContent).toContain("En retard (1)");

    filterCheckbox(target, "Mes tâches (2)").click();
    await waitForCondition(
      () => !target.textContent?.includes("Autre incomplète"),
      "les tâches des autres sont filtrées",
      100,
      flushSync,
    );
    expect(target.textContent).toContain("Mine pleine");
    expect(target.textContent).toContain("Mine en retard");
  });

  it("« En retard » combiné à « Mes tâches » (ET) garde la seule tâche en retard", async () => {
    const { target } = mountList(filterTodos());

    filterCheckbox(target, "Mes tâches (2)").click();
    filterCheckbox(target, "En retard (1)").click();
    await waitForCondition(
      () => !target.textContent?.includes("Mine pleine"),
      "la tâche mienne à l'heure est filtrée par le cumul",
      100,
      flushSync,
    );
    expect(target.textContent).toContain("Mine en retard");
  });
});

describe("EventTodoList — wiring modale", () => {
  it("« Nouvelle tâche » ouvre la modale en création", async () => {
    const { target } = mountList([]);

    getByText(target, "button", "Nouvelle tâche").click();
    await waitForCondition(
      () => modalDialog(target) !== null,
      "la modale s'ouvre",
      100,
      flushSync,
    );
    expect(modalDialog(target)?.textContent).toContain("Nouvelle Tâche");
  });

  it("le crayon d'un item ouvre la modale en édition préremplie", async () => {
    const { target } = mountList([
      makeEventTodo({ id: "todo-edit", taskName: "Courses" }),
    ]);

    target
      .querySelector<HTMLButtonElement>('button[title="Modifier la tâche"]')
      ?.click();
    await waitForCondition(
      () => modalDialog(target) !== null,
      "la modale d'édition s'ouvre",
      100,
      flushSync,
    );

    expect(modalDialog(target)?.textContent).toContain("Modifier la Tâche");
    await waitForCondition(
      () =>
        modalDialog(target)?.querySelector<HTMLInputElement>("input")?.value ===
        "Courses",
      "le titre est prérempli",
      100,
      flushSync,
    );
  });

  it("dates d'événement : transmises à l'item (gate « Fait ») et à la modale (bornes)", async () => {
    const { target } = mountList(
      [
        makeEventTodo({
          id: "todo-date",
          taskName: "Service",
          taskOn: "onEvent",
        }),
      ],
      { eventStartDay: "2099-01-10", eventEndDay: "2099-01-12" },
    );

    const faitLabel = Array.from(target.querySelectorAll("label")).find(
      (l) => l.textContent?.trim() === "Fait",
    );
    const box = faitLabel?.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(box?.disabled).toBe(true);

    getByText(target, "button", "Nouvelle tâche").click();
    await waitForCondition(
      () => modalDialog(target) !== null,
      "la modale s'ouvre",
      100,
      flushSync,
    );
    const date =
      modalDialog(target)?.querySelector<HTMLInputElement>(
        'input[type="date"]',
      );
    // Défaut non précisé : pas de bornes tant qu'aucun moment n'est choisi.
    expect(date?.min).toBe("");
    expect(date?.max).toBe("");
    const select =
      modalDialog(target)?.querySelector<HTMLSelectElement>("select");
    if (!select) throw new Error("Sélecteur de moment introuvable");
    select.value = "onEvent";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
    expect(date?.min).toBe("2099-01-10");
    expect(date?.max).toBe("2099-01-12");
  });
});
