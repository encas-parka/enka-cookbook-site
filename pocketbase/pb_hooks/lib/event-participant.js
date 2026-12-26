/**
 * Prédicat participant d'un événement — source unique serveur (P1) :
 * créateur de l'événement, membre de `guestUsers`, ou membre d'une équipe
 * liée à l'événement (`teamsMembers` = `members` aplatis des équipes liées).
 * Miroir de la règle d'écriture `event_materiel` vivante :
 * `eventId.teams.members ?~ auth || eventId.guestUsers ~ auth ||
 * eventId.createdBy = auth`.
 *
 * Lib pure autonome (sans `$app`, sans `require`) : les handlers collectent
 * les faits `{ createdBy, guestUsers, teamsMembers }` et l'injectent dans
 * leurs décisions.
 */

/**
 * @param {{createdBy: string, guestUsers: string[],
 *   teamsMembers: string[]}} eventFact
 * @param {string} userId
 * @returns {boolean}
 */
function isEventParticipant(eventFact, userId) {
  if (!eventFact || !userId) return false;
  if (eventFact.createdBy && eventFact.createdBy === userId) return true;
  const guests = eventFact.guestUsers || [];
  for (const guest of guests) {
    if (guest === userId) return true;
  }
  const members = eventFact.teamsMembers || [];
  for (const member of members) {
    if (member === userId) return true;
  }
  return false;
}

module.exports = {
  isEventParticipant: isEventParticipant,
};
