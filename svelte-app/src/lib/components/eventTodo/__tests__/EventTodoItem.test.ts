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
 *  - bascule de statut (tâches « avant » seulement) : updateTodo status done,
 *    et retour à todo depuis une tâche faite
 *  - volontariat (relation multi-valuée) : « M'inscrire » ajoute l'utilisateur
 *    courant aux assignés sans écraser les autres, « me désinscrire » le retire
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
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";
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

function buttonByTitle(target: HTMLElement, title: string): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `button[title="${title}"]`,
  );
  if (!button) throw new Error(`Bouton « ${title} » introuvable`);
  return button;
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
    expect(target.textContent).toContain("Pendant l'événement");
    expect(target.textContent).toContain("Alex");
    expect(target.textContent).toContain("Marion");
    expect(target.textContent).toMatch(/2\/2/);
  });

  it("sans assigné : aucun nom d'assigné, compteur à zéro", () => {
    const { target } = mountItem({ assignedTo: null });

    expect(target.textContent).not.toContain("Marion");
    expect(target.textContent).not.toContain("Alex");
    expect(target.textContent).toMatch(/0\/2/);
  });

  it("tâche faite : la bascule renvoie vers « à faire »", async () => {
    const { target } = mountItem({ status: "done", taskOn: "beforeEvent" });

    buttonByTitle(target, "Marquer à faire").click();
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

    buttonByTitle(target, "Marquer fait").click();
    await vi.waitFor(() => {
      expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
        TEST_EVENT_ID,
        "todo000000001",
        { status: "done" },
      );
    });
  });

  it("les tâches « pendant » n'ont pas de bascule de statut", () => {
    const { target } = mountItem({ taskOn: "onEvent" });

    expect(queryByText(target, "button", "Fait ?")).toBeNull();
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
  });

  it("« M'inscrire » ajoute l'utilisateur courant à assignedTo", async () => {
    const { target } = mountItem({ assignedTo: null });

    buttonByTitle(target, "Me porter volontaire pour cette tâche").click();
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

  it("« me désinscrire » retire l'utilisateur (null quand il était seul)", async () => {
    const { target } = mountItem({ assignedTo: ["user0000000001"] });

    buttonByTitle(target, "Quitter cette tâche").click();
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

    buttonByTitle(target, "Me porter volontaire pour cette tâche").click();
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

  it("« me désinscrire » ne retire que l'utilisateur courant", async () => {
    const { target } = mountItem({
      assignedTo: ["user0000000001", "user0000000002"],
    });

    buttonByTitle(target, "Quitter cette tâche").click();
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

    buttonByTitle(target, "Modifier la tâche").click();

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit.mock.calls[0][0]).toMatchObject({
      id: "todo000000001",
      taskName: "Préparer la salle",
    });
  });

  it("désactivé : la bascule de statut est neutralisée", () => {
    const { target } = mountItem({ taskOn: "beforeEvent" }, { disabled: true });

    expect(buttonByTitle(target, "Marquer fait").disabled).toBe(true);
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
  });
});
