/**
 * @vitest-environment jsdom
 */

/**
 * EventTodoModal — création, édition en série et édition d'une tâche
 * (docs/svelte-app-testing.md, W/V).
 *
 * Seam : vraie modale montée en jsdom ; `eventTodosStore` est remplacé par
 * des espions — le contrat du composant est l'appel store (arguments exacts),
 * les toasts et la fermeture ; le write path du store est couvert par les
 * tests store (`EventTodosStore.test.ts`).
 *
 * Contrats épinglés :
 *  - édition : le formulaire est prérempli de la tâche (échéance tronquée au
 *    jour, assignés rechargés) ; « Mettre à jour » appelle updateTodo avec
 *    les champs saisis (assignedTo vide → null), toast succès, fermeture
 *  - création : titre requis (warning, zéro write) ; « Créer la tâche »
 *    appelle addTodo avec le statut initial `todo` et referme
 *  - « Sauvegarder & Créer » : crée sans fermer, formulaire remis à zéro
 *  - cohérence échéance/moment : moment non précisé par défaut (échéance
 *    libre, non bornée) ; bornes min/max seulement si un moment est
 *    choisi ; changer de moment vide une échéance devenue incohérente ;
 *    une échéance legacy incohérente bloque la sauvegarde
 *  - onglet « Listes prédéfinies » : 10 tâches précochées sur 13 (les
 *    « après » ne le sont pas) ; la validation envoie uniquement les
 *    cochées ; tout décocher → avertissement, zéro write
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
import { presence } from "$lib/db-sync/presence";
import EventTodoModal from "../EventTodoModal.svelte";
import {
  modalDialog,
  expectModalClosed,
} from "$lib/test/__tests__/modal-harness";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  getByText,
} from "$lib/test/mount-svelte";
import type { EventTodo } from "$lib/types/events";

const TEST_EVENT_ID = "event000000001";

function makeTodo(overrides: Partial<EventTodo> = {}): EventTodo {
  return {
    id: "todo000000001",
    taskName: "Acheter du pain",
    taskDescription: "Deux baguettes",
    dueDate: "2026-10-20T08:00:00.000Z",
    priority: "medium",
    status: "todo",
    taskOn: "beforeEvent",
    requiredPeopleNb: 2,
    assignedTo: ["user0000000001"],
    ...overrides,
  };
}

function mountModal(
  props: Partial<{
    todoToEdit: EventTodo | null;
    contributors: unknown[];
    eventStartDay: string;
    eventEndDay: string;
  }> = {},
) {
  const onClose = vi.fn();
  const holder = bindableProps({
    open: true,
    eventId: TEST_EVENT_ID,
    todoToEdit: props.todoToEdit ?? null,
    contributors: props.contributors ?? [],
    ...(props.eventStartDay !== undefined
      ? { eventStartDay: props.eventStartDay }
      : {}),
    ...(props.eventEndDay !== undefined
      ? { eventEndDay: props.eventEndDay }
      : {}),
    onClose,
  });
  // Le test attend que onClose ferme réellement la modale — le patron du
  // lot 3 : le handler du holder bascule la prop, sinon elle reste ouverte.
  const anyHolder = holder as unknown as {
    open: boolean;
    onClose: () => void;
  };
  anyHolder.onClose = () => {
    onClose();
    anyHolder.open = false;
  };
  const target = mountSvelte(EventTodoModal, holder as never);
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return { target, holder };
}

function titleInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[placeholder^="Ex:"]',
  );
  if (!input) throw new Error("Champ titre introuvable");
  return input;
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  eventTodosStoreMock.updateTodo.mockClear();
  eventTodosStoreMock.addTodo.mockClear();
  eventTodosStoreMock.addTodos.mockClear();
});
afterEach(() => cleanupSvelte());

describe("EventTodoModal — édition", () => {
  it("préremplit le formulaire de la tâche (échéance au jour, assignés)", () => {
    const { target } = mountModal({ todoToEdit: makeTodo() });

    expect(titleInput(target).value).toBe("Acheter du pain");
    expect(target.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "Deux baguettes",
    );
    expect(target.querySelector<HTMLSelectElement>("select")?.value).toBe(
      "beforeEvent",
    );
    expect(
      target.querySelector<HTMLInputElement>('input[type="number"]')?.value,
    ).toBe("2");
    expect(
      target.querySelector<HTMLInputElement>('input[type="date"]')?.value,
    ).toBe("2026-10-20");
    // Assigné courant rechargé : compteur 1/2, badge « Manque » (1 sur 2)
    expect(target.textContent).toContain("Assignation (1/2)");
    expect(target.textContent).toContain("Manque 1 pers.");
    // Pas d'onglets en édition
    expect(target.querySelector('[role="tablist"]')).toBeNull();
  });

  it("« Mettre à jour » appelle updateTodo avec les champs saisis, toast, fermeture", async () => {
    const todo = makeTodo();
    const { target } = mountModal({ todoToEdit: todo });

    setInputValue(titleInput(target), "Acheter du pain complet");
    getByText(target, "button", "Mettre à jour").click();

    // Fin de chaîne d'abord : la fermeture prouve la résolution du store
    await expectModalClosed(target, "la modale d'édition");
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledTimes(1);
    expect(eventTodosStoreMock.updateTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      todo.id,
      expect.objectContaining({
        taskName: "Acheter du pain complet",
        taskOn: "beforeEvent",
        requiredPeopleNb: 2,
        dueDate: new Date("2026-10-20").toISOString(),
      }),
    );
    expect(toastStub.success).toHaveBeenCalledWith("Tâche mise à jour");
  });
});

describe("EventTodoModal — création individuelle", () => {
  it("titre vide : avertissement et zéro write", () => {
    const { target } = mountModal();

    getByText(target, "button", "Créer la tâche").click();

    expect(toastStub.warning).toHaveBeenCalledWith(
      "Le titre de la tâche est requis",
    );
    expect(eventTodosStoreMock.addTodo).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });

  it("« Créer la tâche » appelle addTodo (statut initial todo) et referme", async () => {
    const { target } = mountModal();

    setInputValue(titleInput(target), "Préparer la salle");
    getByText(target, "button", "Créer la tâche").click();

    await expectModalClosed(target, "la modale de création");
    expect(eventTodosStoreMock.addTodo).toHaveBeenCalledTimes(1);
    expect(eventTodosStoreMock.addTodo).toHaveBeenCalledWith(
      TEST_EVENT_ID,
      expect.objectContaining({
        taskName: "Préparer la salle",
        // Défaut : moment non précisé, pas de moment forcé.
        taskOn: null,
        requiredPeopleNb: 1,
        status: "todo",
      }),
      expect.anything(),
    );
    expect(toastStub.success).toHaveBeenCalledWith("Tâche créée");
  });

  it("« Sauvegarder & Créer » crée sans fermer et remet le formulaire à zéro", async () => {
    const { target } = mountModal();

    setInputValue(titleInput(target), "Tâche série 1");
    getByText(target, "button", "Sauvegarder & Créer").click();

    // Signal terminal d'abord (canon) : le toast prouve la fin de la chaîne
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith("Tâche créée");
    });
    expect(eventTodosStoreMock.addTodo).toHaveBeenCalledTimes(1);
    expect(modalDialog(target)).not.toBeNull();
    expect(titleInput(target).value).toBe("");
  });
});

describe("EventTodoModal — limites de longueur", () => {
  it("borne les champs aux max serveur PB (titre 250, description 2000)", () => {
    const { target } = mountModal();

    expect(titleInput(target).maxLength).toBe(250);
    expect(
      target.querySelector<HTMLTextAreaElement>("textarea")?.maxLength,
    ).toBe(2000);
  });

  it("titre trop long (valeur préexistante) : avertissement, zéro write", () => {
    const { target } = mountModal({
      todoToEdit: makeTodo({ taskName: "a".repeat(251) }),
    });

    getByText(target, "button", "Mettre à jour").click();

    expect(toastStub.warning).toHaveBeenCalledWith(
      "Le titre ne peut pas dépasser 250 caractères",
    );
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });

  it("description trop longue : avertissement, zéro write", () => {
    const { target } = mountModal({
      todoToEdit: makeTodo({ taskDescription: "a".repeat(2001) }),
    });

    getByText(target, "button", "Mettre à jour").click();

    expect(toastStub.warning).toHaveBeenCalledWith(
      "La description ne peut pas dépasser 2000 caractères",
    );
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });
});

describe("EventTodoModal — cohérence échéance / moment", () => {
  const EVENT_START = "2026-10-20";
  const EVENT_END = "2026-10-22";

  function dateInput(target: HTMLElement): HTMLInputElement {
    const input = target.querySelector<HTMLInputElement>('input[type="date"]');
    if (!input) throw new Error("Champ échéance introuvable");
    return input;
  }

  function momentSelect(target: HTMLElement): HTMLSelectElement {
    const select = target.querySelector<HTMLSelectElement>("select");
    if (!select) throw new Error("Sélecteur de moment introuvable");
    return select;
  }

  // setInputValue ne dispatch que `input` ; un select bindé écoute `change`.
  function setMoment(target: HTMLElement, value: string): void {
    const select = momentSelect(target);
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
  }

  it("borne l'échéance seulement si un moment est choisi (min/max), aide visible", () => {
    const { target } = mountModal({
      eventStartDay: EVENT_START,
      eventEndDay: EVENT_END,
    });

    // Défaut : moment non précisé → échéance libre, aucune borne.
    expect(dateInput(target).min).toBe("");
    expect(dateInput(target).max).toBe("");

    setMoment(target, "onEvent");
    expect(dateInput(target).min).toBe(EVENT_START);
    expect(dateInput(target).max).toBe(EVENT_END);
    expect(target.textContent).toContain("Du 20 oct. au 22 oct.");

    setMoment(target, "beforeEvent");
    expect(dateInput(target).min).toBe("");
    expect(dateInput(target).max).toBe(EVENT_START);

    setMoment(target, "afterEvent");
    expect(dateInput(target).min).toBe(EVENT_END);
    expect(dateInput(target).max).toBe("");

    // Retour au non précisé : les bornes tombent, la date saisie survit.
    setInputValue(dateInput(target), "2026-10-25");
    setMoment(target, "");
    expect(dateInput(target).min).toBe("");
    expect(dateInput(target).max).toBe("");
    expect(dateInput(target).value).toBe("2026-10-25");
  });

  it("moment vide + échéance : l'aide annonce la colonne d'affichage", () => {
    const { target } = mountModal({
      eventStartDay: EVENT_START,
      eventEndDay: EVENT_END,
    });

    // 21 oct. tombe dans la fenêtre → affichée « Pendant l'événement ».
    setInputValue(dateInput(target), "2026-10-21");
    expect(target.textContent).toContain(
      "Affichée dans « Pendant l'événement »",
    );

    // Dernier jour de l'événement : pendant aussi.
    setInputValue(dateInput(target), EVENT_END);
    expect(target.textContent).toContain(
      "Affichée dans « Pendant l'événement »",
    );

    setInputValue(dateInput(target), "2026-10-25");
    expect(target.textContent).toContain("Affichée dans « Après l'événement »");
  });

  it("changer de Moment rend l'échéance incohérente : elle est vidée", () => {
    const { target } = mountModal({
      eventStartDay: EVENT_START,
      eventEndDay: EVENT_END,
    });

    setMoment(target, "onEvent");
    setInputValue(titleInput(target), "Préparer la salle");
    setInputValue(dateInput(target), "2026-10-21");
    expect(dateInput(target).value).toBe("2026-10-21");

    // 21 oct. est pendant l'événement, plus « avant » (≤ 20) : reset.
    setMoment(target, "beforeEvent");
    expect(dateInput(target).value).toBe("");
  });

  it("édition d'une tâche legacy incohérente : sauvegarde bloquée, zéro write", async () => {
    // beforeEvent échéance 20 oct. alors que l'événement commence le 19.
    const { target } = mountModal({
      todoToEdit: makeTodo({ dueDate: "2026-10-20T08:00:00.000Z" }),
      eventStartDay: "2026-10-19",
      eventEndDay: EVENT_END,
    });

    getByText(target, "button", "Mettre à jour").click();

    expect(toastStub.warning).toHaveBeenCalledWith(
      "Échéance incohérente avec le moment de la tâche",
    );
    expect(eventTodosStoreMock.updateTodo).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });

  it("sans dates d'événement : aucune borne, création inchangée", async () => {
    const { target } = mountModal();

    expect(dateInput(target).min).toBe("");
    expect(dateInput(target).max).toBe("");
    setInputValue(titleInput(target), "Préparer la salle");
    setInputValue(dateInput(target), "2026-10-21");
    getByText(target, "button", "Créer la tâche").click();

    await expectModalClosed(target, "la modale de création sans bornes");
    expect(eventTodosStoreMock.addTodo).toHaveBeenCalledTimes(1);
  });
});

describe("EventTodoModal — listes prédéfinies", () => {
  function openBulkTab(target: HTMLElement): void {
    getByText(target, "button", "Listes prédéfinies").click();
    flushSync();
  }

  it("propose 10 tâches précochées sur 13 ; la validation n'envoie que les cochées", async () => {
    const { target } = mountModal();
    openBulkTab(target);

    expect(target.textContent).toContain("Non précisé (2/2)");
    expect(target.textContent).toContain("Avant l'événement (4/4)");
    expect(target.textContent).toContain("Pendant l'événement (4/4)");
    expect(target.textContent).toContain("Après l'événement (0/3)");

    // Décocher la première tâche (non précisé)
    const boxes = target.querySelectorAll<HTMLInputElement>(
      ".collapse-content .checkbox-primary",
    );
    expect(boxes).toHaveLength(13);
    boxes[0].click();
    flushSync();

    expect(target.textContent).toContain("Non précisé (1/2)");
    getByText(target, "button", "Créer les tâches sélectionnées").click();

    // Signal terminal d'abord (canon) : le toast prouve la fin de la chaîne
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalledWith("9 tâche(s) créée(s)");
    });
    expect(eventTodosStoreMock.addTodos).toHaveBeenCalledTimes(1);
    const created = eventTodosStoreMock.addTodos.mock
      .calls[0][1] as EventTodo[];
    expect(created).toHaveLength(9);
    expect(created.every((t) => t.status === "todo")).toBe(true);
    expect(created.some((t) => t.taskOn === "afterEvent")).toBe(false);
    // Le groupe non précisé crée des tâches sans moment.
    expect(created.some((t) => t.taskOn === null)).toBe(true);
  });

  it("tout décocher : avertissement et zéro write", async () => {
    const { target } = mountModal();
    openBulkTab(target);

    const boxes = target.querySelectorAll<HTMLInputElement>(
      ".collapse-content .checkbox-primary",
    );
    for (const box of Array.from(boxes)) {
      if (box.checked) box.click();
    }
    flushSync();

    getByText(target, "button", "Créer les tâches sélectionnées").click();

    await vi.waitFor(() => {
      expect(toastStub.warning).toHaveBeenCalledWith(
        "Sélectionnez au moins une tâche",
      );
    });
    expect(eventTodosStoreMock.addTodos).not.toHaveBeenCalled();
  });

  it("hors ligne : la création en série est refusée avec le message, sans write", async () => {
    presence.recordNetwork(false);

    try {
      const { target } = mountModal();
      openBulkTab(target);

      getByText(target, "button", "Créer les tâches sélectionnées").click();

      await vi.waitFor(() => {
        expect(toastStub.warning).toHaveBeenCalledWith(
          "Connexion requise pour enregistrer",
          { autoCloseDelay: 3000 },
        );
      });
      expect(eventTodosStoreMock.addTodos).not.toHaveBeenCalled();
      expect(modalDialog(target)).not.toBeNull();
    } finally {
      presence.reset();
    }
  });
});
