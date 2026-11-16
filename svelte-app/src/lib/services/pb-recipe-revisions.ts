/**
 * Révisions d'une recette — accès PocketBase direct (lecture à la demande).
 *
 * `recipe_revisions` est **hors sync** : pas de table Dexie, pas de participant
 * au registre, pas de SSE ni de tombstone (ADR 0006). Le service ne lit que
 * l'historique attribué écrit par le hook serveur `recipe-revisions.pb.js`
 * (une ligne par update de contenu, snapshot = contenu seul, jamais les
 * droits ni `eventIds`). L'écriture cliente est interdite par les règles
 * (`create`/`update`/`delete` = `null`).
 *
 * `userId` est optionnel et nullifié à la suppression de compte (ADR 0014) :
 * une révision peut ne plus avoir d'auteur.
 */

import { pb } from "$lib/db-sync/pb-sync";
import type { RecipeRevisionsResponse } from "$lib/types/pb-generated";
import type { RecipeRevisionSnapshot } from "$lib/types/pb";

const REVISIONS_COLLECTION = "recipe_revisions";

/** Forme minimale du user expandu (les règles users ne livrent que le sien). */
interface ExpandedUser {
  id?: string;
  name?: string;
}

/** Une révision telle que l'API la renvoie, normalisée pour l'UI. */
export interface RecipeRevision {
  id: string;
  recipeId: string;
  /** Auteur de la modification ; `null` après suppression de compte. */
  userId: string | null;
  /** Nom porté par l'expand, quand le serveur l'autorise (best-effort). */
  expandedUserName: string | null;
  /** Contenu après changement — jamais de droits ni de champs système. */
  snapshot: RecipeRevisionSnapshot;
  created: string;
}

type RevisionRecord = RecipeRevisionsResponse<
  Record<string, unknown>,
  { userId?: ExpandedUser }
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Le champ json arrive en objet par l'API ; le parse tolère une chaîne
 * (données importées, export brut) sans jamais faire échouer la lecture.
 */
function normalizeSnapshot(raw: unknown): RecipeRevisionSnapshot {
  if (isRecord(raw)) return raw as RecipeRevisionSnapshot;
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) return parsed as RecipeRevisionSnapshot;
    } catch {
      // Snapshot illisible : l'historique reste consultable sans contenu.
    }
  }
  return {};
}

function toRevision(record: RevisionRecord): RecipeRevision {
  return {
    id: record.id,
    recipeId: record.recipeId,
    userId: record.userId ?? null,
    expandedUserName: record.expand?.userId?.name ?? null,
    snapshot: normalizeSnapshot(record.snapshot),
    created: record.created,
  };
}

/**
 * Toutes les révisions d'une recette, de la plus récente à la plus ancienne.
 * Rétention : tout conserver (volume faible, fenêtre à redécider plus tard).
 */
export async function listRevisions(
  recipeId: string,
): Promise<RecipeRevision[]> {
  const records = await pb
    .collection(REVISIONS_COLLECTION)
    .getFullList<RevisionRecord>({
      filter: pb.filter("recipeId = {:recipeId}", { recipeId }),
      sort: "-created",
      expand: "userId",
    });
  return records.map(toRevision);
}
