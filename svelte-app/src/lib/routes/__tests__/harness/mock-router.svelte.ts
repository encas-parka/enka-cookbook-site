/**
 * Route stubée pour les tests de layout : `route.params.id` doit être réactif
 * pour qu'un `$derived` du layout rejoue quand le test change d'event.
 *
 * `mockEvents` porte la matérialisation des events : `getEventById` est espionné
 * pour y lire, afin qu'un event qui arrive après le montage déclenche le prime.
 */
import type { EnrichedEvent } from "$lib/types/events";

export const mockRoute = $state<{ params: { id: string } }>({
  params: { id: "t12event00000001" },
});

export const mockEvents = $state<Record<string, EnrichedEvent | null>>({});
