/**
 * `dateStore` mocké des tests ProductsCards — proxy $state réel (extension
 * `.svelte.ts`) pour vérifier que le texte d'impression suit la plage de dates.
 */

export const reactiveDateStore = $state({
  start: null as string | null,
  end: null as string | null,
  isFullRange: false,
  isEventPassed: false,
  hasPastDatesInRange: false,
});
