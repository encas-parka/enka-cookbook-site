/**
 * Déduplication des appels concurrents par clé : une seule promesse en vol par
 * clé, retirée du registre à la settlement (succès ou échec). Partagé par les
 * lectures idempotentes des stores qui ne mémorisent pas leur résultat
 * (`EventsStore.ensureEvent`, `ProductsStore.primeEventProducts`).
 */
export function onceInFlight<K, V>(
  registry: Map<K, Promise<V>>,
  key: K,
  work: () => Promise<V>,
): Promise<V> {
  const inFlight = registry.get(key);
  if (inFlight) return inFlight;

  const promise = work().finally(() => {
    registry.delete(key);
  });
  registry.set(key, promise);
  return promise;
}
