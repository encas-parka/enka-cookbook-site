/**
 * @vitest-environment jsdom
 */

/**
 * EventTodoItem — la ligne d'une tâche (docs/svelte-app-testing.md, W/D).
 *
 * Seam : vrai composant monté en jsdom ; `eventTodosStore` remplacé par des
 * espions (le write path store est couvert par les tests store) ;
 * `globalState` fixe l'utilisateur courant.
 *
 * Contrats épinglés :
 *  - affichage : titre, moment, assignés (noms des contributeurs), compteur
 *    N/M pers.
 *  - bascule de statut : updateTodo status done, et retour à todo depuis
 *    une tâche faite ; présente pour les trois moments, mais désactivée
 *    tant que le moment n'est pas atteint (onEvent avant le début de
 *    l'événement, afterEvent avant sa fin)
 *  - volontariat (relation multi-valuée) : « M'inscrire » ajoute l'utilisateur
 *    courant aux assignés sans écraser les autres, « Se désinscrire » le retire
 *    (assignedTo null quand plus personne)
 *  - bouton d'édition : onEdit(todo)
 */

const eventTodosStoreMock = vi.hoisted(() => ({
  updateTodo: vi.fn(() => Promise.resolve()),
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
import EventTodoItem from "../EventTodoItem.svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import type { EventTodo, EventContributor } from "$lib/types/events";

const TEST_EVENT_ID = "event000000001";
const MARION: EventContributor = {
  id: "user0000000002",
  name: "Marion",
} as EventContributor;
const CURRENT_USER: EventContributor = {
  id: "user0000000001",
  name: "Alex",
} as EventContributor;

function makeTodo(overrides: Partial<EventTodo> = {}): EventTodo {
  return {
    id: "todo000000001",
    taskName: "Préparer la salle",
    taskDescription: null,
    dueDate: null,
    priority: "medium",
    status: "todo",
    taskOn: "beforeEvent",
    requiredPeopleNb: 2,
    assignedTo: null,
    ...overrides,
  };
}

function mountItem(
  todoOverrides: Partial<EventTodo> = {},
  extra: Record<string, unknown> = {},
) {
  // Fixture réactive ($state) : le mock d'updateTodo applique les updates sur
  // la tâche, comme le ferait le store réel (écriture optimiste) — sinon les
  // dérivés (`isAssigned`) restent figés et le toast d'assignation est faux.
  const holder = bindableProps({ todo: makeTodo(todoOverrides) });
  const todo = (holder as { todo: EventTodo }).todo;
  eventTodosStoreMock.updateTodo.mockImplementation(
    async (_eventId: string, _id: string, updates: Partial<EventTodo>) => {
      Object.assign(todo, updates);
    },
  );
  const onEdit = vi.fn();
  const target = mountSvelte(EventTodoItem, {
    todo,
    eventId: TEST_EVENT_ID,
    onEdit,
    contributors: [MARION],
    ...extra,
  });
  return { target, onEdit };
}

function buttonByText(target: HTMLElement, text: string): HTMLButtonElement {
  return getByText(target, "button", text) as HTMLButtonElement;
}

function statusCheckbox(target: HTMLElement): HTMLInputElement {
  const label = Array.from(target.querySelectorAll("label")).find(
    (l) => l.textContent?.trim() === "Fait",
  );
  const input = label?.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  if (!input) throw new Error("Case « Fait » introuvable");
  return input;
}

function buttonByAriaLabel(
  target: HTMLElement,
  label: string,
): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!button) throw new Error(`Bouton « ${label} » introuvable`);
  return button;
}

/** Journée locale YYYY-MM-DD décalée de `n` jours depuis aujourd'hui. */
function dayOffset(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  eventTodosStoreMock.updateTodo.mockClear();
});
afterEach(() => cleanupSvelte());

describe("EventTodoItem — affichage dérivé", () => {
  it("rend le titre, le moment et les assignés", () => {
    const { target } = mountItem(
      {
        taskOn: "onEvent",
        assignedTo: ["user0000000001", "user0000000002"],
      },
      { contributors: [MARION, CURRENT_USER] },
    );

    expect(target.textContent).toContain("Préparer la salle");
    // Le moment est porté par l'en-tête de colonne du parent, pas répété.
    expect(target.textContent).not.toContain("Pendant l'événement");
    expect(target.textContent).toContain("Alex");
    expect(target.textContent).toContain("Marion");
    expect(target.textContent).toMatch(/\(2\/2\)/);
    expect(target.textContent).not.toContain("Manque");
  });

  it("sans assigné : aucun nom d'assigné, compteur à zéro", () => {
    const { target } = mountItem({ assignedTo: null });

    expect(target.textContent).not.toContain("Marion");
    expect(target.textContent).not.toContain("Alex");
    expect(target.textContent).toMatch(/Manque 2 pers\./);
    expect(target.textContent).toMatch(/\(0\/2\)/);
  });

  it("description longue : dépliage sur place sans passer par l'édition", async () => {
    const longDescription = "Détail important. ".repeat(12);
    const { target } = mountItem({
      taskDescription: longDescription,
    });

    const paragraph = Array.from(target.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Détail important"),
    );
    expect(paragraph?.className).toContain("line-clamp-2");

    buttonByText(target, "Lire la suite").click();
    await vi.waitFor(() => {
      expect(paragraph?.className).not.toContain("line-clamp-2");
    });
    expect(buttonByText(target, "Réduire").getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("description courte : pas de bouton de dépliage", () => {
    const { target } = mountItem({ taskDescription: "Court." });

    expect(target.textContent).not.toContain("Lire la suite");
  });

  it("échéance : badge « En retard » si passée, « Aujourd'hui » si le jour même", () => {
    const localISO = (offsetDays: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      d.setHours(12, 0, 0, 0);
      return d.toISOString();
    };

    const overdue = mountItem({ dueDate: localISO(-1) });
    expect(overdue.target.textContent).toContain("En retard");

    const today = mountItem({ dueDate: localISO(0) });
    expect(today.target.textContent).toContain("Aujourd'hui");
  });

  it("tâche faite : la bascule renvoie vers « à faire »", async () => {
    const { target } = mountItem({ status: "done", taskOn: "beforeEvent" });

    statusCheckbox(target).click();
    await vi.waitFor(() => {
      expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
        TEST_EVENT_ID,
        "todo000000001",
        { status: "todo" },
      );
    });
  });
});

describe("EventTodoItem — écritures", () => {
  it("bascule le statut d'une tâche « avant » (updateTodo status done)", async () => {
    const { target } = mountItem({ taskOn: "beforeEvent" });

    statusCheckbox(target).click();
    await vi.waitFor(() => {
      expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
        TEST_EVENT_ID,
        "todo000000001",
        { status: "done" },
      );
    });
  });

  it("tâche « pendant » avant le début de l'événement : « Fait » présente mais désactivée, zéro write", () => {
    const { target } = mountItem(
      { taskOn: "onEvent" },
      { eventStartDay: dayOffset(1), eventEndDay: dayOffset(3) },
    );

    const box = statusCheckbox(target);
    expect(box.disabled).toBe(true);
    box.click();
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
  });

  it("tâche « pendant » dès le jour de début : bascule autorisée", async () => {
    const { target } = mountItem(
      { taskOn: "onEvent" },
      { eventStartDay: dayOffset(0), eventEndDay: dayOffset(2) },
    );

    const box = statusCheckbox(target);
    expect(box.disabled).toBe(false);
    box.click();
    await vi.waitFor(() => {
      expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
        TEST_EVENT_ID,
        "todo000000001",
        { status: "done" },
      );
    });
  });

  it("tâche « après » : désactivée avant la fin, autorisée le dernier jour", async () => {
    const beforeEnd = mountItem(
      { taskOn: "afterEvent" },
      { eventStartDay: dayOffset(-2), eventEndDay: dayOffset(1) },
    );
    expect(statusCheckbox(beforeEnd.target).disabled).toBe(true);

    const lastDay = mountItem(
      { taskOn: "afterEvent" },
      { eventStartDay: dayOffset(-2), eventEndDay: dayOffset(0) },
    );
    const box = statusCheckbox(lastDay.target);
    expect(box.disabled).toBe(false);
    box.click();
    await vi.waitFor(() => {
      expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
        TEST_EVENT_ID,
        "todo000000001",
        { status: "done" },
      );
    });
  });

  it("taskOn absent : moment non précisé, « Fait » toujours actif", () => {
    const { target } = mountItem(
      { taskOn: null },
      { eventStartDay: dayOffset(1), eventEndDay: dayOffset(3) },
    );

    expect(statusCheckbox(target).disabled).toBe(false);
  });

  it("« M'inscrire » ajoute l'utilisateur courant à assignedTo", async () => {
    const { target } = mountItem({ assignedTo: null });

    buttonByText(target, "M'inscrire").click();
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith(
        "Vous avez rejoint la tâche",
      );
    });
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      "todo000000001",
      { assignedTo: ["user0000000001"] },
    );
  });

  it("« Se désinscrire » retire l'utilisateur (null quand il était seul)", async () => {
    const { target } = mountItem({ assignedTo: ["user0000000001"] });

    buttonByText(target, "Se désinscrire").click();
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith(
        "Vous avez quitté la tâche",
      );
    });
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      "todo000000001",
      { assignedTo: null },
    );
  });

  it("« M'inscrire » s'ajoute aux assignés existants", async () => {
    const { target } = mountItem({ assignedTo: ["user0000000002"] });

    buttonByText(target, "M'inscrire").click();
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith(
        "Vous avez rejoint la tâche",
      );
    });
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      "todo000000001",
      { assignedTo: ["user0000000002", "user0000000001"] },
    );
  });

  it("« Se désinscrire » ne retire que l'utilisateur courant", async () => {
    const { target } = mountItem({
      assignedTo: ["user0000000001", "user0000000002"],
    });

    buttonByText(target, "Se désinscrire").click();
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith(
        "Vous avez quitté la tâche",
      );
    });
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      "todo000000001",
      { assignedTo: ["user0000000002"] },
    );
  });

  it("le bouton d'édition remonte la tâche au parent", () => {
    const { target, onEdit } = mountItem();

    buttonByAriaLabel(target, "Modifier la tâche").click();

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit.mock.calls[0][0]).toMatchObject({
      id: "todo000000001",
      taskName: "Préparer la salle",
    });
  });

  it("désactivé : la bascule de statut est neutralisée", () => {
    const { target } = mountItem({ taskOn: "beforeEvent" }, { disabled: true });

    expect(statusCheckbox(target).disabled).toBe(true);
    expect(buttonByText(target, "M'inscrire").disabled).toBe(true);
    expect(buttonByAriaLabel(target, "Modifier la tâche").disabled).toBe(true);
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
  });
});
