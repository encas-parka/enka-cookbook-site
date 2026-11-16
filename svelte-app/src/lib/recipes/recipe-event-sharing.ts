/**
 * Partage recette ↔ event — orchestration unique du droit d'édition, du fork
 * d'event, du lien explicite et du scan des events référençants.
 *
 * Sémantique (spec droits-recettes-event) : `eventIds` est le **consentement**
 * (écrit par l'auteur), `meals` l'**usage** (écrit par les participants).
 * L'usage n'accorde jamais de droit ; un lien pose les deux, un fork crée la
 * version d'event puis réécrit la référence de menu sous le verrou d'édition.
 *
 * Les erreurs du moteur remontent telles quelles : `ResourceLockedError`
 * (verrou tiers) et `RecordWriteDeniedError` (404 de push sur un record
 * resté lisible = perte d'accès en écriture, copie locale conservée). Les
 * surfaces d'action (tickets 04/05) décident du message.
 */

import { globalState } from "$lib/stores/GlobalState.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import {
  RecordForbiddenError,
  RecordReferencedError,
} from "$lib/db-sync/pb-sync";
import type { Recettes } from "$lib/types/pb";
import type { EnrichedEvent } from "$lib/types/events.d";
import type {
  RecettesForkReason,
  RecettesTypeR,
} from "$lib/types/recipes.types";

/** Longueur maximale du nom d'event dans le label `v{n}-ev-{nom}`. */
export const FORK_EVENT_LABEL_MAX_LENGTH = 24;

/** Sous-ensemble d'une recette suffisant pour dériver le droit d'édition. */
export interface RecipeEditRights {
  createdBy?: string | null;
  permissionWrite?: string[] | null;
  eventIds?: string[] | null;
}

/**
 * Droit d'édition d'une recette — miroir exact de l'`updateRule` serveur :
 * auteur, collaborateur `permissionWrite`, ou personne rendue visible par un
 * event lié (invité individuel ou membre d'une de ses équipes). Un event
 * introuvable localement ne confère rien : fail-closed.
 *
 * Helper unique consommé par les cartes, la fiche et l'éditeur.
 */
export function canEditRecipe(
  recipe: RecipeEditRights | null | undefined,
): boolean {
  const userId = globalState.userId;
  if (!recipe || !userId) return false;

  if (recipe.createdBy === userId) return true;
  if (recipe.permissionWrite?.includes(userId)) return true;

  return (recipe.eventIds ?? []).some((eventId) => {
    const event = eventsStore.getEventById(eventId);
    if (!event) return false;
    if (event.guestUsers?.includes(userId)) return true;
    return (
      event.teams?.some((teamId) => globalState.userTeams.includes(teamId)) ??
      false
    );
  });
}

/** Trim + truncation du nom d'event pour le label de fork. */
function truncateEventName(name: string): string {
  const normalized = name.trim().replace(/\s+/g, " ");
  if (normalized.length <= FORK_EVENT_LABEL_MAX_LENGTH) return normalized;
  return normalized.slice(0, FORK_EVENT_LABEL_MAX_LENGTH).trimEnd();
}

/**
 * Label d'une alternative d'event : `v{n}-ev-{nom d'event tronqué}`, où `n`
 * est le rang dans le groupe de la racine (la racine occupe le rang 1).
 */
export function buildForkVersionLabel(rank: number, eventName: string): string {
  return `v${rank}-ev-${truncateEventName(eventName) || "event"}`;
}

export interface ForkRecipeForEventInput {
  /** Recette utilisée par l'event, éventuellement déjà une alternative. */
  sourceRecipeId: string;
  eventId: string;
  reason: RecettesForkReason;
  /** Description libre de la raison du fork. */
  note?: string | null;
  /** Pré-remplissage « adapter » — `undefined` conserve la valeur source. */
  regime?: string[] | null;
  saison?: string[] | null;
  /** Brouillon par défaut ; forcé à `true` si la source n'est pas testée. */
  draft?: boolean;
}

export interface ForkRecipeForEventResult {
  fork: Recettes;
  /** `true` = un fork existait déjà pour (racine, event) : rien n'a été créé. */
  reusedExisting: boolean;
}

/** Racine du groupe de versions d'une recette (directe par construction). */
function rootOf(recipe: Recettes): string {
  return recipe.rootRecipeId || recipe.id;
}

function isRecipeInEventMenu(eventId: string, recipeId: string): boolean {
  return eventsStore
    .getMeals(eventId)
    .some((meal) =>
      meal.recipes.some((reference) => reference.recipeUuid === recipeId),
    );
}

/**
 * Garantit que le menu de l'event référence la version cible : réécrit les
 * références de la source, ou ajoute la cible en « non datée » si la source
 * n'était pas au menu. Le fork comme le lien suivent ce point unique.
 */
async function ensureMenuReferencesFork(
  eventId: string,
  sourceRecipeId: string,
  fork: Recettes,
): Promise<void> {
  const rewrite = await eventsStore.rewriteMealRecipeReference(
    eventId,
    sourceRecipeId,
    fork.id,
  );
  if (rewrite.replaced > 0) return;
  if (isRecipeInEventMenu(eventId, fork.id)) return;
  await eventsStore.addRecipeToEvent(
    eventId,
    fork.id,
    (fork.typeR ?? "autre") as RecettesTypeR,
  );
}

/**
 * Fork existant proposé par le flux pour une recette source et un event.
 * Résout la racine de la source, puis interroge le serveur.
 */
export async function findEventFork(
  sourceRecipeId: string,
  eventId: string,
): Promise<Recettes | null> {
  const source = await recipesStore.getRawRecipeByUuid(sourceRecipeId);
  if (!source) return null;
  return recipesStore.findEventFork(rootOf(source), eventId);
}

/**
 * Crée le fork d'event de la recette source, ou propose l'existant. Un seul
 * fork par couple (racine, event) : le second appel retourne l'existant et
 * s'assure que le menu le référence.
 *
 * Préconditions : session authentifiée, source et event lisibles. Le verrou
 * d'édition de l'event est vérifié AVANT la création — un refus tiers ne
 * laisse pas de fork orphelin.
 */
export async function forkRecipeForEvent(
  input: ForkRecipeForEventInput,
): Promise<ForkRecipeForEventResult> {
  const userId = globalState.userId;
  if (!userId) throw new Error("Utilisateur non connecté");

  const source = await recipesStore.getRawRecipeByUuid(input.sourceRecipeId);
  if (!source) throw new Error("Recette source introuvable");

  const event = eventsStore.getEventById(input.eventId);
  if (!event) throw new Error("Événement introuvable");

  const rootRecipeId = rootOf(source);
  const existing = await recipesStore.findEventFork(
    rootRecipeId,
    input.eventId,
  );
  if (existing) {
    await ensureMenuReferencesFork(input.eventId, source.id, existing);
    return { fork: existing, reusedExisting: true };
  }

  // Refus avant toute écriture : la création du fork et la réécriture du menu
  // partagent le verrou d'édition de l'event.
  await eventsStore.assertEventUnlocked(input.eventId);

  const group = await recipesStore.getVariantGroup(source.id);
  const rank = group.variants.length > 0 ? group.variants.length + 1 : 2;
  const draft = source.check ? (input.draft ?? true) : true;
  const note = input.note?.trim() ? input.note.trim() : null;
  const adaptRegime =
    input.reason === "adapter" && input.regime !== undefined
      ? input.regime
      : source.regime;
  const adaptSaison =
    input.reason === "adapter" && input.saison !== undefined
      ? input.saison
      : source.saison;

  const payload: Partial<Recettes> = {
    // Contenu copié — le fork est une version, pas une coquille vide.
    title: source.title,
    plate: source.plate,
    preparation: source.preparation,
    draft,
    typeR: source.typeR,
    categories: source.categories,
    regime: adaptRegime,
    saison: adaptSaison,
    publishedAt: source.publishedAt,
    materiel: source.materiel,
    prepAlt: source.prepAlt,
    ingredients: source.ingredients,
    description: source.description,
    region: source.region,
    cuisson: source.cuisson,
    quantite_desc: source.quantite_desc,
    check: source.check,
    preparation24h: source.preparation24h,
    serveHot: source.serveHot,
    astuces: source.astuces,
    status: source.status,
    // Appropriation : le forkteur est auteur ; le partage de la source ne
    // suit pas (seul `eventIds` porte le droit d'édition du fork).
    createdBy: userId,
    permissionWrite: [userId],
    teams: null,
    auteur: globalState.userName || null,
    lockedBy: null,
    // Métadonnées de version d'event.
    eventIds: [input.eventId],
    rootRecipeId,
    versionLabel: buildForkVersionLabel(rank, event.name),
    forkReason: input.reason,
    forkNote: note,
  };

  const fork = await recipesStore.createRecipe(payload, userId);
  await ensureMenuReferencesFork(input.eventId, source.id, fork);

  return { fork, reusedExisting: false };
}

export interface LinkRecipeToEventInput {
  recipeId: string;
  eventId: string;
  /** Type de repas de l'entrée « non datée » (défaut : type de la recette). */
  typeR?: RecettesTypeR | null;
}

export interface LinkRecipeToEventResult {
  recipe: Recettes;
  /** `false` = le menu référençait déjà la recette, aucune entrée ajoutée. */
  menuAdded: boolean;
}

/**
 * Lien explicite d'une recette à un event (auteur seul) : pose `eventIds`
 * puis ajoute la recette au menu en « non datée », sous verrou. Idempotent —
 * un second appel ne duplique ni l'id ni l'entrée de menu.
 *
 * P1 (création contextualisée) emprunte le même point : la recette naît avec
 * `eventIds`, l'appel ne fait qu'ajouter l'entrée de menu.
 */
export async function linkRecipeToEvent(
  input: LinkRecipeToEventInput,
): Promise<LinkRecipeToEventResult> {
  const userId = globalState.userId;
  if (!userId) throw new Error("Utilisateur non connecté");

  const recipe = await recipesStore.getRawRecipeByUuid(input.recipeId);
  if (!recipe) throw new Error("Recette introuvable");
  if (recipe.createdBy !== userId) {
    throw new Error("Seul l'auteur peut lier cette recette à un event");
  }
  if (!eventsStore.getEventById(input.eventId)) {
    throw new Error("Événement introuvable");
  }

  // Refus avant toute écriture, comme le fork : les deux faces du lien
  // (consentement puis usage) partagent le verrou d'édition de l'event.
  await eventsStore.assertEventUnlocked(input.eventId);

  const eventIds = recipe.eventIds ?? [];
  let updated = recipe;
  if (!eventIds.includes(input.eventId)) {
    updated = await recipesStore.updateRecipe(input.recipeId, {
      eventIds: [...eventIds, input.eventId],
    });
  }

  const menuAdded = !isRecipeInEventMenu(input.eventId, input.recipeId);
  if (menuAdded) {
    await eventsStore.addRecipeToEvent(
      input.eventId,
      input.recipeId,
      (input.typeR ?? recipe.typeR ?? "autre") as RecettesTypeR,
    );
  }

  return { recipe: updated, menuAdded };
}

/**
 * Retrait d'un event lié (auteur seul) : révocation immédiate des
 * participants de cet event. L'usage (menu) n'est pas touché — il n'accorde
 * aucun droit. Idempotent.
 */
export async function unlinkRecipeFromEvent(
  recipeId: string,
  eventId: string,
): Promise<Recettes> {
  const userId = globalState.userId;
  if (!userId) throw new Error("Utilisateur non connecté");

  const recipe = await recipesStore.getRawRecipeByUuid(recipeId);
  if (!recipe) throw new Error("Recette introuvable");
  if (recipe.createdBy !== userId) {
    throw new Error("Seul l'auteur peut retirer cette recette d'un event");
  }

  const eventIds = recipe.eventIds ?? [];
  if (!eventIds.includes(eventId)) return recipe;

  return await recipesStore.updateRecipe(recipeId, {
    eventIds: eventIds.filter((id) => id !== eventId),
  });
}

/**
 * Events « vivants » (`proposition`/`confirmed`) dont le menu référence la
 * recette — source de l'avertissement de la modale de suppression (ticket
 * 05). Scan local : le serveur reste autoritaire et fail-closed sur tout
 * autre statut ; un event invisible à l'utilisateur ne peut pas être listé.
 */
export function findEventsReferencingRecipe(recipeId: string): EnrichedEvent[] {
  return eventsStore.events
    .filter(
      (event) =>
        (event.status === "proposition" || event.status === "confirmed") &&
        event.meals.some((meal) =>
          meal.recipes.some((reference) => reference.recipeUuid === recipeId),
        ),
    )
    .sort((a, b) => {
      const aDate = a.dateStart ?? "";
      const bDate = b.dateStart ?? "";
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return a.name.localeCompare(b.name);
    });
}

/**
 * Message métier d'un refus de suppression — l'application seule décide de la
 * formulation (jamais le texte serveur). Le hook `recipe-delete-guard` est la
 * garantie autoritaire ; la liste locale n'est qu'une aide à la formulation,
 * elle peut ignorer un event invisible à l'utilisateur.
 */
export function resolveRecipeDeleteError(
  err: unknown,
  referencingEvents: readonly EnrichedEvent[] = [],
): string | undefined {
  if (err instanceof RecordReferencedError) {
    if (referencingEvents.length === 1) {
      return `Cette recette est encore utilisée dans le menu de l'événement « ${referencingEvents[0]!.name} ». Retirez-la d'abord de ce menu.`;
    }
    if (referencingEvents.length > 1) {
      const names = referencingEvents.map((event) => event.name).join(", ");
      return `Cette recette est encore utilisée dans le menu des événements ${names}. Retirez-la d'abord de ces menus.`;
    }
    return "Cette recette est encore utilisée dans le menu d'un événement en cours ou à venir. Retirez-la d'abord de ses menus.";
  }
  if (err instanceof RecordForbiddenError) {
    return "Vous n'avez pas les droits pour supprimer cette recette.";
  }
  return undefined;
}
