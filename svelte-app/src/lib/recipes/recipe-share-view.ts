/**
 * Lectures partagées de la gouvernance d'une recette — résumé en lecture de la
 * fiche et, au lot suivant, formulaire de l'éditeur.
 *
 * Ce module ne fait que lire : `eventIds` est le consentement de l'auteur,
 * `meals` l'usage d'un événement, et l'audience d'un événement (invités +
 * membres des équipes) le seul canal de grant par lien. Aucune écriture, aucun
 * droit accordé ici.
 *
 * Les fonctions lisent les stores directement : la réactivité vient du
 * `$derived` de l'appelant, comme pour les dérivations de l'ancien manager.
 */

import { teamsStore } from "$lib/stores/TeamsStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { eventMenuReferencesRecipe } from "$lib/recipes/recipe-event-sharing";
import type { EnrichedEvent } from "$lib/types/events.d";

/** Événement lié, résolu ou non (illisible pour cette identité). */
export interface LinkedEventView {
  id: string;
  /** `null` = événement invisible (règle PocketBase) — entrée neutre. */
  event: EnrichedEvent | null;
}

/**
 * Événements liés par `eventIds`, dans l'ordre du record — la liste n'est
 * jamais recopiée depuis un autre canal.
 */
export function linkedEvents(
  eventIds: readonly string[] | null | undefined,
): LinkedEventView[] {
  return (eventIds ?? []).map((id) => ({
    id,
    event: eventsStore.getEventById(id),
  }));
}

/** Étendue du droit d'édition par événements. */
export interface EventShareScope {
  /** Personnes distinctes touchées par au moins un événement lié. */
  count: number;
  /** Événements ou équipes illisibles : le compte n'est qu'un plancher. */
  hiddenCount: number;
  /** Noms des événements effectivement comptés (tooltip du chip). */
  labels: string[];
}

/**
 * Étendue du partage par événements : union des `guestUsers` et des membres
 * des équipes des événements liés — les deux seuls canaux de grant
 * (l'`updateRule` filtre sur eux ; `contributors` n'est que le RSVP UI).
 * Un événement invisible, ou une équipe liée non résolue, rend le compte
 * incertain : il est alors rendu « N+ ».
 */
export function eventShare(
  eventIds: readonly string[] | null | undefined,
): EventShareScope {
  const userIds = new Set<string>();
  const labels: string[] = [];
  let hiddenCount = 0;

  for (const link of linkedEvents(eventIds)) {
    const event = link.event;
    if (!event) {
      hiddenCount++;
      continue;
    }
    labels.push(event.name);
    for (const userId of event.guestUsers ?? []) userIds.add(userId);
    for (const teamId of event.teams ?? []) {
      const team = teamsStore.getTeamById(teamId);
      if (!team) {
        hiddenCount++;
        continue;
      }
      for (const member of team.members ?? []) {
        userIds.add(member.userId || member.id);
      }
    }
  }

  return { count: userIds.size, hiddenCount, labels };
}

/** Statut « vivant » d'un événement : le menu et le lien n'y ont pas de sens. */
export function isLivingEvent(event: Pick<EnrichedEvent, "status">): boolean {
  return event.status === "proposition" || event.status === "confirmed";
}

/**
 * L'utilisateur peut-il écrire sur l'événement ? Périmètre exact de la règle
 * serveur `events.updateRule` : créateur, invité individuel (`guestUsers`),
 * membre d'une équipe. Le registre RSVP n'y entre pas : un contributeur
 * accepté qui n'est ni invité ni membre d'équipe serait refusé par le serveur.
 */
export function eventIsEditableByUser(
  event: Pick<EnrichedEvent, "createdBy" | "guestUsers" | "teams">,
  userId: string | null,
  userTeams: readonly string[],
): boolean {
  if (!userId) return false;
  if (event.createdBy === userId) return true;
  if (event.guestUsers?.includes(userId)) return true;
  return event.teams?.some((teamId) => userTeams.includes(teamId)) ?? false;
}

/**
 * L'utilisateur fait-il partie de l'événement ? Périmètre de visibilité :
 * le droit d'écriture ci-dessus, plus un contributeur accepté (RSVP), qui voit
 * l'événement mais n'obtient pas pour autant l'écriture de son menu.
 */
export function eventIncludesUser(
  event: Pick<
    EnrichedEvent,
    "createdBy" | "guestUsers" | "teams" | "contributors"
  >,
  userId: string | null,
  userTeams: readonly string[],
): boolean {
  if (eventIsEditableByUser(event, userId, userTeams)) return true;
  return (
    event.contributors?.some(
      (contributor) =>
        contributor.id === userId && contributor.status === "accepted",
    ) ?? false
  );
}

/**
 * Événements proposables à l'ajout au menu : vivants, appartenant à
 * l'utilisateur au sens de la règle serveur, et dont le menu ne référence pas
 * encore la recette. Un événement lié mais absent du menu reste proposable —
 * l'ajout répare l'usage sans toucher au consentement.
 *
 * `getUpcomingEventsForUser()` reste la définition de « mes événements » pour
 * la navigation : elle exclut les invités individuels, qui ont pourtant le
 * droit d'ajouter au menu (règle serveur). Le lecteur dédié évite de changer
 * la sémantique du header.
 */
export function menuAddableEvents(recipeId: string): EnrichedEvent[] {
  const userId = globalState.userId;
  if (!userId) return [];

  return eventsStore.currentEvents.filter(
    (event) =>
      isLivingEvent(event) &&
      eventIsEditableByUser(event, userId, globalState.userTeams) &&
      !eventMenuReferencesRecipe(event, recipeId),
  );
}

/**
 * Événements proposables au partage (lot suivant, formulaire de l'éditeur) :
 * vivants et pas encore liés.
 */
export function shareableEvents(
  eventIds: readonly string[] | null | undefined,
): EnrichedEvent[] {
  const linked = new Set(eventIds ?? []);
  return eventsStore
    .getUpcomingEventsForUser()
    .filter((event) => isLivingEvent(event) && !linked.has(event.id));
}
