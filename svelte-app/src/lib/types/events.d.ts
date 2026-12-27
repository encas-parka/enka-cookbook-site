/**
 * Types spécifiques pour la gestion des événements (collection 'events')
 *
 * Les champs contributors et meals sont stockés en JSON dans PocketBase.
 * Les todos vivent dans la collection `event_todos` : le champ
 * JSON `events.todos` est gelé côté serveur et n'est plus lu ni écrit par
 * l'app. Les types ci-dessous décrivent les structures parsées côté client.
 */

import type { Main } from "./pb";
import type {
  EventsStatusOptions,
  EventTodosPriorityOptions,
  EventTodosStatusOptions,
  RecipesTypeROptions,
} from "./pb-generated";
import type { RecipeIngredient } from "./recipes.types";

// Re-export select types from pb-generated (single source of truth)
export type {
  EventTodosPriorityOptions as EventTodoPriority,
  EventTodosStatusOptions as EventTodoStatus,
} from "./pb-generated";

// EventTodoTaskOn: not a PB select field — kept as local type
export type EventTodoTaskOn = "beforeEvent" | "onEvent" | "afterEvent";

// =============================================================================
// EVENT STATUS (PB + client-side)
// =============================================================================

/**
 * Statut possible d'un événement
 * - "local" : Événement de démonstration en mode local (sans backend)
 * - Les autres statuts viennent de EventsStatusOptions (PB select field)
 */
export type EventStatus = EventsStatusOptions | "local";

// =============================================================================
// JSON STRUCTURES — parsed from PocketBase JSON fields
// =============================================================================

/** Contributeur d'événement (stocké dans contributors JSON) */
export interface EventContributor {
  id: string;
  email?: string;
  name?: string;
  status: "invited" | "accepted" | "declined";
  invitedAt: string;
  respondedAt?: string;
  teamId?: string;
  isKTeamMember?: boolean;
}

/**
 * Équipe dont la page publique affiche l'événement (snapshot JSON
 * `events.publicTeams`). L'`id` porte la sémantique ; le `name` est un
 * instantané forcé côté serveur depuis le record `teams`, affiché en badge à
 * tous les participants de l'événement.
 */
export interface EventPublicTeam {
  id: string;
  name: string;
}

/** Repas dans un événement (stocké dans meals JSON) */
export interface EventMeal {
  id?: string; // UUID pour le tracking UI
  date: string; // DateTime ISO 8601 complet
  guests: number;
  recipes: EventMealRecipe[];
}

/**
 * Ajustement d'ingrédient d'une recette pour une occurrence de repas :
 * substituer une ligne par un snapshot du catalogue, ou l'écarter.
 * La recette source n'est jamais modifiée.
 */
export type MealIngredientAdjustment =
  | {
      /** Référence d'origine : clé de la ligne ajustée, survit aux réordonnances. */
      ref: string;
      mode: "substituted";
      /** Snapshot complet du remplaçant, même forme qu'une ligne de recette. */
      replacement: RecipeIngredient;
      /** Écrit par l'ajusteur, lu par les cuistots du repas. */
      note?: string;
    }
  | {
      ref: string;
      mode: "omitted";
      /** Écrit par l'ajusteur, lu par les cuistots du repas. */
      note?: string;
    };

/** Recette dans un repas d'événement */
export interface EventMealRecipe {
  recipeUuid: string;
  plates: number;
  typeR: RecipesTypeROptions;
  hasOwnPlatesNb?: boolean;
  locked?: boolean;
  /** Ajustements des ingrédients pour ce repas — au plus un par ref de ligne. */
  adjustments?: MealIngredientAdjustment[];
}

/** Todo d'un événement — type UI de la collection `event_todos`. */
export interface EventTodo {
  id: string;
  taskName: string;
  taskDescription: string | null;
  dueDate: string | null;
  priority: EventTodosPriorityOptions | null;
  status: EventTodosStatusOptions | null;
  taskOn: EventTodoTaskOn | null;
  requiredPeopleNb: number;
  assignedTo: string[] | null;
}

// =============================================================================
// TYPES ENRICHIS
// =============================================================================

/** Événement enrichi avec les données JSON parsées */
export interface EnrichedEvent extends Omit<
  Main,
  "meals" | "contributors" | "todos" | "status"
> {
  meals: EventMeal[];
  contributors: EventContributor[];
  teams?: string[];
  status: EventStatus;
}

// =============================================================================
// CRÉATION / UPDATE
// =============================================================================

/** Données pour créer un événement */
export interface CreateEventData {
  name: string;
  description?: string;
  dateStart: string | null;
  dateEnd: string | null;
  meals?: EventMeal[];
  teams?: string[];
  contributors?: EventContributor[];
  status?: EventStatus;
}

/** Données pour mettre à jour un événement */
export interface UpdateEventData {
  updated?: Date;
  name?: string;
  description?: string;
  minContrib?: number;
  dateStart?: string | null;
  dateEnd?: string | null;
  meals?: EventMeal[];
  teams?: string[];
  contributors?: EventContributor[];
  guestUsers?: string[];
  status?: EventStatus;
  listedPublicly?: boolean;
  publicDescription?: string;
  publicDateStart?: string | null;
  publicDateEnd?: string | null;
  publicLocation?: string;
  /** Opt-in par équipe : snapshot `{ id, name }` (nom forcé serveur). */
  publicTeams?: EventPublicTeam[];
}
