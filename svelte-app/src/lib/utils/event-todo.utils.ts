/**
 * Utilitaires pour EventTodo
 * Parsing et validation des priorités, statuts et échéances.
 *
 * Depuis le ticket 13, les todos vivent dans la collection `event_todos`
 * (un record par tâche, `EventTodosStore` côté client) : le champ JSON
 * `events.todos` est gelé et n'est plus lu ni écrit. Ce module reste
 * purement fonctionnel (aucun accès store ni réseau) — les helpers de
 * priorité/statut servent à l'UI et aux tests.
 */

import type {
  EventTodo,
  EventTodoPriority,
  EventTodoStatus,
  EventTodoTaskOn,
} from "$lib/types/events";
// Valeurs runtime : les enums PB sont générés en `const` dans pb-generated
// (events.d.ts n'expose que les types — pas de module runtime).
import {
  EventTodosPriorityOptions,
  EventTodosStatusOptions,
  EventTodosTaskOnOptions,
} from "$lib/types/pb-generated";

/** Libellés des moments d'une tâche, dans l'ordre d'affichage des colonnes. */
export const TASK_ON_LABELS: Record<EventTodoTaskOn, string> = {
  [EventTodosTaskOnOptions.beforeEvent]: "Avant l'événement",
  [EventTodosTaskOnOptions.onEvent]: "Pendant l'événement",
  [EventTodosTaskOnOptions.afterEvent]: "Après l'événement",
};

/** Ordre canonique des moments (colonnes, tri). */
export const TASK_ON_ORDER: readonly EventTodoTaskOn[] = [
  EventTodosTaskOnOptions.beforeEvent,
  EventTodosTaskOnOptions.onEvent,
  EventTodosTaskOnOptions.afterEvent,
];

const KNOWN_TASK_ON: ReadonlySet<string> = new Set(TASK_ON_ORDER);

/**
 * Ramène toute valeur de `taskOn` sur les 3 moments connus, `onEvent` par
 * défaut — le même défaut que le formulaire. Filet de lecture : une ligne
 * importée à vide (ou un cache local périmé) reste affichée au lieu de
 * disparaître de la vue groupée.
 */
export function normalizeTaskOn(
  value: string | null | undefined,
): EventTodoTaskOn {
  return value && KNOWN_TASK_ON.has(value)
    ? (value as EventTodoTaskOn)
    : EventTodosTaskOnOptions.onEvent;
}

/**
 * Parse et valide la priorité d'un todo
 * @param priority - La priorité à valider
 * @returns La priorité validée ou "medium" par défaut
 */
export function parseEventTodoPriority(
  priority: string | undefined,
): EventTodoPriority {
  const validPriorities: EventTodoPriority[] = [
    EventTodosPriorityOptions.high,
    EventTodosPriorityOptions.medium,
    EventTodosPriorityOptions.low,
  ];

  if (priority && validPriorities.includes(priority as EventTodoPriority)) {
    return priority as EventTodoPriority;
  }

  console.warn(
    `[event-todo.utils] Priority invalide: ${priority}, utilisation de "medium"`,
  );
  return EventTodosPriorityOptions.medium; // Valeur par défaut
}

/**
 * Ordre de tri pour les priorités (utilisé dans le store)
 */
export const PRIORITY_ORDER: Record<EventTodoPriority, number> = {
  [EventTodosPriorityOptions.high]: 3,
  [EventTodosPriorityOptions.medium]: 2,
  [EventTodosPriorityOptions.low]: 1,
};

/**
 * Formate le nom de la priorité pour l'affichage
 */
export function formatPriority(priority: EventTodoPriority): string {
  const labels: Record<EventTodoPriority, string> = {
    [EventTodosPriorityOptions.high]: "Haute",
    [EventTodosPriorityOptions.medium]: "Moyenne",
    [EventTodosPriorityOptions.low]: "Basse",
  };

  return labels[priority] || priority;
}

/**
 * Vérifie si un todo est complété
 */
export function isTodoCompleted(todo: EventTodo): boolean {
  return todo.status === EventTodosStatusOptions.done;
}

/**
 * Vérifie si un todo est en retard
 */
export function isTodoOverdue(todo: EventTodo): boolean {
  if (!todo.dueDate || todo.status === EventTodosStatusOptions.done) {
    return false;
  }

  return new Date(todo.dueDate) < new Date();
}

/**
 * Calcule le pourcentage de complétion d'une liste de todos
 */
export function calculateCompletionPercentage(todos: EventTodo[]): number {
  if (todos.length === 0) return 0;

  const completed = todos.filter(isTodoCompleted).length;
  return Math.round((completed / todos.length) * 100);
}
