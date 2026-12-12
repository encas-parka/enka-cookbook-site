/**
 * Route complète stubée pour les tests de layout, dérivée de l'état de route
 * partagé : `params.id` et `pathname` suivent la même mutation A→B.
 *
 * `mockEvents` porte la matérialisation des events : `getEventById` est espionné
 * pour y lire, afin qu'un event qui arrive après le montage déclenche le prime.
 */
import type { EnrichedEvent } from "$lib/types/events";
import { routeState } from "./reactive-route.svelte";

export { routeState };

export const mockRoute = {
  get params() {
    return { id: routeState.id };
  },
  get pathname() {
    return routeState.id ? `/event/${routeState.id}` : "/event";
  },
};

export const mockEvents = $state<Record<string, EnrichedEvent | null>>({});
