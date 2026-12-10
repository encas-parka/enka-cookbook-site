import { describe, it, expect } from "vitest";
import {
  parseEventTodoPriority,
  PRIORITY_ORDER,
  formatPriority,
  isTodoCompleted,
  isTodoOverdue,
  deadlineState,
  isTodoUnderstaffed,
  calculateCompletionPercentage,
  normalizeTaskOn,
  TASK_ON_LABELS,
  TASK_ON_ORDER,
  dueDateWindow,
  isDueDateCoherent,
  canMarkDone,
  taskColumnFor,
} from "../event-todo.utils";
import type { EventTodo } from "$lib/types/events";

// Les valeurs runtime des enums PB sont la source de vérité côté client
// (les colonnes de `event_todos` sont typées dans pb-generated.ts).
// Ce fichier charge le module au top-level : si les enums sont importés
// comme types au lieu de valeurs, PRIORITY_ORDER explose à l'import.
import {
  EventTodosPriorityOptions,
  EventTodosStatusOptions,
} from "$lib/types/pb-generated";

function makeTodo(overrides: Partial<EventTodo> = {}): EventTodo {
  return {
    id: "t1",
    taskName: "Une tâche",
    taskDescription: null,
    dueDate: null,
    priority: null,
    status: null,
    taskOn: null,
    requiredPeopleNb: 0,
    assignedTo: null,
    ...overrides,
  };
}

describe("event-todo.utils — valeurs runtime des enums", () => {
  it("expose les valeurs PB attendues (shape JSON écrit par le client)", () => {
    expect(EventTodosPriorityOptions).toEqual({
      low: "low",
      medium: "medium",
      high: "high",
    });
    expect(EventTodosStatusOptions.done).toBe("done");
  });
});

describe("parseEventTodoPriority", () => {
  it("accepte les priorités valides", () => {
    expect(parseEventTodoPriority("high")).toBe("high");
    expect(parseEventTodoPriority("medium")).toBe("medium");
    expect(parseEventTodoPriority("low")).toBe("low");
  });

  it("retombe sur medium pour une valeur inconnue ou absente", () => {
    expect(parseEventTodoPriority("urgent")).toBe("medium");
    expect(parseEventTodoPriority(undefined)).toBe("medium");
  });
});

describe("PRIORITY_ORDER", () => {
  it("classe high > medium > low", () => {
    expect(PRIORITY_ORDER["high"]).toBeGreaterThan(PRIORITY_ORDER["medium"]);
    expect(PRIORITY_ORDER["medium"]).toBeGreaterThan(PRIORITY_ORDER["low"]);
  });
});

describe("formatPriority", () => {
  it("traduit les priorités en libellés français", () => {
    expect(formatPriority("high")).toBe("Haute");
    expect(formatPriority("medium")).toBe("Moyenne");
    expect(formatPriority("low")).toBe("Basse");
  });
});

describe("isTodoCompleted / isTodoOverdue", () => {
  it("détecte un todo terminé via le statut done", () => {
    expect(isTodoCompleted(makeTodo({ status: "done" }))).toBe(true);
    expect(isTodoCompleted(makeTodo({ status: "todo" }))).toBe(false);
  });

  it("détecte un todo en retard (dueDate passée, non terminé)", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(isTodoOverdue(makeTodo({ dueDate: past, status: "todo" }))).toBe(
      true,
    );
    expect(isTodoOverdue(makeTodo({ dueDate: future, status: "todo" }))).toBe(
      false,
    );
  });

  it("ignore les retards pour un todo terminé ou sans échéance", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(isTodoOverdue(makeTodo({ dueDate: past, status: "done" }))).toBe(
      false,
    );
    expect(isTodoOverdue(makeTodo({ dueDate: null, status: "todo" }))).toBe(
      false,
    );
  });
});

describe("deadlineState / isTodoUnderstaffed", () => {
  // 12 mars 2026, 15 h locale — `now` injecté, aucun flake de minuit.
  const now = new Date(2026, 2, 12, 15, 0, 0);
  const localISO = (day: number, hour = 12) =>
    new Date(2026, 2, day, hour).toISOString();

  it("classe par jour calendaire : retard, aujourd'hui, demain, futur", () => {
    expect(deadlineState(makeTodo({ dueDate: localISO(11) }), now)).toBe(
      "overdue",
    );
    // Même jour à 8 h (avant `now`) : pas un retard, c'est « aujourd'hui ».
    expect(deadlineState(makeTodo({ dueDate: localISO(12, 8) }), now)).toBe(
      "today",
    );
    expect(deadlineState(makeTodo({ dueDate: localISO(13) }), now)).toBe(
      "tomorrow",
    );
    expect(deadlineState(makeTodo({ dueDate: localISO(20) }), now)).toBe(
      "future",
    );
  });

  it("aucun état pour une terminée ou sans échéance", () => {
    expect(
      deadlineState(makeTodo({ dueDate: localISO(11), status: "done" }), now),
    ).toBe("none");
    expect(deadlineState(makeTodo({ dueDate: null }), now)).toBe("none");
    expect(isTodoOverdue(makeTodo({ dueDate: localISO(12, 8) }), now)).toBe(
      false,
    );
  });

  it("effectif : sous le requis, requis absent = 1", () => {
    expect(
      isTodoUnderstaffed(makeTodo({ requiredPeopleNb: 2, assignedTo: ["a"] })),
    ).toBe(true);
    expect(
      isTodoUnderstaffed(
        makeTodo({ requiredPeopleNb: 2, assignedTo: ["a", "b"] }),
      ),
    ).toBe(false);
    expect(isTodoUnderstaffed(makeTodo({ requiredPeopleNb: 0 }))).toBe(true);
    expect(
      isTodoUnderstaffed(makeTodo({ requiredPeopleNb: 0, assignedTo: ["a"] })),
    ).toBe(false);
  });
});

describe("calculateCompletionPercentage", () => {
  it("retourne 0 pour une liste vide", () => {
    expect(calculateCompletionPercentage([])).toBe(0);
  });

  it("calcule le pourcentage de todos terminés", () => {
    const todos = [
      makeTodo({ id: "a", status: "done" }),
      makeTodo({ id: "b", status: "done" }),
      makeTodo({ id: "c", status: "todo" }),
    ];
    expect(calculateCompletionPercentage(todos)).toBe(67);
  });
});

describe("normalizeTaskOn — filet de lecture", () => {
  it("conserve les trois moments connus", () => {
    for (const value of TASK_ON_ORDER) {
      expect(normalizeTaskOn(value)).toBe(value);
      expect(TASK_ON_LABELS[value]).toBeTruthy();
    }
  });

  it("ramène vide, null et valeur inconnue à null (moment non précisé)", () => {
    expect(normalizeTaskOn("")).toBeNull();
    expect(normalizeTaskOn(null)).toBeNull();
    expect(normalizeTaskOn(undefined)).toBeNull();
    expect(normalizeTaskOn("legacyMoment")).toBeNull();
  });
});

describe("dueDateWindow / isDueDateCoherent", () => {
  // Fenêtre d'événement : 10 → 12 mars 2026 (journées YYYY-MM-DD).
  const start = "2026-03-10";
  const end = "2026-03-12";

  it("borne selon le moment, bornes incluses des deux côtés", () => {
    expect(dueDateWindow("beforeEvent", start, end)).toEqual({ max: start });
    expect(dueDateWindow("onEvent", start, end)).toEqual({
      min: start,
      max: end,
    });
    // Début possible le dernier jour : after ≥ date de fin, pas après.
    expect(dueDateWindow("afterEvent", start, end)).toEqual({ min: end });
    // Moment non précisé : aucune borne — l'échéance est libre.
    expect(dueDateWindow(null, start, end)).toEqual({});
    expect(dueDateWindow("", start, end)).toEqual({});
  });

  it("date d'événement absente : borne correspondante non contraignante", () => {
    expect(dueDateWindow("beforeEvent", undefined, end)).toEqual({});
    expect(dueDateWindow("onEvent", start, undefined)).toEqual({ min: start });
    expect(dueDateWindow("afterEvent", start, "")).toEqual({});
  });

  it("cohérence : avant ≤ début, pendant dans la fenêtre, après ≥ fin", () => {
    expect(isDueDateCoherent("beforeEvent", "2026-03-01", start, end)).toBe(
      true,
    );
    expect(isDueDateCoherent("beforeEvent", start, start, end)).toBe(true);
    expect(isDueDateCoherent("beforeEvent", "2026-03-11", start, end)).toBe(
      false,
    );

    expect(isDueDateCoherent("onEvent", "2026-03-09", start, end)).toBe(false);
    expect(isDueDateCoherent("onEvent", start, start, end)).toBe(true);
    expect(isDueDateCoherent("onEvent", end, start, end)).toBe(true);
    expect(isDueDateCoherent("onEvent", "2026-03-13", start, end)).toBe(false);

    expect(isDueDateCoherent("afterEvent", "2026-03-11", start, end)).toBe(
      false,
    );
    expect(isDueDateCoherent("afterEvent", end, start, end)).toBe(true);
    expect(isDueDateCoherent("afterEvent", "2026-03-20", start, end)).toBe(
      true,
    );
  });

  it("échéance vide ou bornes absentes : toujours cohérent", () => {
    expect(isDueDateCoherent("onEvent", "", start, end)).toBe(true);
    expect(isDueDateCoherent("onEvent", null, start, end)).toBe(true);
    expect(isDueDateCoherent("beforeEvent", "2026-03-20")).toBe(true);
    // Moment non précisé : toute échéance est cohérente.
    expect(isDueDateCoherent(null, "2026-03-20", start, end)).toBe(true);
  });
});

describe("canMarkDone", () => {
  const start = "2026-03-10";
  const end = "2026-03-12";

  it("avant : toujours marquable ; pendant : dès le début ; après : dès la fin", () => {
    expect(canMarkDone("beforeEvent", start, end, "2026-03-01")).toBe(true);
    expect(canMarkDone("onEvent", start, end, "2026-03-09")).toBe(false);
    expect(canMarkDone("onEvent", start, end, start)).toBe(true);
    expect(canMarkDone("afterEvent", start, end, "2026-03-11")).toBe(false);
    expect(canMarkDone("afterEvent", start, end, end)).toBe(true);
  });

  it("date d'événement absente : marquable", () => {
    expect(canMarkDone("onEvent", undefined, undefined, "2026-03-01")).toBe(
      true,
    );
  });

  it("moment non précisé : toujours marquable", () => {
    expect(canMarkDone(null, start, end, "2026-03-01")).toBe(true);
  });
});

describe("taskColumnFor — colonne d'affichage", () => {
  const start = "2026-03-10";
  const end = "2026-03-12";

  it("un moment stocké prime sur l'échéance", () => {
    expect(taskColumnFor("beforeEvent", "2026-03-20", start, end)).toBe(
      "beforeEvent",
    );
    expect(taskColumnFor("afterEvent", "2026-03-01", start, end)).toBe(
      "afterEvent",
    );
  });

  it("sans moment : l'échéance classe la carte, jours d'événement → pendant", () => {
    expect(taskColumnFor(null, "2026-03-09", start, end)).toBe("beforeEvent");
    // Bornes de l'événement : pendant (dueDate = endDate comprise).
    expect(taskColumnFor(null, start, start, end)).toBe("onEvent");
    expect(taskColumnFor(null, "2026-03-11", start, end)).toBe("onEvent");
    expect(taskColumnFor(null, end, start, end)).toBe("onEvent");
    expect(taskColumnFor(null, "2026-03-13", start, end)).toBe("afterEvent");
    // Datetime ISO complet accepté (extraction lexicale du jour).
    expect(taskColumnFor(null, "2026-03-13T08:00:00.000Z", start, end)).toBe(
      "afterEvent",
    );
  });

  it("sans moment ni échéance exploitable, ou fenêtre inconnue : non précisé", () => {
    expect(taskColumnFor(null, null, start, end)).toBe("unspecified");
    expect(taskColumnFor(null, "", start, end)).toBe("unspecified");
    expect(taskColumnFor(null, "2026-03-11")).toBe("unspecified");
  });

  it("fenêtre partielle : seul le côté connu peut classer avant/après", () => {
    expect(taskColumnFor(null, "2026-03-09", start, undefined)).toBe(
      "beforeEvent",
    );
    expect(taskColumnFor(null, "2026-03-20", start, undefined)).toBe("onEvent");
    expect(taskColumnFor(null, "2026-03-20", undefined, end)).toBe(
      "afterEvent",
    );
  });
});
