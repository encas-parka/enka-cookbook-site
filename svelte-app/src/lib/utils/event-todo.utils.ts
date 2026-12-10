/**
 * Utilitaires pour EventTodo
 * Parsing et validation des priorités, statuts et échéances.
 *
 * Les todos vivent dans la collection `event_todos`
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
import { todayInputDate, toInputDate } from "./date-helpers";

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
 * Ramène `taskOn` sur les 3 moments connus, ou `null` quand il n'est pas
 * précisé (vide, inconnu) : le moment non précisé est un état de
 * première classe (tâche transversale), pas une erreur à masquer.
 */
export function normalizeTaskOn(
  value: string | null | undefined,
): EventTodoTaskOn | null {
  return value && KNOWN_TASK_ON.has(value) ? (value as EventTodoTaskOn) : null;
}

/**
 * Fenêtre d'échéance cohérente avec le moment d'une tâche, en journées
 * locales `YYYY-MM-DD` (comparaison lexicale, bornes incluses) : avant ≤
 * début de l'événement, pendant dans [début, fin], après ≥ fin (début
 * possible le dernier jour). Une borne absente (date d'événement inconnue)
 * ne contraint pas. Source unique de l'invariant `taskOn` ↔ `dueDate`,
 * consommée par la modale de tâche (min/max, validation) et les tests.
 * Moment non précisé : fenêtre vide, l'échéance est libre.
 */
export interface DueDateWindow {
  min?: string;
  max?: string;
}

export function dueDateWindow(
  taskOn: string | null | undefined,
  eventStartDay?: string | null,
  eventEndDay?: string | null,
): DueDateWindow {
  const start = eventStartDay || undefined;
  const end = eventEndDay || undefined;
  const moment = normalizeTaskOn(taskOn);
  if (!moment) return {};
  switch (moment) {
    case EventTodosTaskOnOptions.beforeEvent:
      return start ? { max: start } : {};
    case EventTodosTaskOnOptions.afterEvent:
      return end ? { min: end } : {};
    default:
      return {
        ...(start ? { min: start } : {}),
        ...(end ? { max: end } : {}),
      };
  }
}

/**
 * Une échéance vide reste cohérente (champ optionnel) ; sinon elle doit
 * tenir dans la fenêtre du moment. Les données legacy hors fenêtre sont
 * détectées ici, pas réparées : la modale bloque leur sauvegarde.
 */
export function isDueDateCoherent(
  taskOn: string | null | undefined,
  dueDateDay: string | null | undefined,
  eventStartDay?: string | null,
  eventEndDay?: string | null,
): boolean {
  if (!dueDateDay) return true;
  const { min, max } = dueDateWindow(taskOn, eventStartDay, eventEndDay);
  if (min && dueDateDay < min) return false;
  if (max && dueDateDay > max) return false;
  return true;
}

/**
 * Une tâche ne se marque « fait » qu'à partir du moment où elle peut
 * exister : avant n'importe quand, pendant dès le jour de début,
 * après dès le jour de fin. Moment non précisé ou date d'événement
 * absente : pas de gate. Le gate suit le moment stocké, jamais la
 * colonne dérivée d'affichage (`taskColumnFor`).
 */
export function canMarkDone(
  taskOn: string | null | undefined,
  eventStartDay?: string | null,
  eventEndDay?: string | null,
  todayDay: string = todayInputDate(),
): boolean {
  const moment = normalizeTaskOn(taskOn);
  if (!moment) return true;
  switch (moment) {
    case EventTodosTaskOnOptions.beforeEvent:
      return true;
    case EventTodosTaskOnOptions.afterEvent:
      return !eventEndDay || todayDay >= eventEndDay;
    default:
      return !eventStartDay || todayDay >= eventStartDay;
  }
}

/**
 * Colonne d'affichage d'une tâche : son moment stocké s'il existe, sinon
 * la colonne que son échéance désigne (les jours de l'événement, bornes
 * incluses, sont « pendant »). Sans moment ni échéance exploitable — ou
 * sans fenêtre d'événement pour classer — elle tombe en « non précisé ».
 * Dérivation d'affichage seulement : elle ne contraint ni échéance
 * (fenêtre vide) ni « fait » (`canMarkDone` suit le moment stocké).
 */
export type TaskColumnKey = EventTodoTaskOn | "unspecified";

export const TASK_COLUMN_LABELS: Record<TaskColumnKey, string> = {
  unspecified: "Non précisé",
  ...TASK_ON_LABELS,
};

/** Ordre d'affichage : non précisé d'abord, puis les trois moments. */
export const TASK_COLUMN_ORDER: readonly TaskColumnKey[] = [
  "unspecified",
  EventTodosTaskOnOptions.beforeEvent,
  EventTodosTaskOnOptions.onEvent,
  EventTodosTaskOnOptions.afterEvent,
];

export function taskColumnFor(
  taskOn: string | null | undefined,
  dueDate: string | null | undefined,
  eventStartDay?: string | null,
  eventEndDay?: string | null,
): TaskColumnKey {
  const moment = normalizeTaskOn(taskOn);
  if (moment) return moment;
  const day = toInputDate(dueDate);
  const start = eventStartDay || undefined;
  const end = eventEndDay || undefined;
  if (!day || (!start && !end)) return "unspecified";
  if (start && day < start) return EventTodosTaskOnOptions.beforeEvent;
  if (end && day > end) return EventTodosTaskOnOptions.afterEvent;
  return EventTodosTaskOnOptions.onEvent;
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
 * État calendaire d'une échéance par rapport à `now` (jours locaux, pas
 * d'heures) : une échéance à 8 h le jour même n'est pas « en retard ».
 * `none` couvre l'absence d'échéance et les tâches terminées — un retard
 * ne se signale que sur du reste-à-faire. Source unique pour l'affichage
 * de la carte et le filtre « en retard » de la liste.
 */
export type DeadlineState =
  "none" | "overdue" | "today" | "tomorrow" | "future";

function startOfLocalDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

export function deadlineState(
  todo: EventTodo,
  now: Date = new Date(),
): DeadlineState {
  if (!todo.dueDate || isTodoCompleted(todo)) return "none";
  const due = new Date(todo.dueDate);
  if (Number.isNaN(due.getTime())) return "none";
  const diffDays = Math.round(
    (startOfLocalDay(due) - startOfLocalDay(now)) / 86_400_000,
  );
  if (diffDays < 0) return "overdue";
  if (diffDays === 0) return "today";
  if (diffDays === 1) return "tomorrow";
  return "future";
}

/**
 * Vérifie si un todo est en retard (échéance avant aujourd'hui, non terminé)
 */
export function isTodoOverdue(
  todo: EventTodo,
  now: Date = new Date(),
): boolean {
  return deadlineState(todo, now) === "overdue";
}

/**
 * Vérifie si l'effectif assigné est sous le requis (hors statut : le
 * « à compléter » de la liste exclut en plus les terminées).
 */
export function isTodoUnderstaffed(todo: EventTodo): boolean {
  const assignedNb = Array.isArray(todo.assignedTo)
    ? todo.assignedTo.length
    : 0;
  return assignedNb < (todo.requiredPeopleNb || 1);
}

/**
 * Calcule le pourcentage de complétion d'une liste de todos
 */
export function calculateCompletionPercentage(todos: EventTodo[]): number {
  if (todos.length === 0) return 0;

  const completed = todos.filter(isTodoCompleted).length;
  return Math.round((completed / todos.length) * 100);
}
