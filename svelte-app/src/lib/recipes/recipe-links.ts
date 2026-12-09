/**
 * Liens recette ↔ event — source unique de la convention `?event=<id>`.
 *
 * Une fiche ouverte depuis un event garde son contexte : le paramètre porte
 * l'event d'origine, le geste retour ramène à son onglet Recettes, et
 * l'éditeur le propage. Les cartes event, la fiche et l'éditeur passent tous
 * par ces helpers — jamais une concaténation locale.
 */

import { p, searchParams } from "$lib/router";

/** Paramètre de contexte event, ou `null` s'il est absent ou vide. */
export function readEventContextId(): string | null {
  const raw = searchParams.get("event");
  if (raw === null) return null;
  const value = String(raw);
  return value === "" ? null : value;
}

function eventQuery(eventId: string | null | undefined): string {
  return eventId ? `?event=${encodeURIComponent(eventId)}` : "";
}

/** Création contextualisée : l'éditeur neuf rattache la recette à l'event. */
export function recipeCreateHref(eventId?: string | null): string {
  return `${p("/recipe/new")}${eventQuery(eventId)}`;
}

/** Fiche de consultation, avec le contexte event d'origine. */
export function recipeHref(recipeId: string, eventId?: string | null): string {
  return `${p(`/recipe/${recipeId}`)}${eventQuery(eventId)}`;
}

/** Éditeur, avec le contexte event d'origine. */
export function recipeEditHref(
  recipeId: string,
  eventId?: string | null,
): string {
  return `${p(`/recipe/${recipeId}/edit`)}${eventQuery(eventId)}`;
}

/**
 * Éditeur positionné sur la section des droits d'édition (`?focus=sharing`),
 * avec le contexte event d'origine. L'éditeur lit le paramètre une fois le
 * formulaire prêt (le hash seul serait fragile : la page n'existe qu'après
 * l'acquisition du bail) ; l'ordre `event` puis `focus` reste stable pour les
 * tests d'URL.
 */
export function recipeEditSharingHref(
  recipeId: string,
  eventId?: string | null,
): string {
  const query = eventId
    ? `?event=${encodeURIComponent(eventId)}&focus=sharing`
    : "?focus=sharing";
  return `${p(`/recipe/${recipeId}/edit`)}${query}`;
}

/** Flux de duplication, avec le contexte event d'origine. */
export function recipeDuplicateHref(
  recipeId: string,
  eventId?: string | null,
): string {
  return `${p(`/recipe/${recipeId}/duplicate`)}${eventQuery(eventId)}`;
}

/** Onglet Recettes de l'event — parent canonique du geste retour. */
export function eventRecipesHref(eventId: string): string {
  return p(`/event/${eventId}/recipes`);
}
