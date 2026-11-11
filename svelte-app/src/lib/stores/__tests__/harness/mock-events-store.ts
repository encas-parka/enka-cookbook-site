/**
 * Fabrique du mock `eventsStore` pour les tests de page et de composant.
 *
 * Les deux méthodes de contrat (`getEventById`, `canUserEditEvent`) sont
 * toujours des `vi.fn`, donc pilotables et assertables. Les autres champs
 * sont passés tels quels : un test qui doit observer un appel fournit lui-même
 * un `vi.fn`. La fabrique est consommée depuis un factory `vi.mock` async
 * (import dynamique, contrainte de hoisting) :
 *
 * ```ts
 * vi.mock("$lib/stores/EventsStore.svelte", async () => {
 *   const { mockEventsStoreModule } = await import(
 *     "$lib/stores/__tests__/harness/mock-events-store"
 *   );
 *   return mockEventsStoreModule({
 *     getEventById: () => ({ id: "event1", name: "Test" }),
 *   });
 * });
 * ```
 */
import { vi } from "vitest";

export interface EventsStoreMockOptions {
  /** Défaut : `() => null`. */
  getEventById?: (id: string) => unknown;
  /** Défaut : `() => false`. */
  canUserEditEvent?: (eventId: string) => boolean;
  [key: string]: unknown;
}

export type EventsStoreMock = Record<string, unknown>;

export function createEventsStoreMock(
  options: EventsStoreMockOptions = {},
): EventsStoreMock {
  const {
    getEventById = () => null,
    canUserEditEvent = () => false,
    ...overrides
  } = options;

  return {
    getEventById: vi.fn(getEventById),
    canUserEditEvent: vi.fn(canUserEditEvent),
    ...overrides,
  };
}

/** Valeur exacte à retourner depuis le factory `vi.mock`. */
export function mockEventsStoreModule(options: EventsStoreMockOptions = {}): {
  eventsStore: EventsStoreMock;
} {
  return { eventsStore: createEventsStoreMock(options) };
}
