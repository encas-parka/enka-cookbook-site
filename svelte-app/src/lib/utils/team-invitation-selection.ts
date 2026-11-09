/**
 * Sélection des invitations d'événement — logique pure.
 *
 * `event.teams` porte des **ids** PocketBase (relation), pas des noms. Ces
 * helpers isolent la règle « qui est déjà couvert ? » pour la tester sans
 * monter `PermissionsManager`, et pour éviter de recoupler la comparaison à
 * la forme d'affichage des équipes.
 */

export interface InvitationTeamMember {
  userId: string;
  userEmail?: string;
}

export interface InvitationTeam {
  id: string;
  members: readonly InvitationTeamMember[];
}

export interface InvitationEvent {
  teams?: readonly string[] | null;
  guestUsers?: readonly string[] | null;
}

export interface InvitationContributor {
  id?: string;
  email?: string;
}

export type TeamLookup = (
  teamId: string,
) => { members: readonly InvitationTeamMember[] } | undefined;

/**
 * L'accès de ce membre est-il déjà actif, quel que soit le canal ?
 *
 * - membre d'une équipe déjà invitée (`event.teams` en ids) ;
 * - invité individuel (`guestUsers`) ;
 * - entrée au registre (`contributors`) par id, ou par email pour les
 *   contributeurs legacy sans id réel.
 */
export function isMemberAlreadyInvited(
  member: InvitationTeamMember,
  event: InvitationEvent | null | undefined,
  contributors: readonly InvitationContributor[],
  getTeamById: TeamLookup,
): boolean {
  if (!event) return false;
  if (event.guestUsers?.includes(member.userId)) return true;
  if (contributors.some((c) => c.id === member.userId)) return true;
  if (
    member.userEmail &&
    contributors.some(
      (c) => c.email?.toLowerCase() === member.userEmail!.toLowerCase(),
    )
  ) {
    return true;
  }

  // `event.teams` contient des ids de relation : on les compare aux ids des
  // équipes du store, jamais aux noms.
  for (const teamId of event.teams ?? []) {
    const team = getTeamById(teamId);
    if (team?.members.some((m) => m.userId === member.userId)) return true;
  }

  return false;
}

/** Membres encore invitable d'une équipe (les déjà couverts sont exclus). */
export function getInvitableMembers<T extends InvitationTeamMember>(
  team: { members: readonly T[] } | undefined,
  event: InvitationEvent | null | undefined,
  contributors: readonly InvitationContributor[],
  getTeamById: TeamLookup,
): T[] {
  return (team?.members ?? []).filter(
    (member) =>
      !isMemberAlreadyInvited(member, event, contributors, getTeamById),
  );
}

/** Une équipe est « entièrement cochée » quand tous ses membres invitable
 * sont présents dans la sélection (par userId). */
export function isTeamFullySelected<T extends InvitationTeamMember>(
  team: { members: readonly T[] } | undefined,
  event: InvitationEvent | null | undefined,
  contributors: readonly InvitationContributor[],
  checkedUserIds: readonly string[],
  getTeamById: TeamLookup,
): boolean {
  const invitable = getInvitableMembers(team, event, contributors, getTeamById);
  return (
    invitable.length > 0 &&
    invitable.every((m) => checkedUserIds.includes(m.userId))
  );
}

/**
 * Ids des membres des équipes données, dédupliqués et hors utilisateur exclu.
 * Sert aux destinataires d'une notification : l'accès reste porté par la
 * relation `teams`, ces ids ne décrivent aucune écriture individuelle.
 */
export function teamMemberUserIds(
  teamIds: readonly string[],
  getTeamById: TeamLookup,
  excludeUserId?: string | null,
): string[] {
  const ids = new Set<string>();
  for (const teamId of teamIds) {
    for (const member of getTeamById(teamId)?.members ?? []) {
      if (member.userId !== excludeUserId) ids.add(member.userId);
    }
  }
  return [...ids];
}

/**
 * Équipes proposées dans le picker : pas déjà invitées comme équipe (par id),
 * et avec au moins un membre invitable.
 */
export function getPickerTeams<T extends InvitationTeam>(
  teams: readonly T[],
  event: InvitationEvent | null | undefined,
  contributors: readonly InvitationContributor[],
  getTeamById: TeamLookup,
): T[] {
  if (!event) return [];
  const invitedTeamIds = new Set(event.teams ?? []);
  return teams.filter(
    (team) =>
      !invitedTeamIds.has(team.id) &&
      getInvitableMembers(team, event, contributors, getTeamById).length > 0,
  );
}
