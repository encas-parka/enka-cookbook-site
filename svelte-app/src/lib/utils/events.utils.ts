import { nanoid } from "nanoid";
import { safeJsonArrayParse } from "./safe-operation";
import { addCalendarDays, toInputDate, todayInputDate } from "./date-helpers";
import type {
  EventMeal,
  EventContributor,
  EnrichedEvent,
} from "../types/events.d";
/**
 * Parse les meals d'un événement.
 *
 * Compatible Appwrite (string[] de JSON) et PocketBase (objets natifs).
 * Avec PocketBase, les champs JSON arrivent déjà parsés en objets.
 */
export function parseEventMeals(
  raw: (string | EventMeal)[] | null | undefined,
): EventMeal[] {
  if (!raw || !Array.isArray(raw)) return [];

  // PocketBase native JSON: already objects, no parsing needed
  if (raw.length > 0 && typeof raw[0] !== "string") {
    return raw as EventMeal[];
  }

  // Legacy Appwrite: JSON strings
  return safeJsonArrayParse(raw as string[], {
    context: "parseEventMeals",
    itemFallback: (mealStr, index) => {
      console.warn(
        `[parseEventMeals] Meal ${index} invalide, utilisation d'un fallback`,
        mealStr,
      );
      return {
        id: `unknown-${index}`,
        name: "Repas inconnu",
        date: new Date().toISOString(),
        guests: 1,
        recipes: [],
      };
    },
  });
}

/**
 * Parse les contributeurs d'un événement.
 *
 * Compatible Appwrite (string[] de JSON) et PocketBase (objets natifs).
 */
export function parseEventContributors(
  raw: (string | EventContributor)[] | null | undefined,
): EventContributor[] {
  if (!raw || !Array.isArray(raw)) return [];

  // PocketBase native JSON: already objects, no parsing needed
  if (raw.length > 0 && typeof raw[0] !== "string") {
    return raw as EventContributor[];
  }

  // Legacy Appwrite: JSON strings
  return safeJsonArrayParse(raw as string[], {
    context: "parseEventContributors",
    itemFallback: (contributorStr, index) => {
      console.warn(
        `[parseEventContributors] Contributor ${index} invalide, utilisation d'un fallback`,
        contributorStr,
      );
      return {
        id:
          typeof contributorStr === "string"
            ? contributorStr
            : `unknown-${index}`,
        status: "accepted" as const,
        invitedAt: new Date().toISOString(),
      };
    },
  });
}

/**
 * Liste unique et triée des dates d'un événement.
 *
 * Source de vérité : le champ JSON `date` (peuplé à l'écriture, dérivé des repas).
 * Retombe sur les dates des repas pour les records antérieurs où `date` est vide.
 * Sert à la fois côté lecture (affichage) et côté écriture (peuplement de `date`).
 */
export function getEventDates(event: {
  date?: unknown | null;
  meals?: Pick<EventMeal, "date">[] | null;
}): string[] {
  const stored = Array.isArray(event.date) ? event.date : [];
  const dates =
    stored.length > 0
      ? stored
      : (event.meals ?? []).map((m) => m.date).filter(Boolean);
  return [...new Set(dates)].sort();
}

/**
 * Événement « vivant » (proposition ou confirmé) dont la date de fin est
 * aujourd'hui ou plus tard. Sans `dateEnd`, l'événement n'a pas de fenêtre
 * exploitable : false.
 *
 * Comparaison sur la journée locale (`toInputDate`), pas sur l'instant : un
 * événement qui se termine aujourd'hui reste vivant toute la journée.
 */
export function isEventLiveOrUpcoming(
  event: Pick<EnrichedEvent, "status" | "dateEnd">,
): boolean {
  if (event.status !== "proposition" && event.status !== "confirmed") {
    return false;
  }
  const endDay = toInputDate(event.dateEnd);
  return endDay !== "" && endDay >= todayInputDate();
}

/**
 * Édition clôturée : passé la fenêtre de `dateEnd`, le contenu d'un événement
 * ne se modifie plus. Le jour de fin et le lendemain restent ouverts (notes de
 * dernière minute), la clôture tombe le surlendemain — comparaison sur la
 * journée locale, comme `isEventLiveOrUpcoming`. Sans `dateEnd`, aucune
 * fenêtre : jamais clôturé.
 */
export function isEventEditClosed(
  event: Pick<EnrichedEvent, "dateEnd">,
  todayDay: string = todayInputDate(),
): boolean {
  const endDay = toInputDate(event.dateEnd);
  if (endDay === "") return false;
  return todayDay > addCalendarDays(endDay, 1);
}

// =============================================================================
// Périmètre de la liste des événements passés (EventListPage, ?team=...)
// =============================================================================

export type EventListScope =
  | { kind: "all"; events: EnrichedEvent[] }
  | { kind: "team"; teamId: string; events: EnrichedEvent[] }
  | { kind: "invalid"; teamId: string };

/**
 * Résout le périmètre d'affichage de la liste des événements passés depuis le
 * paramètre URL `?team`. `teamExists` ne connaît que les équipes de
 * l'utilisateur : un id étranger (non membre, équipe quittée) y répond false
 * exactement comme un id mort — les deux cas produisent `invalid`, que la page
 * annonce explicitement plutôt qu'en fallback muet vers « tous ». L'ordre des
 * événements entrants est préservé (tri déjà établi par le store).
 */
export function resolveEventListScope(
  pastEvents: EnrichedEvent[],
  teamId: string | null,
  teamExists: (id: string) => boolean,
): EventListScope {
  if (!teamId) return { kind: "all", events: pastEvents };
  if (!teamExists(teamId)) return { kind: "invalid", teamId };
  return {
    kind: "team",
    teamId,
    events: pastEvents.filter((event) => event.teams?.includes(teamId)),
  };
}
