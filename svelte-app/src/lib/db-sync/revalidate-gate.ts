/**
 * Gate de revalidation : un seul fetch en vol par store.
 *
 * Un appel concurrent joint la promesse courante au lieu d'en démarrer une
 * seconde — l'appelant attend la fin réelle du fetch et reçoit le même
 * verdict (résolution ou rejet) que le premier. Le slot se libère dans
 * `finally` uniquement si la promesse qui s'achève est bien celle en vol :
 * un appel qui démarre après relance son propre fetch.
 *
 * Le contrat est volontairement minimal : `run` reçoit l'exécution à
 * effectuer et ne possède aucun état métier (error, loading, curseurs),
 * qui restent dans le store appelant. Les gardes préalables des stores
 * (scope inactif, identité) s'appliquent avant `run`, pas dedans : un
 * no-op n'occupe jamais le slot.
 *
 * @module db-sync/revalidate-gate
 */

export interface RevalidateGate {
  /**
   * Exécute `exec`, ou joint l'exécution déjà en vol. Rejette si le fetch
   * rejette — le rejet remonte à tous les joigneurs.
   */
  run(exec: () => Promise<void>): Promise<void>;
}

export function createRevalidateGate(): RevalidateGate {
  let current: Promise<void> | null = null;

  return {
    run(exec) {
      if (current) return current;

      let run: Promise<void>;
      try {
        run = exec();
      } catch (err) {
        return Promise.reject(err);
      }

      // `tracked` est la promesse vue par tous les joigneurs : le `finally`
      // attaché à `run` fournit cette même promesse, qui conserve la
      // résolution et le rejet de `run`.
      const tracked = run.finally(() => {
        if (current === tracked) current = null;
      });
      current = tracked;
      return tracked;
    },
  };
}
