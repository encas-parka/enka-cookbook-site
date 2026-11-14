/**
 * Laisse passer N tours de boucle (microtâches puis macrotâche).
 *
 * Usages légitimes :
 * - amorçage : laisser une souscription realtime s'enregistrer avant un `emit` ;
 * - observation bornée d'une absence (« rien ne doit arriver »), commentée.
 *
 * Ne pas l'utiliser pour attendre une propagation positive (Dexie → liveQuery
 * → SvelteMap → $derived) : la durée n'est pas bornée et la suite flake sous
 * charge. Utiliser `waitForCondition` sur l'état que l'opération testée
 * consomme.
 */
export async function waitForTick(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}
