/**
 * Historique d'une recette — cache mémoire à TTL, sans Dexie ni registre.
 *
 * Précédent ADR 0013 : `recipe_revisions` est lue à la demande, une seule
 * requête par recette pendant la fenêtre TTL. La liste est publique aux
 * identités authentifiées (règle `list`), seul l'affichage des noms dépend de
 * la résolution de comptes ; elle n'est donc pas keyée sur l'identité et
 * survit à un changement de session — l'UI ne la rend qu'authentifiée.
 *
 * Aucun `$effect` : le chargement part du montage de la section. Un échec de
 * lecture est un état affichable avec « Réessayer » ; le cache précédent est
 * conservé.
 */

import { SvelteMap } from "svelte/reactivity";
import {
  listRevisions,
  type RecipeRevision,
} from "$lib/services/pb-recipe-revisions";
import { resolveUserNames } from "$lib/services/pb-users";
import type { RecipeRevisionSnapshot } from "$lib/types/pb";

/** Validité du cache par recette — l'historique bouge à chaque sauvegarde. */
export const REVISIONS_CACHE_TTL_MS = 60_000;

/** Une révision prête à l'affichage (nom d'auteur résolu si possible). */
export interface RecipeRevisionView {
  id: string;
  created: string;
  /** `null` = attribution disparue (compte supprimé, ADR 0014). */
  userId: string | null;
  /** Nom résolu (expand ou route de résolution), sinon `null`. */
  authorName: string | null;
  snapshot: RecipeRevisionSnapshot;
}

interface RevisionsEntry {
  revisions: RecipeRevisionView[];
  fetchedAt: number;
}

const EMPTY: RecipeRevisionView[] = [];

const READ_ERROR_MESSAGE = "L'historique n'a pas pu être chargé.";

async function toViews(
  revisions: RecipeRevision[],
): Promise<RecipeRevisionView[]> {
  const unresolvedIds = revisions
    .filter((revision) => revision.userId && !revision.expandedUserName)
    .map((revision) => revision.userId as string);
  const resolvedNames = await resolveUserNames(unresolvedIds);

  return revisions.map((revision) => ({
    id: revision.id,
    created: revision.created,
    userId: revision.userId,
    authorName: revision.userId
      ? (revision.expandedUserName ??
        resolvedNames.get(revision.userId) ??
        null)
      : null,
    snapshot: revision.snapshot,
  }));
}

class RecipeRevisionsStore {
  #entries = new SvelteMap<string, RevisionsEntry>();
  #loading = $state(false);
  #readError = $state<string | null>(null);

  get loading(): boolean {
    return this.#loading;
  }

  get readError(): string | null {
    return this.#readError;
  }

  /** Révisions chargées, de la plus récente à la plus ancienne. */
  revisions(recipeId: string): RecipeRevisionView[] {
    return this.#entries.get(recipeId)?.revisions ?? EMPTY;
  }

  /** `true` après une lecture réussie — l'état vide est alors réel. */
  hasLoaded(recipeId: string): boolean {
    return this.#entries.has(recipeId);
  }

  /**
   * Charge l'historique d'une recette. Un cache frais évite la requête ;
   * `force` sert au bouton « Réessayer » et au rafraîchissement après revert.
   *
   * @throws jamais — l'échec devient `readError`
   */
  async load(
    recipeId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    const entry = this.#entries.get(recipeId);
    const fresh =
      entry !== undefined &&
      Date.now() - entry.fetchedAt < REVISIONS_CACHE_TTL_MS;
    if (fresh && !options.force) return;

    this.#loading = true;
    this.#readError = null;
    try {
      const revisions = await listRevisions(recipeId);
      this.#entries.set(recipeId, {
        revisions: await toViews(revisions),
        fetchedAt: Date.now(),
      });
    } catch (err) {
      this.#readError = READ_ERROR_MESSAGE;
      console.error("[RecipeRevisionsStore] Chargement échoué:", err);
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Oublie l'historique d'une recette : la prochaine lecture repart du
   * serveur. Appelé après un update de contenu (save, revert) — le hook
   * serveur vient d'ajouter une révision que le cache ne connaît pas.
   */
  invalidate(recipeId: string): void {
    this.#entries.delete(recipeId);
  }

  /** Vide tout (tests, outils) — jamais appelé aux transitions d'identité. */
  softReset(): void {
    this.#entries.clear();
    this.#loading = false;
    this.#readError = null;
  }
}

export const recipeRevisionsStore = new RecipeRevisionsStore();
