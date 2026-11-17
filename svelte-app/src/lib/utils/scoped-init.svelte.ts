import { untrack } from "svelte";
import type { InitVerdict } from "$lib/stores/init-verdict";

export interface ScopedInitOptions {
  /**
   * Périmètre courant, ou `null` tant qu'il n'est pas matérialisé (event pas
   * encore arrivé en cache). Réactif : l'effet attend sa valeur.
   */
  key: () => string | null;
  /** Initialisation du périmètre — le verdict décide du marquage. */
  init: (key: string) => Promise<InitVerdict>;
  /** Relance explicite (action « Réessayer »). */
  retry: (key: string) => Promise<InitVerdict>;
  /** Erreur levée hors verdict (entrée invalide, entité introuvable). */
  onError?: (error: unknown) => void;
}

/**
 * Cycle de vie d'initialisation d'une page à périmètre (`eventId`).
 *
 * Un essai par périmètre : `doneFor` n'est posé que pour `ready` et `stale`
 * (ADR 0009 — init d'une page event) ; `failed` pose `failedFor` et laisse l'action « Réessayer »
 * appeler `retry()`, qui re-marque le périmètre en cas de succès.
 *
 * Aucune des deux clés n'est ré-initialisée par un simple re-run de l'effet :
 * elles le barrent jusqu'au changement d'id, ce qui ferme la boucle
 * « effet → init → état lu par l'effet → init » et rend l'échec stable.
 *
 * À appeler pendant l'initialisation d'un composant (`$effect`).
 */
export function createScopedInit(options: ScopedInitOptions) {
  let doneFor = $state<string | null>(null);
  let failedFor = $state<string | null>(null);
  let retrying = $state(false);
  // Anti-doublon en vol : non réactif, un re-run de l'effet ne doit pas
  // relancer une passe déjà en cours.
  let inFlightFor: string | null = null;

  $effect(() => {
    const key = options.key();
    if (!key || doneFor === key || failedFor === key || inFlightFor === key) {
      return;
    }

    inFlightFor = key;
    void untrack(async () => {
      try {
        const verdict = await options.init(key);
        // Périmètre remplacé pendant la passe : ne rien marquer pour l'ancien.
        if (options.key() !== key) return;
        if (verdict === "failed") {
          failedFor = key;
        } else {
          doneFor = key;
          failedFor = null;
        }
      } catch (error) {
        options.onError?.(error);
        if (options.key() === key) failedFor = key;
      } finally {
        if (inFlightFor === key) inFlightFor = null;
      }
    });
  });

  return {
    /** Périmètre initialisé (`ready` ou `stale`). */
    get doneFor() {
      return doneFor;
    },
    /** Périmètre en échec — afficher « Réessayer ». */
    get failedFor() {
      return failedFor;
    },
    /** Une relance est en vol. */
    get retrying() {
      return retrying;
    },

    /** Action « Réessayer » : relance le périmètre courant puis le marque. */
    async retry(): Promise<void> {
      const key = options.key();
      if (!key || retrying) return;

      retrying = true;
      try {
        const verdict = await options.retry(key);
        if (options.key() !== key || verdict === "failed") return;
        doneFor = key;
        failedFor = null;
      } catch (error) {
        options.onError?.(error);
      } finally {
        retrying = false;
      }
    },
  };
}
